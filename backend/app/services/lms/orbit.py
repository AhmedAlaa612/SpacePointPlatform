"""Orbit persistence service (2026-12):
- Track Lessons (>= 60%): +10 LMS pts once per unique lesson, marks today completed, +100 per 7d streak, +1000 once at 30d.
- Daily Energy / Fuel tank (max 5, resets at 00:00 Asia/Dubai; -1 per wrong answer in track lessons; wrong answers never consume points).
- Daily Mission: once per Asia/Dubai day (>= 60%): +10 LMS pts, marks today completed for streak (+100/+1000 bonuses), and restores +2 energy (capped at 5). Does not consume energy or points.
- Leitner Spaced Repetition queue (boxes 1..4 with 1, 3, 7, 14 day intervals) + append-only question attempts telemetry.
- Per-user Email Reminder preferences in the user's selected IANA timezone.
"""

from __future__ import annotations

import html
import uuid
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException, status
from sqlalchemy import delete, func, insert, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.lms.orbit import (
    OrbitDailyCompletion,
    OrbitDailyFuel,
    OrbitLesson,
    OrbitLessonCompletion,
    OrbitQuestion,
    OrbitQuestionAttempt,
    OrbitReminderPref,
    OrbitReviewItem,
)
from app.models.lms.points import PointEvent
from app.models.user import User
from app.services.lms.points import (
    ORBIT_DAILY_POINTS,
    ORBIT_LESSON_POINTS,
    ORBIT_MILESTONE_BONUS_POINTS,
    ORBIT_MILESTONE_DAYS,
    ORBIT_STREAK_BONUS_POINTS,
    ORBIT_STREAK_WEEK_DAYS,
    award_points,
)

ORBIT_POINTS_SOURCE = "orbit"
ORBIT_MILESTONE_KEY = "milestone30"
ORBIT_TIMEZONE_NAME = "Asia/Dubai"
ORBIT_MAX_FUEL = 5
ORBIT_DAILY_MISSION_REFUEL = 2
ORBIT_PASS_MIN_ACCURACY = 0.6
ORBIT_REVIEW_INTERVALS = (1, 3, 7, 14)
ORBIT_MAX_REVIEW_BOX = len(ORBIT_REVIEW_INTERVALS)
ORBIT_AUTO_REMINDER_MINUTE = 19 * 60  # 19:00 GST when mode="auto"

try:
    ORBIT_TZ = ZoneInfo(ORBIT_TIMEZONE_NAME)
except ZoneInfoNotFoundError:
    # Asia/Dubai is permanently UTC+4 with no DST.
    ORBIT_TZ = timezone(timedelta(hours=4))


def orbit_now() -> datetime:
    return datetime.now(ORBIT_TZ)


def _today() -> date:
    return orbit_now().date()


def _next_midnight_iso(today: date) -> str:
    next_day = today + timedelta(days=1)
    midnight = datetime.combine(next_day, time(0, 0), tzinfo=ORBIT_TZ)
    return midnight.astimezone(timezone.utc).isoformat()


async def _completion_dates(db: AsyncSession, *, user_id: uuid.UUID, today: date) -> set[date]:
    rows = (await db.execute(
        select(OrbitDailyCompletion.activity_date).where(
            OrbitDailyCompletion.user_id == user_id,
            OrbitDailyCompletion.activity_date <= today,
        )
    )).scalars().all()
    return set(rows)


def _active_streak(dates: set[date], *, today: date) -> int:
    """Consecutive completed days ending today (if completed) or yesterday
    (still alive today, not yet done). A missed day drops it to 0."""
    anchor = today if today in dates else today - timedelta(days=1)
    if anchor not in dates:
        return 0
    streak = 0
    cursor = anchor
    while cursor in dates:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


async def _orbit_points(db: AsyncSession, *, user_id: uuid.UUID) -> int:
    total = await db.scalar(
        select(func.coalesce(func.sum(PointEvent.points), 0)).where(
            PointEvent.user_id == user_id,
            PointEvent.source == ORBIT_POINTS_SOURCE,
        )
    )
    return int(total or 0)


async def _record_question_attempts(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    mode: str,
    reviews: list[dict],
    default_lesson_id: str = "",
) -> None:
    if not reviews:
        return
    lesson_map: dict[str, str] = {}
    q_ids = [str(r["question_id"]) for r in reviews if r.get("question_id")]
    if q_ids:
        rows = (await db.execute(
            select(OrbitQuestion.id, OrbitQuestion.lesson_id).where(OrbitQuestion.id.in_(q_ids))
        )).all()
        lesson_map = {str(r.id): str(r.lesson_id) for r in rows}
    now_utc = datetime.now(timezone.utc)
    values = []
    for r in reviews:
        if not r.get("question_id"):
            continue
        raw_choice = r.get("choice_index")
        raw_dur = r.get("duration_sec")
        values.append({
            "id": uuid.uuid4(),
            "user_id": user_id,
            "question_id": str(r["question_id"]),
            "lesson_id": lesson_map.get(str(r["question_id"]), default_lesson_id),
            "mode": mode,
            "correct": bool(r.get("correct")),
            "choice_index": int(raw_choice) if raw_choice is not None else None,
            "duration_sec": max(0, min(900, int(raw_dur))) if raw_dur is not None else None,
            "created_at": now_utc,
        })
    if values:
        await db.execute(insert(OrbitQuestionAttempt), values)


async def _get_or_create_today_fuel(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    today: date,
) -> OrbitDailyFuel:
    row = (await db.execute(
        select(OrbitDailyFuel).where(
            OrbitDailyFuel.user_id == user_id,
            OrbitDailyFuel.activity_date == today,
        )
    )).scalars().first()
    if row is not None:
        return row
    try:
        async with db.begin_nested():
            row = OrbitDailyFuel(
                id=uuid.uuid4(),
                user_id=user_id,
                activity_date=today,
                fuel=ORBIT_MAX_FUEL,
                refueled_today=False,
                updated_at=datetime.now(timezone.utc),
            )
            db.add(row)
            await db.flush()
            return row
    except IntegrityError:
        row = (await db.execute(
            select(OrbitDailyFuel).where(
                OrbitDailyFuel.user_id == user_id,
                OrbitDailyFuel.activity_date == today,
            )
        )).scalars().one()
        return row


async def _apply_review_outcomes(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    today: date,
    reviews: list[dict],
) -> None:
    if not reviews:
        return
    # Deduplicate by question_id (keep last outcome in batch)
    deduped: dict[str, dict] = {}
    for outcome in reviews:
        qid = outcome.get("question_id")
        if qid:
            deduped[str(qid)] = outcome
    reviews_list = list(deduped.values())
    if not reviews_list:
        return
    q_ids = [r["question_id"] for r in reviews_list]
    existing_rows = (await db.execute(
        select(OrbitReviewItem).where(
            OrbitReviewItem.user_id == user_id,
            OrbitReviewItem.question_id.in_(q_ids),
        )
    )).scalars().all()
    by_qid = {row.question_id: row for row in existing_rows}
    now_utc = datetime.now(timezone.utc)

    for outcome in reviews_list:
        qid = outcome["question_id"]
        correct = bool(outcome["correct"])
        existing = by_qid.get(qid)
        if not correct:
            due = today + timedelta(days=ORBIT_REVIEW_INTERVALS[0])
            if existing is None:
                try:
                    async with db.begin_nested():
                        row = OrbitReviewItem(
                            id=uuid.uuid4(),
                            user_id=user_id,
                            question_id=qid,
                            box=1,
                            due_date=due,
                            lapses=1,
                            updated_at=now_utc,
                        )
                        db.add(row)
                        await db.flush()
                        by_qid[qid] = row
                except IntegrityError:
                    existing = (await db.execute(
                        select(OrbitReviewItem).where(
                            OrbitReviewItem.user_id == user_id,
                            OrbitReviewItem.question_id == qid,
                        )
                    )).scalars().first()
                    if existing is not None:
                        existing.box = 1
                        existing.due_date = due
                        existing.lapses = int(existing.lapses or 0) + 1
                        existing.updated_at = now_utc
                        by_qid[qid] = existing
            else:
                existing.box = 1
                existing.due_date = due
                existing.lapses = int(existing.lapses or 0) + 1
                existing.updated_at = now_utc
        elif existing is not None:
            next_box = int(existing.box or 1) + 1
            if next_box > ORBIT_MAX_REVIEW_BOX:
                await db.execute(
                    delete(OrbitReviewItem).where(OrbitReviewItem.id == existing.id)
                )
                by_qid.pop(qid, None)
            else:
                existing.box = next_box
                existing.due_date = today + timedelta(days=ORBIT_REVIEW_INTERVALS[next_box - 1])
                existing.updated_at = now_utc


async def _build_state(db: AsyncSession, *, user_id: uuid.UUID, today: date) -> dict:
    dates = await _completion_dates(db, user_id=user_id, today=today)
    completed_today = today in dates
    streak = _active_streak(dates, today=today)
    milestone_earned = (
        await db.scalar(
            select(PointEvent.id).where(
                PointEvent.user_id == user_id,
                PointEvent.source == ORBIT_POINTS_SOURCE,
                PointEvent.idempotency_key == ORBIT_MILESTONE_KEY,
            )
        )
    ) is not None
    week = [
        {
            "date": day.isoformat(),
            "completed": day in dates,
            "is_today": day == today,
        }
        for day in (today - timedelta(days=offset) for offset in range(6, -1, -1))
    ]

    fuel_row = (await db.execute(
        select(OrbitDailyFuel).where(
            OrbitDailyFuel.user_id == user_id,
            OrbitDailyFuel.activity_date == today,
        )
    )).scalars().first()
    fuel_val = max(0, min(ORBIT_MAX_FUEL, int(fuel_row.fuel))) if fuel_row is not None else ORBIT_MAX_FUEL
    refueled_today = bool(fuel_row.refueled_today) if fuel_row is not None else False
    daily_mission_used_today = bool(fuel_row.daily_mission_used or fuel_row.refueled_today) if fuel_row is not None else False

    lesson_rows = (await db.execute(
        select(OrbitLessonCompletion)
        .where(OrbitLessonCompletion.user_id == user_id)
        .order_by(OrbitLessonCompletion.completed_at.asc())
    )).scalars().all()
    completed_lessons = [
        {
            "lesson_id": row.lesson_id,
            "track_id": row.track_id,
            "passed": bool(row.passed),
            "best_correct": int(row.best_correct or 0),
            "best_total": int(row.best_total or 0),
            "attempts_count": int(row.attempts_count or 1),
        }
        for row in lesson_rows
    ]

    review_rows = (await db.execute(
        select(OrbitReviewItem)
        .where(
            OrbitReviewItem.user_id == user_id,
            OrbitReviewItem.due_date <= today,
        )
        .order_by(OrbitReviewItem.due_date.asc(), OrbitReviewItem.lapses.desc())
    )).scalars().all()
    due_reviews = [
        {
            "question_id": row.question_id,
            "box": int(row.box),
            "due_date": row.due_date.isoformat(),
            "lapses": int(row.lapses),
        }
        for row in review_rows
    ]

    user_email = await db.scalar(select(User.email).where(User.id == user_id))
    pref = await db.get(OrbitReminderPref, user_id)
    reminder = {
        "enabled": bool(pref.enabled) if pref is not None else False,
        "reminder_minute": int(pref.reminder_minute) if pref is not None else 1200,
        "timezone": (pref.timezone if pref is not None and pref.timezone else "UTC"),
        "email": user_email,
        "last_reminded_date": pref.last_reminded_date.isoformat() if pref is not None and pref.last_reminded_date else None,
    }

    return {
        "completed_today": completed_today,
        "streak": streak,
        "orbit_points": await _orbit_points(db, user_id=user_id),
        "milestone_earned": milestone_earned,
        "week": week,
        "today_date": today.isoformat(),
        "timezone": ORBIT_TIMEZONE_NAME,
        "resets_at": _next_midnight_iso(today),
        "fuel": fuel_val,
        "max_fuel": ORBIT_MAX_FUEL,
        "refueled_today": refueled_today,
        "daily_mission_used_today": daily_mission_used_today,
        "completed_lessons": completed_lessons,
        "due_reviews": due_reviews,
        "reminder": reminder,
    }


async def get_orbit_state(db: AsyncSession, *, user_id: uuid.UUID) -> dict:
    return await _build_state(db, user_id=user_id, today=_today())


async def spend_fuel(db: AsyncSession, *, user_id: uuid.UUID) -> dict:
    today = _today()
    fuel_row = await _get_or_create_today_fuel(db, user_id=user_id, today=today)
    spent = False
    if fuel_row.fuel > 0:
        fuel_row.fuel = max(0, int(fuel_row.fuel) - 1)
        fuel_row.updated_at = datetime.now(timezone.utc)
        spent = True
    await db.flush()
    state = await _build_state(db, user_id=user_id, today=today)
    return {**state, "spent": spent}


async def _secure_day_and_award_streak_bonuses(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    today: date,
    now_utc: datetime,
) -> tuple[bool, int, int]:
    """Record today's streak completion once and evaluate 7-day / 30-day bonuses."""
    day_completed_now = False
    try:
        async with db.begin_nested():
            await db.execute(
                insert(OrbitDailyCompletion).values(
                    id=uuid.uuid4(),
                    user_id=user_id,
                    activity_date=today,
                    created_at=now_utc,
                )
            )
            day_completed_now = True
    except IntegrityError:
        day_completed_now = False

    dates = await _completion_dates(db, user_id=user_id, today=today)
    streak = _active_streak(dates, today=today)

    weekly_awarded = 0
    if streak > 0 and streak % ORBIT_STREAK_WEEK_DAYS == 0:
        event = await award_points(
            db,
            user_id=user_id,
            source=ORBIT_POINTS_SOURCE,
            points=ORBIT_STREAK_BONUS_POINTS,
            idempotency_key=f"week:{today.isoformat()}",
            ref={"kind": "streak_7", "date": today.isoformat(), "streak": streak},
        )
        if event is not None:
            weekly_awarded = ORBIT_STREAK_BONUS_POINTS

    milestone_awarded = 0
    if streak >= ORBIT_MILESTONE_DAYS:
        event = await award_points(
            db,
            user_id=user_id,
            source=ORBIT_POINTS_SOURCE,
            points=ORBIT_MILESTONE_BONUS_POINTS,
            idempotency_key=ORBIT_MILESTONE_KEY,
            ref={"kind": "streak_30", "date": today.isoformat(), "streak": streak},
        )
        if event is not None:
            milestone_awarded = ORBIT_MILESTONE_BONUS_POINTS

    return day_completed_now, weekly_awarded, milestone_awarded


async def complete_lesson(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    lesson_id: str,
    track_id: str,
    correct: int,
    total: int,
    reviews: list[dict],
) -> dict:
    today = _today()
    now_utc = datetime.now(timezone.utc)

    lesson = (
        await db.execute(
            select(OrbitLesson).where(
                OrbitLesson.id == lesson_id,
                OrbitLesson.is_active.is_(True),
            )
        )
    ).scalars().first()
    if lesson is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Orbit lesson not found")
    canonical_track_id = lesson.track_id

    effective_total = len(reviews) if reviews else max(0, int(total))
    effective_correct = sum(1 for r in reviews if r.get("correct")) if reviews else max(0, min(int(correct), effective_total))
    accuracy = (effective_correct / effective_total) if effective_total > 0 else 0.0
    passed = effective_total > 0 and accuracy >= ORBIT_PASS_MIN_ACCURACY

    row = (await db.execute(
        select(OrbitLessonCompletion).where(
            OrbitLessonCompletion.user_id == user_id,
            OrbitLessonCompletion.lesson_id == lesson_id,
        )
    )).scalars().first()

    if row is None:
        try:
            async with db.begin_nested():
                db.add(
                    OrbitLessonCompletion(
                        id=uuid.uuid4(),
                        user_id=user_id,
                        lesson_id=lesson_id,
                        track_id=canonical_track_id,
                        passed=passed,
                        best_correct=effective_correct,
                        best_total=effective_total,
                        attempts_count=1,
                        completed_at=now_utc if passed else None,
                        last_attempted_at=now_utc,
                    )
                )
                await db.flush()
        except IntegrityError:
            row = (await db.execute(
                select(OrbitLessonCompletion).where(
                    OrbitLessonCompletion.user_id == user_id,
                    OrbitLessonCompletion.lesson_id == lesson_id,
                )
            )).scalars().first()
    if row is not None:
        was_passed = bool(row.passed)
        row.attempts_count = int(row.attempts_count or 0) + 1
        row.last_attempted_at = now_utc
        row.passed = bool(was_passed or passed)
        if passed and (not was_passed or row.completed_at is None):
            row.completed_at = now_utc
        prev_ratio = (row.best_correct / row.best_total) if row.best_total else 0.0
        new_ratio = accuracy if effective_total > 0 else 0.0
        if (effective_total > 0 and new_ratio >= prev_ratio) or (row.best_total == 0 and effective_total > 0):
            row.best_correct = max(int(row.best_correct or 0), effective_correct) if effective_total == row.best_total else effective_correct
            row.best_total = effective_total

    await _apply_review_outcomes(db, user_id=user_id, today=today, reviews=reviews)
    await _record_question_attempts(db, user_id=user_id, mode="lesson", reviews=reviews, default_lesson_id=lesson_id)

    lesson_awarded = 0
    weekly_awarded = 0
    milestone_awarded = 0
    day_completed_now = False

    if passed:
        event = await award_points(
            db,
            user_id=user_id,
            source=ORBIT_POINTS_SOURCE,
            points=ORBIT_LESSON_POINTS,
            idempotency_key=f"lesson:{lesson_id}",
            ref={"kind": "lesson", "lesson_id": lesson_id, "track_id": canonical_track_id, "date": today.isoformat()},
        )
        if event is not None:
            lesson_awarded = ORBIT_LESSON_POINTS

        day_completed_now, weekly_awarded, milestone_awarded = await _secure_day_and_award_streak_bonuses(
            db, user_id=user_id, today=today, now_utc=now_utc
        )

    await db.flush()
    state = await _build_state(db, user_id=user_id, today=today)
    return {
        **state,
        "passed": passed,
        "awarded_points": lesson_awarded + weekly_awarded + milestone_awarded,
        "lesson_points_awarded": lesson_awarded,
        "weekly_bonus_awarded": weekly_awarded,
        "milestone_bonus_awarded": milestone_awarded,
        "day_completed_now": day_completed_now,
    }


async def record_reviews(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    reviews: list[dict],
) -> dict:
    today = _today()
    await _apply_review_outcomes(db, user_id=user_id, today=today, reviews=reviews)
    await db.flush()
    return await _build_state(db, user_id=user_id, today=today)


async def complete_daily_mission(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    correct: int | None = None,
    total: int | None = None,
    reviews: list[dict] | None = None,
) -> dict:
    """Daily Mission (once per Dubai day, >= 60%): awards +10 LMS points,
    counts toward today's streak (+100 / +1000 bonuses), and restores +2 energy
    (capped at 5). Never consumes energy or points."""
    today = _today()
    now_utc = datetime.now(timezone.utc)
    fuel_row = await _get_or_create_today_fuel(db, user_id=user_id, today=today)
    already_used = bool(fuel_row.daily_mission_used or fuel_row.refueled_today)

    fuel_refilled = 0
    passed = False
    daily_awarded = 0
    weekly_awarded = 0
    milestone_awarded = 0
    if not already_used:
        effective_total = len(reviews) if reviews else max(0, int(total or 0))
        effective_correct = sum(1 for r in reviews if r.get("correct")) if reviews else max(0, min(int(correct or 0), effective_total))
        accuracy = (effective_correct / effective_total) if effective_total > 0 else 0.0
        passed = effective_total > 0 and accuracy >= ORBIT_PASS_MIN_ACCURACY

        fuel_row.daily_mission_used = True
        fuel_row.updated_at = now_utc
        if passed:
            if not fuel_row.refueled_today:
                before = int(fuel_row.fuel)
                fuel_row.fuel = min(ORBIT_MAX_FUEL, before + ORBIT_DAILY_MISSION_REFUEL)
                fuel_row.refueled_today = True
                fuel_refilled = fuel_row.fuel - before

            event = await award_points(
                db,
                user_id=user_id,
                source=ORBIT_POINTS_SOURCE,
                points=ORBIT_DAILY_POINTS,
                idempotency_key=f"daily:{today.isoformat()}",
                ref={"kind": "daily", "date": today.isoformat()},
            )
            if event is not None:
                daily_awarded = ORBIT_DAILY_POINTS

            _day_completed_now, weekly_awarded, milestone_awarded = await _secure_day_and_award_streak_bonuses(
                db, user_id=user_id, today=today, now_utc=now_utc
            )

        if reviews:
            await _apply_review_outcomes(db, user_id=user_id, today=today, reviews=reviews)
            await _record_question_attempts(db, user_id=user_id, mode="daily", reviews=reviews)

    await db.flush()
    state = await _build_state(db, user_id=user_id, today=today)
    return {
        **state,
        "passed": passed,
        "already_used_today": already_used,
        "awarded_points": daily_awarded + weekly_awarded + milestone_awarded,
        "daily_points_awarded": daily_awarded,
        "weekly_bonus_awarded": weekly_awarded,
        "milestone_bonus_awarded": milestone_awarded,
        "fuel_refilled": fuel_refilled,
    }


def _sanitize_iana_tz(tz_name: str | None) -> str:
    candidate = (tz_name or "").strip() or "UTC"
    if len(candidate) > 64:
        return "UTC"
    try:
        ZoneInfo(candidate)
        return candidate
    except (ZoneInfoNotFoundError, ValueError):
        return "UTC"


async def update_reminder_pref(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    enabled: bool,
    reminder_minute: int,
    timezone_name: str = "UTC",
) -> dict:
    clean_tz = _sanitize_iana_tz(timezone_name)
    pref = await db.get(OrbitReminderPref, user_id)
    now_utc = datetime.now(timezone.utc)
    if pref is None:
        pref = OrbitReminderPref(
            user_id=user_id,
            enabled=enabled,
            mode="fixed" if enabled else "off",
            reminder_minute=reminder_minute,
            timezone=clean_tz,
            updated_at=now_utc,
        )
        db.add(pref)
    else:
        pref.enabled = enabled
        pref.mode = "fixed" if enabled else "off"
        pref.reminder_minute = reminder_minute
        pref.timezone = clean_tz
        pref.updated_at = now_utc
    await db.flush()
    return await _build_state(db, user_id=user_id, today=_today())


def build_orbit_reminder_email(*, first_name: str, streak: int, orbit_points: int) -> tuple[str, str]:
    safe_first_name = html.escape(first_name or "Learner")
    portal_url = f"{settings.FRONTEND_URL.rstrip('/')}/learn/orbit"
    if streak > 0:
        subject = f"SpacePoint Orbit — Keep your {streak}-day streak alive"
        headline = f"Your {streak}-day Orbit streak is waiting"
    else:
        subject = "SpacePoint Orbit — Finish an Orbit lesson today"
        headline = "Your next Orbit lesson is ready"

    body = f"""<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#f6f4f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1f162c;">
  <table role="presentation" width="100%" style="max-width:540px;margin:0 auto;background:#ffffff;border:1px solid #e4dfd8;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:28px 28px 20px;border-bottom:1px solid #edeae6;">
        <div style="font-size:11px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;color:#653f84;">SPACEPOINT ORBIT</div>
        <h1 style="margin:10px 0 6px;font-size:20px;line-height:1.3;color:#1f162c;">{headline}</h1>
        <p style="margin:0;font-size:14px;color:#5c5369;">Hi {safe_first_name}, complete a track lesson today to keep your Orbit going.</p>
      </td>
    </tr>
    <tr>
      <td style="padding:20px 28px 26px;">
        <p style="margin:0 0 16px;font-size:13.5px;line-height:1.6;color:#413752;">
          Passing a lesson earns <strong>+10 LMS pts</strong>, secures today&apos;s streak, and builds toward <strong>+100 pts</strong> on every 7-day streak. Your current Orbit score is <strong>{orbit_points} pts</strong>.
        </p>
        <a href="{portal_url}" style="display:inline-block;padding:11px 20px;border-radius:10px;background:#653f84;color:#ffffff;text-decoration:none;font-weight:700;font-size:13.5px;">Open Orbit</a>
      </td>
    </tr>
  </table>
</body>
</html>"""
    return subject, body
