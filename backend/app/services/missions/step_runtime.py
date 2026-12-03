"""Shared runtime evaluator for multi-step mission progress & sub-steps.

Used identically by:
- LMS checklist auto-tracking (`services/lms/program.py`)
- Cohort Progress & Student Profile (`services/lms/admin_progress.py`, `routers/auth.py`)
- Cohort Individual + Team Analysis funnels (`services/competitions/analytics.py`)
"""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.missions.design import Design
from app.models.missions.mission import Mission, MissionAttempt, MissionVariant
from app.services.missions.design import service as design_service
from app.services.missions.step_registry import (
    analytics_steps_for_kind,
    step_map_for_kind,
    steps_for_kind,
)


def _design_step_map(dash: dict | None, confirmed: set[str]) -> dict[str, bool]:
    steps_def = analytics_steps_for_kind("design")
    out: dict[str, bool] = {}
    for sdef in steps_def:
        key = sdef.key
        if not dash:
            out[key] = False
        elif key == "downlink":
            step = dash["steps"].get("downlink")
            out[key] = bool(step and step.get("has_data") and step.get("is_valid"))
        elif key == "poster":
            out[key] = bool(dash.get("_poster_done"))
        else:
            step = dash["steps"].get(key)
            ready = bool(step and step.get("has_data") and step.get("is_valid"))
            out[key] = ready and (key in confirmed)
    return out


async def compute_attempt_runtime_map(
    db: AsyncSession, attempt_ids: list[uuid.UUID],
) -> dict[uuid.UUID, dict[str, Any]]:
    """Batch-load multi-step progress (steps + substeps) keyed by attempt_id."""
    unique_ids = list({aid for aid in attempt_ids if aid is not None})
    if not unique_ids:
        return {}

    attempts = (await db.execute(
        select(MissionAttempt).where(MissionAttempt.id.in_(unique_ids))
    )).scalars().all()
    if not attempts:
        return {}

    mission_ids = {a.mission_id for a in attempts}
    variant_ids = {a.variant_id for a in attempts}
    missions = {
        m.id: m for m in (await db.execute(select(Mission).where(Mission.id.in_(mission_ids)))).scalars().all()
    }
    variants = {
        v.id: v for v in (await db.execute(select(MissionVariant).where(MissionVariant.id.in_(variant_ids)))).scalars().all()
    }

    design_attempts = [a for a in attempts if (missions.get(a.mission_id) and missions[a.mission_id].kind == "design")]
    drone_attempts = [a for a in attempts if (missions.get(a.mission_id) and missions[a.mission_id].kind == "drone")]
    rocket_attempts = [a for a in attempts if (missions.get(a.mission_id) and missions[a.mission_id].kind == "rocketlab")]

    designs_by_attempt: dict[uuid.UUID, Design] = {}
    if design_attempts:
        rows = (await db.execute(
            select(Design).where(Design.attempt_id.in_([a.id for a in design_attempts]))
        )).scalars().all()
        designs_by_attempt = {d.attempt_id: d for d in rows}

    drone_runs_by_attempt: dict[uuid.UUID, Any] = {}
    if drone_attempts:
        try:
            from app.models.missions.drone import DroneBenchRun
            rows = (await db.execute(
                select(DroneBenchRun).where(DroneBenchRun.attempt_id.in_([a.id for a in drone_attempts]))
            )).scalars().all()
            drone_runs_by_attempt = {r.attempt_id: r for r in rows}
        except ImportError:
            pass

    rocket_runs_by_attempt: dict[uuid.UUID, Any] = {}
    if rocket_attempts:
        try:
            from app.models.missions.rocketlab import RocketLabRun
            rows = (await db.execute(
                select(RocketLabRun).where(RocketLabRun.attempt_id.in_([a.id for a in rocket_attempts]))
            )).scalars().all()
            rocket_runs_by_attempt = {r.attempt_id: r for r in rows}
        except ImportError:
            pass

    out: dict[uuid.UUID, dict[str, Any]] = {}
    for attempt in attempts:
        mission = missions.get(attempt.mission_id)
        kind = mission.kind if mission else None
        if kind == "design":
            design = designs_by_attempt.get(attempt.id)
            dash = None
            confirmed: set[str] = set()
            if design is not None:
                variant = variants.get(attempt.variant_id)
                dash = await design_service.compute_dashboard(
                    db, design=design, variant_config=(variant.config if variant else None) or {}, attempt=attempt,
                )
                dash["_poster_done"] = bool(design.poster_url and design.poster_url.strip())
                dash["_poster_url"] = design.poster_url
                dash["_setup_done"] = bool(design.design_name and design.design_name.strip() and design.design_name.strip() != "My CubeSat")
                confirmed = set(design.confirmed_steps or [])
                dash["_confirmed_steps"] = confirmed
            steps_done = _design_step_map(dash, confirmed)
            out[attempt.id] = {
                "kind": "design",
                "status": attempt.status,
                "steps": steps_done,
                "substeps": {},
                "confirmed": confirmed,
                "dash": dash,
            }
        elif kind == "drone":
            run = drone_runs_by_attempt.get(attempt.id)
            try:
                from app.services.missions.verifiers.drone import summarize_drone_run
                summary = summarize_drone_run(run, attempt=attempt)
            except ImportError:
                summary = {"steps": {}, "substeps": {}, "confirmed": set()}
            out[attempt.id] = {
                "kind": "drone",
                "status": attempt.status,
                "steps": summary["steps"],
                "substeps": summary["substeps"],
                "confirmed": set(summary.get("confirmed") or ()),
                "dash": summary,
            }
        elif kind == "rocketlab":
            run = rocket_runs_by_attempt.get(attempt.id)
            try:
                from app.services.missions.verifiers.rocketlab import summarize_rocketlab_run
                summary = summarize_rocketlab_run(run, attempt=attempt)
            except ImportError:
                summary = {"steps": {}, "substeps": {}, "confirmed": set()}
            out[attempt.id] = {
                "kind": "rocketlab",
                "status": attempt.status,
                "steps": summary["steps"],
                "substeps": summary["substeps"],
                "confirmed": set(summary.get("confirmed") or ()),
                "dash": summary,
            }
        else:
            out[attempt.id] = {
                "kind": kind,
                "status": attempt.status,
                "steps": {},
                "substeps": {},
                "confirmed": set(),
                "dash": None,
            }
    return out


def build_item_substeps(
    runtime: dict[str, Any] | None, *, mission_kind: str | None, step_key: str | None,
) -> list[dict]:
    """Return [{key, label, optional, done}] for one checklist item's target step."""
    if not mission_kind or not step_key:
        return []
    sdef = step_map_for_kind(mission_kind).get(step_key)
    if sdef is None or not sdef.substeps:
        return []
    sub_done_map = (runtime or {}).get("substeps", {}).get(step_key, {})
    return [
        {
            "key": sub.key,
            "label": sub.label,
            "optional": sub.optional,
            "done": bool(sub_done_map.get(sub.key, False)),
        }
        for sub in sdef.substeps
    ]


def step_counts_for_runtime(runtime: dict[str, Any] | None, *, mission_kind: str | None) -> tuple[int, int, int, int]:
    """Return (steps_done, steps_total, substeps_done, substeps_total)."""
    if not mission_kind:
        return (0, 0, 0, 0)
    defs = analytics_steps_for_kind(mission_kind)
    steps_done_map = (runtime or {}).get("steps", {})
    substeps_map = (runtime or {}).get("substeps", {})
    s_total = len(defs)
    s_done = sum(1 for s in defs if steps_done_map.get(s.key))
    sub_total = 0
    sub_done = 0
    for s in defs:
        for sub in s.substeps:
            if sub.optional:
                continue
            sub_total += 1
            if substeps_map.get(s.key, {}).get(sub.key):
                sub_done += 1
    return (s_done, s_total, sub_done, sub_total)


def phase_rows_for_runtime(runtime: dict[str, Any] | None, *, mission_kind: str | None) -> list[dict]:
    """Student profile `phases` payload across design/rocketlab/drone."""
    if not mission_kind:
        return []
    defs = steps_for_kind(mission_kind)
    steps_done_map = (runtime or {}).get("steps", {})
    substeps_map = (runtime or {}).get("substeps", {})
    out: list[dict] = []
    for s in defs:
        if mission_kind == "design" and not s.gateable:
            continue
        subs = [
            {
                "key": sub.key,
                "label": sub.label,
                "optional": sub.optional,
                "done": bool(substeps_map.get(s.key, {}).get(sub.key, False)),
            }
            for sub in s.substeps
        ]
        out.append({
            "key": s.key,
            "label": s.label,
            "done": bool(steps_done_map.get(s.key, False)),
            "substeps": subs,
        })
    return out
