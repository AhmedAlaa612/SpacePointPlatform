"""Drone Bench mission routes (`/missions/drone/*`).

Registered BEFORE `student_router` in `routers/missions/__init__.py` so `/missions/drone`
is never swallowed by `/missions/{mission_id}`.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_active_user
from app.db.session import get_db
from app.models.missions.drone import DroneBenchRun, DroneFlightLog
from app.models.missions.mission import Mission, MissionAttempt, MissionVariant
from app.models.user import User
from app.routers.missions.design import _own_attempt
from app.schemas.missions_drone import (
    DroneBriefingOut,
    DroneFlightLogIn,
    DroneFlightLogOut,
    DroneRunPatchIn,
    DroneRunStateOut,
)
from app.services.lms.program import (
    program_assignment_id_for_attempt,
    team_final_locked_for_attempt,
    team_frozen_step_keys_for_attempt,
)
from app.services.missions.gating import gate_map_for_attempt, require_step_unlocked
from app.services.missions.step_registry import step_map_for_kind
from app.services.missions.step_selection import selected_steps_for_attempt
from app.services.missions.verifiers.drone import (
    complete_drone_mission,
    confirm_drone_step,
    ensure_drone_run,
    sync_and_evaluate_drone_run,
)

router = APIRouter(prefix="/missions/drone", tags=["missions-drone"])


async def _own_drone_attempt(db: AsyncSession, attempt_id: uuid.UUID, user: User) -> MissionAttempt:
    attempt = await _own_attempt(db, attempt_id, user)
    mission = await db.get(Mission, attempt.mission_id)
    if mission is None or mission.kind != "drone":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attempt not found")
    return attempt


async def build_drone_state_out(
    db: AsyncSession, *, attempt: MissionAttempt, run: DroneBenchRun, viewer_user_id: uuid.UUID | None = None,
) -> DroneRunStateOut:
    logs = (
        await db.execute(
            select(DroneFlightLog).where(DroneFlightLog.run_id == run.id).order_by(DroneFlightLog.created_at.desc()).limit(60)
        )
    ).scalars().all()
    gates = await gate_map_for_attempt(db, attempt=attempt, mission_kind="drone")
    included_set = await selected_steps_for_attempt(db, attempt=attempt, kind="drone")
    included = {k: (k in included_set) for k in step_map_for_kind("drone")}
    frozen = sorted(await team_frozen_step_keys_for_attempt(db, attempt_id=attempt.id))
    program_assignment_id = await program_assignment_id_for_attempt(
        db, attempt=attempt, user_id=viewer_user_id,
    )
    return DroneRunStateOut(
        id=run.id,
        attempt_id=attempt.id,
        cohort_id=attempt.cohort_id,
        mission_id=attempt.mission_id,
        variant_id=attempt.variant_id,
        attempt_status=attempt.status,
        active_kit=run.active_kit,
        bench_name=run.bench_name,
        active_step=run.active_step,
        state=run.state or {},
        substeps_done=run.substeps_done or {},
        steps_valid=run.steps_valid or {},
        confirmed_steps=list(run.confirmed_steps or []),
        pcb_waived=bool(run.pcb_waived),
        points_earned=int(run.points_earned or 0),
        step_gates=gates,
        included_steps=included,
        frozen_steps=frozen,
        flight_logs=[
            DroneFlightLogOut(
                id=l.id,
                mission_id_key=l.mission_id_key,
                kit=l.kit,
                passed=l.passed,
                score=l.score,
                duration_s=l.duration_s,
                metrics=l.metrics or {},
                telemetry_summary=l.telemetry_summary or [],
                logged_by=l.logged_by,
                created_at=l.created_at,
            )
            for l in logs
        ],
        updated_at=run.updated_at,
        program_assignment_id=program_assignment_id,
    )


@router.get("/briefing/{mission_id}", response_model=DroneBriefingOut)
async def drone_briefing(
    mission_id: uuid.UUID,
    variant_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    mission = await db.get(Mission, mission_id)
    if mission is None or mission.kind != "drone":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Mission not found")
    variants = (
        await db.execute(select(MissionVariant).where(MissionVariant.mission_id == mission.id).order_by(MissionVariant.position))
    ).scalars().all()
    if not variants:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Mission has no configured variants")
    variant = next((v for v in variants if v.id == variant_id), variants[0])
    return DroneBriefingOut(
        mission_id=mission.id,
        mission_title=mission.title,
        mission_summary=mission.summary,
        variant_id=variant.id,
        variant_label=variant.label,
        points=variant.points,
        team_policy=mission.team_policy,
    )


@router.get("/attempts/{attempt_id}", response_model=DroneRunStateOut)
async def get_drone_attempt_state(
    attempt_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    attempt = await _own_drone_attempt(db, attempt_id, current)
    run = await ensure_drone_run(db, attempt=attempt)
    await sync_and_evaluate_drone_run(db, run=run)
    await db.commit()
    return await build_drone_state_out(db, attempt=attempt, run=run, viewer_user_id=current.id)


@router.patch("/attempts/{attempt_id}", response_model=DroneRunStateOut)
async def patch_drone_attempt_state(
    attempt_id: uuid.UUID,
    body: DroneRunPatchIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    attempt = await _own_drone_attempt(db, attempt_id, current)
    if attempt.status != "in_progress":
        raise HTTPException(status.HTTP_409_CONFLICT, detail=f"Attempt is '{attempt.status}', not 'in_progress'")
    if await team_final_locked_for_attempt(db, attempt_id=attempt.id):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Your team's final submission is locked")

    if body.active_step is not None:
        await require_step_unlocked(db, attempt=attempt, step_key=body.active_step)

    run = await ensure_drone_run(db, attempt=attempt)
    if body.active_kit is not None:
        run.active_kit = body.active_kit
    if body.bench_name is not None and body.bench_name.strip():
        run.bench_name = body.bench_name.strip()
    if body.active_step is not None:
        run.active_step = body.active_step
    if body.pcb_waived is not None:
        run.pcb_waived = body.pcb_waived
    if body.points_earned is not None:
        run.points_earned = max(int(run.points_earned or 0), int(body.points_earned))
    if body.state is not None:
        prev_state = run.state or {}
        prev_flights = dict(prev_state.get("flights") or {})
        incoming_flights = dict(body.state.get("flights") or {})
        merged_flights = {**incoming_flights}
        for fk, fval in prev_flights.items():
            inc = merged_flights.get(fk)
            if isinstance(fval, dict) and isinstance(inc, dict):
                merged_flights[fk] = {
                    **inc,
                    **fval,
                    "passed": bool(fval.get("passed") or inc.get("passed")),
                    "best_score": max(int(fval.get("best_score") or 0), int(inc.get("best_score") or 0)),
                    "attempts": max(int(fval.get("attempts") or 0), int(inc.get("attempts") or 0)),
                }
            elif fk not in merged_flights:
                merged_flights[fk] = fval
        merged = {**prev_state, **body.state, "flights": merged_flights}
        run.state = merged
    run.updated_by = current.id
    await sync_and_evaluate_drone_run(db, run=run)
    await db.commit()
    return await build_drone_state_out(db, attempt=attempt, run=run, viewer_user_id=current.id)


@router.post("/attempts/{attempt_id}/flights", response_model=DroneRunStateOut, status_code=status.HTTP_201_CREATED)
async def log_drone_flight(
    attempt_id: uuid.UUID,
    body: DroneFlightLogIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    attempt = await _own_drone_attempt(db, attempt_id, current)
    if attempt.status != "in_progress":
        raise HTTPException(status.HTTP_409_CONFLICT, detail=f"Attempt is '{attempt.status}', not 'in_progress'")
    if await team_final_locked_for_attempt(db, attempt_id=attempt.id):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Your team's final submission is locked")
    await require_step_unlocked(db, attempt=attempt, step_key="flight_lab")

    run = await ensure_drone_run(db, attempt=attempt)
    trimmed_telemetry = (body.telemetry_summary or [])[:200]
    log = DroneFlightLog(
        id=uuid.uuid4(),
        run_id=run.id,
        mission_id_key=body.mission_id_key,
        kit=body.kit,
        passed=body.passed,
        score=body.score,
        duration_s=body.duration_s,
        metrics=body.metrics or {},
        telemetry_summary=trimmed_telemetry,
        logged_by=current.id,
    )
    db.add(log)
    await db.flush()
    flights = dict((run.state or {}).get("flights") or {})
    prev = flights.get(body.mission_id_key) or {}
    prev_best = int(prev.get("best_score") or 0)
    score_val = max(0, int(body.score))
    if score_val > prev_best:
        run.points_earned = int(run.points_earned or 0) + (score_val - prev_best)
    flights[body.mission_id_key] = {
        "passed": bool(prev.get("passed") or body.passed or body.mission_id_key in ("free", "soccer_mp")),
        "best_score": max(prev_best, score_val),
        "attempts": int(prev.get("attempts") or 0) + 1,
    }
    run.state = {**(run.state or {}), "flights": flights}
    run.updated_by = current.id
    await sync_and_evaluate_drone_run(db, run=run)
    await db.commit()
    return await build_drone_state_out(db, attempt=attempt, run=run, viewer_user_id=current.id)


@router.post("/attempts/{attempt_id}/steps/{step_key}/confirm", response_model=DroneRunStateOut)
async def confirm_drone_step_endpoint(
    attempt_id: uuid.UUID,
    step_key: str,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    if step_key not in step_map_for_kind("drone"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Unknown Drone Bench step")
    attempt = await _own_drone_attempt(db, attempt_id, current)
    run = await confirm_drone_step(db, attempt=attempt, step_key=step_key)
    await db.commit()
    return await build_drone_state_out(db, attempt=attempt, run=run, viewer_user_id=current.id)


@router.post("/attempts/{attempt_id}/complete", response_model=DroneRunStateOut)
async def complete_drone_mission_endpoint(
    attempt_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    attempt = await _own_drone_attempt(db, attempt_id, current)
    decided, run = await complete_drone_mission(db, attempt=attempt)
    await db.commit()
    return await build_drone_state_out(db, attempt=decided, run=run, viewer_user_id=current.id)
