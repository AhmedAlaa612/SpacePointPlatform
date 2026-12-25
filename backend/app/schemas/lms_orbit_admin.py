"""Schemas for Ops & Instructor Orbit analytics, question bank authoring, and Excel import."""

from __future__ import annotations

import uuid
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class OrbitDailyBreakdownOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date: str
    active_students: int
    lessons_passed: int
    attempts: int
    accuracy_pct: float | None = None
    daily_refills_used: int
    minutes: float = 0.0


class OrbitHardestQuestionOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question_id: str
    lesson_id: str
    lesson_title: str
    track_title: str
    kind: str
    prompt: str
    attempts: int
    students: int
    accuracy_pct: float
    top_wrong_choice_index: int | None = None
    top_wrong_choice_label: str | None = None
    top_wrong_share_pct: float | None = None


class OrbitAdminOverviewOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    period: Literal["today", "week", "month"] = "today"
    period_start: str
    period_end: str
    active_students: int
    students_completed_today: int
    total_lessons_passed: int
    total_attempts: int
    avg_accuracy_pct: float | None = None
    avg_minutes_per_learner: float = 0.0
    daily_missions_used: int
    daily_missions_refueled: int
    active_questions: int
    daily_pool_questions: int
    daily_breakdown: list[OrbitDailyBreakdownOut] = Field(default_factory=list)
    hardest_questions: list[OrbitHardestQuestionOut] = Field(default_factory=list)


class OrbitStudentRowOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    user_id: uuid.UUID
    full_name: str
    email: str
    orbit_points: int
    streak: int
    completed_today: bool
    fuel: int
    daily_refill_used_today: bool
    lessons_passed: int
    total_attempts: int
    accuracy_pct: float | None = None
    days_active: int = 0
    period_window_days: int = 1
    minutes_spent: float = 0.0
    last_active_at: str | None = None


class OrbitLessonStatOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lesson_id: str
    track_id: str
    track_title: str
    lesson_title: str
    level: str
    question_count: int
    students_attempted: int
    students_passed: int
    pass_rate_pct: float | None = None
    avg_score_pct: float | None = None


class OrbitQuestionAdminOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    lesson_id: str
    lesson_title: str
    track_id: str
    track_title: str
    kind: str
    prompt: str
    explain: str
    hint: str | None = None
    payload: dict[str, Any] = Field(default_factory=dict)
    in_daily_pool: bool
    is_active: bool
    attempts: int = 0
    accuracy_pct: float | None = None
    lapses: int = 0


class OrbitQuestionCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lesson_id: str = Field(..., min_length=1, max_length=80)
    kind: Literal["mcq", "tf", "numeric", "slider", "order", "match"]
    prompt: str = Field(..., min_length=1, max_length=2000)
    explain: str = Field(default="", max_length=2000)
    hint: str | None = Field(default=None, max_length=1000)
    payload: dict[str, Any] = Field(default_factory=dict)
    in_daily_pool: bool = True


class OrbitQuestionUpdateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lesson_id: str | None = Field(default=None, min_length=1, max_length=80)
    kind: Literal["mcq", "tf", "numeric", "slider", "order", "match"] | None = None
    prompt: str | None = Field(default=None, min_length=1, max_length=2000)
    explain: str | None = Field(default=None, max_length=2000)
    hint: str | None = Field(default=None, max_length=1000)
    payload: dict[str, Any] | None = None
    in_daily_pool: bool | None = None
    is_active: bool | None = None


class OrbitImportPreviewRowOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    row_num: int
    lesson_id: str
    kind: str
    prompt: str
    in_daily_pool: bool
    status: Literal["new", "duplicate"]


class OrbitImportResultOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dry_run: bool
    created: int
    skipped_duplicates: int
    errors: list[str] = Field(default_factory=list)
    preview_rows: list[OrbitImportPreviewRowOut] = Field(default_factory=list)


class OrbitStudentLessonDetailOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lesson_id: str
    track_id: str
    track_title: str
    lesson_title: str
    passed: bool
    best_correct: int
    best_total: int
    attempts_count: int
    last_attempted_at: str | None = None


class OrbitStudentReviewDetailOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question_id: str
    prompt: str
    lesson_title: str
    box: int
    due_date: str
    lapses: int


class OrbitStudentDetailOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    user_id: uuid.UUID
    full_name: str
    email: str
    streak: int
    completed_today: bool
    orbit_points: int
    fuel: int
    max_fuel: int
    daily_mission_used_today: bool
    refueled_today: bool
    reminder_enabled: bool
    reminder_timezone: str
    lessons_passed: int
    lessons_attempted: int
    total_attempts: int
    accuracy_pct: float | None = None
    lessons: list[OrbitStudentLessonDetailOut] = Field(default_factory=list)
    due_reviews: list[OrbitStudentReviewDetailOut] = Field(default_factory=list)


class OrbitCatalogLookupLessonOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    track_id: str
    track_title: str
    title: str


class OrbitCohortOptionOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: uuid.UUID
    name: str
    program_name: str | None = None
    organization_id: uuid.UUID | None = None


class OrbitQuestionQualityItemOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question_id: str
    lesson_id: str
    lesson_title: str
    track_title: str
    kind: str
    prompt: str
    answers: int
    accuracy_pct: float
    flags: list[Literal["too-hard", "too-easy", "unused-option"]] = Field(default_factory=list)
    unused_options: list[str] = Field(default_factory=list)


class OrbitQuestionQualityOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    total_answers_analyzed: int
    total_questions_analyzed: int
    min_answers_threshold: int = 20
    min_option_answers_threshold: int = 30
    items: list[OrbitQuestionQualityItemOut] = Field(default_factory=list)
