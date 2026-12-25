"""DEPRECATED (superseded by `scripts.lms_recalculate_points`, 2026-12).

Course quizzes now award 0 LMS leaderboard points (`QUIZ_PASS_POINTS == 0`).
Do not run this script to recalculate points — use:
    python -m scripts.lms_recalculate_points [--dry-run]

Legacy notes (P2-5, LMS Phase 2 Stage 2, 2026-08-10):
Backfill `first_score` and `point_events` for quiz passes that predate the
points ledger. Kept for historical reference and legacy test imports.
"""

from __future__ import annotations

import argparse
import asyncio
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.lms.course import ModuleItem
from app.models.lms.enrollment import ItemProgress
from app.services.lms.points import QUIZ_PASS_POINTS, award_points


async def backfill_quiz_points(db: AsyncSession) -> int:
    """Mints one migration-sourced point_events row per pre-existing passed
    quiz. Pure service function: flushes but never commits — that's the
    caller's job (run() below, or the `db` test fixture's rollback in
    tests). Returns the number of awards actually minted."""
    rows = (await db.execute(
        select(ItemProgress, ModuleItem)
        .join(ModuleItem, ModuleItem.id == ItemProgress.item_id)
        .where(
            ModuleItem.kind == "quiz",
            ItemProgress.status == "completed",
            ItemProgress.first_score.is_(None),
        )
    )).all()

    awarded = 0
    for progress, _item in rows:
        progress.first_score = progress.best_score
        progress.first_scored_at = progress.completed_at or datetime.now(timezone.utc)

        event = await award_points(
            db, user_id=progress.user_id, source="migration", points=QUIZ_PASS_POINTS,
            idempotency_key=str(progress.item_id),
            ref={"item_id": str(progress.item_id), "backfilled_from": "best_score"},
        )
        if event is not None:
            awarded += 1

    await db.flush()
    return awarded


async def run(dry_run: bool = False) -> int:
    from app.db.session import AsyncSessionLocal

    async with AsyncSessionLocal() as db:
        awarded = await backfill_quiz_points(db)
        if dry_run:
            await db.rollback()
            print(f"[lms_backfill_points] DRY RUN — would award {awarded} migration point_events row(s); "
                  f"no changes written.")
        else:
            await db.commit()
            print(f"[lms_backfill_points] awarded {awarded} migration point_events row(s).")
    return awarded


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--dry-run", action="store_true", help="Report what would happen; write nothing.")
    return p.parse_args(argv)


def main() -> None:
    args = parse_args()
    asyncio.run(run(dry_run=args.dry_run))


if __name__ == "__main__":
    main()
