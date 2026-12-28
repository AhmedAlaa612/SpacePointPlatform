"""LMS Program resolution, assignment, and progress (2026-08-21) — the
checklist-driven redesign. `resolve_cohort_program` is the one place that
reads both `lms_program_cohort_overrides` and `lms_programs` and applies
the override, same role `resolve_cohort_curriculum` used to play; nothing
else should query `lms_program_items` directly to figure out what a
specific cohort's students see.

Items are first materialized at assignment time (`assign_lms_program`),
but a later edit to a program's or cohort's checklist is not silently
invisible to students already assigned to it — every item-adding endpoint
calls `sync_assignment_items`/`sync_program_assignments`/
`sync_cohort_assignments` (2026-08-27) afterward, which backfills a
missing progress row (with the same course-enroll/mission-assign side
effects `assign_lms_program` runs) for anything the cohort's checklist
currently resolves to that an assignment doesn't have yet. This was a
deliberate v1 gap ("no production data yet to migrate") until a live
competition hit it — ops added a checklist step mid-run and already-
assigned students never saw it. Forking a cohort override
(`fork_cohort_override`) repoints existing progress onto the fork's new
item-id copies for the same reason, rather than orphaning it.
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone

logger = logging.getLogger(__name__)

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.certificate import Certificate
from app.models.inventory.kit_template import KitTemplate
from app.models.lms.arcade_game import ArcadeGame, ArcadeGameAttempt
from app.models.lms.book import LmsBook, LmsBookEdition, LmsBookExerciseResponse, LmsBookProgress
from app.models.lms.cohort_quiz import CohortQuizAttempt, CohortQuizTemplate
from app.models.lms.course import Course
from app.models.lms.program import (
    LmsProgram, LmsProgramAssignment, LmsProgramCohortOverride, LmsProgramItem, LmsProgramItemProgress,
    LmsProgramTeamItemProgress,
)
from app.models.missions.design import Design
from app.models.missions.mission import Mission, MissionAttempt, MissionVariant
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.sessions.registration import Registration
from app.models.team import Team, TeamMember
from app.models.user import User
from app.models.videos import Video
from app.schemas.lms_admin import LmsProgramItemIn, LmsProgramItemOut
from app.services import storage
from app.services.lms import cohort_quiz as cohort_quiz_service
from app.services.lms.books import (
    compute_book_slice_completion,
    enroll_book,
    resolve_item_chapters,
    validate_chapter_keys_for_book,
)
from app.services.lms.enrollment import enroll
from app.services.lms.points import award_program_item_points, award_program_item_target
from app.services.lms.progress import course_completion
from app.services.missions import assign_mission_run
from app.services.missions.design import service as design_service
from app.services.missions.step_registry import (
    ALL_ATTACHABLE_STEP_KEYS,
    attachable_step_keys_for_kind,
    is_multi_step_kind,
)
from app.services.missions.step_runtime import build_item_substeps, compute_attempt_runtime_map
from app.services.video_service import get_video_for_owner

# Same bucket routers/lms/admin.py's module-attachment upload already uses —
# a `pdf` program item is just another hosted-PDF-behind-a-checklist-item,
# no reason for a second bucket.
PROGRAM_ITEM_PDF_BUCKET = "lms-attachments"

AUTO_TRACKED_TYPES = {"course", "mission_run", "quiz", "arcade_game", "book"}

# Mission summary (2026-12) — a competition team presents a mission whose
# name routinely differs from the team's own name, plus a short brief judges
# read before scoring. ONE item type carries both facts; they live on
# `Team.mission_name`/`Team.mission_summary` (models/team.py) rather than on
# the progress row, so every judge/ops/export surface reads them without a
# per-item join and two items for the same cohort can never disagree.
# `LmsProgramItem.mission_summary_max_words` overrides this default per item.
DEFAULT_MISSION_SUMMARY_MAX_WORDS = 100
MISSION_SUMMARY_MIN_MAX_WORDS = 10
MISSION_SUMMARY_MAX_MAX_WORDS = 1000


def resolve_mission_summary_max_words(item: LmsProgramItem) -> int:
    """The word cap a `mission_summary` item actually enforces — its own
    column when set, else the default. NULL-means-default (not "unlimited"),
    so an item authored without touching the field is still capped."""
    value = getattr(item, "mission_summary_max_words", None)
    return int(value) if value else DEFAULT_MISSION_SUMMARY_MAX_WORDS


def count_summary_words(text: str) -> int:
    """Whitespace-delimited word count — the exact rule the student drawer's
    live counter mirrors (`.trim().split(/\\s+/).filter(Boolean).length`), so
    the number a student sees is the number the server checks."""
    return len(text.split())

# Roadmap board — vocabulary a `mission_run` item's `mission_step_key` can
# name across multi-step mission kinds (design, rocketlab, drone).
MISSION_STEP_KEYS: frozenset[str] = ALL_ATTACHABLE_STEP_KEYS

GUIDELINE_KINDS: frozenset[str] = frozenset({"pdf", "link", "video"})


def _apply_guideline_video(out: LmsProgramItemOut, video: Video | None) -> None:
    """A `video`-kind guideline's real source of truth, once uploaded/set
    through the standardized service: a YouTube/Vimeo embed resolves
    straight into `guideline_url` (no different from a plain pasted link —
    nothing signed/private about a public embed URL); an uploaded file
    instead flags `guideline_video_uploaded` and leaves `guideline_url`
    unset, same no-baked-in-signed-url posture `has_pdf` follows."""
    if video is None:
        return
    if video.provider in ("youtube", "vimeo"):
        out.guideline_url = video.embed_url
    elif video.provider == "upload":
        out.guideline_video_uploaded = True


async def item_out(db: AsyncSession, item: LmsProgramItem) -> LmsProgramItemOut:
    """Serializes one item, filling `mission_kind` off a fresh `Mission`
    lookup for a `mission_run` item — see the schema's own docstring for
    why the Missions tab needs this (design-only Steps/Gates)."""
    out = LmsProgramItemOut.model_validate(item)
    out.has_pdf = item.pdf_path is not None
    if item.item_type == "mission_summary":
        out.mission_summary_max_words = resolve_mission_summary_max_words(item)
    if getattr(item, "kit_template_id", None) is not None:
        kt = await db.get(KitTemplate, item.kit_template_id)
        if kt is not None:
            out.kit_template_name = kt.name
    if item.mission_id is not None:
        mission = await db.get(Mission, item.mission_id)
        out.mission_kind = mission.kind if mission is not None else None
    if item.arcade_game_id is not None:
        ag = await db.get(ArcadeGame, item.arcade_game_id)
        if ag is not None:
            out.arcade_game_key = ag.game_key
            out.arcade_game_title = ag.title
    if item.book_id is not None:
        book = await db.get(LmsBook, item.book_id)
        if book is not None:
            out.book_title = book.title
    if getattr(item, "book_edition_id", None) is not None:
        edition = await db.get(LmsBookEdition, item.book_edition_id)
        if edition is not None:
            out.book_edition_title = edition.title
    if item.cohort_quiz_template_id is not None:
        # Active questions only — matches what `cohort_quiz.start_attempt`
        # will actually draw, so this badge never overstates a quiz that's
        # had questions retired out from under it. Reuses the same counter
        # `cohort_quiz_admin.py`'s template views call, rather than a second
        # copy of the join+filter that could drift out of sync with it.
        out.cohort_quiz_question_count = await cohort_quiz_service.question_count_for_template(
            db, item.cohort_quiz_template_id,
        )
    if item.guideline_kind == "video":
        _apply_guideline_video(out, await get_video_for_owner(
            db, owner_type="program_item_guideline", owner_id=item.id,
        ))
    return out


async def items_out(db: AsyncSession, items: list[LmsProgramItem]) -> list[LmsProgramItemOut]:
    """Batch form of `item_out` — one query for every distinct mission_id
    in the list instead of N+1."""
    mission_ids = {i.mission_id for i in items if i.mission_id is not None}
    kinds: dict[uuid.UUID, str] = {}
    if mission_ids:
        rows = (await db.execute(select(Mission.id, Mission.kind).where(Mission.id.in_(mission_ids)))).all()
        kinds = dict(rows)
    arcade_game_ids = {i.arcade_game_id for i in items if i.arcade_game_id is not None}
    arcade_games_by_id: dict[uuid.UUID, ArcadeGame] = {}
    if arcade_game_ids:
        ag_rows = (await db.execute(select(ArcadeGame).where(ArcadeGame.id.in_(arcade_game_ids)))).scalars().all()
        arcade_games_by_id = {g.id: g for g in ag_rows}
    book_ids = {i.book_id for i in items if i.book_id is not None}
    books_by_id: dict[uuid.UUID, LmsBook] = {}
    if book_ids:
        b_rows = (await db.execute(select(LmsBook).where(LmsBook.id.in_(book_ids)))).scalars().all()
        books_by_id = {b.id: b for b in b_rows}
    edition_ids = {getattr(i, "book_edition_id", None) for i in items if getattr(i, "book_edition_id", None) is not None}
    editions_by_id: dict[uuid.UUID, LmsBookEdition] = {}
    if edition_ids:
        ed_rows = (await db.execute(select(LmsBookEdition).where(LmsBookEdition.id.in_(edition_ids)))).scalars().all()
        editions_by_id = {e.id: e for e in ed_rows}
    kit_template_ids = {getattr(i, "kit_template_id", None) for i in items if getattr(i, "kit_template_id", None) is not None}
    kit_templates_by_id: dict[uuid.UUID, KitTemplate] = {}
    if kit_template_ids:
        kt_rows = (await db.execute(select(KitTemplate).where(KitTemplate.id.in_(kit_template_ids)))).scalars().all()
        kit_templates_by_id = {kt.id: kt for kt in kt_rows}
    quiz_template_ids = {i.cohort_quiz_template_id for i in items if i.cohort_quiz_template_id is not None}
    quiz_counts = await cohort_quiz_service.question_counts_for_templates(db, list(quiz_template_ids))
    video_item_ids = [i.id for i in items if i.guideline_kind == "video"]
    videos_by_owner: dict[uuid.UUID, Video] = {}
    if video_item_ids:
        video_rows = (await db.execute(
            select(Video).where(Video.owner_type == "program_item_guideline", Video.owner_id.in_(video_item_ids))
        )).scalars().all()
        videos_by_owner = {v.owner_id: v for v in video_rows}
    out = []
    for item in items:
        o = LmsProgramItemOut.model_validate(item)
        o.has_pdf = item.pdf_path is not None
        if item.item_type == "mission_summary":
            o.mission_summary_max_words = resolve_mission_summary_max_words(item)
        if item.mission_id is not None:
            o.mission_kind = kinds.get(item.mission_id)
        if item.arcade_game_id is not None and item.arcade_game_id in arcade_games_by_id:
            ag = arcade_games_by_id[item.arcade_game_id]
            o.arcade_game_key = ag.game_key
            o.arcade_game_title = ag.title
        if item.book_id is not None and item.book_id in books_by_id:
            o.book_title = books_by_id[item.book_id].title
        ed_id = getattr(item, "book_edition_id", None)
        if ed_id is not None and ed_id in editions_by_id:
            o.book_edition_title = editions_by_id[ed_id].title
        kt_id = getattr(item, "kit_template_id", None)
        if kt_id is not None and kt_id in kit_templates_by_id:
            o.kit_template_name = kit_templates_by_id[kt_id].name
        if item.cohort_quiz_template_id is not None:
            o.cohort_quiz_question_count = quiz_counts.get(item.cohort_quiz_template_id, 0)
        _apply_guideline_video(o, videos_by_owner.get(item.id))
        out.append(o)
    return out


# ── Checklist item CRUD helpers — shared by `routers/lms/admin.py` (full
# authoring, program or cohort-override scope) and `routers/lms/instructor.py`
# (cohort-override scope only, item_type further restricted to mission_run
# by the caller — see that router's own item-type check). ──────────────────

def validate_item_payload(body: LmsProgramItemIn) -> None:
    required = {
        "course": body.course_id is not None,
        "mission_run": body.mission_id is not None,
        "external_link": bool(body.external_url),
        "submission": bool(body.external_url) or bool(body.submission_prompt) or bool(getattr(body, "submission_table_config", None)),
        # No required field at creation — the file itself is attached
        # afterward via a separate multipart upload (routers/lms/admin.py),
        # same two-step shape a module `attachment` item already follows.
        "pdf": True,
        "manual": True,
        # Every field is optional — an admin can leave date/location/link
        # blank and just have a titled placeholder, same posture as manual.
        "session": True,
        "quiz": body.cohort_quiz_template_id is not None,
        "arcade_game": body.arcade_game_id is not None,
        "book": body.book_id is not None,
        # No required field at creation — same reasoning as manual/pdf.
        # Always team-scoped (checked below), so there's no individual
        # variant to require anything of either.
        "team_setup": True,
        # A checkpoint is a pure milestone gate (title/description only) —
        # no linked content of its own, so nothing to require.
        "checkpoint": True,
        # Mission summary (2026-12) — same "nothing to link" shape as
        # manual/pdf: the item itself only carries its title, description
        # and word cap; the team's actual name/summary lives on `Team`.
        "mission_summary": True,
        # Kit handover — optional default template and datasheet toggle; works
        # standalone or paired with an ops-assigned/QR-claimed physical kit.
        "kit_handover": True,
    }
    if not required[body.item_type]:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail=f"A '{body.item_type}' item is missing its required field",
        )
    if body.item_type == "arcade_game" and body.arcade_game_mode not in ("explorer", "engineer", "either", None):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="arcade_game_mode must be explorer, engineer, or either")
    # Competition domain (2026-08-24) — team scope is for the link-only
    # deliverables a team submits once together. Learning content
    # (course/pdf) stays individual on purpose: each teammate's own course
    # progress is genuinely personal, not something one submission speaks
    # for. `session` also stays individual — it's an informational/
    # self-check step, not a deliverable, so there's nothing for a team to
    # share. `mission_run` is the one exception (2026-09, Phase 2): a team
    # can build one Design mission together, sharing a single
    # `MissionAttempt` — see `assign_lms_program`/`sync_assignment_items`'s
    # team-scoped mission_run branch.
    if body.scope == "team" and body.item_type not in ("submission", "external_link", "manual", "mission_run", "team_setup", "checkpoint", "mission_summary", "kit_handover"):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail=f"A '{body.item_type}' item can't be team-scoped — only submission, external_link, manual, mission_run, team_setup, checkpoint, mission_summary, or kit_handover items can be",
        )
    if getattr(body, "kit_template_id", None) is not None and body.item_type != "kit_handover":
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Only a kit_handover item can set kit_template_id",
        )
    # team_setup (2026-09-14, team onboarding) — the whole point is naming
    # the team, a fact that belongs to the team, not to any one member; an
    # "individual" team_setup item would need a definition of what that
    # even means (which member's name wins?) that nothing else here has.
    # It must never gate subsequent tasks.
    if body.item_type == "team_setup":
        if body.scope != "team":
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, detail="A team_setup item is always team-scoped",
            )
        if body.gated:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, detail="A team_setup item cannot be gated",
            )
        if getattr(body, "max_team_size", None) is not None:
            try:
                mts = int(getattr(body, "max_team_size"))
            except (TypeError, ValueError):
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="max_team_size must be a number")
            if mts < 2:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="max_team_size must be at least 2 or empty for unlimited")
    elif getattr(body, "max_team_size", None) is not None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="Only a team_setup item can set max_team_size",
        )
    # mission_summary (2026-12) — the team's own presentation label + brief,
    # a fact that belongs to the team (any teammate may set it, judges read
    # one value), exactly the team_setup relationship to `Team`. Must be
    # team-scoped; the word cap is optional (NULL = the service default of
    # 100) but bounded when given, so a typo can't produce an unusable step.
    if body.item_type == "mission_summary":
        if body.scope != "team":
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, detail="A mission_summary item is always team-scoped",
            )
        max_words = getattr(body, "mission_summary_max_words", None)
        if max_words is not None:
            try:
                max_words = int(max_words)
            except (TypeError, ValueError):
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST, detail="mission_summary_max_words must be a number",
                )
            if not (MISSION_SUMMARY_MIN_MAX_WORDS <= max_words <= MISSION_SUMMARY_MAX_MAX_WORDS):
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail=(
                        f"mission_summary_max_words must be between {MISSION_SUMMARY_MIN_MAX_WORDS} "
                        f"and {MISSION_SUMMARY_MAX_MAX_WORDS}"
                    ),
                )
    elif getattr(body, "mission_summary_max_words", None) is not None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Only a mission_summary item can set mission_summary_max_words",
        )
    # checkpoint — a team milestone gate. Always team-scoped (its lock
    # lives in LmsProgramTeamItemProgress, like team_setup), never
    # optional (it counts as a required step in N/M counters, the final
    # lock, and the certificate gate), and never confirmation-gated
    # (locking *is* the team's own confirm action via the lock endpoint).
    if body.item_type == "checkpoint":
        if body.scope != "team":
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, detail="A checkpoint item is always team-scoped",
            )
        if body.optional:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, detail="A checkpoint item can't be optional — it always counts as a required step",
            )
        if body.requires_confirmation:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, detail="A checkpoint item doesn't use instructor confirmation — locking it is the team's own confirm action",
            )
        # Pure gate: no linked content of its own.
        if (
            body.course_id is not None or body.mission_id is not None or body.variant_id is not None
            or body.external_url or body.submission_prompt or body.submission_multi_link
            or body.submission_link_labels is not None or getattr(body, "submission_table_config", None) is not None
            or body.cohort_quiz_template_id is not None
            or body.mission_step_key is not None
            or body.book_id is not None
        ):
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="A checkpoint item is just a title/description gate — it can't link a course, mission, URL, submission, quiz, or mission phase",
            )

    if body.submission_multi_link and body.item_type != "submission":
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="Only a submission item can take multiple links",
        )
    if body.submission_field_type == "text" and body.item_type != "submission":
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="Only a submission item can be a text field",
        )
    # 2026-09-14 — ops's own fixed label set (submission_link_labels) only
    # means anything once submission_multi_link is on; each label needs
    # actual text (a bare required-checkbox with nothing to label is
    # meaningless), and labels must be unique or the required-link check
    # in submit_program_item couldn't tell two "Team link"s apart.
    if body.submission_link_labels is not None:
        if not body.submission_multi_link:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="submission_link_labels needs submission_multi_link on",
            )
        if not body.submission_link_labels:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Add at least one label, or leave it unset")
        for spec in body.submission_link_labels:
            spec.label = spec.label.strip()
        if any(not spec.label for spec in body.submission_link_labels):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="A label can't be blank")
        labels = [spec.label for spec in body.submission_link_labels]
        if len(set(labels)) != len(labels):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Labels must be unique")
    # 2026-10-30 — tabular submission grid config validation
    if getattr(body, "submission_table_config", None) is not None:
        if body.item_type != "submission":
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, detail="Only a submission item can configure a tabular grid",
            )
        cfg = body.submission_table_config
        columns = cfg.columns if hasattr(cfg, "columns") else cfg.get("columns", [])
        col_keys = []
        for col in columns:
            k = col.key if hasattr(col, "key") else col.get("key", "")
            lbl = col.label if hasattr(col, "label") else col.get("label", "")
            if not (k or "").strip():
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Column key cannot be blank")
            if not (lbl or "").strip():
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Column label cannot be blank")
            col_keys.append(k.strip())
        if len(set(col_keys)) != len(col_keys):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Column keys must be unique")
    # Roadmap board (2026-09) ─────────────────────────────────────────
    if body.mission_step_key is not None:
        if body.item_type != "mission_run":
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, detail="Only a mission_run item can target a mission phase",
            )
        if body.mission_step_key not in MISSION_STEP_KEYS:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=f"Unknown mission phase '{body.mission_step_key}'")
    if body.guideline_kind is not None:
        if body.guideline_kind not in GUIDELINE_KINDS:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=f"Unknown guideline kind '{body.guideline_kind}'")
        # A 'video' guideline may be left with no URL on purpose — the Week 1
        # platform-tutorial slot, recorded and filled in later (see
        # docs/HANDOFF_LMS.md §11). 'pdf' never needs a URL — it reuses this
        # item's own pdf_path/upload. Only 'link' has nothing else to fall
        # back on.
        if body.guideline_kind == "link" and not body.guideline_url:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="A link guideline needs a URL")


def guard_locked_submission_scope(item: LmsProgramItem, body: LmsProgramItemIn) -> None:
    """A team-capable item's `scope` (individual vs. team) is
    locked at creation — flipping it later silently orphans/misattributes
    whatever's already tracked against it. For `submission`, individual and
    team progress live in two entirely separate tables keyed differently
    (`LmsProgramItemProgress` by assignment, `LmsProgramTeamItemProgress`
    by team) with no migration between them (2026-08-29 incident: a
    submission made before the flip just stops being read anywhere,
    including the judge's team-detail view — see
    `checklist_item_write_target`'s own docstring). For `mission_run`
    (Phase 3, 2026-09), it's worse than orphaning: an individual→team flip
    on an item that already has per-student attempts would have
    `team_mission_run_items` read one arbitrary teammate's *personal*
    MissionAttempt and report it to the whole team and to judges as if it
    were their shared run. Delete and re-add the item instead of changing
    this once it might have anything tracked against it."""
    if item.item_type in ("submission", "external_link", "manual", "mission_run", "team_setup", "checkpoint", "kit_handover") and body.scope != item.scope:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail=f"A {item.item_type} item's scope (individual vs. team) can't be changed after it's created — "
                   "delete and re-add it instead, so nothing already tracked against it gets silently orphaned.",
        )


async def validate_item_refs(db: AsyncSession, body: LmsProgramItemIn, *, require_active_quiz: bool = True) -> None:
    """`require_active_quiz` gates the retired-template check — True for
    creating a new item (never let ops pick an already-retired template),
    False for editing an existing one (an item that already points at a
    template retired *after* assignment must stay editable for its other
    fields — retiring a template stops new checklist items from picking
    it, it doesn't freeze whatever already has it)."""
    if body.course_id is not None and await db.get(Course, body.course_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Course not found")
    if getattr(body, "kit_template_id", None) is not None and await db.get(KitTemplate, body.kit_template_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Kit template not found")
    if body.cohort_quiz_template_id is not None:
        template = await db.get(CohortQuizTemplate, body.cohort_quiz_template_id)
        if template is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Quiz template not found")
        if require_active_quiz and not template.is_active:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This quiz template has been retired")
    if body.arcade_game_id is not None:
        ag = await db.get(ArcadeGame, body.arcade_game_id)
        if ag is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Arcade game not found")
    if body.book_id is not None:
        bk = await db.get(LmsBook, body.book_id)
        if bk is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Book not found")
        if getattr(body, "book_edition_id", None) is not None:
            ed = await db.get(LmsBookEdition, body.book_edition_id)
            if ed is None or ed.book_id != bk.id:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Book edition does not belong to the selected book")
        if getattr(body, "book_chapters", None):
            body.book_chapters = validate_chapter_keys_for_book(bk, body.book_chapters)
    if body.mission_id is not None:
        mission = await db.get(Mission, body.mission_id)
        if mission is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Mission not found")
        if body.mission_step_key is not None:
            if not is_multi_step_kind(mission.kind):
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail="A mission step can only be targeted on a multi-step mission",
                )
            valid_for_kind = attachable_step_keys_for_kind(mission.kind)
            if body.mission_step_key not in valid_for_kind:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail=f"Step '{body.mission_step_key}' does not belong to mission kind '{mission.kind}'",
                )
        # Catch this here, at authoring time, rather than only inside
        # assign_mission_run's own team_policy check — that check still
        # exists as a backstop (e.g. a mission's team_policy edited to
        # "solo" after this item was created), but if it were the only
        # guard, an ops mistake here wouldn't surface until the next
        # assign/sync call, deep in a loop over every item and every
        # student in the cohort with no per-item isolation — one bad item
        # would silently stop every later item/student in that pass from
        # getting a progress row at all.
        if body.scope == "team" and body.item_type == "mission_run" and mission.team_policy == "solo":
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="This mission's Team policy is Solo-only — it can't be assigned as a team run. "
                       "Change the mission's Team policy first, or make this item individual-scoped.",
            )
        if body.scope != "team" and body.item_type == "mission_run" and mission.team_policy == "team":
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="This mission's Team policy is Team-only — it can't be assigned as an individual run. "
                       "Change the mission's Team policy first, or make this item team-scoped.",
            )


async def check_item_conflicts(
    db: AsyncSession, *, owner_type: str, owner_id: uuid.UUID, body: LmsProgramItemIn,
    exclude_item_id: uuid.UUID | None = None,
) -> None:
    """Clean 409s for the two DB-level unique constraints
    (`uq_lms_program_items_owner_position`/`_owner_course`) rather than
    letting them surface as a raw IntegrityError."""
    if body.position is not None:
        q = select(LmsProgramItem.id).where(
            LmsProgramItem.owner_type == owner_type, LmsProgramItem.owner_id == owner_id,
            LmsProgramItem.position == body.position,
        )
        if exclude_item_id is not None:
            q = q.where(LmsProgramItem.id != exclude_item_id)
        if await db.scalar(q):
            raise HTTPException(status.HTTP_409_CONFLICT, detail=f"Position {body.position} is already taken")
    if body.course_id is not None:
        q = select(LmsProgramItem.id).where(
            LmsProgramItem.owner_type == owner_type, LmsProgramItem.owner_id == owner_id,
            LmsProgramItem.course_id == body.course_id,
        )
        if exclude_item_id is not None:
            q = q.where(LmsProgramItem.id != exclude_item_id)
        if await db.scalar(q):
            raise HTTPException(status.HTTP_409_CONFLICT, detail="This course is already on the checklist")


async def next_position(db: AsyncSession, *, owner_type: str, owner_id: uuid.UUID) -> int:
    max_pos = await db.scalar(
        select(func.max(LmsProgramItem.position)).where(
            LmsProgramItem.owner_type == owner_type, LmsProgramItem.owner_id == owner_id,
        )
    )
    return (max_pos or 0) + 1


async def reorder_program_items(
    db: AsyncSession, *, owner_type: str, owner_id: uuid.UUID, item_ids: list[uuid.UUID],
) -> list[LmsProgramItem] | None:
    """Drag-and-drop reorder — same `ModuleReorderIn`/`reorder_modules`
    idiom: caller must send every item id for this owner exactly once, and
    positions are rewritten in one transaction via a negative-offset pass
    first, since `uq_lms_program_items_owner_position` isn't deferrable and
    a direct swap can collide mid-transaction. Returns None if `item_ids`
    doesn't match this owner's actual item set exactly."""
    items = (await db.execute(
        select(LmsProgramItem).where(LmsProgramItem.owner_type == owner_type, LmsProgramItem.owner_id == owner_id)
    )).scalars().all()
    by_id = {i.id: i for i in items}
    if set(item_ids) != set(by_id) or len(item_ids) != len(by_id):
        return None
    for offset, item_id in enumerate(item_ids, start=1):
        by_id[item_id].position = -offset
    await db.flush()
    for position, item_id in enumerate(item_ids, start=1):
        by_id[item_id].position = position
    await db.commit()
    return (await db.execute(
        select(LmsProgramItem)
        .where(LmsProgramItem.owner_type == owner_type, LmsProgramItem.owner_id == owner_id)
        .order_by(LmsProgramItem.position)
    )).scalars().all()


async def renumber_program_items(
    db: AsyncSession, *, owner_type: str, owner_id: uuid.UUID, commit: bool = False,
) -> list[LmsProgramItem]:
    """Recompact positions for an owner's checklist to be strictly sequential 1..N.
    Uses the same two-pass negative offset pattern as `reorder_program_items`
    to avoid violating `uq_lms_program_items_owner_position` mid-transaction."""
    items = list((await db.execute(
        select(LmsProgramItem)
        .where(LmsProgramItem.owner_type == owner_type, LmsProgramItem.owner_id == owner_id)
        .order_by(LmsProgramItem.position, LmsProgramItem.id)
    )).scalars().all())
    if not items:
        return []
    if [i.position for i in items] == list(range(1, len(items) + 1)):
        return items
    for offset, item in enumerate(items, start=1):
        item.position = -offset
    await db.flush()
    for position, item in enumerate(items, start=1):
        item.position = position
    await db.flush()
    if commit:
        await db.commit()
    return items


async def _resolve_program_or_variation_items(
    db: AsyncSession, cohort: Cohort, program: LmsProgram, *, commit_renumber: bool = False
) -> list[LmsProgramItem]:
    if getattr(cohort, "variation_id", None) is not None:
        v_items = (await db.execute(
            select(LmsProgramItem)
            .where(LmsProgramItem.owner_type == "variation", LmsProgramItem.owner_id == cohort.variation_id)
            .order_by(LmsProgramItem.position)
        )).scalars().all()
        if v_items:
            if [i.position for i in v_items] != list(range(1, len(v_items) + 1)):
                v_items = await renumber_program_items(
                    db, owner_type="variation", owner_id=cohort.variation_id, commit=commit_renumber
                )
            return list(v_items)

    items = (await db.execute(
        select(LmsProgramItem)
        .where(LmsProgramItem.owner_type == "program", LmsProgramItem.owner_id == program.id)
        .order_by(LmsProgramItem.position)
    )).scalars().all()
    if items and [i.position for i in items] != list(range(1, len(items) + 1)):
        items = await renumber_program_items(db, owner_type="program", owner_id=program.id, commit=commit_renumber)
    return list(items)


async def resolve_cohort_program(
    db: AsyncSession, cohort_id: uuid.UUID,
) -> tuple[LmsProgram, list[LmsProgramItem]] | None:
    """The winning `(LmsProgram, items)` pair for this cohort: cohort_override -> variation -> program."""
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        return None

    override = await db.scalar(
        select(LmsProgramCohortOverride).where(LmsProgramCohortOverride.cohort_id == cohort_id)
    )
    if override is not None:
        items = (await db.execute(
            select(LmsProgramItem)
            .where(LmsProgramItem.owner_type == "cohort_override", LmsProgramItem.owner_id == override.id)
            .order_by(LmsProgramItem.position)
        )).scalars().all()
        if items:
            if [i.position for i in items] != list(range(1, len(items) + 1)):
                items = await renumber_program_items(db, owner_type="cohort_override", owner_id=override.id)
            program = await db.get(LmsProgram, override.lms_program_id)
            return (program, list(items)) if program else None

    program = await db.scalar(select(LmsProgram).where(LmsProgram.program_id == cohort.program_id))
    if program is None:
        return None
    items = await _resolve_program_or_variation_items(db, cohort, program, commit_renumber=False)
    return program, items


async def effective_cohort_program_items(
    db: AsyncSession, cohort_id: uuid.UUID,
) -> tuple[LmsProgram, list[LmsProgramItem], bool] | None:
    """`resolve_cohort_program`, plus whether what's being shown is inherited."""
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        return None
    override = await db.scalar(
        select(LmsProgramCohortOverride).where(LmsProgramCohortOverride.cohort_id == cohort_id)
    )
    if override is not None:
        items = (await db.execute(
            select(LmsProgramItem)
            .where(LmsProgramItem.owner_type == "cohort_override", LmsProgramItem.owner_id == override.id)
            .order_by(LmsProgramItem.position)
        )).scalars().all()
        if items:
            if [i.position for i in items] != list(range(1, len(items) + 1)):
                items = await renumber_program_items(db, owner_type="cohort_override", owner_id=override.id, commit=True)
            program = await db.get(LmsProgram, override.lms_program_id)
            return (program, list(items), False) if program else None

    program = await db.scalar(select(LmsProgram).where(LmsProgram.program_id == cohort.program_id))
    if program is None:
        return None
    items = await _resolve_program_or_variation_items(db, cohort, program, commit_renumber=True)
    return program, items, True


async def team_submission_items(db: AsyncSession, *, team_id: uuid.UUID) -> list[dict]:
    """Every team-scoped item on the team's cohort checklist, plus that
    team's own progress row for it — the judge team-detail view's "what did
    they actually submit" panel, read straight off the same shared checklist
    a teammate's Learn page edits (`checklist_item_write_target`), not a
    judging-only copy of it. Carries `updated_at`/`updated_by_name` too
    (operator ask, 2026-08-24: a judge needs to see "submitted at [time] by
    [student]", not just the bare link), same fields
    `get_student_checklist` already surfaces for the team's own view."""
    team = await db.get(Team, team_id)
    if team is None or team.cohort_id is None:
        return []
    resolved = await effective_cohort_program_items(db, team.cohort_id)
    if resolved is None:
        return []
    _, items, _ = resolved
    # mission_run is excluded here even though it can be team-scoped
    # (Phase 2, 2026-09) — it never gets a LmsProgramTeamItemProgress row
    # (it's auto-tracked off a shared MissionAttempt instead, see
    # team_mission_run_items below), so it would show up here as a bare,
    # permanently "pending" row with no link. It gets its own panel.
    # mission_summary (2026-12) is excluded for the same reason at the
    # display level: its content lives on `Team.mission_name`/
    # `Team.mission_summary`, not on submitted_url/text, so it would render
    # as an empty row. The judge detail view reads it off the team itself.
    team_items = [
        i for i in items
        if i.scope == "team" and i.item_type not in ("mission_run", "mission_summary", "kit_handover")
    ]
    if not team_items:
        return []
    progress_by_item = {
        p.item_id: p for p in (await db.execute(
            select(LmsProgramTeamItemProgress).where(
                LmsProgramTeamItemProgress.item_id.in_([i.id for i in team_items]),
                LmsProgramTeamItemProgress.team_id == team_id,
            )
        )).scalars().all()
    }
    updater_ids = {p.updated_by_user_id for p in progress_by_item.values() if p.updated_by_user_id}
    updater_names: dict[uuid.UUID, str] = {}
    if updater_ids:
        updater_names = dict((await db.execute(
            select(User.id, User.full_name).where(User.id.in_(updater_ids))
        )).all())

    out = []
    for item in team_items:
        progress = progress_by_item.get(item.id)
        out.append({
            "item_id": item.id, "title": item.title, "item_type": item.item_type,
            "status": progress.status if progress else "pending",
            "submitted_url": progress.submitted_url if progress else None,
            "submission_field_type": item.submission_field_type,
            "submitted_text": progress.submitted_text if progress else None,
            "submission_multi_link": item.submission_multi_link,
            "submitted_links": progress.submitted_links if progress else None,
            "updated_at": progress.updated_at if progress else None,
            "updated_by_name": updater_names.get(progress.updated_by_user_id) if progress and progress.updated_by_user_id else None,
        })
    return out


async def team_mission_run_items(db: AsyncSession, *, team_id: uuid.UUID) -> list[dict]:
    """Every team-scoped mission_run RUN (grouped by mission_id — several
    checklist items can split one run into steps via mission_step_key,
    same grouping the authoring Missions tab uses) on the team's cohort
    checklist, with the one shared MissionAttempt each such run's own
    `LmsProgramTeamItemProgress` row points at (Phase 2/3, 2026-09) — see
    that column's own docstring for why it's the single source of truth,
    not something read off any individual teammate's row. Purely
    additive/read-only: never creates or touches anything, and returns []
    for any team with no team-scoped mission_run items at all (every
    cohort running only individual missions today is entirely unaffected).

    Deliberately separate from `team_submission_items` above rather than
    folding mission_run into it — that function's whole shape (a link/
    status pulled straight off the team row) doesn't need the extra
    MissionAttempt lookup this one does."""
    team = await db.get(Team, team_id)
    if team is None or team.cohort_id is None:
        return []
    resolved = await effective_cohort_program_items(db, team.cohort_id)
    if resolved is None:
        return []
    _, items, _ = resolved
    mission_run_items = [i for i in items if i.item_type == "mission_run" and i.scope == "team" and i.mission_id]
    if not mission_run_items:
        return []

    # Group by mission_id, preserving first-seen order — several step
    # items can share one mission_id and therefore one team progress row
    # (all assigned via the same (item, team) key at sync time).
    order: list[uuid.UUID] = []
    groups: dict[uuid.UUID, list[LmsProgramItem]] = {}
    for item in mission_run_items:
        if item.mission_id not in groups:
            groups[item.mission_id] = []
            order.append(item.mission_id)
        groups[item.mission_id].append(item)

    team_progress_rows = (await db.execute(
        select(LmsProgramTeamItemProgress).where(
            LmsProgramTeamItemProgress.team_id == team_id,
            LmsProgramTeamItemProgress.item_id.in_([i.id for i in mission_run_items]),
        )
    )).scalars().all()
    # Any one item in a group's team progress row carries the run's
    # attempt id — they were all created against the same team_id, so
    # whichever item's row actually carries one is the answer for the
    # group. Must check mission_attempt_id itself, not just that a
    # progress row exists for that item: a step can have a progress row
    # with a still-null mission_attempt_id (assigned before the shared
    # attempt was created) while a later step in the same group already
    # has it — stopping at "first row that exists" rather than "first row
    # that actually carries an attempt id" used to report that run as
    # not_started even once it had genuinely started.
    team_progress_by_item = {r.item_id: r for r in team_progress_rows}
    attempt_id_by_mission: dict[uuid.UUID, uuid.UUID | None] = {
        mission_id: next(
            (
                row.mission_attempt_id for gi in group_items
                if (row := team_progress_by_item.get(gi.id)) is not None and row.mission_attempt_id is not None
            ),
            None,
        )
        for mission_id, group_items in groups.items()
    }
    attempt_ids = {a for a in attempt_id_by_mission.values() if a}
    attempts_by_id: dict[uuid.UUID, MissionAttempt] = {}
    if attempt_ids:
        attempts_by_id = {
            a.id: a for a in (await db.execute(
                select(MissionAttempt).where(MissionAttempt.id.in_(attempt_ids))
            )).scalars().all()
        }

    out = []
    for mission_id in order:
        attempt_id = attempt_id_by_mission[mission_id]
        attempt = attempts_by_id.get(attempt_id) if attempt_id else None
        out.append({
            "mission_id": mission_id,
            "title": groups[mission_id][0].title,
            "attempt_id": attempt_id,
            "status": attempt.status if attempt is not None else "not_started",
        })
    return out


async def fork_cohort_override(
    db: AsyncSession, *, cohort_id: uuid.UUID,
) -> tuple[LmsProgramCohortOverride, dict[uuid.UUID, uuid.UUID]] | None:
    """Get-or-create the cohort's override row, copying every one of the
    program's current items into it the first time (i.e. whenever the
    override doesn't exist yet, or exists with zero items) so editing an
    "inherited" item never means starting from an empty checklist. Returns
    `None` when the cohort's program has no checklist to fork from at all
    (the existing 400 case `add_cohort_override_item` already raised).

    The returned dict maps each ORIGINAL program item's id to its new
    cohort_override copy's id — empty when no fork happened this call
    (the override already had its own items). A caller translating an
    incoming `item_id` that came from a not-yet-forked "inherited" list
    only needs this mapping on the one call that actually triggers the
    fork; every subsequent edit is against the override's own real item
    ids once the frontend refetches."""
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        return None
    override = await db.scalar(
        select(LmsProgramCohortOverride).where(LmsProgramCohortOverride.cohort_id == cohort_id)
    )
    if override is not None:
        existing_count = await db.scalar(
            select(LmsProgramItem.id)
            .where(LmsProgramItem.owner_type == "cohort_override", LmsProgramItem.owner_id == override.id)
            .limit(1)
        )
        if existing_count is not None:
            return override, {}
        program = await db.get(LmsProgram, override.lms_program_id)
    else:
        program = await db.scalar(select(LmsProgram).where(LmsProgram.program_id == cohort.program_id))
        if program is None:
            return None
        override = LmsProgramCohortOverride(id=uuid.uuid4(), cohort_id=cohort_id, lms_program_id=program.id)
        db.add(override)
        await db.flush()

    program_items: list[LmsProgramItem] = []
    if getattr(cohort, "variation_id", None) is not None:
        program_items = list((await db.execute(
            select(LmsProgramItem)
            .where(LmsProgramItem.owner_type == "variation", LmsProgramItem.owner_id == cohort.variation_id)
            .order_by(LmsProgramItem.position)
        )).scalars().all())
    if not program_items:
        program_items = list((await db.execute(
            select(LmsProgramItem)
            .where(LmsProgramItem.owner_type == "program", LmsProgramItem.owner_id == program.id)
            .order_by(LmsProgramItem.position)
        )).scalars().all())

    id_map: dict[uuid.UUID, uuid.UUID] = {}
    for item in program_items:
        copy_id = uuid.uuid4()
        # A real duplicate, not a shared reference — the program's own item
        # and the cohort's fork must be independently deletable/replaceable
        # afterward, so each gets its own storage object at its own id
        # rather than both pointing at the program item's path.
        copy_pdf_path = None
        if item.pdf_path:
            data = await storage.download_file(PROGRAM_ITEM_PDF_BUCKET, item.pdf_path)
            filename = item.pdf_path.rsplit("/", 1)[-1]
            copy_pdf_path = await storage.upload_to_path(
                PROGRAM_ITEM_PDF_BUCKET, f"program-items/{copy_id}/{filename}", data, "application/pdf",
            )
        copy = LmsProgramItem(
            id=copy_id, owner_type="cohort_override", owner_id=override.id, position=item.position,
            item_type=item.item_type, title=item.title, description=item.description,
            optional=item.optional, requires_confirmation=item.requires_confirmation, scope=item.scope,
            course_id=item.course_id, mission_id=item.mission_id, variant_id=item.variant_id,
            external_url=item.external_url, submission_prompt=item.submission_prompt,
            submission_field_type=item.submission_field_type,
            submission_multi_link=item.submission_multi_link,
            submission_link_labels=item.submission_link_labels,
            submission_table_config=item.submission_table_config,
            pdf_path=copy_pdf_path, deadline_at=item.deadline_at,
            max_team_size=getattr(item, "max_team_size", None),
            mission_summary_max_words=getattr(item, "mission_summary_max_words", None),
            session_date=item.session_date, session_starts_at=item.session_starts_at,
            session_location=item.session_location, session_meeting_url=item.session_meeting_url,
            mission_step_key=item.mission_step_key, gated=item.gated,
            guideline_kind=item.guideline_kind, guideline_url=item.guideline_url,
            checkpoint_label=item.checkpoint_label,
            cohort_quiz_template_id=item.cohort_quiz_template_id,
            arcade_game_id=item.arcade_game_id,
            arcade_game_mode=item.arcade_game_mode,
            book_id=item.book_id,
            book_edition_id=getattr(item, "book_edition_id", None),
            book_profile=item.book_profile,
            book_chapter=item.book_chapter,
            book_chapters=getattr(item, "book_chapters", None),
            book_min_completion_pct=item.book_min_completion_pct,
            kit_template_id=getattr(item, "kit_template_id", None),
            kit_allow_datasheets=bool(getattr(item, "kit_allow_datasheets", True)),
        )
        db.add(copy)
        id_map[item.id] = copy.id
    await db.flush()
    # Every already-assigned student's progress row still points at the
    # original program item ids — repoint them to this cohort's new
    # copies in place (same row, same status/submitted_url) so the fork
    # is invisible to them, rather than leaving their existing progress
    # orphaned under an id nothing resolves to any more.
    await _repoint_cohort_progress(db, cohort_id=cohort_id, id_map=id_map)
    return override, id_map


async def _repoint_cohort_progress(
    db: AsyncSession, *, cohort_id: uuid.UUID, id_map: dict[uuid.UUID, uuid.UUID],
) -> None:
    if not id_map:
        return
    old_ids = list(id_map.keys())
    assignment_ids = (await db.execute(
        select(LmsProgramAssignment.id).where(LmsProgramAssignment.cohort_id == cohort_id)
    )).scalars().all()
    if assignment_ids:
        rows = (await db.execute(
            select(LmsProgramItemProgress).where(
                LmsProgramItemProgress.assignment_id.in_(assignment_ids),
                LmsProgramItemProgress.item_id.in_(old_ids),
            )
        )).scalars().all()
        for row in rows:
            row.item_id = id_map[row.item_id]
    team_rows = (await db.execute(
        select(LmsProgramTeamItemProgress)
        .join(Team, Team.id == LmsProgramTeamItemProgress.team_id)
        .where(LmsProgramTeamItemProgress.item_id.in_(old_ids), Team.cohort_id == cohort_id)
    )).scalars().all()
    for row in team_rows:
        row.item_id = id_map[row.item_id]
    await db.flush()


async def resolve_cohort_program_course_ids(db: AsyncSession, cohort_id: uuid.UUID) -> list[uuid.UUID]:
    """Drop-in replacement for the old `resolve_cohort_curriculum` — just
    the `course`-type items' course ids, in position order. Callers that
    only ever cared about "what courses does this cohort teach"
    (progress grids, the public catalog, session progress) keep working
    unchanged; they don't need to become checklist-aware."""
    resolved = await resolve_cohort_program(db, cohort_id)
    if resolved is None:
        return []
    _, items = resolved
    return [item.course_id for item in items if item.item_type == "course" and item.course_id]


async def resolve_course_titles_by_cohort(
    db: AsyncSession, cohort_ids: list[uuid.UUID],
) -> dict[uuid.UUID, list[str]]:
    """Batched drop-in for the public catalog's old `ProgramCurriculum`
    join (`routers/sessions/public.py`) — course titles per cohort, in
    position order, override-aware. One resolver call per cohort (the
    catalog's cohort count is small and this is a cheap read-only
    endpoint already, unlike a hot path), then a single batched title
    lookup for the union of course ids."""
    course_ids_by_cohort = {cohort_id: await resolve_cohort_program_course_ids(db, cohort_id) for cohort_id in cohort_ids}
    all_course_ids = {cid for ids in course_ids_by_cohort.values() for cid in ids}
    if not all_course_ids:
        return {cohort_id: [] for cohort_id in cohort_ids}
    titles = dict((await db.execute(
        select(Course.id, Course.title).where(Course.id.in_(all_course_ids))
    )).all())
    return {
        cohort_id: [titles[cid] for cid in ids if cid in titles]
        for cohort_id, ids in course_ids_by_cohort.items()
    }


async def program_assignment_id_for_attempt(
    db: AsyncSession, *, attempt: MissionAttempt, user_id: uuid.UUID | None,
) -> uuid.UUID | None:
    """Resolve the caller's LMS checklist assignment id for a cohort-scoped attempt."""
    target_uid = user_id or attempt.user_id
    if attempt.cohort_id is None or target_uid is None:
        return None
    return await db.scalar(
        select(LmsProgramAssignment.id).where(
            LmsProgramAssignment.cohort_id == attempt.cohort_id,
            LmsProgramAssignment.user_id == target_uid,
        ).limit(1)
    )


async def reconcile_changed_mission_run_item(
    db: AsyncSession, *, item: LmsProgramItem,
) -> int:
    """Clear stale `mission_attempt_id` pointers when a checklist item's
    `item_type`, `scope`, or `mission_id` is edited, and re-wire progress rows
    to an attempt belonging to the updated `item.mission_id`."""
    repaired = 0
    is_valid_mission = item.item_type == "mission_run" and item.mission_id is not None

    # 1. Clean individual progress rows for this item.
    ind_rows = (
        await db.execute(
            select(LmsProgramItemProgress, LmsProgramAssignment)
            .join(LmsProgramAssignment, LmsProgramAssignment.id == LmsProgramItemProgress.assignment_id)
            .where(LmsProgramItemProgress.item_id == item.id)
        )
    ).all()
    if ind_rows:
        attempt_ids = {p.mission_attempt_id for p, _ in ind_rows if p.mission_attempt_id is not None}
        attempt_mission: dict[uuid.UUID, uuid.UUID] = {}
        if attempt_ids:
            attempt_mission = dict(
                (await db.execute(
                    select(MissionAttempt.id, MissionAttempt.mission_id)
                    .where(MissionAttempt.id.in_(attempt_ids))
                )).all()
            )
        for progress, assignment in ind_rows:
            cur_aid = progress.mission_attempt_id
            stale = (
                not is_valid_mission
                or item.scope == "team"
                or (cur_aid is not None and attempt_mission.get(cur_aid) != item.mission_id)
            )
            if stale and cur_aid is not None:
                progress.mission_attempt_id = None
                progress.status = "pending"
                progress.completed_at = None
                cur_aid = None
                repaired += 1
            if is_valid_mission and item.scope != "team" and cur_aid is None and item.mission_id is not None:
                sibling_aid = await _sibling_individual_attempt(
                    db, assignment_id=assignment.id, mission_id=item.mission_id, exclude_item_id=item.id,
                )
                if sibling_aid is not None:
                    progress.mission_attempt_id = sibling_aid
                else:
                    att = await assign_mission_run(
                        db, mission_id=item.mission_id, user_id=assignment.user_id,
                        cohort_id=assignment.cohort_id, variant_id=item.variant_id,
                    )
                    progress.mission_attempt_id = att.id
                repaired += 1

    # 2. Clean team progress rows for this item.
    team_rows = (
        await db.execute(
            select(LmsProgramTeamItemProgress).where(LmsProgramTeamItemProgress.item_id == item.id)
        )
    ).scalars().all()
    if team_rows:
        t_attempt_ids = {tr.mission_attempt_id for tr in team_rows if tr.mission_attempt_id is not None}
        t_attempt_mission: dict[uuid.UUID, uuid.UUID] = {}
        if t_attempt_ids:
            t_attempt_mission = dict(
                (await db.execute(
                    select(MissionAttempt.id, MissionAttempt.mission_id)
                    .where(MissionAttempt.id.in_(t_attempt_ids))
                )).all()
            )
        for tr in team_rows:
            cur_aid = tr.mission_attempt_id
            stale = (
                not is_valid_mission
                or item.scope != "team"
                or (cur_aid is not None and t_attempt_mission.get(cur_aid) != item.mission_id)
            )
            if stale and cur_aid is not None:
                tr.mission_attempt_id = None
                tr.status = "pending"
                tr.completed_at = None
                repaired += 1
            if is_valid_mission and item.scope == "team" and tr.mission_attempt_id is None and item.mission_id is not None:
                team = await db.get(Team, tr.team_id)
                rep_uid = await db.scalar(select(TeamMember.user_id).where(TeamMember.team_id == tr.team_id).limit(1))
                if team is not None and team.cohort_id is not None and rep_uid is not None:
                    if await _assign_team_mission_run(db, item=item, cohort_id=team.cohort_id, user_id=rep_uid):
                        repaired += 1

    await db.flush()
    return repaired


async def _sibling_individual_attempt(
    db: AsyncSession, *, assignment_id: uuid.UUID, mission_id: uuid.UUID, exclude_item_id: uuid.UUID,
) -> uuid.UUID | None:
    """The individual-scope mirror of `_assign_team_mission_run`'s sibling
    lookup: a mission split into several individual-scoped checklist steps
    (mission_step_key) is meant to share ONE attempt across every step's
    own progress row on this assignment, same grouping the team side and
    the authoring Missions tab already assume. Within one `assign_lms_
    program` call this stays safe without checking — `start_attempt`
    flushes each new attempt immediately, so a later step's resume search
    (still `in_progress`) already finds the earlier step's attempt — but
    `sync_assignment_items` calls this per missing item on its own, often
    long after the original attempt finished (passed/failed), where that
    same resume search finds nothing and would otherwise mint a second,
    disconnected attempt for the new step (found live, 2026-09-14)."""
    return await db.scalar(
        select(LmsProgramItemProgress.mission_attempt_id)
        .join(LmsProgramItem, LmsProgramItem.id == LmsProgramItemProgress.item_id)
        .where(
            LmsProgramItemProgress.assignment_id == assignment_id,
            LmsProgramItem.mission_id == mission_id,
            LmsProgramItem.scope == "individual",
            LmsProgramItem.id != exclude_item_id,
            LmsProgramItemProgress.mission_attempt_id.isnot(None),
        )
        .limit(1)
    )


async def assign_lms_program(
    db: AsyncSession, *, user_id: uuid.UUID, cohort_id: uuid.UUID, registration_id: uuid.UUID | None = None,
    mode: str = "participant", expires_at: datetime | None = None,
) -> LmsProgramAssignment | None:
    """The per-registration path — called once, at registration time, by
    `sync_registration_lms`, exactly where `enroll_in_cohort_curriculum`
    used to be called. Idempotent on `(user_id, cohort_id)`. Enrolls every
    `course` item immediately and assigns every `mission_run` item's
    attempt immediately (same "enroll everything up front" behavior the
    old curriculum table had) — sequential position only governs the
    checklist's own display/certificate gate, never actual access.

    `mode` (2026-10, observer mode): "participant" (default) or "observer".
    Observers enroll/attempt identically — the marker only partitions
    rosters, analytics, judging, and certificates."""
    resolved = await resolve_cohort_program(db, cohort_id)
    if resolved is None:
        return None
    program, items = resolved
    if not items:
        return None

    existing = await db.scalar(
        select(LmsProgramAssignment).where(
            LmsProgramAssignment.user_id == user_id, LmsProgramAssignment.cohort_id == cohort_id,
        )
    )
    if existing is not None:
        if expires_at is not None:
            cohort = await db.get(Cohort, cohort_id)
            for item in items:
                if item.item_type == "course" and item.course_id:
                    await enroll(
                        db, user_id=user_id, course_id=item.course_id, source="registration",
                        program_id=cohort.program_id if cohort else None, registration_id=registration_id,
                        expires_at=expires_at,
                    )
                elif item.item_type == "book" and item.book_id:
                    await enroll_book(
                        db, user_id=user_id, book_id=item.book_id, source="program", expires_at=expires_at,
                    )
        return existing

    cohort = await db.get(Cohort, cohort_id)
    assignment = LmsProgramAssignment(
        id=uuid.uuid4(), user_id=user_id, lms_program_id=program.id,
        cohort_id=cohort_id, registration_id=registration_id, mode=mode,
    )
    db.add(assignment)
    await db.flush()

    for item in items:
        progress = LmsProgramItemProgress(id=uuid.uuid4(), assignment_id=assignment.id, item_id=item.id)
        if item.item_type == "course" and item.course_id:
            await enroll(
                db, user_id=user_id, course_id=item.course_id, source="registration",
                program_id=cohort.program_id if cohort else None, registration_id=registration_id,
                expires_at=expires_at,
            )
        elif item.item_type == "book" and item.book_id:
            await enroll_book(
                db, user_id=user_id, book_id=item.book_id, source="program", expires_at=expires_at,
            )
        elif item.item_type == "mission_run" and item.mission_id:
            if item.scope == "team":
                # The shared attempt lives on the team's own progress row,
                # never on this individual one — see
                # LmsProgramTeamItemProgress.mission_attempt_id's own
                # docstring for why. This student's own `progress` row is
                # a placeholder like any other team-scoped item's.
                await _assign_team_mission_run(db, item=item, cohort_id=cohort_id, user_id=user_id)
            else:
                sibling_attempt_id = await _sibling_individual_attempt(
                    db, assignment_id=assignment.id, mission_id=item.mission_id, exclude_item_id=item.id,
                )
                if sibling_attempt_id is not None:
                    progress.mission_attempt_id = sibling_attempt_id
                else:
                    attempt = await assign_mission_run(
                        db, mission_id=item.mission_id, user_id=user_id, cohort_id=cohort_id, variant_id=item.variant_id,
                    )
                    progress.mission_attempt_id = attempt.id
        db.add(progress)

    await db.flush()
    if cohort is not None and cohort.status == "completed" and not cohort.keep_course_access_after_completion:
        from app.services.lms.ops_integration import revoke_completed_cohort_course_access
        await revoke_completed_cohort_course_access(db, cohort)
    return assignment


async def _assign_team_mission_run(
    db: AsyncSession, *, item: LmsProgramItem, cohort_id: uuid.UUID, user_id: uuid.UUID,
) -> bool:
    """Ensures the team's own LmsProgramTeamItemProgress row has a
    MissionAttempt attached — called once per teammate assigned/synced,
    but only the first call for a given (item, team) actually creates the
    attempt; every later call for the same team finds `mission_attempt_id`
    already set and does nothing further. No-ops entirely if the student
    isn't on a team for this cohort yet — `sync_team_mission_runs` below is
    the resync trigger for when one forms later.

    Returns True only when this call is the one that attached the attempt,
    so backfill callers can report what they actually repaired rather than
    how many items they looked at.

    Race-safe the same way `_get_or_create_team_progress` is: two
    teammates assigned via genuinely concurrent requests can both read
    `mission_attempt_id` as still-None and both call `assign_mission_run`,
    which both try to insert the team's first MissionAttempt
    (attempt_no=1) — Postgres blocks the second insert until the first
    commits, then fails it on the real unique constraint, at which point
    the winner's row is already visible. The savepoint here lets that
    loser catch the violation and adopt the winner's attempt instead of
    the whole assignment call failing outright."""
    team = await team_for_cohort_member(db, cohort_id=cohort_id, user_id=user_id)
    if team is None:
        return False
    team_progress = await _get_or_create_team_progress(db, item_id=item.id, team_id=team.id)
    if team_progress.mission_attempt_id is not None:
        return False

    # A mission split into several team-scoped steps (mission_step_key)
    # shares ONE attempt across every step's own team-progress row —
    # `team_mission_run_items` groups by mission_id on exactly that
    # assumption. If a sibling step for this same (mission, team) already
    # has an attempt, adopt it directly instead of going through
    # `assign_mission_run`'s resume search below, which only resumes an
    # attempt that's still `in_progress` — the moment the first step's
    # attempt is passed/failed, that search would mint a second,
    # disconnected attempt for this step, leaving the group's "shared"
    # attempt ambiguous (found live, 2026-09-14).
    sibling_attempt_id = await db.scalar(
        select(LmsProgramTeamItemProgress.mission_attempt_id)
        .join(LmsProgramItem, LmsProgramItem.id == LmsProgramTeamItemProgress.item_id)
        .where(
            LmsProgramTeamItemProgress.team_id == team.id,
            LmsProgramItem.mission_id == item.mission_id,
            LmsProgramItem.scope == "team",
            LmsProgramItem.id != item.id,
            LmsProgramTeamItemProgress.mission_attempt_id.isnot(None),
        )
        .limit(1)
    )
    if sibling_attempt_id is not None:
        team_progress.mission_attempt_id = sibling_attempt_id
        return True

    try:
        async with db.begin_nested():
            attempt = await assign_mission_run(
                db, mission_id=item.mission_id, team_id=team.id, cohort_id=cohort_id, variant_id=item.variant_id,
            )
            team_progress.mission_attempt_id = attempt.id
    except IntegrityError:
        await db.refresh(team_progress)
        return False
    except HTTPException as exc:
        if exc.status_code == status.HTTP_404_NOT_FOUND and "no variants" in str(exc.detail).lower():
            return False
        raise
    return True


async def sync_team_mission_runs(db: AsyncSession, *, team: Team) -> int:
    """Resync trigger for `_assign_team_mission_run`'s own documented gap:
    that function no-ops for a team-scoped mission_run item until the
    student is actually on a team, and nothing re-ran it once one formed —
    a team assigned to a cohort whose checklist was already handed out to
    its members (the ordinary ops flow: register, then form teams) got a
    team-scoped mission_run item permanently stuck at "not started" (found
    live, 2026-09-14). Call this once whenever a team gains members or its
    cohort scope: team creation (self-form or ops-assign, though a
    self-formed team has no `cohort_id` so this no-ops for it) and
    `join_team`. Safe to call any time — a no-op once every team-scoped
    item's progress row already has an attempt. Returns how many items it
    actually attached an attempt to, not how many it considered, so a
    caller can tell a real repair from a no-op.

    Only needs one team member to drive `_assign_team_mission_run` (it
    resolves the team from `(cohort_id, user_id)` but the row/attempt it
    creates is team-owned, not per-member) — so this doesn't loop over
    every teammate, just picks one."""
    if team.cohort_id is None:
        return 0
    resolved = await effective_cohort_program_items(db, team.cohort_id)
    if resolved is None:
        return 0
    _, items, _ = resolved
    mission_run_items = [i for i in items if i.item_type == "mission_run" and i.scope == "team" and i.mission_id]
    if not mission_run_items:
        return 0
    representative = await db.scalar(
        select(TeamMember.user_id).where(TeamMember.team_id == team.id).limit(1)
    )
    if representative is None:
        return 0
    attached = 0
    for item in mission_run_items:
        if await _assign_team_mission_run(db, item=item, cohort_id=team.cohort_id, user_id=representative):
            attached += 1
    return attached


async def sync_assignment_items(db: AsyncSession, *, assignment: LmsProgramAssignment) -> int:
    """Backfill — creates a progress row for any item the assignment's
    cohort currently resolves to (via `resolve_cohort_program`, so it
    automatically respects whichever override wins) that this assignment
    was never materialized against. The module docstring's "deliberate
    v1 gap" (adding a checklist item after students are already assigned
    never reached them) stops being a gap once callers that add items
    run this afterward — a no-op once every current item already has a
    row, so it's safe to call any time, not just right after an add.

    Team-scoped `mission_run` items are deliberately NOT gated on the
    `missing` check below, and that asymmetry is the whole point (found
    live, 2026-09-19): such an item's real state is the team's shared
    `LmsProgramTeamItemProgress` row, while the individual row this
    function creates is only a placeholder. Gating both on the
    placeholder's absence meant that once a student held their
    placeholder — which they do from the moment they're assigned — the
    item was never "missing", `_assign_team_mission_run` never ran, and
    the team never got its row or its `MissionAttempt`. The checklist
    tile then had no `mission_attempt_id` to open and clicking it
    silently did nothing, while this function honestly reported 0 items
    added no matter how many times ops hit "Resync students". Two
    independent things are being synced here, so they get two
    independent existence checks."""
    if assignment.cohort_id is None:
        return 0
    resolved = await resolve_cohort_program(db, assignment.cohort_id)
    if resolved is None:
        return 0
    _program, items = resolved
    existing_item_ids = set((await db.execute(
        select(LmsProgramItemProgress.item_id).where(LmsProgramItemProgress.assignment_id == assignment.id)
    )).scalars().all())
    missing = [item for item in items if item.id not in existing_item_ids]
    cohort = await db.get(Cohort, assignment.cohort_id) if missing else None
    for item in missing:
        progress = LmsProgramItemProgress(id=uuid.uuid4(), assignment_id=assignment.id, item_id=item.id)
        if item.item_type == "course" and item.course_id:
            await enroll(
                db, user_id=assignment.user_id, course_id=item.course_id, source="registration",
                program_id=cohort.program_id if cohort else None, registration_id=assignment.registration_id,
            )
        elif item.item_type == "book" and item.book_id:
            await enroll_book(
                db, user_id=assignment.user_id, book_id=item.book_id, source="program",
            )
        # A team-scoped mission_run gets only its placeholder row here —
        # the team pass below owns its attempt, for every such item rather
        # than only the ones missing a placeholder (see the docstring).
        elif item.item_type == "mission_run" and item.mission_id and item.scope != "team":
            sibling_attempt_id = await _sibling_individual_attempt(
                db, assignment_id=assignment.id, mission_id=item.mission_id, exclude_item_id=item.id,
            )
            if sibling_attempt_id is not None:
                progress.mission_attempt_id = sibling_attempt_id
            else:
                attempt = await assign_mission_run(
                    db, mission_id=item.mission_id, user_id=assignment.user_id,
                    cohort_id=assignment.cohort_id, variant_id=item.variant_id,
                )
                progress.mission_attempt_id = attempt.id
        db.add(progress)

    # Resolved once rather than per item: `_assign_team_mission_run` looks
    # the team up itself, but a student with no team at all is the common
    # case on a cohort that hasn't formed teams yet, and this skips the
    # whole pass for them instead of re-running that join per item.
    team_attached = 0
    team_run_items = [
        item for item in items
        if item.item_type == "mission_run" and item.scope == "team" and item.mission_id
    ]
    if team_run_items and await team_for_cohort_member(
        db, cohort_id=assignment.cohort_id, user_id=assignment.user_id,
    ) is not None:
        for item in team_run_items:
            if await _assign_team_mission_run(
                db, item=item, cohort_id=assignment.cohort_id, user_id=assignment.user_id,
            ):
                team_attached += 1

    if not missing and not team_attached:
        # Also self-heal any existing progress row whose mission_attempt_id belongs to a different mission
        # (e.g. a checklist item edited from Drone -> RocketLab after initial provisioning).
        repaired = 0
        existing_pairs = await _assignment_items_and_progress(db, assignment.id)
        existing_aids = {
            p.mission_attempt_id
            for i, p in existing_pairs
            if i.item_type == "mission_run" and i.scope != "team" and i.mission_id and p.mission_attempt_id
        }
        attempt_mission = (
            dict((await db.execute(
                select(MissionAttempt.id, MissionAttempt.mission_id).where(MissionAttempt.id.in_(existing_aids))
            )).all())
            if existing_aids else {}
        )
        for item, progress in existing_pairs:
            if (
                item.item_type == "mission_run"
                and item.scope != "team"
                and item.mission_id is not None
                and progress.mission_attempt_id is not None
                and attempt_mission.get(progress.mission_attempt_id) != item.mission_id
            ):
                sibling_aid = await _sibling_individual_attempt(
                    db, assignment_id=assignment.id, mission_id=item.mission_id, exclude_item_id=item.id,
                )
                if sibling_aid is not None:
                    progress.mission_attempt_id = sibling_aid
                else:
                    attempt = await assign_mission_run(
                        db, mission_id=item.mission_id, user_id=assignment.user_id,
                        cohort_id=assignment.cohort_id, variant_id=item.variant_id,
                    )
                    progress.mission_attempt_id = attempt.id
                progress.status = "pending"
                progress.completed_at = None
                repaired += 1
        if team_run_items:
            t = await team_for_cohort_member(db, cohort_id=assignment.cohort_id, user_id=assignment.user_id)
            if t is not None:
                tp_rows = (await db.execute(
                    select(LmsProgramTeamItemProgress).where(
                        LmsProgramTeamItemProgress.team_id == t.id,
                        LmsProgramTeamItemProgress.item_id.in_([i.id for i in team_run_items]),
                        LmsProgramTeamItemProgress.mission_attempt_id.isnot(None),
                    )
                )).scalars().all()
                tp_aids = {r.mission_attempt_id for r in tp_rows if r.mission_attempt_id}
                tp_amap = (
                    dict((await db.execute(
                        select(MissionAttempt.id, MissionAttempt.mission_id).where(MissionAttempt.id.in_(tp_aids))
                    )).all())
                    if tp_aids else {}
                )
                item_by_id = {i.id: i for i in team_run_items}
                for tp in tp_rows:
                    it = item_by_id.get(tp.item_id)
                    if it is not None and tp.mission_attempt_id and tp_amap.get(tp.mission_attempt_id) != it.mission_id:
                        tp.mission_attempt_id = None
                        tp.status = "pending"
                        tp.completed_at = None
                        if await _assign_team_mission_run(db, item=it, cohort_id=assignment.cohort_id, user_id=assignment.user_id):
                            repaired += 1
        if repaired:
            await db.flush()
        return repaired
    await db.flush()
    if cohort is not None and cohort.status == "completed" and not cohort.keep_course_access_after_completion:
        from app.services.lms.ops_integration import revoke_completed_cohort_course_access
        await revoke_completed_cohort_course_access(db, cohort)
    return len(missing) + team_attached


async def sync_program_assignments(db: AsyncSession, *, lms_program_id: uuid.UUID) -> int:
    """Backfill every existing assignment against this program — call
    after adding an item on the program's own checklist. Safe to call
    broadly: a cohort whose own override currently wins just no-ops."""
    assignments = (await db.execute(
        select(LmsProgramAssignment).where(LmsProgramAssignment.lms_program_id == lms_program_id)
    )).scalars().all()
    total = 0
    for assignment in assignments:
        total += await sync_assignment_items(db, assignment=assignment)
    return total


async def sync_cohort_assignments(db: AsyncSession, *, cohort_id: uuid.UUID) -> int:
    """Backfill every existing assignment in this one cohort — call after
    adding an item on a cohort's own override.

    Also creates a missing assignment outright for anyone already on a
    team in this cohort but never assigned at all — the gap
    `advance_teams` leaves behind when it ran before this cohort had any
    checklist to assign (`assign_lms_program` silently no-ops with
    nothing to resolve, and nothing ever retries it once a checklist
    exists): a team advances fine, but the advanced student never gets a
    checklist until this runs."""
    team_ids = (await db.execute(select(Team.id).where(Team.cohort_id == cohort_id))).scalars().all()
    if team_ids:
        member_user_ids = set((await db.execute(
            select(TeamMember.user_id).where(TeamMember.team_id.in_(team_ids))
        )).scalars().all())
        already_assigned = set((await db.execute(
            select(LmsProgramAssignment.user_id).where(LmsProgramAssignment.cohort_id == cohort_id)
        )).scalars().all())
        for user_id in member_user_ids - already_assigned:
            user = await db.get(User, user_id)
            registration_id = None
            if user is not None and user.contact_id is not None:
                registration_id = await db.scalar(
                    select(Registration.id).where(
                        Registration.contact_id == user.contact_id, Registration.cohort_id == cohort_id,
                        Registration.status != "cancelled",
                    )
                )
            await assign_lms_program(db, user_id=user_id, cohort_id=cohort_id, registration_id=registration_id)

    assignments = (await db.execute(
        select(LmsProgramAssignment).where(LmsProgramAssignment.cohort_id == cohort_id)
    )).scalars().all()
    total = 0
    for assignment in assignments:
        total += await sync_assignment_items(db, assignment=assignment)
    return total


async def _course_item_done(db: AsyncSession, *, user_id: uuid.UUID, course_id: uuid.UUID) -> bool:
    completion = await course_completion(db, user_id=user_id, course_id=course_id)
    modules = completion["modules"]
    return bool(modules) and all(m["completed"] for m in modules)


async def _design_dashboard_for_attempt(
    db: AsyncSession, *, mission_attempt_id: uuid.UUID, cache: dict[uuid.UUID, dict | None],
) -> dict | None:
    """Cached per attempt (not per checklist item) — several Madar phase
    tiles share one `mission_attempt_id` (see `start_attempt`'s
    single-flight resume), and the handoff spec is explicit: read the
    design state once per attempt per checklist load, not once per item.
    `None` means there's no design (or no attempt) to read from —
    callers treat that as "not done" rather than erroring, same posture
    the old whole-mission check took for a dangling attempt id."""
    if mission_attempt_id in cache:
        return cache[mission_attempt_id]
    attempt = await db.get(MissionAttempt, mission_attempt_id)
    design = (
        await db.scalar(select(Design).where(Design.attempt_id == mission_attempt_id))
        if attempt is not None else None
    )
    if attempt is None or design is None:
        cache[mission_attempt_id] = None
        return None
    variant = await db.get(MissionVariant, attempt.variant_id) if attempt.variant_id else None
    dash = await design_service.compute_dashboard(
        db, design=design, variant_config=(variant.config or {}) if variant else {}, attempt=attempt,
    )
    # 'setup' isn't a DESIGN_STEP_LABELS key (no gate/selection row of its
    # own — it's the wizard's free-text/guided-prompt tab), so its
    # completion isn't in `dash["steps"]`. Piggyback it on the same cached
    # lookup rather than a second query: SetupTab only ever writes
    # `design_objective` once the guided prompts are actually saved
    # (DesignMissionPage.tsx's SetupTab), so "has one" is a real signal,
    # unlike `design_name` which always starts pre-filled ("My CubeSat").
    dash["_setup_done"] = design.design_objective is not None
    dash["_poster_done"] = bool(design.poster_url and design.poster_url.strip())
    dash["_poster_url"] = design.poster_url
    # Self-check (2026-09) — the step keys the student has explicitly
    # confirmed via POST .../steps/{step_key}/confirm (routers/missions/
    # design.py), piggybacked here for the same reason `_setup_done` is:
    # one query per attempt, not one per checklist item.
    dash["_confirmed_steps"] = set(design.confirmed_steps or [])
    cache[mission_attempt_id] = dash
    return dash


async def _mission_run_item_done(
    db: AsyncSession, *, mission_attempt_id: uuid.UUID | None, mission_step_key: str | None,
    dashboard_cache: dict[uuid.UUID, dict | None],
) -> bool:
    if mission_attempt_id is None:
        return False
    attempt = await db.get(MissionAttempt, mission_attempt_id)
    if attempt is None:
        return False
    if mission_step_key is None:
        return attempt.status == "passed"

    mission = await db.get(Mission, attempt.mission_id)
    kind = mission.kind if mission else "design"
    if kind in ("drone", "rocketlab"):
        runtime_map = dashboard_cache.setdefault("_runtime", {})  # type: ignore[arg-type]
        if mission_attempt_id not in runtime_map:
            loaded = await compute_attempt_runtime_map(db, [mission_attempt_id])
            runtime_map.update(loaded)
        rt = runtime_map.get(mission_attempt_id) or {}
        return bool((rt.get("steps") or {}).get(mission_step_key, False))

    dash = await _design_dashboard_for_attempt(db, mission_attempt_id=mission_attempt_id, cache=dashboard_cache)
    if dash is None:
        return False
    if mission_step_key == "report":
        return dash["all_valid"]
    if mission_step_key == "poster":
        return dash["_poster_done"]
    if mission_step_key == "setup":
        ready = dash["_setup_done"]
    else:
        step = dash["steps"].get(mission_step_key)
        ready = bool(step and step["has_data"] and step["is_valid"])
    return ready and mission_step_key in dash["_confirmed_steps"]


async def _cohort_quiz_item_done(db: AsyncSession, *, program_item_id: uuid.UUID, user_id: uuid.UUID) -> bool:
    """A quiz item is "done" once submitted — this is framed as a
    diagnostic, not a pass/fail gate, so score never factors in here (see
    `app/models/lms/cohort_quiz.py`'s own note on that)."""
    return bool(await db.scalar(
        select(CohortQuizAttempt.id).where(
            CohortQuizAttempt.program_item_id == program_item_id,
            CohortQuizAttempt.user_id == user_id,
            CohortQuizAttempt.status == "submitted",
        )
    ))


async def _arcade_game_item_done(
    db: AsyncSession, *, arcade_game_id: uuid.UUID | None, arcade_game_mode: str | None, user_id: uuid.UUID,
) -> bool:
    """Autopass rule: a checklist `arcade_game` item is done as soon as the
    student has ANY passing attempt on `arcade_game_id` matching the
    configured difficulty (`explorer`, `engineer`, or `either`), whether they
    passed it inside the standalone Arcade earlier or launched it from the
    checklist drawer."""
    if arcade_game_id is None:
        return False
    stmt = select(ArcadeGameAttempt.id).where(
        ArcadeGameAttempt.game_id == arcade_game_id,
        ArcadeGameAttempt.user_id == user_id,
        ArcadeGameAttempt.passed.is_(True),
    )
    if arcade_game_mode in ("explorer", "engineer"):
        stmt = stmt.where(ArcadeGameAttempt.mode == arcade_game_mode)
    return bool(await db.scalar(stmt.limit(1)))


async def _book_item_done(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    book_id: uuid.UUID | None,
    book_edition_id: uuid.UUID | None = None,
    book_chapters: list[str] | None = None,
    book_profile: str | None = None,
    book_chapter: str | None = None,
    book_min_completion_pct: int | None = None,
) -> bool:
    """Auto-track completion for a `book` checklist step strictly across its chapter slice."""
    if book_id is None:
        return False

    prog = (
        await db.execute(
            select(LmsBookProgress).where(
                LmsBookProgress.user_id == user_id,
                LmsBookProgress.book_id == book_id,
            )
        )
    ).scalars().first()
    if prog is None:
        return False

    book = await db.get(LmsBook, book_id)
    if book is None:
        return False
    chapter_keys, _edition = await resolve_item_chapters(
        db,
        book,
        book_chapters=book_chapters,
        book_edition_id=book_edition_id,
        book_chapter=book_chapter,
        book_profile=book_profile,
    )
    threshold = int(book_min_completion_pct) if book_min_completion_pct is not None else 80
    return compute_book_slice_completion(book, prog, chapter_keys) >= threshold


async def refresh_item_progress(
    db: AsyncSession, *, progress: LmsProgramItemProgress | LmsProgramTeamItemProgress, item: LmsProgramItem,
    user_id: uuid.UUID, dashboard_cache: dict[uuid.UUID, dict | None] | None = None,
) -> str:
    """For `course`/`mission_run` items, recompute `status` from the real
    Enrollment/MissionAttempt state and persist it if it changed — never
    trust a stored 'done' alone, the same instinct
    `compute_dashboard`'s `all_valid` follows for Design missions. Manual/
    external/submission/article items are untouched here; their status is
    written directly by the self-check/confirm actions. Returns the
    resulting status.

    `progress` is whichever row actually holds this item's state — the
    individual `LmsProgramItemProgress` for an individual-scoped item, or
    the shared `LmsProgramTeamItemProgress` for a team-scoped one (only
    ever `mission_run` in practice, the one auto-tracked type that can be
    team-scoped — see that row's own `mission_attempt_id` docstring).
    Passing a team row for a non-auto-tracked item is harmless: the
    `item.item_type not in AUTO_TRACKED_TYPES` branch below returns its
    stored status unchanged either way, so every caller can pass whichever
    row applies without branching on item_type itself.

    `dashboard_cache`, when passed, is shared across every item in one
    checklist read (`get_student_checklist`/`_assignment_summary`/etc.) so
    several Madar phase items pointing at the same attempt only compute
    the design dashboard once — pass a fresh dict per call, not None, from
    any caller that loops over more than one item."""
    if item.item_type not in AUTO_TRACKED_TYPES:
        return progress.status

    if item.item_type == "course":
        done = await _course_item_done(db, user_id=user_id, course_id=item.course_id) if item.course_id else False
    elif item.item_type == "mission_run":
        done = await _mission_run_item_done(
            db, mission_attempt_id=progress.mission_attempt_id, mission_step_key=item.mission_step_key,
            dashboard_cache=dashboard_cache if dashboard_cache is not None else {},
        )
    elif item.item_type == "arcade_game":
        done = await _arcade_game_item_done(
            db, arcade_game_id=item.arcade_game_id, arcade_game_mode=item.arcade_game_mode, user_id=user_id,
        )
    elif item.item_type == "book":
        done = await _book_item_done(
            db,
            user_id=user_id,
            book_id=item.book_id,
            book_edition_id=getattr(item, "book_edition_id", None),
            book_chapters=getattr(item, "book_chapters", None),
            book_profile=item.book_profile,
            book_chapter=item.book_chapter,
            book_min_completion_pct=item.book_min_completion_pct,
        )
    else:  # "quiz"
        done = await _cohort_quiz_item_done(db, program_item_id=item.id, user_id=user_id)

    if done and progress.status != "done":
        progress.status = "done"
        progress.completed_at = datetime.now(timezone.utc)
        await award_program_item_target(db, item=item, target=progress, assignment_user_id=user_id)
    elif not done and progress.status == "done":
        # A course/attempt can un-complete (e.g. a mission gets reset) —
        # reflect that rather than leaving a stale "done".
        progress.status = "pending"
        progress.completed_at = None
    return progress.status


def compute_lock_states(
    items: list[LmsProgramItem], statuses: dict[uuid.UUID, str],
) -> dict[uuid.UUID, bool]:
    """Roadmap board gating. A regular item is locked iff `item.gated`
    **and** some *earlier* (by position) non-optional item on the same
    checklist isn't `done` yet — `awaiting_confirmation` doesn't count as
    done, so a submission pending review does not unlock the next tile
    (the spec's "done when accepted, not when uploaded" rule). Optional
    items never block anything and are never themselves locked by this
    rule (they can still be individually `gated`, but nothing about being
    optional stops them being reachable). `statuses` is keyed by item id —
    callers pass whatever's already been resolved (post
    `refresh_item_progress`), so this function does no I/O of its own.

    Checkpoints (`item_type == "checkpoint"`, always required team-scoped
    gates) hard-lock *everything* positioned after them while unlocked,
    regardless of each item's own `gated` flag — an unlocked checkpoint
    freezes the rest of the roadmap until the team locks it. A checkpoint
    tile itself is only ever locked by an *earlier* unlocked checkpoint
    (no skipping ahead); an incomplete section does NOT lock its own
    checkpoint tile — the team must still be able to open it to see X/Y
    section progress and the (disabled until eligible) lock action. Lock
    eligibility itself (only required *team-scoped* items in the section
    since the previous checkpoint block it — individual items never do,
    same rule as `team_final_submit_readiness`) is enforced by the lock
    endpoint, not here."""
    ordered = sorted(items, key=lambda i: i.position)
    locked: dict[uuid.UUID, bool] = {}
    blocked_by_earlier = False
    active_checkpoint_unlocked = False
    for item in ordered:
        is_checkpoint = item.item_type == "checkpoint"
        if is_checkpoint:
            locked[item.id] = active_checkpoint_unlocked
        elif active_checkpoint_unlocked:
            locked[item.id] = True
        else:
            locked[item.id] = bool(item.gated) and blocked_by_earlier
        if not item.optional and item.item_type != "team_setup" and statuses.get(item.id) != "done":
            blocked_by_earlier = True
            if is_checkpoint:
                active_checkpoint_unlocked = True
    return locked


async def certificate_gate_satisfied(db: AsyncSession, *, cohort_id: uuid.UUID, user_id: uuid.UUID | None) -> bool:
    """Whether this student's checklist (if any) is done enough to let the
    cohort's `student_completion` certificate issue. True when: the
    cohort has no checklist at all, its checklist doesn't require one
    (`certificate_required=False`), or every non-optional item is done.
    False when a checklist requires it and the student has no LMS
    account/assignment at all — an unassigned student's checklist is, by
    definition, not done. Only `complete_cohort`'s automatic path should
    call this; `issue_certificate_override` is the deliberate ops
    bypass and must not."""
    resolved = await resolve_cohort_program(db, cohort_id)
    if resolved is None:
        return True
    program, items = resolved
    if not program.certificate_required:
        return True
    required_items = [item for item in items if not item.optional]
    if not required_items:
        return True
    if user_id is None:
        return False

    assignment = await db.scalar(
        select(LmsProgramAssignment).where(
            LmsProgramAssignment.user_id == user_id, LmsProgramAssignment.cohort_id == cohort_id,
        )
    )
    if assignment is None:
        return False
    # Observer mode (2026-10): an observer's checklist never satisfies the
    # student certificate gate — observers are suppressed from
    # auto-issuance even with every item done.
    if getattr(assignment, "mode", "participant") == "observer":
        return False

    progress_rows = {
        p.item_id: p for p in (await db.execute(
            select(LmsProgramItemProgress).where(LmsProgramItemProgress.assignment_id == assignment.id)
        )).scalars().all()
    }
    # A required team-scoped item (mission_run or submission) has its real
    # state on the shared team row, never on this student's own individual
    # one — without this, the gate would check an individual row that's
    # either permanently unset (mission_run) or never written
    # (submission), and a cohort with any required team-scoped item could
    # never satisfy the certificate gate at all.
    team_progress_by_item = await _team_progress_by_item(
        db, pairs=[(item, progress_rows[item.id]) for item in required_items if item.id in progress_rows],
        cohort_id=cohort_id, user_id=user_id,
    )
    dashboard_cache: dict[uuid.UUID, dict | None] = {}
    for item in required_items:
        progress = progress_rows.get(item.id)
        if progress is None:
            return False
        team_progress = team_progress_by_item.get(item.id) if item.scope == "team" else None
        status = await refresh_item_progress(
            db, progress=team_progress or progress, item=item, user_id=user_id, dashboard_cache=dashboard_cache,
        )
        if status != "done":
            return False
    return True


async def resolve_effective_poster_template_url(
    db: AsyncSession,
    *,
    cohort: Cohort | None = None,
    cohort_id: uuid.UUID | None = None,
    lms_program: LmsProgram | None = None,
    lms_program_id: uuid.UUID | None = None,
) -> str | None:
    """Resolves the effective poster template URL following the inheritance chain:
    Cohort override -> Sessions Program (via Cohort) -> LMS Program -> Sessions Program (via LMS Program).
    """
    if cohort is None and cohort_id is not None:
        cohort = await db.get(Cohort, cohort_id)
    if cohort is not None and cohort.poster_template_url:
        return cohort.poster_template_url

    if cohort is not None and cohort.program_id is not None:
        sessions_prog = await db.get(Program, cohort.program_id)
        if sessions_prog and sessions_prog.poster_template_url:
            return sessions_prog.poster_template_url

    if lms_program is None and lms_program_id is not None:
        lms_program = await db.get(LmsProgram, lms_program_id)
    elif lms_program is None and cohort is not None and cohort.program_id is not None:
        lms_program = await db.scalar(
            select(LmsProgram).where(LmsProgram.program_id == cohort.program_id)
        )

    if lms_program is not None:
        if lms_program.poster_template_url:
            return lms_program.poster_template_url
        if lms_program.program_id is not None:
            sessions_prog = await db.get(Program, lms_program.program_id)
            if sessions_prog and sessions_prog.poster_template_url:
                return sessions_prog.poster_template_url

    return None


async def _certificate_earned(db: AsyncSession, registration_id: uuid.UUID | None) -> bool:
    if registration_id is None:
        return False
    return await db.scalar(select(Certificate.id).where(Certificate.registration_id == registration_id)) is not None


async def _assignment_items_and_progress(
    db: AsyncSession, assignment_id: uuid.UUID,
) -> list[tuple[LmsProgramItem, LmsProgramItemProgress]]:
    """The assignment's own materialized item set, resolved via its
    progress rows rather than re-resolving `resolve_cohort_program` on
    every read — `sync_assignment_items` (see module docstring) is what
    keeps those progress rows caught up with a later checklist edit,
    not this function re-deriving them live."""
    progress_rows = (await db.execute(
        select(LmsProgramItemProgress).where(LmsProgramItemProgress.assignment_id == assignment_id)
    )).scalars().all()
    if not progress_rows:
        return []
    item_ids = [p.item_id for p in progress_rows]
    items_by_id = {
        i.id: i for i in (await db.execute(select(LmsProgramItem).where(LmsProgramItem.id.in_(item_ids)))).scalars().all()
    }
    pairs = [(items_by_id[p.item_id], p) for p in progress_rows if p.item_id in items_by_id]
    pairs.sort(key=lambda pair: pair[0].position)
    return pairs


async def team_for_cohort_member(db: AsyncSession, *, cohort_id: uuid.UUID | None, user_id: uuid.UUID) -> Team | None:
    """The caller's `Team` within this cohort, or None if they're not on
    one — a solo/no-cohort assignment (`cohort_id` None) never has a team.
    One row expected in practice (a student holds at most one team per
    cohort); `.first()` rather than erroring keeps this a lookup, not an
    invariant check that has no business living here."""
    if cohort_id is None:
        return None
    return await db.scalar(
        select(Team).join(TeamMember, TeamMember.team_id == Team.id)
        .where(TeamMember.user_id == user_id, Team.cohort_id == cohort_id)
    )


async def ensure_observer_team(db: AsyncSession, *, cohort_id: uuid.UUID | None, user_id: uuid.UUID) -> Team | None:
    """Self-serve observer team (2026-10, observer mode): the observer's
    `Team` within this cohort, creating a flagged `is_observer=True` team
    (`[Observer] Team N`) when they aren't on one yet. A solo/no-cohort
    assignment (`cohort_id` None) never has a team — returns None, same
    posture as `team_for_cohort_member`.

    An existing team an observer lands on is flagged `is_observer=True` in
    place — observers are never placed on real student teams (the
    try-as-observer onboarding always routes them here first), so an
    observer writing to a team makes it a test team by definition."""
    if cohort_id is None:
        return None
    team = await team_for_cohort_member(db, cohort_id=cohort_id, user_id=user_id)
    if team is not None:
        if not getattr(team, "is_observer", False):
            team.is_observer = True
            await db.flush()
        return team
    existing_count = await db.scalar(
        select(func.count(Team.id)).where(Team.cohort_id == cohort_id)
    ) or 0
    from app.services.teams import generate_unique_join_code
    team = Team(
        id=uuid.uuid4(), name=f"[Observer] Team {existing_count + 1}",
        cohort_id=cohort_id, created_by=user_id, is_observer=True,
        join_code=await generate_unique_join_code(db, cohort_id=cohort_id),
    )
    db.add(team)
    await db.flush()
    db.add(TeamMember(team_id=team.id, user_id=user_id))
    await db.flush()
    return team


def _effective_status(
    item: LmsProgramItem, progress: LmsProgramItemProgress,
    team_progress_by_item: dict[uuid.UUID, LmsProgramTeamItemProgress],
) -> str:
    """The status that's actually true for this item — the shared team row
    for a team-scoped item, the individual row otherwise. Doesn't refresh
    course/mission_run status against live Enrollment/MissionAttempt state
    (see `refresh_item_progress`); callers that need that still call it
    themselves, this is only for callers (the roster's pending-confirmations
    filter) that just need to know if the stored status is
    `awaiting_confirmation`, which auto-tracked items never set anyway."""
    team_progress = team_progress_by_item.get(item.id) if item.scope == "team" else None
    return team_progress.status if team_progress is not None else progress.status


async def _team_progress_by_item(
    db: AsyncSession, *, pairs: list[tuple[LmsProgramItem, LmsProgramItemProgress]],
    cohort_id: uuid.UUID | None, user_id: uuid.UUID,
) -> dict[uuid.UUID, LmsProgramTeamItemProgress]:
    """Every team-scoped item's shared progress row for this cohort
    member's team, keyed by item_id — the one lookup any reader of an
    assignment's items needs before trusting an item's status/submitted_url:
    a team-scoped item's real state never lives on the individual row."""
    team = await team_for_cohort_member(db, cohort_id=cohort_id, user_id=user_id)
    team_item_ids = [item.id for item, _ in pairs if item.scope == "team"]
    if team is None or not team_item_ids:
        return {}
    rows = (await db.execute(
        select(LmsProgramTeamItemProgress).where(
            LmsProgramTeamItemProgress.team_id == team.id,
            LmsProgramTeamItemProgress.item_id.in_(team_item_ids),
        )
    )).scalars().all()
    return {r.item_id: r for r in rows}


async def _get_or_create_team_progress(
    db: AsyncSession, *, item_id: uuid.UUID, team_id: uuid.UUID,
) -> LmsProgramTeamItemProgress:
    row = await db.scalar(
        select(LmsProgramTeamItemProgress).where(
            LmsProgramTeamItemProgress.item_id == item_id, LmsProgramTeamItemProgress.team_id == team_id,
        )
    )
    if row is not None:
        return row
    # Race-safe upsert: two teammates submitting the same team-scoped item
    # at the same time both see row=None above.  The savepoint lets the loser
    # catch the unique-constraint violation and re-SELECT the winner's row
    # instead of crashing with an unhandled IntegrityError.
    try:
        async with db.begin_nested():
            row = LmsProgramTeamItemProgress(id=uuid.uuid4(), item_id=item_id, team_id=team_id)
            db.add(row)
            await db.flush()
        return row
    except IntegrityError:
        # Lost the race — the other request already created it.
        row = await db.scalar(
            select(LmsProgramTeamItemProgress).where(
                LmsProgramTeamItemProgress.item_id == item_id, LmsProgramTeamItemProgress.team_id == team_id,
            )
        )
        assert row is not None, "row disappeared after IntegrityError — should not happen"
        return row


async def checklist_item_write_target(
    db: AsyncSession, *, assignment: LmsProgramAssignment, item: LmsProgramItem,
    individual: LmsProgramItemProgress, user_id: uuid.UUID,
) -> LmsProgramItemProgress | LmsProgramTeamItemProgress:
    """Where a checklist item's mutable state (status/submitted_url/
    completed_at/confirmed_by_user_id) actually lives. `individual` items
    write straight to their own `LmsProgramItemProgress` row — `individual`
    passed in, unchanged, same as before this function existed. `team`
    items write to the shared `LmsProgramTeamItemProgress` row for the
    caller's Team in this assignment's cohort, created on first write, so
    every teammate's edit lands on the same row — `individual`'s own row
    still exists (materialized at assignment time, see module docstring)
    but its state is never read or written once an item is team-scoped."""
    if item.scope != "team":
        return individual
    team = await team_for_cohort_member(db, cohort_id=assignment.cohort_id, user_id=user_id)
    if team is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="This is a team task — you're not on a team, join a team first to work on it")
    return await _get_or_create_team_progress(db, item_id=item.id, team_id=team.id)


async def checklist_item_locked(db: AsyncSession, *, assignment: LmsProgramAssignment, item: LmsProgramItem) -> bool:
    """Server-side twin of the board's own "not-powered → no-op" rule —
    what `complete_program_item`/`submit_program_item` 409 on, so a
    locked tile can't be completed by calling the API directly even
    though the client already hides/disables it. Recomputes this whole
    assignment's lock state (a handful of items, workshop-scale tool —
    same "just re-fetch" posture DesignMissionPage's own re-fetch-per-save
    takes) rather than trusting anything the client sent."""
    pairs = await _assignment_items_and_progress(db, assignment.id)
    team_progress_by_item = await _team_progress_by_item(
        db, pairs=pairs, cohort_id=assignment.cohort_id, user_id=assignment.user_id,
    )
    dashboard_cache: dict[uuid.UUID, dict | None] = {}
    statuses: dict[uuid.UUID, str] = {}
    for row_item, progress in pairs:
        team_progress = team_progress_by_item.get(row_item.id) if row_item.scope == "team" else None
        statuses[row_item.id] = await refresh_item_progress(
            db, progress=team_progress or progress, item=row_item, user_id=assignment.user_id,
            dashboard_cache=dashboard_cache,
        )
    locked = compute_lock_states([row_item for row_item, _ in pairs], statuses)
    return locked.get(item.id, False)


async def team_final_locked(db: AsyncSession, *, assignment: LmsProgramAssignment, item: LmsProgramItem) -> bool:
    """True once this item's team has already finally submitted (see
    `Team.final_locked_at`'s own docstring) — checked only for
    `scope=="team"` items; an individual-scoped item is never blocked by
    the team's lock."""
    if item.scope != "team":
        return False
    team = await team_for_cohort_member(db, cohort_id=assignment.cohort_id, user_id=assignment.user_id)
    return team is not None and team.final_locked_at is not None


async def team_final_locked_for_attempt(db: AsyncSession, *, attempt_id: uuid.UUID) -> bool:
    """Same check as `team_final_locked`, but keyed off a `MissionAttempt`
    rather than an assignment/item pair — for the design-mission write
    endpoints (`routers/missions/design.py`), which mutate an attempt
    directly and never see the checklist item that owns it. A team-scoped
    `mission_run` item's shared attempt lives on `LmsProgramTeamItemProgress.
    mission_attempt_id` (see that column's own docstring); an attempt with
    no such row is either individual-scoped or not on any checklist at
    all, and is never blocked by a team's lock."""
    team_id = await db.scalar(
        select(LmsProgramTeamItemProgress.team_id).where(
            LmsProgramTeamItemProgress.mission_attempt_id == attempt_id,
        )
    )
    if team_id is None:
        return False
    team = await db.get(Team, team_id)
    return team is not None and team.final_locked_at is not None


async def team_final_submit_readiness(
    db: AsyncSession, *, assignment: LmsProgramAssignment,
) -> tuple[bool, str | None]:
    """True once every required (non-optional), *team-scoped* item on this
    assignment's checklist is `"done"` — an individual-scoped item never
    blocks this (2026-09-19, reversed from an earlier version that also
    required every individual item done: the user's own testing found a
    single leftover personal task kept "Final Submit" disabled even
    though the team's own deliverables were all in). `RoadmapBoard.tsx`
    computes the button's enabled state the same way (`teamReady`,
    filtered to `item.scope === "team"`), so the two must keep agreeing.
    Uses the same live-refreshed status `get_student_checklist` shows (via
    `refresh_item_progress`, not the cheaper stored-only
    `_effective_status`). Returns `(ready, reason)` — `reason` is a
    human-readable string for the 400 detail when not ready."""
    team = await team_for_cohort_member(db, cohort_id=assignment.cohort_id, user_id=assignment.user_id)
    pairs = await _assignment_items_and_progress(db, assignment.id)
    team_progress_by_item = await _team_progress_by_item(
        db, pairs=pairs, cohort_id=assignment.cohort_id, user_id=assignment.user_id,
    )
    dashboard_cache: dict[uuid.UUID, dict | None] = {}
    for item, progress in pairs:
        if item.optional or item.scope != "team":
            continue
        team_progress = team_progress_by_item.get(item.id)
        item_status = await refresh_item_progress(
            db, progress=team_progress or progress, item=item, user_id=assignment.user_id,
            dashboard_cache=dashboard_cache,
        )
        if item.item_type == "team_setup" and team is not None and item_status == "pending":
            item_status = "done"
        if item_status != "done":
            return False, f"'{item.title}' isn't done yet"
    return True, None


async def checkpoint_lock_readiness(
    db: AsyncSession, *, assignment: LmsProgramAssignment, item: LmsProgramItem,
) -> tuple[bool, str | None]:
    """True once the team may lock this `checkpoint` item: every required
    (non-optional), *team-scoped* item positioned after the previous
    checkpoint (or the start of the checklist when there is none) and
    before this checkpoint is `"done"` — an individual-scoped item never
    blocks this, the exact same rule as `team_final_submit_readiness`
    (one leftover personal task must not hold the whole team back). Uses
    the same live-refreshed status `get_student_checklist` shows (via
    `refresh_item_progress`). Returns `(ready, reason)` — `reason` is a
    human-readable string for the 400 detail when not ready. Callers must
    check `checklist_item_locked` first: an earlier unlocked checkpoint
    (skipping ahead) 409s there, not here."""
    pairs = await _assignment_items_and_progress(db, assignment.id)
    team_progress_by_item = await _team_progress_by_item(
        db, pairs=pairs, cohort_id=assignment.cohort_id, user_id=assignment.user_id,
    )
    prev_checkpoint_position = max(
        (row_item.position for row_item, _ in pairs
         if row_item.item_type == "checkpoint" and row_item.position < item.position),
        default=None,
    )
    dashboard_cache: dict[uuid.UUID, dict | None] = {}
    for row_item, progress in pairs:
        if row_item.optional or row_item.scope != "team" or row_item.item_type in ("checkpoint", "team_setup"):
            continue
        if prev_checkpoint_position is not None and row_item.position <= prev_checkpoint_position:
            continue
        if row_item.position >= item.position:
            continue
        team_progress = team_progress_by_item.get(row_item.id)
        item_status = await refresh_item_progress(
            db, progress=team_progress or progress, item=row_item, user_id=assignment.user_id,
            dashboard_cache=dashboard_cache,
        )
        if item_status != "done":
            return False, f"'{row_item.title}' isn't done yet"
    return True, None


async def team_section_frozen(db: AsyncSession, *, assignment: LmsProgramAssignment, item: LmsProgramItem) -> bool:
    """True once this item sits *above* (lower position than) a locked
    checkpoint on its team's checklist — the checkpoint freeze. Checked
    only for `scope=="team"` items; an individual-scoped item is never
    frozen (same posture as `team_final_locked`), and a `checkpoint` item
    itself is never frozen (locking a later checkpoint must stay possible
    once its own section is done). Checkpoint state is the stored team
    row — checkpoints are never auto-tracked, so `refresh_item_progress`
    would return the same value. Callers 409 on True, same as the final
    lock."""
    if item.scope != "team" or item.item_type == "checkpoint":
        return False
    team = await team_for_cohort_member(db, cohort_id=assignment.cohort_id, user_id=assignment.user_id)
    if team is None:
        return False
    pairs = await _assignment_items_and_progress(db, assignment.id)
    checkpoint_ids = [
        row_item.id for row_item, _ in pairs
        if row_item.item_type == "checkpoint" and not row_item.optional
        and row_item.position > item.position
    ]
    if not checkpoint_ids:
        return False
    rows = (await db.execute(
        select(LmsProgramTeamItemProgress).where(
            LmsProgramTeamItemProgress.team_id == team.id,
            LmsProgramTeamItemProgress.item_id.in_(checkpoint_ids),
            LmsProgramTeamItemProgress.status == "done",
        )
    )).scalars().all()
    return len(rows) > 0


async def team_frozen_step_keys_for_attempt(db: AsyncSession, *, attempt_id: uuid.UUID) -> set[str]:
    """The `mission_step_key` phases of team-scoped `mission_run` tiles
    backed by this shared design attempt that sit above a locked
    checkpoint — the design-mission slice of the checkpoint freeze. Only
    the *confirmed state* of these phases freezes (the design confirm
    endpoint 409s on them); every other design write stays open, because
    the same shared attempt also drives downstream-phase tiles below the
    checkpoint that the team must keep editing. An attempt with no team
    progress row (individual-scoped, or not on any checklist) is never
    frozen."""
    rows = (await db.execute(
        select(LmsProgramTeamItemProgress).where(
            LmsProgramTeamItemProgress.mission_attempt_id == attempt_id,
        )
    )).scalars().all()
    if not rows:
        return set()
    items = {
        i.id: i for i in (await db.execute(
            select(LmsProgramItem).where(LmsProgramItem.id.in_({r.item_id for r in rows}))
        )).scalars().all()
    }
    frozen: set[str] = set()
    team_ids = {r.team_id for r in rows}
    for team_id in team_ids:
        team_item_ids = {r.item_id for r in rows if r.team_id == team_id}
        team_tiles = [
            items[iid] for iid in team_item_ids if iid in items
            and items[iid].scope == "team" and items[iid].item_type == "mission_run"
            and items[iid].mission_step_key
        ]
        if not team_tiles:
            continue
        owner = team_tiles[0]
        siblings = (await db.execute(
            select(LmsProgramItem).where(
                LmsProgramItem.owner_type == owner.owner_type,
                LmsProgramItem.owner_id == owner.owner_id,
                LmsProgramItem.item_type == "checkpoint",
                LmsProgramItem.optional.is_(False),
            )
        )).scalars().all()
        if not siblings:
            continue
        # Checkpoint team rows live in this same table but carry no
        # mission_attempt_id, so they never appear in `rows` above —
        # fetch their locked positions explicitly.
        cp_rows = (await db.execute(
            select(LmsProgramTeamItemProgress).where(
                LmsProgramTeamItemProgress.team_id == team_id,
                LmsProgramTeamItemProgress.item_id.in_([c.id for c in siblings]),
                LmsProgramTeamItemProgress.status == "done",
            )
        )).scalars().all()
        done_ids = {r.item_id for r in cp_rows}
        locked_positions = {c.position for c in siblings if c.id in done_ids}
        for tile in team_tiles:
            if any(cp_pos > tile.position for cp_pos in locked_positions):
                frozen.add(tile.mission_step_key)
    return frozen


async def _award_ops_team_setup_points(
    db: AsyncSession,
    *,
    item: LmsProgramItem,
    team: Team,
    team_progress: LmsProgramTeamItemProgress | None,
) -> None:
    """Award a derived-done `team_setup` step for ops-created teams that
    never wrote a `LmsProgramTeamItemProgress` row."""
    if team_progress is not None:
        await award_program_item_target(db, item=item, target=team_progress)
        return
    member_ids = list((await db.execute(
        select(TeamMember.user_id).where(TeamMember.team_id == team.id)
    )).scalars().all())
    if member_ids:
        await award_program_item_points(
            db, item_id=item.id, user_ids=member_ids, ref={"team_id": str(team.id)},
        )


async def get_student_checklist(db: AsyncSession, *, assignment_id: uuid.UUID, user_id: uuid.UUID) -> dict | None:
    """None means either the assignment doesn't exist or belongs to a
    different student — the router turns both into a plain 404, never
    leaking which."""
    assignment = await db.get(LmsProgramAssignment, assignment_id)
    if assignment is None or assignment.user_id != user_id:
        return None
    from app.services.lms.invite_grants import is_user_cohort_grant_expired
    if await is_user_cohort_grant_expired(db, user_id=user_id, cohort_id=assignment.cohort_id):
        return None
    program = await db.get(LmsProgram, assignment.lms_program_id)
    if program is None:
        return None
    cohort = await db.get(Cohort, assignment.cohort_id) if assignment.cohort_id else None
    # Load the underlying sessions Program so its plain name (e.g. "Ru'ya")
    # drives the student-facing title and subtitle — not the LMS program name
    # (which is an ops-internal checklist label like "Ru'ya Checklist").
    sessions_program = (
        await db.get(Program, cohort.program_id)
        if cohort and cohort.program_id else None
    )
    effective_poster_template_url = await resolve_effective_poster_template_url(
        db, cohort=cohort, lms_program=program,
    )

    pairs = await _assignment_items_and_progress(db, assignment_id)

    # Just-in-Time auto-sync: keep assignment progress rows and team mission attempts
    # caught up on read, so students never encounter missing items or "Syncing mission..."
    team = None
    if assignment.cohort_id:
        try:
            team = await team_for_cohort_member(db, cohort_id=assignment.cohort_id, user_id=user_id)
            resolved = await resolve_cohort_program(db, assignment.cohort_id)
            if resolved is not None:
                _, cohort_items = resolved
                cohort_item_ids = {i.id for i in cohort_items}
                pair_item_ids = {item.id for item, _ in pairs}
                missing_items = bool(cohort_item_ids - pair_item_ids)

                unwired_team_items = False
                if team is not None:
                    team_run_item_ids = [
                        i.id for i in cohort_items
                        if i.item_type == "mission_run" and i.scope == "team" and i.mission_id
                    ]
                    if team_run_item_ids:
                        wired_count = await db.scalar(
                            select(func.count(LmsProgramTeamItemProgress.id))
                            .where(
                                LmsProgramTeamItemProgress.team_id == team.id,
                                LmsProgramTeamItemProgress.item_id.in_(team_run_item_ids),
                                LmsProgramTeamItemProgress.mission_attempt_id.isnot(None),
                            )
                        )
                        if (wired_count or 0) < len(team_run_item_ids):
                            unwired_team_items = True

                ind_run_aids = {
                    p.mission_attempt_id
                    for item, p in pairs
                    if item.item_type == "mission_run" and item.scope != "team" and item.mission_id and p.mission_attempt_id
                }
                stale_attempt_items = False
                if ind_run_aids:
                    ind_amap = dict((await db.execute(
                        select(MissionAttempt.id, MissionAttempt.mission_id).where(MissionAttempt.id.in_(ind_run_aids))
                    )).all())
                    stale_attempt_items = any(
                        item.item_type == "mission_run"
                        and item.scope != "team"
                        and item.mission_id is not None
                        and p.mission_attempt_id is not None
                        and ind_amap.get(p.mission_attempt_id) != item.mission_id
                        for item, p in pairs
                    )
                if not stale_attempt_items and team is not None:
                    tp_check_rows = (await db.execute(
                        select(LmsProgramTeamItemProgress.item_id, LmsProgramTeamItemProgress.mission_attempt_id)
                        .where(
                            LmsProgramTeamItemProgress.team_id == team.id,
                            LmsProgramTeamItemProgress.mission_attempt_id.isnot(None),
                        )
                    )).all()
                    if tp_check_rows:
                        tp_amap = dict((await db.execute(
                            select(MissionAttempt.id, MissionAttempt.mission_id)
                            .where(MissionAttempt.id.in_([aid for _, aid in tp_check_rows if aid]))
                        )).all())
                        item_map_by_id = {i.id: i for i in cohort_items}
                        stale_attempt_items = any(
                            (it := item_map_by_id.get(iid)) is not None
                            and it.item_type == "mission_run"
                            and it.scope == "team"
                            and it.mission_id is not None
                            and tp_amap.get(aid) != it.mission_id
                            for iid, aid in tp_check_rows
                        )

                if missing_items or unwired_team_items or stale_attempt_items:
                    added = await sync_assignment_items(db, assignment=assignment)
                    if added > 0:
                        await db.commit()
                        pairs = await _assignment_items_and_progress(db, assignment_id)
        except Exception as exc:
            logger.warning("JIT checklist auto-sync failed for assignment %s: %s", assignment_id, exc)
            try:
                await db.rollback()
            except Exception:
                pass
            pairs = await _assignment_items_and_progress(db, assignment_id)

    mission_ids = {item.mission_id for item, _ in pairs if item.mission_id}
    mission_kinds = dict((await db.execute(
        select(Mission.id, Mission.kind).where(Mission.id.in_(mission_ids))
    )).all()) if mission_ids else {}
    arcade_game_ids = {item.arcade_game_id for item, _ in pairs if item.arcade_game_id}
    arcade_games: dict[uuid.UUID, ArcadeGame] = {}
    if arcade_game_ids:
        ag_rows = (await db.execute(select(ArcadeGame).where(ArcadeGame.id.in_(arcade_game_ids)))).scalars().all()
        arcade_games = {g.id: g for g in ag_rows}
    book_ids = {item.book_id for item, _ in pairs if item.book_id}
    books_map: dict[uuid.UUID, LmsBook] = {}
    if book_ids:
        bk_rows = (await db.execute(select(LmsBook).where(LmsBook.id.in_(book_ids)))).scalars().all()
        books_map = {b.id: b for b in bk_rows}
    book_edition_ids = {getattr(item, "book_edition_id", None) for item, _ in pairs if getattr(item, "book_edition_id", None)}
    book_editions_map: dict[uuid.UUID, LmsBookEdition] = {}
    if book_edition_ids:
        ed_rows = (await db.execute(select(LmsBookEdition).where(LmsBookEdition.id.in_(book_edition_ids)))).scalars().all()
        book_editions_map = {e.id: e for e in ed_rows}
    video_item_ids = [item.id for item, _ in pairs if item.guideline_kind == "video"]
    guideline_videos: dict[uuid.UUID, Video] = {}
    if video_item_ids:
        video_rows = (await db.execute(
            select(Video).where(Video.owner_type == "program_item_guideline", Video.owner_id.in_(video_item_ids))
        )).scalars().all()
        guideline_videos = {v.owner_id: v for v in video_rows}

    # Team-scoped items read their state from the shared team row instead
    # of the individual one materialized above — one lookup for the
    # caller's team, one batched query for every team-scoped item's
    # progress row, one for the names of whoever last touched each.
    if team is None and assignment.cohort_id:
        team = await team_for_cohort_member(db, cohort_id=assignment.cohort_id, user_id=user_id)
    team_item_ids = [item.id for item, _ in pairs if item.scope == "team"]
    team_progress_by_item: dict[uuid.UUID, LmsProgramTeamItemProgress] = {}
    updater_names: dict[uuid.UUID, str] = {}
    if team is not None and team_item_ids:
        rows = (await db.execute(
            select(LmsProgramTeamItemProgress).where(
                LmsProgramTeamItemProgress.team_id == team.id,
                LmsProgramTeamItemProgress.item_id.in_(team_item_ids),
            )
        )).scalars().all()
        team_progress_by_item = {r.item_id: r for r in rows}
        updater_ids = {r.updated_by_user_id for r in rows if r.updated_by_user_id}
        if updater_ids:
            updater_names = dict((await db.execute(
                select(User.id, User.full_name).where(User.id.in_(updater_ids))
            )).all())

    # Individual-row updates have one possible author — the student
    # themselves — so a single lookup covers every such item below,
    # unlike the per-item `updater_names` batch the team rows needed.
    student = await db.get(User, user_id)
    student_name = student.full_name if student else None

    team_final_locked_by_name: str | None = None
    if team is not None and team.final_locked_by is not None:
        if team.final_locked_by == user_id:
            team_final_locked_by_name = student_name
        elif team.final_locked_by in updater_names:
            team_final_locked_by_name = updater_names[team.final_locked_by]
        else:
            locked_user = await db.get(User, team.final_locked_by)
            team_final_locked_by_name = locked_user.full_name if locked_user else None

    resolved_attempt_ids = [
        ((team_progress_by_item.get(item.id) if item.scope == "team" else None) or progress).mission_attempt_id
        for item, progress in pairs
        if item.item_type == "mission_run"
    ]
    runtime_map = await compute_attempt_runtime_map(
        db, [aid for aid in resolved_attempt_ids if aid is not None],
    )
    dashboard_cache: dict[uuid.UUID, dict | None] = {"_runtime": runtime_map}  # type: ignore[dict-item]
    statuses: dict[uuid.UUID, str] = {}
    rows: list[dict] = []
    for item, progress in pairs:
        team_progress = team_progress_by_item.get(item.id) if item.scope == "team" else None
        # The shared attempt id for a team-scoped mission_run lives on
        # team_progress, never on this student's own individual row (see
        # LmsProgramTeamItemProgress.mission_attempt_id's docstring) — use
        # whichever row actually holds this item's state throughout.
        attempt_id = (team_progress or progress).mission_attempt_id
        status = await refresh_item_progress(
            db, progress=team_progress or progress, item=item, user_id=user_id, dashboard_cache=dashboard_cache,
        )
        # Team formation: done = in a team. Ops-created teams never wrote a
        # team_setup progress row, so derive it — stored row (if any) still
        # wins when done/awaiting, but mere membership completes the step.
        if item.item_type == "team_setup" and team is not None and status == "pending":
            status = "done"
            await _award_ops_team_setup_points(db, item=item, team=team, team_progress=team_progress)
        statuses[item.id] = status
        submitted_url = team_progress.submitted_url if team_progress is not None else progress.submitted_url
        submitted_text = team_progress.submitted_text if team_progress is not None else progress.submitted_text
        submitted_links = team_progress.submitted_links if team_progress is not None else progress.submitted_links
        m_kind = mission_kinds.get(item.mission_id)
        if item.item_type == "mission_run" and attempt_id and m_kind == "design":
            dash = await _design_dashboard_for_attempt(db, mission_attempt_id=attempt_id, cache=dashboard_cache)
            if dash and dash.get("_poster_url") and (item.mission_step_key == "poster" or not submitted_url):
                submitted_url = dash["_poster_url"]
        item_substeps = (
            build_item_substeps(
                runtime_map.get(attempt_id) if attempt_id else None,
                mission_kind=m_kind,
                step_key=item.mission_step_key,
            )
            if item.item_type == "mission_run"
            else []
        )
        updated_at = team_progress.updated_at if team_progress is not None else progress.updated_at
        updated_by_name = (
            updater_names.get(team_progress.updated_by_user_id)
            if team_progress is not None and team_progress.updated_by_user_id
            else (student_name if team_progress is None and progress.updated_at else None)
        )
        guideline_video = guideline_videos.get(item.id)
        guideline_url = item.guideline_url
        guideline_video_uploaded = False
        if guideline_video is not None:
            if guideline_video.provider in ("youtube", "vimeo"):
                guideline_url = guideline_video.embed_url
            elif guideline_video.provider == "upload":
                guideline_video_uploaded = True
        rows.append({
            "id": item.id, "position": item.position, "item_type": item.item_type,
            "title": item.title, "description": item.description,
            "optional": item.optional, "requires_confirmation": item.requires_confirmation,
            "status": status, "course_id": item.course_id,
            "mission_attempt_id": attempt_id,
            "mission_id": item.mission_id, "mission_kind": mission_kinds.get(item.mission_id),
            "external_url": item.external_url, "submission_prompt": item.submission_prompt,
            "arcade_game_id": item.arcade_game_id,
            "arcade_game_key": arcade_games[item.arcade_game_id].game_key if item.arcade_game_id and item.arcade_game_id in arcade_games else None,
            "arcade_game_title": arcade_games[item.arcade_game_id].title if item.arcade_game_id and item.arcade_game_id in arcade_games else None,
            "arcade_game_mode": item.arcade_game_mode,
            "book_id": item.book_id,
            "book_title": books_map[item.book_id].title if item.book_id and item.book_id in books_map else None,
            "book_edition_id": getattr(item, "book_edition_id", None),
            "book_edition_title": book_editions_map[item.book_edition_id].title if getattr(item, "book_edition_id", None) and item.book_edition_id in book_editions_map else None,
            "book_profile": item.book_profile,
            "book_chapter": item.book_chapter,
            "book_chapters": getattr(item, "book_chapters", None),
            "book_min_completion_pct": item.book_min_completion_pct,
            "has_pdf": item.pdf_path is not None,
            "submitted_url": submitted_url,
            "submission_field_type": item.submission_field_type,
            "submitted_text": submitted_text,
            "submission_multi_link": item.submission_multi_link,
            "submitted_links": submitted_links,
            "submission_link_labels": item.submission_link_labels,
            "submission_table_config": item.submission_table_config,
            "deadline_at": item.deadline_at,
            "session_date": item.session_date, "session_starts_at": item.session_starts_at,
            "session_location": item.session_location, "session_meeting_url": item.session_meeting_url,
            "scope": item.scope,
            "updated_by_name": updated_by_name,
            "updated_at": updated_at,
            "mission_step_key": item.mission_step_key, "substeps": item_substeps, "gated": item.gated,
            "guideline_kind": item.guideline_kind, "guideline_url": guideline_url,
            "guideline_video_uploaded": guideline_video_uploaded,
            "checkpoint_label": item.checkpoint_label,
            "poster_template_url": effective_poster_template_url if item.mission_step_key == "poster" else None,
            "max_team_size": getattr(item, "max_team_size", None),
            "kit_template_id": getattr(item, "kit_template_id", None),
            "kit_allow_datasheets": bool(getattr(item, "kit_allow_datasheets", True)),
        })

    locked_by_item = compute_lock_states([item for item, _ in pairs], statuses)
    items_out = [{**row, "locked": locked_by_item.get(row["id"], False)} for row in rows]

    team_members: list[dict] = []
    if team is not None:
        member_ids = list((await db.execute(
            select(TeamMember.user_id).where(TeamMember.team_id == team.id)
        )).scalars().all())
        if member_ids:
            names = dict((await db.execute(
                select(User.id, User.full_name).where(User.id.in_(member_ids))
            )).all())
            team_members = [
                {"id": str(uid), "name": names.get(uid)} for uid in member_ids
            ]

    kit_summary = None
    if assignment.cohort_id is not None:
        from app.services.lms.kit_handover import build_checklist_kit_summary

        kit_summary = await build_checklist_kit_summary(
            db,
            cohort_id=assignment.cohort_id,
            user_id=user_id,
            team_id=team.id if team is not None else None,
            checklist_items=[item for item, _ in pairs],
        )

    return {
        "assignment_id": assignment.id, "lms_program_id": program.id,
        # Student-facing title: cohort override wins if set, otherwise
        # "Program — Cohort" (or just program name if there's no cohort).
        "name": (
            cohort.checklist_title_override
            if cohort and cohort.checklist_title_override
            else (
                f"{sessions_program.name} — {cohort.name}"
                if cohort and sessions_program
                else (sessions_program.name if sessions_program else program.name)
            )
        ),
        # Sessions program name (or LMS program name fallback) — shown as small subtitle beneath the big title.
        "program_name": sessions_program.name if sessions_program else program.name,
        "description": program.description,
        "image_url": await storage.resolve_url(program.image_bucket, program.image_path),
        "poster_template_url": effective_poster_template_url,
        "cohort_id": assignment.cohort_id,
        "cohort_name": cohort.name if cohort else None,
        "mode": getattr(assignment, "mode", None) or "participant",
        # Only meaningful once any item is team-scoped — resolved from the
        # same `team` lookup above rather than a second query. A student
        # with no team yet (or a program with no team-scoped items at all)
        # gets None, same as cohort_name for a program with no cohort.
        "team_name": team.name if team is not None else None,
        "team_id": team.id if team is not None else None,
        "team_code": getattr(team, "join_code", None) if team is not None else None,
        "team_members": team_members,
        # Mission identity for judges (2026-12) — read off the same
        # already-loaded team row, so the student's drawer can prefill
        # "what the judges will see" without a second request.
        "team_mission_name": getattr(team, "mission_name", None) if team is not None else None,
        "team_mission_summary": getattr(team, "mission_summary", None) if team is not None else None,
        # None means still editable — see Team.final_locked_at's own
        # docstring. Same "resolved from the already-loaded team" posture
        # as team_name above, no extra query.
        "team_final_locked_at": team.final_locked_at if team is not None else None,
        "team_final_locked_by_name": team_final_locked_by_name,
        "kit_summary": kit_summary,
        "certificate_required": program.certificate_required,
        "certificate_earned": await _certificate_earned(db, assignment.registration_id),
        "items": items_out,
    }


async def _mark_team_setup_done(
    db: AsyncSession, *, team_id: uuid.UUID, user_id: uuid.UUID,
) -> None:
    """Marks every team_setup item's shared progress row done for a fresh
    membership — create/join lands the student in a team, which by definition
    completes the formation step. Uses the race-safe upsert so two teammates
    joining at once don't collide."""
    team = await db.get(Team, team_id)
    if team is None or team.cohort_id is None:
        return
    # All team_setup items reachable from this cohort's checklist.
    resolved = await resolve_cohort_program(db, team.cohort_id)
    if resolved is None:
        return
    _, items = resolved
    now = datetime.now(timezone.utc)
    for item in items:
        if item.item_type != "team_setup":
            continue
        row = await _get_or_create_team_progress(db, item_id=item.id, team_id=team_id)
        if row.status != "done":
            row.status = "done" if not item.requires_confirmation else "awaiting_confirmation"
            row.completed_at = now if row.status == "done" else row.completed_at
            row.updated_by_user_id = user_id
            row.updated_at = now
        if row.status == "done":
            # Idempotent per user/item — a teammate who joins an already-formed
            # team still receives this step's points once.
            await award_program_item_target(db, item=item, target=row)
    await db.flush()


async def formation_create_team(
    db: AsyncSession, *, assignment: LmsProgramAssignment, item: LmsProgramItem,
    user: User, name: str,
) -> Team:
    """Student self-serve create — leaves all other cohort teams (single-team
    rule), creates a partitioned team (observer flag follows caller), marks
    formation done. Caller has already passed deadline/lock guards."""
    from app.services.teams import (
        create_team, delete_team_if_empty, generate_unique_join_code, leave_team, team_size,
    )
    if assignment.cohort_id is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This program has no cohort team")
    is_observer = getattr(assignment, "mode", "participant") == "observer" or "observer" in (user.role_values or [])
    clean = (name or "").strip()
    if not clean:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Team name can't be empty")
    if len(clean) > 100:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Team name is too long")
    # Name collision within cohort (case-insensitive).
    collision = await db.scalar(
        select(Team.id).where(
            Team.cohort_id == assignment.cohort_id,
            func.lower(Team.name) == clean.lower(),
        )
    )
    if collision is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="That team name is already taken")
    max_size = getattr(item, "max_team_size", None)
    if max_size is not None and int(max_size) < 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This team step is misconfigured")
    # Leave every other team in this cohort first (single-team rule).
    old_ids = list((await db.execute(
        select(TeamMember.team_id)
        .join(Team, Team.id == TeamMember.team_id)
        .where(Team.cohort_id == assignment.cohort_id, TeamMember.user_id == user.id)
    )).scalars().all())
    for oid in old_ids:
        await leave_team(db, team_id=oid, user_id=user.id)
    await db.flush()
    team = await create_team(
        db, name=clean, created_by=user.id, cohort_id=assignment.cohort_id,
        is_observer=is_observer,
        join_code=await generate_unique_join_code(db, cohort_id=assignment.cohort_id),
    )
    # create_team already adds creator as member.
    await _mark_team_setup_done(db, team_id=team.id, user_id=user.id)
    await sync_team_mission_runs(db, team=team)
    for oid in old_ids:
        await delete_team_if_empty(db, team_id=oid)
    return team


async def formation_preview_join(
    db: AsyncSession, *, assignment: LmsProgramAssignment, user: User, code: str,
) -> dict:
    from app.services.teams import get_team_by_code, team_size
    if assignment.cohort_id is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This program has no cohort team")
    is_observer = getattr(assignment, "mode", "participant") == "observer" or "observer" in (user.role_values or [])
    target = await get_team_by_code(db, cohort_id=assignment.cohort_id, code=code, is_observer=is_observer)
    if target is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No team found with this code")
    current = await team_for_cohort_member(db, cohort_id=assignment.cohort_id, user_id=user.id)
    if current is not None and current.id == target.id:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="You're already on this team")
    size = await team_size(db, team_id=target.id)
    member_ids = list((await db.execute(
        select(TeamMember.user_id).where(TeamMember.team_id == target.id)
    )).scalars().all())
    names: list[str] = []
    if member_ids:
        names = list((await db.execute(
            select(User.full_name).where(User.id.in_(member_ids))
        )).scalars().all())
    return {
        "team_id": target.id, "team_name": target.name,
        "member_count": size, "member_names": names,
        "requires_switch": current is not None,
        "current_team_name": current.name if current else None,
    }


async def formation_join_by_code(
    db: AsyncSession, *, assignment: LmsProgramAssignment, item: LmsProgramItem,
    user: User, code: str,
) -> Team:
    from app.services.teams import get_team_by_code, join_team, leave_team, delete_team_if_empty, team_size
    if assignment.cohort_id is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This program has no cohort team")
    is_observer = getattr(assignment, "mode", "participant") == "observer" or "observer" in (user.role_values or [])
    target = await get_team_by_code(db, cohort_id=assignment.cohort_id, code=code, is_observer=is_observer)
    if target is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No team found with this code")
    current = await team_for_cohort_member(db, cohort_id=assignment.cohort_id, user_id=user.id)
    if current is not None and current.id == target.id:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="You're already on this team")
    max_size = getattr(item, "max_team_size", None)
    if max_size is not None and await team_size(db, team_id=target.id) >= int(max_size):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="This team is full")
    old_ids = list((await db.execute(
        select(TeamMember.team_id)
        .join(Team, Team.id == TeamMember.team_id)
        .where(Team.cohort_id == assignment.cohort_id, TeamMember.user_id == user.id,
               TeamMember.team_id != target.id)
    )).scalars().all())
    for oid in old_ids:
        await leave_team(db, team_id=oid, user_id=user.id)
    await join_team(db, team_id=target.id, user_id=user.id)
    await _mark_team_setup_done(db, team_id=target.id, user_id=user.id)
    await sync_team_mission_runs(db, team=target)
    for oid in old_ids:
        await delete_team_if_empty(db, team_id=oid)
    return target


async def formation_leave(
    db: AsyncSession, *, assignment: LmsProgramAssignment, user: User,
) -> uuid.UUID | None:
    """Leaves the caller's cohort team; auto-deletes it when empty.
    Returns the left team id (for response messaging) or None if none."""
    from app.services.teams import leave_team, delete_team_if_empty
    current = await team_for_cohort_member(db, cohort_id=assignment.cohort_id, user_id=user.id)
    if current is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="You're not on a team")
    await leave_team(db, team_id=current.id, user_id=user.id)
    await db.flush()
    await delete_team_if_empty(db, team_id=current.id)
    return current.id


async def _assignment_summary(
    db: AsyncSession,
    assignment: LmsProgramAssignment,
    *,
    return_internals: bool = False,
):
    from app.services.lms.invite_grants import is_user_cohort_grant_expired
    if await is_user_cohort_grant_expired(db, user_id=assignment.user_id, cohort_id=assignment.cohort_id):
        return (None, [], {}) if return_internals else None
    program = await db.get(LmsProgram, assignment.lms_program_id)
    if program is None:
        return (None, [], {}) if return_internals else None
    cohort = await db.get(Cohort, assignment.cohort_id) if assignment.cohort_id else None
    sessions_program = (
        await db.get(Program, cohort.program_id)
        if cohort and cohort.program_id else None
    )

    pairs = await _assignment_items_and_progress(db, assignment.id)
    team_progress_by_item = await _team_progress_by_item(
        db, pairs=pairs, cohort_id=assignment.cohort_id, user_id=assignment.user_id,
    )

    done = 0
    required_total = 0
    optional_done = 0
    optional_total = 0
    next_item_title: str | None = None
    dashboard_cache: dict[uuid.UUID, dict | None] = {}
    for item, progress in pairs:
        team_progress = team_progress_by_item.get(item.id) if item.scope == "team" else None
        status = await refresh_item_progress(
            db, progress=team_progress or progress, item=item, user_id=assignment.user_id,
            dashboard_cache=dashboard_cache,
        )
        if item.item_type == "team_setup" and status == "pending":
            # done = in a team (see get_student_checklist) — cheap check: any
            # team row for this user/cohort completes the step.
            has_team = await team_for_cohort_member(
                db, cohort_id=assignment.cohort_id, user_id=assignment.user_id,
            )
            if has_team is not None:
                status = "done"
                await _award_ops_team_setup_points(db, item=item, team=has_team, team_progress=team_progress)

        is_done = (status == "done")
        if item.optional:
            optional_total += 1
            if is_done:
                optional_done += 1
        else:
            required_total += 1
            if is_done:
                done += 1
            elif next_item_title is None:
                next_item_title = item.title

    all_total = required_total + optional_total
    all_done = done + optional_done

    summary = {
        "assignment_id": assignment.id, "lms_program_id": program.id,
        "name": (
            cohort.checklist_title_override
            if cohort and cohort.checklist_title_override
            else (
                f"{sessions_program.name} \u2014 {cohort.name}"
                if cohort and sessions_program
                else (sessions_program.name if sessions_program else program.name)
            )
        ),
        "program_name": sessions_program.name if sessions_program else program.name,
        "cohort_id": assignment.cohort_id, "cohort_name": cohort.name if cohort else None,
        "mode": getattr(assignment, "mode", None) or "participant",
        "items_total": required_total, "items_done": done,
        "optional_total": optional_total, "optional_done": optional_done,
        "all_total": all_total, "all_done": all_done,
        "pct": round(100 * done / required_total) if required_total else 100,
        "next_item_title": next_item_title,
        "certificate_required": program.certificate_required,
        "certificate_earned": await _certificate_earned(db, assignment.registration_id),
    }
    if return_internals:
        return summary, pairs, team_progress_by_item
    return summary


async def list_student_assignments(db: AsyncSession, *, user_id: uuid.UUID) -> list[dict]:
    assignments = (await db.execute(
        select(LmsProgramAssignment)
        .where(LmsProgramAssignment.user_id == user_id)
        .order_by(LmsProgramAssignment.assigned_at.desc())
    )).scalars().all()
    out = []
    for assignment in assignments:
        summary = await _assignment_summary(db, assignment)
        if summary is not None:
            out.append(summary)
    return out


async def _hydrate_roster_assignments(
    db: AsyncSession, assignments: list[LmsProgramAssignment]
) -> list[dict]:
    if not assignments:
        return []
    user_ids = {a.user_id for a in assignments}
    users_by_id = {
        u.id: u
        for u in (await db.execute(select(User).where(User.id.in_(user_ids)))).scalars().all()
    }
    raw_rows: list[tuple[LmsProgramAssignment, dict, list, dict]] = []
    updater_ids: set[uuid.UUID] = set()
    for assignment in assignments:
        summary, pairs, team_progress_by_item = await _assignment_summary(
            db, assignment, return_internals=True
        )
        if summary is None:
            continue
        for tp in team_progress_by_item.values():
            if tp and tp.updated_by_user_id:
                updater_ids.add(tp.updated_by_user_id)
        raw_rows.append((assignment, summary, pairs, team_progress_by_item))

    updater_names: dict[uuid.UUID, str] = {}
    if updater_ids:
        u_rows = (
            await db.execute(select(User.id, User.full_name).where(User.id.in_(updater_ids)))
        ).all()
        updater_names = {r[0]: (r[1] or "") for r in u_rows}

    out: list[dict] = []
    for assignment, summary, pairs, team_progress_by_item in raw_rows:
        user = users_by_id.get(assignment.user_id)
        pending = [
            {
                "item_id": item.id,
                "title": item.title,
                "submitted_url": (
                    team_progress_by_item[item.id].submitted_url
                    if item.id in team_progress_by_item
                    else progress.submitted_url
                ),
                "submission_field_type": item.submission_field_type,
                "submitted_text": (
                    team_progress_by_item[item.id].submitted_text
                    if item.id in team_progress_by_item
                    else progress.submitted_text
                ),
                "submission_multi_link": item.submission_multi_link,
                "submitted_links": (
                    team_progress_by_item[item.id].submitted_links
                    if item.id in team_progress_by_item
                    else progress.submitted_links
                ),
                "submission_table_config": item.submission_table_config,
                "scope": item.scope,
                "updated_at": (
                    team_progress_by_item[item.id].updated_at
                    if item.id in team_progress_by_item
                    else progress.updated_at
                ),
                "updated_by_name": (
                    updater_names.get(team_progress_by_item[item.id].updated_by_user_id)
                    if (
                        item.id in team_progress_by_item
                        and item.scope == "team"
                        and team_progress_by_item[item.id].updated_by_user_id
                    )
                    else None
                ),
            }
            for item, progress in pairs
            if _effective_status(item, progress, team_progress_by_item) == "awaiting_confirmation"
        ]
        out.append(
            {
                **summary,
                "user_id": assignment.user_id,
                "student_name": user.full_name if user else "?",
                "pending_confirmations": pending,
            }
        )
    return out


async def _paged_roster_from_stmt(
    db: AsyncSession,
    *,
    base_stmt,
    q: str | None = None,
    sort_by: str = "progress_desc",
    page: int = 1,
    page_size: int = 20,
) -> dict:
    from sqlalchemy import case
    from app.schemas.pagination import build_page, clamp_pagination

    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    stmt = base_stmt.join(User, User.id == LmsProgramAssignment.user_id)
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(User.full_name.ilike(like), User.email.ilike(like))
        )

    total = int(
        (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar() or 0
    )
    if total == 0:
        return build_page([], total=0, page=safe_page, page_size=safe_size)

    if sort_by == "name_asc":
        ordered = stmt.order_by(User.full_name.asc(), LmsProgramAssignment.id.asc())
    elif sort_by == "name_desc":
        ordered = stmt.order_by(User.full_name.desc(), LmsProgramAssignment.id.asc())
    else:
        done_sq = (
            select(
                LmsProgramItemProgress.assignment_id.label("aid"),
                func.sum(
                    case((LmsProgramItemProgress.status == "done", 1), else_=0)
                ).label("done_cnt"),
            )
            .group_by(LmsProgramItemProgress.assignment_id)
            .subquery()
        )
        done_col = func.coalesce(done_sq.c.done_cnt, 0)
        ordered = stmt.outerjoin(done_sq, done_sq.c.aid == LmsProgramAssignment.id)
        if sort_by == "progress_asc":
            ordered = ordered.order_by(done_col.asc(), User.full_name.asc())
        else:
            ordered = ordered.order_by(done_col.desc(), User.full_name.asc())

    page_assignments = (
        await db.execute(ordered.offset(offset).limit(safe_size))
    ).scalars().all()
    items = await _hydrate_roster_assignments(db, list(page_assignments))
    return build_page(items, total=total, page=safe_page, page_size=safe_size)


async def cohort_program_roster(
    db: AsyncSession, *, cohort_id: uuid.UUID, restrict_to_cohort_ids: set[uuid.UUID] | None = None,
    mode: str = "participant",
) -> list[dict]:
    if restrict_to_cohort_ids is not None and cohort_id not in restrict_to_cohort_ids:
        return []
    stmt = select(LmsProgramAssignment).where(LmsProgramAssignment.cohort_id == cohort_id)
    if mode == "participant":
        stmt = stmt.where(LmsProgramAssignment.mode == "participant")
    elif mode == "observer":
        stmt = stmt.where(LmsProgramAssignment.mode == "observer")
    assignments = (await db.execute(stmt)).scalars().all()
    out = await _hydrate_roster_assignments(db, list(assignments))
    out.sort(key=lambda r: (-r.get("pct", 0), -r.get("items_done", 0), (r.get("student_name") or "").lower()))
    return out


async def cohort_program_roster_paged(
    db: AsyncSession,
    *,
    cohort_id: uuid.UUID,
    restrict_to_cohort_ids: set[uuid.UUID] | None = None,
    mode: str = "participant",
    q: str | None = None,
    sort_by: str = "progress_desc",
    page: int = 1,
    page_size: int = 20,
) -> dict:
    from app.schemas.pagination import build_page, clamp_pagination

    safe_page, safe_size, _ = clamp_pagination(page, page_size)
    if restrict_to_cohort_ids is not None and cohort_id not in restrict_to_cohort_ids:
        return build_page([], total=0, page=safe_page, page_size=safe_size)
    stmt = select(LmsProgramAssignment).where(LmsProgramAssignment.cohort_id == cohort_id)
    if mode == "participant":
        stmt = stmt.where(LmsProgramAssignment.mode == "participant")
    elif mode == "observer":
        stmt = stmt.where(LmsProgramAssignment.mode == "observer")
    return await _paged_roster_from_stmt(
        db, base_stmt=stmt, q=q, sort_by=sort_by, page=safe_page, page_size=safe_size
    )


async def program_roster(
    db: AsyncSession, *, lms_program_id: uuid.UUID, restrict_to_cohort_ids: set[uuid.UUID] | None = None,
    mode: str = "participant",
) -> list[dict]:
    stmt = select(LmsProgramAssignment).where(LmsProgramAssignment.lms_program_id == lms_program_id)
    if mode == "participant":
        stmt = stmt.where(LmsProgramAssignment.mode == "participant")
    elif mode == "observer":
        stmt = stmt.where(LmsProgramAssignment.mode == "observer")
    if restrict_to_cohort_ids is not None:
        if not restrict_to_cohort_ids:
            return []
        stmt = stmt.where(LmsProgramAssignment.cohort_id.in_(list(restrict_to_cohort_ids)))
    assignments = (await db.execute(stmt)).scalars().all()
    out = await _hydrate_roster_assignments(db, list(assignments))
    out.sort(key=lambda r: (-r.get("pct", 0), -r.get("items_done", 0), (r.get("student_name") or "").lower()))
    return out


async def program_roster_paged(
    db: AsyncSession,
    *,
    lms_program_id: uuid.UUID,
    restrict_to_cohort_ids: set[uuid.UUID] | None = None,
    mode: str = "participant",
    q: str | None = None,
    sort_by: str = "progress_desc",
    page: int = 1,
    page_size: int = 20,
) -> dict:
    from app.schemas.pagination import build_page, clamp_pagination

    safe_page, safe_size, _ = clamp_pagination(page, page_size)
    stmt = select(LmsProgramAssignment).where(LmsProgramAssignment.lms_program_id == lms_program_id)
    if mode == "participant":
        stmt = stmt.where(LmsProgramAssignment.mode == "participant")
    elif mode == "observer":
        stmt = stmt.where(LmsProgramAssignment.mode == "observer")
    if restrict_to_cohort_ids is not None:
        if not restrict_to_cohort_ids:
            return build_page([], total=0, page=safe_page, page_size=safe_size)
        stmt = stmt.where(LmsProgramAssignment.cohort_id.in_(list(restrict_to_cohort_ids)))
    return await _paged_roster_from_stmt(
        db, base_stmt=stmt, q=q, sort_by=sort_by, page=safe_page, page_size=safe_size
    )


async def assignment_item_detail(db: AsyncSession, *, assignment_id: uuid.UUID) -> list[dict] | None:
    """Every item on one student's assignment, not just the ones awaiting
    confirmation — the roster's `pending_confirmations` only ever shows a
    fraction of the checklist; this is the "detailed submissions" drill-in
    (operator ask, 2026-08-22): what a `submission`-item actually links to,
    which `mission_run` item's attempt to open, everything in one call.
    `None` means the assignment doesn't exist — the router turns that into
    a 404 the same way `get_student_checklist` does.

    A `scope="team"` item's real state lives on the shared
    `LmsProgramTeamItemProgress` row, not this student's own individual
    row (that row is never written once an item is team-scoped) — same
    team-lookup `get_student_checklist` does, needed here too so ops sees
    the same status the student's own checklist shows instead of a
    permanently-"pending" individual row."""
    assignment = await db.get(LmsProgramAssignment, assignment_id)
    if assignment is None:
        return None
    pairs = await _assignment_items_and_progress(db, assignment_id)
    team_progress_by_item = await _team_progress_by_item(
        db, pairs=pairs, cohort_id=assignment.cohort_id, user_id=assignment.user_id,
    )
    updater_ids = {tp.updated_by_user_id for tp in team_progress_by_item.values() if tp and tp.updated_by_user_id}
    updater_names: dict[uuid.UUID, str] = {}
    if updater_ids:
        u_rows = (await db.execute(select(User.id, User.full_name).where(User.id.in_(updater_ids)))).all()
        updater_names = {r[0]: (r[1] or "") for r in u_rows}
    mission_ids = {item.mission_id for item, _ in pairs if item.mission_id}
    mission_kinds = dict((await db.execute(
        select(Mission.id, Mission.kind).where(Mission.id.in_(mission_ids))
    )).all()) if mission_ids else {}
    arcade_game_ids = {item.arcade_game_id for item, _ in pairs if item.arcade_game_id}
    arcade_games: dict[uuid.UUID, ArcadeGame] = {}
    best_scores: dict[uuid.UUID, int] = {}
    if arcade_game_ids:
        ag_rows = (await db.execute(select(ArcadeGame).where(ArcadeGame.id.in_(arcade_game_ids)))).scalars().all()
        arcade_games = {g.id: g for g in ag_rows}
        score_rows = (await db.execute(
            select(ArcadeGameAttempt.game_id, func.max(ArcadeGameAttempt.score))
            .where(
                ArcadeGameAttempt.user_id == assignment.user_id,
                ArcadeGameAttempt.game_id.in_(arcade_game_ids),
            )
            .group_by(ArcadeGameAttempt.game_id)
        )).all()
        best_scores = {r[0]: int(r[1] or 0) for r in score_rows}
    detail_book_ids = {item.book_id for item, _ in pairs if item.book_id}
    detail_books_map: dict[uuid.UUID, LmsBook] = {}
    if detail_book_ids:
        detail_bk_rows = (await db.execute(select(LmsBook).where(LmsBook.id.in_(detail_book_ids)))).scalars().all()
        detail_books_map = {b.id: b for b in detail_bk_rows}
    detail_edition_ids = {getattr(item, "book_edition_id", None) for item, _ in pairs if getattr(item, "book_edition_id", None)}
    detail_editions_map: dict[uuid.UUID, LmsBookEdition] = {}
    if detail_edition_ids:
        detail_ed_rows = (await db.execute(select(LmsBookEdition).where(LmsBookEdition.id.in_(detail_edition_ids)))).scalars().all()
        detail_editions_map = {e.id: e for e in detail_ed_rows}

    out = []
    detail_attempt_ids = [
        ((team_progress_by_item.get(item.id) if item.scope == "team" else None) or progress).mission_attempt_id
        for item, progress in pairs
        if item.item_type == "mission_run"
    ]
    detail_runtime_map = await compute_attempt_runtime_map(
        db, [aid for aid in detail_attempt_ids if aid is not None],
    )
    dashboard_cache: dict[uuid.UUID, dict | None] = {"_runtime": detail_runtime_map}  # type: ignore[dict-item]
    team = await team_for_cohort_member(db, cohort_id=assignment.cohort_id, user_id=assignment.user_id)
    for item, progress in pairs:
        team_progress = team_progress_by_item.get(item.id) if item.scope == "team" else None
        target = team_progress or progress
        status = await refresh_item_progress(
            db, progress=target, item=item, user_id=assignment.user_id, dashboard_cache=dashboard_cache,
        )
        if item.item_type == "team_setup" and team is not None and status == "pending":
            status = "done"
        submitted_url = target.submitted_url
        completed_at = target.completed_at or (team.created_at if item.item_type == "team_setup" and team is not None and status == "done" else None)
        confirmed_by_user_id = target.confirmed_by_user_id
        attempt_id = target.mission_attempt_id
        m_kind = mission_kinds.get(item.mission_id) if item.mission_id else None

        if item.item_type == "mission_run" and attempt_id and m_kind == "design":
            dash = await _design_dashboard_for_attempt(db, mission_attempt_id=attempt_id, cache=dashboard_cache)
            if dash and dash.get("_poster_url") and (item.mission_step_key == "poster" or not submitted_url):
                submitted_url = dash["_poster_url"]

        item_substeps = (
            build_item_substeps(
                detail_runtime_map.get(attempt_id) if attempt_id else None,
                mission_kind=m_kind,
                step_key=item.mission_step_key,
            )
            if item.item_type == "mission_run"
            else []
        )

        out.append({
            "item_id": item.id, "title": item.title, "item_type": item.item_type,
            "status": status, "optional": item.optional, "submitted_url": submitted_url,
            "submission_field_type": item.submission_field_type,
            "submitted_text": target.submitted_text,
            "submission_multi_link": item.submission_multi_link,
            "submitted_links": target.submitted_links,
            "submission_table_config": item.submission_table_config,
            "completed_at": completed_at, "mission_attempt_id": attempt_id,
            "confirmed_by_user_id": confirmed_by_user_id,
            "mission_step_key": item.mission_step_key,
            "mission_kind": m_kind,
            "substeps": item_substeps,
            "arcade_game_id": item.arcade_game_id,
            "arcade_game_key": arcade_games[item.arcade_game_id].game_key if item.arcade_game_id and item.arcade_game_id in arcade_games else None,
            "arcade_game_mode": item.arcade_game_mode,
            "arcade_best_score": best_scores.get(item.arcade_game_id) if item.arcade_game_id else None,
            "book_id": item.book_id,
            "book_title": detail_books_map[item.book_id].title if item.book_id and item.book_id in detail_books_map else None,
            "book_edition_id": getattr(item, "book_edition_id", None),
            "book_edition_title": detail_editions_map[item.book_edition_id].title if getattr(item, "book_edition_id", None) and item.book_edition_id in detail_editions_map else None,
            "book_profile": item.book_profile,
            "book_chapter": item.book_chapter,
            "book_chapters": getattr(item, "book_chapters", None),
            "book_min_completion_pct": item.book_min_completion_pct,
            "scope": item.scope,
            "updated_at": target.updated_at,
            "updated_by_name": updater_names.get(team_progress.updated_by_user_id) if (item.scope == "team" and team_progress and team_progress.updated_by_user_id) else None,
        })
    return out


async def confirm_program_item(
    db: AsyncSession, *, assignment_id: uuid.UUID, item_id: uuid.UUID, confirmed_by_user_id: uuid.UUID,
) -> LmsProgramItemProgress | LmsProgramTeamItemProgress | None:
    """Ops/instructor sign-off for a `requires_confirmation` item —
    the other half of the self-check flow (services/lms/program.py's
    `refresh_item_progress` never touches these, they're only ever
    written here or by the student's own self-check). A `scope="team"`
    item signs off the shared `LmsProgramTeamItemProgress` row for the
    assignment's own student's team — same row `checklist_item_write_target`
    resolves for a student's own submit/complete — not the never-written
    individual row; the confirming ops/instructor user has no team of
    their own to resolve here."""
    assignment = await db.get(LmsProgramAssignment, assignment_id)
    item = await db.get(LmsProgramItem, item_id)
    if assignment is None or item is None:
        return None
    if item.item_type == "checkpoint":
        # A checkpoint locks only via the team's own lock-checkpoint
        # action (section readiness, any-teammate-can-lock) — ops
        # sign-off here would bypass that check entirely.
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="A checkpoint locks via the team's lock action, not ops confirmation",
        )
    if item.scope == "team":
        team = await team_for_cohort_member(db, cohort_id=assignment.cohort_id, user_id=assignment.user_id)
        if team is None:
            return None
        target: LmsProgramItemProgress | LmsProgramTeamItemProgress = await _get_or_create_team_progress(
            db, item_id=item.id, team_id=team.id,
        )
    else:
        row = await db.scalar(
            select(LmsProgramItemProgress).where(
                LmsProgramItemProgress.assignment_id == assignment_id, LmsProgramItemProgress.item_id == item_id,
            )
        )
        if row is None:
            return None
        target = row
    target.status = "done"
    target.completed_at = datetime.now(timezone.utc)
    target.confirmed_by_user_id = confirmed_by_user_id
    await db.flush()
    await award_program_item_target(db, item=item, target=target, assignment_user_id=assignment.user_id)
    return target
