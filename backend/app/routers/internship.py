"""Internship request/letter — top-level, not nested under routers/interns/
(the existing project-management kanban domain — teams/epics/tasks, a
different bounded context that just happens to share the word "intern") or
routers/instructors/ (would wrongly imply instructors own this domain just
because they're the only role allowed to request it today). Same mounting
pattern as routers/documents.py and routers/apply.py.

Three surfaces:
- POST /me/role-requests — any authenticated user requests an additional
  role, gated by services/internship/allowed_role_requests.py's allowlist.
  Generic on purpose (2026-08-20 operator ask) — not intern-specific.
- /admin/role-requests/* — admin review queue + approve/reject. Approval's
  actual side effect (create InternProfile + generate the letter) is
  dispatched by target_role; today only "intern" has a handler
  (services/internship/approval.py).
- /intern/internship-letter/* — the intern's own view of their letter +
  in-app signing, mirrors routers/instructors/instructor.py's contract
  endpoints exactly.
"""

import asyncio
import uuid
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.core.apply_config import CONFIGURABLE_APPLY_ROLES, INTERNSHIP_INTEREST_PROMPT_KEY
from app.core.dependencies import get_current_active_user, require_admin, require_intern
from app.db.session import get_db
from app.models.affiliation import Affiliation
from app.models.enums import ApplicationStatus, UserRole
from app.services.affiliations import resolve_or_create_affiliation, set_user_affiliation
from app.models.instructors.applicant_profile import ApplicantProfile
from app.models.instructors.application_review import ApplicationReview
from app.models.instructors.video_submission import VideoSubmission
from app.models.internship import InternProfile, RoleRequest
from app.models.inventory.city import City
from app.models.spine.organization import Organization
from app.models.user import User
from app.models.user_prompt_state import UserPromptState
from app.services.apply_footprint import get_platform_footprint
from app.services.apply_form_config import (
    compute_age_years,
    enforce_standard_field_requirements,
    get_role_form_config,
    resolve_answers_with_questions,
    upload_question_files_from_form,
    validate_and_snapshot_custom_questions,
)
from app.services.documents.card_id import format_card_id
from app.schemas.internship import (
    InternProfileOut,
    InternshipApprove,
    InternshipIntakeEligibilityOut,
    InternshipPreviewRequest,
    RoleRequestCreate,
    RoleRequestOut,
    RoleRequestReject,
    SignInternshipLetterRequest,
    StudentInternApply,
)
from app.services import storage
from app.services.documents.internship_letter import generate_internship_letter_pdf
from app.services.email import (
    send_internship_letter_signed_notification_email,
    send_moved_to_onboarding_email,
    send_signed_internship_letter_email,
)
from app.services.instructors.application_videos import get_configured_videos
from app.services.instructors.deadlines import (
    compute_phase_deadline,
    get_instructor_settings,
    is_student_eligible_for_internship,
)
from app.services.internship.allowed_role_requests import can_request_role
from app.services.internship.approval import approve_internship, format_letter_date, resolve_internship_request_fields, resolve_start_date
from app.services.internship.ref_number import peek_next_ref_number
from app.services.notification import create_notification as notify

router = APIRouter(tags=["internship"])


# ── target_role-specific `details` validation ───────────────────────────────
# Only "intern" exists today; add a sibling function + dispatch entry for a
# future target_role rather than a generic freeform validator.

def _validate_intern_details(details: dict) -> dict:
    allowed_keys = {
        "university",
        "university_id_number",
        "preferred_city_id",
        "requested_start_date",
        "requested_duration_weeks",
        "major",
        "cv_path",
        "cv_url",
        "answers",
        "_question_snapshots",
    }
    unknown = set(details) - allowed_keys
    if unknown:
        raise HTTPException(status_code=400, detail=f"Unknown fields: {sorted(unknown)}")
    if details.get("requested_start_date"):
        try:
            date.fromisoformat(details["requested_start_date"])
        except ValueError:
            raise HTTPException(status_code=400, detail="requested_start_date must be YYYY-MM-DD")
    if details.get("preferred_city_id"):
        try:
            uuid.UUID(str(details["preferred_city_id"]))
        except ValueError:
            raise HTTPException(status_code=400, detail="preferred_city_id must be a valid city id")
    return details


_DETAILS_VALIDATORS = {"intern": _validate_intern_details}


# ── self-apply ───────────────────────────────────────────────────────────────

@router.post("/me/role-requests", response_model=RoleRequestOut, status_code=201)
async def create_role_request(
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    content_type = request.headers.get("content-type", "")
    form_data = None
    if "multipart/form-data" in content_type:
        form_data = await request.form()
        raw_payload = form_data.get("payload")
        try:
            body = RoleRequestCreate.model_validate_json(str(raw_payload or "{}"))
        except Exception:
            raise HTTPException(status_code=422, detail="Invalid role request payload")
    else:
        try:
            raw_json = await request.json()
            body = RoleRequestCreate.model_validate(raw_json)
        except Exception:
            raise HTTPException(status_code=422, detail="Invalid role request payload")

    if not can_request_role(current_user.role_values, body.target_role):
        raise HTTPException(status_code=403, detail=f"Your role cannot request '{body.target_role}'")
    if body.target_role in current_user.role_values:
        raise HTTPException(status_code=400, detail=f"You already hold the '{body.target_role}' role")

    existing = (await db.execute(
        select(RoleRequest).where(
            RoleRequest.requester_user_id == current_user.id,
            RoleRequest.target_role == body.target_role,
            RoleRequest.status == "pending",
        )
    )).scalars().first()
    if existing:
        raise HTTPException(status_code=400, detail="A pending request for this role already exists")

    validator = _DETAILS_VALIDATORS.get(body.target_role)
    details = validator(dict(body.details)) if validator else dict(body.details)

    req_id = uuid.uuid4()
    if body.target_role in CONFIGURABLE_APPLY_ROLES:
        source = "instructor" if "instructor" in current_user.role_values else "student"
        role_cfg = await get_role_form_config(db, body.target_role, source=source)
        role_values = {
            "birthdate": current_user.birthdate.isoformat() if current_user.birthdate else None,
            "university": details.get("university"),
            "university_id_number": details.get("university_id_number"),
            "preferred_city_id": details.get("preferred_city_id"),
            "requested_start_date": details.get("requested_start_date"),
            "requested_duration_weeks": details.get("requested_duration_weeks"),
            "major": details.get("major"),
        }
        enforce_standard_field_requirements(
            role_cfg,
            role_values,
            applicant_age=compute_age_years(current_user.birthdate),
            answers=details.get("answers") if isinstance(details.get("answers"), dict) else {},
        )
        raw_answers = details.get("answers") if isinstance(details.get("answers"), dict) else {}
        if form_data is not None:
            raw_answers = await upload_question_files_from_form(
                db,
                role=body.target_role,
                source=source,
                entity_id=req_id,
                form_data=form_data,
                raw_answers=raw_answers,
            )
        clean_answers, q_snapshots = await validate_and_snapshot_custom_questions(
            db,
            body.target_role,
            raw_answers,
            source=source,
            applicant_age=compute_age_years(current_user.birthdate),
            field_values=role_values,
        )
        if clean_answers:
            details["answers"] = clean_answers
        if q_snapshots:
            details["_question_snapshots"] = q_snapshots

    req = RoleRequest(id=req_id, requester_user_id=current_user.id, target_role=body.target_role, details=details)
    db.add(req)
    await db.flush()

    admins = (await db.execute(select(User).where(User.roles.any("admin")))).scalars().all()
    for admin in admins:
        await notify(
            db,
            admin.id,
            "New Role Request",
            f"{current_user.full_name} requested the '{body.target_role}' role.",
            type="role_request",
            link=f"/admin/role-requests?id={req.id}",
        )

    await db.commit()
    await db.refresh(req)
    return await _build_request_out(db, req, current_user)


@router.get("/me/role-requests", response_model=list[RoleRequestOut])
async def list_my_role_requests(db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    rows = (await db.execute(
        select(RoleRequest).where(RoleRequest.requester_user_id == current_user.id).order_by(RoleRequest.created_at.desc())
    )).scalars().all()
    return [await _build_request_out(db, r, current_user) for r in rows]


@router.get("/internship/intake-eligibility", response_model=InternshipIntakeEligibilityOut)
async def get_internship_intake_eligibility(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Checks whether the currently authenticated student is eligible to apply for an internship."""
    settings = await get_instructor_settings(db)
    pending_req = (await db.execute(
        select(RoleRequest).where(
            RoleRequest.requester_user_id == current_user.id,
            RoleRequest.target_role == "intern",
            RoleRequest.status == "pending",
        )
    )).scalars().first()

    eligible, reason = is_student_eligible_for_internship(
        current_user, settings, has_pending_request=bool(pending_req)
    )
    university_name = None
    if current_user.affiliation_id:
        aff = await db.get(Affiliation, current_user.affiliation_id)
        if aff:
            university_name = aff.name
    elif current_user.organization_id and "organization" not in current_user.role_values:
        from app.models.spine.organization import Organization
        org = await db.get(Organization, current_user.organization_id)
        if org and org.owner_user_id is None:
            university_name = org.name_latin

    return InternshipIntakeEligibilityOut(
        eligible=eligible,
        reason=reason,
        has_birthdate=bool(current_user.birthdate),
        has_pending_request=bool(pending_req),
        min_age=settings.get("internship_intake_min_age", 18),
        university=university_name,
        student_id=current_user.student_id,
        prompt_key=INTERNSHIP_INTEREST_PROMPT_KEY,
    )


@router.get("/me/prompt-state/{prompt_key}")
async def get_my_prompt_state(
    prompt_key: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    row = (await db.execute(
        select(UserPromptState).where(
            UserPromptState.user_id == current_user.id,
            UserPromptState.prompt_key == prompt_key,
        )
    )).scalars().first()
    if not row:
        return {
            "prompt_key": prompt_key,
            "shown": False,
            "first_shown_at": None,
            "answer": None,
            "answered_at": None,
            "completed_at": None,
        }
    return {
        "prompt_key": row.prompt_key,
        "shown": bool(row.first_shown_at),
        "first_shown_at": row.first_shown_at.isoformat() if row.first_shown_at else None,
        "answer": row.answer,
        "answered_at": row.answered_at.isoformat() if row.answered_at else None,
        "completed_at": row.completed_at.isoformat() if row.completed_at else None,
    }


@router.post("/me/prompt-state/{prompt_key}/shown")
async def mark_prompt_shown(
    prompt_key: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    from sqlalchemy.exc import IntegrityError
    now = datetime.now(timezone.utc)
    row = (await db.execute(
        select(UserPromptState).where(
            UserPromptState.user_id == current_user.id,
            UserPromptState.prompt_key == prompt_key,
        )
    )).scalars().first()
    if not row:
        try:
            async with db.begin_nested():
                row = UserPromptState(user_id=current_user.id, prompt_key=prompt_key, first_shown_at=now)
                db.add(row)
                await db.flush()
        except IntegrityError:
            row = (await db.execute(
                select(UserPromptState).where(
                    UserPromptState.user_id == current_user.id,
                    UserPromptState.prompt_key == prompt_key,
                )
            )).scalars().first()
    elif not row.first_shown_at:
        row.first_shown_at = now
    await db.commit()
    return {"prompt_key": prompt_key, "first_shown_at": row.first_shown_at.isoformat() if row and row.first_shown_at else None}


@router.post("/me/prompt-state/{prompt_key}/respond")
async def respond_to_prompt(
    prompt_key: str,
    body: dict,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    answer = str(body.get("answer") or "").strip().lower()
    if answer not in {"yes", "no", "dismissed"}:
        raise HTTPException(status_code=400, detail="answer must be 'yes', 'no', or 'dismissed'")
    now = datetime.now(timezone.utc)
    row = (await db.execute(
        select(UserPromptState).where(
            UserPromptState.user_id == current_user.id,
            UserPromptState.prompt_key == prompt_key,
        )
    )).scalars().first()
    if not row:
        row = UserPromptState(
            user_id=current_user.id,
            prompt_key=prompt_key,
            first_shown_at=now,
            answer=answer,
            answered_at=now,
        )
        db.add(row)
    else:
        if not row.first_shown_at:
            row.first_shown_at = now
        row.answer = answer
        row.answered_at = now
    await db.commit()
    return {"prompt_key": prompt_key, "answer": row.answer, "answered_at": row.answered_at.isoformat()}


@router.post("/me/prompt-state/{prompt_key}/complete")
async def complete_prompt_guide(
    prompt_key: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    now = datetime.now(timezone.utc)
    row = (await db.execute(
        select(UserPromptState).where(
            UserPromptState.user_id == current_user.id,
            UserPromptState.prompt_key == prompt_key,
        )
    )).scalars().first()
    if not row:
        row = UserPromptState(
            user_id=current_user.id,
            prompt_key=prompt_key,
            first_shown_at=now,
            answer="yes",
            answered_at=now,
            completed_at=now,
        )
        db.add(row)
    else:
        row.completed_at = now
    await db.commit()
    return {"prompt_key": prompt_key, "completed_at": row.completed_at.isoformat()}


@router.post("/internship/apply-as-student", response_model=RoleRequestOut, status_code=201)
async def apply_as_student_for_internship(
    request: Request,
    payload_json: str = Form(..., alias="payload"),
    cv: UploadFile | None = File(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Authenticated student application for an internship role."""
    settings = await get_instructor_settings(db)
    pending_req = (await db.execute(
        select(RoleRequest).where(
            RoleRequest.requester_user_id == current_user.id,
            RoleRequest.target_role == "intern",
            RoleRequest.status == "pending",
        )
    )).scalars().first()

    eligible, reason = is_student_eligible_for_internship(
        current_user, settings, has_pending_request=bool(pending_req)
    )
    if not eligible:
        raise HTTPException(status_code=400, detail=reason or "Not eligible to apply for internship")

    try:
        payload = StudentInternApply.model_validate_json(payload_json)
    except Exception:
        raise HTTPException(status_code=422, detail="Invalid application payload")

    intern_config = await get_role_form_config(db, "intern", source="student")
    intern_values = {
        "birthdate": current_user.birthdate.isoformat() if current_user.birthdate else None,
        "university": payload.university,
        "university_id_number": payload.university_id_number,
        "preferred_city_id": str(payload.preferred_city_id) if payload.preferred_city_id else None,
        "requested_start_date": payload.requested_start_date,
        "requested_duration_weeks": payload.requested_duration_weeks,
        "major": payload.major,
        "cv": bool(cv and cv.filename),
    }
    enforce_standard_field_requirements(
        intern_config,
        intern_values,
        applicant_age=compute_age_years(current_user.birthdate),
        answers=payload.answers or {},
    )
    req_id = uuid.uuid4()
    form_data = await request.form()
    raw_answers = await upload_question_files_from_form(
        db,
        role="intern",
        source="student",
        entity_id=req_id,
        form_data=form_data,
        raw_answers=payload.answers or {},
    )
    clean_answers, q_snapshots = await validate_and_snapshot_custom_questions(
        db,
        "intern",
        raw_answers,
        source="student",
        applicant_age=compute_age_years(current_user.birthdate),
        field_values=intern_values,
    )

    # Profile sync: save university on `affiliations` (never partner `organizations`)
    # and student ID back to User record when provided.
    uni_clean = payload.university.strip() if payload.university else ""
    if uni_clean:
        aff = await set_user_affiliation(db, current_user, affiliation_name=uni_clean, kind="university")
        if aff:
            uni_clean = aff.name

    uid_clean = payload.university_id_number.strip() if payload.university_id_number else ""
    if uid_clean:
        current_user.student_id = uid_clean

    # CV upload
    cv_path = None
    cv_url = None
    if cv and cv.filename:
        ext = ("." + cv.filename.rsplit(".", 1)[-1].lower()) if "." in cv.filename else ""
        if ext not in [".pdf", ".doc", ".docx"]:
            raise HTTPException(status_code=400, detail="CV must be a PDF or Word document (.pdf, .doc, .docx)")
        cv_path = f"intern/{current_user.id}{ext}"
        cv_url = await storage.upload_file("cvs", cv_path, await cv.read(), cv.content_type or "application/pdf")

    details = {
        "university": uni_clean or None,
        "university_id_number": uid_clean or None,
        "preferred_city_id": str(payload.preferred_city_id) if payload.preferred_city_id else None,
        "requested_start_date": payload.requested_start_date,
        "requested_duration_weeks": payload.requested_duration_weeks or 8,
        "major": payload.major,
        "cv_path": cv_path,
        "cv_url": cv_url,
    }
    if clean_answers:
        details["answers"] = clean_answers
    if q_snapshots:
        details["_question_snapshots"] = q_snapshots

    req = RoleRequest(
        id=req_id,
        requester_user_id=current_user.id,
        target_role="intern",
        status="pending",
        details=details,
    )
    db.add(req)
    await db.flush()

    admins = (await db.execute(select(User).where(User.roles.any("admin")))).scalars().all()
    for admin in admins:
        await notify(
            db, admin.id, "New Intern Application",
            f"{current_user.full_name} applied for an internship.",
            type="role_request",
            link=f"/admin/role-requests?id={req.id}",
        )

    await db.commit()
    await db.refresh(req)
    await db.refresh(current_user)
    return await _build_request_out(db, req, current_user)


def _request_out(req: RoleRequest, requester: User) -> RoleRequestOut:
    return RoleRequestOut(
        id=req.id, requester_user_id=req.requester_user_id,
        requester_name=requester.full_name, requester_email=requester.email,
        target_role=req.target_role, status=req.status, details=req.details or {},
        resolution=req.resolution or {}, admin_notes=req.admin_notes,
        reviewed_by=req.reviewed_by, reviewed_at=req.reviewed_at, created_at=req.created_at,
    )


async def _resolve_city_name(db: AsyncSession, city_id_val: object) -> str | None:
    if not city_id_val:
        return None
    try:
        city = await db.get(City, uuid.UUID(str(city_id_val)))
        return city.name if city else None
    except ValueError:
        return None


async def _build_request_out(
    db: AsyncSession,
    req: RoleRequest,
    requester: User,
    *,
    include_footprint: bool = False,
) -> RoleRequestOut:
    details = req.details or {}
    resolution = req.resolution or {}

    req_city = await _resolve_city_name(db, requester.city_id) or requester.city_other
    aff_name = None
    if requester.affiliation_id:
        aff = await db.get(Affiliation, requester.affiliation_id)
        aff_name = aff.name if aff else None
    org_name = None
    if requester.organization_id and "organization" in requester.role_values:
        org = await db.get(Organization, requester.organization_id)
        org_name = org.name_latin if org else None

    roles_list = requester.role_values
    requester_profile = {
        "phone": requester.phone,
        "country": requester.country,
        "city": req_city,
        "birthdate": requester.birthdate.isoformat() if requester.birthdate else None,
        "roles": roles_list,
        "card_id": format_card_id(requester.card_number, roles_list) if requester.card_number is not None else None,
        "student_id": requester.student_id,
        "affiliation_name": aff_name,
        "organization_name": org_name,
        "created_at": requester.created_at.isoformat() if requester.created_at else None,
    }

    preferred_city_name = await _resolve_city_name(db, details.get("preferred_city_id"))
    final_city_name = await _resolve_city_name(db, resolution.get("final_city_id"))

    reviewed_by_name = None
    if req.reviewed_by:
        reviewer = await db.get(User, req.reviewed_by)
        reviewed_by_name = reviewer.full_name if reviewer else None

    resolved_answers = await resolve_answers_with_questions(db, details, audience=req.target_role)

    intern_profile_dict = None
    if req.target_role == "intern":
        ip = await db.get(InternProfile, requester.id)
        if ip:
            ip_out = await _profile_out(ip)
            intern_profile_dict = ip_out.model_dump(mode="json")
            intern_profile_dict["work_city_name"] = await _resolve_city_name(db, ip.work_city_id)

    footprint = (
        await get_platform_footprint(
            db,
            requester.email,
            user_id=requester.id,
            exclude_role_request_id=req.id,
            exclude_user_id=requester.id,
        )
        if include_footprint
        else None
    )

    return RoleRequestOut(
        id=req.id,
        requester_user_id=req.requester_user_id,
        requester_name=requester.full_name,
        requester_email=requester.email,
        target_role=req.target_role,
        status=req.status,
        details=details,
        resolution=resolution,
        admin_notes=req.admin_notes,
        reviewed_by=req.reviewed_by,
        reviewed_at=req.reviewed_at,
        created_at=req.created_at,
        requester_profile=requester_profile,
        preferred_city_name=preferred_city_name,
        final_city_name=final_city_name,
        reviewed_by_name=reviewed_by_name,
        resolved_answers=resolved_answers,
        intern_profile=intern_profile_dict,
        platform_footprint=footprint,
    )


# ── admin review ─────────────────────────────────────────────────────────────

@router.post("/admin/internship-letter/preview")
async def preview_internship_letter(
    body: InternshipPreviewRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Renders the letter exactly as the real approve/onboard actions would,
    from whatever the admin has typed into the form so far — no DB writes,
    no ref number consumed, no email sent. Lets an admin sanity-check the
    letter before committing to Approve."""
    approval_date = datetime.now(timezone.utc).date()
    start_date = resolve_start_date(body.requested_start_date, body.start_date_override, approval_date)
    ref_number = await peek_next_ref_number(db, override=body.ref_number_override)
    supervisor_first_name = body.supervisor_name.split(" ")[0] if body.supervisor_name else ""
    # Same "admin override wins, else fall back to what was requested"
    # rule resolve_internship_request_fields applies for the real approve
    # flow — the preview form doesn't always have duration_weeks typed in
    # yet (it comes from the applicant's own request instead), same as the
    # real letter wouldn't.
    duration_weeks = body.duration_weeks if body.duration_weeks is not None else body.requested_duration_weeks

    pdf_bytes = await asyncio.to_thread(
        generate_internship_letter_pdf,
        ref_number=ref_number,
        university_id=body.university_id_number or "",
        letter_date=format_letter_date(approval_date),
        salutation=body.salutation,
        intern_name=body.intern_name,
        start_date=format_letter_date(start_date) if start_date else format_letter_date(approval_date),
        duration_weeks=duration_weeks or 0,
        activity_description=body.activity_description,
        hours_per_week=body.hours_per_week or 0,
        supervisor_title=body.supervisor_title,
        supervisor_name=body.supervisor_name,
        supervisor_first_name=supervisor_first_name,
        supervisor_email=body.supervisor_email,
        supervisor_phone=body.supervisor_phone,
    )
    return Response(content=pdf_bytes, media_type="application/pdf")


@router.get("/admin/role-requests", response_model=list[RoleRequestOut])
async def list_role_requests(
    status: str | None = Query(None),
    target_role: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    stmt = select(RoleRequest, User).join(User, User.id == RoleRequest.requester_user_id)
    if status:
        stmt = stmt.where(RoleRequest.status == status)
    if target_role:
        stmt = stmt.where(RoleRequest.target_role == target_role)
    stmt = stmt.order_by(RoleRequest.created_at.desc())
    rows = (await db.execute(stmt)).all()
    return [await _build_request_out(db, req, requester, include_footprint=True) for req, requester in rows]


async def _get_pending_request(db: AsyncSession, req_id: uuid.UUID) -> RoleRequest:
    req = await db.get(RoleRequest, req_id)
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
    if req.status != "pending":
        raise HTTPException(status_code=400, detail=f"Request already {req.status}")
    return req


@router.post("/admin/role-requests/{req_id}/approve", response_model=RoleRequestOut)
async def approve_role_request(
    req_id: uuid.UUID,
    body: InternshipApprove,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    req = await _get_pending_request(db, req_id)
    if req.target_role != "intern":
        raise HTTPException(status_code=400, detail=f"No approval handler for target_role '{req.target_role}'")

    user = await db.get(User, req.requester_user_id)
    if not user:
        raise HTTPException(status_code=404, detail="Requester account not found")

    details = req.details or {}
    university_id_number, start_date = resolve_internship_request_fields(body, details)

    profile = await approve_internship(
        db, user=user,
        university_id_number=university_id_number,
        start_date=start_date, department=None, approve=body,
    )

    # Role hygiene on approval: if user was a student, strip student so they become clean [intern]
    kept = {r for r in user.role_values if r != UserRole.student.value}
    kept.add(UserRole.intern.value)
    user.roles = [UserRole(r) for r in sorted(kept)]

    req.status = "approved"
    req.resolution = {
        "final_city_id": str(body.city_id) if body.city_id else None,
        "final_duration_weeks": body.duration_weeks,
        "final_hours_per_week": body.hours_per_week,
        "supervisor_name": body.supervisor_name,
        "supervisor_email": body.supervisor_email,
        "supervisor_phone": body.supervisor_phone,
        "ref_number": profile.ref_number,
        "letter_date": datetime.now(timezone.utc).date().isoformat(),
    }
    req.admin_notes = body.admin_notes
    req.reviewed_by = current_user.id
    req.reviewed_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(req)
    return await _build_request_out(db, req, user, include_footprint=True)


@router.post("/admin/role-requests/{req_id}/onboard-to-instructor", response_model=RoleRequestOut)
async def onboard_role_request_to_instructor(
    req_id: uuid.UUID,
    body: InternshipApprove,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Route a pending intern role request into the instructor onboarding pipeline.
    Completing that pipeline grants both [instructor, intern] roles and auto-generates the internship letter.
    During onboarding, the student holds [applicant, student]."""
    req = await _get_pending_request(db, req_id)
    if req.target_role != "intern":
        raise HTTPException(status_code=400, detail="Only intern role requests can be routed to onboarding")

    user = await db.get(User, req.requester_user_id)
    if not user:
        raise HTTPException(status_code=404, detail="Requester account not found")

    details = req.details or {}
    university_id_number, start_date = resolve_internship_request_fields(body, details)
    pending_intern_details = {
        "university_id_number": university_id_number,
        "start_date": start_date.isoformat() if start_date else None,
        "approve": body.model_dump(mode="json"),
    }

    profile = await db.get(ApplicantProfile, user.id)
    if profile is None:
        profile = ApplicantProfile(
            user_id=user.id,
            university=details.get("university") or user.organization_name,
            cv_path=details.get("cv_path"),
            also_grant_role="intern",
            pending_intern_details=pending_intern_details,
        )
        db.add(profile)
    else:
        profile.also_grant_role = "intern"
        profile.pending_intern_details = pending_intern_details
        if details.get("cv_path"):
            profile.cv_path = details.get("cv_path")

    # Seed video submissions if needed
    for v in await get_configured_videos(db):
        existing_v = (await db.execute(
            select(VideoSubmission).where(
                VideoSubmission.user_id == user.id,
                VideoSubmission.video_no == v["video_no"],
            )
        )).scalars().first()
        if not existing_v:
            db.add(VideoSubmission(user_id=user.id, video_no=v["video_no"], youtube_url=v["url"]))

    # Seed application review with phase 1 deadline
    inst_settings = await get_instructor_settings(db)
    deadline = compute_phase_deadline(inst_settings["instructor_deadline_phase1_days"])
    now = datetime.now(timezone.utc)

    review = (await db.execute(
        select(ApplicationReview).where(ApplicationReview.user_id == user.id)
    )).scalars().first()
    if review is None:
        db.add(ApplicationReview(
            user_id=user.id,
            status=ApplicationStatus.in_progress,
            phase_deadline=deadline,
            extension_used=False,
            created_at=now,
            last_status_change_at=now,
        ))
    else:
        review.status = ApplicationStatus.in_progress
        review.reviewed_at = None
        review.admin_id = None
        review.feedback = None
        review.phase_deadline = deadline
        review.extension_used = False
        review.last_status_change_at = now

    # Grant applicant role alongside existing student role: [applicant, student]
    current_roles = [r.value if hasattr(r, "value") else str(r) for r in (user.roles or [])]
    if "applicant" not in current_roles:
        current_roles.append("applicant")
    user.roles = [UserRole(r) for r in current_roles]

    req.status = "approved"
    req.admin_notes = body.admin_notes or "Routed to Instructor Onboarding"
    req.reviewed_by = current_user.id
    req.reviewed_at = now
    req.resolution = {
        "routed_to_onboarding": True,
        "decision": "onboard-to-instructor",
        "letter_date": now.date().isoformat(),
    }

    await send_moved_to_onboarding_email(user.email, user.full_name)
    await db.commit()
    await db.refresh(req)
    return await _build_request_out(db, req, user, include_footprint=True)


@router.get("/admin/role-requests/{req_id}/cv-url")
async def get_role_request_cv_url(
    req_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    req = await db.get(RoleRequest, req_id)
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
    details = req.details or {}
    cv_path = details.get("cv_path")
    if cv_path:
        try:
            url = await storage.get_signed_url("cvs", cv_path)
            return {"cv_url": url}
        except Exception:
            pass
    if details.get("cv_url"):
        return {"cv_url": details["cv_url"]}
    raise HTTPException(status_code=404, detail="No CV found for this request")


@router.post("/admin/role-requests/{req_id}/reject", response_model=RoleRequestOut)
async def reject_role_request(
    req_id: uuid.UUID,
    body: RoleRequestReject,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    req = await _get_pending_request(db, req_id)
    user = await db.get(User, req.requester_user_id)

    req.status = "rejected"
    req.admin_notes = body.admin_notes
    req.reviewed_by = current_user.id
    req.reviewed_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(req)
    return await _build_request_out(db, req, user, include_footprint=True)


# ── intern's own letter ──────────────────────────────────────────────────────

async def _profile_out(profile: InternProfile) -> InternProfileOut:
    return InternProfileOut(
        user_id=profile.user_id, ref_number=profile.ref_number,
        university_id_number=profile.university_id_number, department=profile.department,
        start_date=profile.start_date, duration_weeks=profile.duration_weeks,
        hours_per_week=profile.hours_per_week, work_city_id=profile.work_city_id,
        supervisor_name=profile.supervisor_name, supervisor_email=profile.supervisor_email,
        supervisor_phone=profile.supervisor_phone,
        letter_url=await storage.resolve_url("internship-letters", profile.letter_path, None) if profile.letter_path else None,
        signed_letter_url=await storage.resolve_url("internship-letters", profile.signed_letter_path, None) if profile.signed_letter_path else None,
        letter_signed_at=profile.letter_signed_at,
    )


@router.get("/intern/internship-letter", response_model=InternProfileOut | None)
async def get_my_internship_letter(db: AsyncSession = Depends(get_db), current_user: User = Depends(require_intern)):
    profile = await db.get(InternProfile, current_user.id)
    if not profile:
        return None
    return await _profile_out(profile)


@router.post("/intern/internship-letter/sign", response_model=InternProfileOut)
async def sign_internship_letter(
    body: SignInternshipLetterRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_intern),
):
    profile = await db.get(InternProfile, current_user.id)
    if not profile or not profile.letter_path:
        raise HTTPException(status_code=404, detail="No internship letter on file to sign")
    if profile.letter_signed_at:
        raise HTTPException(status_code=400, detail="Internship letter already signed")

    # `letter_date` (the printed Date: field) is frozen at approval time —
    # never recomputed here, same reasoning as contract.py's instructor_since.
    letter_date = f"{profile.letter_date.day} {profile.letter_date.strftime('%B %Y')}" if profile.letter_date else ""
    start_date_str = f"{profile.start_date.day} {profile.start_date.strftime('%B %Y')}" if profile.start_date else letter_date
    try:
        pdf_bytes = await asyncio.to_thread(
            generate_internship_letter_pdf,
            ref_number=profile.ref_number or "", university_id=profile.university_id_number or "",
            letter_date=letter_date, salutation=profile.salutation or "", intern_name=current_user.full_name,
            start_date=start_date_str, duration_weeks=profile.duration_weeks or 0,
            activity_description=profile.department or "", hours_per_week=profile.hours_per_week or 0,
            supervisor_title=profile.supervisor_title or "", supervisor_name=profile.supervisor_name or "",
            supervisor_first_name=(profile.supervisor_name or "").split(" ")[0],
            supervisor_email=profile.supervisor_email or "", supervisor_phone=profile.supervisor_phone or "",
            intern_signature_b64=body.signature,
        )
        signed_path = f"{current_user.id}/internship_letter_signed.pdf"
        await storage.upload_file("internship-letters", signed_path, pdf_bytes, "application/pdf")
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Signed letter generation or upload failed: {str(e)}")

    profile.signed_letter_path = signed_path
    profile.letter_signature_data = body.signature
    profile.letter_signed_at = datetime.now(timezone.utc)

    admins = (await db.execute(select(User).where(User.roles.any("admin")))).scalars().all()
    for admin in admins:
        await notify(
            db,
            admin.id,
            "Internship Letter Signed",
            f"{current_user.full_name} signed their internship letter.",
            type="internship",
            link=f"/admin/users?userId={current_user.id}&focus=dossier",
        )
        await send_internship_letter_signed_notification_email(admin.email, current_user.full_name)
    await send_signed_internship_letter_email(current_user.email, current_user.full_name, pdf_bytes)

    await db.commit()
    await db.refresh(profile)
    return await _profile_out(profile)


@router.get("/intern/documents-status")
async def get_my_intern_documents_status(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_intern),
):
    """Return missing internship documents (unsigned letter, CV, required vault docs)
    for the logged-in intern so the dashboard can show a completion banner."""
    from app.services.internship.doc_reminders import evaluate_intern_documents_status

    statuses = await evaluate_intern_documents_status(db, [current_user])
    return statuses.get(
        current_user.id,
        {
            "unsigned_letter": False,
            "missing_cv": False,
            "missing_vault_docs": [],
            "missing_items": [],
            "is_complete": True,
        },
    )
