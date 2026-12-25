"""Orbit persistence models (2026-12):
- OrbitDailyCompletion: one row per user per Asia/Dubai day for the Orbit daily streak (earned by passing a track lesson >= 60%).
- OrbitDailyFuel: daily 5-unit energy tank (resets naturally at 00:00 Asia/Dubai; +2 refill at most once/day via Daily Mission).
- OrbitLessonCompletion: persistent lesson completions and best quiz scores (+10 pts once per unique passed lesson).
- OrbitReviewItem: Leitner spaced-repetition queue (intervals 1, 3, 7, 14 days).
- OrbitReminderPref: per-user email reminder settings + last_reminded_date idempotency guard.
- OrbitTrack, OrbitLesson, OrbitQuestion, OrbitQuestionAttempt: database-backed Orbit curriculum and live answer telemetry.
"""

import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.db.base import Base


class OrbitDailyCompletion(Base):
    __tablename__ = "orbit_daily_completions"
    __table_args__ = (
        UniqueConstraint("user_id", "activity_date", name="uq_orbit_daily_user_date"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    activity_date = Column(Date, nullable=False)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class OrbitDailyFuel(Base):
    __tablename__ = "orbit_daily_fuel"
    __table_args__ = (
        UniqueConstraint("user_id", "activity_date", name="uq_orbit_fuel_user_date"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    activity_date = Column(Date, nullable=False)
    fuel = Column(Integer, nullable=False, default=5)
    refueled_today = Column(Boolean, nullable=False, default=False)
    daily_mission_used = Column(Boolean, nullable=False, default=False)
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class OrbitLessonCompletion(Base):
    __tablename__ = "orbit_lesson_completions"
    __table_args__ = (
        UniqueConstraint("user_id", "lesson_id", name="uq_orbit_lesson_user_lesson"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    lesson_id = Column(String(80), nullable=False)
    track_id = Column(String(80), nullable=False, index=True)
    passed = Column(Boolean, nullable=False, default=True)
    best_correct = Column(Integer, nullable=False, default=0)
    best_total = Column(Integer, nullable=False, default=0)
    attempts_count = Column(Integer, nullable=False, default=1)
    completed_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    last_attempted_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class OrbitReviewItem(Base):
    __tablename__ = "orbit_review_items"
    __table_args__ = (
        UniqueConstraint("user_id", "question_id", name="uq_orbit_review_user_question"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    question_id = Column(String(120), nullable=False)
    box = Column(Integer, nullable=False, default=1)
    due_date = Column(Date, nullable=False, index=True)
    lapses = Column(Integer, nullable=False, default=1)
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class OrbitReminderPref(Base):
    __tablename__ = "orbit_reminder_prefs"

    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    enabled = Column(Boolean, nullable=False, default=False)
    mode = Column(String(16), nullable=False, default="fixed")
    reminder_minute = Column(Integer, nullable=False, default=1200)  # 20:00 in user's selected timezone
    timezone = Column(String(64), nullable=False, default="UTC")
    last_reminded_date = Column(Date, nullable=True)
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class OrbitTrack(Base):
    __tablename__ = "orbit_tracks"

    id = Column(String(80), primary_key=True)
    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=False, default="")
    audience = Column(String(40), nullable=False, default="all")
    fields = Column(JSONB, nullable=False, default=list)
    color = Column(String(32), nullable=False, default="#653f84")
    sort_order = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class OrbitLesson(Base):
    __tablename__ = "orbit_lessons"

    id = Column(String(80), primary_key=True)
    track_id = Column(String(80), ForeignKey("orbit_tracks.id", ondelete="CASCADE"), nullable=False, index=True)
    unit_id = Column(String(80), nullable=True, index=True)
    unit_title = Column(String(200), nullable=True)
    unit_subtitle = Column(String(300), nullable=True)
    unit_sort_order = Column(Integer, nullable=False, default=0)
    title = Column(String(240), nullable=False)
    level = Column(String(40), nullable=False, default="explorer")
    minutes = Column(Integer, nullable=False, default=3)
    draw_count = Column(Integer, nullable=True)
    cards = Column(JSONB, nullable=False, default=list)
    sort_order = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class OrbitQuestion(Base):
    __tablename__ = "orbit_questions"

    id = Column(String(120), primary_key=True)
    lesson_id = Column(String(80), ForeignKey("orbit_lessons.id", ondelete="CASCADE"), nullable=False, index=True)
    kind = Column(String(24), nullable=False)
    prompt = Column(Text, nullable=False)
    explain = Column(Text, nullable=False, default="")
    hint = Column(Text, nullable=True)
    payload = Column(JSONB, nullable=False, default=dict)
    in_daily_pool = Column(Boolean, nullable=False, default=True)
    sort_order = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class OrbitQuestionAttempt(Base):
    __tablename__ = "orbit_question_attempts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    question_id = Column(String(120), nullable=False, index=True)
    lesson_id = Column(String(80), nullable=False, index=True)
    mode = Column(String(16), nullable=False, default="lesson")  # "lesson" | "daily"
    correct = Column(Boolean, nullable=False)
    choice_index = Column(Integer, nullable=True)
    duration_sec = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True)
