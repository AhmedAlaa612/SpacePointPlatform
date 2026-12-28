import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.core.dependencies import get_current_active_user, require_applicant
from app.core.security import create_access_token, create_refresh_token
from app.db.session import get_db
from app.models.enums import ApplicationStatus, ModuleSubmissionStatus, UserRole, VideoSubmissionStatus
from app.models.instructors.applicant_profile import ApplicantProfile
from app.models.instructors.application_review import ApplicationReview
from app.models.instructors.checklist import ChecklistItem, ChecklistModule, ModuleSection, UserChecklistProgress
from app.models.instructors.module_submission import ModuleSubmission
from app.models.instructors.assessment_submission import AssessmentSubmission
from app.models.instructors.presentation_submission import PresentationSubmission
from app.models.instructors.video_submission import VideoSubmission
from app.models.user import User
from app.services.instructors.application_videos import get_configured_videos
from app.schemas.instructors.applicant import (
    ApplicationStatusOut,
    AssessmentSubmissionOut,
    ChecklistItemProgressOut,
    ChecklistModuleOut,
    IntakeEligibilityOut,
    ModuleSectionOut,
    ModuleSubmissionOut,
    PresentationSubmit,
    StudentInstructorApply,
    VideoSubmissionOut,
    VideoSummaryUpdate,
)
from app.services import storage
from app.services.email import send_applicant_extension_granted_email
from app.services.instructors.deadlines import (
    compute_phase_deadline,
    get_instructor_settings,
    is_student_eligible_to_apply,
)
from app.services.invitations import resolve_invite_code
from app.services.notification import create_notification as notify

router = APIRouter(tags=["instructors-applicant"])

MIN_SUMMARY_WORDS = 200

# ── Phase 2: 10 Questions Assessment (unlocked on research_approved) ──
ASSESSMENT_QUESTIONS = [
    {"category_id": "CAT-01", "category_name": "Subsystem Block Diagram and Analysis", "question_id": "CAT-01-Q01",
     "task": "Draw a block diagram of a typical CubeSat Electrical Power System (EPS).",
     "follow_up": "After creating your diagram, identify which critical component might be missing and explain why it is essential for safe and efficient power distribution."},
    {"category_id": "CAT-02", "category_name": "Subsystem Sizing and Engineering Calculation", "question_id": "CAT-02-Q02",
     "task": "Calculate the minimum theoretical battery capacity required for a CubeSat that consumes an average of 4 W during a 35-minute eclipse. The battery operates at 7.4 V, and the depth of discharge is limited to 30%.",
     "follow_up": "Explain what safety margin you would apply when selecting the actual battery."},
    {"category_id": "CAT-03", "category_name": "Identifying the Most Critical Subsystem", "question_id": "CAT-03-Q01",
     "task": "If a satellite beacon is triggered via telecommand from the ground, which subsystem is most critical in ensuring the beacon can be activated successfully?",
     "follow_up": "Explain your reasoning."},
    {"category_id": "CAT-04", "category_name": "Subsystem Anomaly Troubleshooting", "question_id": "CAT-04-Q02",
     "task": "During payload operation, the CubeSat onboard computer repeatedly resets. The resets do not occur when the payload is switched off.",
     "follow_up": "Propose a troubleshooting plan to isolate and fix the issue, considering power stability, electrical noise, software faults, watchdog behavior, and thermal conditions."},
    {"category_id": "CAT-05", "category_name": "Environmental and Qualification Test Planning", "question_id": "CAT-05-Q01",
     "task": "Your team suspects the satellite's payload is highly sensitive to extreme temperature swings.",
     "follow_up": "Design a simple thermal cycling test plan and justify the temperature ranges, duration of tests, and expected outcomes."},
    {"category_id": "CAT-06", "category_name": "Mission Risk Identification and Mitigation", "question_id": "CAT-06-Q02",
     "task": "List three major risks that a CubeSat faces during launch, separation, and early orbit operations.",
     "follow_up": "Suggest at least one specific mitigation strategy for each risk and explain why you chose those strategies."},
    {"category_id": "CAT-07", "category_name": "Failed Mission or Subsystem Evaluation", "question_id": "CAT-07-Q02",
     "task": "Evaluate a case study where a CubeSat mission ended early because the batteries could not maintain sufficient charge during eclipse periods.",
     "follow_up": "How would you restructure the CubeSat's EPS design or operational procedures to prevent a similar failure in future missions?"},
    {"category_id": "CAT-08", "category_name": "Concept of Operations Development", "question_id": "CAT-08-Q02",
     "task": "If you were to draft a Concept of Operations for a 3U Earth-imaging CubeSat, what mission phases would you include and why?",
     "follow_up": "Be specific about target selection, attitude control, image capture, data storage, downlink windows, and power management."},
    {"category_id": "CAT-09", "category_name": "Ground-Station Data Interpretation and Diagnosis", "question_id": "CAT-09-Q01",
     "task": "Your ground station logs indicate intermittent data loss and unexpected signal-strength variations.",
     "follow_up": "What factors could be causing these issues, and how would you systematically diagnose and resolve them?"},
    {"category_id": "CAT-10", "category_name": "Space Mission Case Study and Improvement", "question_id": "CAT-10-Q01",
     "task": "Choose one UAE CubeSat or satellite mission that interests you.",
     "follow_up": "How did the design of this mission's subsystems reflect specific objectives or constraints? Propose one improvement or addition to enhance the mission's success if it were re-launched today."},
]


async def _get_review(db: AsyncSession, user_id: uuid.UUID) -> ApplicationReview:
    review = (await db.execute(select(ApplicationReview).where(ApplicationReview.user_id == user_id))).scalars().first()
    if not review:
        raise HTTPException(status_code=404, detail="Application not found")
    return review


async def _get_also_grant_role(db: AsyncSession, user_id: uuid.UUID) -> str | None:
    return (
        await db.execute(
            select(ApplicantProfile.also_grant_role).where(ApplicantProfile.user_id == user_id)
        )
    ).scalar_one_or_none()


async def _all_videos_submitted(db: AsyncSession, user_id: uuid.UUID) -> bool:
    rows = (await db.execute(select(VideoSubmission).where(VideoSubmission.user_id == user_id))).scalars().all()
    return len(rows) > 0 and all(v.status == VideoSubmissionStatus.submitted for v in rows)


async def _all_modules_submitted(db: AsyncSession, user_id: uuid.UUID) -> bool:
    total = (await db.execute(select(ChecklistModule.id))).scalars().all()
    if not total:
        return False
    submitted = (await db.execute(
        select(ModuleSubmission.module_id).where(
            ModuleSubmission.user_id == user_id,
            ModuleSubmission.status != ModuleSubmissionStatus.rejected,
        )
    )).scalars().all()
    return set(total) <= set(submitted)


# ── Phase 1: video summaries ──────────────────────────────────

@router.get("/videos", response_model=list[VideoSubmissionOut])
async def list_videos(db: AsyncSession = Depends(get_db), current_user: User = Depends(require_applicant)):
    rows = (await db.execute(
        select(VideoSubmission).where(VideoSubmission.user_id == current_user.id).order_by(VideoSubmission.video_no)
    )).scalars().all()
    videos = await get_configured_videos(db)
    video_urls = [v["url"] for v in videos]
    if not rows:
        rows = [VideoSubmission(user_id=current_user.id, video_no=v["video_no"], youtube_url=v["url"]) for v in videos]
        db.add_all(rows)
        await db.commit()
        for r in rows:
            await db.refresh(r)
    else:
        # Backfill missing URLs for rows created before the URL was seeded
        dirty = False
        for row in rows:
            if not row.youtube_url and row.video_no <= len(video_urls):
                row.youtube_url = video_urls[row.video_no - 1]
                dirty = True
        if dirty:
            await db.commit()
            for r in rows:
                await db.refresh(r)
    return list(rows)


@router.put("/videos/{video_no}", response_model=VideoSubmissionOut)
async def update_video(
    video_no: int,
    body: VideoSummaryUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_applicant),
):
    video = (await db.execute(
        select(VideoSubmission).where(VideoSubmission.user_id == current_user.id, VideoSubmission.video_no == video_no)
    )).scalars().first()
    if not video:
        raise HTTPException(status_code=404, detail="Video not found")

    word_count = len((body.summary_text or "").split())
    video.youtube_url = body.youtube_url
    video.summary_text = body.summary_text
    video.word_count = word_count

    if body.submit:
        if word_count < MIN_SUMMARY_WORDS:
            raise HTTPException(status_code=400, detail=f"Summary must be at least {MIN_SUMMARY_WORDS} words")
        video.status = VideoSubmissionStatus.submitted
        video.submitted_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(video)
    return video


# ── Phase 1: checklist modules ────────────────────────────────

@router.get("/modules", response_model=list[ChecklistModuleOut])
async def list_modules(db: AsyncSession = Depends(get_db), current_user: User = Depends(require_applicant)):
    modules = (await db.execute(select(ChecklistModule).order_by(ChecklistModule.sort_order))).scalars().all()
    module_ids = [m.id for m in modules]

    items = (await db.execute(select(ChecklistItem).where(ChecklistItem.module_id.in_(module_ids)))).scalars().all()
    items_by_module: dict[uuid.UUID, list] = {}
    for it in items:
        items_by_module.setdefault(it.module_id, []).append(it)

    item_ids = [it.id for it in items]
    progress_rows = (await db.execute(
        select(UserChecklistProgress).where(
            UserChecklistProgress.user_id == current_user.id,
            UserChecklistProgress.checklist_item_id.in_(item_ids),
        )
    )).scalars().all()
    completed_ids = {p.checklist_item_id for p in progress_rows if p.is_completed}

    submissions = (await db.execute(
        select(ModuleSubmission).where(
            ModuleSubmission.user_id == current_user.id, ModuleSubmission.module_id.in_(module_ids)
        )
    )).scalars().all()
    submission_by_module = {s.module_id: s for s in submissions}

    out = []
    for m in modules:
        mod_items = items_by_module.get(m.id, [])
        sub = submission_by_module.get(m.id)
        out.append(ChecklistModuleOut(
            id=m.id,
            title=m.title,
            sort_order=m.sort_order,
            item_count=len(mod_items),
            completed_count=sum(1 for it in mod_items if it.id in completed_ids),
            submission_status=sub.status if sub else None,
            submission_feedback=sub.feedback if sub else None,
        ))
    return out


@router.get("/modules/{module_id}", response_model=ChecklistModuleOut)
async def module_detail(
    module_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_applicant)
):
    module = (await db.execute(select(ChecklistModule).where(ChecklistModule.id == module_id))).scalars().first()
    if not module:
        raise HTTPException(status_code=404, detail="Module not found")

    sections = (await db.execute(
        select(ModuleSection).where(ModuleSection.module_id == module_id).order_by(ModuleSection.sort_order)
    )).scalars().all()
    items = (await db.execute(
        select(ChecklistItem).where(ChecklistItem.module_id == module_id).order_by(ChecklistItem.sort_order)
    )).scalars().all()
    progress_rows = (await db.execute(
        select(UserChecklistProgress).where(
            UserChecklistProgress.user_id == current_user.id,
            UserChecklistProgress.checklist_item_id.in_([it.id for it in items]),
        )
    )).scalars().all()
    completed_ids = {p.checklist_item_id for p in progress_rows if p.is_completed}

    def _item_out(it: ChecklistItem) -> ChecklistItemProgressOut:
        return ChecklistItemProgressOut(
            id=it.id, item_code=it.item_code, title=it.title, description=it.description,
            is_required=it.is_required, is_completed=it.id in completed_ids,
        )

    section_groups: list[ModuleSectionOut] = []
    no_section_items = [it for it in items if it.section_id is None]
    if no_section_items:
        section_groups.append(ModuleSectionOut(id=None, title=None, items=[_item_out(it) for it in no_section_items]))
    for sec in sections:
        sec_items = [it for it in items if it.section_id == sec.id]
        section_groups.append(ModuleSectionOut(id=sec.id, title=sec.title, items=[_item_out(it) for it in sec_items]))

    sub = (await db.execute(
        select(ModuleSubmission).where(ModuleSubmission.user_id == current_user.id, ModuleSubmission.module_id == module_id)
    )).scalars().first()

    return ChecklistModuleOut(
        id=module.id, title=module.title, sort_order=module.sort_order, sections=section_groups,
        item_count=len(items), completed_count=sum(1 for it in items if it.id in completed_ids),
        submission_status=sub.status if sub else None, submission_feedback=sub.feedback if sub else None,
    )


@router.put("/checklist/items/{item_id}/toggle")
async def toggle_checklist_item(
    item_id: uuid.UUID, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_applicant)
):
    item = (await db.execute(select(ChecklistItem).where(ChecklistItem.id == item_id))).scalars().first()
    if not item:
        raise HTTPException(status_code=404, detail="Checklist item not found")

    progress = (await db.execute(
        select(UserChecklistProgress).where(
            UserChecklistProgress.user_id == current_user.id, UserChecklistProgress.checklist_item_id == item_id
        )
    )).scalars().first()
    if not progress:
        progress = UserChecklistProgress(user_id=current_user.id, checklist_item_id=item_id, is_completed=True)
        db.add(progress)
    else:
        progress.is_completed = not progress.is_completed

    await db.commit()
    return {"id": str(item_id), "is_completed": progress.is_completed}


@router.post("/modules/{module_id}/submit", response_model=ModuleSubmissionOut)
async def submit_module(
    module_id: uuid.UUID,
    file: UploadFile,
    notes_text: str | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_applicant),
):
    if not await _all_videos_submitted(db, current_user.id):
        raise HTTPException(status_code=400, detail="Submit all video summaries before uploading modules")

    module = (await db.execute(select(ChecklistModule).where(ChecklistModule.id == module_id))).scalars().first()
    if not module:
        raise HTTPException(status_code=404, detail="Module not found")

    data = await file.read()
    path = f"{current_user.id}/{module_id}/{file.filename}"
    bucket = "applicant-submissions"
    file_url = await storage.upload_file(bucket, path, data, file.content_type or "application/pdf")

    existing = (await db.execute(
        select(ModuleSubmission).where(ModuleSubmission.user_id == current_user.id, ModuleSubmission.module_id == module_id)
    )).scalars().first()
    if existing:
        existing.file_url = file_url
        existing.bucket = bucket
        existing.file_path = path
        existing.original_filename = file.filename
        existing.notes_text = notes_text
        existing.status = ModuleSubmissionStatus.submitted
        existing.feedback = None
        existing.submitted_at = datetime.now(timezone.utc)
        submission = existing
    else:
        submission = ModuleSubmission(
            user_id=current_user.id, module_id=module_id, file_url=file_url,
            bucket=bucket, file_path=path,
            original_filename=file.filename, notes_text=notes_text,
        )
        db.add(submission)

    await db.commit()
    await db.refresh(submission)
    submission.file_url = await storage.resolve_url(submission.bucket, submission.file_path, submission.file_url)
    return submission


# ── Application submit / reopen / status ──────────────────────

def _build_status_out(
    review: ApplicationReview,
    presentation: PresentationSubmission | None = None,
    assessment: AssessmentSubmission | None = None,
    also_grant_role: str | None = None,
) -> ApplicationStatusOut:
    now = datetime.now(timezone.utc)
    hours_remaining = None
    is_under_review = review.status == ApplicationStatus.under_review
    deadline = review.phase_deadline if not is_under_review else None

    if deadline:
        diff = (deadline - now).total_seconds() / 3600.0
        hours_remaining = max(0.0, round(diff, 1))

    can_extend = bool(
        not review.extension_used
        and deadline is not None
        and review.status in (
            ApplicationStatus.in_progress,
            ApplicationStatus.phase_1_approved,
            ApplicationStatus.research_approved,
        )
    )

    return ApplicationStatusOut(
        status=review.status,
        feedback=review.feedback,
        reviewed_at=review.reviewed_at,
        presentation_video_link=presentation.video_link if presentation else None,
        assessment=AssessmentSubmissionOut.model_validate(assessment) if assessment else None,
        phase_deadline=deadline,
        extension_used=review.extension_used,
        can_extend=can_extend,
        hours_remaining=hours_remaining,
        created_at=review.created_at,
        also_grant_role=also_grant_role,
    )


@router.get("/intake-eligibility", response_model=IntakeEligibilityOut)
async def get_intake_eligibility(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Checks whether the currently authenticated student is eligible to apply for an instructor role."""
    settings = await get_instructor_settings(db)
    eligible, reason = is_student_eligible_to_apply(current_user, settings)
    return IntakeEligibilityOut(
        eligible=eligible,
        reason=reason,
        min_age=settings["instructor_intake_min_age"],
        has_birthdate=bool(current_user.birthdate),
    )


@router.post("/apply-as-student", status_code=status.HTTP_201_CREATED)
async def apply_as_student(
    request: Request,
    payload_json: str = Form(..., alias="payload"),
    cv: UploadFile | None = File(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Authenticated instructor application for existing platform users (e.g., adult students).
    Appends UserRole.applicant to user.roles, initializes pipeline deadlines, and returns fresh JWT tokens."""
    settings = await get_instructor_settings(db)
    eligible, reason = is_student_eligible_to_apply(current_user, settings)
    if not eligible:
        raise HTTPException(status_code=400, detail=reason or "Not eligible to apply")

    try:
        payload = StudentInstructorApply.model_validate_json(payload_json)
    except Exception:
        raise HTTPException(status_code=422, detail="Invalid application payload")

    from app.services.apply_form_config import (
        compute_age_years,
        enforce_standard_field_requirements,
        get_role_form_config,
        save_user_custom_answers,
        upload_question_files_from_form,
        validate_and_snapshot_custom_questions,
    )

    inst_config = await get_role_form_config(db, "instructor", source="student")
    inst_values = {
        "phone": current_user.phone,
        "birthdate": current_user.birthdate.isoformat() if current_user.birthdate else None,
        "nationality": payload.nationality,
        "work_status": payload.work_status,
        "fluent_languages": payload.fluent_languages,
        "graduated_university": payload.graduated_university,
        "university": payload.university,
        "highest_degree": payload.highest_degree,
        "country": payload.country,
        "city_of_residence_id": str(payload.city_of_residence_id) if payload.city_of_residence_id else None,
        "deliver_city_ids": payload.deliver_city_ids,
        "background_areas": payload.background_areas,
        "invite_code": payload.invite_code,
        "cv": bool(cv and cv.filename),
    }
    enforce_standard_field_requirements(
        inst_config,
        inst_values,
        applicant_age=compute_age_years(current_user.birthdate),
        answers=payload.answers or {},
    )
    form_data = await request.form()
    raw_answers = await upload_question_files_from_form(
        db,
        role="instructor",
        source="student",
        entity_id=current_user.id,
        form_data=form_data,
        raw_answers=payload.answers or {},
    )
    clean_answers, q_snapshots = await validate_and_snapshot_custom_questions(
        db,
        "instructor",
        raw_answers,
        source="student",
        applicant_age=compute_age_years(current_user.birthdate),
        field_values=inst_values,
    )

    code = payload.invite_code.strip().upper() if payload.invite_code else None
    invitation = None
    referred_by_ambassador_id = None
    if code:
        invitation, ambassador = await resolve_invite_code(db, code, kind="instructor")
        referred_by_ambassador_id = ambassador.id if ambassador else None
        if not current_user.invitation_code_used:
            current_user.invitation_code_used = code
        if referred_by_ambassador_id and not current_user.invited_by_id:
            current_user.invited_by_id = referred_by_ambassador_id

    # CV upload
    cv_path = None
    if cv and cv.filename:
        ext = ("." + cv.filename.rsplit(".", 1)[-1].lower()) if "." in cv.filename else ""
        if ext not in [".pdf", ".doc", ".docx"]:
            raise HTTPException(status_code=400, detail="CV must be a PDF or Word document (.pdf, .doc, .docx)")
        cv_path = f"instructor/{current_user.id}{ext}"
        await storage.upload_file("cvs", cv_path, await cv.read(), cv.content_type or "application/pdf")

    # Add or update ApplicantProfile
    profile = await db.get(ApplicantProfile, current_user.id)
    if profile is None:
        profile = ApplicantProfile(
            user_id=current_user.id,
            cv_path=cv_path,
            nationality=payload.nationality,
            work_status=payload.work_status,
            fluent_languages=payload.fluent_languages,
            graduated_university=payload.graduated_university or payload.university,
            university=payload.university,
            highest_degree=payload.highest_degree,
            highest_degree_other=payload.highest_degree_other,
            city_of_residence_id=payload.city_of_residence_id,
            deliver_city_ids=payload.deliver_city_ids,
            background_areas=payload.background_areas,
            background_other=payload.background_other,
            has_own_transportation=payload.has_own_transportation,
            country=payload.country or current_user.country or "United Arab Emirates",
        )
        db.add(profile)
    else:
        profile.cv_path = cv_path or profile.cv_path
        profile.nationality = payload.nationality or profile.nationality
        profile.work_status = payload.work_status or profile.work_status
        profile.fluent_languages = payload.fluent_languages or profile.fluent_languages
        profile.university = payload.university or profile.university
        profile.highest_degree = payload.highest_degree or profile.highest_degree
        profile.city_of_residence_id = payload.city_of_residence_id or profile.city_of_residence_id
        profile.deliver_city_ids = payload.deliver_city_ids or profile.deliver_city_ids
        profile.background_areas = payload.background_areas or profile.background_areas
        profile.has_own_transportation = payload.has_own_transportation

    uni_val = payload.graduated_university or payload.university
    if uni_val and uni_val.strip():
        from app.services.affiliations import set_user_affiliation
        await set_user_affiliation(db, current_user, affiliation_name=uni_val, kind="university")

    # Initialize video submissions if not already present
    for v in await get_configured_videos(db):
        existing_v = (await db.execute(
            select(VideoSubmission).where(
                VideoSubmission.user_id == current_user.id,
                VideoSubmission.video_no == v["video_no"],
            )
        )).scalars().first()
        if not existing_v:
            db.add(VideoSubmission(user_id=current_user.id, video_no=v["video_no"], youtube_url=v["url"]))

    # Initialize ApplicationReview with Phase 1 deadline
    now = datetime.now(timezone.utc)
    phase1_days = settings["instructor_deadline_phase1_days"]
    deadline = compute_phase_deadline(phase1_days)

    review = (await db.execute(
        select(ApplicationReview).where(ApplicationReview.user_id == current_user.id)
    )).scalars().first()
    if review is None:
        db.add(ApplicationReview(
            user_id=current_user.id,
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

    # Append UserRole.applicant
    current_roles = [r.value if hasattr(r, "value") else str(r) for r in (current_user.roles or [])]
    if "applicant" not in current_roles:
        current_roles.append("applicant")
    current_user.roles = [UserRole(r) for r in current_roles]

    if invitation:
        invitation.used_count += 1
    if referred_by_ambassador_id:
        await notify(
            db, referred_by_ambassador_id, "New Instructor Application",
            f"{current_user.full_name} applied as an instructor with your invite code.", type="instructor"
        )

    await save_user_custom_answers(db, current_user.id, clean_answers, q_snapshots)
    await db.commit()
    await db.refresh(current_user)

    from app.routers.auth import _user_out
    roles = current_user.role_values
    return {
        "access_token": create_access_token(current_user.id, roles),
        "refresh_token": create_refresh_token(current_user.id, roles),
        "token_type": "bearer",
        "user": await _user_out(db, current_user, profile),
    }


@router.post("/request-extension", response_model=ApplicationStatusOut)
async def request_deadline_extension(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_applicant),
):
    """Allows an applicant a one-time 24-hour extension on their current phase deadline."""
    review = await _get_review(db, current_user.id)
    if review.extension_used:
        raise HTTPException(status_code=400, detail="24-hour extension has already been claimed for this application.")
    if not review.phase_deadline:
        raise HTTPException(status_code=400, detail="No active deadline found to extend.")

    settings = await get_instructor_settings(db)
    ext_days = settings["instructor_extension_days"]
    now = datetime.now(timezone.utc)

    # Base extension from existing deadline or now (whichever is later)
    base = max(now, review.phase_deadline)
    review.phase_deadline = base + timedelta(days=ext_days)
    review.extension_used = True
    review.last_status_change_at = now

    await db.commit()
    await db.refresh(review)

    # Send confirmation email
    await send_applicant_extension_granted_email(
        current_user.email,
        current_user.full_name,
        review.phase_deadline.strftime("%Y-%m-%d %H:%M"),
    )

    presentation = (await db.execute(
        select(PresentationSubmission).where(PresentationSubmission.user_id == current_user.id)
    )).scalars().first()
    assessment = (await db.execute(
        select(AssessmentSubmission).where(AssessmentSubmission.user_id == current_user.id)
    )).scalars().first()
    return _build_status_out(
        review,
        presentation,
        assessment,
        also_grant_role=await _get_also_grant_role(db, current_user.id),
    )


@router.post("/application/submit", response_model=ApplicationStatusOut)
async def submit_application(db: AsyncSession = Depends(get_db), current_user: User = Depends(require_applicant)):
    review = await _get_review(db, current_user.id)
    if review.status != ApplicationStatus.in_progress:
        raise HTTPException(status_code=400, detail="Application has already been submitted")
    if not await _all_videos_submitted(db, current_user.id):
        raise HTTPException(status_code=400, detail="Submit all video summaries first")
    if not await _all_modules_submitted(db, current_user.id):
        raise HTTPException(status_code=400, detail="Submit all checklist modules first")

    review.status = ApplicationStatus.under_review
    review.phase_deadline = None
    review.submitted_at = datetime.now(timezone.utc)
    review.last_status_change_at = datetime.now(timezone.utc)
    await db.commit()
    return _build_status_out(
        review,
        also_grant_role=await _get_also_grant_role(db, current_user.id),
    )


@router.post("/application/reopen", response_model=ApplicationStatusOut)
async def reopen_application(db: AsyncSession = Depends(get_db), current_user: User = Depends(require_applicant)):
    review = await _get_review(db, current_user.id)
    if review.status != ApplicationStatus.rejected:
        raise HTTPException(status_code=400, detail="Only a rejected application can be reopened")
    settings = await get_instructor_settings(db)
    review.status = ApplicationStatus.in_progress
    review.phase_deadline = compute_phase_deadline(settings["instructor_deadline_phase1_days"])
    review.extension_used = False
    review.last_status_change_at = datetime.now(timezone.utc)
    await db.commit()
    return _build_status_out(
        review,
        also_grant_role=await _get_also_grant_role(db, current_user.id),
    )


@router.post("/presentation/submit", response_model=ApplicationStatusOut)
async def submit_presentation(
    body: PresentationSubmit, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_applicant)
):
    review = await _get_review(db, current_user.id)
    if review.status != ApplicationStatus.phase_1_approved:
        raise HTTPException(status_code=400, detail="Phase 2 is only open after Phase 1 approval")

    existing = (await db.execute(
        select(PresentationSubmission).where(PresentationSubmission.user_id == current_user.id)
    )).scalars().first()
    if existing:
        existing.video_link = body.video_link
    else:
        db.add(PresentationSubmission(user_id=current_user.id, video_link=body.video_link))

    review.status = ApplicationStatus.under_review
    review.phase_deadline = None
    review.last_status_change_at = datetime.now(timezone.utc)
    await db.commit()
    return _build_status_out(
        review,
        presentation=existing or PresentationSubmission(video_link=body.video_link),
        also_grant_role=await _get_also_grant_role(db, current_user.id),
    )


@router.get("/assessment/questions")
async def get_assessment_questions(current_user: User = Depends(require_applicant)):
    return ASSESSMENT_QUESTIONS


@router.post("/assessment/submit", response_model=ApplicationStatusOut)
async def submit_assessment(
    file: UploadFile | None = None,
    google_drive_link: str | None = None,
    comments: str | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_applicant),
):
    review = await _get_review(db, current_user.id)
    if review.status != ApplicationStatus.research_approved:
        raise HTTPException(status_code=400, detail="Not eligible to submit assessment at this stage")

    if not file and not google_drive_link:
        raise HTTPException(status_code=400, detail="Please upload a PDF file or provide a Google Drive link.")

    file_url = None
    file_bucket = None
    file_path = None
    if file:
        if not (file.filename or "").lower().endswith(".pdf"):
            raise HTTPException(status_code=400, detail="Only PDF files are allowed")
        data = await file.read()
        file_bucket, file_path = "applicant-submissions", f"{current_user.id}/assessment/{file.filename}"
        file_url = await storage.upload_file(file_bucket, file_path, data, file.content_type or "application/pdf")

    existing = (await db.execute(
        select(AssessmentSubmission).where(AssessmentSubmission.user_id == current_user.id)
    )).scalars().first()
    if existing:
        if file_url:
            existing.file_url = file_url
            existing.bucket = file_bucket
            existing.file_path = file_path
        existing.google_drive_link = google_drive_link
        existing.comments = comments
        existing.submitted_at = datetime.now(timezone.utc)
    else:
        existing = AssessmentSubmission(
            user_id=current_user.id, file_url=file_url, bucket=file_bucket, file_path=file_path,
            google_drive_link=google_drive_link, comments=comments,
        )
        db.add(existing)

    review.status = ApplicationStatus.under_review
    review.phase_deadline = None
    review.last_status_change_at = datetime.now(timezone.utc)
    await db.commit()
    return _build_status_out(
        review,
        assessment=existing,
        also_grant_role=await _get_also_grant_role(db, current_user.id),
    )


@router.get("/status", response_model=ApplicationStatusOut)
async def get_status(db: AsyncSession = Depends(get_db), current_user: User = Depends(require_applicant)):
    review = (await db.execute(select(ApplicationReview).where(ApplicationReview.user_id == current_user.id))).scalars().first()
    if not review:
        review = ApplicationReview(user_id=current_user.id, status=ApplicationStatus.in_progress)
        db.add(review)
        await db.commit()
        await db.refresh(review)
    presentation = (await db.execute(
        select(PresentationSubmission).where(PresentationSubmission.user_id == current_user.id)
    )).scalars().first()
    assessment = (await db.execute(
        select(AssessmentSubmission).where(AssessmentSubmission.user_id == current_user.id)
    )).scalars().first()
    return _build_status_out(
        review,
        presentation,
        assessment,
        also_grant_role=await _get_also_grant_role(db, current_user.id),
    )
