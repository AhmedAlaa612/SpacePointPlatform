"""Admin: manage applications."""
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.apply_config import CONFIGURABLE_APPLY_ROLES
from app.core.dependencies import require_admin
from app.db.session import get_db
from app.models.application import Application
from app.models.application_question import ApplicationQuestion
from app.models.enums import UserRole
from app.models.inventory.city import City
from app.models.instructors.applicant_profile import ApplicantProfile
from app.models.instructors.application_review import ApplicationReview
from app.models.spine.contact import Contact
from app.models.spine.organization import Organization
from app.models.user import User
from app.services import storage
from app.services.apply_footprint import get_platform_footprint
from app.services.apply_form_config import (
    get_role_form_config,
    resolve_answers_with_questions,
    set_question_visibility,
    set_role_form_config,
)
from app.services.documents.id_card import ensure_card_number
from app.schemas.internship import InternshipApprove
from app.schemas.pagination import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    PaginatedResponse,
    build_page,
    clamp_pagination,
)
from app.services.email import send_application_approved_email, send_moved_to_onboarding_email
from app.services.internship.approval import approve_internship, resolve_internship_request_fields
from app.services.notification import create_notification as notify
from app.services.org_access import set_user_org_roles
from app.services.points import award_points, get_setting_int
from app.services.spine.identity import normalize_user_email, user_email_matches

router = APIRouter()


# ── Schemas ──────────────────────────────────────────────────────────────────

class ReviewBody(BaseModel):
    admin_notes: Optional[str] = None


class ApproveApplicationBody(ReviewBody):
    # Required exactly when the application's role is "intern" — the
    # internship-letter fields, same shape admin fills for the self-apply
    # RoleRequest path (routers/internship.py). See HANDOFF_INTERNSHIP.md.
    internship: Optional[InternshipApprove] = None


class OnboardApplicationBody(ReviewBody):
    # Required exactly when routing an intern application to instructor
    # onboarding — the internship-letter fields admin fills in NOW, replayed
    # automatically by review_applicant() once onboarding is approved.
    internship: Optional[InternshipApprove] = None


# ── Applications ──────────────────────────────────────────────────────────────

@router.get("/applications/paged", response_model=PaginatedResponse[dict])
async def list_applications_paged(
    role: Optional[str] = None,
    status: Optional[str] = None,
    q: Optional[str] = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    stmt = select(Application)
    if role:
        stmt = stmt.where(Application.role == role)
    if status:
        stmt = stmt.where(Application.status == status)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Application.full_name.ilike(pat),
                Application.email.ilike(pat),
                Application.phone.ilike(pat),
            )
        )
    total = int((await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar() or 0)
    rows = (
        await db.execute(
            stmt.order_by(Application.created_at.desc()).offset(offset).limit(safe_size)
        )
    ).scalars().all()
    items = [await _app_out(db, a) for a in rows]
    return build_page(items, total=total, page=safe_page, page_size=safe_size)


@router.get("/applications")
async def list_applications(
    role: Optional[str] = None,
    status: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    q = select(Application).order_by(Application.created_at.desc())
    if role:
        q = q.where(Application.role == role)
    if status:
        q = q.where(Application.status == status)
    rows = (await db.execute(q)).scalars().all()
    return [await _app_out(db, a) for a in rows]


@router.get("/applications/counts")
async def application_counts(db: AsyncSession = Depends(get_db), _: User = Depends(require_admin)):
    rows = (await db.execute(
        select(Application.role, Application.status, func.count().label("n"))
        .group_by(Application.role, Application.status)
    )).all()
    result: dict = {}
    for role, status, n in rows:
        result.setdefault(role, {})
        result[role][status] = n
    return result


@router.get("/applications/{app_id}")
async def get_application(
    app_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: User = Depends(require_admin)
):
    app = (await db.execute(select(Application).where(Application.id == app_id))).scalars().first()
    if not app:
        raise HTTPException(status_code=404, detail="Application not found")
    out = await _app_out(db, app, include_detail=True)
    cv_path = app.cv_path or (_path_from_url(app.cv_url) if app.cv_url else None)
    if cv_path:
        try:
            out["cv_signed_url"] = await storage.get_signed_url("cvs", cv_path)
        except Exception:
            out["cv_signed_url"] = app.cv_url
    return out


@router.post("/applications/{app_id}/approve")
async def approve_application(
    app_id: uuid.UUID,
    body: ApproveApplicationBody,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    app = await _get_pending(db, app_id)

    # Create or update the user
    from app.models.enums import UserRole
    role_map = {
        "ambassador": UserRole.ambassador,
        "intern":     UserRole.intern,
        "teacher":    UserRole.teacher,
        "facilitator": UserRole.facilitator,
        "organization": UserRole.organization,
    }
    user_role = role_map.get(app.role)
    if not user_role:
        raise HTTPException(status_code=400, detail="Unsupported role")

    # Internship letter fields required exactly for a direct intern approval
    # (Path 1, HANDOFF_INTERNSHIP.md) — checked before creating the account so
    # a missing field 400s cleanly instead of leaving a User with no letter.
    if app.role == "intern" and body.internship is None:
        raise HTTPException(status_code=400, detail="internship letter details are required to approve an intern application")

    import secrets
    from datetime import date
    app_birthdate = None
    if (app.answers or {}).get("birthdate"):
        try:
            app_birthdate = date.fromisoformat(app.answers["birthdate"])
        except Exception:
            pass

    # Check if user already exists (e.g. from self-signup)
    new_user = (await db.execute(
        select(User).where(user_email_matches(app.email))
    )).scalars().first()

    if not new_user:
        new_user = User(
            full_name=app.full_name,
            email=normalize_user_email(app.email),
            password_hash=app.password_hash,
            phone=app.phone,
            country=app.country,
            city_id=app.city_id,
            city_other=(app.answers or {}).get("city_other") or (app.answers or {}).get("city"),
            birthdate=app_birthdate,
            roles=[user_role],
            status="active",
            invite_code=secrets.token_hex(4).upper(),
            invited_by_id=app.invited_by_id,
        )
        db.add(new_user)
        await db.flush()
        await ensure_card_number(db, new_user)
    else:
        if user_role not in (new_user.roles or []):
            new_user.roles = list(new_user.roles or []) + [user_role]
        new_user.status = "active"

    # Ambassador teacher-referral points — admin approval is now the single
    # canonical award point (was previously the ambassador-side approval).
    if app.role == "teacher" and app.invited_by_id:
        reward = await get_setting_int(db, "teacher_points_reward", 500)
        await award_points(db, app.invited_by_id, reward, f"Referred teacher {app.full_name} approved")

    if app.role == "intern":
        university_id_number, start_date = resolve_internship_request_fields(body.internship, app.answers or {})
        await approve_internship(
            db, user=new_user, university_id_number=university_id_number,
            start_date=start_date, department=None, approve=body.internship,
        )

    if app.role == "organization":
        org = None
        org_id_str = (app.answers or {}).get("organization_id")
        if org_id_str:
            try:
                org = await db.get(Organization, uuid.UUID(org_id_str))
            except Exception:
                pass
        if not org and new_user:
            org = (await db.execute(
                select(Organization).where(Organization.owner_user_id == new_user.id)
            )).scalars().first()

        if org:
            org.is_approved = True
        else:
            org = Organization(
                name_latin=(app.answers or {}).get("organization_name") or app.full_name,
                name_arabic=(app.answers or {}).get("organization_name_arabic"),
                org_type=(app.answers or {}).get("organization_type") or "university",
                country=app.country or "uae",
                city=(app.answers or {}).get("city"),
                owner_user_id=new_user.id,
                is_approved=True,
            )
            db.add(org)
            await db.flush()

        if org and new_user:
            if new_user.organization_id is None:
                new_user.organization_id = org.id
            if org.owner_user_id == new_user.id and not (getattr(new_user, "org_roles", None) or []):
                set_user_org_roles(new_user, ["owner"])

        if new_user.contact_id and org:
            contact = await db.get(Contact, new_user.contact_id)
            if contact and not contact.organization_id:
                contact.organization_id = org.id

    # Mark application done
    app.status = "approved"
    app.admin_notes = body.admin_notes
    app.reviewed_by = current_user.id
    app.reviewed_at = datetime.now(timezone.utc)

    # Notify user
    await notify(db, new_user.id, "Application Approved",
                 f"Your {app.role} application has been approved. Welcome to SpacePoint!", type="application")

    email_sent = await send_application_approved_email(new_user.email, new_user.full_name, app.role)

    await db.commit()
    return {"detail": "approved", "user_id": str(new_user.id), "email_sent": email_sent}


@router.post("/applications/{app_id}/reject")
async def reject_application(
    app_id: uuid.UUID,
    body: ReviewBody,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    app = await _get_pending(db, app_id)
    app.status = "rejected"
    app.admin_notes = body.admin_notes
    app.reviewed_by = current_user.id
    app.reviewed_at = datetime.now(timezone.utc)

    if app.role == "organization":
        org = None
        org_id_str = (app.answers or {}).get("organization_id")
        if org_id_str:
            try:
                org = await db.get(Organization, uuid.UUID(org_id_str))
            except Exception:
                pass
        if not org:
            u = (await db.execute(select(User).where(user_email_matches(app.email)))).scalars().first()
            if u:
                org = (await db.execute(select(Organization).where(Organization.owner_user_id == u.id))).scalars().first()
        if org:
            org.is_approved = False

    await db.commit()
    return {"detail": "rejected"}


@router.post("/applications/{app_id}/onboard")
async def onboard_application(
    app_id: uuid.UUID,
    body: OnboardApplicationBody,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Route a pending intern application into the instructor onboarding
    pipeline instead of accepting it directly. Completing that pipeline
    grants both the instructor and intern roles and, since 2026-08-20,
    auto-generates the internship letter from `body.internship` (Path 2,
    HANDOFF_INTERNSHIP.md — see review_applicant() in
    routers/instructors/admin.py, which replays it once onboarding is
    approved). `letter_date`/`ref_number` are deliberately NOT resolved
    here — those freeze at whatever moment onboarding actually completes,
    not now."""
    app = await _get_pending(db, app_id)
    if app.role != "intern":
        raise HTTPException(status_code=400, detail="Only intern applications can be sent to onboarding")
    if body.internship is None:
        raise HTTPException(status_code=400, detail="internship letter details are required to send an intern application to onboarding")

    university_id_number, start_date = resolve_internship_request_fields(body.internship, app.answers or {})
    pending_intern_details = {
        "university_id_number": university_id_number,
        "start_date": start_date.isoformat() if start_date else None,
        "approve": body.internship.model_dump(mode="json"),
    }

    import secrets

    # This person may already have an account — which is not an edge case, it's
    # the normal shape of the thing this endpoint exists for. Someone who
    # applied through the instructor flow already has a User with the applicant
    # role; routing their *intern* application into the same pipeline is exactly
    # how they end up holding both roles. Blindly inserting a second User hit
    # the unique index on users.email and returned a bare 500.
    new_user = (await db.execute(
        select(User).where(user_email_matches(app.email))
    )).scalars().first()

    if new_user is None:
        from datetime import date
        app_birthdate = None
        if (app.answers or {}).get("birthdate"):
            try:
                app_birthdate = date.fromisoformat(app.answers["birthdate"])
            except Exception:
                pass

        new_user = User(
            full_name=app.full_name,
            email=normalize_user_email(app.email),
            password_hash=app.password_hash,
            phone=app.phone,
            country=app.country,
            birthdate=app_birthdate,
            roles=[UserRole.applicant],
            status="active",
            invite_code=secrets.token_hex(4).upper(),
            invited_by_id=app.invited_by_id,
        )
        db.add(new_user)
        await db.flush()
        await ensure_card_number(db, new_user)
    else:
        # Reassign rather than append — SQLAlchemy doesn't track in-place
        # mutation of an ARRAY column.
        if "applicant" not in new_user.role_values:
            new_user.roles = list(new_user.roles or []) + [UserRole.applicant]
        await db.flush()

    # applicant_profiles.user_id is the PK and application_reviews.user_id is
    # unique, so both are one-per-user: update in place if the instructor
    # pipeline already created them.
    profile = await db.get(ApplicantProfile, new_user.id)
    if profile is None:
        db.add(ApplicantProfile(
            user_id=new_user.id,
            cv_path=app.cv_path,
            country=app.country or "AE",
            also_grant_role="intern",
            pending_intern_details=pending_intern_details,
        ))
    else:
        # The point of routing them here: completing instructor onboarding
        # must also grant intern (see review_applicant in instructors/admin.py).
        profile.also_grant_role = "intern"
        profile.pending_intern_details = pending_intern_details
        if not profile.cv_path and app.cv_path:
            profile.cv_path = app.cv_path

    existing_review = (await db.execute(
        select(ApplicationReview).where(ApplicationReview.user_id == new_user.id)
    )).scalars().first()
    if existing_review is None:
        db.add(ApplicationReview(user_id=new_user.id))

    app.status = "onboarding"
    app.admin_notes = body.admin_notes
    app.reviewed_by = current_user.id
    app.reviewed_at = datetime.now(timezone.utc)

    email_sent = await send_moved_to_onboarding_email(new_user.email, new_user.full_name)

    await db.commit()
    return {"detail": "onboarding", "user_id": str(new_user.id), "email_sent": email_sent}


# ── Helpers ───────────────────────────────────────────────────────────────────

async def _app_out(db: AsyncSession, a: Application, *, include_detail: bool = False) -> dict:
    answers = a.answers or {}
    city_name = None
    if a.city_id:
        city = await db.get(City, a.city_id)
        city_name = city.name if city else None
    if not city_name:
        city_name = answers.get("city_other") or answers.get("city")

    invited_by = None
    if a.invited_by_id:
        inviter = await db.get(User, a.invited_by_id)
        if inviter:
            invited_by = {
                "id": str(inviter.id),
                "full_name": inviter.full_name,
                "email": inviter.email,
            }

    reviewed_by_name = None
    if a.reviewed_by:
        reviewer = await db.get(User, a.reviewed_by)
        reviewed_by_name = reviewer.full_name if reviewer else None

    intern_details = None
    if a.role == "intern":
        pref_city_id = answers.get("preferred_city_id")
        pref_city_name = None
        if pref_city_id:
            try:
                pc = await db.get(City, uuid.UUID(str(pref_city_id)))
                pref_city_name = pc.name if pc else None
            except ValueError:
                pref_city_name = None
        intern_details = {
            "university": answers.get("university"),
            "major": answers.get("major"),
            "university_id_number": answers.get("university_id_number"),
            "preferred_city_id": str(pref_city_id) if pref_city_id else None,
            "preferred_city_name": pref_city_name,
            "requested_start_date": answers.get("requested_start_date"),
            "requested_duration_weeks": answers.get("requested_duration_weeks"),
        }

    organization_details = None
    if a.role == "organization":
        org = None
        org_id_str = answers.get("organization_id")
        if org_id_str:
            try:
                org = await db.get(Organization, uuid.UUID(str(org_id_str)))
            except ValueError:
                org = None
        organization_details = {
            "organization_id": str(org.id) if org else (str(org_id_str) if org_id_str else None),
            "organization_name": org.name_latin if org else answers.get("organization_name"),
            "organization_name_arabic": org.name_arabic if org else answers.get("organization_name_arabic"),
            "organization_type": org.org_type if org else answers.get("organization_type"),
            "city": org.city if org else answers.get("city"),
            "website": answers.get("website"),
            "is_approved": org.is_approved if org else None,
        }

    resolved_answers = await resolve_answers_with_questions(db, answers, audience=a.role)

    out = {
        "id": str(a.id), "role": a.role, "status": a.status,
        "full_name": a.full_name, "email": a.email,
        "phone": a.phone, "country": a.country, "city": city_name,
        "city_id": str(a.city_id) if a.city_id else None,
        "city_other": answers.get("city_other"),
        "birthdate": answers.get("birthdate"),
        "invite_code": a.invite_code,
        "invited_by": invited_by,
        "has_cv": bool(a.cv_path or a.cv_url),
        "answers": a.answers,
        "resolved_answers": resolved_answers,
        "intern_details": intern_details,
        "organization_details": organization_details,
        "admin_notes": a.admin_notes,
        "reviewed_by_name": reviewed_by_name,
        "created_at": a.created_at.isoformat() if a.created_at else None,
        "reviewed_at": a.reviewed_at.isoformat() if a.reviewed_at else None,
    }
    if include_detail:
        out["platform_footprint"] = await get_platform_footprint(db, a.email, exclude_app_id=a.id)
    return out


def _path_from_url(url: str) -> str:
    """Extract the storage path from a signed URL."""
    import re
    m = re.search(r"/object/(?:sign|public)/cvs/(.+?)(?:\?|$)", url)
    return m.group(1) if m else url


async def _get_pending(db, app_id: uuid.UUID) -> Application:
    app = (await db.execute(select(Application).where(Application.id == app_id))).scalars().first()
    if not app:
        raise HTTPException(status_code=404, detail="Application not found")
    if app.status != "pending":
        raise HTTPException(status_code=400, detail=f"Application already {app.status}")
    return app


# ── Apply form config & custom questions (admin-managed per role) ──────────────

class FormFieldConfigItem(BaseModel):
    key: str
    enabled: bool = True
    required: bool = False


class FormConfigUpdateBody(BaseModel):
    fields: list[FormFieldConfigItem]


class QuestionBody(BaseModel):
    audience: str
    question_text: str
    question_type: str = "text"
    required: bool = True
    options: list[str] = []


class QuestionUpdate(BaseModel):
    audience: Optional[str] = None
    question_text: Optional[str] = None
    question_type: Optional[str] = None
    required: Optional[bool] = None
    enabled: Optional[bool] = None
    options: Optional[list[str]] = None
    sort_order: Optional[int] = None


class QuestionReorderBody(BaseModel):
    audience: str
    ordered_ids: list[uuid.UUID]


VALID_QUESTION_TYPES = {"text", "textarea", "number", "date", "url", "radio", "multiple_choice"}


def _question_out(q: ApplicationQuestion) -> dict:
    return {
        "id": str(q.id), "question_text": q.question_text,
        "question_type": q.question_type, "required": q.required,
        "order": q.sort_order, "options": q.options or [],
    }


@router.get("/applications/form-config/{audience}")
async def get_form_config(audience: str, db: AsyncSession = Depends(get_db), _: User = Depends(require_admin)):
    return await get_role_form_config(db, audience)


@router.put("/applications/form-config/{audience}")
async def update_form_config(
    audience: str, body: FormConfigUpdateBody, db: AsyncSession = Depends(get_db), _: User = Depends(require_admin)
):
    return await set_role_form_config(db, audience, [f.model_dump() for f in body.fields])


@router.get("/applications/questions/list")
async def list_questions(audience: str, db: AsyncSession = Depends(get_db), _: User = Depends(require_admin)):
    if audience not in CONFIGURABLE_APPLY_ROLES:
        raise HTTPException(status_code=404, detail=f"Unknown application role: {audience}")
    rows = (await db.execute(
        select(ApplicationQuestion)
        .where(ApplicationQuestion.audience == audience, ApplicationQuestion.is_active.is_(True))
        .order_by(ApplicationQuestion.sort_order, ApplicationQuestion.created_at)
    )).scalars().all()
    return [_question_out(q) for q in rows]


@router.post("/applications/questions")
async def create_question(body: QuestionBody, db: AsyncSession = Depends(get_db), _: User = Depends(require_admin)):
    if body.audience not in CONFIGURABLE_APPLY_ROLES:
        raise HTTPException(status_code=400, detail=f"Unsupported audience: {body.audience}")
    if body.question_type not in VALID_QUESTION_TYPES:
        raise HTTPException(status_code=400, detail=f"Unsupported question_type: {body.question_type}")
    max_order = (await db.execute(
        select(func.coalesce(func.max(ApplicationQuestion.sort_order), 0))
        .where(ApplicationQuestion.audience == body.audience)
    )).scalar() or 0
    q = ApplicationQuestion(
        audience=body.audience, question_text=body.question_text.strip(),
        question_type=body.question_type, required=body.required,
        options=body.options, sort_order=max_order + 1,
    )
    db.add(q)
    await db.commit()
    await db.refresh(q)
    return _question_out(q)


@router.patch("/applications/questions/{qid}")
async def update_question(
    qid: uuid.UUID, body: QuestionUpdate, db: AsyncSession = Depends(get_db), _: User = Depends(require_admin)
):
    q = (await db.execute(select(ApplicationQuestion).where(ApplicationQuestion.id == qid))).scalars().first()
    if not q:
        raise HTTPException(status_code=404, detail="Question not found")
    updates = body.model_dump(exclude_unset=True)
    if "audience" in updates and updates["audience"] not in CONFIGURABLE_APPLY_ROLES:
        raise HTTPException(status_code=400, detail=f"Unsupported audience: {updates['audience']}")
    if "question_type" in updates and updates["question_type"] not in VALID_QUESTION_TYPES:
        raise HTTPException(status_code=400, detail=f"Unsupported question_type: {updates['question_type']}")
    if "question_text" in updates and isinstance(updates["question_text"], str):
        updates["question_text"] = updates["question_text"].strip()
    enabled_update = updates.pop("enabled", None)
    for field, val in updates.items():
        setattr(q, field, val)
    if enabled_update is not None:
        await set_question_visibility(db, q.audience, str(q.id), bool(enabled_update))
    await db.commit()
    await db.refresh(q)
    out = _question_out(q)
    if enabled_update is not None:
        out["enabled"] = bool(enabled_update)
    return out


@router.post("/applications/questions/reorder")
async def reorder_questions(
    body: QuestionReorderBody, db: AsyncSession = Depends(get_db), _: User = Depends(require_admin)
):
    if body.audience not in CONFIGURABLE_APPLY_ROLES:
        raise HTTPException(status_code=400, detail=f"Unsupported audience: {body.audience}")
    rows = (await db.execute(
        select(ApplicationQuestion)
        .where(ApplicationQuestion.audience == body.audience, ApplicationQuestion.is_active.is_(True))
    )).scalars().all()
    by_id = {q.id: q for q in rows}
    seen: set[uuid.UUID] = set()
    order_idx = 0
    for qid in body.ordered_ids:
        if qid in by_id and qid not in seen:
            by_id[qid].sort_order = order_idx
            seen.add(qid)
            order_idx += 1
    for q in sorted(rows, key=lambda r: (r.sort_order, r.created_at)):
        if q.id not in seen:
            q.sort_order = order_idx
            order_idx += 1
    await db.commit()
    return [_question_out(q) for q in sorted(rows, key=lambda r: r.sort_order)]


@router.delete("/applications/questions/{qid}")
async def delete_question(qid: uuid.UUID, db: AsyncSession = Depends(get_db), _: User = Depends(require_admin)):
    q = (await db.execute(select(ApplicationQuestion).where(ApplicationQuestion.id == qid))).scalars().first()
    if not q:
        raise HTTPException(status_code=404, detail="Question not found")
    q.is_active = False  # soft-delete; keeps historical answer references intact
    await db.commit()
    return {"detail": "deleted"}
