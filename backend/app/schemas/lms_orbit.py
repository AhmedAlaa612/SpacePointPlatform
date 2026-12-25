"""Orbit daily mission, energy/fuel, lesson progress, spaced repetition, and email reminder schemas."""

from pydantic import BaseModel, ConfigDict, Field


class OrbitWeekDayOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date: str
    completed: bool
    is_today: bool


class OrbitLessonProgressOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lesson_id: str
    track_id: str
    passed: bool = True
    best_correct: int
    best_total: int
    attempts_count: int


class OrbitReviewItemOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question_id: str
    box: int
    due_date: str
    lapses: int


class OrbitReminderPrefOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool
    reminder_minute: int
    timezone: str
    email: str | None = None
    last_reminded_date: str | None = None


class OrbitStateOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    completed_today: bool
    streak: int
    orbit_points: int
    milestone_earned: bool
    week: list[OrbitWeekDayOut]
    today_date: str
    timezone: str
    resets_at: str
    fuel: int
    max_fuel: int
    refueled_today: bool
    daily_mission_used_today: bool = False
    completed_lessons: list[OrbitLessonProgressOut]
    due_reviews: list[OrbitReviewItemOut]
    reminder: OrbitReminderPrefOut


class OrbitReviewOutcomeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question_id: str = Field(..., min_length=1, max_length=120)
    correct: bool
    choice_index: int | None = Field(default=None, ge=0, le=50)
    duration_sec: int | None = Field(default=None, ge=0, le=900)


class OrbitDailyCompleteIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    correct: int | None = Field(default=None, ge=0)
    total: int | None = Field(default=None, ge=0)
    reviews: list[OrbitReviewOutcomeIn] = Field(default_factory=list)


class OrbitDailyCompleteOut(OrbitStateOut):
    model_config = ConfigDict(extra="forbid")
    passed: bool = False
    already_used_today: bool = False
    awarded_points: int = 0
    daily_points_awarded: int = 0
    weekly_bonus_awarded: int = 0
    milestone_bonus_awarded: int = 0
    fuel_refilled: int = 0


class OrbitLessonCompleteOut(OrbitStateOut):
    model_config = ConfigDict(extra="forbid")
    passed: bool = True
    awarded_points: int = 0
    lesson_points_awarded: int = 0
    weekly_bonus_awarded: int = 0
    milestone_bonus_awarded: int = 0
    day_completed_now: bool = False


class OrbitFuelSpendOut(OrbitStateOut):
    model_config = ConfigDict(extra="forbid")
    spent: bool = True


class OrbitLessonCompleteIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    track_id: str = Field(..., min_length=1, max_length=80)
    correct: int = Field(default=0, ge=0)
    total: int = Field(default=0, ge=0)
    reviews: list[OrbitReviewOutcomeIn] = Field(default_factory=list)


class OrbitReviewBatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reviews: list[OrbitReviewOutcomeIn] = Field(default_factory=list)


class OrbitReminderUpdateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool
    reminder_minute: int = Field(default=1200, ge=0, le=1439)
    timezone: str = Field(default="UTC", min_length=1, max_length=64)
