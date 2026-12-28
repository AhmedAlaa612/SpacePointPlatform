"""Admin: manage applications."""
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.apply_config import (
    APPLY_TEMPLATES_BUCKET,
    CONFIGURABLE_APPLY_ROLES,
    SIGNUP_ONLY_ROLES,
    VALID_QUESTION_TYPES,
)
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
    find_blocking_dependents,
    get_hidden_question_ids,
    get_role_form_config,
    normalize_file_config,
    normalize_source_rules,
    resolve_answers_with_questions,
    serialize_questions,
    set_question_visibility,
    set_role_form_config,
    strip_dependency_references,
    validate_condition_no_cycles,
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
from app.services.email import (
    send_application_approved_email,
    send_bd_partner_moved_to_onboarding_email,
    send_moved_to_onboarding_email,
)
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
        "bd_partner": UserRole.bd_partner,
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
        roles = [r for r in (new_user.roles or []) if not (app.role == "bd_partner" and r == UserRole.bd_applicant)]
        if user_role not in roles:
            roles.append(user_role)
        new_user.roles = roles
        new_user.status = "active"

    # Ambassador teacher-referral points — admin approval is now the single
    # canonical award point (was previously the ambassador-side approval).
    if app.role == "teacher" and app.invited_by_id:
        reward = await get_setting_int(db, "teacher_points_reward", 500)
        await award_points(db, app.invited_by_id, reward, f"Referred teacher {app.full_name} approved")

    if app.role == "intern":
        app_uni = (app.answers or {}).get("university")
        if app_uni and str(app_uni).strip():
            from app.services.affiliations import set_user_affiliation
            await set_user_affiliation(db, new_user, affiliation_name=str(app_uni), kind="university")
        university_id_number, start_date = resolve_internship_request_fields(body.internship, app.answers or {})
        await approve_internship(
            db, user=new_user, university_id_number=university_id_number,
            start_date=start_date, department=None, approve=body.internship,
        )

    if app.role == "bd_partner":
        from app.models.sales.partner import SalesPartnerProfile
        from app.services.contractor_agreements import get_active_agreement, issue_contractor_agreement

        prof = await db.get(SalesPartnerProfile, new_user.id)
        if prof is None:
            prof = SalesPartnerProfile(
                user_id=new_user.id,
                onboarding_status="approved",
                partner_status="active",
                country=app.country,
                reviewed_by=current_user.id,
                reviewed_at=datetime.now(timezone.utc),
                admin_notes=body.admin_notes,
            )
            db.add(prof)
        else:
            prof.onboarding_status = "approved"
            prof.partner_status = "active"
            prof.reviewed_by = current_user.id
            prof.reviewed_at = datetime.now(timezone.utc)
            if body.admin_notes is not None:
                prof.admin_notes = body.admin_notes
        await db.flush()
        existing_ag = await get_active_agreement(db, new_user.id)
        schedules = ["A", "B"] if (existing_ag and "B" in (existing_ag.schedules or [])) else ["A"]
        await issue_contractor_agreement(
            db,
            new_user,
            schedules,
            issued_by_user_id=current_user.id,
            notify=False,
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
    if app.role not in ("intern", "bd_partner"):
        raise HTTPException(
            status_code=400,
            detail="Only intern and bd_partner applications can be sent to onboarding",
        )

    if app.role == "bd_partner":
        from datetime import date, timedelta
        from app.models.sales.partner import SalesPartnerProfile
        from app.services.sales.config import ensure_sales_defaults_seeded, get_time_limits

        await ensure_sales_defaults_seeded(db)
        tl = await get_time_limits(db)
        now = datetime.now(timezone.utc)
        new_user = (
            await db.execute(select(User).where(user_email_matches(app.email)))
        ).scalars().first()
        if new_user is None:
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
                city_id=app.city_id,
                city_other=(app.answers or {}).get("city_other") or (app.answers or {}).get("city"),
                birthdate=app_birthdate,
                roles=[UserRole.bd_applicant],
                status="active",
                invited_by_id=app.invited_by_id,
            )
            db.add(new_user)
            await db.flush()
            await ensure_card_number(db, new_user)
        else:
            if UserRole.bd_applicant not in (new_user.roles or []) and UserRole.bd_partner not in (new_user.roles or []):
                new_user.roles = list(new_user.roles or []) + [UserRole.bd_applicant]

        prof = await db.get(SalesPartnerProfile, new_user.id)
        if prof is None:
            prof = SalesPartnerProfile(
                user_id=new_user.id,
                onboarding_status="in_progress",
                partner_status="active",
                country=app.country or "UAE",
                onboarding_started_at=now,
                onboarding_deadline=now + timedelta(days=tl.onboarding_deadline_days),
            )
            db.add(prof)
        else:
            prof.onboarding_status = "in_progress"
            if prof.onboarding_started_at is None:
                prof.onboarding_started_at = now
            if prof.onboarding_deadline is None:
                prof.onboarding_deadline = now + timedelta(days=tl.onboarding_deadline_days)
            if app.country and not prof.country:
                prof.country = app.country

        app.status = "onboarding"
        app.admin_notes = body.admin_notes
        app.reviewed_by = current_user.id
        app.reviewed_at = datetime.now(timezone.utc)

        await notify(
            db,
            new_user.id,
            "BD Partner Onboarding Ready",
            "Your BD Partner application moved to onboarding. Complete the onboarding steps to proceed.",
            type="sales_onboarding_ready",
            link="/partners/onboarding",
        )
        email_sent = await send_bd_partner_moved_to_onboarding_email(new_user.email, new_user.full_name)
        await db.commit()
        return {"detail": "onboarding", "user_id": str(new_user.id), "email_sent": email_sent}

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

    app_uni = ((app.answers or {}).get("university") or "").strip() or None
    if app_uni:
        from app.services.affiliations import set_user_affiliation
        await set_user_affiliation(db, new_user, affiliation_name=app_uni, kind="university")

    # applicant_profiles.user_id is the PK and application_reviews.user_id is
    # unique, so both are one-per-user: update in place if the instructor
    # pipeline already created them.
    profile = await db.get(ApplicantProfile, new_user.id)
    if profile is None:
        db.add(ApplicantProfile(
            user_id=new_user.id,
            cv_path=app.cv_path,
            university=app_uni,
            country=app.country or "AE",
            also_grant_role="intern",
            pending_intern_details=pending_intern_details,
        ))
    else:
        # The point of routing them here: completing instructor onboarding
        # must also grant intern (see review_applicant in instructors/admin.py).
        profile.also_grant_role = "intern"
        profile.pending_intern_details = pending_intern_details
        if not profile.university and app_uni:
            profile.university = app_uni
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
    source_rules: Optional[dict[str, str]] = None
    condition: Optional[dict] = None


class FormConfigUpdateBody(BaseModel):
    fields: list[FormFieldConfigItem]


class QuestionBody(BaseModel):
    audience: str
    question_text: str
    question_type: str = "text"
    required: bool = True
    options: list[str] = []
    source_rules: Optional[dict[str, str]] = None
    config: Optional[dict] = None
    condition: Optional[dict] = None


class QuestionUpdate(BaseModel):
    audience: Optional[str] = None
    question_text: Optional[str] = None
    question_type: Optional[str] = None
    required: Optional[bool] = None
    enabled: Optional[bool] = None
    options: Optional[list[str]] = None
    source_rules: Optional[dict[str, str]] = None
    config: Optional[dict] = None
    condition: Optional[dict] = None
    sort_order: Optional[int] = None


class QuestionReorderBody(BaseModel):
    audience: str
    ordered_ids: list[uuid.UUID]


def _question_out(q: ApplicationQuestion) -> dict:
    rules = normalize_source_rules(q.source_rules, q.audience, fallback_required=bool(q.required))
    cfg = normalize_file_config(q.config) if q.question_type == "file_upload" else (q.config or {})
    return {
        "id": str(q.id),
        "question_text": q.question_text,
        "question_type": q.question_type,
        "required": any(v == "required" for v in rules.values()) if q.source_rules else q.required,
        "order": q.sort_order,
        "options": q.options or [],
        "source_rules": rules,
        "config": cfg,
        "condition": q.condition,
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
    hidden_ids = await get_hidden_question_ids(db, audience)
    return await serialize_questions(rows, audience, hidden_ids)


@router.post("/applications/questions")
async def create_question(body: QuestionBody, db: AsyncSession = Depends(get_db), _: User = Depends(require_admin)):
    if body.audience not in CONFIGURABLE_APPLY_ROLES:
        raise HTTPException(status_code=400, detail=f"Unsupported audience: {body.audience}")
    if body.question_type not in VALID_QUESTION_TYPES:
        raise HTTPException(status_code=400, detail=f"Unsupported question_type: {body.question_type}")
    if body.question_type == "file_upload" and body.audience in SIGNUP_ONLY_ROLES:
        raise HTTPException(status_code=400, detail="File upload questions are not supported on signup forms.")

    await validate_condition_no_cycles(db, body.audience, None, body.condition)

    rules = normalize_source_rules(body.source_rules, body.audience, fallback_required=body.required)
    effective_req = any(v == "required" for v in rules.values())
    cfg = normalize_file_config(body.config) if body.question_type == "file_upload" else (body.config or {})

    max_order = (await db.execute(
        select(func.coalesce(func.max(ApplicationQuestion.sort_order), 0))
        .where(ApplicationQuestion.audience == body.audience)
    )).scalar() or 0
    q = ApplicationQuestion(
        audience=body.audience,
        question_text=body.question_text.strip(),
        question_type=body.question_type,
        required=effective_req,
        options=body.options,
        source_rules=rules,
        config=cfg,
        condition=body.condition if (isinstance(body.condition, dict) and body.condition.get("rules")) else None,
        sort_order=max_order + 1,
    )
    db.add(q)
    await db.commit()
    await db.refresh(q)
    hidden_ids = await get_hidden_question_ids(db, body.audience)
    return (await serialize_questions([q], body.audience, hidden_ids))[0]


@router.patch("/applications/questions/{qid}")
async def update_question(
    qid: uuid.UUID,
    body: QuestionUpdate,
    force: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    q = (await db.execute(select(ApplicationQuestion).where(ApplicationQuestion.id == qid))).scalars().first()
    if not q:
        raise HTTPException(status_code=404, detail="Question not found")
    updates = body.model_dump(exclude_unset=True)
    target_audience = updates.get("audience", q.audience)
    target_type = updates.get("question_type", q.question_type)
    if target_audience not in CONFIGURABLE_APPLY_ROLES:
        raise HTTPException(status_code=400, detail=f"Unsupported audience: {target_audience}")
    if target_type not in VALID_QUESTION_TYPES:
        raise HTTPException(status_code=400, detail=f"Unsupported question_type: {target_type}")
    if target_type == "file_upload" and target_audience in SIGNUP_ONLY_ROLES:
        raise HTTPException(status_code=400, detail="File upload questions are not supported on signup forms.")
    if "question_text" in updates and isinstance(updates["question_text"], str):
        updates["question_text"] = updates["question_text"].strip()

    if "condition" in updates:
        await validate_condition_no_cycles(db, target_audience, str(q.id), updates["condition"])
        if not (isinstance(updates["condition"], dict) and updates["condition"].get("rules")):
            updates["condition"] = None

    # Check dependency guards when hiding sources or removing options
    hidden_ids = await get_hidden_question_ids(db, q.audience)
    old_rules = normalize_source_rules(q.source_rules, q.audience, fallback_required=bool(q.required), is_hidden_legacy=str(q.id) in hidden_ids)

    if "source_rules" in updates and updates["source_rules"] is not None:
        new_rules = normalize_source_rules(updates["source_rules"], target_audience, fallback_required=bool(q.required))
        newly_hidden = {k for k, v in new_rules.items() if v == "hidden" and old_rules.get(k) != "hidden"}
        if newly_hidden and not force:
            blockers = await find_blocking_dependents(db, q.audience, str(q.id), hidden_sources=newly_hidden)
            if blockers:
                raise HTTPException(
                    status_code=409,
                    detail={
                        "message": "Other questions depend on this question for the hidden source(s).",
                        "blockers": blockers,
                    },
                )
        updates["source_rules"] = new_rules
        updates["required"] = any(v == "required" for v in new_rules.values())

    if "options" in updates and updates["options"] is not None:
        old_opts = {str(o).strip() for o in (q.options or []) if str(o).strip()}
        new_opts = {str(o).strip() for o in updates["options"] if str(o).strip()}
        removed_opts = old_opts - new_opts
        if removed_opts:
            blockers = await find_blocking_dependents(db, q.audience, str(q.id), removed_options=removed_opts)
            if blockers:
                if not force:
                    raise HTTPException(
                        status_code=409,
                        detail={
                            "message": "Other questions depend on removed option(s).",
                            "blockers": blockers,
                        },
                    )
                await strip_dependency_references(db, q.audience, str(q.id), removed_options=removed_opts)

    if "config" in updates and target_type == "file_upload":
        merged_cfg = {**(q.config or {}), **(updates["config"] or {})}
        updates["config"] = normalize_file_config(merged_cfg)

    enabled_update = updates.pop("enabled", None)
    if enabled_update is False and not force:
        blockers = await find_blocking_dependents(db, q.audience, str(q.id))
        if blockers:
            raise HTTPException(
                status_code=409,
                detail={
                    "message": "Other questions depend on this question.",
                    "blockers": blockers,
                },
            )

    for field, val in updates.items():
        setattr(q, field, val)
    if enabled_update is not None:
        await set_question_visibility(db, q.audience, str(q.id), bool(enabled_update))
        if "source_rules" not in updates:
            target_state = ("required" if q.required else "optional") if enabled_update else "hidden"
            q.source_rules = {k: target_state for k in old_rules.keys()}
    await db.commit()
    await db.refresh(q)
    hidden_ids = await get_hidden_question_ids(db, q.audience)
    out = (await serialize_questions([q], q.audience, hidden_ids))[0]
    if enabled_update is not None:
        out["enabled"] = bool(enabled_update)
    return out


@router.post("/applications/questions/{qid}/template")
async def upload_question_template(
    qid: uuid.UUID,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    """Upload a downloadable template document for a file_upload question."""
    import re
    q = (await db.execute(select(ApplicationQuestion).where(ApplicationQuestion.id == qid))).scalars().first()
    if not q:
        raise HTTPException(status_code=404, detail="Question not found")
    if q.question_type != "file_upload":
        raise HTTPException(status_code=400, detail="Templates can only be attached to file upload questions")
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename")

    data = await file.read()
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Template file must be 10 MB or smaller")

    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", file.filename).strip("_") or "template.pdf"
    storage_path = f"{q.audience}/{q.id}/{uuid.uuid4().hex[:8]}_{safe_name}"
    content_type = file.content_type or "application/pdf"
    await storage.upload_to_path(APPLY_TEMPLATES_BUCKET, storage_path, data, content_type)

    cfg = normalize_file_config(q.config)
    cfg["template_path"] = storage_path
    cfg["template_filename"] = file.filename
    cfg["template_content_type"] = content_type
    q.config = cfg
    await db.commit()
    await db.refresh(q)
    hidden_ids = await get_hidden_question_ids(db, q.audience)
    return (await serialize_questions([q], q.audience, hidden_ids))[0]


@router.delete("/applications/questions/{qid}/template")
async def delete_question_template(
    qid: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    q = (await db.execute(select(ApplicationQuestion).where(ApplicationQuestion.id == qid))).scalars().first()
    if not q:
        raise HTTPException(status_code=404, detail="Question not found")
    cfg = normalize_file_config(q.config)
    cfg["template_path"] = None
    cfg["template_filename"] = None
    cfg["template_content_type"] = None
    q.config = cfg
    await db.commit()
    await db.refresh(q)
    hidden_ids = await get_hidden_question_ids(db, q.audience)
    return (await serialize_questions([q], q.audience, hidden_ids))[0]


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
    hidden_ids = await get_hidden_question_ids(db, body.audience)
    return await serialize_questions(sorted(rows, key=lambda r: r.sort_order), body.audience, hidden_ids)


@router.delete("/applications/questions/{qid}")
async def delete_question(
    qid: uuid.UUID,
    force: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    q = (await db.execute(select(ApplicationQuestion).where(ApplicationQuestion.id == qid))).scalars().first()
    if not q:
        raise HTTPException(status_code=404, detail="Question not found")

    blockers = await find_blocking_dependents(db, q.audience, str(q.id))
    if blockers and not force:
        raise HTTPException(
            status_code=409,
            detail={
                "message": "Other questions depend on this question.",
                "blockers": blockers,
            },
        )
    if blockers and force:
        await strip_dependency_references(db, q.audience, str(q.id))

    q.is_active = False  # soft-delete; keeps historical answer references intact
    await db.commit()
    return {"detail": "deleted"}
