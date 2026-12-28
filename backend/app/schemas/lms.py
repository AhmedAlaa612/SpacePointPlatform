"""LMS student-facing schemas (LM1-3).

The content models are the *second* enforcement of the §2 answer-leakage
guarantee. Every model is `extra="forbid"`, so a payload that retains
`is_correct` or `explanation` fails response validation instead of silently
passing — the leak the service-layer `student_view` already strips is caught
again at the response boundary (plan: "Pydantic response models on the student
routes enforce it a second time").
"""

from datetime import date, datetime, time
from typing import Any, Literal, Union
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.curriculum import PrerequisiteItemOut


class ContentText(BaseModel):
    model_config = ConfigDict(extra="forbid")
    body: str


class QuizOptionOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str


class QuizQuestionOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    prompt: str
    image_url: str | None = None
    options: list[QuizOptionOut]


class ContentQuiz(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pass_threshold: int
    questions: list[QuizQuestionOut]


class FlashcardCardOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    term: str
    definition: str


class ContentFlashcards(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = None
    cards: list[FlashcardCardOut]


class ContentVideo(BaseModel):
    model_config = ConfigDict(extra="forbid")
    transcode_status: str | None = None
    duration_seconds: int | None = None
    # The Video row's own id — needed by the player to call the generic
    # /videos/{video_id}/token|playlist|segment|key surface (routers/video.py),
    # which is keyed by video_id, not item_id. None only when no Video row
    # exists yet for this item (never uploaded), same case transcode_status
    # is already None for.
    video_id: str | None = None


class ContentAttachment(BaseModel):
    model_config = ConfigDict(extra="forbid")
    filename: str | None = None
    size_bytes: int | None = None


class ContentMission(BaseModel):
    """P5-5 — a mission embedded in a course module. `mission_title`/
    `mission_kind`/`points`/`attempt_status` are enriched by the router
    (mirrors ContentVideo's transcode_status — not stored in `content`
    itself, looked up fresh per request)."""
    model_config = ConfigDict(extra="forbid")
    mission_id: UUID
    variant_id: UUID | None = None
    mission_title: str | None = None
    mission_kind: str | None = None
    points: int | None = None
    attempt_status: str | None = None


class PracticeBlankOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str
    label: str | None = None
    hint: str | None = None
    validator_pattern: str | None = None
    correct_answer: str | None = None


class HardwareSelectorOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool = False
    default_address: str = "0x49"
    addresses: list[str] = []


class ContentPractice(BaseModel):
    model_config = ConfigDict(extra="forbid")
    template: str
    markdown: str | None = None
    instructions: str | None = None
    blanks: list[PracticeBlankOut] = []
    max_attempts: int = 3
    hardware_selector: HardwareSelectorOut | None = None


class ContentLab(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lab_type: Literal["uart", "i2c", "can", "spi"]
    title: str | None = None
    markdown: str | None = None
    instructions: str | None = None
    config: dict = Field(default_factory=dict)


ModuleContent = Union[
    ContentQuiz, ContentText, ContentFlashcards, ContentVideo, ContentAttachment, ContentMission,
    ContentPractice, ContentLab
]


# ── video checkpoints (timeline notes + mid-video quizzes, 2026-08-07) ───────

class CheckpointNoteOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    body: str


class CheckpointQuizOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question_type: Literal["mcq", "multiselect", "open"]
    prompt: str
    # None for open questions — nothing to choose from.
    options: list[QuizOptionOut] | None = None


CheckpointContent = Union[CheckpointNoteOut, CheckpointQuizOut]


class VideoCheckpointOut(BaseModel):
    id: UUID
    start_seconds: float
    end_seconds: float | None = None
    kind: Literal["note", "quiz"]
    content: CheckpointContent


class CheckpointAnswerIn(BaseModel):
    # int (mcq), list[int] (multiselect), or str (open) — validated against
    # the checkpoint's actual question_type server-side, same "don't trust
    # the client's own shape" posture as QuizAnswersIn.
    answer: int | list[int] | str


class CheckpointAnswerOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    # None for open questions (not graded) or if the student skipped.
    correct: bool | None = None
    explanation: str | None = None


# ── catalog / course outline (login-only) ───────────────────────────────────

class CourseCatalogOut(BaseModel):
    id: UUID
    title: str
    description: str | None = None
    kind: str
    image_url: str | None = None
    level: str | None = None
    track: str | None = None
    access_mode: str = "open"  # P1-7 — open|invite|paid
    enrolled: bool = False  # this caller's own active, unexpired enrollment
    locked: bool = False  # 7B-2 — unmet prerequisites; independent of access_mode
    # Public storefront pricing (2026-10) — integer minor units, same
    # convention as CourseDetailOut. NULL unless access_mode == "paid".
    price_cents: int | None = None
    currency: str = "usd"
    average_rating: float | None = None
    ratings_count: int = 0
    show_rating: bool = True




# ── my-courses dashboard (student, LMS redesign 2026-08-06) ────────────────

class DashboardStatsOut(BaseModel):
    in_progress: int
    total_enrolled: int
    modules_done: int


class ResumePointerOut(BaseModel):
    course_id: UUID
    course_title: str
    module_id: UUID
    module_title: str
    next_item_id: UUID | None = None
    mandatory_completed: int
    mandatory_total: int


class DashboardCourseOut(BaseModel):
    course_id: UUID
    title: str
    kind: str
    status: str  # not_started | in_progress | completed
    modules_done: int
    modules_total: int
    pct: int


class MyCoursesOut(BaseModel):
    stats: DashboardStatsOut
    resume: ResumePointerOut | None = None
    courses: list[DashboardCourseOut]


class ActivityItemOut(BaseModel):
    item_id: UUID
    item_title: str | None = None
    item_kind: str
    course_id: UUID
    course_title: str
    completed_at: datetime | None = None


class ModuleLockOut(BaseModel):
    module_id: UUID
    title: str | None = None
    position: int
    locked: bool
    mandatory_total: int
    mandatory_completed: int
    total_items: int = 0


class CourseDetailOut(BaseModel):
    id: UUID
    title: str
    description: str | None = None
    kind: str
    enrolled: bool
    completed: bool
    modules: list[ModuleLockOut]
    image_url: str | None = None
    outcomes: list[str] = []
    level: str | None = None
    track: str | None = None
    instructor_name: str | None = None
    instructor_title: str | None = None
    instructor_photo_url: str | None = None
    access_mode: str = "open"  # P1-7 — open|invite|paid, drives the CTA
    locked: bool = False  # 7B-2 — unmet prerequisites; independent of access_mode
    prerequisites: list[PrerequisiteItemOut] = []
    # Stage S — integer minor units, matching Stripe's unit_amount. NULL
    # unless access_mode == "paid".
    price_cents: int | None = None
    currency: str = "usd"
    average_rating: float | None = None
    ratings_count: int = 0
    show_rating: bool = True


    is_published: bool = True
    is_preview: bool = False


# ── enrollment ──────────────────────────────────────────────────────────────

class EnrollIn(BaseModel):
    course_id: UUID


class EnrollmentOut(BaseModel):
    id: UUID
    course_id: UUID
    source: str
    status: str
    created_at: datetime | None = None
    expires_at: datetime | None = None  # P1-3 — NULL means perpetual


# ── checkout (Stage S, Stripe) ───────────────────────────────────────────────

class CheckoutSessionOut(BaseModel):
    checkout_url: str


class CheckoutFulfillOut(BaseModel):
    status: str  # pending | paid | refunded | disputed | failed
    course_id: UUID | None = None
    learning_path_id: UUID | None = None
    book_id: UUID | None = None


# ── module read (enrolled student only) ─────────────────────────────────────

class ModuleItemOut(BaseModel):
    id: UUID
    kind: Literal["video", "text", "quiz", "flashcards", "attachment", "mission", "practice", "lab"]
    title: str | None = None
    position: int
    is_required: bool = True
    content: ModuleContent
    # this student's own per-item state, so the player can render progress
    status: str | None = None


class ModuleOut(BaseModel):
    id: UUID
    course_id: UUID
    title: str
    position: int
    items: list[ModuleItemOut]


# ── progress + quiz submission ──────────────────────────────────────────────

class ProgressIn(BaseModel):
    action: Literal[
        "video-watched", "text-viewed", "quiz-attempt", "quiz-skipped", "flashcards-skipped", "attachment-viewed",
        "practice-completed", "lab-completed"
    ]


class ProgressOut(BaseModel):
    status: str
    quiz_attempts: int
    best_score: float | None = None
    completed_at: datetime | None = None


class QuizAnswersIn(BaseModel):
    answers: list[int]


class QuizAnswerCheckIn(BaseModel):
    question_index: int
    answer: int


class QuizAnswerCheckOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    correct: bool
    explanation: str | None = None
    correct_text: str | None = None


class AttachmentUrlOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    url: str
    filename: str | None = None


class QuizReviewItemOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    prompt: str | None = None
    image_url: str | None = None
    selected: int
    correct: bool
    explanation: str | None = None
    correct_text: str | None = None


class QuizReviewOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    score: float
    passed: bool
    pass_threshold: int
    attempts: int
    best_score: float | None = None
    questions: list[QuizReviewItemOut]


# ── learning paths (self-paced ordered course sequences, 2026-08-08) ───────

class LearningPathCatalogOut(BaseModel):
    id: UUID
    title: str
    description: str | None = None
    image_url: str | None = None
    course_count: int
    mission_count: int
    total_duration_seconds: int
    pct: int
    # 2026-08-12 — "am I on this path", so the landing page can split
    # "your paths" from "explore". True iff the caller has an active
    # enrollment in at least one of the path's courses; `pct` alone can't
    # answer it (a freshly-started path is 0% but is still yours), which is
    # the same distinction `CourseCatalogOut.enrolled` already draws.
    enrolled: bool = False
    access_mode: str = "open"  # mirrors CourseCatalogOut.access_mode — open|invite|paid
    # Bundle pricing (2026-08-21) — null price_cents means not purchasable,
    # same convention as Course. `fully_owned` is true iff the caller already
    # has an active enrollment in every step's course, i.e. there's nothing
    # left for a bundle purchase to grant.
    price_cents: int | None = None
    currency: str = "usd"
    fully_owned: bool = False



class MyCertificateOut(BaseModel):
    """One earned LMS certificate (2026-08-13). `url` is signed at query
    time from bucket/file_path, the resolve_url pattern — never stored."""
    id: UUID
    type: str  # lms_course_completion | lms_path_completion
    title: str  # the course or learning path it was earned for
    course_id: UUID | None = None
    learning_path_id: UUID | None = None
    team_name: str | None = None
    issued_at: datetime | None = None
    url: str | None = None


class LearningPathStepOut(BaseModel):
    position: int
    course_id: UUID
    title: str
    kind: str
    state: Literal["done", "current", "mission", "locked"]
    pct: int
    modules_done: int
    modules_total: int


class LearningPathDetailOut(BaseModel):
    id: UUID
    title: str
    description: str | None = None
    image_url: str | None = None
    pct: int
    course_count: int
    mission_count: int
    total_duration_seconds: int
    steps: list[LearningPathStepOut]
    access_mode: str = "open"
    # True iff the caller already holds an active enrollment in at least one
    # step course — lets the client tell a genuine self-enrol ("Start path")
    # from an already-granted invite/paid path ("Continue"), which must
    # navigate straight to the next step instead of re-POSTing to `/start`.
    enrolled: bool = False
    price_cents: int | None = None
    currency: str = "usd"
    fully_owned: bool = False



# ── leaderboard (P2-4) — not wired into any student-facing page yet, D6 is
# still an open operator decision (PHASE2_EXECUTION_PLAN.md §2) ────────────

class LeaderboardEntryOut(BaseModel):
    rank: int
    user_id: UUID
    display_name: str
    points: int
    mascot_id: str | None = None


# ── my-programs (P4-3) — the cohort view a student cannot currently see ────

class MyProgramCourseOut(BaseModel):
    course_id: UUID
    title: str
    enrolled: bool
    progress_pct: int


class MyProgramOut(BaseModel):
    registration_id: UUID
    cohort_id: UUID
    program_name: str
    cohort_name: str
    starts_on: date | None = None
    ends_on: date | None = None
    location_name: str | None = None
    location_address: str | None = None
    instructor_name: str | None = None
    attended_sessions: int
    total_sessions: int
    courses: list[MyProgramCourseOut] = []
    missions: list = []  # Stage 5 fills this in; empty, not omitted, until then


# ── LMS Program checklist (2026-08-21 redesign) ─────────────────────────────

LmsProgramItemStatus = Literal["pending", "done", "awaiting_confirmation"]


class LmsSubmissionLink(BaseModel):
    """One entry in a multi-field or tabular submission."""
    label: str | None = Field(default=None, max_length=120)
    url: str | None = Field(default=None, max_length=512)
    text: str | None = Field(default=None, max_length=4000)
    tag: str | None = Field(default=None, max_length=120)
    values: dict[str, Any] | None = None


class LmsTableColumn(BaseModel):
    key: str = Field(min_length=1, max_length=80)
    label: str = Field(min_length=1, max_length=120)
    type: Literal["link", "text", "select"] = "text"
    options: list[str] | None = None
    required: bool = False


class LmsTableConfig(BaseModel):
    tag_label: str = Field(default="Platform", max_length=80)
    tags: list[str] = Field(default_factory=list)
    allow_custom_tags: bool = True
    columns: list[LmsTableColumn] = Field(default_factory=list)


class LmsSubmissionLinkLabel(BaseModel):
    """One entry in ops's own fixed field set for a `submission_multi_link`
    item (2026-09-14, "link" originally; text fields added 2026-09-16) —
    see `LmsProgramItem.submission_link_labels`'s own comment. `required`
    is ops's per-field checkbox: a required field blocks submission until
    it has an answer, an optional one doesn't. `field_type` decides whether
    the student sees a single-line link input or a multi-line text area —
    defaults to "link" so every field authored before this existed keeps
    behaving exactly as it did."""
    label: str = Field(min_length=1, max_length=80)
    required: bool = False
    field_type: Literal["text", "link"] = "link"


class LmsMissionSubStepOut(BaseModel):
    key: str
    label: str
    optional: bool = False
    done: bool = False


class LmsProgramChecklistItemOut(BaseModel):
    id: UUID
    position: int
    item_type: str
    title: str
    description: str | None = None
    optional: bool
    requires_confirmation: bool
    status: LmsProgramItemStatus
    # Resolved link, whatever the item type: a course id, a mission
    # attempt id (the ops-assigned run itself, never the mission catalog
    # entry), or the stored external_url — the frontend picks which by
    # `item_type`, same shape the Poster tab already established.
    course_id: UUID | None = None
    mission_attempt_id: UUID | None = None
    # mission_id/mission_kind: which route a mission_run item's "Continue"
    # link needs — design/operate attempts have their own attempt-keyed
    # page, every other kind is viewed inline on the mission's own page.
    mission_id: UUID | None = None
    mission_kind: str | None = None
    external_url: str | None = None
    arcade_game_id: UUID | None = None
    arcade_game_key: str | None = None
    arcade_game_title: str | None = None
    arcade_game_mode: str | None = None
    book_id: UUID | None = None
    book_title: str | None = None
    book_edition_id: UUID | None = None
    book_edition_title: str | None = None
    book_profile: str | None = None
    book_chapter: str | None = None
    book_chapters: list[str] | None = None
    book_min_completion_pct: int | None = None
    submission_prompt: str | None = None
    # True once a `pdf` item has a file uploaded — the student calls the
    # separate resolve-url endpoint to actually view it (never baked in
    # here), same posture as the Curriculum Library's list payload.
    has_pdf: bool = False
    # What the student themself submitted back, for a `submission` item.
    submitted_url: str | None = None
    # 2026-09-16 — the single-field submission's own type, and its answer
    # when that type is "text". Only meaningful when submission_multi_link
    # is False; defaults to "link" so every item authored before this
    # existed (the only kind there was) reads exactly as it did — a link
    # paste-back into submitted_url above.
    submission_field_type: Literal["text", "link"] = "link"
    submitted_text: str | None = None
    # 2026-09-14 — see LmsProgramItem.submission_multi_link's own comment.
    # `submitted_links` is only ever populated when `submission_multi_link`
    # is true; `submitted_url` above still mirrors its first link either way.
    submission_multi_link: bool = False
    submitted_links: list[LmsSubmissionLink] | None = None
    # 2026-09-14 — ops's own fixed label set for this item, in the order
    # ops entered them; None when the item is either not multi-link or is
    # an older multi-link item authored before this existed (that one
    # still takes free-text, student-entered labels — see submit_program_item).
    submission_link_labels: list[LmsSubmissionLinkLabel] | None = None
    submission_table_config: LmsTableConfig | None = None
    # submission-only cutoff — students can no longer submit/replace once
    # past; already-submitted content and its confirmation are unaffected.
    deadline_at: datetime | None = None
    # session-only fields — always self-contained, never a live link to a
    # real Sessions-domain row (see LmsProgramItem.session_date's comment).
    session_date: date | None = None
    session_starts_at: time | None = None
    session_location: str | None = None
    session_meeting_url: str | None = None
    # Competition domain (2026-08-24) — individual (default) means
    # submitted_url/status above are this student's own, same as always.
    # team means they're the whole Team's shared fact: any member wrote
    # them, and updated_by_name/updated_at say who last did, since there's
    # no single "you" for a team row.
    scope: str = "individual"
    updated_by_name: str | None = None
    updated_at: datetime | None = None
    # ── Roadmap board (2026-09) ─────────────────────────────────────────
    # Which single Madar design phase a `mission_run` tile targets — NULL
    # means the whole mission (see LmsProgramItem.mission_step_key).
    mission_step_key: str | None = None
    substeps: list[LmsMissionSubStepOut] = []
    gated: bool = False
    guideline_kind: str | None = None
    # A YouTube/Vimeo `video` guideline resolves straight into guideline_url
    # above (no different from a plain link — nothing signed/private about
    # a public embed URL). An *uploaded* `video` guideline instead flips
    # this flag and leaves guideline_url unset — the student calls the
    # separate resolve-url endpoint to actually view it, never baked in
    # here, same posture as `has_pdf`/the Curriculum Library's list payload.
    guideline_url: str | None = None
    guideline_video_uploaded: bool = False
    checkpoint_label: str | None = None
    poster_template_url: str | None = None
    # Derived, never stored — see compute_lock_states. True iff `gated`
    # and some earlier non-optional item on this checklist isn't done yet.
    locked: bool = False
    # Team formation — max members for a team_setup item, None = unlimited.
    max_team_size: int | None = None
    # Mission summary — resolved word cap for a mission_summary item (stored
    # value or the service default), so the drawer's counter matches exactly
    # what the server will accept. None for every other item type.
    mission_summary_max_words: int | None = None
    kit_template_id: UUID | None = None
    kit_allow_datasheets: bool = True


class ChatIdentityOut(BaseModel):
    """Boot payload for the Fin support messenger (services/lms/support.py).

    `intercom_user_jwt` is the authenticated copy — Intercom reads identity
    from its signed claims, not from the fields beside it, which are echoed
    only so the frontend can stay dumb and this stays debuggable without
    decoding a token by hand.

    Everything but `user_id`/`intercom_user_jwt` is nullable: a student with
    no team, no cohort or no allocated card number is an ordinary account,
    and the widget must degrade rather than error."""

    model_config = ConfigDict(extra="forbid")
    intercom_user_jwt: str
    user_id: str
    name: str
    email: str
    roles: str
    team: str | None = None
    program: str | None = None
    cohort: str | None = None
    card_id: str | None = None


class SupportConfigOut(BaseModel):
    fin_enabled: bool


class LmsProgramAssignmentSummaryOut(BaseModel):
    assignment_id: UUID
    lms_program_id: UUID
    name: str
    program_name: str | None = None
    cohort_id: UUID | None = None
    cohort_name: str | None = None
    # Observer mode (2026-10) — "participant" (default) or "observer".
    mode: str = "participant"
    items_total: int
    items_done: int
    pct: int
    next_item_title: str | None = None
    certificate_required: bool
    certificate_earned: bool


class LmsTeamMemberOut(BaseModel):
    id: UUID
    name: str | None = None


class LmsChecklistKitSummaryOut(BaseModel):
    has_handover_steps: bool = False
    allocation_id: UUID | None = None
    kit_id: UUID | None = None
    kit_label: str | None = None
    # unassigned | ok | issue
    current_state: Literal["unassigned", "ok", "issue"] = "unassigned"
    allow_datasheets: bool = True
    open_issue_count: int = 0


class LmsProgramChecklistOut(BaseModel):
    assignment_id: UUID
    lms_program_id: UUID
    name: str
    program_name: str | None = None
    description: str | None = None
    image_url: str | None = None
    poster_template_url: str | None = None
    cohort_id: UUID | None = None
    cohort_name: str | None = None
    # Observer mode (2026-10) — "participant" (default) or "observer".
    # Drives the frontend's Observer toolbar banner.
    mode: str = "participant"
    # Competition domain — the student's own team in this cohort, if any
    # (resolved once for the whole checklist, not per item). None when
    # they have no team yet or the program has no team-scoped items.
    team_name: str | None = None
    team_id: UUID | None = None
    # Student-shareable join code for team formation (None when no team).
    team_code: str | None = None
    team_members: list[LmsTeamMemberOut] = []
    # Mission identity for judges (2026-12) — read from the team's own
    # `mission_name`/`mission_summary`, set by this checklist's
    # `mission_summary` item. Resolved once here, same as team_name above,
    # so the student drawer prefills without a per-item round trip.
    team_mission_name: str | None = None
    team_mission_summary: str | None = None
    # None means the team's checklist is still editable — set once any
    # teammate has hit "Final Submit" (routers/lms/student.py::
    # final_submit_program). Same None-for-no-team/no-team-items posture
    # as team_name above.
    team_final_locked_at: datetime | None = None
    team_final_locked_by_name: str | None = None
    kit_summary: LmsChecklistKitSummaryOut | None = None
    certificate_required: bool
    certificate_earned: bool
    items: list[LmsProgramChecklistItemOut]


class LmsTeamFormationCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)


class LmsTeamFormationJoinIn(BaseModel):
    code: str = Field(min_length=1, max_length=16)
    confirm: bool = False


class LmsTeamFormationPreviewOut(BaseModel):
    team_id: UUID
    team_name: str
    member_count: int
    member_names: list[str] = []
    requires_switch: bool = False
    current_team_name: str | None = None


class LmsProgramTeamNameIn(BaseModel):
    """A `team_setup` item's one action — see routers/lms/student.py's
    `set_team_name`. Trimmed and length-capped to `learner_teams.name`'s
    own column width (models/team.py)."""
    name: str = Field(min_length=1, max_length=100)


class LmsProgramMissionSummaryIn(BaseModel):
    """A `mission_summary` item's one action — see routers/lms/student.py's
    `set_mission_summary`. `mission_name` is optional: a team whose mission
    is simply its own name leaves it blank, and judges then show the team
    name alone. Lengths mirror `learner_teams.mission_name`'s own column
    width (models/team.py); the word cap on `summary` is per-item and lives
    server-side (LmsProgramItem.mission_summary_max_words), not here, so the
    400 can name the actual limit."""
    mission_name: str | None = Field(default=None, max_length=150)
    summary: str = Field(min_length=1)


class LmsProgramItemSubmitIn(BaseModel):
    # Single-link items (the default) send `url`; a single *text*-type item
    # (2026-09-16, item.submission_field_type == "text") sends `text`
    # instead; a `submission_multi_link` item sends `links` instead of
    # either — routers/lms/student.py::submit_program_item picks which is
    # required off the item's own fields rather than here, so the 400 reads
    # as "submit a link"/"submit an answer"/"this item needs N fields"
    # instead of a bare 422.
    url: str | None = None
    text: str | None = Field(default=None, max_length=4000)
    links: list[LmsSubmissionLink] | None = None


class CourseRatingIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    review_text: str | None = Field(default=None, max_length=2000)


class CourseRatingOut(BaseModel):
    rating: int | None = None
    review_text: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
