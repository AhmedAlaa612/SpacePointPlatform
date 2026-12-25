"""Recalculate historical LMS points under the 2026-12 fair pointing rules.

The ledger (`point_events`) is append-only, so this script never edits or
deletes existing rows. Instead it:

1. Writes offsetting rows to cancel legacy awards that no longer apply or
   used the old, unfair rates:
   - course quizzes (`quiz`) and old quiz backfill (`migration`) -> 0
   - mission awards keyed per variant -> 0, then re-awards flat 500 once per
     passed mission (same team snapshot as the live path)
   - live-quiz per-answer awards (including prior answer reversals) -> net 0,
     then awards podium-only 500 / 300 / 100 for every ended run's current
     attempt
   - arcade awards -> adjusted to flat 10 Explorer / 5 Engineer
2. Awards the missing entitlements under the new rules:
   - completed courses -> 500 once per (user, course)
   - completed program checklist items -> 50 per item (team items to every
     current team member)
   - book exercises -> 15 per created exercise response
   - Orbit daily missions have no legacy persistence to migrate; their new
     table starts empty and live completions earn from then on.

Every new row goes through the same idempotency keys the live code uses
(`course:<course_id>`, `mission:<mission_id>`,
`program_item:<item_id>`, `book:<book_id>:<exercise_key>`,
`arcade:<game_id>:<mode>`, `game:<run_id>:<restart_no>:podium:<rank>`), so
running this script after live awards have already landed is safe.

USAGE (from `backend/`)
    python -m scripts.lms_recalculate_points [--dry-run]

IDEMPOTENCY
Safe to re-run: correction rows use fixed `recalc:v1:*` keys and canonical
awards use the live code's keys.
"""

from __future__ import annotations

import argparse
import asyncio
import uuid
from collections import defaultdict

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

import app.models  # noqa: F401 — ensure all ORM tables/mappers register when run standalone
from app.models.certificate import Certificate
from app.models.enums import CertificateType
from app.models.games.run import GameRun
from app.models.lms.arcade_game import ArcadeGameAttempt
from app.models.lms.book import LmsBookExerciseResponse
from app.models.lms.enrollment import Enrollment
from app.models.lms.points import PointEvent
from app.models.lms.program import (
    LmsProgramAssignment,
    LmsProgramItem,
    LmsProgramItemProgress,
    LmsProgramTeamItemProgress,
)
from app.models.missions.mission import MissionAttempt, MissionAttemptMember
from app.models.team import Team, TeamMember
from app.services.games.runs import GAME_POINTS_SOURCE, award_podium_points
from app.services.lms.points import (
    ARCADE_ENGINEER_POINTS,
    ARCADE_EXPLORER_POINTS,
    BOOK_EXERCISE_POINTS,
    COURSE_COMPLETION_POINTS,
    MISSION_COMPLETION_POINTS,
    PROGRAM_ITEM_POINTS,
    award_points,
    book_exercise_points_key,
    reverse_points,
)
from app.services.lms.progress import batch_course_completion

RECALC_SUFFIX = "recalc:v1"


async def _adjust(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    source: str,
    delta: int,
    idempotency_key: str,
    ref: dict,
) -> bool:
    """Write a signed correction row. Returns True if a row was minted."""
    if delta == 0:
        return False
    if delta > 0:
        event = await award_points(
            db, user_id=user_id, source=source, points=delta,
            idempotency_key=idempotency_key, ref=ref,
        )
    else:
        event = await reverse_points(
            db, user_id=user_id, source=source, points=-delta,
            idempotency_key=idempotency_key, ref=ref,
        )
    return event is not None


async def recalc_course_points(db: AsyncSession) -> int:
    """Award 500 once per completed course."""
    rows = (await db.execute(
        select(Enrollment.user_id, Enrollment.course_id).distinct()
    )).all()
    by_course: dict[uuid.UUID, set[uuid.UUID]] = defaultdict(set)
    for user_id, course_id in rows:
        by_course[course_id].add(user_id)

    entitlements: set[tuple[uuid.UUID, uuid.UUID]] = set()
    for course_id, user_ids in by_course.items():
        completion = await batch_course_completion(
            db, user_ids=list(user_ids), course_id=course_id,
        )
        for user_id in user_ids:
            info = completion.get(user_id) or {}
            total = int(info.get("modules_total") or 0)
            done = int(info.get("modules_done") or 0)
            if total > 0 and done == total:
                entitlements.add((user_id, course_id))

    # Also honour already-issued LMS course certificates (covers any
    # completion whose enrollment row was later removed).
    cert_rows = (await db.execute(
        select(Certificate.user_id, Certificate.course_id).where(
            Certificate.type == CertificateType.lms_course_completion,
            Certificate.user_id.is_not(None),
            Certificate.course_id.is_not(None),
        )
    )).all()
    for user_id, course_id in cert_rows:
        entitlements.add((user_id, course_id))

    count = 0
    for user_id, course_id in sorted(entitlements, key=lambda p: (str(p[0]), str(p[1]))):
        event = await award_points(
            db,
            user_id=user_id,
            source="course",
            points=COURSE_COMPLETION_POINTS,
            idempotency_key=str(course_id),
            ref={"course_id": str(course_id), RECALC_SUFFIX: True},
        )
        if event is not None:
            count += 1
    return count


async def recalc_legacy_quiz_points(db: AsyncSession) -> int:
    """Zero out every old course-quiz award (source quiz or migration)."""
    adjusted = 0
    for source in ("quiz", "migration"):
        rows = (await db.execute(
            select(PointEvent.user_id, func.coalesce(func.sum(PointEvent.points), 0))
            .where(PointEvent.source == source)
            .group_by(PointEvent.user_id)
        )).all()
        for user_id, total in rows:
            total = int(total or 0)
            if total == 0:
                continue
            if await _adjust(
                db,
                user_id=user_id,
                source=source,
                delta=-total,
                idempotency_key=f"{RECALC_SUFFIX}:legacy_zero:{source}",
                ref={"kind": "legacy_source_zeroed", "source": source},
            ):
                adjusted += 1
    return adjusted


async def recalc_mission_points(db: AsyncSession) -> int:
    """Zero legacy per-variant mission rows, then award flat 500 once per
    passed mission to the solo student or frozen team snapshot."""
    adjusted = 0
    legacy = (await db.execute(
        select(PointEvent.user_id, func.coalesce(func.sum(PointEvent.points), 0))
        .where(
            PointEvent.source == "mission",
            PointEvent.idempotency_key.like("%:%"),
        )
        .group_by(PointEvent.user_id)
    )).all()
    for user_id, total in legacy:
        total = int(total or 0)
        if total == 0:
            continue
        if await _adjust(
            db,
            user_id=user_id,
            source="mission",
            delta=-total,
            idempotency_key=f"{RECALC_SUFFIX}:legacy_mission",
            ref={"kind": "legacy_mission_variant_zeroed"},
        ):
            adjusted += 1

    attempts = (await db.execute(
        select(
            MissionAttempt.id,
            MissionAttempt.mission_id,
            MissionAttempt.user_id,
            MissionAttempt.team_id,
        ).where(MissionAttempt.status == "passed")
    )).all()
    team_attempt_ids = [row.id for row in attempts if row.team_id is not None]
    members_by_attempt: dict[uuid.UUID, list[uuid.UUID]] = defaultdict(list)
    if team_attempt_ids:
        member_rows = (await db.execute(
            select(MissionAttemptMember.attempt_id, MissionAttemptMember.user_id).where(
                MissionAttemptMember.attempt_id.in_(team_attempt_ids)
            )
        )).all()
        for attempt_id, user_id in member_rows:
            members_by_attempt[attempt_id].append(user_id)

    entitlements: dict[uuid.UUID, set[uuid.UUID]] = defaultdict(set)
    for row in attempts:
        if row.user_id is not None:
            entitlements[row.mission_id].add(row.user_id)
        else:
            entitlements[row.mission_id].update(members_by_attempt.get(row.id, []))

    for mission_id, user_ids in sorted(entitlements.items(), key=lambda p: str(p[0])):
        for user_id in sorted(user_ids, key=str):
            event = await award_points(
                db,
                user_id=user_id,
                source="mission",
                points=MISSION_COMPLETION_POINTS,
                idempotency_key=str(mission_id),
                ref={"mission_id": str(mission_id), RECALC_SUFFIX: True},
            )
            if event is not None:
                adjusted += 1
    return adjusted


async def recalc_live_quiz_points(db: AsyncSession) -> int:
    """Cancel legacy per-answer game awards (including their old reversals)
    and award podium-only points for every ended run's current attempt."""
    adjusted = 0
    legacy = (await db.execute(
        select(PointEvent.user_id, func.coalesce(func.sum(PointEvent.points), 0))
        .where(
            PointEvent.source == GAME_POINTS_SOURCE,
            ~PointEvent.idempotency_key.like("%:podium:%"),
        )
        .group_by(PointEvent.user_id)
    )).all()
    for user_id, total in legacy:
        total = int(total or 0)
        if total == 0:
            continue
        if await _adjust(
            db,
            user_id=user_id,
            source=GAME_POINTS_SOURCE,
            delta=-total,
            idempotency_key=f"{RECALC_SUFFIX}:legacy_game",
            ref={"kind": "legacy_per_answer_zeroed"},
        ):
            adjusted += 1

    runs = (await db.execute(
        select(GameRun).where(GameRun.status == "ended")
    )).scalars().all()
    for run in runs:
        adjusted += await award_podium_points(db, run=run)
    return adjusted


async def recalc_arcade_points(db: AsyncSession) -> int:
    """Adjust legacy arcade awards to 10 Explorer / 5 Engineer, and award
    passed attempts that have no ledger row yet."""
    adjusted = 0
    events = (await db.execute(
        select(PointEvent).where(
            PointEvent.source == "arcade",
            PointEvent.idempotency_key.like("arcade:%"),
        )
    )).scalars().all()
    for event in events:
        ref = event.ref or {}
        mode = ref.get("mode")
        if mode not in ("explorer", "engineer"):
            parts = event.idempotency_key.split(":")
            mode = parts[2] if len(parts) == 3 else None
        if mode not in ("explorer", "engineer"):
            continue
        target = ARCADE_ENGINEER_POINTS if mode == "engineer" else ARCADE_EXPLORER_POINTS
        delta = target - int(event.points)
        if delta == 0:
            continue
        if await _adjust(
            db,
            user_id=event.user_id,
            source="arcade",
            delta=delta,
            idempotency_key=f"{RECALC_SUFFIX}:arcade:{event.id}",
            ref={
                "original_event_id": str(event.id),
                "mode": mode,
                "target_points": target,
                "kind": "legacy_arcade_adjusted",
            },
        ):
            adjusted += 1

    groups = (await db.execute(
        select(
            ArcadeGameAttempt.user_id,
            ArcadeGameAttempt.game_id,
            ArcadeGameAttempt.mode,
        ).where(ArcadeGameAttempt.passed.is_(True)).distinct()
    )).all()
    existing = {
        (user_id, key)
        for user_id, key in (await db.execute(
            select(PointEvent.user_id, PointEvent.idempotency_key).where(
                PointEvent.source == "arcade",
                PointEvent.idempotency_key.like("arcade:%"),
            )
        )).all()
    }
    for user_id, game_id, mode in groups:
        if mode not in ("explorer", "engineer"):
            continue
        key = f"arcade:{game_id}:{mode}"
        if (user_id, key) in existing:
            continue
        target = ARCADE_ENGINEER_POINTS if mode == "engineer" else ARCADE_EXPLORER_POINTS
        event = await award_points(
            db,
            user_id=user_id,
            source="arcade",
            points=target,
            idempotency_key=key,
            ref={"game_id": str(game_id), "mode": mode, RECALC_SUFFIX: True},
        )
        if event is not None:
            adjusted += 1
    return adjusted


async def recalc_program_item_points(db: AsyncSession) -> int:
    """Award 50 per completed checklist item (team items to every current
    team member)."""
    awarded = 0
    seen: set[tuple[uuid.UUID, uuid.UUID]] = set()

    individual_rows = (await db.execute(
        select(
            LmsProgramItemProgress.item_id,
            LmsProgramAssignment.user_id,
            LmsProgramItemProgress.assignment_id,
        )
        .join(LmsProgramAssignment, LmsProgramAssignment.id == LmsProgramItemProgress.assignment_id)
        .join(LmsProgramItem, LmsProgramItem.id == LmsProgramItemProgress.item_id)
        .where(
            LmsProgramItemProgress.status == "done",
            LmsProgramItem.scope != "team",
        )
    )).all()
    for item_id, user_id, assignment_id in individual_rows:
        if (user_id, item_id) in seen:
            continue
        seen.add((user_id, item_id))
        event = await award_points(
            db,
            user_id=user_id,
            source="program_item",
            points=PROGRAM_ITEM_POINTS,
            idempotency_key=str(item_id),
            ref={"item_id": str(item_id), "assignment_id": str(assignment_id), RECALC_SUFFIX: True},
        )
        if event is not None:
            awarded += 1

    team_rows = (await db.execute(
        select(LmsProgramTeamItemProgress.item_id, LmsProgramTeamItemProgress.team_id)
        .join(LmsProgramItem, LmsProgramItem.id == LmsProgramTeamItemProgress.item_id)
        .where(
            LmsProgramTeamItemProgress.status == "done",
            LmsProgramItem.scope == "team",
        )
    )).all()
    team_ids = list({team_id for _, team_id in team_rows})
    members_by_team: dict[uuid.UUID, list[uuid.UUID]] = defaultdict(list)
    if team_ids:
        member_rows = (await db.execute(
            select(TeamMember.team_id, TeamMember.user_id).where(
                TeamMember.team_id.in_(team_ids)
            )
        )).all()
        for team_id, user_id in member_rows:
            members_by_team[team_id].append(user_id)

    for item_id, team_id in team_rows:
        for user_id in members_by_team.get(team_id, []):
            if (user_id, item_id) in seen:
                continue
            seen.add((user_id, item_id))
            event = await award_points(
                db,
                user_id=user_id,
                source="program_item",
                points=PROGRAM_ITEM_POINTS,
                idempotency_key=str(item_id),
                ref={"item_id": str(item_id), "team_id": str(team_id), RECALC_SUFFIX: True},
            )
            if event is not None:
                awarded += 1

    # Ops-created teams or pending team_setup rows derive completion from team membership.
    team_setup_rows = (await db.execute(
        select(LmsProgramItemProgress.item_id, TeamMember.user_id, Team.id)
        .join(LmsProgramAssignment, LmsProgramAssignment.id == LmsProgramItemProgress.assignment_id)
        .join(LmsProgramItem, LmsProgramItem.id == LmsProgramItemProgress.item_id)
        .join(TeamMember, TeamMember.user_id == LmsProgramAssignment.user_id)
        .join(Team, Team.id == TeamMember.team_id)
        .outerjoin(
            LmsProgramTeamItemProgress,
            (LmsProgramTeamItemProgress.item_id == LmsProgramItem.id)
            & (LmsProgramTeamItemProgress.team_id == Team.id),
        )
        .where(
            LmsProgramItem.item_type == "team_setup",
            Team.cohort_id == LmsProgramAssignment.cohort_id,
            or_(
                LmsProgramTeamItemProgress.id.is_(None),
                LmsProgramTeamItemProgress.status == "pending",
            ),
        )
    )).all()
    for item_id, user_id, team_id in team_setup_rows:
        if (user_id, item_id) in seen:
            continue
        seen.add((user_id, item_id))
        event = await award_points(
            db,
            user_id=user_id,
            source="program_item",
            points=PROGRAM_ITEM_POINTS,
            idempotency_key=str(item_id),
            ref={"item_id": str(item_id), "team_id": str(team_id), RECALC_SUFFIX: True},
        )
        if event is not None:
            awarded += 1
    return awarded


async def recalc_book_points(db: AsyncSession) -> int:
    """Award 15 for every existing book exercise response (once per key)."""
    rows = (await db.execute(
        select(
            LmsBookExerciseResponse.user_id,
            LmsBookExerciseResponse.book_id,
            LmsBookExerciseResponse.exercise_key,
            LmsBookExerciseResponse.chapter_key,
        )
    )).all()
    awarded = 0
    for user_id, book_id, exercise_key, chapter_key in rows:
        event = await award_points(
            db,
            user_id=user_id,
            source="book",
            points=BOOK_EXERCISE_POINTS,
            idempotency_key=book_exercise_points_key(book_id, exercise_key),
            ref={
                "book_id": str(book_id),
                "exercise_key": exercise_key,
                "chapter_key": chapter_key,
                RECALC_SUFFIX: True,
            },
        )
        if event is not None:
            awarded += 1
    return awarded


async def recalculate(db: AsyncSession) -> dict[str, int]:
    """Run every recalculation step in one transaction. Caller commits."""
    summary: dict[str, int] = {}
    summary["courses_awarded"] = await recalc_course_points(db)
    summary["legacy_quizzes_zeroed"] = await recalc_legacy_quiz_points(db)
    summary["missions_awarded"] = await recalc_mission_points(db)
    summary["live_quiz_adjusted"] = await recalc_live_quiz_points(db)
    summary["arcade_adjusted"] = await recalc_arcade_points(db)
    summary["program_items_awarded"] = await recalc_program_item_points(db)
    summary["book_exercises_awarded"] = await recalc_book_points(db)
    await db.flush()
    return summary


async def run(dry_run: bool = False) -> dict[str, int]:
    from app.db.session import AsyncSessionLocal

    async with AsyncSessionLocal() as db:
        summary = await recalculate(db)
        if dry_run:
            await db.rollback()
            print(f"[lms_recalculate_points] DRY RUN - would apply: {summary}; no changes written.")
        else:
            await db.commit()
            print(f"[lms_recalculate_points] applied: {summary}.")
        return summary


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--dry-run", action="store_true", help="Report what would happen; write nothing.")
    return p.parse_args(argv)


def main() -> None:
    args = parse_args()
    asyncio.run(run(dry_run=args.dry_run))


if __name__ == "__main__":
    main()
