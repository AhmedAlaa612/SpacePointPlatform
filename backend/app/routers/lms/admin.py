"""LMS authoring routes (LM1-5) — `/lms/admin/*`, gated by `require_lms_content`
(operations + facilitator; admin passes automatically, core/dependencies.py).

Simple CRUD lives directly in the router, matching the established convention
(routers/sessions/programs.py). The one piece of business logic here is
content-shape validation per item kind — `content` is free-form JSONB in the
DB (LMS_EXECUTION_PLAN.md §2), but the author-facing shapes are fixed, so we
validate through the `AdminContent*` models before ever writing to the column.

This is also the API LM1-9's bulk-import script drives.
"""

import re
import uuid
from pathlib import Path
from typing import Literal

from arq.connections import ArqRedis
from fastapi import APIRouter, Depends, Header, HTTPException, Query, UploadFile, status
from fastapi.responses import Response
from pydantic import BaseModel, ValidationError
from sqlalchemy import exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_active_user, require_lms_content, require_operations
from app.db.session import get_db
from app.models.enums import UserRole
from app.models.lms import Course, CourseModule, CourseRating, Enrollment, ModuleItem, VideoCheckpoint
from app.models.lms.book import LmsBook, LmsBookEdition
from app.services.lms.books import can_manage_master_books, is_book_allowed_for_org, resolve_book_user_org
from app.models.videos import Video
from app.models.lms.invite_grant import InvitationCodeGrant, UserInvitationCode
from app.models.lms.program import CohortLmsEditor, LmsProgram, LmsProgramCohortOverride, LmsProgramItem
from app.models.missions.mission import Mission
from app.models.lms.learning_path import LearningPath, LearningPathStep
from app.models.instructors.invitation_code import InvitationCode
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.certificate import Certificate
from app.models.lms.course import Course as CourseModel
from app.models.lms.program import LmsProgramAssignment
from app.models.sessions.registration import Registration
from app.models.spine.contact import Contact
from app.services.missions.cohort_access import is_cohort_lms_editor
from app.services.missions.authorization import is_staff
from app.services.lms.author_access import is_course_author_or_staff
from app.services.org_access import can_org_read_program_template, is_program_org_manager
from app.models.spine.organization import Organization
from app.models.user import User
from app.models.team import Team, TeamMember
from app.schemas.lms import AttachmentUrlOut
from app.schemas.lms_navigation import StudentNavigationConfig
from app.schemas.pagination import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    PaginatedResponse,
    build_page,
    clamp_pagination,
)
from app.schemas.lms_admin import (
    AdminCheckpointNoteContent,
    AdminCheckpointQuizContent,
    AdminContentAttachment,
    AdminContentFlashcards,
    AdminContentMission,
    AdminContentQuiz,
    AdminContentText,
    AdminContentVideo,
    BulkGrantIn,
    BulkGrantOut,
    CohortLmsEditorIn,
    CohortLmsEditorOut,
    CohortLmsEditorsResponse,
    CourseAdminOut,
    CourseRatingsSummaryOut,
    CourseRatingDetailOut,
    CourseCreate,
    CourseUpdate,
    EnrollmentAdminOut,
    EnrollmentGrantIn,
    InstructorOptionOut,
    InviteCodeCreate,
    InviteCodeGrantCreate,
    InviteCodeGrantCreateOut,
    InviteCodeGrantOut,
    InviteCodeOut,
    InviteCodeUpdate,
    ItemAdminOut,
    ObserverTeamSummaryOut,
    TryAsObserverIn,
    ItemCreate,
    ItemReorderIn,
    ItemUpdate,
    LearningPathAdminOut,
    LearningPathCreate,
    LearningPathRosterRowOut,
    LearningPathStepIn,
    LearningPathStepOut,
    LearningPathUpdate,
    CohortPosterTemplateIn,
    LmsProgramCohortEffectiveOut,
    LmsProgramCreate,
    LmsProgramItemIn,
    LmsProgramItemImportIn,
    LmsProgramItemOut,
    LmsProgramItemReorderIn,
    LmsProgramOut,
    LmsProgramUpdate,
    ModuleAdminOut,
    ModuleCreate,
    ModuleReorderIn,
    ModuleUpdate,
    StaffOptionOut,
    StudentAccountUpdateIn,
    StudentCertificateOut,
    StudentCohortEnrollIn,
    StudentProfileOut,
    StudentProgramOut,
    StudentSummaryOut,
    StudentTeamOut,
    VideoCheckpointAdminOut,
    VideoCheckpointCreate,
    VideoCheckpointUpdate,
)
from app.schemas.lms_cohort_quiz import (
    CohortQuizTopicBreakdownOut,
)
from app.schemas.curriculum import PrerequisiteEdgeIn, PrerequisiteEdgeOut
from app.schemas.lms_progress_grid import (
    CourseOverviewRowOut, CourseProgressAllOut, MissionOverviewRowOut, MissionProgressAllOut, ProgressGridOut,
    StudentDesignRunsOut,
)
from app.services import curriculum as curriculum_service
from app.services import storage
from app.services.lms import enroll, enrollment_is_active
from app.services.lms.admin_progress import (
    cohort_progress_grid, course_progress_all, courses_overview, mission_progress_all, missions_overview,
    student_design_runs,
)
from app.services.lms import cohort_quiz as cohort_quiz_service
from app.services.lms import cohort_quiz_export as cohort_quiz_export_service
from app.services.lms.author_access import (
    check_checkpoint_access,
    check_course_access,
    check_course_publish_access,
    check_course_read_access,
    check_invite_code_access,
    check_item_access,
    check_learning_path_access,
    check_learning_path_publish_access,
    check_module_access,
    get_author_permissions,
)
from app.services.lms.invite_grants import grant_invite_code_access
from app.services.lms.my_programs import my_programs
from app.services.lms import students as student_search_service
from app.services.lms.program import (
    PROGRAM_ITEM_PDF_BUCKET, assign_lms_program, check_item_conflicts, effective_cohort_program_items,
    ensure_observer_team, fork_cohort_override,
    guard_locked_submission_scope, item_out, items_out, next_position, reconcile_changed_mission_run_item,
    renumber_program_items, reorder_program_items,
    resolve_cohort_program, sync_cohort_assignments, sync_program_assignments, sync_team_mission_runs,
    validate_item_payload, validate_item_refs,
)
from app.services.teams import create_team, join_team, team_member_ids
from app.schemas.missions_component_config import ComponentConfigIn, ComponentConfigOut
from app.services.missions import component_config as component_config_service
from app.services.sessions.registration import ACTIVE_REGISTRATION_STATUSES
from app.services.video_service import attach_embed_link, attach_upload, enqueue_transcode, get_playback_info, get_video_for_owner
from app.services.video_service import delete as delete_video
from app.services.scoped_access import (
    has_program_lms_access,
    is_lms_content_role,
    require_lms_catalog_read,
    require_lms_master_write,
    scoped_program_access_map,
    user_can_author_master_lms,
    user_has_any_scoped_grant,
)
from app.workers.settings import get_arq_redis
from app.services.lms.student_navigation import (
    get_student_navigation_config,
    save_student_navigation_config,
)

router = APIRouter(prefix="/lms/admin", tags=["lms-admin"])

COURSE_IMAGE_BUCKET = "lms-course-images"
LEARNING_PATH_IMAGE_BUCKET = "lms-learning-path-images"


@router.put("/student-navigation", response_model=StudentNavigationConfig)
async def update_student_navigation_config(
    config: StudentNavigationConfig,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_operations),
) -> StudentNavigationConfig:
    return await save_student_navigation_config(db, config)


@router.get("/student-navigation", response_model=StudentNavigationConfig)
async def admin_student_navigation_config(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_operations),
) -> StudentNavigationConfig:
    return await get_student_navigation_config(db)
PROGRAM_IMAGE_BUCKET = "lms-program-images"
MAX_IMAGE_BYTES = 4 * 1024 * 1024 * 1024  # 4GB — platform-wide upload cap
ATTACHMENT_BUCKET = "lms-attachments"
MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024 * 1024  # 4GB — platform-wide upload cap


async def _course_admin_out(db: AsyncSession, course: Course, current: User | None = None) -> CourseAdminOut:
    """`CourseAdminOut` carries two derived fields (`image_url`,
    `instructor_name`, `created_by_name`) that aren't real columns on `Course` — Pydantic's
    `from_attributes` can't resolve those from the bare ORM object, so every
    course-returning endpoint goes through this instead of `return course`."""
    image_url = await storage.resolve_url(course.image_bucket, course.image_path)
    instructor_name = None
    if course.instructor_id:
        instructor = await db.get(User, course.instructor_id)
        instructor_name = instructor.full_name if instructor else None

    # Only admin and operations are allowed to view audit metadata (created_by, created_at)
    can_view_audit = bool(current and any(r in ("admin", "operations") for r in current.role_values))
    created_by = course.created_by if can_view_audit else None
    created_at = course.created_at if can_view_audit else None
    created_by_name = None
    if can_view_audit and course.created_by:
        creator = await db.get(User, course.created_by)
        created_by_name = creator.full_name if creator else None

    rating_row = (await db.execute(
        select(func.avg(CourseRating.rating), func.count(CourseRating.id))
        .where(CourseRating.course_id == course.id)
    )).first()
    average_rating = round(float(rating_row[0]), 1) if rating_row and rating_row[0] is not None else None
    ratings_count = int(rating_row[1]) if rating_row and rating_row[1] is not None else 0

    org_name = None
    if course.organization_id:
        org = await db.get(Organization, course.organization_id)
        if org:
            org_name = org.name_latin

    return CourseAdminOut(
        id=course.id, title=course.title, description=course.description, kind=course.kind,
        is_published=course.is_published, created_by=created_by,
        created_by_name=created_by_name, created_at=created_at,
        image_url=image_url, outcomes=course.outcomes or [], level=course.level, track=course.track,
        instructor_id=course.instructor_id, instructor_name=instructor_name,
        instructor_title=course.instructor_title,
        access_mode=course.access_mode, access_days=course.access_days,
        price_cents=course.price_cents, currency=course.currency,
        certificate_enabled=course.certificate_enabled,
        show_rating=course.show_rating,
        rating_auto_hidden=course.rating_auto_hidden,
        average_rating=average_rating,

        ratings_count=ratings_count,
        organization_id=course.organization_id,
        organization_name=org_name,
        submitted_for_review_at=course.submitted_for_review_at,
        can_edit=await is_course_author_or_staff(db, current, course) if current else True,
    )



_CONTENT_MODEL = {
    "text": AdminContentText,
    "quiz": AdminContentQuiz,
    "flashcards": AdminContentFlashcards,
    "video": AdminContentVideo,
    "attachment": AdminContentAttachment,
    "mission": AdminContentMission,
}


def _validated_content(*, kind: str, content: dict) -> dict:
    model = _CONTENT_MODEL.get(kind)
    if model is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=f"Unknown item kind '{kind}'")
    try:
        parsed = model(**content)
    except ValidationError as exc:
        # include_context=False — a model_validator's raised ValueError
        # instance itself lands in ctx.error otherwise, which json.dumps
        # can't serialize (FastAPI's own exception handler runs input
        # through jsonable_encoder first; a manually-raised HTTPException
        # like this one does not, so it must already be JSON-safe).
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=exc.errors(include_context=False))
    # mode="json": AdminContentMission's mission_id/variant_id are UUID
    # fields (the first content model with one) — plain model_dump() would
    # hand back UUID objects, which JSONB can't bind. mode="json" stringifies
    # them; every other kind's fields are already JSON-native, so this is a
    # no-op for them.
    return parsed.model_dump(mode="json")


_CHECKPOINT_CONTENT_MODEL = {
    "note": AdminCheckpointNoteContent,
    "quiz": AdminCheckpointQuizContent,
}


def _validated_checkpoint_content(*, kind: str, content: dict) -> dict:
    model = _CHECKPOINT_CONTENT_MODEL[kind]
    try:
        parsed = model(**content)
    except ValidationError as exc:
        # include_context=False: the custom model_validator's ValueError
        # objects land in `ctx.error` by default, and a raw exception isn't
        # JSON-serializable — without this, FastAPI's own error response
        # encoding blows up instead of returning a clean 400.
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=exc.errors(include_context=False))
    return parsed.model_dump()


# ── instructor picker (LMS redesign, 2026-08-06) ────────────────────────────

@router.get("/instructors", response_model=list[InstructorOptionOut])
async def list_instructor_options(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_lms_master_write),
):
    """Who can be set as a course's public-facing instructor — deliberately
    broader than "who's allowed to author" (require_lms_content): an
    instructor role holder who never touches the authoring UI can still be
    the person shown on a course landing page."""
    rows = (await db.execute(
        select(User)
        .where(User.roles.overlap(["instructor", "facilitator", "operations", "admin"]))
        .order_by(User.full_name)
    )).scalars().all()
    return [InstructorOptionOut(id=u.id, full_name=u.full_name, photo_url=u.photo_url) for u in rows]


# ── staff assignment picker (2026-08-12) ────────────────────────────────────

@router.get("/users", response_model=list[StaffOptionOut])
async def search_staff(
    role: str | None = None,
    q: str | None = None,
    include_students: bool = False,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
):
    """Named-individual search for the course/mission/path/book assignment picker.

    Excludes student-only accounts unless `include_students=True`. `role` narrows
    to one held role, `q` is a case-insensitive substring match on name or email.
    Capped at 25 rows — a picker, not a roster export.
    """
    _, scope_all = await get_author_permissions(db, current)
    if not scope_all:
        return []
    stmt = select(User)
    if not include_students:
        stmt = stmt.where(~User.roles.contains(["student"]))
    if role is not None:
        stmt = stmt.where(User.roles.any(role))
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(User.full_name.ilike(like), User.email.ilike(like)))
    rows = (await db.execute(stmt.order_by(User.full_name).limit(25))).scalars().all()
    return [StaffOptionOut(id=u.id, full_name=u.full_name, email=u.email, roles=u.role_values) for u in rows]


# ── student management (2026-08-12) ─────────────────────────────────────────
# require_admin's user list is admin-only and wrong for operations/facilitator
# here — same reasoning as `search_staff` above, mirrored for the `student`
# role instead of "every role but student".

async def _lms_org_scope(
    db: AsyncSession,
    current_user: User,
    x_active_role: str | None = None,
) -> tuple[bool, uuid.UUID | None]:
    """Return `(True, org_id)` when the caller is operating in organization
    mode (an org-only account, or a multi-role user whose `X-Active-Role` is
    currently `organization`). Returns `(False, None)` for platform staff."""
    active = (x_active_role or "").strip().lower()
    is_platform = any(r in current_user.role_values for r in ("admin", "operations", "facilitator"))
    if active == "organization" or ("organization" in current_user.role_values and not is_platform):
        from app.services.website_events import resolve_user_organization

        org = await resolve_user_organization(db, current_user)
        return True, (org.id if org else None)
    return False, None


async def _lms_org_cohort_scope(
    db: AsyncSession, current_user: User, org_id: uuid.UUID | None
) -> set[uuid.UUID] | None:
    if org_id is None:
        return None
    from app.services.org_access import accessible_org_cohort_ids

    org = await db.get(Organization, org_id)
    if org is None:
        return set()
    return await accessible_org_cohort_ids(db, org, current_user)


async def _assert_lms_student_in_org_scope(
    db: AsyncSession,
    current_user: User,
    user_id: uuid.UUID,
    x_active_role: str | None = None,
) -> uuid.UUID | None:
    scoped, org_id = await _lms_org_scope(db, current_user, x_active_role)
    if scoped:
        allowed_cohort_ids = await _lms_org_cohort_scope(db, current_user, org_id)
        if not org_id or not await student_search_service.user_belongs_to_organization(
            db, user_id, org_id, allowed_cohort_ids=allowed_cohort_ids, actor_user_id=current_user.id,
        ):
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Student not found")
    return org_id


@router.get("/students/paged", response_model=PaginatedResponse[StudentSummaryOut])
async def search_students_paged(
    q: str | None = None,
    invite_code: str | None = None,
    login_status: Literal["all", "never", "has_logged_in"] = "all",
    mode: Literal["student", "observer", "all"] = Query("student"),
    page: int = Query(1, ge=1),
    page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    scoped, org_id = await _lms_org_scope(db, current_user, x_active_role)
    if scoped and org_id is None:
        return build_page([], total=0, page=page, page_size=page_size)
    allowed_cohort_ids = await _lms_org_cohort_scope(db, current_user, org_id) if scoped else None

    return await student_search_service.search_students_paged(
        db,
        q=q,
        invite_code=invite_code,
        login_status=login_status,
        mode=mode,
        page=page,
        page_size=page_size,
        org_id=org_id,
        allowed_cohort_ids=allowed_cohort_ids,
        actor_user_id=current_user.id,
    )


@router.get("/students", response_model=list[StudentSummaryOut])
async def search_students(
    q: str | None = None,
    invite_code: str | None = None,
    login_status: Literal["all", "never", "has_logged_in"] = "all",
    mode: Literal["student", "observer", "all"] = Query("student"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    """Name/email substring search over student accounts, capped at 50 rows
    — the list view backing the student-management page.

    `invite_code` filters to one batch (2026-08-13). The literal string
    `none` selects students with no code at all — the ones who signed up
    before the gate existed; without it they'd be unreachable through the
    filter, since "no code" isn't a code you can type.

    `login_status` (2026-09-16) filters on whether the account has ever
    actually been logged into (`User.last_login_at`), not just whether it
    exists.

    `mode` (operations Students|Observers toggle) partitions real students
    from observer test accounts.

    The actual query lives in `services/lms/students.py` (extracted
    2026-09-14) — the Competition Judging Assign tab's cohort-scoped search
    reuses it rather than re-implementing this from scratch."""
    scoped, org_id = await _lms_org_scope(db, current_user, x_active_role)
    if scoped and org_id is None:
        return []
    allowed_cohort_ids = await _lms_org_cohort_scope(db, current_user, org_id) if scoped else None

    return await student_search_service.search_students(
        db,
        q=q,
        invite_code=invite_code,
        login_status=login_status,
        mode=mode,
        org_id=org_id,
        allowed_cohort_ids=allowed_cohort_ids,
        actor_user_id=current_user.id,
    )


# ── student invite codes (2026-08-13) ───────────────────────────────────────
# Ops-managed, distinct from the admin-only instructor codes at
# /instructors/admin/invitations — same table, split by `kind` so a school
# batch code can't open the instructor application pipeline.

async def _invite_code_out(db: AsyncSession, row: InvitationCode) -> InviteCodeOut:
    signups = await db.scalar(
        select(func.count(func.distinct(User.id)))
        .select_from(User)
        .outerjoin(UserInvitationCode, UserInvitationCode.user_id == User.id)
        .where(or_(UserInvitationCode.invitation_code_id == row.id, User.invitation_code_used == row.code))
    )
    return InviteCodeOut(
        id=row.id, code=row.code, kind=row.kind, label=row.label, is_active=row.is_active,
        max_uses=row.max_uses, used_count=row.used_count, expires_at=row.expires_at,
        created_at=row.created_at, created_by=row.created_by, signups=signups or 0,
    )


@router.get("/invite-codes", response_model=list[InviteCodeOut])
async def list_invite_codes(
    cohort_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_catalog_read),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    from app.services.org_access import cohort_organization_id

    stmt = select(InvitationCode).where(InvitationCode.kind.in_(["student", "observer"]))
    target_org_id: uuid.UUID | None = None
    if cohort_id is not None:
        cohort = await db.get(Cohort, cohort_id)
        if cohort is not None:
            target_org_id = await cohort_organization_id(db, cohort)
    if target_org_id is not None:
        if cohort_id is not None and not is_staff(current_user):
            from app.services.org_access import require_cohort_read_or_ops

            await require_cohort_read_or_ops(db, cohort_id, current_user)
        scoped, org_id = await _lms_org_scope(db, current_user, x_active_role)
        allowed_cohort_ids = (
            await _lms_org_cohort_scope(db, current_user, target_org_id)
            if (scoped or not is_staff(current_user))
            else None
        )
        stmt = stmt.where(
            student_search_service.org_invite_code_filter(
                target_org_id,
                allowed_cohort_ids=allowed_cohort_ids,
                actor_user_id=current_user.id,
            )
        )
    else:
        scoped, org_id = await _lms_org_scope(db, current_user, x_active_role)
        if scoped:
            if org_id is None:
                return []
            allowed_cohort_ids = await _lms_org_cohort_scope(db, current_user, org_id)
            stmt = stmt.where(
                student_search_service.org_invite_code_filter(
                    org_id, allowed_cohort_ids=allowed_cohort_ids, actor_user_id=current_user.id,
                )
            )
        else:
            _, scope_all = await get_author_permissions(db, current_user)
            if not scope_all:
                stmt = stmt.where(InvitationCode.created_by == current_user.id)
    stmt = stmt.order_by(InvitationCode.created_at.desc())
    rows = (await db.execute(stmt)).scalars().all()
    return [await _invite_code_out(db, r) for r in rows]


@router.post("/invite-codes", response_model=InviteCodeOut, status_code=status.HTTP_201_CREATED)
async def create_invite_code(
    body: InviteCodeCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_catalog_read),
):
    from app.services.scoped_access import user_has_any_ops_grant

    if (
        not is_lms_content_role(current_user)
        and not await user_can_author_master_lms(db, current_user)
        and not await user_has_any_ops_grant(db, current_user)
    ):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Operation not permitted")
    code = body.code.strip().upper()
    if not code:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Code can't be blank")
    # `code` is unique across both pools, so this has to check globally, not
    # just within kind='student' — otherwise the insert fails on the
    # constraint with an opaque 500 instead of this message.
    existing = (await db.execute(
        select(InvitationCode).where(InvitationCode.code == code)
    )).scalars().first()
    if existing is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="That code already exists")

    row = InvitationCode(
        id=uuid.uuid4(), code=code, kind=body.kind, label=body.label,
        max_uses=body.max_uses, is_active=body.is_active, expires_at=body.expires_at,
        created_by=current_user.id,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return await _invite_code_out(db, row)


@router.patch("/invite-codes/{code_id}", response_model=InviteCodeOut)
async def update_invite_code(
    code_id: uuid.UUID,
    body: InviteCodeUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
):
    row = await db.get(InvitationCode, code_id)
    if row is None or row.kind not in ("student", "observer"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Invite code not found")
    await check_invite_code_access(db, current_user, row)

    updates = body.model_dump(exclude_unset=True)
    if "code" in updates and updates["code"]:
        new_code = updates["code"].strip().upper()
        if new_code != row.code:
            clash = (await db.execute(
                select(InvitationCode).where(InvitationCode.code == new_code)
            )).scalars().first()
            if clash is not None:
                raise HTTPException(status.HTTP_409_CONFLICT, detail="That code already exists")
            # Renaming leaves already-signed-up students stamped with the old
            # string (users.invitation_code_used is a historical record of what
            # was typed, not a live FK) — so they'd drop out of this batch's
            # filter. Relabel instead of renaming once a code is in use.
            signups = await db.scalar(
                select(func.count(func.distinct(User.id)))
                .select_from(User)
                .outerjoin(UserInvitationCode, UserInvitationCode.user_id == User.id)
                .where(or_(UserInvitationCode.invitation_code_id == row.id, User.invitation_code_used == row.code))
            )
            if signups:
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    detail="This code has already been used to sign up — change its label instead of its code.",
                )
        updates["code"] = new_code

    for field, value in updates.items():
        setattr(row, field, value)
    if "expires_at" in updates:
        from app.services.lms.invite_grants import sync_invite_code_enrollments_expiry
        await sync_invite_code_enrollments_expiry(db, invitation_code=row)
    await db.commit()
    await db.refresh(row)
    return await _invite_code_out(db, row)


@router.delete("/invite-codes/{code_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_invite_code(
    code_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
):
    """Refuses once anyone has signed up on it — the code is the only record
    of which batch those students belong to (users.invitation_code_used is a
    plain string, not an FK, so deleting the row would silently orphan them
    from the filter rather than cascade). Deactivate it instead."""
    row = await db.get(InvitationCode, code_id)
    if row is None or row.kind not in ("student", "observer"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Invite code not found")
    await check_invite_code_access(db, current_user, row)
    signups = await db.scalar(
        select(func.count(func.distinct(User.id)))
        .select_from(User)
        .outerjoin(UserInvitationCode, UserInvitationCode.user_id == User.id)
        .where(or_(UserInvitationCode.invitation_code_id == row.id, User.invitation_code_used == row.code))
    )
    if signups:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail=f"{signups} student(s) signed up with this code. Deactivate it instead of deleting it.",
        )
    await db.delete(row)
    await db.commit()


# ── invite-code course/path grants (2026-08-21) ─────────────────────────────
# "This code batch gets these courses/paths free" — the code IS the batch,
# same users.invitation_code_used string-match the page above already uses.

async def _invite_code_grant_out(db: AsyncSession, grant: InvitationCodeGrant) -> InviteCodeGrantOut:
    course_title = None
    learning_path_title = None
    cohort_name = None
    lms_program_name = None
    book_title = None
    book_edition_title = None
    if grant.course_id is not None:
        course = await db.get(Course, grant.course_id)
        course_title = course.title if course else None
    if grant.learning_path_id is not None:
        path = await db.get(LearningPath, grant.learning_path_id)
        learning_path_title = path.title if path else None
    if grant.book_id is not None:
        book = await db.get(LmsBook, grant.book_id)
        book_title = book.title if book else None
    if getattr(grant, "book_edition_id", None) is not None:
        ed = await db.get(LmsBookEdition, grant.book_edition_id)
        book_edition_title = ed.title if ed else None
    if grant.cohort_id is not None:
        cohort = await db.get(Cohort, grant.cohort_id)
        cohort_name = cohort.name if cohort else None
        if cohort is not None:
            resolved = await resolve_cohort_program(db, grant.cohort_id)
            if resolved is not None:
                lms_program_name = resolved[0].name
    return InviteCodeGrantOut(
        id=grant.id, product_type=grant.product_type,
        course_id=grant.course_id, course_title=course_title,
        learning_path_id=grant.learning_path_id, learning_path_title=learning_path_title,
        cohort_id=grant.cohort_id, cohort_name=cohort_name, lms_program_name=lms_program_name,
        book_id=grant.book_id, book_title=book_title,
        book_edition_id=getattr(grant, "book_edition_id", None),
        book_edition_title=book_edition_title,
        created_at=grant.created_at,
    )


@router.get("/invite-codes/{code_id}/grants", response_model=list[InviteCodeGrantOut])
async def list_invite_code_grants(
    code_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
):
    code = await db.get(InvitationCode, code_id)
    if code is None or code.kind not in ("student", "observer"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Invite code not found")
    await check_invite_code_access(db, current_user, code)
    rows = (await db.execute(
        select(InvitationCodeGrant).where(InvitationCodeGrant.invitation_code_id == code_id)
        .order_by(InvitationCodeGrant.created_at)
    )).scalars().all()
    return [await _invite_code_grant_out(db, r) for r in rows]


async def _check_cohort_grant_access(db: AsyncSession, current: User, cohort_id: uuid.UUID) -> None:
    """Allow organization managers and cohort `operations` grantees to attach cohorts on invite
    codes while keeping plain LMS authors blocked from cohort grants."""
    from app.services.scoped_access import has_cohort_ops_access

    if await has_cohort_ops_access(db, cohort_id=cohort_id, user=current):
        return
    if "organization" in current.role_values:
        from app.services.org_access import require_cohort_manager_or_ops

        await require_cohort_manager_or_ops(db, cohort_id, current)
        return
    raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Authors cannot manage cohort grants")


@router.post(
    "/invite-codes/{code_id}/grants", response_model=InviteCodeGrantCreateOut, status_code=status.HTTP_201_CREATED,
)
async def create_invite_code_grant(
    code_id: uuid.UUID,
    body: InviteCodeGrantCreate,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_catalog_read),
):
    """Applies immediately (§ model docstring) — every account that's ever
    used this code gets enrolled the moment this returns, not just future
    signups."""
    code = await db.get(InvitationCode, code_id)
    if code is None or code.kind not in ("student", "observer"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Invite code not found")
    await check_invite_code_access(db, current, code)

    _, scope_all = await get_author_permissions(db, current)
    if not scope_all:
        # "Access" is the bar, not authorship: if the user can open the course
        # or path (their own, their org's, or one shared with their org), they
        # can attach it to an invite code. check_course_read_access already
        # encodes that exact rule for org grants and falls back to normal
        # author scope otherwise.
        if body.course_id is not None:
            c = await db.get(Course, body.course_id)
            if c is None:
                raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
            await check_course_read_access(db, current, c)
        elif body.learning_path_id is not None:
            lp = await db.get(LearningPath, body.learning_path_id)
            if lp is None:
                raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Learning path not found")
            await check_learning_path_access(db, current, lp)
        elif body.cohort_id is not None:
            await _check_cohort_grant_access(db, current, body.cohort_id)
        elif body.book_id is not None:
            bk = await db.get(LmsBook, body.book_id)
            if bk is None:
                raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Book not found")
            org = await resolve_book_user_org(db, current)
            if org is None or not await is_book_allowed_for_org(db, org, bk):
                raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Book access is not enabled for your organization")

    if body.course_id is not None:
        if await db.get(Course, body.course_id) is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
        clash = (await db.execute(
            select(InvitationCodeGrant.id).where(
                InvitationCodeGrant.invitation_code_id == code_id, InvitationCodeGrant.course_id == body.course_id,
            )
        )).first()
    elif body.learning_path_id is not None:
        if await db.get(LearningPath, body.learning_path_id) is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Learning path not found")
        clash = (await db.execute(
            select(InvitationCodeGrant.id).where(
                InvitationCodeGrant.invitation_code_id == code_id,
                InvitationCodeGrant.learning_path_id == body.learning_path_id,
            )
        )).first()
    elif body.book_id is not None:
        if await db.get(LmsBook, body.book_id) is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Book not found")
        if body.book_edition_id is not None:
            ed = await db.get(LmsBookEdition, body.book_edition_id)
            if ed is None or ed.book_id != body.book_id:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Book edition does not belong to the selected book")
        clash = (await db.execute(
            select(InvitationCodeGrant.id).where(
                InvitationCodeGrant.invitation_code_id == code_id,
                InvitationCodeGrant.book_id == body.book_id,
            )
        )).first()
    else:
        if await db.get(Cohort, body.cohort_id) is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
        clash = (await db.execute(
            select(InvitationCodeGrant.id).where(
                InvitationCodeGrant.invitation_code_id == code_id, InvitationCodeGrant.cohort_id == body.cohort_id,
            )
        )).first()
    if clash is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Already granted to this code")

    grant, accounts_enrolled = await grant_invite_code_access(
        db, invitation_code=code, course_id=body.course_id, learning_path_id=body.learning_path_id,
        cohort_id=body.cohort_id, book_id=body.book_id, book_edition_id=body.book_edition_id,
    )
    await db.commit()
    return InviteCodeGrantCreateOut(
        grant=await _invite_code_grant_out(db, grant), accounts_enrolled=accounts_enrolled,
    )


@router.delete("/invite-codes/{code_id}/grants/{grant_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_invite_code_grant(
    code_id: uuid.UUID,
    grant_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
):
    """Stops the rule applying going forward only — never revokes access
    already granted, same posture as deleting a `LearningPath` leaving its
    students' enrollments untouched."""
    grant = await db.get(InvitationCodeGrant, grant_id)
    if grant is None or grant.invitation_code_id != code_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Grant not found")

    code = await db.get(InvitationCode, code_id)
    if code is None or code.kind not in ("student", "observer"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Invite code not found")
    await check_invite_code_access(db, current, code)

    _, scope_all = await get_author_permissions(db, current)
    if not scope_all:
        # Symmetric with create_invite_code_grant: you can remove a grant for
        # anything you can access, not only what you authored.
        if grant.course_id is not None:
            c = await db.get(Course, grant.course_id)
            if c is None:
                raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
            await check_course_read_access(db, current, c)
        elif grant.learning_path_id is not None:
            lp = await db.get(LearningPath, grant.learning_path_id)
            if lp is None:
                raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Learning path not found")
            await check_learning_path_access(db, current, lp)
        elif grant.cohort_id is not None:
            await _check_cohort_grant_access(db, current, grant.cohort_id)

    await db.delete(grant)
    await db.commit()


async def _enriched_student_programs(db: AsyncSession, user: User) -> list[StudentProgramOut]:
    """Union of Registration rows and LmsProgramAssignment rows for one user,
    so observers and students both appear even when only one side exists.

    - Registration side: active registrations on the user's contact (the
      `my_programs` shape — program/cohort names + dates).
    - Assignment side: every LmsProgramAssignment (carries assignment_id +
      mode). Registration-only rows (cohort with no checklist yet) get
      assignment_id=None; assignment-only rows (e.g. try-as-observer) get
      registration_id=None.
    - Team: resolved per cohort via team_for_cohort_member."""
    from app.services.lms.program import team_for_cohort_member

    assignments = (await db.execute(
        select(LmsProgramAssignment).where(LmsProgramAssignment.user_id == user.id)
    )).scalars().all()
    by_cohort: dict[uuid.UUID, dict] = {}
    for a in assignments:
        if a.cohort_id is None:
            continue
        by_cohort[a.cohort_id] = {"assignment": a, "registration": None}

    regs: list[Registration] = []
    if user.contact_id:
        regs = (await db.execute(
            select(Registration).where(
                Registration.contact_id == user.contact_id,
                Registration.status.in_(ACTIVE_REGISTRATION_STATUSES),
            )
        )).scalars().all()
        for reg in regs:
            entry = by_cohort.setdefault(reg.cohort_id, {"assignment": None, "registration": None})
            entry["registration"] = reg

    default_mode = "observer" if "observer" in user.role_values else "participant"
    out: list[StudentProgramOut] = []
    for cohort_id, entry in by_cohort.items():
        cohort = await db.get(Cohort, cohort_id)
        if cohort is None:
            continue
        program = await db.get(Program, cohort.program_id) if cohort.program_id else None
        team = await team_for_cohort_member(db, cohort_id=cohort_id, user_id=user.id)
        assignment = entry["assignment"]
        reg = entry["registration"]
        out.append(StudentProgramOut(
            registration_id=reg.id if reg else None,
            assignment_id=assignment.id if assignment else None,
            cohort_id=cohort_id,
            program_name=program.name if program else "Program",
            cohort_name=cohort.name,
            starts_on=cohort.starts_on,
            ends_on=cohort.ends_on,
            mode=assignment.mode if assignment else default_mode,
            team_id=team.id if team else None,
            team_name=team.name if team else None,
            team_join_code=team.join_code if team else None,
        ))
    # Fall back to my_programs ordering signal (newest registration first)
    # when registrations exist; otherwise keep cohort-name order for stable UI.
    out.sort(key=lambda p: p.cohort_name)
    return out


@router.get("/students/{user_id}", response_model=StudentProfileOut)
async def student_profile(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    """Profile: programs attended. Current courses are a separate
    call — `GET /lms/admin/users/{user_id}/enrollments` already returns
    exactly that (per-student enrollments, built in P1-5), so this endpoint
    doesn't duplicate it.

    Programs are the enriched union (Registration + LmsProgramAssignment)
    so observers show up alongside real students, with mode + team inline."""
    await _assert_lms_student_in_org_scope(db, current_user, user_id, x_active_role)

    user = await db.get(User, user_id)
    if user is None or not ({"student", "observer"} & set(user.role_values)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Student not found")
    programs = await _enriched_student_programs(db, user)
    is_obs = "observer" in user.role_values and "student" not in user.role_values
    return StudentProfileOut(
        id=user.id, full_name=user.full_name, avatar=user.avatar,
        email=user.email, is_observer=is_obs, programs=programs,
    )


@router.patch("/students/{user_id}/account", response_model=StudentProfileOut)
async def update_student_account(
    user_id: uuid.UUID,
    body: StudentAccountUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    """Ops email/name correction — duplicate-checked, contact-synced.

    Login keeps working with the new email + unchanged password: auth
    resolves by case-insensitive email (`user_email_matches`) and verifies
    `password_hash`, which this never touches. Nothing else denormalizes
    the email (enrollments/certs/teams/registrations all key on user_id /
    contact_id), and outstanding password-set tokens are stateless
    (user_id inside the JWT), so they survive the change too.

    The old address is replaced everywhere it identifies this person —
    user row, every contact carrying the old address, identity alias —
    via `replace_user_email` (services/spine/identity.py), the same
    helper the generic admin user-update path uses, so the two can never
    drift apart again. Historical application submissions and other
    people's parent/supervisor email fields are records of who typed
    what / whose parent it is, not this person's identity, and are left
    untouched."""
    from app.services.spine.identity import normalize_user_email, replace_user_email, user_email_matches

    await _assert_lms_student_in_org_scope(db, current_user, user_id, x_active_role)

    user = await db.get(User, user_id)
    if user is None or not ({"student", "observer"} & set(user.role_values)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Student not found")
    new_email = normalize_user_email(body.email)
    if not new_email or "@" not in new_email:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Enter a valid email")
    clash = (await db.execute(
        select(User).where(user_email_matches(new_email), User.id != user_id)
    )).scalars().first()
    if clash:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Email already registered")
    await replace_user_email(db, user, new_email)
    if body.full_name and body.full_name.strip():
        user.full_name = body.full_name.strip()
        if user.contact_id:
            contact = await db.get(Contact, user.contact_id)
            if contact:
                contact.full_name = body.full_name.strip()
    await db.commit()
    await db.refresh(user)
    return await student_profile(user_id=user_id, db=db, current_user=current_user, x_active_role=x_active_role)


@router.post("/students/{user_id}/set-password-link")
async def student_set_password_link(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    """Stateless password-set link for ops to paste into WhatsApp/email."""
    from app.services.lms.ops_integration import build_set_password_link

    await _assert_lms_student_in_org_scope(db, current_user, user_id, x_active_role)

    user = await db.get(User, user_id)
    if user is None or not ({"student", "observer"} & set(user.role_values)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Student not found")
    return {"link": build_set_password_link(user)}


@router.post("/students/{user_id}/cohorts")
async def enroll_student_cohort(
    user_id: uuid.UUID,
    body: StudentCohortEnrollIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    """Enroll a learner into a cohort: ensure contact, (re)activate the
    Registration, then assign the cohort's LMS checklist for the effective
    mode. Idempotent — re-enrolling an active registration just ensures the
    assignment exists."""
    from app.services.lms.program import assign_lms_program
    from app.services.org_access import cohort_organization_id
    from app.services.sessions.registration import register
    from app.services.spine.identity import ensure_user_contact

    org_id = await _assert_lms_student_in_org_scope(db, current, user_id, x_active_role)
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
    cohort = await db.get(Cohort, body.cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    if org_id is not None and await cohort_organization_id(db, cohort) != org_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    contact = await ensure_user_contact(db, user, source="desk")
    effective_mode = "observer" if ("observer" in user.role_values and "student" not in user.role_values) else "participant"
    existing_reg = (await db.execute(
        select(Registration).where(
            Registration.contact_id == contact.id, Registration.cohort_id == cohort.id
        )
    )).scalars().first()
    if existing_reg:
        if existing_reg.status == "cancelled":
            existing_reg.status = "registered"
        reg = existing_reg
        await db.flush()
    else:
        try:
            reg = await register(
                db, contact_id=contact.id, cohort_id=cohort.id,
                registered_via="desk", payment_status="waived",
            )
        except HTTPException:
            raise
        await db.flush()
    await assign_lms_program(
        db, user_id=user.id, cohort_id=cohort.id, registration_id=reg.id, mode=effective_mode,
    )
    await db.commit()
    return {"detail": "Enrolled in cohort successfully"}


@router.post("/students/{user_id}/cohorts/{cohort_id}/unenroll")
async def unenroll_student_cohort(
    user_id: uuid.UUID,
    cohort_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    """Unenroll: cancel the Registration, deactivate its course enrollments,
    drop team membership, delete the LMS assignment. Progress rows cascade
    with the assignment; enrollment rows survive as inactive."""
    from app.services.lms.ops_integration import deactivate_registration_enrollments
    from app.services.lms.program import team_for_cohort_member
    from app.services.org_access import cohort_organization_id

    org_id = await _assert_lms_student_in_org_scope(db, current, user_id, x_active_role)
    if org_id is not None:
        cohort = await db.get(Cohort, cohort_id)
        if cohort is None or await cohort_organization_id(db, cohort) != org_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")

    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
    if user.contact_id:
        reg = (await db.execute(
            select(Registration).where(
                Registration.contact_id == user.contact_id, Registration.cohort_id == cohort_id
            )
        )).scalars().first()
        if reg:
            reg.status = "cancelled"
            await db.flush()
            await deactivate_registration_enrollments(db, reg.id)
    assignment = (await db.execute(
        select(LmsProgramAssignment).where(
            LmsProgramAssignment.user_id == user_id, LmsProgramAssignment.cohort_id == cohort_id
        )
    )).scalars().first()
    if assignment:
        team = await team_for_cohort_member(db, cohort_id=cohort_id, user_id=user_id)
        if team:
            member = await db.get(TeamMember, (team.id, user_id))
            if member:
                await db.delete(member)
                await db.flush()
        await db.delete(assignment)
    await db.commit()
    return {"detail": "Unenrolled from cohort successfully"}


@router.get("/students/{user_id}/teams", response_model=list[StudentTeamOut])
async def student_teams(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    """Every team this learner belongs to, across cohorts."""
    await _assert_lms_student_in_org_scope(db, current, user_id, x_active_role)
    user = await db.get(User, user_id)
    if user is None or not ({"student", "observer"} & set(user.role_values)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Student not found")
    rows = (await db.execute(
        select(TeamMember, Team, Cohort)
        .join(Team, Team.id == TeamMember.team_id)
        .outerjoin(Cohort, Cohort.id == Team.cohort_id)
        .where(TeamMember.user_id == user_id)
        .order_by(Team.created_at.desc())
    )).all()
    return [
        StudentTeamOut(
            team_id=team.id, team_name=team.name,
            cohort_id=team.cohort_id, cohort_name=cohort.name if cohort else None,
            join_code=team.join_code, is_observer=bool(team.is_observer),
        )
        for _member, team, cohort in rows
    ]


@router.get("/students/{user_id}/certificates", response_model=list[StudentCertificateOut])
async def student_certificates(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    """Every certificate for this learner — user-owned LMS certs plus
    contact-owned program certs — with query-time signed URLs."""
    from sqlalchemy import or_ as _or

    await _assert_lms_student_in_org_scope(db, current, user_id, x_active_role)

    user = await db.get(User, user_id)
    if user is None or not ({"student", "observer"} & set(user.role_values)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Student not found")
    conds = [Certificate.user_id == user_id]
    if user.contact_id:
        conds.append(Certificate.contact_id == user.contact_id)
    rows = (await db.execute(
        select(Certificate).where(_or(*conds)).order_by(Certificate.generated_at.desc())
    )).scalars().all()
    out: list[StudentCertificateOut] = []
    for row in rows:
        title = "Certificate"
        cohort_id = None
        if row.course_id is not None:
            course = await db.get(CourseModel, row.course_id)
            title = course.title if course else "Course"
        elif row.learning_path_id is not None:
            path = await db.get(LearningPath, row.learning_path_id)
            title = path.title if path else "Learning path"
        elif row.registration_id is not None:
            reg = await db.get(Registration, row.registration_id)
            cohort = await db.get(Cohort, reg.cohort_id) if reg and reg.cohort_id else None
            program = await db.get(Program, cohort.program_id) if cohort and cohort.program_id else None
            cohort_id = cohort.id if cohort else None
            if program and cohort:
                title = f"{program.name} — {cohort.name}"
            elif cohort:
                title = cohort.name
            elif row.workshop_name:
                title = row.workshop_name
        elif row.workshop_name:
            title = row.workshop_name
        url = await storage.resolve_url(row.bucket, row.file_path, getattr(row, "file_url", None))
        out.append(StudentCertificateOut(
            id=row.id,
            type=row.type.value if hasattr(row.type, "value") else str(row.type),
            title=title,
            generated_at=row.generated_at,
            url=url,
            cohort_id=cohort_id,
            course_id=row.course_id,
        ))
    return out


@router.get("/students/{user_id}/design-runs", response_model=StudentDesignRunsOut)
async def student_design_runs_route(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    """Every CubeSat design run this student has, most recent first — plural
    since 2026-08-15, a student can run several concurrently. Same dots data
    as the progress grid's mission table, `design_steps_for_attempts`, just
    one row per run instead of one row per student."""
    await _assert_lms_student_in_org_scope(db, current, user_id, x_active_role)
    user = await db.get(User, user_id)
    if user is None or not ({"student", "observer"} & set(user.role_values)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Student not found")
    return await student_design_runs(db, user_id=user_id)


@router.get("/students/{user_id}/quiz-breakdown", response_model=CohortQuizTopicBreakdownOut)
async def student_quiz_breakdown(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    """Strengths/weaknesses by topic, summed live across every submitted
    cohort-quiz attempt this student has — see
    `services/lms/cohort_quiz.py::get_student_topic_breakdown`. Never
    cached, same posture as instructor_assessment's own performance read."""
    await _assert_lms_student_in_org_scope(db, current, user_id, x_active_role)
    user = await db.get(User, user_id)
    if user is None or not ({"student", "observer"} & set(user.role_values)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Student not found")
    breakdown = await cohort_quiz_service.get_student_topic_breakdown(db, user_id)
    return CohortQuizTopicBreakdownOut(topic_breakdown=breakdown)


# ── progress grid (7B-1, Missions Phase 2B) ─────────────────────────────────
# Registered before /courses/{course_id} would matter if it shared a path
# segment — it doesn't ('progress-grid' is its own static prefix) — but kept
# up here, next to the other cross-cutting views, rather than buried among
# course CRUD.

@router.get("/progress-grid", response_model=ProgressGridOut)
async def progress_grid(
    cohort_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_lms_content),
):
    """Every active student in one cohort x every course in its curriculum x
    every mission any of them has attempted. Scoped to one cohort at a time
    — see `services/lms/admin_progress.py` for why there's no
    platform-wide variant."""
    grid = await cohort_progress_grid(db, cohort_id=cohort_id)
    if grid is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    return grid


@router.get("/progress/courses/paged", response_model=CourseProgressAllOut)
async def course_progress_paged_route(
    course_id: uuid.UUID,
    cohort_id: uuid.UUID | None = None,
    q: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_lms_content),
):
    from app.services.lms.admin_progress import course_progress_paged

    result = await course_progress_paged(
        db, course_id=course_id, cohort_id=cohort_id, q=q, page=page, page_size=page_size
    )
    if result is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    return result


@router.get("/progress/courses", response_model=CourseProgressAllOut)
async def course_progress(
    course_id: uuid.UUID,
    cohort_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_lms_content),
):
    """Every actively-enrolled student in one course, all-students by
    default, `cohort_id` an optional narrowing filter (2026-08-12) —
    the simple table the operator asked for, separate from the cohort-first
    combined grid above."""
    result = await course_progress_all(db, course_id=course_id, cohort_id=cohort_id)
    if result is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    return result


@router.get("/progress/missions/{mission_id}/paged", response_model=MissionProgressAllOut)
async def mission_progress_paged_route(
    mission_id: uuid.UUID,
    q: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_lms_content),
):
    from app.services.lms.admin_progress import mission_progress_paged

    result = await mission_progress_paged(
        db, mission_id=mission_id, q=q, page=page, page_size=page_size
    )
    if result is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Mission not found")
    return result


@router.get("/progress/missions/{mission_id}", response_model=MissionProgressAllOut)
async def mission_progress(
    mission_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_lms_content),
):
    """Every student who has attempted one mission, across every cohort
    (2026-08-12) — click a mission, see everyone on it."""
    result = await mission_progress_all(db, mission_id=mission_id)
    if result is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Mission not found")
    return result


@router.get("/progress/courses-overview", response_model=list[CourseOverviewRowOut])
async def courses_progress_overview(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_lms_content),
):
    """Every course with enrolled/completed counts (2026-08-14) — the landing
    list for the progress page's Courses tab, so picking a course doesn't
    start from a blind dropdown."""
    return await courses_overview(db)


@router.get("/progress/missions-overview", response_model=list[MissionOverviewRowOut])
async def missions_progress_overview(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_lms_content),
):
    """Every mission with attempted/passed counts (2026-08-14) — the landing
    list for the progress page's Missions tab."""
    return await missions_overview(db)


# ── unified prerequisites (7B-2) ────────────────────────────────────────────
# One authoring surface for both item kinds — a course's prerequisites and a
# mission's prerequisites are edges in the same `prerequisites` table now
# (D2), so this lives here rather than duplicated under
# routers/missions/admin.py. Neither kind had an admin CRUD path before
# 7B-2 either; `mission_prerequisites` rows were only ever seeded directly.

async def _prerequisite_edge_out(db: AsyncSession, edge) -> PrerequisiteEdgeOut:
    return PrerequisiteEdgeOut(
        item_type=edge.item_type, item_id=edge.item_id,
        requires_type=edge.requires_type, requires_id=edge.requires_id,
        requires_title=await curriculum_service.item_title(
            db, item_type=edge.requires_type, item_id=edge.requires_id,
        ),
    )


@router.get("/prerequisites", response_model=list[PrerequisiteEdgeOut])
async def list_prerequisites(
    item_type: Literal["course", "mission"], item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_lms_content),
):
    edges = await curriculum_service.prerequisites_of(db, item_type=item_type, item_id=item_id)
    return [await _prerequisite_edge_out(db, e) for e in edges]


@router.post("/prerequisites", response_model=PrerequisiteEdgeOut, status_code=status.HTTP_201_CREATED)
async def add_prerequisite(
    body: PrerequisiteEdgeIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
):
    if body.item_type == "course":
        course = await db.get(Course, body.item_id)
        if course:
            await check_course_access(db, current, course)
    edge = await curriculum_service.add_prerequisite(
        db, item_type=body.item_type, item_id=body.item_id,
        requires_type=body.requires_type, requires_id=body.requires_id,
    )
    await db.commit()
    return await _prerequisite_edge_out(db, edge)


@router.delete("/prerequisites", status_code=status.HTTP_204_NO_CONTENT)
async def remove_prerequisite(
    item_type: Literal["course", "mission"], item_id: uuid.UUID,
    requires_type: Literal["course", "mission"], requires_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
):
    if item_type == "course":
        course = await db.get(Course, item_id)
        if course:
            await check_course_access(db, current, course)
    await curriculum_service.remove_prerequisite(
        db, item_type=item_type, item_id=item_id, requires_type=requires_type, requires_id=requires_id,
    )
    await db.commit()


# ── courses ──────────────────────────────────────────────────────────────────

async def _check_instructor(db: AsyncSession, instructor_id: uuid.UUID | None) -> None:
    if instructor_id is None:
        return
    if await db.get(User, instructor_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Instructor not found")


class CourseVideoBackendOut(BaseModel):
    course_id: uuid.UUID
    title: str
    r2: int
    vps: int


# Registered before "/courses/{course_id}" (below) — FastAPI matches routes
# in registration order, and a path-param route registered first would
# swallow this literal path as course_id="video-backend-status" (a 422, not
# a 404, and this endpoint would never be reached).
@router.get("/courses/video-backend-status", response_model=list[CourseVideoBackendOut])
async def get_courses_video_backend_status(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_lms_content),
):
    """One row per course that has at least one module_item video, with a
    count of how many of its videos are on r2 vs. still on the VPS. A course
    with zero videos is omitted rather than shown as 0/0 — nothing to
    migrate there."""
    rows = (await db.execute(
        select(Course.id, Course.title, Video.storage_backend, func.count(Video.id))
        .join(CourseModule, CourseModule.course_id == Course.id)
        .join(ModuleItem, ModuleItem.module_id == CourseModule.id)
        .join(Video, (Video.owner_id == ModuleItem.id) & (Video.owner_type == "module_item"))
        .group_by(Course.id, Course.title, Video.storage_backend)
    )).all()

    counts: dict[uuid.UUID, dict[str, object]] = {}
    for course_id, title, backend, n in rows:
        entry = counts.setdefault(course_id, {"title": title, "r2": 0, "vps": 0})
        entry["r2" if backend == "r2" else "vps"] += n

    return [
        CourseVideoBackendOut(course_id=course_id, title=entry["title"], r2=entry["r2"], vps=entry["vps"])
        for course_id, entry in counts.items()
    ]


@router.get("/courses", response_model=list[CourseAdminOut])
async def list_courses(
    for_picker: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_catalog_read),
):
    _, scope_all = await get_author_permissions(db, current)
    stmt = select(Course)

    if any(r in current.role_values for r in ("admin", "operations", "facilitator")):
        pass
    elif for_picker and await user_has_any_scoped_grant(db, current):
        # Scoped LMS/Operations grantees can pick any platform course into a cohort/program checklist.
        pass
    elif "organization" in current.role_values:
        from app.services.website_events import resolve_user_organization
        org = await resolve_user_organization(db, current)
        if org:
            conds = [Course.organization_id == org.id, Course.created_by == current.id]
            if org.course_scope_all:
                conds.append(Course.is_published.is_(True))
            elif org.allowed_course_ids:
                allowed_uuids = []
                for cid in org.allowed_course_ids:
                    try:
                        allowed_uuids.append(uuid.UUID(str(cid)))
                    except Exception:
                        pass
                if allowed_uuids:
                    conds.append(Course.id.in_(allowed_uuids))
            stmt = stmt.where(or_(*conds))
        else:
            stmt = stmt.where(Course.created_by == current.id)
    elif not scope_all:
        if not await user_can_author_master_lms(db, current):
            return []
        stmt = stmt.where(Course.created_by == current.id)

    rows = (await db.execute(stmt.order_by(Course.created_at.desc()))).scalars().all()
    return [await _course_admin_out(db, c, current) for c in rows]


@router.post("/courses", response_model=CourseAdminOut, status_code=status.HTTP_201_CREATED)
async def create_course(
    body: CourseCreate,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    await _check_instructor(db, body.instructor_id)
    org_id = None
    if "organization" in current.role_values:
        from app.services.website_events import resolve_user_organization
        org = await resolve_user_organization(db, current)
        if org:
            if not org.can_author_courses:
                raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Your organization does not have LMS authoring access")
            org_id = org.id

    course = Course(id=uuid.uuid4(), created_by=current.id, organization_id=org_id, **body.model_dump())
    db.add(course)
    await db.commit()
    await db.refresh(course)
    return await _course_admin_out(db, course, current)


@router.get("/courses/{course_id}", response_model=CourseAdminOut)
async def get_course(
    course_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_catalog_read),
):
    course = await db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    await check_course_read_access(db, current, course)
    return await _course_admin_out(db, course, current)


@router.patch("/courses/{course_id}", response_model=CourseAdminOut)
async def update_course(
    course_id: uuid.UUID,
    body: CourseUpdate,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    course = await db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    await check_course_access(db, current, course)
    changes = body.model_dump(exclude_unset=True)
    if "instructor_id" in changes:
        await _check_instructor(db, changes["instructor_id"])
    if changes.get("show_rating") is True:
        course.rating_auto_hidden = False
    for field, value in changes.items():
        setattr(course, field, value)

    await db.commit()
    await db.refresh(course)
    return await _course_admin_out(db, course, current)


@router.post("/courses/{course_id}/publish", response_model=CourseAdminOut)
async def publish_course(
    course_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    course = await db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    await check_course_publish_access(db, current, course)
    course.is_published = True
    course.submitted_for_review_at = None
    await db.commit()
    await db.refresh(course)
    return await _course_admin_out(db, course, current)


@router.post("/courses/{course_id}/unpublish", response_model=CourseAdminOut)
async def unpublish_course(
    course_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    course = await db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    await check_course_publish_access(db, current, course)
    course.is_published = False
    await db.commit()
    await db.refresh(course)
    return await _course_admin_out(db, course, current)



@router.post("/courses/{course_id}/submit-review")
async def submit_course_review(
    course_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    course = await db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    await check_course_access(db, current, course)
    if course.is_published:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Course is already published")

    course.submitted_for_review_at = datetime.now(timezone.utc)
    from app.services.notification import create_notification
    from app.services.email import send_course_review_submission_email
    admins = (await db.execute(select(User).where(User.roles.any("admin")))).scalars().all()
    who = current.full_name or current.email
    for admin in admins:
        await create_notification(
            db,
            user_id=admin.id,
            title="Course submitted for review",
            body=f"{who} submitted '{course.title}' for review and publishing.",
            type="course_review",
            link=f"/lms-authoring/courses/{course.id}",
        )
        if admin.email:
            await send_course_review_submission_email(
                admin_email=admin.email,
                author_name=who,
                course_title=course.title,
                course_id=str(course.id),
            )
    await db.commit()
    return {"message": "Course submitted for review. Administrators have been notified."}




@router.post("/courses/{course_id}/image", response_model=CourseAdminOut)
async def upload_course_image(
    course_id: uuid.UUID,
    file: UploadFile,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    course = await db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    await check_course_access(db, current, course)

    data = await file.read()
    if not data:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Empty upload")
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Image exceeds the 8MB limit")

    suffix = Path(file.filename or "cover.jpg").suffix or ".jpg"
    path = f"{course_id}/cover{suffix}"
    await storage.upload_to_path(COURSE_IMAGE_BUCKET, path, data, file.content_type or "image/jpeg")

    course.image_bucket = COURSE_IMAGE_BUCKET
    course.image_path = path
    await db.commit()
    await db.refresh(course)
    return await _course_admin_out(db, course, current)



# ── R2 migration visibility (2026-09) ───────────────────────────────────
# "Where does each course's video actually live right now" plus a button to
# move one course at a time — the per-video storage_backend column exists
# specifically to make this incremental, so the admin UI needs to expose it
# incrementally too, not just as a global on/off. See scripts/
# video_migrate_to_r2.py, whose --status/--reencode this mirrors as an API.

class MigrateCourseVideosOut(BaseModel):
    queued: int
    already_on_r2: int
    still_processing: int = 0


@router.post("/courses/{course_id}/videos/migrate-to-r2", response_model=MigrateCourseVideosOut)
async def migrate_course_videos_to_r2(
    course_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    arq_redis: ArqRedis | None = Depends(get_arq_redis),
    current: User = Depends(require_lms_master_write),
):
    """Re-encodes every not-yet-r2 video in this course onto R2, one course
    at a time — "migrate 3 courses today, the rest later" as a button
    instead of an SSH session. Deliberately does not touch `video.status` or
    `video.storage_backend` here: `run_encrypted_transcode` (via
    `enqueue_transcode`, target_backend="r2") owns that zero-downtime swap —
    an already-`ready` video keeps serving its current output for the whole
    re-encode and only swaps once the new output is verified in place."""
    course = await db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    await check_course_access(db, current, course)

    rows = (await db.execute(
        select(Video)
        .join(ModuleItem, ModuleItem.id == Video.owner_id)
        .join(CourseModule, CourseModule.id == ModuleItem.module_id)
        .where(
            Video.owner_type == "module_item", Video.upload_mode == "hls_encrypted",
            CourseModule.course_id == course_id,
        )
    )).scalars().all()

    # Mutually exclusive, in priority order — a still-processing row (a fresh
    # upload's own first-ever transcode) is reported as such even though a new
    # upload already defaults storage_backend="r2" at attach time
    # (_NEW_UPLOAD_BACKEND), well before that transcode ever runs. Counting it
    # in BOTH still_processing and already_on_r2 would let the three counts
    # sum to more than len(rows) and, worse, let the admin UI report "already
    # on R2 — nothing to migrate" for a course that actually has uploads still
    # in flight.
    still_processing_rows = [v for v in rows if v.status in ("pending", "processing")]
    settled_rows = [v for v in rows if v.status not in ("pending", "processing")]
    already_on_r2 = sum(1 for v in settled_rows if v.storage_backend == "r2")
    to_migrate = [v for v in settled_rows if v.storage_backend != "r2"]
    for video in to_migrate:
        await enqueue_transcode(arq_redis, video.id, target_backend="r2")

    return MigrateCourseVideosOut(
        queued=len(to_migrate), already_on_r2=already_on_r2,
        still_processing=len(still_processing_rows),
    )


@router.delete("/courses/{course_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_course(
    course_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    """Refuses if any student has ever enrolled (LM1-5 spec). An unpublished,
    never-enrolled course cascades — nothing else references it."""
    course = await db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    await check_course_access(db, current, course)

    enrollment_count = await db.scalar(
        select(func.count()).select_from(Enrollment).where(Enrollment.course_id == course_id)
    )
    if enrollment_count:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail=f"This course has {enrollment_count} enrollment(s) and can't be deleted. Unpublish it instead.",
        )

    # Same orphaned-row/storage-leak concern as delete_item — `Video` rows
    # have no DB-level FK to cascade off of ModuleItem, so every video-kind
    # item's row (and its storage objects) needs cleaning up explicitly
    # before the CourseModule/ModuleItem tree cascades away underneath it.
    video_item_ids = (await db.execute(
        select(ModuleItem.id)
        .join(CourseModule, ModuleItem.module_id == CourseModule.id)
        .where(CourseModule.course_id == course_id, ModuleItem.kind == "video")
    )).scalars().all()
    for item_id_ in video_item_ids:
        video = await get_video_for_owner(db, owner_type="module_item", owner_id=item_id_)
        if video is not None:
            await delete_video(db, video)

    await db.delete(course)
    await db.commit()


# ── modules ──────────────────────────────────────────────────────────────────

@router.get("/courses/{course_id}/modules", response_model=list[ModuleAdminOut])
async def list_modules(
    course_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_catalog_read),
):
    course = await db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    await check_course_read_access(db, current, course)
    rows = (await db.execute(
        select(CourseModule).where(CourseModule.course_id == course_id).order_by(CourseModule.position)
    )).scalars().all()
    if not rows:
        return []
    module_ids = [m.id for m in rows]
    counts_rows = (await db.execute(
        select(ModuleItem.module_id, ModuleItem.kind, func.count(ModuleItem.id))
        .where(ModuleItem.module_id.in_(module_ids))
        .group_by(ModuleItem.module_id, ModuleItem.kind)
    )).all()
    by_mod: dict[uuid.UUID, dict[str, int]] = {}
    for mod_id, kind, cnt in counts_rows:
        by_mod.setdefault(mod_id, {})[kind] = int(cnt)
    return [
        ModuleAdminOut(
            id=m.id,
            course_id=m.course_id,
            title=m.title,
            position=m.position,
            items_count=sum(by_mod.get(m.id, {}).values()),
            item_counts_by_kind=by_mod.get(m.id, {}),
        )
        for m in rows
    ]


@router.post("/courses/{course_id}/modules", response_model=ModuleAdminOut, status_code=status.HTTP_201_CREATED)
async def create_module(
    course_id: uuid.UUID,
    body: ModuleCreate,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    course = await db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    await check_course_access(db, current, course)

    position = body.position
    if position is None:
        max_pos = await db.scalar(
            select(func.max(CourseModule.position)).where(CourseModule.course_id == course_id)
        )
        position = (max_pos or 0) + 1

    existing = (await db.execute(
        select(CourseModule.id).where(CourseModule.course_id == course_id, CourseModule.position == position)
    )).first()
    if existing:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=f"Position {position} is already taken in this course")

    module = CourseModule(id=uuid.uuid4(), course_id=course_id, title=body.title, position=position)
    db.add(module)
    await db.commit()
    await db.refresh(module)
    return module


@router.post("/courses/{course_id}/modules/reorder", response_model=list[ModuleAdminOut])
async def reorder_modules(
    course_id: uuid.UUID,
    body: ModuleReorderIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    course = await db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    await check_course_access(db, current, course)

    modules = (await db.execute(
        select(CourseModule).where(CourseModule.course_id == course_id)
    )).scalars().all()
    by_id = {m.id: m for m in modules}
    if set(body.module_ids) != set(by_id) or len(body.module_ids) != len(by_id):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="module_ids must include every module in this course exactly once",
        )

    # The (course_id, position) unique constraint isn't deferrable, so a direct
    # swap can collide mid-transaction — offset to negative positions first,
    # then assign the final 1..N order.
    for offset, module_id in enumerate(body.module_ids, start=1):
        by_id[module_id].position = -offset
    await db.flush()
    for position, module_id in enumerate(body.module_ids, start=1):
        by_id[module_id].position = position
    await db.commit()

    rows = (await db.execute(
        select(CourseModule).where(CourseModule.course_id == course_id).order_by(CourseModule.position)
    )).scalars().all()
    if not rows:
        return []
    module_ids = [m.id for m in rows]
    counts_rows = (await db.execute(
        select(ModuleItem.module_id, ModuleItem.kind, func.count(ModuleItem.id))
        .where(ModuleItem.module_id.in_(module_ids))
        .group_by(ModuleItem.module_id, ModuleItem.kind)
    )).all()
    by_mod: dict[uuid.UUID, dict[str, int]] = {}
    for mod_id, kind, cnt in counts_rows:
        by_mod.setdefault(mod_id, {})[kind] = int(cnt)
    return [
        ModuleAdminOut(
            id=m.id,
            course_id=m.course_id,
            title=m.title,
            position=m.position,
            items_count=sum(by_mod.get(m.id, {}).values()),
            item_counts_by_kind=by_mod.get(m.id, {}),
        )
        for m in rows
    ]


@router.get("/modules/{module_id}", response_model=ModuleAdminOut)
async def get_module(
    module_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    """The module-detail authoring page only has `module_id` in its URL (no
    `course_id` alongside it) — it needs this to show/rename the module
    itself, not just list the items inside it."""
    module = await db.get(CourseModule, module_id)
    if module is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Module not found")
    await check_module_access(db, current, module)
    return module


@router.patch("/modules/{module_id}", response_model=ModuleAdminOut)
async def update_module(
    module_id: uuid.UUID,
    body: ModuleUpdate,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    module = await db.get(CourseModule, module_id)
    if module is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Module not found")
    await check_module_access(db, current, module)

    changes = body.model_dump(exclude_unset=True)
    if "position" in changes and changes["position"] != module.position:
        existing = (await db.execute(
            select(CourseModule.id).where(
                CourseModule.course_id == module.course_id, CourseModule.position == changes["position"]
            )
        )).first()
        if existing:
            raise HTTPException(status.HTTP_409_CONFLICT, detail="Position already taken in this course")

    for field, value in changes.items():
        setattr(module, field, value)
    await db.commit()
    await db.refresh(module)
    return module


@router.delete("/modules/{module_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_module(
    module_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    module = await db.get(CourseModule, module_id)
    if module is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Module not found")
    await check_module_access(db, current, module)
    await db.delete(module)
    await db.commit()


# ── items ────────────────────────────────────────────────────────────────────

async def _item_admin_out(db: AsyncSession, item: ModuleItem) -> ItemAdminOut:
    """Video items store `content = {}` on the row — the real state (has the
    upload finished transcoding, is it watchable yet) lives on the standardized
    `Video` row (owner_type="module_item"), written asynchronously by the ARQ
    worker. Every item-returning admin endpoint goes through this so the
    authoring UI can show it instead of leaving the author to guess whether
    an upload actually finished."""
    content = dict(item.content)
    if item.kind == "video":
        video = await get_video_for_owner(db, owner_type="module_item", owner_id=item.id)
        content = {
            "transcode_status": video.status if video else None,
            "transcode_error": video.status_error if video else None,
            "duration_seconds": video.duration_seconds if video else None,
            "video_id": str(video.id) if video else None,
        }
    return ItemAdminOut(
        id=item.id, module_id=item.module_id, kind=item.kind, title=item.title,
        is_required=item.is_required, position=item.position, content=content,
    )


@router.get("/modules/{module_id}/items", response_model=list[ItemAdminOut])
async def list_items(
    module_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    module = await db.get(CourseModule, module_id)
    if module is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Module not found")
    await check_module_access(db, current, module)
    rows = (await db.execute(
        select(ModuleItem).where(ModuleItem.module_id == module_id).order_by(ModuleItem.position)
    )).scalars().all()
    return [await _item_admin_out(db, item) for item in rows]


@router.post("/modules/{module_id}/items", response_model=ItemAdminOut, status_code=status.HTTP_201_CREATED)
async def create_item(
    module_id: uuid.UUID,
    body: ItemCreate,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    module = await db.get(CourseModule, module_id)
    if module is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Module not found")
    await check_module_access(db, current, module)

    content = _validated_content(kind=body.kind, content=body.content)

    position = body.position
    if position is None:
        max_pos = await db.scalar(
            select(func.max(ModuleItem.position)).where(ModuleItem.module_id == module_id)
        )
        position = (max_pos or 0) + 1

    existing = (await db.execute(
        select(ModuleItem.id).where(ModuleItem.module_id == module_id, ModuleItem.position == position)
    )).first()
    if existing:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=f"Position {position} is already taken in this module")

    item = ModuleItem(
        id=uuid.uuid4(), module_id=module_id, position=position, kind=body.kind,
        is_required=body.is_required, title=body.title, content=content,
    )
    db.add(item)
    await db.commit()
    await db.refresh(item)
    return await _item_admin_out(db, item)


@router.post("/modules/{module_id}/items/reorder", response_model=list[ItemAdminOut])
async def reorder_items(
    module_id: uuid.UUID,
    body: ItemReorderIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    module = await db.get(CourseModule, module_id)
    if module is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Module not found")
    await check_module_access(db, current, module)

    items = (await db.execute(
        select(ModuleItem).where(ModuleItem.module_id == module_id)
    )).scalars().all()
    by_id = {i.id: i for i in items}
    if set(body.item_ids) != set(by_id) or len(body.item_ids) != len(by_id):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="item_ids must include every item in this module exactly once",
        )

    for offset, item_id in enumerate(body.item_ids, start=1):
        by_id[item_id].position = -offset
    await db.flush()
    for position, item_id in enumerate(body.item_ids, start=1):
        by_id[item_id].position = position
    await db.commit()

    rows = (await db.execute(
        select(ModuleItem).where(ModuleItem.module_id == module_id).order_by(ModuleItem.position)
    )).scalars().all()
    return [await _item_admin_out(db, item) for item in rows]


@router.patch("/items/{item_id}", response_model=ItemAdminOut)
async def update_item(
    item_id: uuid.UUID,
    body: ItemUpdate,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    item = await db.get(ModuleItem, item_id)
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Item not found")
    await check_item_access(db, current, item)

    changes = body.model_dump(exclude_unset=True)
    if "content" in changes:
        changes["content"] = _validated_content(kind=item.kind, content=changes["content"])
    if "position" in changes and changes["position"] != item.position:
        existing = (await db.execute(
            select(ModuleItem.id).where(
                ModuleItem.module_id == item.module_id, ModuleItem.position == changes["position"]
            )
        )).first()
        if existing:
            raise HTTPException(status.HTTP_409_CONFLICT, detail="Position already taken in this module")

    for field, value in changes.items():
        setattr(item, field, value)
    await db.commit()
    await db.refresh(item)
    return await _item_admin_out(db, item)


@router.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_item(
    item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    item = await db.get(ModuleItem, item_id)
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Item not found")
    await check_item_access(db, current, item)
    # `Video.owner_id` carries no DB-level FK (service-layer-enforced, like
    # every other owner_type/owner_id pair) — unlike the old ModuleVideo's
    # item_id FK (ON DELETE CASCADE), deleting the item alone would leave an
    # orphaned Video row and its storage objects behind.
    if item.kind == "video":
        video = await get_video_for_owner(db, owner_type="module_item", owner_id=item.id)
        if video is not None:
            await delete_video(db, video)
    await db.delete(item)
    await db.commit()


# ── attachments (PDF reader, 2026-08-09) ─────────────────────────────────────
# Same two-step shape as video (create the empty item, then upload the file),
# but synchronous — a PDF has no transcode step, so the file reference alone
# (bucket/path/filename/size_bytes) is the whole story, written straight into
# `content` with no separate state table.

@router.post("/items/{item_id}/attachment", response_model=ItemAdminOut)
async def upload_attachment(
    item_id: uuid.UUID,
    file: UploadFile,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    item = await db.get(ModuleItem, item_id)
    if item is None or item.kind != "attachment":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attachment item not found")
    await check_item_access(db, current, item)

    if file.content_type != "application/pdf":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Only PDF files are supported")

    data = await file.read()
    if not data:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Empty upload")
    if len(data) > MAX_ATTACHMENT_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="PDF exceeds the 25MB limit")

    filename = Path(file.filename or "document.pdf").name
    path = f"{item_id}/{filename}"
    await storage.upload_to_path(ATTACHMENT_BUCKET, path, data, "application/pdf")

    item.content = {
        "bucket": ATTACHMENT_BUCKET, "path": path, "filename": filename, "size_bytes": len(data),
    }
    await db.commit()
    await db.refresh(item)
    return await _item_admin_out(db, item)


@router.get("/items/{item_id}/attachment/url", response_model=AttachmentUrlOut)
async def get_admin_attachment_url(
    item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    """Generates a signed URL for author-side preview of course module attachment PDFs."""
    item = await db.get(ModuleItem, item_id)
    if item is None or item.kind != "attachment":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attachment item not found")
    await check_item_access(db, current, item)
    bucket = item.content.get("bucket") if item.content else None
    path = item.content.get("path") if item.content else None
    if not bucket or not path:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No file uploaded for this attachment yet")
    url = await storage.get_signed_url(bucket, path)
    return AttachmentUrlOut(url=url, filename=item.content.get("filename"))


QUIZ_IMAGE_BUCKET = "lms-quiz-images"
MAX_QUIZ_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB


@router.post("/quiz-images")
async def upload_quiz_image(
    file: UploadFile,
    current: User = Depends(require_lms_master_write),
) -> dict:
    """Upload a diagram/image to be embedded in a course quiz question."""
    data = await file.read()
    if not data:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Empty upload")
    if len(data) > MAX_QUIZ_IMAGE_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Image exceeds the 10MB limit")

    filename = Path(file.filename or "image.png").name
    clean_name = re.sub(r"[^\w\.-]", "_", filename)
    path = f"{uuid.uuid4().hex[:8]}_{clean_name}"
    url = await storage.upload_file(QUIZ_IMAGE_BUCKET, path, data, file.content_type or "image/png")
    return {"url": url, "path": path}


@router.get("/items/{item_id}/video/playback")
async def get_admin_video_playback(
    item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
) -> dict:
    """Author-side preview for course module videos."""
    item = await db.get(ModuleItem, item_id)
    if item is None or item.kind != "video":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Video item not found")
    await check_item_access(db, current, item)
    video = await get_video_for_owner(db, owner_type="module_item", owner_id=item_id)
    if video is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No video uploaded for this item yet")
    info = await get_playback_info(db, video)
    return {"url": info.get("url") or "", "video_info": info}


# ── video checkpoints (timeline notes + mid-video quizzes, 2026-08-07) ───────
# Belong to the video item they're drawn on — see the video_checkpoints
# migration docstring for why this replaced the old quiz-item +
# mid_video_at_seconds indirection.

async def _video_item(db: AsyncSession, item_id: uuid.UUID) -> ModuleItem:
    item = await db.get(ModuleItem, item_id)
    if item is None or item.kind != "video":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Video item not found")
    return item


def _apply_checkpoint_content_rules(
    kind: str, start_seconds: float, end_seconds: float | None, content: dict,
) -> tuple[float | None, dict]:
    validated = _validated_checkpoint_content(kind=kind, content=content)
    if kind == "note":
        if end_seconds is None or end_seconds <= start_seconds:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Notes need an end_seconds greater than start_seconds",
            )
        return end_seconds, validated
    # quiz — a single moment, not a window, whatever end_seconds was passed is ignored
    return None, validated


@router.get("/items/{video_item_id}/checkpoints", response_model=list[VideoCheckpointAdminOut])
async def list_checkpoints(
    video_item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    item = await _video_item(db, video_item_id)
    await check_item_access(db, current, item)
    rows = (await db.execute(
        select(VideoCheckpoint)
        .where(VideoCheckpoint.item_id == video_item_id)
        .order_by(VideoCheckpoint.start_seconds)
    )).scalars().all()
    return rows


@router.post(
    "/items/{video_item_id}/checkpoints", response_model=VideoCheckpointAdminOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_checkpoint(
    video_item_id: uuid.UUID,
    body: VideoCheckpointCreate,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    item = await _video_item(db, video_item_id)
    await check_item_access(db, current, item)
    end_seconds, content = _apply_checkpoint_content_rules(
        body.kind, body.start_seconds, body.end_seconds, body.content,
    )
    checkpoint = VideoCheckpoint(
        id=uuid.uuid4(), item_id=video_item_id, start_seconds=body.start_seconds,
        end_seconds=end_seconds, kind=body.kind, content=content,
    )
    db.add(checkpoint)
    await db.commit()
    await db.refresh(checkpoint)
    return checkpoint


@router.patch("/checkpoints/{checkpoint_id}", response_model=VideoCheckpointAdminOut)
async def update_checkpoint(
    checkpoint_id: uuid.UUID,
    body: VideoCheckpointUpdate,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    checkpoint = await db.get(VideoCheckpoint, checkpoint_id)
    if checkpoint is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Checkpoint not found")
    await check_checkpoint_access(db, current, checkpoint)

    changes = body.model_dump(exclude_unset=True)
    start_seconds = changes.get("start_seconds", checkpoint.start_seconds)
    end_seconds = changes.get("end_seconds", checkpoint.end_seconds)
    content = changes.get("content", checkpoint.content)
    end_seconds, content = _apply_checkpoint_content_rules(checkpoint.kind, start_seconds, end_seconds, content)

    checkpoint.start_seconds = start_seconds
    checkpoint.end_seconds = end_seconds
    checkpoint.content = content
    await db.commit()
    await db.refresh(checkpoint)
    return checkpoint


@router.delete("/checkpoints/{checkpoint_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_checkpoint(
    checkpoint_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    checkpoint = await db.get(VideoCheckpoint, checkpoint_id)
    if checkpoint is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Checkpoint not found")
    await check_checkpoint_access(db, current, checkpoint)
    await db.delete(checkpoint)
    await db.commit()


# ── LMS Program checklist (2026-08-21 redesign) ─────────────────────────────
# Replaces the old flat program_curriculum/cohort_curriculum course list —
# see models/lms/program.py's module docstring for the full shape. A cohort
# override (below) with ANY item rows overrides its program's checklist
# outright, same nearest-wins idiom the old tables used.

async def _items_for_owner(db: AsyncSession, *, owner_type: str, owner_id: uuid.UUID) -> list[LmsProgramItem]:
    items = list((await db.execute(
        select(LmsProgramItem)
        .where(LmsProgramItem.owner_type == owner_type, LmsProgramItem.owner_id == owner_id)
        .order_by(LmsProgramItem.position)
    )).scalars().all())
    if items and [i.position for i in items] != list(range(1, len(items) + 1)):
        items = await renumber_program_items(db, owner_type=owner_type, owner_id=owner_id, commit=True)
    return items


async def _assert_lms_program_access(
    db: AsyncSession,
    program_id: uuid.UUID | None,
    user: User,
    *,
    read_only: bool = False,
) -> None:
    if is_staff(user):
        return
    if program_id is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Operation not permitted")
    if await has_program_lms_access(db, program_id=program_id, user=user):
        return
    if read_only:
        if await can_org_read_program_template(db, program_id, user):
            return
    elif await is_program_org_manager(db, program_id, user):
        return
    raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Operation not permitted")


async def _assert_lms_program_item_access(
    db: AsyncSession,
    item: LmsProgramItem,
    user: User,
    *,
    read_only: bool = False,
) -> None:
    if is_staff(user):
        return
    if item.owner_type == "cohort_override":
        ov = await db.get(LmsProgramCohortOverride, item.owner_id)
        if ov is not None:
            await _enforce_cohort_lms_access(db, ov.cohort_id, user, read_only=read_only)
            return
    elif item.owner_type == "program":
        lp = await db.get(LmsProgram, item.owner_id)
        if lp is not None:
            await _assert_lms_program_access(db, lp.program_id, user, read_only=read_only)
            return
    elif item.owner_type == "variation":
        from app.models.sessions.program_variation import ProgramVariation

        var = await db.get(ProgramVariation, item.owner_id)
        if var is not None:
            await _assert_lms_program_access(db, var.program_id, user, read_only=read_only)
            return
    raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Operation not permitted")


async def program_out(
    db: AsyncSession, program: LmsProgram, *, variation_id: uuid.UUID | None = None
) -> LmsProgramOut:
    if variation_id is not None:
        items = await _items_for_owner(db, owner_type="variation", owner_id=variation_id)
    else:
        items = await _items_for_owner(db, owner_type="program", owner_id=program.id)
    poster_url = program.poster_template_url
    if not poster_url and program.program_id is not None:
        sp = await db.get(Program, program.program_id)
        if sp and sp.poster_template_url:
            poster_url = sp.poster_template_url
    return LmsProgramOut(
        id=program.id, program_id=program.program_id, name=program.name,
        description=program.description, certificate_required=program.certificate_required,
        poster_template_url=poster_url,
        image_url=await storage.resolve_url(program.image_bucket, program.image_path),
        items=await items_out(db, items),
    )


@router.get("/import-sources")
async def list_import_sources(
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_catalog_read),
):
    """All platform programs and cohorts available to browse as import sources in
    the LMS checklist Import modal, independent of whether the caller manages them."""
    progs = (
        await db.execute(select(Program).order_by(Program.name.asc()))
    ).scalars().all()
    cohorts = (
        await db.execute(
            select(Cohort)
            .where(
                Cohort.is_template_legacy.is_(False),
                Cohort.status != "draft",
                ~Cohort.name.ilike("[Template]%"),
            )
            .order_by(Cohort.created_at.desc())
        )
    ).scalars().all()
    return {
        "programs": [
            {"id": str(p.id), "name": p.name, "code": p.code, "is_competition": bool(p.is_competition)}
            for p in progs
        ],
        "cohorts": [
            {
                "id": str(c.id),
                "name": c.name,
                "program_id": str(c.program_id),
                "status": c.status,
                "starts_on": c.starts_on.isoformat() if c.starts_on else None,
            }
            for c in cohorts
        ],
    }


@router.get("/programs", response_model=list[LmsProgramOut])
async def list_lms_programs(
    program_id: uuid.UUID | None = None,
    variation_id: uuid.UUID | None = None,
    for_import: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_catalog_read),
):
    """`?program_id=` is how the authoring UI finds "does this Sessions
    Program already have a checklist" without a dedicated lookup endpoint —
    there's no `UNIQUE(program_id)` violation to catch client-side since a
    fresh page load has no id to retry with."""
    allow_all_for_import = (for_import is True) and (
        is_staff(current) or await user_has_any_scoped_grant(db, current)
    )
    if not is_staff(current) and not allow_all_for_import and program_id is not None:
        await _assert_lms_program_access(db, program_id, current, read_only=True)
    query = select(LmsProgram)
    if program_id is not None:
        query = query.where(LmsProgram.program_id == program_id)
    programs = (await db.execute(query.order_by(LmsProgram.name))).scalars().all()
    if not is_staff(current) and not allow_all_for_import:
        granted_progs = await scoped_program_access_map(db, current)
        programs = [
            p for p in programs
            if p.program_id is not None and (
                p.program_id in granted_progs
                or await can_org_read_program_template(db, p.program_id, current)
            )
        ]
    return [await program_out(db, p, variation_id=variation_id) for p in programs]


@router.post("/programs", response_model=LmsProgramOut, status_code=status.HTTP_201_CREATED)
async def create_lms_program(
    body: LmsProgramCreate, db: AsyncSession = Depends(get_db), current: User = Depends(require_lms_catalog_read),
):
    await _assert_lms_program_access(db, body.program_id, current, read_only=False)
    if body.program_id is not None:
        program = await db.get(Program, body.program_id)
        if program is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Program not found")
        dup = await db.scalar(select(LmsProgram.id).where(LmsProgram.program_id == body.program_id))
        if dup:
            raise HTTPException(status.HTTP_409_CONFLICT, detail="This program already has an LMS checklist")
    entry = LmsProgram(
        id=uuid.uuid4(), program_id=body.program_id, name=body.name,
        description=body.description, certificate_required=body.certificate_required,
        poster_template_url=body.poster_template_url,
    )
    if body.poster_template_url and body.program_id is not None:
        sp = await db.get(Program, body.program_id)
        if sp:
            sp.poster_template_url = body.poster_template_url
    db.add(entry)
    await db.commit()
    await db.refresh(entry)
    return await program_out(db, entry)


@router.get("/programs/{lms_program_id}", response_model=LmsProgramOut)
async def get_lms_program(
    lms_program_id: uuid.UUID,
    variation_id: uuid.UUID | None = None,
    for_import: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_catalog_read),
):
    entry = await db.get(LmsProgram, lms_program_id)
    if entry is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="LMS Program not found")
    allow_all_for_import = (for_import is True) and (
        is_staff(current) or await user_has_any_scoped_grant(db, current)
    )
    if not allow_all_for_import:
        await _assert_lms_program_access(db, entry.program_id, current, read_only=True)
    return await program_out(db, entry, variation_id=variation_id)


@router.patch("/programs/{lms_program_id}", response_model=LmsProgramOut)
async def update_lms_program(
    lms_program_id: uuid.UUID, body: LmsProgramUpdate,
    db: AsyncSession = Depends(get_db), current: User = Depends(require_lms_catalog_read),
):
    entry = await db.get(LmsProgram, lms_program_id)
    if entry is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="LMS Program not found")
    await _assert_lms_program_access(db, entry.program_id, current, read_only=False)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(entry, field, value)
    if "poster_template_url" in body.model_dump(exclude_unset=True) and entry.program_id is not None:
        sp = await db.get(Program, entry.program_id)
        if sp:
            sp.poster_template_url = body.poster_template_url
    await db.commit()
    await db.refresh(entry)
    return await program_out(db, entry)


@router.delete("/programs/{lms_program_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_lms_program(
    lms_program_id: uuid.UUID, db: AsyncSession = Depends(get_db), current: User = Depends(require_lms_catalog_read),
):
    entry = await db.get(LmsProgram, lms_program_id)
    if entry is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="LMS Program not found")
    await _assert_lms_program_access(db, entry.program_id, current, read_only=False)
    await db.delete(entry)
    await db.commit()


@router.post("/programs/{lms_program_id}/image", response_model=LmsProgramOut)
async def upload_lms_program_image(
    lms_program_id: uuid.UUID,
    file: UploadFile,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_catalog_read),
):
    program = await db.get(LmsProgram, lms_program_id)
    if program is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="LMS Program not found")
    await _assert_lms_program_access(db, program.program_id, current, read_only=False)

    data = await file.read()
    if not data:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Empty upload")
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Image exceeds the 8MB limit")

    suffix = Path(file.filename or "cover.jpg").suffix or ".jpg"
    image_path = f"{lms_program_id}/cover{suffix}"
    await storage.upload_to_path(PROGRAM_IMAGE_BUCKET, image_path, data, file.content_type or "image/jpeg")

    program.image_bucket = PROGRAM_IMAGE_BUCKET
    program.image_path = image_path
    await db.commit()
    await db.refresh(program)
    return await program_out(db, program)


async def _assert_item_book_access(db: AsyncSession, current: User, body: LmsProgramItemIn) -> None:
    if body.book_id is None or can_manage_master_books(current):
        return
    if await user_has_any_scoped_grant(db, current):
        return
    bk = await db.get(LmsBook, body.book_id)
    if bk is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Book not found")
    org = await resolve_book_user_org(db, current)
    if org is None or not await is_book_allowed_for_org(db, org, bk):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Book access is not enabled for your organization")


def _lms_item_owner(lms_program_id: uuid.UUID, variation_id: uuid.UUID | None) -> tuple[str, uuid.UUID]:
    return ("variation", variation_id) if variation_id is not None else ("program", lms_program_id)


async def _assert_kit_handover_allowed(
    db: AsyncSession,
    *,
    current: User,
    item_type: str,
    program_id: uuid.UUID | None = None,
    cohort: Cohort | None = None,
) -> None:
    """Kit handover uses SpacePoint's internal warehouse inventory — block
    partner (`organization`) users and partner runs/programs."""
    if item_type != "kit_handover":
        return
    if "organization" in current.role_values and not is_staff(current):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Kit handover is not available for partner organizations",
        )
    if cohort is not None and cohort.management_mode == "partner":
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Kit handover is not available for partner runs",
        )
    pid = program_id or (cohort.program_id if cohort is not None else None)
    if pid is not None:
        prog_org_id = await db.scalar(select(Program.organization_id).where(Program.id == pid))
        if prog_org_id is not None:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Kit handover is not available for partner programs",
            )


@router.get("/kit-templates")
async def list_lms_kit_templates(
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_catalog_read),
):
    """Lightweight kit template options for LMS checklist authoring so
    facilitators don't need full inventory storekeeper access."""
    if "organization" in current.role_values and not is_staff(current):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Kit handover is not available for partner organizations",
        )
    from app.models.inventory.kit_template import KitTemplate

    rows = (await db.execute(
        select(KitTemplate.id, KitTemplate.name, KitTemplate.code)
        .where(KitTemplate.is_active.is_(True))
        .order_by(KitTemplate.code.asc(), KitTemplate.name.asc())
    )).all()
    return [{"id": str(r.id), "name": r.name, "code": r.code} for r in rows]


@router.post("/programs/{lms_program_id}/items", response_model=LmsProgramItemOut, status_code=status.HTTP_201_CREATED)
async def add_lms_program_item(
    lms_program_id: uuid.UUID, body: LmsProgramItemIn,
    variation_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db), current: User = Depends(require_lms_catalog_read),
):
    program = await db.get(LmsProgram, lms_program_id)
    if program is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="LMS Program not found")
    await _assert_lms_program_access(db, program.program_id, current, read_only=False)
    await _assert_kit_handover_allowed(db, current=current, item_type=body.item_type, program_id=program.program_id)
    owner_type, owner_id = _lms_item_owner(program.id, variation_id)
    validate_item_payload(body)
    await validate_item_refs(db, body)
    await _assert_item_book_access(db, current, body)
    await check_item_conflicts(db, owner_type=owner_type, owner_id=owner_id, body=body)
    position = body.position or await next_position(db, owner_type=owner_type, owner_id=owner_id)
    item = LmsProgramItem(
        id=uuid.uuid4(), owner_type=owner_type, owner_id=owner_id, position=position,
        **body.model_dump(exclude={"position"}),
    )
    db.add(item)
    await db.flush()
    if variation_id is None:
        await sync_program_assignments(db, lms_program_id=program.id)
    await db.commit()
    await db.refresh(item)
    return await item_out(db, item)


@router.post("/programs/{lms_program_id}/variations/{variation_id}/fork", response_model=LmsProgramOut)
async def fork_lms_program_to_variation(
    lms_program_id: uuid.UUID,
    variation_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_catalog_read),
):
    """Clone program-level LMS checklist items into a variation's own item list (no-op if already customized)."""
    from app.models.sessions.program_variation import ProgramVariation
    from app.services.sessions.variations import _clone_lms_items_to_variation

    lms_prog = await db.get(LmsProgram, lms_program_id)
    if lms_prog is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="LMS Program not found")
    await _assert_lms_program_access(db, lms_prog.program_id, current, read_only=False)
    var = await db.get(ProgramVariation, variation_id)
    if var is None or (lms_prog.program_id is not None and var.program_id != lms_prog.program_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Program variation not found")

    existing = await _items_for_owner(db, owner_type="variation", owner_id=variation_id)
    if not existing:
        prog_items = await _items_for_owner(db, owner_type="program", owner_id=lms_prog.id)
        if prog_items:
            await _clone_lms_items_to_variation(db, prog_items, var.program_id, variation_id)
            await db.commit()
    return await program_out(db, lms_prog, variation_id=variation_id)


@router.patch("/programs/{lms_program_id}/items/{item_id}", response_model=LmsProgramItemOut)
async def update_lms_program_item(
    lms_program_id: uuid.UUID, item_id: uuid.UUID, body: LmsProgramItemIn,
    variation_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db), current: User = Depends(require_lms_catalog_read),
):
    lms_prog = await db.get(LmsProgram, lms_program_id)
    if lms_prog is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="LMS Program not found")
    await _assert_lms_program_access(db, lms_prog.program_id, current, read_only=False)
    await _assert_kit_handover_allowed(db, current=current, item_type=body.item_type, program_id=lms_prog.program_id)
    owner_type, owner_id = _lms_item_owner(lms_program_id, variation_id)
    item = (await db.execute(
        select(LmsProgramItem).where(
            LmsProgramItem.id == item_id, LmsProgramItem.owner_type == owner_type, LmsProgramItem.owner_id == owner_id,
        )
    )).scalars().first()
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Item not found")
    guard_locked_submission_scope(item, body)
    validate_item_payload(body)
    await validate_item_refs(db, body, require_active_quiz=False)
    await _assert_item_book_access(db, current, body)
    await check_item_conflicts(db, owner_type=owner_type, owner_id=owner_id, body=body, exclude_item_id=item.id)
    prev_signature = (item.item_type, item.mission_id, item.scope)
    for field, value in body.model_dump(exclude={"position"}).items():
        setattr(item, field, value)
    if body.position is not None:
        item.position = body.position
    if (
        (item.item_type, item.mission_id, item.scope) != prev_signature
        and (prev_signature[0] == "mission_run" or item.item_type == "mission_run")
    ):
        await reconcile_changed_mission_run_item(db, item=item)
    await db.commit()
    await db.refresh(item)
    return await item_out(db, item)



@router.delete("/programs/{lms_program_id}/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_lms_program_item(
    lms_program_id: uuid.UUID, item_id: uuid.UUID,
    variation_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db), current: User = Depends(require_lms_catalog_read),
):
    lms_prog = await db.get(LmsProgram, lms_program_id)
    if lms_prog is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="LMS Program not found")
    await _assert_lms_program_access(db, lms_prog.program_id, current, read_only=False)
    owner_type, owner_id = _lms_item_owner(lms_program_id, variation_id)
    item = (await db.execute(
        select(LmsProgramItem).where(
            LmsProgramItem.id == item_id, LmsProgramItem.owner_type == owner_type, LmsProgramItem.owner_id == owner_id,
        )
    )).scalars().first()
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Item not found")
    if item.pdf_path:
        await storage.delete_file(PROGRAM_ITEM_PDF_BUCKET, item.pdf_path)
    await db.delete(item)
    await db.flush()
    await renumber_program_items(db, owner_type=owner_type, owner_id=owner_id)
    await db.commit()


# ── pdf items (2026-08-31) — same two-step create-then-upload shape as a
# module `attachment` item: the item itself (title/description/etc.) is
# created through the generic item endpoints above like any other type,
# then the file is attached here, flat by item_id since it's the same
# LmsProgramItem row regardless of whether it's program- or
# cohort-override-owned. ────────────────────────────────────────────────────

@router.post("/items/{item_id}/pdf", response_model=LmsProgramItemOut)
async def upload_program_item_pdf(
    item_id: uuid.UUID, file: UploadFile,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    # A pdf-type item's own content is a PDF; any other item type can
    # instead carry a `pdf` guideline (the Roadmap board's "view the
    # guideline" step) — either way it's the same file, same pdf_path.
    item = await db.get(LmsProgramItem, item_id)
    if item is None or (item.item_type != "pdf" and item.guideline_kind != "pdf"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="PDF item not found")
    await _assert_lms_program_item_access(db, item, current, read_only=False)

    if file.content_type != "application/pdf":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Only PDF files are supported")

    data = await file.read()
    if not data:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Empty upload")
    if len(data) > MAX_ATTACHMENT_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="PDF exceeds the 25MB limit")

    if item.pdf_path:
        await storage.delete_file(PROGRAM_ITEM_PDF_BUCKET, item.pdf_path)
    filename = Path(file.filename or "document.pdf").name
    path = f"program-items/{item_id}/{filename}"
    item.pdf_path = await storage.upload_to_path(PROGRAM_ITEM_PDF_BUCKET, path, data, "application/pdf")
    await db.commit()
    await db.refresh(item)
    return await item_out(db, item)



@router.delete("/items/{item_id}/pdf", response_model=LmsProgramItemOut)
async def delete_program_item_pdf(
    item_id: uuid.UUID, db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    item = await db.get(LmsProgramItem, item_id)
    if item is None or (item.item_type != "pdf" and item.guideline_kind != "pdf"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="PDF item not found")
    await _assert_lms_program_item_access(db, item, current, read_only=False)
    if item.pdf_path:
        await storage.delete_file(PROGRAM_ITEM_PDF_BUCKET, item.pdf_path)
        item.pdf_path = None
        await db.commit()
        await db.refresh(item)
    return await item_out(db, item)



@router.get("/items/{item_id}/pdf-url")
async def get_program_item_pdf_url(
    item_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: User = Depends(get_current_active_user),
) -> dict[str, str]:
    """Authoring-side preview — same resolve-fresh posture as the student
    endpoint (routers/lms/student.py::program_item_pdf_url)."""
    item = await db.get(LmsProgramItem, item_id)
    if item is None or (item.item_type != "pdf" and item.guideline_kind != "pdf") or not item.pdf_path:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No PDF uploaded for this item yet")
    url = await storage.get_signed_url(PROGRAM_ITEM_PDF_BUCKET, item.pdf_path)
    return {"url": url}


# ── A `video` guideline: link (any item type) or upload (2026-09) ──────────
# Same two-step create-item-then-attach-video shape as the PDF endpoints
# above, through the standardized video service instead of a bespoke path —
# this is the actual "attach a real uploaded video anywhere" capability
# closing (previously link-only). Reuses the platform-wide 4GB upload cap
# (MAX_ATTACHMENT_BYTES, PR #41) rather than inventing a new one.

class GuidelineVideoEmbedIn(BaseModel):
    url: str


@router.post("/items/{item_id}/guideline/video/embed", response_model=LmsProgramItemOut)
async def attach_program_item_guideline_video_embed(
    item_id: uuid.UUID, body: GuidelineVideoEmbedIn,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    item = await db.get(LmsProgramItem, item_id)
    if item is None or item.guideline_kind != "video":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Video guideline item not found")
    await _assert_lms_program_item_access(db, item, current, read_only=False)
    try:
        await attach_embed_link(db, owner_type="program_item_guideline", owner_id=item_id, url=body.url)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return await item_out(db, item)



@router.post(
    "/items/{item_id}/guideline/video/upload", response_model=LmsProgramItemOut,
    status_code=status.HTTP_201_CREATED,
)
async def upload_program_item_guideline_video(
    item_id: uuid.UUID, file: UploadFile,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
    arq_redis: ArqRedis | None = Depends(get_arq_redis),
):
    item = await db.get(LmsProgramItem, item_id)
    if item is None or item.guideline_kind != "video":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Video guideline item not found")
    await _assert_lms_program_item_access(db, item, current, read_only=False)

    data = await file.read()
    if not data:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Empty upload")
    if len(data) > MAX_ATTACHMENT_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Video exceeds the 4GB limit")

    # Compressed HLS, same pipeline every LMS course module video already
    # goes through — a short self-check clip is still someone's phone
    # recording, easily 4K, and "direct" never compressed anything, it only
    # ever made a raw file seekable.
    video = await attach_upload(
        db, owner_type="program_item_guideline", owner_id=item_id, file_bytes=data,
        filename=file.filename or "video", content_type=file.content_type, mode="hls_encrypted",
        created_by=current.id,
    )
    await enqueue_transcode(arq_redis, video.id)
    return await item_out(db, item)



@router.delete("/items/{item_id}/guideline/video", response_model=LmsProgramItemOut)
async def delete_program_item_guideline_video(
    item_id: uuid.UUID, db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    item = await db.get(LmsProgramItem, item_id)
    if item is None or item.guideline_kind != "video":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Video guideline item not found")
    await _assert_lms_program_item_access(db, item, current, read_only=False)
    video = await get_video_for_owner(db, owner_type="program_item_guideline", owner_id=item_id)
    if video is not None:
        await delete_video(db, video)
    return await item_out(db, item)



@router.get("/items/{item_id}/guideline/video/url")
async def get_program_item_guideline_video_url(
    item_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: User = Depends(get_current_active_user),
):
    """Authoring-side preview for an *uploaded* video guideline — same
    resolve-fresh posture as pdf-url above. Not needed for an embed-link
    guideline: item_out already returns the real (public) URL for those.

    Finding #4: Returns video_info for all upload modes, matching student-facing
    endpoints. HLS-encrypted videos have no "url" key in playback_info, only
    video_id/status for token-gated playlist fetch."""
    item = await db.get(LmsProgramItem, item_id)
    if item is None or item.guideline_kind != "video":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Video guideline item not found")
    video = await get_video_for_owner(db, owner_type="program_item_guideline", owner_id=item_id)
    if video is None or video.provider != "upload":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No video uploaded for this item yet")
    info = await get_playback_info(db, video)
    return {"url": info.get("url") or "", "video_info": info}


@router.post("/programs/{lms_program_id}/items/reorder", response_model=list[LmsProgramItemOut])
async def reorder_lms_program_items(
    lms_program_id: uuid.UUID, body: LmsProgramItemReorderIn,
    variation_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db), current: User = Depends(require_lms_catalog_read),
):
    program = await db.get(LmsProgram, lms_program_id)
    if program is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="LMS Program not found")
    await _assert_lms_program_access(db, program.program_id, current, read_only=False)
    owner_type, owner_id = _lms_item_owner(program.id, variation_id)
    reordered = await reorder_program_items(db, owner_type=owner_type, owner_id=owner_id, item_ids=body.item_ids)
    if reordered is None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="item_ids must include every item on this checklist exactly once",
        )
    return await items_out(db, reordered)


@router.get("/cohorts/{cohort_id}/program-override", response_model=LmsProgramCohortEffectiveOut)
async def get_cohort_program_override(
    cohort_id: uuid.UUID,
    for_import: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    """Always 200s with *something* to edit — the cohort's own override
    once it has real items, else its program's checklist shown as the
    editable starting point (`is_inherited`). Only 404s when there's
    nothing at all to fork from (cohort missing, or its program has no
    checklist)."""
    allow_all_for_import = (for_import is True) and (
        is_staff(current) or await user_has_any_scoped_grant(db, current)
    )
    if not allow_all_for_import:
        await _enforce_cohort_lms_access(db, cohort_id, current, read_only=True)
    resolved = await effective_cohort_program_items(db, cohort_id)
    if resolved is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This cohort's program has no LMS checklist yet")
    program, items, is_inherited = resolved
    cohort = await db.get(Cohort, cohort_id)
    cohort_poster_url = cohort.poster_template_url if cohort else None
    inherited_poster_url = None
    if cohort and cohort.program_id:
        sp = await db.get(Program, cohort.program_id)
        if sp and sp.poster_template_url:
            inherited_poster_url = sp.poster_template_url
    if not inherited_poster_url and program.poster_template_url:
        inherited_poster_url = program.poster_template_url
    if not inherited_poster_url and program.program_id:
        sp2 = await db.get(Program, program.program_id)
        if sp2 and sp2.poster_template_url:
            inherited_poster_url = sp2.poster_template_url

    can_edit = await is_cohort_lms_editor(db, cohort_id=cohort_id, user=current)
    return LmsProgramCohortEffectiveOut(
        cohort_id=cohort_id,
        lms_program_id=program.id,
        is_inherited=is_inherited,
        items=await items_out(db, items),
        poster_template_url=cohort_poster_url,
        inherited_poster_template_url=inherited_poster_url,
        can_edit=can_edit,
    )


@router.get("/cohorts/{cohort_id}/editors", response_model=CohortLmsEditorsResponse)
async def list_cohort_lms_editors(
    cohort_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_lms_content),
):
    """List instructors currently granted LMS edit access for this cohort,
    plus eligible instructors to pick from."""
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")

    editors_stmt = (
        select(CohortLmsEditor, User)
        .join(User, User.id == CohortLmsEditor.user_id)
        .where(CohortLmsEditor.cohort_id == cohort_id)
        .order_by(User.full_name)
    )
    editor_rows = (await db.execute(editors_stmt)).all()
    editors_out = [
        CohortLmsEditorOut(
            id=editor.id,
            user_id=user.id,
            full_name=user.full_name,
            email=user.email,
            photo_url=user.avatar,
            created_at=editor.created_at,
        )
        for editor, user in editor_rows
    ]

    cohort_org_id = cohort.organization_id
    if cohort_org_id is None and cohort.program_id is not None:
        program = await db.get(Program, cohort.program_id)
        if program is not None:
            cohort_org_id = program.organization_id

    if cohort_org_id is not None:
        org_obj = await db.get(Organization, cohort_org_id)
        org_cond = User.organization_id == cohort_org_id
        role_cond = or_(
            User.org_roles.any("instructor"),
            User.org_roles.any("coordinator"),
            User.org_roles.any("owner"),
            User.org_role.in_(("instructor", "coordinator", "owner")),
        )
        if org_obj is not None and org_obj.owner_user_id is not None:
            org_cond = or_(org_cond, User.id == org_obj.owner_user_id)
            role_cond = or_(role_cond, User.id == org_obj.owner_user_id)
        instructors_stmt = (
            select(User)
            .where(
                org_cond,
                role_cond,
                User.status == "active",
            )
            .order_by(User.full_name)
        )
    else:
        instructors_stmt = (
            select(User)
            .where(User.roles.any("instructor"), User.status == "active")
            .order_by(User.full_name)
        )
    instructors = (await db.execute(instructors_stmt)).scalars().all()
    eligible_out = [
        InstructorOptionOut(
            id=u.id,
            full_name=u.full_name,
            email=u.email,
            photo_url=u.avatar,
        )
        for u in instructors
    ]

    return CohortLmsEditorsResponse(
        cohort_id=cohort_id,
        editors=editors_out,
        eligible_instructors=eligible_out,
    )


@router.post("/cohorts/{cohort_id}/editors", response_model=CohortLmsEditorOut, status_code=status.HTTP_201_CREATED)
async def grant_cohort_lms_editor(
    cohort_id: uuid.UUID,
    body: CohortLmsEditorIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
):
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    user = await db.get(User, body.user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")

    existing = (await db.execute(
        select(CohortLmsEditor).where(
            CohortLmsEditor.cohort_id == cohort_id,
            CohortLmsEditor.user_id == body.user_id,
        )
    )).scalar_one_or_none()

    if existing is None:
        editor = CohortLmsEditor(
            cohort_id=cohort_id,
            user_id=body.user_id,
            created_by_user_id=current.id,
        )
        db.add(editor)
        await db.flush()
    else:
        editor = existing

    from app.services.scoped_access import upsert_cohort_grant
    await upsert_cohort_grant(
        db,
        cohort_id=cohort_id,
        user_id=body.user_id,
        mode="lms",
        can_author_courses=False,
        actor_id=current.id,
    )
    await db.commit()
    await db.refresh(editor)

    return CohortLmsEditorOut(
        id=editor.id,
        user_id=user.id,
        full_name=user.full_name,
        email=user.email,
        photo_url=user.avatar,
        created_at=editor.created_at,
    )


@router.delete("/cohorts/{cohort_id}/editors/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_cohort_lms_editor(
    cohort_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_lms_content),
):
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    from app.services.scoped_access import revoke_cohort_user_grant

    if await revoke_cohort_user_grant(db, cohort_id=cohort_id, user_id=user_id):
        await db.commit()



@router.patch("/cohorts/{cohort_id}/poster-template", response_model=LmsProgramCohortEffectiveOut)
async def update_cohort_poster_template(
    cohort_id: uuid.UUID, body: CohortPosterTemplateIn,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    """Ops endpoint to override or clear the cohort-level poster template."""
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    await _enforce_cohort_lms_access(db, cohort_id, current)
    cohort.poster_template_url = body.poster_template_url
    await db.commit()
    return await get_cohort_program_override(cohort_id, for_import=False, db=db, current=current)


@router.post("/cohorts/{cohort_id}/program-override/resync")
async def resync_cohort_program_assignments(
    cohort_id: uuid.UUID, db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    """One-off catch-up for a cohort whose checklist was edited before
    2026-08-27, or whose checklist didn't exist yet when a team advanced
    into it — both now backfill automatically going forward (see
    `sync_cohort_assignments`'s own docstring), but this catches up
    whatever already happened before either fix shipped. Safe to call
    any time; a cohort with nothing missing just reports 0."""
    if await db.get(Cohort, cohort_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    await _enforce_cohort_lms_access(db, cohort_id, current)
    added = await sync_cohort_assignments(db, cohort_id=cohort_id)
    await db.commit()
    return {"items_added": added}


@router.post("/cohorts/{cohort_id}/try-as-observer")
async def try_as_observer(
    cohort_id: uuid.UUID,
    body: TryAsObserverIn | None = None,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    """Staff authoring access (2026-10, observer mode) — "Try as Observer".
    Creates (or reuses) the caller's own `mode="observer"` program assignment
    for this cohort. Optionally attaches to an observer team or creates a
    fresh observer sandbox team if requested, or proceeds without a team to
    test the pure unassigned student onboarding flow. Returns the assignment
    id and team id.

    Auth: `require_lms_content` staff (operations/facilitator/lms_author,
    admin passes) OR an instructor assigned to this cohort. Students and
    unassigned accounts 403 — external testers use an observer invite
    code via `/learn/signup` instead."""
    from app.models.lms.program import LmsProgramAssignment
    from app.services.org_access import (
        can_read_cohort,
        cohort_organization_id,
        is_ops_or_admin,
        is_partner_managed,
    )

    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")

    roles = set(current.role_values)
    is_sp_staff = "admin" in roles or bool({"operations", "facilitator", "lms_author"} & roles)
    if not is_sp_staff:
        if "organization" in roles:
            if not await can_read_cohort(db, cohort, current):
                raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
        elif "instructor" in roles:
            from app.services.missions.cohort_access import require_cohort_access
            await require_cohort_access(db, cohort_id=cohort_id, user=current)
        else:
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Operation not permitted")

    org_id = await cohort_organization_id(db, cohort)
    if org_id is not None and not is_ops_or_admin(current) and is_partner_managed(cohort):
        from app.models.spine.organization import Organization
        org = await db.get(Organization, org_id)
        if org and org.max_observers_per_cohort is not None:
            obs_count = await db.scalar(
                select(func.count(LmsProgramAssignment.id)).where(
                    LmsProgramAssignment.cohort_id == cohort_id,
                    LmsProgramAssignment.mode == "observer",
                )
            ) or 0
            has_mine = await db.scalar(
                select(LmsProgramAssignment.id).where(
                    LmsProgramAssignment.cohort_id == cohort_id,
                    LmsProgramAssignment.user_id == current.id,
                    LmsProgramAssignment.mode == "observer",
                )
            )
            if not has_mine and obs_count >= org.max_observers_per_cohort:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail=f"Your organization observer limit for this cohort is {org.max_observers_per_cohort}. Contact the SpacePoint team to increase your limit.",
                )

    existing = await db.scalar(
        select(LmsProgramAssignment).where(
            LmsProgramAssignment.user_id == current.id, LmsProgramAssignment.cohort_id == cohort_id,
        )
    )
    if existing is not None and (getattr(existing, "mode", "participant") or "participant") != "observer":
        if not is_sp_staff and existing.registration_id is not None:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail="You already have a participant assignment in this cohort — observers need a separate account",
            )
        existing.mode = "observer"
        await db.flush()

    if "observer" not in current.role_values:
        current.roles = [*current.roles, UserRole.observer]
        await db.flush()

    assignment = await assign_lms_program(db, user_id=current.id, cohort_id=cohort_id, mode="observer")
    if assignment is None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="This cohort has no LMS checklist to observe yet — create one first",
        )

    assigned_team = None
    if body and body.team_action == "join" and body.team_id:
        team = await db.get(Team, body.team_id)
        if team is None or team.cohort_id != cohort_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found in this cohort")
        if not getattr(team, "is_observer", False):
            team.is_observer = True
            await db.flush()
        await join_team(db, team_id=team.id, user_id=current.id)
        await sync_team_mission_runs(db, team=team)
        assigned_team = team
    elif body and body.team_action == "create":
        existing_count = await db.scalar(
            select(func.count(Team.id)).where(Team.cohort_id == cohort_id)
        ) or 0
        name = (body.team_name or "").strip() or f"[Observer] Team {existing_count + 1}"
        team = await create_team(db, name=name, cohort_id=cohort_id, created_by=current.id, is_observer=True)
        await sync_team_mission_runs(db, team=team)
        assigned_team = team

    await db.commit()
    return {
        "assignment_id": str(assignment.id),
        "team_id": str(assigned_team.id) if assigned_team else None,
    }


@router.get("/cohorts/{cohort_id}/observer-teams", response_model=list[ObserverTeamSummaryOut])
async def list_cohort_observer_teams(
    cohort_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    """Lists observer sandbox teams for a cohort so observers can join an
    existing test team or create a new one."""
    if await db.get(Cohort, cohort_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    teams = list((await db.execute(
        select(Team).where(Team.cohort_id == cohort_id, Team.is_observer.is_(True)).order_by(Team.name)
    )).scalars().all())
    out = []
    for t in teams:
        member_ids = await team_member_ids(db, team_id=t.id)
        members = (await db.execute(select(User).where(User.id.in_(member_ids)))).scalars().all() if member_ids else []
        out.append(ObserverTeamSummaryOut(
            id=t.id,
            name=t.name,
            member_count=len(member_ids),
            member_names=[m.full_name for m in members if m and m.full_name],
            is_my_team=current.id in member_ids,
        ))
    return out


@router.post(
    "/cohorts/{cohort_id}/program-override/items", response_model=LmsProgramItemOut, status_code=status.HTTP_201_CREATED,
)
async def add_cohort_override_item(
    cohort_id: uuid.UUID, body: LmsProgramItemIn,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    """Forks the cohort's override off its program's current checklist on
    the first write (`fork_cohort_override`) — so adding one new item
    never means losing the rest of what the program already lists — then
    adds this item on top of the (now-populated) override."""
    await _enforce_cohort_lms_access(db, cohort_id, current, read_only=False)
    cohort_row = await db.get(Cohort, cohort_id)
    await _assert_kit_handover_allowed(db, current=current, item_type=body.item_type, cohort=cohort_row)
    forked = await fork_cohort_override(db, cohort_id=cohort_id)
    if forked is None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="This cohort's program has no LMS checklist to override yet — create one first",
        )
    override, _id_map = forked

    validate_item_payload(body)
    await validate_item_refs(db, body)
    await _assert_item_book_access(db, current, body)
    await check_item_conflicts(db, owner_type="cohort_override", owner_id=override.id, body=body)
    position = body.position or await next_position(db, owner_type="cohort_override", owner_id=override.id)
    item = LmsProgramItem(
        id=uuid.uuid4(), owner_type="cohort_override", owner_id=override.id, position=position,
        **body.model_dump(exclude={"position"}),
    )
    db.add(item)
    await db.flush()
    await sync_cohort_assignments(db, cohort_id=cohort_id)
    await db.commit()
    await db.refresh(item)
    return await item_out(db, item)



@router.patch("/cohorts/{cohort_id}/program-override/items/{item_id}", response_model=LmsProgramItemOut)
async def update_cohort_override_item(
    cohort_id: uuid.UUID, item_id: uuid.UUID, body: LmsProgramItemIn,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    """`item_id` may be a not-yet-forked program item's id (the "inherited"
    list the GET above serves) — `fork_cohort_override`'s id map translates
    it to the override's own freshly-copied item on exactly the call that
    triggers the fork; every edit after that is against a real override
    item id once the frontend refetches."""
    await _enforce_cohort_lms_access(db, cohort_id, current, read_only=False)
    cohort_row = await db.get(Cohort, cohort_id)
    await _assert_kit_handover_allowed(db, current=current, item_type=body.item_type, cohort=cohort_row)
    forked = await fork_cohort_override(db, cohort_id=cohort_id)
    if forked is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This cohort has no checklist to override")
    override, id_map = forked
    resolved_item_id = id_map.get(item_id, item_id)

    item = (await db.execute(
        select(LmsProgramItem).where(
            LmsProgramItem.id == resolved_item_id,
            LmsProgramItem.owner_type == "cohort_override", LmsProgramItem.owner_id == override.id,
        )
    )).scalars().first()
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Item not found")
    guard_locked_submission_scope(item, body)
    validate_item_payload(body)
    await validate_item_refs(db, body, require_active_quiz=False)
    await _assert_item_book_access(db, current, body)
    await check_item_conflicts(db, owner_type="cohort_override", owner_id=override.id, body=body, exclude_item_id=item.id)
    prev_signature = (item.item_type, item.mission_id, item.scope)
    for field, value in body.model_dump(exclude={"position"}).items():
        setattr(item, field, value)
    if body.position is not None:
        item.position = body.position
    if (
        (item.item_type, item.mission_id, item.scope) != prev_signature
        and (prev_signature[0] == "mission_run" or item.item_type == "mission_run")
    ):
        await reconcile_changed_mission_run_item(db, item=item)
    await db.commit()
    await db.refresh(item)
    return await item_out(db, item)



@router.delete("/cohorts/{cohort_id}/program-override/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_cohort_override_item(
    cohort_id: uuid.UUID, item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    """Same fork-then-translate as the update route above — "removing" an
    inherited item forks everything else in, then deletes just this one
    copy, which is exactly what "start from the program's list and edit
    it down" means for a delete."""
    await _enforce_cohort_lms_access(db, cohort_id, current, read_only=False)
    forked = await fork_cohort_override(db, cohort_id=cohort_id)
    if forked is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This cohort has no checklist to override")
    override, id_map = forked
    resolved_item_id = id_map.get(item_id, item_id)

    item = (await db.execute(
        select(LmsProgramItem).where(
            LmsProgramItem.id == resolved_item_id,
            LmsProgramItem.owner_type == "cohort_override", LmsProgramItem.owner_id == override.id,
        )
    )).scalars().first()
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Item not found")
    if item.pdf_path:
        await storage.delete_file(PROGRAM_ITEM_PDF_BUCKET, item.pdf_path)
    await db.delete(item)
    await db.flush()
    await renumber_program_items(db, owner_type="cohort_override", owner_id=override.id)
    await db.commit()


@router.post("/cohorts/{cohort_id}/program-override/items/reorder", response_model=list[LmsProgramItemOut])
async def reorder_cohort_override_items(
    cohort_id: uuid.UUID, body: LmsProgramItemReorderIn,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    """Same fork-then-translate as edit/delete above — dragging an
    "inherited" list forks it first, translating every dragged id through
    the fresh id map before handing the (now real) ids to `reorder_program_items`."""
    await _enforce_cohort_lms_access(db, cohort_id, current, read_only=False)
    forked = await fork_cohort_override(db, cohort_id=cohort_id)
    if forked is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This cohort has no checklist to override")
    override, id_map = forked
    resolved_ids = [id_map.get(i, i) for i in body.item_ids]
    reordered = await reorder_program_items(db, owner_type="cohort_override", owner_id=override.id, item_ids=resolved_ids)
    if reordered is None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="item_ids must include every item on this checklist exactly once",
        )
    return await items_out(db, reordered)


@router.post("/cohorts/{cohort_id}/program-override/import-items", response_model=LmsProgramCohortEffectiveOut)
async def import_cohort_override_items(
    cohort_id: uuid.UUID,
    body: LmsProgramItemImportIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Imports or clones items from another cohort or program template into this cohort's checklist."""
    target_cohort = await db.get(Cohort, cohort_id)
    if target_cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Target cohort not found")
    await _enforce_cohort_lms_access(db, cohort_id, current_user, read_only=False)

    if not body.item_ids:
        return await get_cohort_program_override(cohort_id, for_import=False, db=db, current=current_user)

    # 1. Fetch source items
    raw_items: list[LmsProgramItem] = []
    if body.source_type == "program":
        lms_prog = await db.get(LmsProgram, body.source_id)
        if lms_prog is None:
            lms_prog = await db.scalar(select(LmsProgram).where(LmsProgram.program_id == body.source_id))
        if lms_prog is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Source program checklist template not found")
        raw_items = (await db.execute(
            select(LmsProgramItem).where(
                LmsProgramItem.owner_type == "program",
                LmsProgramItem.owner_id == lms_prog.id,
                LmsProgramItem.id.in_(body.item_ids),
            ).order_by(LmsProgramItem.position)
        )).scalars().all()
    elif body.source_type == "cohort":
        source_cohort = await db.get(Cohort, body.source_id)
        if source_cohort is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Source cohort not found")

        resolved = await effective_cohort_program_items(db, source_cohort.id)
        if resolved is not None:
            _, all_src_items, _ = resolved
            id_set = set(body.item_ids)
            raw_items = [i for i in all_src_items if i.id in id_set]

    if not raw_items:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="No matching source checklist items found to import")

    # 2. Ensure target cohort override exists
    override = await db.scalar(
        select(LmsProgramCohortOverride).where(LmsProgramCohortOverride.cohort_id == target_cohort.id)
    )

    if body.replace_existing:
        if override is not None:
            old_items = (await db.execute(
                select(LmsProgramItem).where(
                    LmsProgramItem.owner_type == "cohort_override",
                    LmsProgramItem.owner_id == override.id,
                )
            )).scalars().all()
            for oi in old_items:
                if oi.pdf_path:
                    try:
                        await storage.delete_file(PROGRAM_ITEM_PDF_BUCKET, oi.pdf_path)
                    except Exception:
                        pass
                await db.delete(oi)
            await db.flush()
        else:
            target_lms = await db.scalar(
                select(LmsProgram).where(LmsProgram.program_id == target_cohort.program_id)
            )
            if target_lms is None:
                sp = await db.get(Program, target_cohort.program_id)
                target_lms = LmsProgram(
                    id=uuid.uuid4(),
                    program_id=target_cohort.program_id,
                    name=f"{sp.name if sp else 'Program'} Checklist",
                )
                db.add(target_lms)
                await db.flush()
            override = LmsProgramCohortOverride(
                id=uuid.uuid4(), cohort_id=target_cohort.id, lms_program_id=target_lms.id
            )
            db.add(override)
            await db.flush()
    else:
        # Append mode: if override doesn't exist, fork first to preserve current inherited items
        if override is None:
            forked = await fork_cohort_override(db, cohort_id=target_cohort.id)
            if forked is not None:
                override, _ = forked
            else:
                target_lms = await db.scalar(
                    select(LmsProgram).where(LmsProgram.program_id == target_cohort.program_id)
                )
                if target_lms is None:
                    sp = await db.get(Program, target_cohort.program_id)
                    target_lms = LmsProgram(
                        id=uuid.uuid4(),
                        program_id=target_cohort.program_id,
                        name=f"{sp.name if sp else 'Program'} Checklist",
                    )
                    db.add(target_lms)
                    await db.flush()
                override = LmsProgramCohortOverride(
                    id=uuid.uuid4(), cohort_id=target_cohort.id, lms_program_id=target_lms.id
                )
                db.add(override)
                await db.flush()

    current_max_pos = await db.scalar(
        select(func.coalesce(func.max(LmsProgramItem.position), 0)).where(
            LmsProgramItem.owner_type == "cohort_override",
            LmsProgramItem.owner_id == override.id,
        )
    ) or 0

    # 3. Filter course items to avoid duplicate course_id conflict on the same checklist
    existing_courses = set((await db.execute(
        select(LmsProgramItem.course_id).where(
            LmsProgramItem.owner_type == "cohort_override",
            LmsProgramItem.owner_id == override.id,
            LmsProgramItem.course_id.isnot(None),
        )
    )).scalars().all())

    target_prog_org_id = (
        await db.scalar(select(Program.organization_id).where(Program.id == target_cohort.program_id))
        if target_cohort.program_id
        else None
    )
    skip_kit_handover = (
        ("organization" in current.role_values and not is_staff(current))
        or target_cohort.management_mode == "partner"
        or target_prog_org_id is not None
    )

    items_to_add: list[LmsProgramItem] = []
    seen_courses = set(existing_courses)
    for src in raw_items:
        if skip_kit_handover and src.item_type == "kit_handover":
            continue
        if src.course_id is not None:
            if src.course_id in seen_courses:
                continue  # Skip course if already on this checklist
            seen_courses.add(src.course_id)
        items_to_add.append(src)

    if not items_to_add:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="The selected course item(s) are already present on this checklist",
        )

    # 4. Clone each item
    for idx, src in enumerate(items_to_add):
        copy_id = uuid.uuid4()
        copy_pdf_path = None
        if src.pdf_path:
            try:
                data = await storage.download_file(PROGRAM_ITEM_PDF_BUCKET, src.pdf_path)
                filename = src.pdf_path.rsplit("/", 1)[-1]
                copy_pdf_path = await storage.upload_to_path(
                    PROGRAM_ITEM_PDF_BUCKET, f"program-items/{copy_id}/{filename}", data, "application/pdf",
                )
            except Exception:
                copy_pdf_path = src.pdf_path

        new_item = LmsProgramItem(
            id=copy_id,
            owner_type="cohort_override",
            owner_id=override.id,
            position=current_max_pos + idx + 1,
            item_type=src.item_type,
            title=src.title,
            description=src.description,
            optional=src.optional,
            requires_confirmation=src.requires_confirmation,
            scope=src.scope,
            course_id=src.course_id,
            mission_id=src.mission_id,
            variant_id=src.variant_id,
            external_url=src.external_url,
            submission_prompt=src.submission_prompt,
            submission_field_type=src.submission_field_type,
            submission_multi_link=src.submission_multi_link,
            submission_link_labels=src.submission_link_labels,
            submission_table_config=src.submission_table_config,
            pdf_path=copy_pdf_path,
            deadline_at=src.deadline_at,
            max_team_size=src.max_team_size,
            mission_summary_max_words=getattr(src, "mission_summary_max_words", None),
            session_date=src.session_date,
            session_starts_at=src.session_starts_at,
            session_location=src.session_location,
            session_meeting_url=src.session_meeting_url,
            mission_step_key=src.mission_step_key,
            gated=src.gated,
            guideline_kind=src.guideline_kind,
            guideline_url=src.guideline_url,
            checkpoint_label=src.checkpoint_label,
            cohort_quiz_template_id=src.cohort_quiz_template_id,
            arcade_game_id=src.arcade_game_id,
            arcade_game_mode=src.arcade_game_mode,
            book_id=src.book_id,
            book_edition_id=getattr(src, "book_edition_id", None),
            book_profile=src.book_profile,
            book_chapter=src.book_chapter,
            book_chapters=getattr(src, "book_chapters", None),
            book_min_completion_pct=src.book_min_completion_pct,
            kit_template_id=getattr(src, "kit_template_id", None),
            kit_allow_datasheets=bool(getattr(src, "kit_allow_datasheets", True)),
        )
        db.add(new_item)

    await db.flush()
    await renumber_program_items(db, owner_type="cohort_override", owner_id=override.id)
    await sync_cohort_assignments(db, cohort_id=target_cohort.id)
    await db.commit()

    return await get_cohort_program_override(cohort_id, for_import=False, db=db, current=current_user)


# ── LMS Program & Cohort CubeSat Component Configuration ─────────────────

@router.get("/programs/{lms_program_id}/components", response_model=ComponentConfigOut)
async def get_lms_program_components(
    lms_program_id: uuid.UUID,
    variation_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_catalog_read),
):
    program = await db.get(LmsProgram, lms_program_id)
    if program is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="LMS Program not found")
    await _assert_lms_program_access(db, program.program_id, current, read_only=True)
    if variation_id is not None:
        return await component_config_service.build_component_config_out(
            db, owner_type="variation", owner_id=variation_id, lms_program_id=lms_program_id
        )
    return await component_config_service.build_component_config_out(db, owner_type="program", owner_id=lms_program_id)


@router.put("/programs/{lms_program_id}/components", response_model=ComponentConfigOut)
async def update_lms_program_components(
    lms_program_id: uuid.UUID,
    body: ComponentConfigIn,
    variation_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_catalog_read),
):
    program = await db.get(LmsProgram, lms_program_id)
    if program is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="LMS Program not found")
    await _assert_lms_program_access(db, program.program_id, current, read_only=False)
    owner_type = "variation" if variation_id is not None else "program"
    owner_id = variation_id if variation_id is not None else lms_program_id
    await component_config_service.save_component_config(
        db,
        owner_type=owner_type,
        owner_id=owner_id,
        disabled_subsystems=body.disabled_subsystems,
        disabled_tags=body.disabled_tags,
        disabled_component_ids=body.disabled_component_ids,
        user_id=current.id,
    )
    await db.commit()
    return await component_config_service.build_component_config_out(
        db, owner_type=owner_type, owner_id=owner_id, lms_program_id=lms_program_id
    )


@router.delete("/programs/{lms_program_id}/components", response_model=ComponentConfigOut)
async def reset_lms_program_components(
    lms_program_id: uuid.UUID,
    variation_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_catalog_read),
):
    program = await db.get(LmsProgram, lms_program_id)
    if program is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="LMS Program not found")
    await _assert_lms_program_access(db, program.program_id, current, read_only=False)
    owner_type = "variation" if variation_id is not None else "program"
    owner_id = variation_id if variation_id is not None else lms_program_id
    await component_config_service.reset_component_config(db, owner_type=owner_type, owner_id=owner_id)
    await db.commit()
    return await component_config_service.build_component_config_out(
        db, owner_type=owner_type, owner_id=owner_id, lms_program_id=lms_program_id
    )


async def _enforce_cohort_lms_access(
    db: AsyncSession, cohort_id: uuid.UUID, user: User, *, read_only: bool = False
) -> None:
    if is_staff(user):
        return
    if read_only:
        from app.services.org_access import can_read_cohort

        cohort = await db.get(Cohort, cohort_id)
        if cohort is not None and await can_read_cohort(db, cohort, user):
            return
    if not await is_cohort_lms_editor(db, cohort_id=cohort_id, user=user):
        if not read_only:
            from app.services.org_access import COHORT_READ_ONLY_DETAIL, is_cohort_partner_read_only

            cohort = await db.get(Cohort, cohort_id)
            if cohort is not None and await is_cohort_partner_read_only(db, cohort, user):
                raise HTTPException(status.HTTP_403_FORBIDDEN, detail=COHORT_READ_ONLY_DETAIL)
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Forbidden")


@router.get("/cohorts/{cohort_id}/components", response_model=ComponentConfigOut)
async def get_cohort_components(
    cohort_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    await _enforce_cohort_lms_access(db, cohort_id, current, read_only=True)
    return await component_config_service.build_component_config_out(db, owner_type="cohort", owner_id=cohort_id)


@router.put("/cohorts/{cohort_id}/components", response_model=ComponentConfigOut)
async def update_cohort_components(
    cohort_id: uuid.UUID,
    body: ComponentConfigIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    await _enforce_cohort_lms_access(db, cohort_id, current)
    await component_config_service.save_component_config(
        db,
        owner_type="cohort",
        owner_id=cohort_id,
        disabled_subsystems=body.disabled_subsystems,
        disabled_tags=body.disabled_tags,
        disabled_component_ids=body.disabled_component_ids,
        user_id=current.id,
    )
    await db.commit()
    return await component_config_service.build_component_config_out(db, owner_type="cohort", owner_id=cohort_id)


@router.delete("/cohorts/{cohort_id}/components", response_model=ComponentConfigOut)
async def reset_cohort_components(
    cohort_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    await _enforce_cohort_lms_access(db, cohort_id, current)
    await component_config_service.reset_component_config(db, owner_type="cohort", owner_id=cohort_id)
    await db.commit()
    return await component_config_service.build_component_config_out(db, owner_type="cohort", owner_id=cohort_id)


@router.get("/cohorts/{cohort_id}/quiz-analysis")
async def cohort_quiz_analysis(
    cohort_id: uuid.UUID,
    include_observers: bool = False,
    mode: str = Query("student"),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    """Live topic strength and weakness analysis across all submitted quizzes for a cohort.

    Observer mode (2026-10): partitioned by mode ('student', 'observer', 'all').
    Defaults to 'student' so observer test attempts are excluded from student metrics."""
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    await _enforce_cohort_lms_access(db, cohort_id, current, read_only=True)
    effective_mode = "all" if include_observers else mode
    return await cohort_quiz_service.get_cohort_quiz_analysis(
        db, cohort_id=cohort_id, mode=effective_mode,
    )


@router.get("/cohorts/{cohort_id}/quiz-answers-export.xlsx")
async def cohort_quiz_answers_export(
    cohort_id: uuid.UUID,
    mode: Literal["student", "observer", "all"] = Query("student"),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
) -> Response:
    """Export every submitted cohort-quiz answer for a cohort as an .xlsx
    workbook — one matrix sheet per quiz (one row per student, one column per
    question in template order) plus a long-format Answer Details sheet."""
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    await _enforce_cohort_lms_access(db, cohort_id, current, read_only=True)
    xlsx_bytes = await cohort_quiz_export_service.export_cohort_quiz_answers_workbook(
        db, cohort_id=cohort_id, mode=mode,
    )
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": 'attachment; filename="cohort_quiz_answers.xlsx"',
            "Cache-Control": "no-cache",
        },
    )


# ── learning paths (self-paced ordered course sequences, 2026-08-08) ───────

async def _learning_path_admin_out(db: AsyncSession, path: LearningPath, current: User | None = None) -> LearningPathAdminOut:
    can_view_audit = bool(current and any(r in ("admin", "operations") for r in current.role_values))
    created_by = path.created_by if can_view_audit else None
    created_at = path.created_at if can_view_audit else None
    created_by_name = None
    if can_view_audit and path.created_by:
        creator = await db.get(User, path.created_by)
        created_by_name = creator.full_name if creator else None
    return LearningPathAdminOut(
        id=path.id, title=path.title, description=path.description,
        is_published=path.is_published, created_by=created_by,
        created_by_name=created_by_name, created_at=created_at,
        image_url=await storage.resolve_url(path.image_bucket, path.image_path),
        access_mode=path.access_mode, price_cents=path.price_cents, currency=path.currency,
    )



@router.get("/learning-paths", response_model=list[LearningPathAdminOut])
async def list_learning_paths(
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    _, scope_all = await get_author_permissions(db, current)
    stmt = select(LearningPath)
    if not scope_all:
        stmt = stmt.where(LearningPath.created_by == current.id)
    rows = (await db.execute(stmt.order_by(LearningPath.created_at.desc()))).scalars().all()
    return [await _learning_path_admin_out(db, p, current) for p in rows]


@router.post("/learning-paths", response_model=LearningPathAdminOut, status_code=status.HTTP_201_CREATED)
async def create_learning_path(
    body: LearningPathCreate,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    can_publish, _ = await get_author_permissions(db, current)
    data = body.model_dump()
    if not can_publish and data.get("is_published"):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="You do not have direct publishing permissions. Please create the learning path as draft.",
        )
    path = LearningPath(id=uuid.uuid4(), created_by=current.id, **data)
    db.add(path)
    await db.commit()
    await db.refresh(path)
    return await _learning_path_admin_out(db, path, current)


@router.get("/learning-paths/{path_id}", response_model=LearningPathAdminOut)
async def get_learning_path(
    path_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    path = await db.get(LearningPath, path_id)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Learning path not found")
    await check_learning_path_access(db, current, path)
    return await _learning_path_admin_out(db, path, current)


@router.patch("/learning-paths/{path_id}", response_model=LearningPathAdminOut)
async def update_learning_path(
    path_id: uuid.UUID,
    body: LearningPathUpdate,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    path = await db.get(LearningPath, path_id)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Learning path not found")
    await check_learning_path_access(db, current, path)

    changes = body.model_dump(exclude_unset=True)
    if "is_published" in changes and changes["is_published"] != path.is_published:
        can_publish, _ = await get_author_permissions(db, current)
        if not can_publish:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                detail="You do not have direct publishing permissions. Please contact an administrator to review and publish this learning path.",
            )

    for field, value in changes.items():
        setattr(path, field, value)
    await db.commit()
    await db.refresh(path)
    return await _learning_path_admin_out(db, path, current)


@router.post("/learning-paths/{path_id}/image", response_model=LearningPathAdminOut)
async def upload_learning_path_image(
    path_id: uuid.UUID,
    file: UploadFile,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    path = await db.get(LearningPath, path_id)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Learning path not found")
    await check_learning_path_access(db, current, path)

    data = await file.read()
    if not data:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Empty upload")
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Image exceeds the 8MB limit")

    suffix = Path(file.filename or "cover.jpg").suffix or ".jpg"
    image_path = f"{path_id}/cover{suffix}"
    await storage.upload_to_path(LEARNING_PATH_IMAGE_BUCKET, image_path, data, file.content_type or "image/jpeg")

    path.image_bucket = LEARNING_PATH_IMAGE_BUCKET
    path.image_path = image_path
    await db.commit()
    await db.refresh(path)
    return await _learning_path_admin_out(db, path, current)



@router.post("/learning-paths/{path_id}/submit-review")
async def submit_learning_path_review(
    path_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    path = await db.get(LearningPath, path_id)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Learning path not found")
    await check_learning_path_access(db, current, path)
    if path.is_published:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Learning path is already published")

    course.submitted_for_review_at = datetime.now(timezone.utc)
    from app.services.notification import create_notification
    from app.services.email import send_learning_path_review_submission_email
    admins = (await db.execute(select(User).where(User.roles.any("admin")))).scalars().all()
    who = current.full_name or current.email
    for admin in admins:
        await create_notification(
            db,
            user_id=admin.id,
            title="Learning path submitted for review",
            body=f"{who} submitted '{path.title}' for review and publishing.",
            type="learning_path_review",
            link=f"/lms-authoring/learning-paths/{path.id}",
        )
        if admin.email:
            await send_learning_path_review_submission_email(
                admin_email=admin.email,
                author_name=who,
                path_title=path.title,
                path_id=str(path.id),
            )
    await db.commit()
    return {"message": "Learning path submitted for review. Administrators have been notified."}




@router.delete("/learning-paths/{path_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_learning_path(
    path_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    """No enrollment check like `delete_course` — a path itself grants no
    access (its steps' courses do, independently), so deleting one never
    strands a student mid-course. It only removes the curated grouping."""
    path = await db.get(LearningPath, path_id)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Learning path not found")
    await check_learning_path_access(db, current, path)
    await db.delete(path)
    await db.commit()


@router.get("/learning-paths/{path_id}/steps", response_model=list[LearningPathStepOut])
async def list_learning_path_steps(
    path_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    path = await db.get(LearningPath, path_id)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Learning path not found")
    await check_learning_path_access(db, current, path)
    rows = (await db.execute(
        select(LearningPathStep)
        .where(LearningPathStep.learning_path_id == path_id)
        .order_by(LearningPathStep.position)
    )).scalars().all()
    return rows


@router.post(
    "/learning-paths/{path_id}/steps",
    response_model=LearningPathStepOut,
    status_code=status.HTTP_201_CREATED,
)
async def add_learning_path_step(
    path_id: uuid.UUID,
    body: LearningPathStepIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    path = await db.get(LearningPath, path_id)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Learning path not found")
    await check_learning_path_access(db, current, path)
    course = await db.get(Course, body.course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    _, scope_all = await get_author_permissions(db, current)
    if not scope_all and course.created_by != current.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")

    dup = (await db.execute(
        select(LearningPathStep.id).where(
            LearningPathStep.learning_path_id == path_id, LearningPathStep.course_id == body.course_id
        )
    )).first()
    if dup:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="This course is already a step in this path")

    position = body.position
    if position is None:
        max_pos = await db.scalar(
            select(func.max(LearningPathStep.position)).where(LearningPathStep.learning_path_id == path_id)
        )
        position = (max_pos or 0) + 1
    else:
        taken = (await db.execute(
            select(LearningPathStep.id).where(
                LearningPathStep.learning_path_id == path_id, LearningPathStep.position == position
            )
        )).first()
        if taken:
            raise HTTPException(status.HTTP_409_CONFLICT, detail=f"Position {position} is already taken in this path")

    step = LearningPathStep(id=uuid.uuid4(), learning_path_id=path_id, course_id=body.course_id, position=position)
    db.add(step)
    await db.commit()
    await db.refresh(step)
    return step


@router.delete("/learning-paths/{path_id}/steps/{course_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_learning_path_step(
    path_id: uuid.UUID,
    course_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_master_write),
):
    path = await db.get(LearningPath, path_id)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Learning path not found")
    await check_learning_path_access(db, current, path)

    step = (await db.execute(
        select(LearningPathStep).where(
            LearningPathStep.learning_path_id == path_id, LearningPathStep.course_id == course_id
        )
    )).scalars().first()
    if step is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Step not found")
    await db.delete(step)
    await db.commit()


# ── enrollment admin (P1-5, Phase 2 Stage 1) ─────────────────────────────────

async def enrollment_admin_out(db: AsyncSession, enrollment: Enrollment) -> EnrollmentAdminOut:
    student = await db.get(User, enrollment.user_id)
    return EnrollmentAdminOut(
        id=enrollment.id, user_id=enrollment.user_id,
        student_name=student.full_name if student else "(deleted user)",
        student_email=student.email if student else "",
        course_id=enrollment.course_id, source=enrollment.source, status=enrollment.status,
        granted_by=enrollment.granted_by, expires_at=enrollment.expires_at, created_at=enrollment.created_at,
    )


async def _batch_enrollment_admin_out(
    db: AsyncSession, rows: list[Enrollment]
) -> list[EnrollmentAdminOut]:
    if not rows:
        return []
    user_ids = {e.user_id for e in rows}
    users_by_id = {
        u.id: u
        for u in (await db.execute(select(User).where(User.id.in_(user_ids)))).scalars().all()
    }
    return [
        EnrollmentAdminOut(
            id=e.id,
            user_id=e.user_id,
            student_name=users_by_id[e.user_id].full_name if e.user_id in users_by_id else "(deleted user)",
            student_email=users_by_id[e.user_id].email if e.user_id in users_by_id else "",
            course_id=e.course_id,
            source=e.source,
            status=e.status,
            granted_by=e.granted_by,
            expires_at=e.expires_at,
            created_at=e.created_at,
        )
        for e in rows
    ]


@router.get("/courses/{course_id}/roster/paged", response_model=PaginatedResponse[EnrollmentAdminOut])
async def course_roster_paged(
    course_id: uuid.UUID,
    q: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
):
    course = await db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    await check_course_access(db, current, course)
    _, scope_all = await get_author_permissions(db, current)
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    if not scope_all:
        return build_page([], total=0, page=safe_page, page_size=safe_size)

    stmt = select(Enrollment).where(Enrollment.course_id == course_id)
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.join(User, User.id == Enrollment.user_id).where(
            or_(User.full_name.ilike(like), User.email.ilike(like))
        )
    total = int((await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar() or 0)
    rows = (
        await db.execute(
            stmt.order_by(Enrollment.created_at.desc()).offset(offset).limit(safe_size)
        )
    ).scalars().all()
    items = await _batch_enrollment_admin_out(db, list(rows))
    return build_page(items, total=total, page=safe_page, page_size=safe_size)


@router.get("/courses/{course_id}/roster", response_model=list[EnrollmentAdminOut])
async def course_roster(
    course_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
):
    course = await db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    await check_course_access(db, current, course)
    _, scope_all = await get_author_permissions(db, current)
    if not scope_all:
        return []
    rows = (await db.execute(
        select(Enrollment).where(Enrollment.course_id == course_id).order_by(Enrollment.created_at.desc())
    )).scalars().all()
    return await _batch_enrollment_admin_out(db, list(rows))



@router.get("/courses/{course_id}/ratings", response_model=CourseRatingsSummaryOut)
async def course_ratings_summary(
    course_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
):
    """Retrieve ratings and student feedback for an author's course."""
    course = await db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    await check_course_access(db, current, course)

    # Fetch ratings joined with user
    stmt = (
        select(CourseRating, User)
        .join(User, User.id == CourseRating.user_id)
        .where(CourseRating.course_id == course_id)
        .order_by(CourseRating.updated_at.desc())
    )
    results = (await db.execute(stmt)).all()

    distribution = {"1": 0, "2": 0, "3": 0, "4": 0, "5": 0}
    total_score = 0
    rating_details: list[CourseRatingDetailOut] = []

    for rating_row, user_row in results:
        r_str = str(rating_row.rating)
        if r_str in distribution:
            distribution[r_str] += 1
        total_score += rating_row.rating

        rating_details.append(
            CourseRatingDetailOut(
                id=rating_row.id,
                user_id=rating_row.user_id,
                student_name=user_row.full_name or "Student",
                student_email=user_row.email,
                student_photo_url=user_row.photo_url,
                rating=rating_row.rating,
                review_text=rating_row.review_text,
                created_at=rating_row.created_at,
                updated_at=rating_row.updated_at,
            )
        )

    count = len(results)
    avg = round(total_score / count, 1) if count > 0 else None

    return CourseRatingsSummaryOut(
        course_id=course_id,
        average_rating=avg,
        total_count=count,
        distribution=distribution,
        ratings=rating_details,
        show_rating=course.show_rating,
        rating_auto_hidden=course.rating_auto_hidden,
    )



@router.post(
    "/courses/{course_id}/enrollments", response_model=EnrollmentAdminOut, status_code=status.HTTP_201_CREATED,
)
async def grant_enrollment(
    course_id: uuid.UUID,
    body: EnrollmentGrantIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
):
    """Put a named person into a named course from the UI (P1-5) — works
    regardless of the course's access_mode; that field only gates
    *self*-enrol (P1-4). An ops grant is always allowed."""
    course = await db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    await check_course_access(db, current, course)
    _, scope_all = await get_author_permissions(db, current)
    if not scope_all:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Assigned access is restricted to full access authors")
    student = await db.get(User, body.user_id)
    if student is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
    enrollment = await enroll(
        db, user_id=body.user_id, course_id=course_id, source="ops", granted_by=current.id,
    )
    await db.commit()
    return await enrollment_admin_out(db, enrollment)


@router.post("/enrollments/{enrollment_id}/revoke", response_model=EnrollmentAdminOut)
async def revoke_enrollment(
    enrollment_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
):
    """Sets status='inactive', never deletes (P1-5) — the row, and whatever
    progress/points hang off it later, survive; enroll() reactivates it in
    place if access is ever restored."""
    enrollment = await db.get(Enrollment, enrollment_id)
    if enrollment is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Enrollment not found")
    course = await db.get(Course, enrollment.course_id)
    if course is not None:
        await check_course_access(db, current, course)
    _, scope_all = await get_author_permissions(db, current)
    if not scope_all:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Assigned access is restricted to full access authors")
    enrollment.status = "inactive"
    await db.commit()
    return await enrollment_admin_out(db, enrollment)


@router.get("/users/{user_id}/enrollments", response_model=list[EnrollmentAdminOut])
async def student_enrollments(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    """Per-student view (P1-5) — every course this account has ever been
    enrolled in, active or not. The richer contact-centric panel (linked
    account, registrations, cohorts, points) is Stage 3's P3-1; this is the
    narrower building block the roster/grant UI needs today."""
    await _assert_lms_student_in_org_scope(db, current_user, user_id, x_active_role)

    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
    rows = (await db.execute(
        select(Enrollment).where(Enrollment.user_id == user_id).order_by(Enrollment.created_at.desc())
    )).scalars().all()
    out = []
    for e in rows:
        row = await enrollment_admin_out(db, e)
        course = await db.get(Course, e.course_id)
        row.course_title = course.title if course else None
        out.append(row)
    return out


async def _resolve_bulk_grant_user_ids(db: AsyncSession, body: BulkGrantIn) -> tuple[list[uuid.UUID], int]:
    """Shared roster/role resolution for the course and learning-path bulk
    grants — one-shot iteration (§3), not a live membership rule. cohort_id:
    every contact with an active registration in that cohort who already has
    a linked LMS account (bulk-grant doesn't create accounts — see
    BulkGrantOut.skipped_no_account's docstring). role: every user holding
    that role, D2's "staff can take LMS courses too" made concrete. Returns
    (user_ids, skipped_no_account)."""
    if body.role is not None:
        user_ids = list((await db.execute(
            select(User.id).where(User.roles.any(body.role))
        )).scalars().all())
        return user_ids, 0

    contact_ids = list((await db.execute(
        select(Registration.contact_id).where(
            Registration.cohort_id == body.cohort_id,
            Registration.status.in_(ACTIVE_REGISTRATION_STATUSES),
        )
    )).scalars().all())
    user_ids = list((await db.execute(
        select(User.id).where(User.contact_id.in_(contact_ids))
    )).scalars().all())
    return user_ids, len(set(contact_ids)) - len(set(user_ids))


@router.post("/courses/{course_id}/enrollments/bulk", response_model=BulkGrantOut)
async def bulk_grant_enrollment(
    course_id: uuid.UUID,
    body: BulkGrantIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
):
    course = await db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    await check_course_access(db, current, course)
    _, scope_all = await get_author_permissions(db, current)
    if not scope_all:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Assigned access is restricted to full access authors")

    user_ids, skipped_no_account = await _resolve_bulk_grant_user_ids(db, body)

    granted = already_enrolled = 0
    for user_id in user_ids:
        existing = (await db.execute(
            select(Enrollment.id).where(
                Enrollment.user_id == user_id, Enrollment.course_id == course_id, *enrollment_is_active(),
            )
        )).first()
        if existing is not None:
            already_enrolled += 1
            continue
        await enroll(db, user_id=user_id, course_id=course_id, source="ops", granted_by=current.id)
        granted += 1

    await db.commit()
    return BulkGrantOut(granted=granted, already_enrolled=already_enrolled, skipped_no_account=skipped_no_account)


async def _learning_path_step_course_ids(db: AsyncSession, path_id: uuid.UUID) -> list[uuid.UUID]:
    return list((await db.execute(
        select(LearningPathStep.course_id).where(LearningPathStep.learning_path_id == path_id)
    )).scalars().all())


@router.get("/learning-paths/{path_id}/roster", response_model=list[LearningPathRosterRowOut])
async def learning_path_roster(
    path_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
):
    """The named-individual assignment roster (2026-09-15) — courses have
    had this (`course_roster`/`grant_enrollment`) since P1-5; paths only
    had the cohort/role bulk grant. One row per user with at least one
    ops-sourced enrollment among the path's current steps, `steps_owned`
    tracking partial vs. full grants (mirrors `bulk_grant_path_enrollment`'s
    own "block only when fully owned" reading of ownership)."""
    path = await db.get(LearningPath, path_id)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Learning path not found")
    await check_learning_path_access(db, current, path)
    _, scope_all = await get_author_permissions(db, current)
    if not scope_all:
        return []
    step_course_ids = await _learning_path_step_course_ids(db, path_id)
    if not step_course_ids:
        return []

    rows = (await db.execute(
        select(Enrollment.user_id, Enrollment.course_id).where(
            Enrollment.course_id.in_(step_course_ids), Enrollment.source == "ops", *enrollment_is_active(),
        )
    )).all()
    owned_by_user: dict[uuid.UUID, set[uuid.UUID]] = {}
    for user_id, course_id in rows:
        owned_by_user.setdefault(user_id, set()).add(course_id)

    users = {
        u.id: u for u in
        (await db.execute(select(User).where(User.id.in_(owned_by_user.keys())))).scalars().all()
    }
    out = []
    for user_id, owned in owned_by_user.items():
        user = users.get(user_id)
        out.append(LearningPathRosterRowOut(
            user_id=user_id,
            student_name=user.full_name if user else "(deleted user)",
            student_email=user.email if user else "",
            status="active",
            steps_owned=len(owned), steps_total=len(step_course_ids),
        ))
    return out


@router.post(
    "/learning-paths/{path_id}/enrollments", response_model=LearningPathRosterRowOut,
    status_code=status.HTTP_201_CREATED,
)
async def grant_path_enrollment(
    path_id: uuid.UUID,
    body: EnrollmentGrantIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
):
    """Put a named person into every one of a path's current courses at
    once (2026-09-15) — the path equivalent of `grant_enrollment`, so a
    single staff account can be handed a whole path the same way it can
    already be handed one course. Re-granting an already-fully-owned path
    is a no-op per step (`enroll` reactivates/dedupes on its own)."""
    path = await db.get(LearningPath, path_id)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Learning path not found")
    await check_learning_path_access(db, current, path)
    _, scope_all = await get_author_permissions(db, current)
    if not scope_all:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Assigned access is restricted to full access authors")
    student = await db.get(User, body.user_id)
    if student is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
    step_course_ids = await _learning_path_step_course_ids(db, path_id)
    if not step_course_ids:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This path has no courses yet")

    for course_id in step_course_ids:
        await enroll(db, user_id=body.user_id, course_id=course_id, source="ops", granted_by=current.id)
    await db.commit()

    return LearningPathRosterRowOut(
        user_id=student.id, student_name=student.full_name, student_email=student.email,
        status="active", steps_owned=len(step_course_ids), steps_total=len(step_course_ids),
    )


@router.post("/learning-paths/{path_id}/enrollments/{user_id}/revoke", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_path_enrollment(
    path_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
):
    """Deactivates every ops-sourced enrollment this user holds among the
    path's current steps — the path has no row of its own to flip, so
    revoke fans out across its courses the same way grant does. 404s if
    nothing matched (never granted, or a stale/wrong user_id) rather than
    silently no-op'ing — same "revoke a specific real thing, else 404"
    posture the course version gets from `db.get(Enrollment, ...)`."""
    path = await db.get(LearningPath, path_id)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Learning path not found")
    await check_learning_path_access(db, current, path)
    _, scope_all = await get_author_permissions(db, current)
    if not scope_all:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Assigned access is restricted to full access authors")
    step_course_ids = await _learning_path_step_course_ids(db, path_id)
    rows = (await db.execute(
        select(Enrollment).where(
            Enrollment.user_id == user_id, Enrollment.course_id.in_(step_course_ids),
            Enrollment.source == "ops", *enrollment_is_active(),
        )
    )).scalars().all()
    if not rows:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No path enrollment found for this user")
    for enrollment in rows:
        enrollment.status = "inactive"
    await db.commit()


@router.post("/learning-paths/{path_id}/enrollments/bulk", response_model=BulkGrantOut)
async def bulk_grant_path_enrollment(
    path_id: uuid.UUID,
    body: BulkGrantIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_lms_content),
):
    """Same one-shot cohort/role grant as the course version, but enrols
    every one of the path's current steps at once — mirrors what buying the
    bundle itself grants (`services/lms/checkout.py::fulfill`), just without
    Stripe. `already_enrolled` counts a user only once even if they already
    held some (not all) of the steps, matching how the bundle purchase's own
    "block only when fully owned" rule reads ownership."""
    path = await db.get(LearningPath, path_id)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Learning path not found")
    await check_learning_path_access(db, current, path)
    _, scope_all = await get_author_permissions(db, current)
    if not scope_all:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Assigned access is restricted to full access authors")
    step_course_ids = await _learning_path_step_course_ids(db, path_id)
    if not step_course_ids:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This path has no courses yet")

    user_ids, skipped_no_account = await _resolve_bulk_grant_user_ids(db, body)

    granted = already_enrolled = 0
    for user_id in user_ids:
        owned = (await db.execute(
            select(Enrollment.course_id).where(
                Enrollment.user_id == user_id, Enrollment.course_id.in_(step_course_ids), *enrollment_is_active(),
            )
        )).scalars().all()
        if set(owned) >= set(step_course_ids):
            already_enrolled += 1
            continue
        for course_id in step_course_ids:
            await enroll(db, user_id=user_id, course_id=course_id, source="ops", granted_by=current.id)
        granted += 1

    await db.commit()
    return BulkGrantOut(granted=granted, already_enrolled=already_enrolled, skipped_no_account=skipped_no_account)
