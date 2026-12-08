"""Mission authoring + review routes (P5-4) — `/missions/admin/*`, gated by
`require_lms_content` (same population as course authoring — operations +
facilitator; admin passes automatically).

Simple CRUD lives directly in the router, matching the established
`routers/lms/admin.py` convention. Variant `config` is validated per kind
before it's ever written: `quiz` reuses `AdminContentQuiz` (the same
validator LMS quiz items use, including the exactly-one-correct-option
rule); every other kind accepts free-form JSON for now (design's Stage 7
constraints row, submission's unused config).
"""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import ValidationError
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_lms_content
from app.services.scoped_access import require_lms_catalog_read, require_lms_master_write
from app.db.session import get_db
from app.models.missions.assignment import MissionAssignment
from app.models.missions.design import Design, DesignCustomComponent
from app.models.missions.manager import MissionManager
from app.models.missions.mission import Mission, MissionAttempt, MissionVariant
from app.models.sessions.cohort import Cohort
from app.models.team import Team, TeamMember
from app.models.user import User
from app.schemas.lms_admin import AdminContentQuiz
from app.schemas.pagination import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    PaginatedResponse,
    build_page,
    clamp_pagination,
)
from app.schemas.missions_admin import (
    MissionAdminOut,
    MissionAssignmentGrantIn,
    MissionAssignmentOut,
    MissionAttemptAdminOut,
    MissionAttemptAssignIn,
    MissionAttemptOverrideIn,
    MissionAttemptReviewIn,
    MissionBulkAssignIn,
    MissionBulkAssignOut,
    MissionCreate,
    MissionTeamAdminOut,
    MissionTeamCreateAdminIn,
    MissionUpdate,
    MissionVariantAdminOut,
    MissionVariantCreate,
    MissionVariantUpdate,
)
from app.schemas.missions_design import DesignCustomComponentAdminOut, DesignStateOut
from app.schemas.missions_manager import MissionManagerAssignIn, MissionManagerOut
from app.services import storage
from app.services.lms.program import sync_team_mission_runs
from app.services.teams import create_team, team_member_ids
from app.services.missions import assign_mission_run
from app.services.missions.assignment import assign as assign_mission
from app.routers.missions.design import design_state_out
from app.services.missions.attempts import override_attempt_outcome
from app.services.missions.verifiers.submission import review_submission_attempt
from app.services.lms.author_access import get_author_permissions
from app.services.scoped_access import is_platform_lms_staff

read_router = APIRouter(prefix="/missions/admin", tags=["missions-admin"], dependencies=[Depends(require_lms_catalog_read)])
router = APIRouter(prefix="/missions/admin", tags=["missions-admin"], dependencies=[Depends(require_lms_master_write)])


def _validated_variant_config(*, mission_kind: str, config: dict) -> dict:
    if mission_kind != "quiz":
        return config
    try:
        parsed = AdminContentQuiz(**config)
    except ValidationError as exc:
        # include_context=False: the exactly-one-correct-option model_validator's
        # ValueError lands in ctx.error by default, which isn't JSON-serializable
        # (same fix routers/lms/admin.py::_validated_checkpoint_content uses).
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=exc.errors(include_context=False))
    return parsed.model_dump()


async def _mission_admin_out(db: AsyncSession, mission: Mission) -> MissionAdminOut:
    image_url = await storage.resolve_url(mission.image_bucket, mission.image_path)
    author = await db.get(User, mission.authored_by)
    variants = (await db.execute(
        select(MissionVariant).where(MissionVariant.mission_id == mission.id).order_by(MissionVariant.position)
    )).scalars().all()
    return MissionAdminOut(
        id=mission.id, title=mission.title, slug=mission.slug, summary=mission.summary,
        description=mission.description, kind=mission.kind, team_policy=mission.team_policy,
        status=mission.status, access_mode=mission.access_mode, track=mission.track,
        image_url=image_url, authored_by=mission.authored_by,
        authored_by_name=author.full_name if author else None,
        reviewed_by=mission.reviewed_by, created_at=mission.created_at,
        variants=[
            MissionVariantAdminOut(id=v.id, label=v.label, position=v.position, points=v.points, config=v.config)
            for v in variants
        ],
    )


async def _get_mission_or_404(db: AsyncSession, mission_id: uuid.UUID) -> Mission:
    mission = await db.get(Mission, mission_id)
    if mission is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Mission not found")
    return mission


@read_router.get("", response_model=list[MissionAdminOut])
async def list_missions(db: AsyncSession = Depends(get_db)):
    missions = (await db.execute(select(Mission).order_by(Mission.created_at.desc()))).scalars().all()
    return [await _mission_admin_out(db, m) for m in missions]


@router.post("", response_model=MissionAdminOut, status_code=status.HTTP_201_CREATED)
async def create_mission(
    body: MissionCreate, db: AsyncSession = Depends(get_db), current_user: User = Depends(require_lms_content),
):
    existing = (await db.execute(select(Mission).where(Mission.slug == body.slug))).scalars().first()
    if existing is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="A mission with this slug already exists")
    mission = Mission(
        id=uuid.uuid4(), title=body.title, slug=body.slug, summary=body.summary, description=body.description,
        kind=body.kind, team_policy=body.team_policy, access_mode=body.access_mode, track=body.track,
        authored_by=current_user.id,
    )
    db.add(mission)
    await db.commit()
    await db.refresh(mission)
    return await _mission_admin_out(db, mission)


# ── team formation: ops-assign (P6-4) ────────────────────────────────────
# Registered before /{mission_id} on purpose: 'teams' is a static path that
# would otherwise be swallowed by the dynamic mission_id segment (same
# lesson as admin_router vs student_router in routers/missions/__init__.py).

async def _team_admin_out(db: AsyncSession, team: Team) -> MissionTeamAdminOut:
    member_ids = await team_member_ids(db, team_id=team.id)
    members = [await db.get(User, uid) for uid in member_ids]
    return MissionTeamAdminOut(
        id=team.id, name=team.name, cohort_id=team.cohort_id, member_ids=member_ids,
        member_names=[m.full_name for m in members if m is not None],
    )


async def _batch_team_admin_out(db: AsyncSession, teams: list[Team]) -> list[MissionTeamAdminOut]:
    if not teams:
        return []
    team_ids = [t.id for t in teams]
    links = (
        await db.execute(
            select(TeamMember.team_id, TeamMember.user_id)
            .where(TeamMember.team_id.in_(team_ids))
            .order_by(TeamMember.user_id)
        )
    ).all()
    user_ids = {uid for _, uid in links}
    users_by_id = {
        u.id: u
        for u in (
            (await db.execute(select(User).where(User.id.in_(user_ids)))).scalars().all()
            if user_ids
            else []
        )
    }
    member_ids_by_team: dict[uuid.UUID, list[uuid.UUID]] = {}
    member_names_by_team: dict[uuid.UUID, list[str]] = {}
    for tid, uid in links:
        member_ids_by_team.setdefault(tid, []).append(uid)
        u = users_by_id.get(uid)
        if u is not None:
            member_names_by_team.setdefault(tid, []).append(u.full_name)
    return [
        MissionTeamAdminOut(
            id=t.id,
            name=t.name,
            cohort_id=t.cohort_id,
            member_ids=member_ids_by_team.get(t.id, []),
            member_names=member_names_by_team.get(t.id, []),
        )
        for t in teams
    ]


@router.get("/teams/paged", response_model=PaginatedResponse[MissionTeamAdminOut])
async def list_teams_paged(
    cohort_id: uuid.UUID | None = None,
    q: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
):
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    query = select(Team)
    if cohort_id is not None:
        query = query.where(Team.cohort_id == cohort_id)
    if q and q.strip():
        query = query.where(Team.name.ilike(f"%{q.strip()}%"))
    total = int((await db.execute(select(func.count()).select_from(query.subquery()))).scalar() or 0)
    teams = (
        await db.execute(query.order_by(Team.created_at.desc()).offset(offset).limit(safe_size))
    ).scalars().all()
    items = await _batch_team_admin_out(db, list(teams))
    return build_page(items, total=total, page=safe_page, page_size=safe_size)


@router.get("/teams", response_model=list[MissionTeamAdminOut])
async def list_teams(cohort_id: uuid.UUID | None = None, db: AsyncSession = Depends(get_db)):
    query = select(Team).order_by(Team.created_at.desc())
    if cohort_id is not None:
        query = query.where(Team.cohort_id == cohort_id)
    teams = (await db.execute(query)).scalars().all()
    return await _batch_team_admin_out(db, list(teams))


@router.post("/teams", response_model=MissionTeamAdminOut, status_code=status.HTTP_201_CREATED)
async def assign_team(
    body: MissionTeamCreateAdminIn, db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
):
    """Ops assigns a team from a cohort roster — MISSIONS_REPORT.md §Q5.
    Same `create_team` primitive self-form (student router) calls; only the
    caller and the required `cohort_id` differ."""
    team = await create_team(
        db, name=body.name, created_by=current_user.id, cohort_id=body.cohort_id, member_ids=body.member_ids,
    )
    # Assigns any team-scoped LMS checklist item this cohort's students
    # were already handed but couldn't materialize for this team until it
    # existed — see `sync_team_mission_runs`'s own docstring.
    await sync_team_mission_runs(db, team=team)
    await db.commit()
    await db.refresh(team)
    return await _team_admin_out(db, team)


# ── design custom components explorer ──────────────────────────────────
# Registered before /{mission_id} on purpose: 'custom-components' is a
# static path that would otherwise be swallowed by the dynamic mission_id
# segment (same lesson as /teams above).

@router.get("/custom-components", response_model=list[DesignCustomComponentAdminOut])
async def list_custom_components_admin(
    cohort_id: uuid.UUID | None = None,
    mission_id: uuid.UUID | None = None,
    subsystem: str | None = None,
    search: str | None = None,
    team_id: uuid.UUID | None = None,
    user_id: uuid.UUID | None = None,
    has_datasheet: bool | None = None,
    is_active: bool | None = None,
    from_date: datetime | None = None,
    to_date: datetime | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
):
    """Ops audit view over every student's custom design parts — filterable
    by cohort/mission/subsystem/search/owner/datasheet/activity/date.

    Staff (admin/operations/facilitator via `require_lms_content`) sees all;
    a non-staff mission manager reaching here only sees attempts of missions
    they manage (same per-resource split `authorization.py` uses everywhere).
    Students never reach this route — their own parts come from the
    attempt-scoped student endpoint only."""
    from app.services.missions.authorization import is_staff
    from app.services.missions.design.service import custom_power_mw

    query = (
        select(DesignCustomComponent, MissionAttempt)
        .join(MissionAttempt, MissionAttempt.id == DesignCustomComponent.attempt_id)
    )
    if not is_staff(current_user):
        managed_ids = list((await db.execute(
            select(MissionManager.mission_id).where(MissionManager.user_id == current_user.id)
        )).scalars().all())
        if not managed_ids:
            return []
        query = query.where(MissionAttempt.mission_id.in_(managed_ids))
    if cohort_id is not None:
        query = query.where(MissionAttempt.cohort_id == cohort_id)
    if mission_id is not None:
        query = query.where(MissionAttempt.mission_id == mission_id)
    if subsystem is not None:
        query = query.where(DesignCustomComponent.subsystem == subsystem)
    if search is not None and search.strip():
        like = f"%{search.strip()}%"
        query = query.where(or_(
            DesignCustomComponent.component_name.ilike(like),
            DesignCustomComponent.purpose_function.ilike(like),
        ))
    if team_id is not None:
        query = query.where(DesignCustomComponent.team_id == team_id)
    if user_id is not None:
        query = query.where(DesignCustomComponent.user_id == user_id)
    if has_datasheet is True:
        query = query.where(DesignCustomComponent.datasheet_reference.is_not(None))
    elif has_datasheet is False:
        query = query.where(DesignCustomComponent.datasheet_reference.is_(None))
    if is_active is not None:
        query = query.where(DesignCustomComponent.is_active == is_active)
    if from_date is not None:
        query = query.where(DesignCustomComponent.created_at >= from_date)
    if to_date is not None:
        query = query.where(DesignCustomComponent.created_at <= to_date)

    rows = (await db.execute(
        query.order_by(DesignCustomComponent.created_at.desc()).limit(limit).offset(offset)
    )).all()
    out = []
    for custom, attempt in rows:
        student = await db.get(User, custom.user_id) if custom.user_id else None
        team = await db.get(Team, custom.team_id) if custom.team_id else None
        mission = await db.get(Mission, attempt.mission_id) if attempt.mission_id else None
        cohort = await db.get(Cohort, attempt.cohort_id) if attempt.cohort_id else None
        program = None
        if cohort is not None and cohort.program_id is not None:
            from app.models.sessions.program import Program
            program = await db.get(Program, cohort.program_id)
        out.append(DesignCustomComponentAdminOut(
            id=custom.id, attempt_id=custom.attempt_id, component_name=custom.component_name,
            subsystem=custom.subsystem, purpose_function=custom.purpose_function,
            voltage_v=custom.voltage_v, current_ma=custom.current_ma,
            power_computed_mw=custom_power_mw(voltage_v=custom.voltage_v, current_ma=custom.current_ma),
            pins_used=custom.pins_used, measurement_output=custom.measurement_output,
            measurement_range=custom.measurement_range, datasheet_reference=custom.datasheet_reference,
            mass_g=custom.mass_g, length_mm=custom.length_mm, width_mm=custom.width_mm,
            height_mm=custom.height_mm, cost_aed=custom.cost_aed, is_active=custom.is_active,
            image_url=await storage.resolve_url(custom.image_bucket, custom.image_path) if (custom.image_bucket and custom.image_path) else None,
            created_at=custom.created_at, updated_at=custom.updated_at,
            user_id=custom.user_id, student_name=student.full_name if student else None,
            student_email=student.email if student else None,
            team_id=custom.team_id, team_name=team.name if team else None,
            cohort_id=attempt.cohort_id, cohort_name=cohort.name if cohort else None,
            program_id=program.id if program else None,
            program_name=program.name if program else None,
            program_code=program.code if program else None,
            mission_id=attempt.mission_id, mission_title=mission.title if mission else None,
        ))
    return out


# ── design step gates: server-side, per cohort (P7-7) ────────────────────
# Registered before /{mission_id} for the same routing-order reason as
# /teams above — 'design' would otherwise parse as a mission_id.

@read_router.get("/{mission_id}", response_model=MissionAdminOut)
async def get_mission(mission_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    mission = await _get_mission_or_404(db, mission_id)
    return await _mission_admin_out(db, mission)


@router.patch("/{mission_id}", response_model=MissionAdminOut)
async def update_mission(
    mission_id: uuid.UUID,
    body: MissionUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_master_write),
):
    mission = await _get_mission_or_404(db, mission_id)
    if not is_platform_lms_staff(current_user):
        _, scope_all = await get_author_permissions(db, current_user)
        if not scope_all and mission.authored_by != current_user.id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail="You can only edit missions you authored")
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(mission, field, value)
    await db.commit()
    await db.refresh(mission)
    return await _mission_admin_out(db, mission)


@router.delete("/{mission_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_mission(
    mission_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_master_write),
):
    """Refuses if any attempt has ever been made (mirrors `delete_course`'s
    guard, `routers/lms/admin.py`) — a mission with attempt history has real
    student work behind it; archive it via `status` instead. Nothing else
    references a mission with no attempts, so it cascades cleanly (variants,
    managers, assignments)."""
    mission = await _get_mission_or_404(db, mission_id)
    if not is_platform_lms_staff(current_user):
        _, scope_all = await get_author_permissions(db, current_user)
        if not scope_all and mission.authored_by != current_user.id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail="You can only delete missions you authored")

    attempt_count = await db.scalar(
        select(func.count()).select_from(MissionAttempt).where(MissionAttempt.mission_id == mission_id)
    )
    if attempt_count:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail=f"This mission has {attempt_count} attempt(s) and can't be deleted. Archive it instead.",
        )

    await db.delete(mission)
    await db.commit()


# ── mission managers (7B-7) — resource-scoped permission, staff-assigned ──

async def _manager_out(db: AsyncSession, manager: MissionManager) -> MissionManagerOut:
    user = await db.get(User, manager.user_id)
    return MissionManagerOut(
        user_id=manager.user_id, full_name=user.full_name if user else "(deleted user)",
        granted_by=manager.granted_by, created_at=manager.created_at,
    )


@router.get("/{mission_id}/managers", response_model=list[MissionManagerOut])
async def list_mission_managers(mission_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    await _get_mission_or_404(db, mission_id)
    rows = (await db.execute(
        select(MissionManager).where(MissionManager.mission_id == mission_id)
    )).scalars().all()
    return [await _manager_out(db, m) for m in rows]


@router.post("/{mission_id}/managers", response_model=MissionManagerOut, status_code=status.HTTP_201_CREATED)
async def assign_mission_manager(
    mission_id: uuid.UUID, body: MissionManagerAssignIn,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_lms_content),
):
    await _get_mission_or_404(db, mission_id)
    if await db.get(User, body.user_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
    existing = await db.get(MissionManager, (mission_id, body.user_id))
    if existing is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Already a manager of this mission")
    manager = MissionManager(mission_id=mission_id, user_id=body.user_id, granted_by=current_user.id)
    db.add(manager)
    await db.commit()
    await db.refresh(manager)
    return await _manager_out(db, manager)


@router.delete("/{mission_id}/managers/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_mission_manager(mission_id: uuid.UUID, user_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    manager = await db.get(MissionManager, (mission_id, user_id))
    if manager is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Not a manager of this mission")
    await db.delete(manager)
    await db.commit()


# ── mission assignment (2026-08-12) — bookkeeping, not a gate ────────────
# Mirrors the enrollment grant/bulk/revoke/roster shape in
# routers/lms/admin.py. Purely additive to `access_mode`: whether an
# `invite` mission should require a row here before `MissionAttempt`
# creation is an open question, deliberately not decided here — this is
# just the admin-facing "who has this been given to" list.

async def _assignment_out(db: AsyncSession, assignment: MissionAssignment) -> MissionAssignmentOut:
    user = await db.get(User, assignment.user_id)
    return MissionAssignmentOut(
        id=assignment.id, user_id=assignment.user_id,
        user_name=user.full_name if user else "(deleted user)",
        user_email=user.email if user else "",
        mission_id=assignment.mission_id, source=assignment.source, status=assignment.status,
        granted_by=assignment.granted_by, created_at=assignment.created_at,
    )


@router.get("/{mission_id}/roster", response_model=list[MissionAssignmentOut])
async def mission_roster(
    mission_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
):
    await _get_mission_or_404(db, mission_id)
    _, scope_all = await get_author_permissions(db, current_user)
    if not scope_all:
        return []
    rows = (await db.execute(
        select(MissionAssignment).where(MissionAssignment.mission_id == mission_id)
        .order_by(MissionAssignment.created_at.desc())
    )).scalars().all()
    return [await _assignment_out(db, a) for a in rows]


@router.post(
    "/{mission_id}/assignments", response_model=MissionAssignmentOut, status_code=status.HTTP_201_CREATED,
)
async def grant_mission_assignment(
    mission_id: uuid.UUID, body: MissionAssignmentGrantIn,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_lms_content),
):
    _, scope_all = await get_author_permissions(db, current_user)
    if not scope_all:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Assigned access is restricted to full access authors")
    if await db.get(User, body.user_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
    assignment = await assign_mission(db, user_id=body.user_id, mission_id=mission_id, granted_by=current_user.id)
    await db.commit()
    return await _assignment_out(db, assignment)


@router.post("/{mission_id}/assignments/bulk", response_model=MissionBulkAssignOut)
async def bulk_grant_mission_assignment(
    mission_id: uuid.UUID, body: MissionBulkAssignIn,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_lms_content),
):
    """Every user holding `body.role` — role-only, missions have no cohort
    curriculum table the way courses do."""
    await _get_mission_or_404(db, mission_id)
    _, scope_all = await get_author_permissions(db, current_user)
    if not scope_all:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Assigned access is restricted to full access authors")
    user_ids = list((await db.execute(select(User.id).where(User.roles.any(body.role)))).scalars().all())

    granted = already_assigned = 0
    for user_id in user_ids:
        existing = (await db.execute(
            select(MissionAssignment.id).where(
                MissionAssignment.user_id == user_id, MissionAssignment.mission_id == mission_id,
                MissionAssignment.status == "active",
            )
        )).first()
        if existing is not None:
            already_assigned += 1
            continue
        await assign_mission(db, user_id=user_id, mission_id=mission_id, granted_by=current_user.id)
        granted += 1

    await db.commit()
    return MissionBulkAssignOut(granted=granted, already_assigned=already_assigned)


@router.post("/assignments/{assignment_id}/revoke", response_model=MissionAssignmentOut)
async def revoke_mission_assignment(
    assignment_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
):
    assignment = await db.get(MissionAssignment, assignment_id)
    if assignment is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Assignment not found")
    _, scope_all = await get_author_permissions(db, current_user)
    if not scope_all:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Assigned access is restricted to full access authors")
    assignment.status = "inactive"
    await db.commit()
    return await _assignment_out(db, assignment)


@router.post("/{mission_id}/variants", response_model=MissionVariantAdminOut, status_code=status.HTTP_201_CREATED)
async def create_variant(mission_id: uuid.UUID, body: MissionVariantCreate, db: AsyncSession = Depends(get_db)):
    mission = await _get_mission_or_404(db, mission_id)
    config = _validated_variant_config(mission_kind=mission.kind, config=body.config)
    variant = MissionVariant(
        id=uuid.uuid4(), mission_id=mission.id, label=body.label, position=body.position,
        points=body.points, config=config,
    )
    db.add(variant)
    await db.commit()
    await db.refresh(variant)
    return MissionVariantAdminOut(
        id=variant.id, label=variant.label, position=variant.position, points=variant.points, config=variant.config,
    )


@router.patch("/{mission_id}/variants/{variant_id}", response_model=MissionVariantAdminOut)
async def update_variant(
    mission_id: uuid.UUID, variant_id: uuid.UUID, body: MissionVariantUpdate, db: AsyncSession = Depends(get_db),
):
    mission = await _get_mission_or_404(db, mission_id)
    variant = await db.get(MissionVariant, variant_id)
    if variant is None or variant.mission_id != mission.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Variant not found")
    updates = body.model_dump(exclude_unset=True)
    # D8 (Design v2) — grading criteria are frozen while a mission is
    # published. Editing a threshold on a live mission retroactively
    # changes what an already-graded attempt was measured against, which is
    # exactly the class of bug this port fixed once already for Madar's
    # component library (F2/F4). Explanatory *content* is a different thing
    # and stays editable — see `/missions/manager/{id}/content`.
    frozen = {"config", "points"} & set(updates)
    if frozen and mission.status == "published":
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail=f"{', '.join(sorted(frozen))} cannot change while this mission is published — "
                   f"move it back to draft first. Briefing and handbook content stays editable.",
        )
    if "config" in updates:
        updates["config"] = _validated_variant_config(mission_kind=mission.kind, config=updates["config"])
    for field, value in updates.items():
        setattr(variant, field, value)
    await db.commit()
    await db.refresh(variant)
    return MissionVariantAdminOut(
        id=variant.id, label=variant.label, position=variant.position, points=variant.points, config=variant.config,
    )


# ── review queue (submission kind) ──────────────────────────────────────

async def _attempt_admin_out(db: AsyncSession, attempt: MissionAttempt) -> MissionAttemptAdminOut:
    mission = await db.get(Mission, attempt.mission_id)
    variant = await db.get(MissionVariant, attempt.variant_id)
    student = await db.get(User, attempt.user_id) if attempt.user_id else None
    team = await db.get(Team, attempt.team_id) if attempt.team_id else None
    return MissionAttemptAdminOut(
        id=attempt.id, mission_id=attempt.mission_id, mission_title=mission.title if mission else "",
        variant_id=attempt.variant_id, variant_label=variant.label if variant else "",
        user_id=attempt.user_id, student_name=student.full_name if student else None,
        team_id=attempt.team_id, team_name=team.name if team else None,
        attempt_no=attempt.attempt_no, status=attempt.status,
        score=float(attempt.score) if attempt.score is not None else None, payload=attempt.payload or {},
        started_at=attempt.started_at, submitted_at=attempt.submitted_at, decided_at=attempt.decided_at,
    )


@router.get("/attempts/queue", response_model=list[MissionAttemptAdminOut])
async def review_queue(db: AsyncSession = Depends(get_db)):
    """Attempts awaiting a human decision — always `submitted` (a `quiz`
    attempt never lingers there, it self-decides on submit)."""
    attempts = (await db.execute(
        select(MissionAttempt).where(MissionAttempt.status == "submitted").order_by(MissionAttempt.submitted_at)
    )).scalars().all()
    return [await _attempt_admin_out(db, a) for a in attempts]


@router.post("/attempts/{attempt_id}/review", response_model=MissionAttemptAdminOut)
async def review_attempt(
    attempt_id: uuid.UUID, body: MissionAttemptReviewIn,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_lms_content),
):
    attempt = await db.get(MissionAttempt, attempt_id)
    if attempt is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attempt not found")
    reviewed = await review_submission_attempt(
        db, attempt=attempt, reviewer_id=current_user.id, passed=body.passed,
        score=body.score, review_comment=body.review_comment,
    )
    await db.commit()
    await db.refresh(reviewed)
    return await _attempt_admin_out(db, reviewed)


@router.post("/attempts/{attempt_id}/override", response_model=MissionAttemptAdminOut)
async def override_attempt(
    attempt_id: uuid.UUID, body: MissionAttemptOverrideIn,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_lms_content),
):
    """Ops-side mirror of `/missions/instructor/attempts/{id}/override` —
    force any attempt (any kind, any current status) to passed/failed. See
    `override_attempt_outcome`'s docstring for why this exists alongside
    `/review` above rather than replacing it."""
    if not body.reason.strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="A reason is required for a manual override")
    attempt = await db.get(MissionAttempt, attempt_id)
    if attempt is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attempt not found")
    decided = await override_attempt_outcome(
        db, attempt=attempt, passed=body.passed, reason=body.reason.strip(), decided_by=current_user.id,
    )
    await db.commit()
    await db.refresh(decided)
    return await _attempt_admin_out(db, decided)


@router.get("/attempts/{attempt_id}/design-detail", response_model=DesignStateOut)
async def attempt_design_detail(attempt_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: User = Depends(require_lms_content)):
    """Ops-side mirror of `/missions/instructor/attempts/{id}/design-detail`
    — see `design_state_out`'s docstring."""
    attempt = await db.get(MissionAttempt, attempt_id)
    if attempt is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attempt not found")
    design = (await db.execute(select(Design).where(Design.attempt_id == attempt.id))).scalars().first()
    if design is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This student hasn't started their design yet")
    return await design_state_out(db, attempt=attempt, design=design)


@router.get("/attempts/{attempt_id}/drone-detail", response_model=None)
async def admin_attempt_drone_detail(
    attempt_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: User = Depends(require_lms_content),
):
    from app.models.missions.drone import DroneBenchRun
    from app.routers.missions.drone import build_drone_state_out

    attempt = await db.get(MissionAttempt, attempt_id)
    if attempt is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attempt not found")
    run = (await db.execute(select(DroneBenchRun).where(DroneBenchRun.attempt_id == attempt.id))).scalars().first()
    if run is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This student hasn't started their drone bench yet")
    return await build_drone_state_out(db, attempt=attempt, run=run)


@router.get("/attempts/{attempt_id}/rocketlab-detail", response_model=None)
async def admin_attempt_rocketlab_detail(
    attempt_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: User = Depends(require_lms_content),
):
    from app.models.missions.rocketlab import RocketLabRun
    from app.routers.missions.rocketlab import build_rocketlab_state_out

    attempt = await db.get(MissionAttempt, attempt_id)
    if attempt is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attempt not found")
    run = (await db.execute(select(RocketLabRun).where(RocketLabRun.attempt_id == attempt.id))).scalars().first()
    if run is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This student hasn't started their RocketLab mission yet")
    return await build_rocketlab_state_out(db, attempt=attempt, run=run)


# ── cohort-scoped run assignment (2026-08-21, LMS Program redesign) ─────────

@router.post("/attempts/assign", response_model=MissionAttemptAdminOut, status_code=status.HTTP_201_CREATED)
async def assign_mission_attempt(
    body: MissionAttemptAssignIn, db: AsyncSession = Depends(get_db),
):
    """The one way a solo attempt gets a `cohort_id` now — student-started
    attempts (`POST /missions/{id}/attempts`) are always independent.
    Used directly for cohort-scoped missions with no full LMS Program
    (e.g. TDRA's reduced step selection), and internally by
    `services/lms/program.py::assign_lms_program` for a checklist's
    `mission_run` items. Idempotent: re-assigning the same student just
    resumes their existing in-progress run unless `force_new=True`."""
    if await db.get(User, body.user_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
    if await db.get(Mission, body.mission_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Mission not found")
    if await db.get(Cohort, body.cohort_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    attempt = await assign_mission_run(
        db, mission_id=body.mission_id, user_id=body.user_id, cohort_id=body.cohort_id,
        variant_id=body.variant_id, force_new=body.force_new,
    )
    await db.commit()
    await db.refresh(attempt)
    return await _attempt_admin_out(db, attempt)
