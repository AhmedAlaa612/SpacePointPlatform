"""RocketLab mission routes (`/missions/rocketlab/*`).

Registered BEFORE `student_router` in `routers/missions/__init__.py` so `/missions/rocketlab`
is never shadowed by `/missions/{mission_id}`.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_active_user
from app.db.session import get_db
from app.models.missions.mission import Mission, MissionAttempt, MissionVariant
from app.models.missions.rocketlab import RocketLabFlightRun, RocketLabRun
from app.models.user import User
from app.routers.missions.design import _own_attempt
from app.schemas.missions_rocketlab import (
    RocketLabBriefingOut,
    RocketLabFlightIn,
    RocketLabFlightOut,
    RocketLabPatchIn,
    RocketLabStateOut,
)
from app.services.lms.program import (
    program_assignment_id_for_attempt,
    team_final_locked_for_attempt,
    team_frozen_step_keys_for_attempt,
)
from app.services.missions.gating import gate_map_for_attempt, require_step_unlocked
from app.services.missions.step_registry import step_map_for_kind
from app.services.missions.step_selection import selected_steps_for_attempt
from app.services.missions.verifiers.rocketlab import (
    complete_rocketlab_mission,
    confirm_rocketlab_step,
    ensure_rocketlab_run,
    sync_and_evaluate_rocketlab_run,
)

router = APIRouter(prefix="/missions/rocketlab", tags=["missions-rocketlab"])


async def _own_rocket_attempt(db: AsyncSession, attempt_id: uuid.UUID, user: User) -> MissionAttempt:
    attempt = await _own_attempt(db, attempt_id, user)
    mission = await db.get(Mission, attempt.mission_id)
    if mission is None or mission.kind != "rocketlab":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attempt not found")
    return attempt


async def build_rocketlab_state_out(
    db: AsyncSession, *, attempt: MissionAttempt, run: RocketLabRun, viewer_user_id: uuid.UUID | None = None,
) -> RocketLabStateOut:
    runs = (
        await db.execute(
            select(RocketLabFlightRun)
            .where(RocketLabFlightRun.run_id == run.id)
            .order_by(RocketLabFlightRun.created_at.desc())
            .limit(60)
        )
    ).scalars().all()
    gates = await gate_map_for_attempt(db, attempt=attempt, mission_kind="rocketlab")
    included_set = await selected_steps_for_attempt(db, attempt=attempt, kind="rocketlab")
    included = {k: (k in included_set) for k in step_map_for_kind("rocketlab")}
    frozen = sorted(await team_frozen_step_keys_for_attempt(db, attempt_id=attempt.id))
    program_assignment_id = await program_assignment_id_for_attempt(
        db, attempt=attempt, user_id=viewer_user_id,
    )
    return RocketLabStateOut(
        id=run.id,
        attempt_id=attempt.id,
        mission_id=attempt.mission_id,
        variant_id=attempt.variant_id,
        attempt_status=attempt.status,
        rocket_class=run.rocket_class,
        rocket_name=run.rocket_name,
        active_step=run.active_step,
        design_state=run.design_state or {},
        substeps_done=run.substeps_done or {},
        steps_valid=run.steps_valid or {},
        confirmed_steps=list(run.confirmed_steps or []),
        points_earned=int(run.points_earned or 0),
        step_gates=gates,
        included_steps=included,
        frozen_steps=frozen,
        flight_runs=[
            RocketLabFlightOut(
                id=r.id,
                run_kind=r.run_kind,
                rocket_class=r.rocket_class,
                passed=r.passed,
                max_alt_m=r.max_alt_m,
                max_vel_ms=r.max_vel_ms,
                max_mach=r.max_mach,
                apogee_t_s=r.apogee_t_s,
                stability_cal=r.stability_cal,
                peak_thrust_n=r.peak_thrust_n,
                total_impulse_ns=r.total_impulse_ns,
                anomalies=r.anomalies or [],
                predictions=r.predictions or {},
                telemetry_summary=r.telemetry_summary or [],
                logged_by=r.logged_by,
                created_at=r.created_at,
            )
            for r in runs
        ],
        updated_at=run.updated_at,
        program_assignment_id=program_assignment_id,
    )


@router.get("/briefing/{mission_id}", response_model=RocketLabBriefingOut)
async def rocketlab_briefing(
    mission_id: uuid.UUID,
    variant_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    mission = await db.get(Mission, mission_id)
    if mission is None or mission.kind != "rocketlab":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Mission not found")
    variants = (
        await db.execute(select(MissionVariant).where(MissionVariant.mission_id == mission.id).order_by(MissionVariant.position))
    ).scalars().all()
    if not variants:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Mission has no configured variants")
    variant = next((v for v in variants if v.id == variant_id), variants[0])
    return RocketLabBriefingOut(
        mission_id=mission.id,
        mission_title=mission.title,
        mission_summary=mission.summary,
        variant_id=variant.id,
        variant_label=variant.label,
        points=variant.points,
        team_policy=mission.team_policy,
    )


@router.get("/attempts/{attempt_id}", response_model=RocketLabStateOut)
async def get_rocketlab_attempt_state(
    attempt_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    attempt = await _own_rocket_attempt(db, attempt_id, current)
    run = await ensure_rocketlab_run(db, attempt=attempt)
    await sync_and_evaluate_rocketlab_run(db, run=run)
    await db.commit()
    return await build_rocketlab_state_out(db, attempt=attempt, run=run, viewer_user_id=current.id)


@router.patch("/attempts/{attempt_id}", response_model=RocketLabStateOut)
async def patch_rocketlab_attempt_state(
    attempt_id: uuid.UUID,
    body: RocketLabPatchIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    attempt = await _own_rocket_attempt(db, attempt_id, current)
    if attempt.status != "in_progress":
        raise HTTPException(status.HTTP_409_CONFLICT, detail=f"Attempt is '{attempt.status}', not 'in_progress'")
    if await team_final_locked_for_attempt(db, attempt_id=attempt.id):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Your team's final submission is locked")

    if body.active_step is not None:
        await require_step_unlocked(db, attempt=attempt, step_key=body.active_step)

    run = await ensure_rocketlab_run(db, attempt=attempt)
    if body.rocket_class is not None:
        run.rocket_class = body.rocket_class
    if body.rocket_name is not None and body.rocket_name.strip():
        run.rocket_name = body.rocket_name.strip()
    if body.active_step is not None:
        run.active_step = body.active_step
    if body.points_earned is not None:
        run.points_earned = max(int(run.points_earned or 0), int(body.points_earned))
    if body.design_state is not None:
        run.design_state = {**(run.design_state or {}), **body.design_state}
    run.updated_by = current.id
    await sync_and_evaluate_rocketlab_run(db, run=run)
    await db.commit()
    return await build_rocketlab_state_out(db, attempt=attempt, run=run, viewer_user_id=current.id)


@router.post("/attempts/{attempt_id}/flights", response_model=RocketLabStateOut, status_code=status.HTTP_201_CREATED)
async def log_rocketlab_flight(
    attempt_id: uuid.UUID,
    body: RocketLabFlightIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    attempt = await _own_rocket_attempt(db, attempt_id, current)
    if attempt.status != "in_progress":
        raise HTTPException(status.HTTP_409_CONFLICT, detail=f"Attempt is '{attempt.status}', not 'in_progress'")
    if await team_final_locked_for_attempt(db, attempt_id=attempt.id):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Your team's final submission is locked")

    gate_step = "r2s" if body.run_kind in ("r2s_cold", "r2s_hot") else (
        "propulsion_lab" if body.run_kind == "propulsion_sim" else "flight_campaign"
    )
    await require_step_unlocked(db, attempt=attempt, step_key=gate_step)

    run = await ensure_rocketlab_run(db, attempt=attempt)
    trimmed_telemetry = (body.telemetry_summary or [])[:200]
    row = RocketLabFlightRun(
        id=uuid.uuid4(),
        run_id=run.id,
        run_kind=body.run_kind,
        rocket_class=body.rocket_class,
        passed=body.passed,
        max_alt_m=body.max_alt_m,
        max_vel_ms=body.max_vel_ms,
        max_mach=body.max_mach,
        apogee_t_s=body.apogee_t_s,
        stability_cal=body.stability_cal,
        peak_thrust_n=body.peak_thrust_n,
        total_impulse_ns=body.total_impulse_ns,
        anomalies=body.anomalies or [],
        predictions=body.predictions or {},
        telemetry_summary=trimmed_telemetry,
        logged_by=current.id,
    )
    db.add(row)
    await db.flush()
    if body.passed:
        run.points_earned = int(run.points_earned or 0) + 50
    run.updated_by = current.id
    await sync_and_evaluate_rocketlab_run(db, run=run)
    await db.commit()
    return await build_rocketlab_state_out(db, attempt=attempt, run=run, viewer_user_id=current.id)


@router.post("/attempts/{attempt_id}/steps/{step_key}/confirm", response_model=RocketLabStateOut)
async def confirm_rocketlab_step_endpoint(
    attempt_id: uuid.UUID,
    step_key: str,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    if step_key not in step_map_for_kind("rocketlab"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Unknown RocketLab step")
    attempt = await _own_rocket_attempt(db, attempt_id, current)
    run = await confirm_rocketlab_step(db, attempt=attempt, step_key=step_key)
    await db.commit()
    return await build_rocketlab_state_out(db, attempt=attempt, run=run, viewer_user_id=current.id)


@router.post("/attempts/{attempt_id}/complete", response_model=RocketLabStateOut)
async def complete_rocketlab_mission_endpoint(
    attempt_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    attempt = await _own_rocket_attempt(db, attempt_id, current)
    decided, run = await complete_rocketlab_mission(db, attempt=attempt)
    await db.commit()
    return await build_rocketlab_state_out(db, attempt=decided, run=run)
