"""LMS points award service (P2-2, Phase 2 Stage 2, 2026-08-10).
Updated 2026-12: fair pointing rules — flat mission points, course completion
bonus, program checklist items, book exercises, Orbit streak rewards, arcade
flat values, and live-quiz podium-only awards.

⚠️ Unrelated to `services/points.py` (ambassadors, keyed on `ambassador_id`)
and `pages/ambassadors/AmbassadorLeaderboard.tsx` — different population,
do not reuse either.

`award_points` is the one choke point every award goes through — append-
only, written at the moment of award, never recomputed. Nothing else in
this codebase should insert a `point_events` row directly.
"""

from __future__ import annotations

import hashlib
import uuid
from decimal import Decimal

from sqlalchemy import insert, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.lms.points import PointEvent

# ── award rules — the only place a point value is a literal; change the
# numbers here, not by hunting for values elsewhere ──────────────────────────
COURSE_COMPLETION_POINTS = 500
MISSION_COMPLETION_POINTS = 500
PROGRAM_ITEM_POINTS = 50
BOOK_EXERCISE_POINTS = 15

# Orbit: +10 per unique passed track lesson (>= 60%), +10 per passed Daily Mission
# (once per Asia/Dubai day at >= 60%, plus +2 energy refill capped at 5),
# +100 every 7 consecutive days (lesson or Daily Mission passed), and a
# one-time +1000 at a 30-day streak. Wrong answers never consume points.
ORBIT_LESSON_POINTS = 10
ORBIT_DAILY_POINTS = 10
ORBIT_STREAK_BONUS_POINTS = 100
ORBIT_STREAK_WEEK_DAYS = 7
ORBIT_MILESTONE_DAYS = 30
ORBIT_MILESTONE_BONUS_POINTS = 1000

# Arcade: flat, one award per (game, mode) once passed.
ARCADE_EXPLORER_POINTS = 10
ARCADE_ENGINEER_POINTS = 5

# Live quiz: podium only (1st/2nd/3rd). Per-question points are for in-game
# ranking only and never enter the LMS ledger.
LIVE_QUIZ_PODIUM_POINTS: dict[int, int] = {1: 500, 2: 300, 3: 100}

# Course quizzes no longer award LMS leaderboard points. Keep the exported
# names at zero for any older callers/tests that still reference them.
QUIZ_PASS_POINTS = 0
QUIZ_PASS_POINTS_WITH_HINTS = 0


async def award_points(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    source: str,
    points: int,
    idempotency_key: str,
    ref: dict | None = None,
) -> PointEvent | None:
    """Insert one point_events row. Returns None (never raises) if
    `idempotency_key` was already used for this `user_id`+`source` — a
    replay is a no-op by constraint, the same discipline `enroll()`/
    `register()` already use everywhere in this codebase.

    A Core `insert()` executed directly inside the SAVEPOINT — not
    `db.add()` + `flush()` — same shape `merge_contacts`'s per-row conflict
    handling already uses (services/spine/identity.py). Unlike `register()`'s
    equivalent SAVEPOINT (services/sessions/registration.py), a conflict
    here must NOT propagate: the caller (e.g. `submit_quiz`) needs to keep
    using the session afterward, and an ORM-tracked pending object left
    over from a failed `flush()` gets retried on the session's next
    autoflush and raises the same IntegrityError again, uncaught — a Core
    statement never enters the identity map in the first place, so there's
    nothing left to retry."""
    if points <= 0:
        return None
    event_id = uuid.uuid4()
    stmt = insert(PointEvent).values(
        id=event_id, user_id=user_id, source=source, points=points,
        ref=ref, idempotency_key=idempotency_key,
    )
    try:
        async with db.begin_nested():
            await db.execute(stmt)
    except IntegrityError:
        return None
    return await db.get(PointEvent, event_id)


async def reverse_points(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    source: str,
    points: int,
    idempotency_key: str,
    ref: dict | None = None,
) -> PointEvent | None:
    """The reversal sibling of `award_points` (Live Games Phase 2C, 8-7/8-9,
    D15/D16/D17) — a new offsetting ledger row, same append-only, never-
    delete-the-original discipline; the original award row is untouched.
    `points` is the positive magnitude to take back; this writes `-points`.

    `award_points` itself refuses `points <= 0`, so it can't mint this row
    — hence a sibling rather than a call with a negative amount. Callers
    must pick an `idempotency_key` distinct from the original award's (the
    unique constraint is per `user_id`+`source`, and the original row is
    never deleted) — the games reversal callers use `f"{original_key}:reversal"`.
    """
    if points <= 0:
        return None
    event_id = uuid.uuid4()
    stmt = insert(PointEvent).values(
        id=event_id, user_id=user_id, source=source, points=-points,
        ref=ref, idempotency_key=idempotency_key,
    )
    try:
        async with db.begin_nested():
            await db.execute(stmt)
    except IntegrityError:
        return None
    return await db.get(PointEvent, event_id)


async def award_course_completion_points(
    db: AsyncSession, *, user_id: uuid.UUID, course_id: uuid.UUID,
) -> PointEvent | None:
    """Flat 500 once per (user, course) when the course is completed."""
    return await award_points(
        db,
        user_id=user_id,
        source="course",
        points=COURSE_COMPLETION_POINTS,
        idempotency_key=str(course_id),
        ref={"course_id": str(course_id)},
    )


def book_exercise_points_key(book_id: uuid.UUID, exercise_key: str) -> str:
    """Stable idempotency key for a book exercise award. `exercise_key` can
    be up to 160 chars, while `point_events.idempotency_key` is capped at
    128, so long keys are folded into a deterministic hash suffix."""
    key = f"{book_id}:{exercise_key}"
    if len(key) <= 128:
        return key
    digest = hashlib.sha256(exercise_key.encode("utf-8")).hexdigest()
    return f"{book_id}:{digest}"


async def award_program_item_points(
    db: AsyncSession, *, item_id: uuid.UUID, user_ids: list[uuid.UUID], ref: dict | None = None,
) -> None:
    """Flat 50 per user per completed checklist item (idempotent by item id)."""
    seen: set[uuid.UUID] = set()
    for user_id in user_ids:
        if user_id in seen:
            continue
        seen.add(user_id)
        await award_points(
            db,
            user_id=user_id,
            source="program_item",
            points=PROGRAM_ITEM_POINTS,
            idempotency_key=str(item_id),
            ref={"item_id": str(item_id), **(ref or {})},
        )


async def award_program_item_target(
    db: AsyncSession, *, item, target, assignment_user_id: uuid.UUID | None = None,
) -> None:
    """Award a done checklist item to whoever it belongs to: the assignment's
    student for individual items, every current team member for team-scoped
    items. Callers invoke this when the target transitions to `done`."""
    from app.models.lms.program import LmsProgramAssignment, LmsProgramTeamItemProgress
    from app.models.team import TeamMember

    if isinstance(target, LmsProgramTeamItemProgress):
        user_ids = list((await db.execute(
            select(TeamMember.user_id).where(TeamMember.team_id == target.team_id)
        )).scalars().all())
        ref = {"team_id": str(target.team_id)}
    else:
        if assignment_user_id is None:
            assignment = await db.get(LmsProgramAssignment, target.assignment_id)
            assignment_user_id = assignment.user_id if assignment is not None else None
        user_ids = [assignment_user_id] if assignment_user_id is not None else []
        ref = {"assignment_id": str(target.assignment_id)}
    if user_ids:
        await award_program_item_points(db, item_id=item.id, user_ids=user_ids, ref=ref)


async def award_quiz_points(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    item_id: uuid.UUID,
    first_score: Decimal,
    hints_used_at_first_submit: int,
    pass_threshold: int,
) -> PointEvent | None:
    """Course quizzes no longer award LMS leaderboard points (operator call,
    2026-12). Kept as a no-op so any older caller stays harmless."""
    return None
