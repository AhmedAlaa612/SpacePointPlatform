"""RocketLab (`kind = "rocketlab"`) verifier & dashboard evaluator."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.missions.mission import MissionAttempt, MissionVariant
from app.models.missions.rocketlab import RocketLabFlightRun, RocketLabRun
from app.services.lms.program import team_final_locked_for_attempt, team_frozen_step_keys_for_attempt
from app.services.missions.attempts import decide_attempt
from app.services.missions.gating import require_step_unlocked
from app.services.missions.step_registry import analytics_steps_for_kind
from app.services.missions.step_selection import selected_steps_for_attempt


async def ensure_rocketlab_run(db: AsyncSession, *, attempt: MissionAttempt) -> RocketLabRun:
    run = (
        await db.execute(select(RocketLabRun).where(RocketLabRun.attempt_id == attempt.id))
    ).scalars().first()
    if run is not None:
        return run
    run = RocketLabRun(
        id=uuid.uuid4(),
        attempt_id=attempt.id,
        cohort_id=attempt.cohort_id,
        rocket_class="water",
        rocket_name="SpacePoint Rocket",
        active_step="basics",
        design_state={
            "basics": {"completed": {}, "quiz": {}},
            "dynamics": {"completed": {}},
            "propulsion_lab": {"completed": {}},
            "engines_vehicles": {"completed": {}},
            "vehicle_design": {"completed": {}, "design": None},
            "flight_campaign": {"completed": {}, "predictions": {}, "diagnoses": {}, "improve_count": 0, "report": ""},
            "r2s": {"completed": {}},
            "read_chapters": [],
        },
        substeps_done={},
        steps_valid={},
        confirmed_steps=[],
        points_earned=0,
    )
    db.add(run)
    await db.flush()
    return run


def evaluate_rocketlab_state(
    design_state: dict[str, Any] | None,
    *,
    flight_runs: list[RocketLabFlightRun] | None = None,
) -> tuple[dict[str, dict[str, bool]], dict[str, bool]]:
    """Compute canonical 7-step & sub-step completion from persisted RocketLab state."""
    ds = design_state or {}
    runs = flight_runs or []
    run_kinds = {r.run_kind for r in runs}
    has_campaign_flight = any(r.run_kind == "flight_campaign" for r in runs)
    has_cold_flow = any(r.run_kind == "r2s_cold" for r in runs)
    has_hot_fire = any(r.run_kind == "r2s_hot" for r in runs)

    def _map(step_key: str, keys: tuple[str, ...], overrides: dict[str, bool] | None = None) -> dict[str, bool]:
        sec = (ds.get(step_key) or {}).get("completed") or {}
        ov = overrides or {}
        return {k: bool(ov.get(k) or sec.get(k)) for k in keys}

    substeps_done = {
        "basics": _map("basics", ("forces", "thrust", "rocketeq", "phases", "stability", "recovery")),
        "dynamics": _map("dynamics", ("powered", "coast", "apogee", "descent")),
        "propulsion_lab": _map(
            "propulsion_lab",
            ("select_vehicle", "select_propulsion", "configure", "predict", "simulate", "compare", "optimize"),
            overrides={"simulate": "propulsion_sim" in run_kinds},
        ),
        "engines_vehicles": _map(
            "engines_vehicles",
            ("engines", "vehicles", "compare", "exercises"),
            overrides={"exercises": "orbit" in run_kinds},
        ),
        "vehicle_design": _map(
            "vehicle_design",
            ("plan", "vehicle", "propulsion", "configure", "simulate", "avionics"),
        ),
        "flight_campaign": _map(
            "flight_campaign",
            ("predict", "fly", "analyze", "diagnose", "improve", "communicate"),
            overrides={"fly": has_campaign_flight},
        ),
        "r2s": _map(
            "r2s",
            ("brief", "design", "pid", "safety", "cold", "hot", "analyse", "report"),
            overrides={"cold": has_cold_flow, "hot": has_hot_fire},
        ),
    }

    defs = analytics_steps_for_kind("rocketlab")
    steps_valid: dict[str, bool] = {}
    for sdef in defs:
        subs = substeps_done.get(sdef.key, {})
        req_subs = [sub for sub in sdef.substeps if not sub.optional]
        steps_valid[sdef.key] = all(subs.get(sub.key, False) for sub in req_subs) if req_subs else False

    return substeps_done, steps_valid


def summarize_rocketlab_run(run: RocketLabRun | None, *, attempt: MissionAttempt) -> dict[str, Any]:
    """Summary shape consumed by `step_runtime.compute_attempt_runtime_map`."""
    if run is None:
        return {"steps": {}, "substeps": {}, "confirmed": set()}
    substeps = run.substeps_done or {}
    valid = run.steps_valid or {}
    confirmed = set(run.confirmed_steps or [])
    steps = {
        key: bool(valid.get(key) and key in confirmed)
        for key in (
            "basics",
            "dynamics",
            "propulsion_lab",
            "engines_vehicles",
            "vehicle_design",
            "flight_campaign",
            "r2s",
        )
    }
    return {
        "steps": steps,
        "substeps": substeps,
        "confirmed": confirmed,
    }


async def sync_and_evaluate_rocketlab_run(db: AsyncSession, *, run: RocketLabRun) -> RocketLabRun:
    runs = (
        await db.execute(
            select(RocketLabFlightRun)
            .where(RocketLabFlightRun.run_id == run.id)
            .order_by(RocketLabFlightRun.created_at.desc())
        )
    ).scalars().all()
    substeps, valid = evaluate_rocketlab_state(run.design_state, flight_runs=list(runs))
    run.substeps_done = substeps
    run.steps_valid = valid
    await db.flush()
    return run


async def confirm_rocketlab_step(
    db: AsyncSession, *, attempt: MissionAttempt, step_key: str,
) -> RocketLabRun:
    if attempt.status != "in_progress":
        raise HTTPException(409, detail=f"Attempt is '{attempt.status}', not 'in_progress'")
    if await team_final_locked_for_attempt(db, attempt_id=attempt.id):
        raise HTTPException(409, detail="Your team's final submission is locked")
    frozen = await team_frozen_step_keys_for_attempt(db, attempt_id=attempt.id)
    if step_key in frozen:
        raise HTTPException(409, detail=f"Step '{step_key}' is frozen by a locked checkpoint")
    await require_step_unlocked(db, attempt=attempt, step_key=step_key)

    run = await ensure_rocketlab_run(db, attempt=attempt)
    await sync_and_evaluate_rocketlab_run(db, run=run)
    if not (run.steps_valid or {}).get(step_key):
        raise HTTPException(400, detail=f"Complete all required sub-steps in '{step_key}' first")

    confirmed = list(run.confirmed_steps or [])
    if step_key not in confirmed:
        confirmed.append(step_key)
        run.confirmed_steps = confirmed
    await db.flush()
    return run


async def complete_rocketlab_mission(db: AsyncSession, *, attempt: MissionAttempt) -> tuple[MissionAttempt, RocketLabRun]:
    if attempt.status != "in_progress":
        raise HTTPException(409, detail=f"Attempt is '{attempt.status}', not 'in_progress'")
    if await team_final_locked_for_attempt(db, attempt_id=attempt.id):
        raise HTTPException(409, detail="Your team's final submission is locked")

    run = await ensure_rocketlab_run(db, attempt=attempt)
    await sync_and_evaluate_rocketlab_run(db, run=run)
    included = await selected_steps_for_attempt(db, attempt=attempt, kind="rocketlab")
    missing = [
        key for key in sorted(included)
        if not ((run.steps_valid or {}).get(key) and key in (run.confirmed_steps or []))
    ]
    if missing:
        raise HTTPException(400, detail=f"Complete and confirm required steps first: {', '.join(missing)}")

    variant = await db.get(MissionVariant, attempt.variant_id)
    score = float(variant.points) if variant else 100.0
    decided = await decide_attempt(db, attempt=attempt, passed=True, score=score)
    return decided, run
