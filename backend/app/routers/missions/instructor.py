"""Cohort-scoped instructor Missions surface (2026-08-17) —
`/missions/instructor/*`.

`instructor` gets a brand-new access path here — not an extension of
`/missions/admin`, which stays gated to operations/facilitator/admin
exactly as before. Cohort scoping is per-route, via
`services/missions/cohort_access.py::require_cohort_access` — staff bypass
it entirely (any cohort), an instructor is restricted to cohorts where
they hold a `SessionInstructor` row on one of that cohort's sessions.

Registered before `student_router` in `routers/missions/__init__.py` — the
same static-path-before-dynamic-`/missions/{mission_id}` reasoning
`/missions/manager` etc. already follow.
"""

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_active_user, require_instructor_missions
from app.db.session import get_db
from app.models.missions.design import Design
from app.models.missions.drone import DroneBenchRun
from app.models.missions.mission import Mission, MissionAttempt, MissionVariant
from app.models.missions.step_selection import MissionStepSelection
from app.models.team import Team
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.user import User
from app.schemas.lms_progress_grid import ProgressGridOut
from app.schemas.missions_admin import MissionAttemptAdminOut, MissionAttemptOverrideIn, MissionAttemptReviewIn
from app.schemas.missions_design import DesignStateOut
from app.schemas.missions_instructor import (
    DesignStepSelectionOut, DesignStepSelectionsOut, DesignStepSelectionUpdateIn,
    InstructorCohortOut, MissionStepGateOut, MissionStepGateUpdateIn, MissionSubStepMetaOut,
)
from app.services.lms.admin_progress import DOWNLINK_STEP_DEPS, cohort_progress_grid
from app.services.missions.cohort_access import instructor_cohort_ids, require_cohort_access
from app.services.missions.gating import set_step_gate, step_gates_for_mission
from app.services.missions.step_registry import (
    MULTI_STEP_KINDS, gateable_steps_for_kind, selectable_prereqs_for_kind, steps_for_kind,
)
from app.services.missions.step_selection import clear_selected_steps, selected_steps_for_cohort_mission, set_selected_steps
from app.routers.missions.design import design_state_out
from app.services.missions.attempts import override_attempt_outcome
from app.services.missions.verifiers.submission import review_submission_attempt

router = APIRouter(
    prefix="/missions/instructor", tags=["missions-instructor"],
    dependencies=[Depends(require_instructor_missions)],
)


@router.get("/cohorts", response_model=list[InstructorCohortOut])
async def my_cohorts(db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user)):
    """Cohorts this instructor may act on — every cohort, for staff."""
    allowed = await instructor_cohort_ids(db, user=current)
    query = (
        select(Cohort)
        .join(Program, Program.id == Cohort.program_id)
        .where(
            Cohort.status != "draft",
            ~Cohort.name.ilike("[Template]%"),
            func.lower(func.trim(Cohort.name)) != "template",
        )
        .order_by(Cohort.name)
    )
    if allowed is not None:
        if not allowed:
            return []
        query = query.where(Cohort.id.in_(allowed))
    rows = (await db.execute(query.add_columns(Program.name))).all()
    return [
        InstructorCohortOut(
            id=cohort.id, name=cohort.name, program_id=cohort.program_id,
            program_name=program_name, status=cohort.status,
        )
        for cohort, program_name in rows
    ]


@router.get("/cohorts/{cohort_id}/progress", response_model=ProgressGridOut)
async def cohort_progress(
    cohort_id: uuid.UUID, db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    await require_cohort_access(db, cohort_id=cohort_id, user=current)
    grid = await cohort_progress_grid(db, cohort_id=cohort_id)
    if grid is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    return grid


async def _require_multi_step_mission(db: AsyncSession, mission_id: uuid.UUID) -> Mission:
    """Steps/gates (`MissionStepSelection`/`MissionStepGate`) apply to multi-step
    missions (`design`, `rocketlab`, `drone`) and resolve their step catalog
    from `step_registry.py`."""
    mission = await db.get(Mission, mission_id)
    if mission is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Mission not found")
    if mission.kind not in MULTI_STEP_KINDS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Step gating only applies to multi-step missions")
    return mission


@router.get("/cohorts/{cohort_id}/missions/{mission_id}/gates", response_model=list[MissionStepGateOut])
async def get_step_gates(
    cohort_id: uuid.UUID, mission_id: uuid.UUID,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    await require_cohort_access(db, cohort_id=cohort_id, user=current)
    mission = await _require_multi_step_mission(db, mission_id)
    gates = await step_gates_for_mission(db, cohort_id=cohort_id, mission_id=mission_id)
    out = []
    for key, label in gateable_steps_for_kind(mission.kind):
        gate = gates.get(key)
        updated_by_name = None
        if gate is not None and gate.updated_by is not None:
            editor = await db.get(User, gate.updated_by)
            updated_by_name = editor.full_name if editor else None
        out.append(MissionStepGateOut(
            step_key=key, label=label,
            is_unlocked=gate.is_unlocked if gate is not None else False,
            updated_at=gate.updated_at if gate is not None else None,
            updated_by_name=updated_by_name,
        ))
    return out


@router.put("/cohorts/{cohort_id}/missions/{mission_id}/gates/{step_key}", response_model=MissionStepGateOut)
async def put_step_gate(
    cohort_id: uuid.UUID, mission_id: uuid.UUID, step_key: str, body: MissionStepGateUpdateIn,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    await require_cohort_access(db, cohort_id=cohort_id, user=current)
    mission = await _require_multi_step_mission(db, mission_id)
    labels_by_key = dict(gateable_steps_for_kind(mission.kind))
    if step_key not in labels_by_key:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Unknown step")
    gate = await set_step_gate(
        db, cohort_id=cohort_id, mission_id=mission_id, step_key=step_key,
        is_unlocked=body.is_unlocked, updated_by=current.id,
    )
    await db.commit()
    label = labels_by_key[step_key]
    return MissionStepGateOut(
        step_key=step_key, label=label, is_unlocked=gate.is_unlocked,
        updated_at=gate.updated_at, updated_by_name=current.full_name,
    )


def _step_selections_out(kind: str, included: set[str], *, is_default: bool) -> DesignStepSelectionsOut:
    prereqs_map = selectable_prereqs_for_kind(kind)
    steps = []
    for sdef in steps_for_kind(kind):
        if kind == "design" and not sdef.gateable:
            continue
        if sdef.key == "downlink":
            continue
        steps.append(
            DesignStepSelectionOut(
                step_key=sdef.key,
                label=sdef.label,
                included=(sdef.key in included),
                prereqs=list(prereqs_map.get(sdef.key, ())),
                substeps=[
                    MissionSubStepMetaOut(key=sub.key, label=sub.label, optional=sub.optional)
                    for sub in sdef.substeps
                ],
            )
        )
    if kind == "design":
        return DesignStepSelectionsOut(
            is_default=is_default, mission_kind=kind, steps=steps,
            downlink_deps=sorted(DOWNLINK_STEP_DEPS), downlink_included=DOWNLINK_STEP_DEPS <= included,
        )
    return DesignStepSelectionsOut(
        is_default=is_default, mission_kind=kind, steps=steps,
        downlink_deps=[], downlink_included=False,
    )


@router.get("/cohorts/{cohort_id}/missions/{mission_id}/steps", response_model=DesignStepSelectionsOut)
async def get_step_selection(
    cohort_id: uuid.UUID, mission_id: uuid.UUID,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    await require_cohort_access(db, cohort_id=cohort_id, user=current)
    mission = await _require_multi_step_mission(db, mission_id)
    has_rows = (await db.execute(
        select(MissionStepSelection.step_key).where(
            MissionStepSelection.cohort_id == cohort_id, MissionStepSelection.mission_id == mission_id,
        ).limit(1)
    )).scalar_one_or_none() is not None
    included = await selected_steps_for_cohort_mission(
        db, cohort_id=cohort_id, mission_id=mission_id, kind=mission.kind,
    )
    return _step_selections_out(mission.kind, included, is_default=not has_rows)


@router.put("/cohorts/{cohort_id}/missions/{mission_id}/steps", response_model=DesignStepSelectionsOut)
async def put_step_selection(
    cohort_id: uuid.UUID, mission_id: uuid.UUID, body: DesignStepSelectionUpdateIn,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    await require_cohort_access(db, cohort_id=cohort_id, user=current)
    mission = await _require_multi_step_mission(db, mission_id)
    included = await set_selected_steps(
        db, cohort_id=cohort_id, mission_id=mission_id, step_keys=body.step_keys,
        created_by=current.id, kind=mission.kind,
    )
    await db.commit()
    return _step_selections_out(mission.kind, included, is_default=False)


@router.delete("/cohorts/{cohort_id}/missions/{mission_id}/steps", response_model=DesignStepSelectionsOut)
async def delete_step_selection(
    cohort_id: uuid.UUID, mission_id: uuid.UUID,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    await require_cohort_access(db, cohort_id=cohort_id, user=current)
    mission = await _require_multi_step_mission(db, mission_id)
    await clear_selected_steps(db, cohort_id=cohort_id, mission_id=mission_id)
    await db.commit()
    included = await selected_steps_for_cohort_mission(
        db, cohort_id=cohort_id, mission_id=mission_id, kind=mission.kind,
    )
    return _step_selections_out(mission.kind, included, is_default=True)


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


@router.get("/cohorts/{cohort_id}/missions/{mission_id}/queue", response_model=list[MissionAttemptAdminOut])
async def cohort_review_queue(
    cohort_id: uuid.UUID, mission_id: uuid.UUID,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    await require_cohort_access(db, cohort_id=cohort_id, user=current)
    if await db.get(Mission, mission_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Mission not found")
    attempts = (await db.execute(
        select(MissionAttempt).where(
            MissionAttempt.mission_id == mission_id, MissionAttempt.cohort_id == cohort_id,
            MissionAttempt.status == "submitted",
        ).order_by(MissionAttempt.submitted_at)
    )).scalars().all()
    return [await _attempt_admin_out(db, a) for a in attempts]


async def _require_attempt_access(db: AsyncSession, *, attempt: MissionAttempt, current: User) -> None:
    """Shared by review/override below: cohort-scoped for an instructor,
    unconditional for staff — but an attempt with no `cohort_id` at all
    (a solo/self-service run) has no cohort to scope against, so it's
    staff-only, checked directly rather than via `require_cohort_access`."""
    if attempt.cohort_id is None:
        roles = current.role_values
        if "admin" not in roles and not ({"operations", "facilitator"} & set(roles)):
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attempt not found")
    else:
        await require_cohort_access(db, cohort_id=attempt.cohort_id, user=current)


@router.post("/attempts/{attempt_id}/review", response_model=MissionAttemptAdminOut)
async def instructor_review_attempt(
    attempt_id: uuid.UUID, body: MissionAttemptReviewIn,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    attempt = await db.get(MissionAttempt, attempt_id)
    if attempt is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attempt not found")
    await _require_attempt_access(db, attempt=attempt, current=current)
    reviewed = await review_submission_attempt(
        db, attempt=attempt, reviewer_id=current.id, passed=body.passed,
        score=body.score, review_comment=body.review_comment,
    )
    await db.commit()
    await db.refresh(reviewed)
    return await _attempt_admin_out(db, reviewed)


@router.post("/attempts/{attempt_id}/override", response_model=MissionAttemptAdminOut)
async def instructor_override_attempt(
    attempt_id: uuid.UUID, body: MissionAttemptOverrideIn,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    """Force any attempt — any kind, any current status — to passed/failed.
    See `override_attempt_outcome`'s docstring for why this exists
    alongside `/review` above rather than replacing it."""
    if not body.reason.strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="A reason is required for a manual override")
    attempt = await db.get(MissionAttempt, attempt_id)
    if attempt is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attempt not found")
    await _require_attempt_access(db, attempt=attempt, current=current)
    decided = await override_attempt_outcome(
        db, attempt=attempt, passed=body.passed, reason=body.reason.strip(), decided_by=current.id,
    )
    await db.commit()
    await db.refresh(decided)
    return await _attempt_admin_out(db, decided)


@router.get("/attempts/{attempt_id}/design-detail", response_model=DesignStateOut)
async def attempt_design_detail(
    attempt_id: uuid.UUID, db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    """The real "what did they name it and what did they pick" detail
    (operator ask, 2026-08-22) — the same full wizard state
    `design_state_out` already builds for the student's own view, just
    keyed off any attempt instead of the caller's own. Read-only: unlike
    the student-facing routes, this never creates a `Design` row — a
    student who hasn't started designing yet just has nothing to show."""
    attempt = await db.get(MissionAttempt, attempt_id)
    if attempt is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attempt not found")
    await _require_attempt_access(db, attempt=attempt, current=current)
    design = (await db.execute(select(Design).where(Design.attempt_id == attempt.id))).scalars().first()
    if design is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This student hasn't started their design yet")
    return await design_state_out(db, attempt=attempt, design=design)


@router.get("/attempts/{attempt_id}/drone-detail", response_model=None)
async def attempt_drone_detail(
    attempt_id: uuid.UUID, db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    """Read-only Drone Bench run inspector for ops/instructors."""
    from app.routers.missions.drone import build_drone_state_out

    attempt = await db.get(MissionAttempt, attempt_id)
    if attempt is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attempt not found")
    await _require_attempt_access(db, attempt=attempt, current=current)
    run = (await db.execute(select(DroneBenchRun).where(DroneBenchRun.attempt_id == attempt.id))).scalars().first()
    if run is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This student hasn't started their drone bench yet")
    return await build_drone_state_out(db, attempt=attempt, run=run)


@router.get("/attempts/{attempt_id}/rocketlab-detail", response_model=None)
async def attempt_rocketlab_detail(
    attempt_id: uuid.UUID, db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    """Read-only RocketLab run inspector for ops/instructors."""
    from app.models.missions.rocketlab import RocketLabRun
    from app.routers.missions.rocketlab import build_rocketlab_state_out

    attempt = await db.get(MissionAttempt, attempt_id)
    if attempt is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attempt not found")
    await _require_attempt_access(db, attempt=attempt, current=current)
    run = (await db.execute(select(RocketLabRun).where(RocketLabRun.attempt_id == attempt.id))).scalars().first()
    if run is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This student hasn't started their RocketLab mission yet")
    return await build_rocketlab_state_out(db, attempt=attempt, run=run)
