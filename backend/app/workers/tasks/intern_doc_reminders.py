"""Daily scheduled task: remind recently accepted interns to sign their
internship letter and upload their CV + required documents.

Sends at most 2 automatic nudges per intern:
- 1st nudge: >= 3 days after acceptance (if still incomplete)
- 2nd nudge: >= 7 days after acceptance and >= 3 days after the 1st nudge

Tracked via existing `notifications` rows (`type = 'intern_docs_reminder'`)
so no extra schema migration is needed. Only targets active interns accepted
within the last 60 days so historical bulk-imported interns are never spammed.
"""

import logging
from datetime import date, datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import Date, cast, func, select

from app.db.session import AsyncSessionLocal
from app.models.enums import UserRole
from app.models.internship import InternProfile
from app.models.notification import Notification
from app.models.user import User
from app.services.internship.doc_reminders import (
    INTERN_DOCS_REMINDER_NOTIFICATION_TYPE,
    send_intern_docs_reminders,
)

logger = logging.getLogger(__name__)


async def send_intern_document_reminders(ctx: dict[str, Any]) -> dict[str, int]:
    """ARQ cron task run once daily."""
    now = datetime.now(timezone.utc)
    today = now.date()
    min_accepted_date = today - timedelta(days=60)
    first_nudge_cutoff = today - timedelta(days=3)

    async with AsyncSessionLocal() as db:
        accepted_expr = func.coalesce(
            InternProfile.letter_date,
            cast(InternProfile.created_at, Date),
        )
        rows = (
            await db.execute(
                select(User, accepted_expr.label("accepted_date"))
                .join(InternProfile, InternProfile.user_id == User.id)
                .where(
                    User.roles.any(UserRole.intern),
                    func.lower(func.coalesce(User.status, "active")) == "active",
                    accepted_expr >= min_accepted_date,
                    accepted_expr <= first_nudge_cutoff,
                )
            )
        ).all()

        if not rows:
            return {"sent_count": 0, "skipped_count": 0, "failed_count": 0, "total_checked": 0}

        candidate_ids = [u.id for u, _ in rows]
        notif_rows = (
            await db.execute(
                select(Notification.user_id, Notification.created_at)
                .where(
                    Notification.user_id.in_(candidate_ids),
                    Notification.type == INTERN_DOCS_REMINDER_NOTIFICATION_TYPE,
                )
                .order_by(Notification.created_at.desc())
            )
        ).all()

        reminder_history: dict[UUID, list[datetime]] = {}
        for uid, created_at in notif_rows:
            reminder_history.setdefault(uid, []).append(created_at)

        eligible_users: list[User] = []
        for user, accepted_date in rows:
            days_since_accepted = (today - accepted_date).days if isinstance(accepted_date, date) else 0
            sent_dates = reminder_history.get(user.id, [])
            if len(sent_dates) == 0 and days_since_accepted >= 3:
                eligible_users.append(user)
            elif len(sent_dates) == 1 and days_since_accepted >= 7:
                last_sent = sent_dates[0]
                if last_sent and last_sent.tzinfo is None:
                    last_sent = last_sent.replace(tzinfo=timezone.utc)
                if not last_sent or (now - last_sent) >= timedelta(days=3):
                    eligible_users.append(user)

        if not eligible_users:
            return {"sent_count": 0, "skipped_count": 0, "failed_count": 0, "total_checked": 0}

        summary = await send_intern_docs_reminders(db, eligible_users)
        await db.commit()
        logger.info("Auto intern doc reminders completed: %s", summary)
        return summary
