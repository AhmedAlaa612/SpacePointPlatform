"""Drone Bench (`kind = "drone"`) verifier & dashboard evaluator."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.missions.drone import DroneBenchRun, DroneFlightLog
from app.models.missions.mission import MissionAttempt, MissionVariant
from app.services.lms.program import team_final_locked_for_attempt, team_frozen_step_keys_for_attempt
from app.services.missions.attempts import decide_attempt
from app.services.missions.gating import require_step_unlocked
from app.services.missions.step_registry import analytics_steps_for_kind
from app.services.missions.step_selection import selected_steps_for_attempt


async def ensure_drone_run(db: AsyncSession, *, attempt: MissionAttempt) -> DroneBenchRun:
    run = (
        await db.execute(select(DroneBenchRun).where(DroneBenchRun.attempt_id == attempt.id))
    ).scalars().first()
    if run is not None:
        return run
    run = DroneBenchRun(
        id=uuid.uuid4(),
        attempt_id=attempt.id,
        cohort_id=attempt.cohort_id,
        active_kit="aio",
        bench_name="My Quadcopter",
        active_step="basics",
        state={
            "basics": {"completed": {}, "quiz": {}},
            "elec": {"completed": {}},
            "diy": {"bl": {"completed": {}}, "br": {"completed": {}}},
            "pcb": {"bl": {"completed": {}, "exported": False}, "br": {"completed": {}, "exported": False}},
            "mech": {"aio": {"completed": {}}, "bl": {"completed": {}}},
            "micro": {"br": {"completed": {}}},
            "soft": {"passed": {}, "code": {}},
            "bf": {},
            "flights": {},
            "preds": {},
            "read_chapters": [],
            "verified": {},
        },
        substeps_done={},
        steps_valid={},
        confirmed_steps=[],
        pcb_waived=False,
        points_earned=0,
    )
    try:
        async with db.begin_nested():
            db.add(run)
            await db.flush()
    except IntegrityError:
        run = (
            await db.execute(select(DroneBenchRun).where(DroneBenchRun.attempt_id == attempt.id))
        ).scalars().first()
        if run is None:
            raise
    return run


def evaluate_drone_state(
    state: dict[str, Any] | None,
    *,
    active_kit: str,
    pcb_waived: bool,
    flight_logs: list[DroneFlightLog] | None = None,
) -> tuple[dict[str, dict[str, bool]], dict[str, bool]]:
    """Compute canonical 6-step & sub-step completion from persisted Drone Bench state."""
    st = state or {}
    verified = st.get("verified") or {}

    # 1. Basics
    basics_comp = (st.get("basics") or {}).get("completed") or {}
    basics_sub = {
        "components": bool(basics_comp.get("components")),
        "gotchas": bool(basics_comp.get("gotchas")),
        "flight_theory": bool(basics_comp.get("flight_theory")),
        "kits": bool(basics_comp.get("kits")),
    }

    # 2. Electrical
    if active_kit == "aio":
        ec = (st.get("elec") or {}).get("completed") or {}
        elec_sub = {
            "power_id": bool(ec.get("id")),
            "harness": bool(ec.get("harness")),
            "continuity": bool(ec.get("check")),
            "smoke_test": bool(ec.get("power")),
            "peripherals": bool(ec.get("cam")),
            "motor_spin": bool(ec.get("test")),
            "fault_hunt": bool(ec.get("fault")),
        }
    else:
        dc = ((st.get("diy") or {}).get(active_kit) or {}).get("completed") or {}
        elec_sub = {
            "power_id": bool(dc.get("power")),
            "harness": bool(dc.get("imu")),
            "continuity": bool(dc.get("radio")),
            "smoke_test": bool(dc.get("check")),
            "peripherals": bool(dc.get("power") and dc.get("radio")),
            "motor_spin": bool(dc.get("test")),
            "fault_hunt": bool(dc.get("motors") and dc.get("test")),
        }

    # 3. PCB Design
    if active_kit == "aio":
        pcb_ok = bool(pcb_waived or st.get("pcb_waived"))
        pcb_sub = {k: pcb_ok for k in ("sch", "rules", "place", "route", "pour", "fab")}
    else:
        pcb_kit = ((st.get("pcb") or {}).get(active_kit) or {})
        pcb_v = (verified.get("pcb") or {}).get(active_kit) or {}
        pcb_comp = pcb_kit.get("completed") or {}
        pcb_sub = {
            "sch": bool(pcb_v.get("sch") or pcb_comp.get("sch")),
            "rules": bool(pcb_v.get("rules") or pcb_comp.get("rules")),
            "place": bool(pcb_v.get("place") or pcb_comp.get("place")),
            "route": bool(pcb_v.get("route") or pcb_comp.get("route")),
            "pour": bool(pcb_v.get("pour") or pcb_comp.get("pour")),
            "fab": bool(pcb_v.get("fab") or pcb_comp.get("fab") or pcb_kit.get("exported")),
        }

    # 4. Mechanical
    if active_kit == "br":
        mc = ((st.get("micro") or {}).get("br") or {}).get("completed") or {}
        mv = (verified.get("mechanical") or {}).get("br") or {}
        g = lambda k: bool(mv.get(k) or mc.get(k))  # noqa: E731
        mech_sub = {
            "inspect": g("inspect"),
            "gear": g("inspect"),
            "motors": g("motors"),
            "arms": g("leads"),
            "fc_mount": g("leads"),
            "plugs_cam": g("leads"),
            "battery_cg": g("bat"),
            "xt30_power": g("bat"),
            "props": g("props"),
            "preflight": g("pre"),
        }
    else:
        mc = ((st.get("mech") or {}).get(active_kit) or {}).get("completed") or {}
        mv = (verified.get("mechanical") or {}).get(active_kit) or {}
        pre_flag = bool(((st.get("mech") or {}).get(active_kit) or {}).get("pre_ok"))
        g = lambda k: bool(mv.get(k) or mc.get(k))  # noqa: E731
        mech_sub = {
            "inspect": g("inspect"),
            "gear": g("gear"),
            "motors": g("motors"),
            "arms": g("arms"),
            "fc_mount": g("aio"),
            "plugs_cam": g("plugs") and g("cam"),
            "battery_cg": g("bat"),
            "xt30_power": g("xt"),
            "props": g("props"),
            "preflight": bool(mv.get("preflight") or pre_flag),
        }

    # 5. Software
    soft = st.get("soft") or {}
    passed = soft.get("passed") or {}
    bf = st.get("bf") or {}
    sv = (verified.get("software") or {}).get(active_kit) or {}
    diy = active_kit in ("bl", "br")
    lesson_keys = ("f00", "f01", "f02", "f03", "f04", "f05", "f06", "f07", "f08", "f09")
    soft_sub: dict[str, bool] = {}
    for lid in lesson_keys:
        if (not diy and lid in ("f00", "f08")) or (active_kit == "br" and lid == "f07"):
            soft_sub[lid] = True
        else:
            soft_sub[lid] = bool(
                sv.get(lid)
                or passed.get(f"{active_kit}_{lid}")
                or passed.get(f"{active_kit}:{lid}")
                or (not diy and passed.get(lid))
            )
    if not diy:
        bf_ok = bool(
            sv.get("setup_io")
            or (
                bf.get("accCal")
                and bf.get("bound")
                and bf.get("chmap") == "AETR"
                and bf.get("armAux")
                and bf.get("motorsOk")
                and bf.get("failsafe")
                and bf.get("flown")
            )
        )
        soft_sub["setup_io"] = bf_ok
    else:
        soft_sub["setup_io"] = bool(sv.get("setup_io") or soft_sub["f08"])

    # 6. Flight Lab & Drone Soccer
    flights_map = st.get("flights") or {}
    log_passed: dict[str, bool] = {}
    for row in flight_logs or []:
        k = row.mission_id_key
        if row.passed or k in ("free", "soccer_mp"):
            log_passed[k] = True
    flight_keys = ("hover", "gates", "land", "step", "endure", "fault", "free", "soccer", "soccer_ai", "soccer_mp")
    flight_sub = {
        k: bool(log_passed.get(k) or (flights_map.get(k) or {}).get("passed"))
        for k in flight_keys
    }

    substeps_done = {
        "basics": basics_sub,
        "electrical": elec_sub,
        "pcb": pcb_sub,
        "mechanical": mech_sub,
        "software": soft_sub,
        "flight_lab": flight_sub,
    }

    defs = analytics_steps_for_kind("drone")
    steps_valid: dict[str, bool] = {}
    for sdef in defs:
        subs = substeps_done.get(sdef.key, {})
        req_subs = [sub for sub in sdef.substeps if not sub.optional]
        steps_valid[sdef.key] = all(subs.get(sub.key, False) for sub in req_subs) if req_subs else False

    return substeps_done, steps_valid


def summarize_drone_run(run: DroneBenchRun | None, *, attempt: MissionAttempt) -> dict[str, Any]:
    """Summary shape consumed by `step_runtime.compute_attempt_runtime_map`."""
    if run is None:
        return {"steps": {}, "substeps": {}, "confirmed": set()}
    substeps = run.substeps_done or {}
    valid = run.steps_valid or {}
    confirmed = set(run.confirmed_steps or [])
    steps = {
        key: bool(valid.get(key) and key in confirmed)
        for key in ("basics", "electrical", "pcb", "mechanical", "software", "flight_lab")
    }
    return {
        "steps": steps,
        "substeps": substeps,
        "confirmed": confirmed,
    }


async def sync_and_evaluate_drone_run(db: AsyncSession, *, run: DroneBenchRun) -> DroneBenchRun:
    logs = (
        await db.execute(
            select(DroneFlightLog).where(DroneFlightLog.run_id == run.id).order_by(DroneFlightLog.created_at.desc())
        )
    ).scalars().all()
    substeps, valid = evaluate_drone_state(
        run.state,
        active_kit=run.active_kit,
        pcb_waived=run.pcb_waived,
        flight_logs=list(logs),
    )
    run.substeps_done = substeps
    run.steps_valid = valid
    await db.flush()
    return run


async def confirm_drone_step(
    db: AsyncSession, *, attempt: MissionAttempt, step_key: str,
) -> DroneBenchRun:
    if attempt.status != "in_progress":
        raise HTTPException(409, detail=f"Attempt is '{attempt.status}', not 'in_progress'")
    if await team_final_locked_for_attempt(db, attempt_id=attempt.id):
        raise HTTPException(409, detail="Your team's final submission is locked")
    frozen = await team_frozen_step_keys_for_attempt(db, attempt_id=attempt.id)
    if step_key in frozen:
        raise HTTPException(409, detail=f"Step '{step_key}' is frozen by a locked checkpoint")
    await require_step_unlocked(db, attempt=attempt, step_key=step_key)

    run = await ensure_drone_run(db, attempt=attempt)
    await sync_and_evaluate_drone_run(db, run=run)
    if not (run.steps_valid or {}).get(step_key):
        raise HTTPException(400, detail=f"Complete all required sub-steps in '{step_key}' first")

    confirmed = list(run.confirmed_steps or [])
    if step_key not in confirmed:
        confirmed.append(step_key)
        run.confirmed_steps = confirmed
    await db.flush()
    return run


async def complete_drone_mission(db: AsyncSession, *, attempt: MissionAttempt) -> tuple[MissionAttempt, DroneBenchRun]:
    if attempt.status != "in_progress":
        raise HTTPException(409, detail=f"Attempt is '{attempt.status}', not 'in_progress'")
    if await team_final_locked_for_attempt(db, attempt_id=attempt.id):
        raise HTTPException(409, detail="Your team's final submission is locked")

    run = await ensure_drone_run(db, attempt=attempt)
    await sync_and_evaluate_drone_run(db, run=run)
    included = await selected_steps_for_attempt(db, attempt=attempt, kind="drone")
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
