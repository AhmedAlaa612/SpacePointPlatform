"""Orbit daily mission email reminder background task.

Runs every 15/30 minutes via ARQ cron, checks users with `orbit_reminder_prefs.enabled = true`,
evaluates the user's configured local timezone (`pref.timezone`) and chosen minute-of-day,
skips anyone who already completed today's Daily Mission, skips anyone whose `last_reminded_date`
matches their local date today, and sends at most ONE reminder email per email address per day.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import func, select

from app.db.session import AsyncSessionLocal
from app.models.lms.orbit import OrbitDailyCompletion, OrbitReminderPref
from app.models.lms.points import PointEvent
from app.models.user import User
from app.services.email import try_send_email
from app.services.lms.orbit import (
    ORBIT_POINTS_SOURCE,
    _active_streak,
    _today,
    build_orbit_reminder_email,
)
from app.services.notification import create_notification

logger = logging.getLogger(__name__)


def _user_local_now(tz_name: str | None) -> datetime:
    try:
        return datetime.now(ZoneInfo((tz_name or "").strip() or "UTC"))
    except (ZoneInfoNotFoundError, ValueError):
        return datetime.now(timezone.utc)


async def send_orbit_daily_reminders(ctx: dict | None = None) -> dict[str, Any]:
    mission_today = _today()

    sent_count = 0
    skipped_done = 0
    skipped_window = 0
    skipped_duplicate_email = 0
    failed_count = 0

    async with AsyncSessionLocal() as db:
        rows = (await db.execute(
            select(OrbitReminderPref, User)
            .join(User, User.id == OrbitReminderPref.user_id)
            .where(
                OrbitReminderPref.enabled.is_(True),
                User.status == "active",
                User.email.isnot(None),
            )
        )).all()

        done_today_ids = set(
            (await db.execute(
                select(OrbitDailyCompletion.user_id).where(
                    OrbitDailyCompletion.activity_date == mission_today,
                )
            )).scalars().all()
        )

        # Prevent duplicate emails to the same address if multiple test/user rows share an email on the same UTC/local day.
        already_reminded_emails: set[str] = set()

        for pref, user in rows:
            try:
                user_now = _user_local_now(pref.timezone)
                user_today = user_now.date()
                now_minute = user_now.hour * 60 + user_now.minute

                if pref.last_reminded_date == user_today:
                    continue
                if user.id in done_today_ids:
                    skipped_done += 1
                    continue
                if now_minute < (1200 if pref.reminder_minute is None else int(pref.reminder_minute)):
                    skipped_window += 1
                    continue

                email_norm = (user.email or "").strip().lower()
                if not email_norm or email_norm in already_reminded_emails:
                    skipped_duplicate_email += 1
                    continue

                # Also check DB across accounts sharing this lowercase email for user_today.
                existing_for_email = await db.scalar(
                    select(OrbitReminderPref.user_id)
                    .join(User, User.id == OrbitReminderPref.user_id)
                    .where(
                        func.lower(User.email) == email_norm,
                        OrbitReminderPref.last_reminded_date == user_today,
                    )
                    .limit(1)
                )
                if existing_for_email is not None:
                    skipped_duplicate_email += 1
                    continue

                dates = set(
                    (await db.execute(
                        select(OrbitDailyCompletion.activity_date).where(
                            OrbitDailyCompletion.user_id == user.id,
                            OrbitDailyCompletion.activity_date <= mission_today,
                        )
                    )).scalars().all()
                )
                streak = _active_streak(dates, today=mission_today)
                points = int(
                    (await db.scalar(
                        select(func.coalesce(func.sum(PointEvent.points), 0)).where(
                            PointEvent.user_id == user.id,
                            PointEvent.source == ORBIT_POINTS_SOURCE,
                        )
                    ))
                    or 0
                )
                raw_name = (user.full_name or "").strip()
                first_name = (raw_name.split()[0] if raw_name else email_norm.split("@")[0]) or "Learner"
                subject, html_body = build_orbit_reminder_email(
                    first_name=first_name,
                    streak=streak,
                    orbit_points=points,
                )

                ok = await try_send_email(to=user.email, subject=subject, body=html_body, html=True)
                if not ok:
                    failed_count += 1
                    continue

                await create_notification(
                    db,
                    user_id=user.id,
                    title="Orbit lesson reminder",
                    body=(
                        f"Keep your {streak}-day Orbit streak alive by passing a track lesson today."
                        if streak > 0
                        else "Pass an Orbit track lesson today to earn +10 LMS points and start your streak."
                    ),
                    type="orbit_daily_reminder",
                    link="/learn/orbit",
                )
                pref.last_reminded_date = user_today
                await db.commit()
                already_reminded_emails.add(email_norm)
                sent_count += 1
            except Exception:
                await db.rollback()
                logger.exception("Orbit reminder failed for user %s", user.id)
                failed_count += 1

    summary = {
        "mission_date": mission_today.isoformat(),
        "sent": sent_count,
        "skipped_done": skipped_done,
        "skipped_window": skipped_window,
        "skipped_duplicate_email": skipped_duplicate_email,
        "failed": failed_count,
    }
    logger.info("Orbit daily reminders run: %s", summary)
    return summary
