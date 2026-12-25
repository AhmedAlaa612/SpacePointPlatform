"""Ops & Instructor Orbit analytics, student activity, question authoring, and Excel import."""

from __future__ import annotations

import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import (
    get_current_active_user,
    require_instructor_missions,
    require_lms_author,
)
from app.db.session import get_db
from app.models.lms.program import CohortLmsEditor
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.sessions.registration import Registration
from app.models.sessions.session import Session, SessionInstructor
from app.models.user import User
from app.schemas.lms_orbit_admin import (
    OrbitAdminOverviewOut,
    OrbitCatalogLookupLessonOut,
    OrbitCohortOptionOut,
    OrbitImportResultOut,
    OrbitLessonStatOut,
    OrbitQuestionAdminOut,
    OrbitQuestionCreateIn,
    OrbitQuestionQualityOut,
    OrbitQuestionUpdateIn,
    OrbitStudentDetailOut,
    OrbitStudentRowOut,
)
from app.schemas.pagination import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PaginatedResponse
from app.services.lms import orbit_admin as orbit_admin_service
from app.services.lms.orbit_importer import (
    build_question_payload_from_kind,
    generate_orbit_question_template_xlsx,
    import_orbit_questions_xlsx,
)
from app.services.lms.students import org_student_filter, user_belongs_to_organization
from app.services.missions.cohort_access import instructor_cohort_ids
from app.services.sessions.registration import ACTIVE_REGISTRATION_STATUSES


async def _require_platform_orbit_staff(
    current: User = Depends(require_lms_author),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
) -> User:
    active = (x_active_role or "").strip().lower()
    if active in ("organization", "instructor"):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Switch to staff/author workspace to access global Orbit administration",
        )
    return current


admin_orbit_router = APIRouter(
    prefix="/lms/admin/orbit",
    tags=["lms-admin-orbit"],
    dependencies=[Depends(_require_platform_orbit_staff)],
)

instructor_orbit_router = APIRouter(
    prefix="/lms/instructor/orbit",
    tags=["lms-instructor-orbit"],
    dependencies=[Depends(require_instructor_missions)],
)


MAX_ORBIT_IMPORT_BYTES = 10 * 1024 * 1024  # 10 MB


async def _resolve_orbit_caller_scope(
    db: AsyncSession,
    *,
    current: User,
    x_active_role: str | None = None,
) -> tuple[set[uuid.UUID] | None, Any | None, uuid.UUID | None, set[uuid.UUID] | None]:
    """Return `(allowed_cohort_ids, student_ids_subquery, org_id, raw_org_cohort_ids)` strictly honoring `X-Active-Role`."""
    active = (x_active_role or "").strip().lower()
    is_platform = any(r in current.role_values for r in ("admin", "operations", "facilitator"))

    if active == "organization" or ("organization" in current.role_values and not is_platform):
        from app.services.org_access import accessible_org_cohort_ids
        from app.services.website_events import resolve_user_organization

        org = await resolve_user_organization(db, current)
        if org is None:
            empty_subq = select(User.id).where(User.id.is_(None))
            return set(), empty_subq, None, set()

        raw_org_cohorts = await accessible_org_cohort_ids(db, org, current)
        org_cohorts_accessible = raw_org_cohorts
        if org_cohorts_accessible is None:
            org_cohorts_accessible = set(
                (
                    await db.execute(
                        select(Cohort.id)
                        .outerjoin(Program, Program.id == Cohort.program_id)
                        .where((Cohort.organization_id == org.id) | (Program.organization_id == org.id))
                    )
                )
                .scalars()
                .all()
            )
        org_students_subq = select(User.id).where(
            User.roles.any("student"),
            User.status == "active",
            org_student_filter(org.id, allowed_cohort_ids=raw_org_cohorts, actor_user_id=current.id),
        )
        return org_cohorts_accessible, org_students_subq, org.id, raw_org_cohorts

    if active == "instructor":
        from app.services.scoped_access import scoped_cohort_access_map

        session_cohorts = (
            await db.execute(
                select(Session.cohort_id)
                .join(SessionInstructor, SessionInstructor.session_id == Session.id)
                .where(SessionInstructor.user_id == current.id)
                .distinct()
            )
        ).scalars().all()
        editor_cohorts = (
            await db.execute(
                select(CohortLmsEditor.cohort_id).where(CohortLmsEditor.user_id == current.id).distinct()
            )
        ).scalars().all()
        scoped_map = await scoped_cohort_access_map(db, current)
        return set(session_cohorts) | set(editor_cohorts) | set(scoped_map.keys()), None, None, None

    allowed = await instructor_cohort_ids(db, user=current)
    return allowed, None, None, None


async def _require_instructor_student(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    current: User,
    x_active_role: str | None = None,
) -> None:
    allowed, _student_subq, org_id, raw_org_cohorts = await _resolve_orbit_caller_scope(
        db, current=current, x_active_role=x_active_role
    )
    if org_id is not None:
        if not await user_belongs_to_organization(
            db, user_id, org_id, allowed_cohort_ids=raw_org_cohorts, actor_user_id=current.id
        ):
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Student not found")
        return
    if allowed is None:
        return
    if not allowed:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Student not found")
    student = await db.get(User, user_id)
    if student is None or student.contact_id is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Student not found")
    hit = await db.scalar(
        select(Registration.id)
        .where(
            Registration.contact_id == student.contact_id,
            Registration.cohort_id.in_(allowed),
            Registration.status.in_(ACTIVE_REGISTRATION_STATUSES),
        )
        .limit(1)
    )
    if hit is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Student not found")


# ── Ops / Admin Endpoints ────────────────────────────────────────────────


@admin_orbit_router.get("/cohorts", response_model=list[OrbitCohortOptionOut])
async def admin_orbit_cohorts(db: AsyncSession = Depends(get_db)):
    return await orbit_admin_service.list_orbit_cohorts(db)


@admin_orbit_router.get("/overview", response_model=OrbitAdminOverviewOut)
async def admin_orbit_overview(
    period: Literal["today", "week", "month"] = Query(default="today"),
    cohort_id: uuid.UUID | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    data = await orbit_admin_service.get_orbit_overview(db, period=period, cohort_id=cohort_id)
    await db.commit()
    return data


@admin_orbit_router.get("/students/paged", response_model=PaginatedResponse[OrbitStudentRowOut])
async def admin_orbit_students_paged(
    period: Literal["today", "week", "month"] = Query(default="today"),
    cohort_id: uuid.UUID | None = Query(default=None),
    q: str | None = Query(default=None),
    status_filter: str = Query(default="all"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
):
    return await orbit_admin_service.list_orbit_students_paged(
        db,
        period=period,
        cohort_id=cohort_id,
        q=q,
        status_filter=status_filter,
        page=page,
        page_size=page_size,
    )


@admin_orbit_router.get("/students/{user_id}", response_model=OrbitStudentDetailOut)
async def admin_orbit_student_detail(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    data = await orbit_admin_service.get_student_orbit_detail(db, user_id=user_id)
    await db.commit()
    return data


@admin_orbit_router.get("/lessons/paged", response_model=PaginatedResponse[OrbitLessonStatOut])
async def admin_orbit_lessons_paged(
    period: Literal["today", "week", "month"] = Query(default="today"),
    cohort_id: uuid.UUID | None = Query(default=None),
    q: str | None = Query(default=None),
    track_id: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
):
    data = await orbit_admin_service.list_orbit_lessons_stats_paged(
        db,
        period=period,
        cohort_id=cohort_id,
        q=q,
        track_id=track_id,
        page=page,
        page_size=page_size,
    )
    await db.commit()
    return data


@admin_orbit_router.get("/lessons/lookup", response_model=list[OrbitCatalogLookupLessonOut])
async def admin_orbit_lessons_lookup(db: AsyncSession = Depends(get_db)):
    data = await orbit_admin_service.list_orbit_lessons_lookup(db)
    await db.commit()
    return data


@admin_orbit_router.get("/questions/paged", response_model=PaginatedResponse[OrbitQuestionAdminOut])
async def admin_orbit_questions_paged(
    q: str | None = Query(default=None),
    lesson_id: str | None = Query(default=None),
    kind: str | None = Query(default=None),
    include_inactive: bool = Query(default=True),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
):
    data = await orbit_admin_service.list_orbit_questions_paged(
        db,
        q=q,
        lesson_id=lesson_id,
        kind=kind,
        include_inactive=include_inactive,
        page=page,
        page_size=page_size,
    )
    await db.commit()
    return data


@admin_orbit_router.get("/questions/quality", response_model=OrbitQuestionQualityOut)
async def admin_orbit_question_quality(db: AsyncSession = Depends(get_db)):
    data = await orbit_admin_service.get_orbit_question_quality(db)
    await db.commit()
    return data


@admin_orbit_router.get("/questions/quality.csv")
async def download_orbit_question_quality_csv(db: AsyncSession = Depends(get_db)):
    csv_bytes = await orbit_admin_service.export_orbit_question_quality_csv(db)
    await db.commit()
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="orbit-question-quality.csv"',
            "Cache-Control": "no-cache",
        },
    )


@admin_orbit_router.get("/questions/template.xlsx")
async def download_orbit_question_template():
    xlsx_bytes = generate_orbit_question_template_xlsx()
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": 'attachment; filename="orbit_questions_template.xlsx"',
            "Cache-Control": "no-cache",
        },
    )


@admin_orbit_router.post("/questions/import-xlsx", response_model=OrbitImportResultOut)
async def import_orbit_questions_excel(
    file: UploadFile,
    dry_run: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
):
    content = await file.read(MAX_ORBIT_IMPORT_BYTES + 1)
    if len(content) > MAX_ORBIT_IMPORT_BYTES:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Excel file must be 10 MB or smaller",
        )
    res = await import_orbit_questions_xlsx(db, content, dry_run=dry_run)
    if not dry_run:
        await db.commit()
    return res


@admin_orbit_router.post("/questions", response_model=OrbitQuestionAdminOut, status_code=status.HTTP_201_CREATED)
async def create_orbit_question_route(
    body: OrbitQuestionCreateIn,
    db: AsyncSession = Depends(get_db),
):
    payload_dict = dict(body.payload or {})
    if body.kind in ("mcq", "tf", "numeric", "slider", "order", "match") and not payload_dict:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Question payload options/answer cannot be empty")
    res = await orbit_admin_service.create_orbit_question(db, data=body.model_dump())
    await db.commit()
    return res


@admin_orbit_router.patch("/questions/{question_id}", response_model=OrbitQuestionAdminOut)
async def update_orbit_question_route(
    question_id: str,
    body: OrbitQuestionUpdateIn,
    db: AsyncSession = Depends(get_db),
):
    patch = body.model_dump(exclude_unset=True)
    res = await orbit_admin_service.update_orbit_question(db, question_id=question_id, patch=patch)
    await db.commit()
    return res


# keep lint happy for shared helper import if needed externally
__all__ = ["admin_orbit_router", "instructor_orbit_router", "build_question_payload_from_kind"]


# ── Instructor / Org Coordinator Scoped Endpoints ────────────────────────


@instructor_orbit_router.get("/cohorts", response_model=list[OrbitCohortOptionOut])
async def instructor_orbit_cohorts(
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    allowed, _student_subq, _org_id, _raw = await _resolve_orbit_caller_scope(
        db, current=current, x_active_role=x_active_role
    )
    return await orbit_admin_service.list_orbit_cohorts(db, restrict_to_cohort_ids=allowed)


@instructor_orbit_router.get("/overview", response_model=OrbitAdminOverviewOut)
async def instructor_orbit_overview(
    period: Literal["today", "week", "month"] = Query(default="today"),
    cohort_id: uuid.UUID | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    allowed, student_subq, _org_id, _raw = await _resolve_orbit_caller_scope(
        db, current=current, x_active_role=x_active_role
    )
    data = await orbit_admin_service.get_orbit_overview(
        db,
        period=period,
        cohort_id=cohort_id,
        restrict_to_cohort_ids=allowed,
        restrict_to_student_ids_subquery=student_subq,
    )
    await db.commit()
    return data


@instructor_orbit_router.get("/students/paged", response_model=PaginatedResponse[OrbitStudentRowOut])
async def instructor_orbit_students_paged(
    period: Literal["today", "week", "month"] = Query(default="today"),
    cohort_id: uuid.UUID | None = Query(default=None),
    q: str | None = Query(default=None),
    status_filter: str = Query(default="all"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    allowed, student_subq, _org_id, _raw = await _resolve_orbit_caller_scope(
        db, current=current, x_active_role=x_active_role
    )
    return await orbit_admin_service.list_orbit_students_paged(
        db,
        period=period,
        cohort_id=cohort_id,
        restrict_to_cohort_ids=allowed,
        restrict_to_student_ids_subquery=student_subq,
        q=q,
        status_filter=status_filter,
        page=page,
        page_size=page_size,
    )


@instructor_orbit_router.get("/lessons/paged", response_model=PaginatedResponse[OrbitLessonStatOut])
async def instructor_orbit_lessons_paged(
    period: Literal["today", "week", "month"] = Query(default="today"),
    cohort_id: uuid.UUID | None = Query(default=None),
    q: str | None = Query(default=None),
    track_id: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    allowed, student_subq, _org_id, _raw = await _resolve_orbit_caller_scope(
        db, current=current, x_active_role=x_active_role
    )
    data = await orbit_admin_service.list_orbit_lessons_stats_paged(
        db,
        period=period,
        cohort_id=cohort_id,
        restrict_to_cohort_ids=allowed,
        restrict_to_student_ids_subquery=student_subq,
        q=q,
        track_id=track_id,
        page=page,
        page_size=page_size,
    )
    await db.commit()
    return data


@instructor_orbit_router.get("/students/{user_id}", response_model=OrbitStudentDetailOut)
async def instructor_orbit_student_detail(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
    x_active_role: str | None = Header(None, alias="X-Active-Role"),
):
    await _require_instructor_student(db, user_id=user_id, current=current, x_active_role=x_active_role)
    data = await orbit_admin_service.get_student_orbit_detail(db, user_id=user_id)
    await db.commit()
    return data
