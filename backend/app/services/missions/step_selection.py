"""Per-cohort Design-mission step *selection* (2026-08-17) — which of the 9
build steps even apply to a cohort's run, distinct from `gating.py`'s
temporal lock/unlock. Real-world driver: the TDRA Summer Camp cohort, which
only needs Components/Power/Mass, skipping Data Budget and Communication
(Link + Downlink) entirely — see `DESIGN_STEP_PREREQS` in
`app/services/lms/admin_progress.py` for the verified real math dependency
graph this module expands against.

A missing row set for a `(cohort_id, mission_id)` pair means "no selection
configured, all 8 steps included" — every cohort that never touches this
feature keeps behaving exactly as before this module existed.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.missions.mission import MissionAttempt
from app.models.missions.step_selection import MissionStepSelection


def expand_with_prereqs(selected: set[str], *, kind: str = "design") -> set[str]:
    """Closure of `selected` over the mission kind's prerequisite graph.
    Raises on unknown or non-selectable step keys."""
    from app.services.missions.step_registry import expand_prereqs

    result, unknown = expand_prereqs(kind, selected)
    if unknown:
        raise HTTPException(400, detail=f"Unknown step(s): {unknown}")
    return result


async def selected_steps_for_cohort_mission(
    db: AsyncSession, *, cohort_id: uuid.UUID, mission_id: uuid.UUID, kind: str = "design",
) -> set[str]:
    """The resolved included-step set. No rows -> every selectable step for `kind`."""
    from app.services.missions.step_registry import selectable_step_keys_for_kind

    valid_keys = selectable_step_keys_for_kind(kind)
    rows = (await db.execute(
        select(MissionStepSelection.step_key).where(
            MissionStepSelection.cohort_id == cohort_id, MissionStepSelection.mission_id == mission_id,
        )
    )).scalars().all()
    if not rows:
        return set(valid_keys)
    return set(rows) & valid_keys


async def set_selected_steps(
    db: AsyncSession, *, cohort_id: uuid.UUID, mission_id: uuid.UUID,
    step_keys: list[str], created_by: uuid.UUID, kind: str = "design",
) -> set[str]:
    """Replace-the-whole-set write with server-side prerequisite expansion."""
    if not step_keys:
        raise HTTPException(400, detail="Select at least one step")
    expanded = expand_with_prereqs(set(step_keys), kind=kind)

    await db.execute(
        delete(MissionStepSelection).where(
            MissionStepSelection.cohort_id == cohort_id, MissionStepSelection.mission_id == mission_id,
        )
    )
    now = datetime.now(timezone.utc)
    for key in expanded:
        db.add(MissionStepSelection(
            cohort_id=cohort_id, mission_id=mission_id, step_key=key,
            created_at=now, created_by=created_by,
        ))
    await db.flush()
    return expanded


async def clear_selected_steps(db: AsyncSession, *, cohort_id: uuid.UUID, mission_id: uuid.UUID) -> None:
    """Reset to the default (all steps included) by removing every row."""
    await db.execute(
        delete(MissionStepSelection).where(
            MissionStepSelection.cohort_id == cohort_id, MissionStepSelection.mission_id == mission_id,
        )
    )
    await db.flush()


async def selected_steps_for_attempt(
    db: AsyncSession, *, attempt: MissionAttempt, kind: str | None = None,
) -> set[str]:
    """The included-step set for one attempt's wizard/completion check."""
    from app.models.missions.mission import Mission
    from app.services.missions.step_registry import selectable_step_keys_for_kind

    resolved_kind = kind
    if resolved_kind is None:
        mission = await db.get(Mission, attempt.mission_id)
        resolved_kind = mission.kind if mission else "design"

    if attempt.cohort_id is None:
        return set(selectable_step_keys_for_kind(resolved_kind))
    return await selected_steps_for_cohort_mission(
        db, cohort_id=attempt.cohort_id, mission_id=attempt.mission_id, kind=resolved_kind,
    )
