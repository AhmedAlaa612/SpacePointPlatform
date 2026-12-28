import asyncio
import secrets
import uuid
from datetime import date, datetime, timedelta, timezone
from xml.sax.saxutils import escape

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Response, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.core.dependencies import require_admin
from app.core.security import get_password_hash
from app.db.session import get_db
from app.models.enums import ApplicationStatus, ModuleSubmissionStatus, UserRole
from sqlalchemy import func, or_

from app.models.certificate import Certificate
from app.models.document_template import DocumentTemplate
from app.models.inventory.city import City
from app.models.instructors.applicant_profile import ApplicantProfile
from app.models.instructors.application_review import ApplicationReview
from app.models.instructors.checklist import ChecklistModule
from app.models.instructors.instructor_document import InstructorDocument
from app.models.instructors.checklist import ModuleSection
from app.models.instructors.instructor_profile import InstructorProfile
from app.models.instructors.invitation_code import InvitationCode
from app.models.instructors.module_submission import ModuleSubmission
from app.models.instructors.payment import InstructorBankDetails, PaymentLetter, PortalSetting
from app.models.instructors.assessment_submission import AssessmentSubmission
from app.models.instructors.presentation_submission import PresentationSubmission
from app.models.instructors.video_submission import VideoSubmission
from app.models.user import User
from app.schemas.pagination import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    PaginatedResponse,
    build_page,
    clamp_pagination,
    slice_page,
)
from app.services.documents.compliance import evaluate_instructor_compliance
from app.services.documents.id_card import ensure_card_number
from app.services.documents.user_zip import build_multi_users_documents_zip, build_user_documents_zip
from app.schemas.instructors.admin import (
    AdminOverviewOut,
    AdminReviewUpdate,
    BatchDocumentsZipRequest,
    FacilitatorCreate,
    InvitationCodeCreate,
    InvitationCodeUpdate,
    ModuleSubmissionDecision,
    PortalSettingUpdate,
)
from app.schemas.instructors.instructor import BankDetailsOut
from app.models.enums import CertificateType, PaymentLetterStatus
from app.routers.instructors.instructor import _resolve_living_area
from app.services import storage
from app.services.apply_footprint import get_platform_footprint
from app.services.apply_form_config import get_user_custom_answers
from app.services.documents.card_id import format_card_id
from app.services.documents.certificate import generate_completion_certificate_pdf
from app.services.documents.contract import format_contract_date, generate_contract_pdf
from app.services.documents.dossier import build_applicant_dossier_pdf
from app.schemas.internship import InternshipApprove
from app.services.email import send_approval_credentials_email, send_phase1_approval_email
from app.services.internship.approval import approve_internship
from app.services.notification import create_notification as notify
from app.services.points import award_points
from app.services.spine.identity import normalize_user_email, user_email_matches

router = APIRouter(prefix="/admin", tags=["instructors-admin"])


@router.get("/overview", response_model=AdminOverviewOut)
async def overview(db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)):
    pending_applications = (await db.execute(
        select(func.count()).select_from(ApplicationReview).where(ApplicationReview.status == ApplicationStatus.under_review)
    )).scalar_one()
    pending_payment_signatures = (await db.execute(
        select(func.count()).select_from(PaymentLetter).where(PaymentLetter.status == PaymentLetterStatus.published)
    )).scalar_one()
    total_instructors = (await db.execute(select(func.count()).select_from(User).where(User.roles.any("instructor")))).scalar_one()
    total_applicants = (await db.execute(select(func.count()).select_from(User).where(User.roles.any("applicant")))).scalar_one()
    total_facilitators = (await db.execute(select(func.count()).select_from(User).where(User.roles.any("facilitator")))).scalar_one()
    active_users_30d = (await db.execute(
        select(func.count()).select_from(User).where(User.last_login_at >= datetime.now(timezone.utc) - timedelta(days=30))
    )).scalar_one()

    university_rows = (await db.execute(
        select(ApplicantProfile.university, func.count())
        .join(User, User.id == ApplicantProfile.user_id)
        .where(ApplicantProfile.university.is_not(None))
        .group_by(ApplicantProfile.university)
        .order_by(func.count().desc())
    )).all()
    university_distribution = [{"name": name, "count": count} for name, count in university_rows]

    city_rows = (await db.execute(
        select(City.name, func.count())
        .select_from(ApplicantProfile)
        .join(User, User.id == ApplicantProfile.user_id)
        .join(City, City.id == ApplicantProfile.city_of_residence_id)
        .group_by(City.name)
        .order_by(func.count().desc())
    )).all()
    city_distribution = [{"name": name, "count": count} for name, count in city_rows]

    month_expr = func.to_char(User.created_at, "YYYY-MM")
    trend_rows = (await db.execute(
        select(month_expr, func.count())
        .where(User.roles.any("applicant"))
        .group_by(month_expr)
        .order_by(month_expr)
    )).all()
    signup_trend = [{"month": month, "count": count} for month, count in trend_rows]

    # Role-independent pipeline counts: approved applicants are promoted
    # to `instructor` (applicant role removed), so they no longer appear
    # in the applicants list — count from application_reviews instead.
    total_applications = (await db.execute(
        select(func.count()).select_from(ApplicationReview)
    )).scalar_one()
    approved_applications = (await db.execute(
        select(func.count()).select_from(ApplicationReview).where(ApplicationReview.status == ApplicationStatus.approved)
    )).scalar_one()
    rejected_applications = (await db.execute(
        select(func.count()).select_from(ApplicationReview).where(ApplicationReview.status == ApplicationStatus.rejected)
    )).scalar_one()

    return AdminOverviewOut(
        pending_applications=pending_applications, pending_payment_signatures=pending_payment_signatures,
        total_instructors=total_instructors, total_applicants=total_applicants,
        total_facilitators=total_facilitators, active_users_30d=active_users_30d,
        total_applications=total_applications,
        approved_applications=approved_applications,
        rejected_applications=rejected_applications,
        university_distribution=university_distribution, city_distribution=city_distribution,
        signup_trend=signup_trend,
    )


_TIMED_APPLICATION_STATUSES = {
    ApplicationStatus.in_progress,
    ApplicationStatus.phase_1_approved,
    ApplicationStatus.research_approved,
}


def _applicant_deadline_fields(review: ApplicationReview, now: datetime) -> dict:
    """Return active phase deadline fields matching applicant status visibility."""
    deadline = review.phase_deadline
    if review.status not in _TIMED_APPLICATION_STATUSES or deadline is None:
        return {
            "phase_deadline": None,
            "extension_used": bool(review.extension_used),
            "hours_remaining": None,
        }
    if deadline.tzinfo is None:
        deadline = deadline.replace(tzinfo=timezone.utc)
    hours_remaining = max(0.0, round((deadline - now).total_seconds() / 3600.0, 1))
    return {
        "phase_deadline": deadline,
        "extension_used": bool(review.extension_used),
        "hours_remaining": hours_remaining,
    }


@router.get("/applicants")
async def list_applicants(db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)):
    # Everyone with an application review — including promoted instructors.
    # Final approval swaps the `applicant` role for `instructor`, so
    # filtering on the role would hide all approved applications from
    # this list (and make the "Approved" filter show nothing).
    rows = (await db.execute(
        select(User, ApplicationReview, ApplicantProfile)
        .join(ApplicationReview, ApplicationReview.user_id == User.id)
        .outerjoin(ApplicantProfile, ApplicantProfile.user_id == User.id)
        .order_by(User.created_at.desc())
    )).all()

    city_ids = {p.city_of_residence_id for _, _, p in rows if p and p.city_of_residence_id}
    cities_by_id = {}
    if city_ids:
        cities_by_id = {c.id: c.name for c in (await db.execute(select(City).where(City.id.in_(city_ids)))).scalars().all()}
    from app.services.affiliations import load_affiliations_map
    aff_by_id = await load_affiliations_map(db, {u.affiliation_id for u, _, _ in rows if u.affiliation_id})

    # Flag applicants stuck in `under_review` with at least one rejected module
    # so the admin list can label them "Under Review – Rejected Items" instead
    # of plain "Under Review".
    rejected_counts: dict = {}
    user_ids = [u.id for u, _, _ in rows]
    if user_ids:
        rejected_rows = (await db.execute(
            select(ModuleSubmission.user_id, func.count())
            .where(
                ModuleSubmission.user_id.in_(user_ids),
                ModuleSubmission.status == ModuleSubmissionStatus.rejected,
            )
            .group_by(ModuleSubmission.user_id)
        )).all()
        rejected_counts = {uid: count for uid, count in rejected_rows}

    now = datetime.now(timezone.utc)
    return [
        {
            "id": str(u.id), "full_name": u.full_name, "email": u.email,
            "status": review.status, "feedback": review.feedback,
            "university": (
                aff_by_id[u.affiliation_id].name
                if u.affiliation_id and u.affiliation_id in aff_by_id
                else (profile.university or profile.graduated_university if profile else None)
            ),
            "city_of_residence": cities_by_id.get(profile.city_of_residence_id) if profile else None,
            "referred_by_ambassador_id": str(u.invited_by_id) if u.invited_by_id else None,
            "created_at": u.created_at,
            "submitted_at": review.submitted_at,
            "also_grant_role": profile.also_grant_role if profile else None,
            "rejected_modules_count": rejected_counts.get(u.id, 0),
            "has_rejected_modules": rejected_counts.get(u.id, 0) > 0,
            **_applicant_deadline_fields(review, now),
        }
        for u, review, profile in rows
    ]


@router.get("/applicants/{user_id}")
async def applicant_detail(
    user_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    # Approved applicants are promoted to `instructor`, so accept both roles here.
    user = (await db.execute(
        select(User).where(User.id == user_id, or_(User.roles.any("applicant"), User.roles.any("instructor")))
    )).scalars().first()
    if not user:
        raise HTTPException(status_code=404, detail="Applicant not found")
    profile = (await db.execute(select(ApplicantProfile).where(ApplicantProfile.user_id == user_id))).scalars().first()
    review = (await db.execute(select(ApplicationReview).where(ApplicationReview.user_id == user_id))).scalars().first()
    videos = (await db.execute(
        select(VideoSubmission).where(VideoSubmission.user_id == user_id).order_by(VideoSubmission.video_no)
    )).scalars().all()
    presentation = (await db.execute(
        select(PresentationSubmission).where(PresentationSubmission.user_id == user_id)
    )).scalars().first()
    assessment = (await db.execute(
        select(AssessmentSubmission).where(AssessmentSubmission.user_id == user_id)
    )).scalars().first()

    # The exact code typed at signup — sql/0017's users.invitation_code_used,
    # populated going forward by instructor_apply. Rows that predate that fix
    # (migrated from the legacy portal before the ETL carried this column
    # over, or created in the gap before this fix shipped) fall back to a
    # best-effort reconstruction: if they were referred by an ambassador, that
    # ambassador's own sharable invite_code — not the literal code typed, but
    # the closest recoverable equivalent.
    invite_code_used = user.invitation_code_used
    if not invite_code_used and user.invited_by_id:
        ambassador = (await db.execute(select(User).where(User.id == user.invited_by_id))).scalars().first()
        invite_code_used = ambassador.invite_code if ambassador else None

    # Expose checklist modules, items (grouped by section, matching the
    # reference admin_dashboard.html), progress, and submissions.
    from app.models.instructors.checklist import ChecklistModule, ChecklistItem, UserChecklistProgress
    from app.models.instructors.module_submission import ModuleSubmission

    modules = (await db.execute(select(ChecklistModule).order_by(ChecklistModule.sort_order))).scalars().all()
    module_ids = [m.id for m in modules]

    sections = (await db.execute(
        select(ModuleSection).where(ModuleSection.module_id.in_(module_ids)).order_by(ModuleSection.sort_order)
    )).scalars().all()
    sections_by_module: dict = {}
    for s in sections:
        sections_by_module.setdefault(s.module_id, []).append(s)

    items = (await db.execute(
        select(ChecklistItem).where(ChecklistItem.module_id.in_(module_ids)).order_by(ChecklistItem.sort_order)
    )).scalars().all()
    items_by_module = {}
    for it in items:
        items_by_module.setdefault(it.module_id, []).append(it)

    item_ids = [it.id for it in items]
    progress_rows = (await db.execute(
        select(UserChecklistProgress).where(
            UserChecklistProgress.user_id == user_id,
            UserChecklistProgress.checklist_item_id.in_(item_ids),
        )
    )).scalars().all()
    completed_ids = {p.checklist_item_id for p in progress_rows if p.is_completed}

    submissions = (await db.execute(
        select(ModuleSubmission).where(
            ModuleSubmission.user_id == user_id, ModuleSubmission.module_id.in_(module_ids)
        )
    )).scalars().all()
    submission_by_module = {s.module_id: s for s in submissions}

    def _item_out(it) -> dict:
        return {
            "id": str(it.id),
            "item_code": it.item_code,
            "title": it.title,
            "is_completed": it.id in completed_ids,
        }

    modules_data = []
    for m in modules:
        module_items = items_by_module.get(m.id, [])
        module_sections = sections_by_module.get(m.id, [])
        sub = submission_by_module.get(m.id)
        items_no_section = [it for it in module_items if it.section_id is None]
        modules_data.append({
            "id": str(m.id),
            "title": m.title,
            "sort_order": m.sort_order,
            # Flat list — kept for existing checked/total-count logic.
            "checklist_items": [_item_out(it) for it in module_items],
            # Section-grouped view, matching the reference admin_dashboard.html.
            "items_no_section": [_item_out(it) for it in items_no_section],
            "sections": [
                {
                    "id": str(sec.id),
                    "title": sec.title,
                    "items": [_item_out(it) for it in module_items if it.section_id == sec.id],
                }
                for sec in module_sections
            ],
            "submission": {
                "id": str(sub.id),
                "file_url": await storage.resolve_url(sub.bucket, sub.file_path, sub.file_url),
                "original_filename": sub.original_filename,
                "notes_text": sub.notes_text,
                "status": sub.status.value if sub.status else None,
                "feedback": sub.feedback,
            } if sub else None
        })

    # Raw `profile` used to serialize fine when `city_of_residence` was a
    # plain string; it's now `city_of_residence_id` (a FK, not a name) —
    # resolve it here under the same "city_of_residence" key the frontend
    # already reads, same pattern `_location_out` uses for `Location.city_id`
    # (resolve the FK to a name; `country` stays a raw ISO code either way —
    # that's the frontend's job to display, same as everywhere else).
    profile_out = None
    if profile:
        residence_city = (
            await db.get(City, profile.city_of_residence_id)
        ) if profile.city_of_residence_id else None
        profile_out = {c.name: getattr(profile, c.name) for c in ApplicantProfile.__table__.columns}
        profile_out["city_of_residence"] = residence_city.name if residence_city else None

        deliver_cities: list[str] = []
        if profile.deliver_city_ids:
            city_rows = (
                await db.execute(select(City).where(City.id.in_(profile.deliver_city_ids)))
            ).scalars().all()
            city_map = {c.id: c.name for c in city_rows}
            deliver_cities = [city_map[cid] for cid in profile.deliver_city_ids if cid in city_map]
        profile_out["deliver_cities"] = deliver_cities

        if isinstance(profile.pending_intern_details, dict):
            pending_copy = dict(profile.pending_intern_details)
            approve_data = pending_copy.get("approve") or {}
            if approve_data.get("city_id"):
                try:
                    pc = await db.get(City, uuid.UUID(str(approve_data["city_id"])))
                    pending_copy["work_city_name"] = pc.name if pc else None
                except ValueError:
                    pass
            profile_out["pending_intern_details"] = pending_copy

    referred_by = None
    if user.invited_by_id:
        ref = await db.get(User, user.invited_by_id)
        if ref:
            referred_by = {"id": str(ref.id), "full_name": ref.full_name, "email": ref.email}

    reviewer_name = None
    if review and review.admin_id:
        rev_admin = await db.get(User, review.admin_id)
        reviewer_name = rev_admin.full_name if rev_admin else None

    roles_list = user.role_values
    custom_answers = await get_user_custom_answers(db, user.id, audience="instructor")
    platform_footprint = await get_platform_footprint(
        db, user.email, user_id=user.id, exclude_user_id=user.id
    )

    return {
        "id": str(user.id),
        "full_name": user.full_name,
        "email": user.email,
        "phone": user.phone,
        "birthdate": user.birthdate.isoformat() if user.birthdate else None,
        "country": user.country,
        "city_other": user.city_other,
        "roles": roles_list,
        "card_id": format_card_id(user.card_number, roles_list) if user.card_number is not None else None,
        "created_at": user.created_at.isoformat() if user.created_at else None,
        "last_login_at": user.last_login_at.isoformat() if user.last_login_at else None,
        "invite_code_used": invite_code_used,
        "referred_by": referred_by,
        "cv_url": await storage.get_signed_url("cvs", profile.cv_path) if profile and profile.cv_path else None,
        "profile": profile_out,
        "review": {
            "status": review.status,
            "feedback": review.feedback,
            "created_at": review.created_at.isoformat() if review.created_at else None,
            "submitted_at": review.submitted_at.isoformat() if review.submitted_at else None,
            "reviewed_at": review.reviewed_at.isoformat() if review.reviewed_at else None,
            "phase_deadline": review.phase_deadline.isoformat() if review.phase_deadline else None,
            "extension_used": review.extension_used,
            "last_status_change_at": review.last_status_change_at.isoformat() if review.last_status_change_at else None,
            "reviewed_by_name": reviewer_name,
        } if review else None,
        "videos": videos,
        "presentation_link": presentation.video_link if presentation else None,
        "assessment": {
            "file_url": await storage.resolve_url(assessment.bucket, assessment.file_path, assessment.file_url),
            "google_drive_link": assessment.google_drive_link,
            "comments": assessment.comments,
            "submitted_at": assessment.submitted_at,
        } if assessment else None,
        "modules": modules_data,
        "custom_answers": custom_answers,
        "platform_footprint": platform_footprint,
    }


@router.put("/applicants/{user_id}/review")
async def review_applicant(
    user_id: uuid.UUID,
    body: AdminReviewUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """The applicant pipeline state machine (instructors/HANDOFF.md §4).
    Admin may only move an application out of `under_review`."""
    # Accept promoted instructors too so their (finalized) applications stay viewable;
    # the finalized guard below still blocks any re-review of approved/rejected.
    user = (await db.execute(
        select(User).where(User.id == user_id, or_(User.roles.any("applicant"), User.roles.any("instructor")))
    )).scalars().first()
    if not user:
        raise HTTPException(status_code=404, detail="Applicant not found")

    review = (await db.execute(select(ApplicationReview).where(ApplicationReview.user_id == user_id))).scalars().first()
    if not review:
        raise HTTPException(status_code=404, detail="Application review not found")
    if review.status in (ApplicationStatus.approved, ApplicationStatus.rejected):
        raise HTTPException(status_code=400, detail="Application is already finalized")

    # Safety net for the module-vs-whole-application reject mix-up: don't let
    # an application advance while one of its modules is still sitting on an
    # unresolved rejection (rejecting/reopening the whole app never touches
    # per-module status, so this can otherwise be advanced right past it).
    if body.status in (
        ApplicationStatus.phase_1_approved,
        ApplicationStatus.research_approved,
        ApplicationStatus.approved,
    ):
        rejected_module = (await db.execute(
            select(ModuleSubmission.id).where(
                ModuleSubmission.user_id == user_id,
                ModuleSubmission.status == ModuleSubmissionStatus.rejected,
            )
        )).scalars().first()
        if rejected_module:
            raise HTTPException(
                status_code=400,
                detail="Cannot advance this application while a module submission is still rejected and unresolved.",
            )

    review.status = body.status
    review.admin_id = current_user.id
    review.feedback = body.feedback
    review.reviewed_at = datetime.now(timezone.utc)
    review.last_status_change_at = datetime.now(timezone.utc)

    email_sent = None

    from app.services.instructors.deadlines import compute_phase_deadline, get_instructor_settings
    inst_settings = await get_instructor_settings(db)

    if body.status == ApplicationStatus.phase_1_approved:
        review.phase_deadline = compute_phase_deadline(inst_settings["instructor_deadline_presentation_days"])
        review.extension_used = False
        email_sent = await send_phase1_approval_email(user.email, user.full_name)

    elif body.status == ApplicationStatus.research_approved:
        review.phase_deadline = compute_phase_deadline(inst_settings["instructor_deadline_assessment_days"])
        review.extension_used = False

    elif body.status == ApplicationStatus.rejected:
        review.phase_deadline = None
        active_roles = [r for r in user.role_values if r != UserRole.applicant.value]
        if not active_roles:
            active_roles = [UserRole.student.value]
        user.roles = [UserRole(r) for r in active_roles]
        from app.services.email import send_applicant_rejected_email
        await send_applicant_rejected_email(user.email, user.full_name, body.feedback)

    elif body.status == ApplicationStatus.approved:
        review.phase_deadline = None
        profile = (await db.execute(select(ApplicantProfile).where(ApplicantProfile.user_id == user_id))).scalars().first()

        # Promote to instructor: strip 'applicant' and 'student' so they become clean
        # instructors without dual-role collisions, while preserving any ambassador or intern roles.
        kept = {r for r in user.role_values if r not in (UserRole.applicant.value, UserRole.student.value)}
        kept.add(UserRole.instructor.value)
        if profile and profile.also_grant_role:
            try:
                kept.add(UserRole(profile.also_grant_role).value)
            except ValueError:
                pass
        user.roles = [UserRole(r) for r in sorted(kept)]

        # Path 2 of the internship-letter flow (HANDOFF_INTERNSHIP.md):
        # onboard_application() stashed the letter details admin filled in
        # when routing this application to onboarding — replay them now,
        # automatically, in this same request. letter_date/ref_number
        # resolve fresh at this exact moment (approve_internship()'s own
        # behavior), not whatever they were at send-to-onboarding time.
        if profile and profile.also_grant_role == "intern" and profile.pending_intern_details:
            pending = profile.pending_intern_details
            approve_body = InternshipApprove(**pending["approve"])
            pending_start_date = date.fromisoformat(pending["start_date"]) if pending.get("start_date") else None
            await approve_internship(
                db, user=user,
                university_id_number=pending.get("university_id_number"),
                start_date=pending_start_date, department=None, approve=approve_body,
            )

        # Shared with the lazy/signing paths (routers/instructors/instructor.py)
        # so a missing city — and the correct residence country — is
        # resolved the same way everywhere.
        living_area, living_country = await _resolve_living_area(db, user)

        # Frozen the moment approval grants the role — this, not date.today(),
        # is what the contract's date prints from from here on (bug fix,
        # 2026-08-17; see instructor.py::_ensure_contract).
        instructor_since = datetime.now(timezone.utc).date()
        contract_date = format_contract_date(instructor_since)
        contract_bytes = await asyncio.to_thread(
            generate_contract_pdf, user.full_name, living_area, living_country, contract_date=contract_date
        )
        contract_bucket, contract_path = "contracts", f"{user_id}/agreement.pdf"
        contract_url = await storage.upload_file(contract_bucket, contract_path, contract_bytes, "application/pdf")

        applicant = (await db.execute(
            select(ApplicantProfile).where(ApplicantProfile.user_id == user_id)
        )).scalars().first()

        inst_profile = (await db.execute(
            select(InstructorProfile).where(InstructorProfile.user_id == user_id)
        )).scalars().first()
        if inst_profile:
            inst_profile.contract_url = contract_url
            inst_profile.contract_path = contract_path
            if inst_profile.instructor_since is None:
                inst_profile.instructor_since = instructor_since
            if applicant:
                if not inst_profile.nationality and applicant.nationality:
                    inst_profile.nationality = applicant.nationality
                if not inst_profile.work_status and applicant.work_status:
                    inst_profile.work_status = applicant.work_status
                if not inst_profile.fluent_languages and applicant.fluent_languages:
                    inst_profile.fluent_languages = applicant.fluent_languages
                if not inst_profile.graduated_university:
                    inst_profile.graduated_university = applicant.graduated_university or applicant.university
        else:
            db.add(InstructorProfile(
                user_id=user_id,
                contract_url=contract_url,
                contract_path=contract_path,
                instructor_since=instructor_since,
                nationality=applicant.nationality if applicant else None,
                work_status=applicant.work_status if applicant else None,
                fluent_languages=applicant.fluent_languages if applicant else None,
                graduated_university=(applicant.graduated_university or applicant.university) if applicant else None,
            ))

        # Completion certificate auto-fires here — this approval is the one clean,
        # already-existing event for it (PLAN §8.2). Role-generic generator, same
        # one used for the interns-admin manual trigger (routers/interns/admin.py).
        # Rendered from the editable `instructor_completion` system template
        # (seeded by migration a3f7c91d0037) so admins can change the wording
        # without a code change — same pattern as `workshop_delivery` in
        # payments.py. Falls back to the original hardcoded wording if the
        # template row is somehow missing (e.g. migration not yet applied).
        cert_template = (await db.execute(
            select(DocumentTemplate).where(DocumentTemplate.key == "instructor_completion")
        )).scalars().first()
        cert_body = (cert_template.body_text if cert_template else "Instructor Program") \
            .replace("{name}", escape(user.full_name))
        cert_bytes = generate_completion_certificate_pdf(user.full_name, cert_body)
        cert_bucket, cert_path = "certificates", f"{user_id}/instructor_completion.pdf"
        cert_url = await storage.upload_file(cert_bucket, cert_path, cert_bytes, "application/pdf")
        db.add(Certificate(
            user_id=user_id, type=CertificateType.instructor_completion, file_url=cert_url,
            bucket=cert_bucket, file_path=cert_path, generated_by=current_user.id,
        ))

        email_sent = await send_approval_credentials_email(
            user.email, user.full_name, contract_pdf=contract_bytes
        )

        if user.invited_by_id:
            await award_points(db, user.invited_by_id, 1000, f"Recruited instructor: {user.full_name}")
            await notify(db, user.invited_by_id, "Instructor Approved!",
                         f"{user.full_name}, whom you referred, was approved as an instructor — you earned points.", type="ambassador")

    # research_approved (Phase-2 gate) + rejected: no email, by design — the
    # applicant checks the portal for those (matches the source pipeline).

    await db.commit()
    return {"status": review.status, "email_sent": email_sent}


@router.put("/applicants/{user_id}/modules/{module_id}/review")
async def review_module_submission(
    user_id: uuid.UUID,
    module_id: uuid.UUID,
    body: ModuleSubmissionDecision,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Per-module PDF approve/reject + reviewer note (assessment page)."""
    sub = (await db.execute(
        select(ModuleSubmission).where(
            ModuleSubmission.user_id == user_id, ModuleSubmission.module_id == module_id
        )
    )).scalars().first()
    if not sub:
        raise HTTPException(status_code=404, detail="Module submission not found")
    sub.status = body.status
    sub.feedback = body.feedback
    sub.reviewed_at = datetime.now(timezone.utc)
    sub.reviewer_admin_id = current_user.id

    if body.status == ModuleSubmissionStatus.rejected:
        rev = (await db.execute(select(ApplicationReview).where(ApplicationReview.user_id == user_id))).scalars().first()
        if rev:
            from app.services.instructors.deadlines import compute_phase_deadline, get_instructor_settings
            from app.services.email import send_applicant_revision_requested_email
            inst_settings = await get_instructor_settings(db)
            rev_days = inst_settings["instructor_deadline_revision_days"]
            rev.status = ApplicationStatus.in_progress
            rev.feedback = body.feedback
            rev.phase_deadline = compute_phase_deadline(rev_days)
            rev.extension_used = False
            rev.last_status_change_at = datetime.now(timezone.utc)
            rev_user = await db.get(User, user_id)
            if rev_user:
                await send_applicant_revision_requested_email(
                    rev_user.email,
                    rev_user.full_name,
                    body.feedback or "A module submission was rejected. Please review feedback and resubmit.",
                    rev_days,
                )

    await db.commit()
    return {"module_id": str(module_id), "status": sub.status.value, "feedback": sub.feedback}


@router.delete("/applicants/{user_id}")
async def delete_applicant(
    user_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    """Delete an applicant account and everything hanging off it (FK cascades
    cover reviews/videos/modules/submissions/checklist progress)."""
    user = (await db.execute(select(User).where(User.id == user_id, User.roles.any("applicant")))).scalars().first()
    if not user:
        raise HTTPException(status_code=404, detail="Applicant not found")
    await db.delete(user)
    await db.commit()
    return {"status": "deleted"}


@router.get("/applicants/{user_id}/dossier")
async def export_applicant_dossier(
    user_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    """Consolidated PDF: cover + one divider per module + each module's uploaded
    PDF merged in (the source's "Export Consolidated PDF")."""
    user = (await db.execute(
        select(User).where(User.id == user_id, or_(User.roles.any("applicant"), User.roles.any("instructor")))
    )).scalars().first()
    if not user:
        raise HTTPException(status_code=404, detail="Applicant not found")
    review = (await db.execute(select(ApplicationReview).where(ApplicationReview.user_id == user_id))).scalars().first()
    profile = (await db.execute(select(ApplicantProfile).where(ApplicantProfile.user_id == user_id))).scalars().first()

    mods = (await db.execute(select(ChecklistModule).order_by(ChecklistModule.sort_order))).scalars().all()
    subs = (await db.execute(
        select(ModuleSubmission).where(ModuleSubmission.user_id == user_id)
    )).scalars().all()
    sub_by_module = {s.module_id: s for s in subs}

    modules_payload = []
    cv_pdf_bytes = None
    cv_filename = None
    async with httpx.AsyncClient(timeout=30) as client:
        for m in mods:
            sub = sub_by_module.get(m.id)
            pdf_bytes = None
            if sub and sub.file_url and (sub.original_filename or "").lower().endswith(".pdf"):
                try:
                    resp = await client.get(sub.file_url)
                    if resp.status_code == 200:
                        pdf_bytes = resp.content
                except Exception:  # noqa: BLE001 — unreachable/expired URL, divider still lists it
                    pdf_bytes = None
            modules_payload.append({
                "title": m.title,
                "status": sub.status.value if sub else None,
                "filename": sub.original_filename if sub else None,
                "pdf_bytes": pdf_bytes,
            })

        if profile and profile.cv_path:
            cv_filename = profile.cv_path.split("/")[-1]
            if profile.cv_path.lower().endswith(".pdf"):
                try:
                    cv_url = await storage.get_signed_url("cvs", profile.cv_path)
                    if cv_url:
                        resp = await client.get(cv_url)
                        if resp.status_code == 200:
                            cv_pdf_bytes = resp.content
                except Exception:
                    cv_pdf_bytes = None

    profile_lines: list[str] = []
    if user.phone:
        profile_lines.append(f"Phone: {user.phone}")
    if user.birthdate:
        profile_lines.append(f"Date of birth: {user.birthdate.isoformat()}")
    if user.country:
        profile_lines.append(f"Country: {user.country}")
    if profile:
        if profile.nationality:
            profile_lines.append(f"Nationality: {profile.nationality}")
        if profile.work_status:
            profile_lines.append(f"Work status: {profile.work_status}")
        if profile.fluent_languages:
            profile_lines.append(f"Languages: {', '.join(profile.fluent_languages)}")
        if profile.city_of_residence_id:
            rc = await db.get(City, profile.city_of_residence_id)
            if rc:
                profile_lines.append(f"City of residence: {rc.name}")
        if profile.deliver_city_ids:
            dc_rows = (await db.execute(select(City).where(City.id.in_(profile.deliver_city_ids)))).scalars().all()
            if dc_rows:
                profile_lines.append(f"Delivery cities: {', '.join(c.name for c in dc_rows)}")
        if profile.graduated_university or profile.university:
            profile_lines.append(f"University: {profile.graduated_university or profile.university}")
        if profile.highest_degree:
            deg = profile.highest_degree_other if profile.highest_degree == "other" and profile.highest_degree_other else profile.highest_degree
            profile_lines.append(f"Highest degree: {deg}")
        if profile.background_areas:
            profile_lines.append(f"Background: {', '.join(profile.background_areas)}")
        profile_lines.append(f"Own transportation: {'Yes' if profile.has_own_transportation else 'No'}")
    if user.invitation_code_used:
        profile_lines.append(f"Invite code used: {user.invitation_code_used}")

    pdf = await asyncio.to_thread(
        build_applicant_dossier_pdf,
        user.full_name, user.email,
        review.status.value if review else "in_progress",
        modules_payload,
        profile_lines=profile_lines,
        cv_pdf_bytes=cv_pdf_bytes,
        cv_filename=cv_filename,
    )
    safe = "".join(c for c in user.full_name if c.isalnum() or c in " -_").strip().replace(" ", "_")
    return Response(
        content=pdf, media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="dossier_{safe or user_id}.pdf"'},
    )


# ── Invitation codes ───────────────────────────────────────────

@router.get("/invitations")
async def list_invitations(db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)):
    # kind='instructor' only (2026-08-13) — student batch codes are ops-
    # managed at /lms/admin/invite-codes and must not appear here, where
    # editing one would silently change a school's signup code.
    rows = (await db.execute(
        select(InvitationCode).where(InvitationCode.kind == "instructor")
        .order_by(InvitationCode.created_at.desc())
    )).scalars().all()
    return rows


@router.post("/invitations", status_code=201)
async def create_invitation(
    body: InvitationCodeCreate, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    new_code = body.code.strip().upper()
    if not new_code:
        raise HTTPException(status_code=400, detail="Code can't be blank")
    # Global pre-check (both pools share one UNIQUE) — same as the
    # student-pool create, so a duplicate 409s instead of 500ing.
    if (await db.execute(
        select(InvitationCode).where(InvitationCode.code == new_code)
    )).scalars().first() is not None:
        raise HTTPException(status_code=409, detail="That code already exists")
    code = InvitationCode(
        code=new_code, max_uses=body.max_uses, is_active=body.is_active, kind="instructor",
    )
    db.add(code)
    await db.commit()
    await db.refresh(code)
    return code


@router.put("/invitations/{invitation_id}")
async def update_invitation(
    invitation_id: uuid.UUID, body: InvitationCodeUpdate,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin),
):
    code = (await db.execute(select(InvitationCode).where(InvitationCode.id == invitation_id))).scalars().first()
    if not code:
        raise HTTPException(status_code=404, detail="Invitation code not found")
    updates = body.model_dump(exclude_unset=True)
    # Same normalize + clash + in-use discipline as the student-pool PATCH
    # (routers/lms/admin.py::update_invite_code): codes are matched as
    # UPPER (services/invitations.py), so storing anything else bricks the
    # batch, and renaming a used code orphans already-stamped signups.
    if "code" in updates and updates["code"]:
        new_code = updates["code"].strip().upper()
        if not new_code:
            raise HTTPException(status_code=400, detail="Code can't be blank")
        if new_code != code.code:
            clash = (await db.execute(
                select(InvitationCode).where(InvitationCode.code == new_code)
            )).scalars().first()
            if clash is not None:
                raise HTTPException(status_code=409, detail="That code already exists")
            if await db.scalar(
                select(func.count()).select_from(User).where(User.invitation_code_used == code.code)
            ):
                raise HTTPException(
                    status_code=409,
                    detail="This code has already been used to sign up — change its label instead of its code.",
                )
        updates["code"] = new_code
    for field, value in updates.items():
        setattr(code, field, value)
    await db.commit()
    await db.refresh(code)
    return code


@router.delete("/invitations/{invitation_id}")
async def delete_invitation(
    invitation_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    code = (await db.execute(select(InvitationCode).where(InvitationCode.id == invitation_id))).scalars().first()
    if not code:
        raise HTTPException(status_code=404, detail="Invitation code not found")
    await db.delete(code)
    await db.commit()
    return {"status": "deleted"}


# ── Facilitator accounts (admin-created only — no public signup) ─

@router.get("/facilitators")
async def list_facilitators(db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)):
    rows = (await db.execute(
        select(User).where(User.roles.any("facilitator")).order_by(User.created_at.desc())
    )).scalars().all()
    return [{"id": str(u.id), "full_name": u.full_name, "email": u.email, "created_at": u.created_at} for u in rows]


@router.post("/facilitators", status_code=201)
async def create_facilitator(
    body: FacilitatorCreate, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    existing = (await db.execute(select(User.id).where(user_email_matches(body.email)))).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    user = User(
        full_name=body.full_name, email=normalize_user_email(body.email), password_hash=get_password_hash(body.password),
        roles=[UserRole.facilitator], status="active", must_change_password=False,
    )
    db.add(user)
    await db.flush()
    await ensure_card_number(db, user)
    await db.commit()
    await db.refresh(user)
    return {"id": str(user.id), "full_name": user.full_name, "email": user.email}


# ── Instructor directory ──────────────────────────────────────

async def _hydrate_instructors(
    db: AsyncSession,
    rows: list[tuple[User, ApplicantProfile | None]],
) -> list[dict]:
    if not rows:
        return []
    needed: set[uuid.UUID] = set()
    for u, p in rows:
        if u.city_id:
            needed.add(u.city_id)
        if p and p.city_of_residence_id:
            needed.add(p.city_of_residence_id)
        needed.update(p.deliver_city_ids or [] if p else [])
    city_names: dict[uuid.UUID, str] = {}
    city_countries: dict[uuid.UUID, str] = {}
    if needed:
        found = (await db.execute(select(City).where(City.id.in_(needed)))).scalars().all()
        city_names = {c.id: c.name for c in found}
        city_countries = {c.id: c.country for c in found}

    user_ids = [u.id for u, _ in rows]
    bank_rows = (await db.execute(
        select(InstructorBankDetails).where(InstructorBankDetails.user_id.in_(user_ids))
    )).scalars().all()
    bank_complete = {b.user_id: b.is_complete for b in bank_rows}

    docs_by_user: dict[uuid.UUID, list[InstructorDocument]] = {}
    doc_rows = (await db.execute(
        select(InstructorDocument).where(InstructorDocument.user_id.in_(user_ids))
    )).scalars().all()
    for doc in doc_rows:
        docs_by_user.setdefault(doc.user_id, []).append(doc)

    nationality_by_user: dict[uuid.UUID, str | None] = {}
    inst_profiles = (await db.execute(
        select(InstructorProfile).where(InstructorProfile.user_id.in_(user_ids))
    )).scalars().all()
    for ip in inst_profiles:
        if ip.nationality:
            nationality_by_user[ip.user_id] = ip.nationality

    out = []
    for u, p in rows:
        deliver_ids = list(p.deliver_city_ids or []) if p else []
        city_id = u.city_id or (p.city_of_residence_id if p else None)
        residence_country = city_countries.get(city_id) if city_id else None
        nationality = nationality_by_user.get(u.id) or (p.nationality if p and p.nationality else None)
        compliance = evaluate_instructor_compliance(
            u, docs_by_user.get(u.id, []), city_country=residence_country, nationality=nationality
        )
        out.append({
            "id": str(u.id), "full_name": u.full_name, "email": u.email, "status": u.status,
            "linkedin_url": u.linkedin_url, "created_at": u.created_at,
            "city_id": str(city_id) if city_id else None,
            "city_name": city_names.get(city_id) if city_id else u.city_other,
            "deliver_city_ids": [str(i) for i in deliver_ids if i in city_names],
            "deliver_city_names": [city_names[i] for i in deliver_ids if i in city_names],
            "bank_details_complete": bank_complete.get(u.id, False),
            "docs_compliance": {
                "is_complete": compliance["is_complete"],
                "is_uae_resident": compliance["is_uae_resident"],
                "is_uae_national": compliance["is_uae_national"],
                "uploaded_count": compliance["uploaded_count"],
                "total_required": compliance["total_required"],
                "missing_docs": compliance["missing_docs"],
            },
        })
    return out


@router.get("/instructors/paged", response_model=PaginatedResponse[dict])
async def list_instructors_paged(
    q: str | None = None,
    status: str | None = None,
    city_id: str | None = None,
    deliver_city_id: str | None = None,
    bank_complete: bool | None = None,
    docs_complete: bool | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    stmt = (
        select(User, ApplicantProfile)
        .outerjoin(ApplicantProfile, ApplicantProfile.user_id == User.id)
        .where(User.roles.any("instructor"))
    )
    if status and status != "all":
        stmt = stmt.where(User.status == status)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(or_(User.full_name.ilike(pat), User.email.ilike(pat)))
    stmt = stmt.order_by(User.created_at.desc())

    # Fast SQL pagination when no computed filter is applied
    if not city_id and not deliver_city_id and bank_complete is None and docs_complete is None:
        total = int((await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar() or 0)
        page_rows = list((await db.execute(stmt.offset(offset).limit(safe_size))).all())
        items = await _hydrate_instructors(db, page_rows)
        return build_page(items, total=total, page=safe_page, page_size=safe_size)

    all_rows = list((await db.execute(stmt)).all())
    hydrated = await _hydrate_instructors(db, all_rows)
    if city_id:
        hydrated = [r for r in hydrated if r["city_id"] == city_id]
    if deliver_city_id:
        hydrated = [r for r in hydrated if deliver_city_id in r["deliver_city_ids"]]
    if bank_complete is not None:
        hydrated = [r for r in hydrated if r["bank_details_complete"] is bank_complete]
    if docs_complete is not None:
        hydrated = [r for r in hydrated if r["docs_compliance"]["is_complete"] is docs_complete]
    return slice_page(hydrated, page=safe_page, page_size=safe_size)


@router.get("/instructors")
async def list_instructors(db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)):
    """Instructor directory, with the city fields the admin list filters on."""
    rows = list((await db.execute(
        select(User, ApplicantProfile)
        .outerjoin(ApplicantProfile, ApplicantProfile.user_id == User.id)
        .where(User.roles.any("instructor"))
        .order_by(User.created_at.desc())
    )).all())
    return await _hydrate_instructors(db, rows)


@router.get("/instructors/{user_id}")
async def instructor_detail(
    user_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    user = (await db.execute(select(User).where(User.id == user_id, User.roles.any("instructor")))).scalars().first()
    if not user:
        raise HTTPException(status_code=404, detail="Instructor not found")
    profile = (await db.execute(select(InstructorProfile).where(InstructorProfile.user_id == user_id))).scalars().first()
    documents = (await db.execute(select(InstructorDocument).where(InstructorDocument.user_id == user_id))).scalars().all()
    return {
        "id": str(user.id), "full_name": user.full_name, "email": user.email, "status": user.status,
        "profile": profile, "documents": documents,
    }


@router.get("/instructors/{user_id}/bank-details", response_model=BankDetailsOut)
async def instructor_bank_details(
    user_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_admin)
):
    user = (await db.execute(select(User.id).where(User.id == user_id, User.roles.any("instructor")))).first()
    if not user:
        raise HTTPException(status_code=404, detail="Instructor not found")
    bank = (await db.execute(
        select(InstructorBankDetails).where(InstructorBankDetails.user_id == user_id)
    )).scalars().first()
    return bank or BankDetailsOut()


@router.get("/instructors/{user_id}/documents-compliance")
async def get_instructor_documents_compliance(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Return full documents compliance checklist & other documents for an instructor."""
    user = (await db.execute(select(User).where(User.id == user_id, User.roles.any("instructor")))).scalars().first()
    if not user:
        raise HTTPException(status_code=404, detail="Instructor not found")

    profile = (await db.execute(select(ApplicantProfile).where(ApplicantProfile.user_id == user_id))).scalars().first()
    inst_profile = (await db.execute(select(InstructorProfile).where(InstructorProfile.user_id == user_id))).scalars().first()
    nationality = (inst_profile.nationality if inst_profile and inst_profile.nationality else None) or (profile.nationality if profile and profile.nationality else None)
    city_id = user.city_id or (profile.city_of_residence_id if profile else None)
    city_country = None
    if city_id:
        city = await db.get(City, city_id)
        if city:
            city_country = city.country

    docs = (await db.execute(
        select(InstructorDocument).where(InstructorDocument.user_id == user_id).order_by(InstructorDocument.uploaded_at.desc())
    )).scalars().all()

    for doc in docs:
        doc.file_url = await storage.resolve_url(doc.bucket, doc.file_path, doc.file_url)

    return evaluate_instructor_compliance(user, docs, city_country=city_country, nationality=nationality)


@router.get("/instructors/{user_id}/documents/zip")
async def download_instructor_documents_zip(
    user_id: uuid.UUID,
    include_generated: bool = False,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Download all uploaded documents for an instructor bundled into a ZIP archive."""
    zip_bytes, zip_filename = await build_user_documents_zip(
        user_id=user_id, db=db, include_generated=include_generated
    )
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{zip_filename}"'},
    )


@router.post("/instructors/documents/batch-zip")
async def download_batch_instructor_documents_zip(
    body: BatchDocumentsZipRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Download documents for multiple instructors bundled into a single ZIP with per-instructor folders."""
    zip_bytes, zip_filename = await build_multi_users_documents_zip(
        user_ids=body.user_ids,
        db=db,
        include_generated=body.include_generated,
        document_types=body.document_types,
    )
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{zip_filename}"'},
    )


# Settings moved to app.routers.admin.settings
