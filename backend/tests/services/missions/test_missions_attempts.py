"""P5-1/P5-2 (LMS Phase 2 Stage 5, 2026-08-11) — mission attempt lifecycle
and the submission verifier kind. Redis-free, HTTP-free.
"""

import uuid

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.models.lms import PointEvent
from app.models.missions.mission import Mission, MissionAttempt, MissionVariant
from app.models.team import Team
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.spine.contact import Contact
from app.models.user import User
from app.services.missions import assign_mission_run, decide_attempt, start_attempt
from app.services.missions.attempts import override_attempt_outcome
from app.services.missions.verifiers.submission import (
    review_submission_attempt,
    submit_submission_attempt,
)
from app.services.sessions.registration import register


async def _user(db, *, roles=None) -> User:
    user = User(
        id=uuid.uuid4(), full_name="Mission User", email=f"mission-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x", roles=roles or ["student"], status="active",
    )
    db.add(user)
    await db.flush()
    return user


async def _cohort(db) -> Cohort:
    program = Program(
        id=uuid.uuid4(), code=f"MAP-{uuid.uuid4().hex[:8]}", name="Mission Attempts Program",
        program_type="workshop", pricing_model="free", active=True,
    )
    db.add(program)
    await db.flush()
    cohort = Cohort(id=uuid.uuid4(), program_id=program.id, name="Mission Attempts Cohort", status="running")
    db.add(cohort)
    await db.flush()
    return cohort


async def _registered_student(db, *, cohort: Cohort) -> User:
    """A student with an active registration in `cohort` — used to prove
    that having one no longer implicitly scopes a solo attempt (2026-08-21:
    that auto-resolution was removed; only an explicit ops assignment or
    the team path can set cohort_id now)."""
    contact = Contact(
        id=uuid.uuid4(), full_name="Registered Student", contact_roles=["student"],
        secondary_phones=[], preferred_language="en", lifecycle_stage="lead",
    )
    db.add(contact)
    await db.flush()
    await register(db, contact_id=contact.id, cohort_id=cohort.id, registered_via="form")
    user = User(
        id=uuid.uuid4(), full_name="Registered Student", email=f"reg-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x", roles=["student"], status="active", contact_id=contact.id,
    )
    db.add(user)
    await db.flush()
    return user


async def _mission_with_variants(
    db, *, author, points=(30, 60), team_policy="solo",
) -> tuple[Mission, list[MissionVariant]]:
    mission = Mission(
        id=uuid.uuid4(), title="Build a Radio", slug=f"radio-{uuid.uuid4().hex[:8]}",
        kind="submission", authored_by=author.id, status="published", team_policy=team_policy,
    )
    db.add(mission)
    await db.flush()
    variants = []
    for i, pts in enumerate(points, start=1):
        variant = MissionVariant(
            id=uuid.uuid4(), mission_id=mission.id, label=f"V{i}", position=i, points=pts,
        )
        db.add(variant)
        variants.append(variant)
    await db.flush()
    return mission, variants


async def _points_total(db, user_id) -> int:
    rows = (await db.execute(select(PointEvent.points).where(PointEvent.user_id == user_id))).scalars().all()
    return sum(rows)


# ── start_attempt ────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_start_attempt_creates_attempt_no_one(db):
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author)
    student = await _user(db)

    attempt = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id)
    assert attempt.attempt_no == 1
    assert attempt.status == "in_progress"
    assert attempt.variant_id == variants[0].id


@pytest.mark.asyncio
async def test_start_attempt_resumes_an_in_progress_attempt_ignoring_variant(db):
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author)
    student = await _user(db)

    first = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id)
    resumed = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[1].id)
    assert resumed.id == first.id
    assert resumed.variant_id == variants[0].id  # still the original variant


@pytest.mark.asyncio
async def test_start_attempt_force_new_bypasses_single_flight(db):
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author)
    student = await _user(db)

    first = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id)
    second = await start_attempt(
        db, user_id=student.id, mission_id=mission.id, variant_id=variants[1].id, force_new=True,
    )
    assert second.id != first.id
    assert second.attempt_no == 2
    assert second.variant_id == variants[1].id
    assert first.status == "in_progress"
    assert second.status == "in_progress"  # both concurrently in progress


@pytest.mark.asyncio
async def test_solo_start_attempt_never_gets_a_cohort_id_even_when_registered(db):
    """2026-08-21 (LMS Program redesign): the auto-resolution that used to
    scope a solo attempt to the student's registration is gone. A student
    with an active registration who starts a mission the ordinary way
    (cohort_id=None, exactly what the router now always passes) still
    gets an independent, unscoped attempt."""
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author)
    cohort = await _cohort(db)
    student = await _registered_student(db, cohort=cohort)

    attempt = await start_attempt(
        db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id, cohort_id=None,
    )
    assert attempt.cohort_id is None


@pytest.mark.asyncio
async def test_assign_mission_run_sets_the_explicit_cohort_id(db):
    """The one remaining way a solo attempt gets scoped — an explicit
    ops assignment, never resolved from the student's own registration."""
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author)
    cohort = await _cohort(db)
    student = await _registered_student(db, cohort=cohort)

    attempt = await assign_mission_run(
        db, mission_id=mission.id, user_id=student.id, cohort_id=cohort.id, variant_id=variants[0].id,
    )
    assert attempt.cohort_id == cohort.id
    assert attempt.variant_id == variants[0].id


@pytest.mark.asyncio
async def test_assign_mission_run_defaults_to_the_easiest_variant(db):
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author)
    cohort = await _cohort(db)
    student = await _user(db)

    attempt = await assign_mission_run(db, mission_id=mission.id, user_id=student.id, cohort_id=cohort.id)
    assert attempt.variant_id == variants[0].id  # position=1, lowest


@pytest.mark.asyncio
async def test_assign_mission_run_resumes_by_default(db):
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author)
    cohort = await _cohort(db)
    student = await _user(db)

    first = await assign_mission_run(db, mission_id=mission.id, user_id=student.id, cohort_id=cohort.id)
    again = await assign_mission_run(db, mission_id=mission.id, user_id=student.id, cohort_id=cohort.id)
    assert again.id == first.id

    forced = await assign_mission_run(
        db, mission_id=mission.id, user_id=student.id, cohort_id=cohort.id, force_new=True,
    )
    assert forced.id != first.id


@pytest.mark.asyncio
async def test_assign_mission_run_requires_exactly_one_of_user_or_team(db):
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author)
    cohort = await _cohort(db)
    student = await _user(db)
    team = Team(id=uuid.uuid4(), name=f"Team-{uuid.uuid4().hex[:6]}", cohort_id=cohort.id)
    db.add(team)
    await db.flush()

    with pytest.raises(HTTPException):
        await assign_mission_run(db, mission_id=mission.id, cohort_id=cohort.id, variant_id=variants[0].id)
    with pytest.raises(HTTPException):
        await assign_mission_run(
            db, mission_id=mission.id, user_id=student.id, team_id=team.id,
            cohort_id=cohort.id, variant_id=variants[0].id,
        )


@pytest.mark.asyncio
async def test_assign_mission_run_rejects_a_team_for_a_solo_only_mission(db):
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author, team_policy="solo")
    cohort = await _cohort(db)
    team = Team(id=uuid.uuid4(), name=f"Team-{uuid.uuid4().hex[:6]}", cohort_id=cohort.id)
    db.add(team)
    await db.flush()

    with pytest.raises(HTTPException):
        await assign_mission_run(
            db, mission_id=mission.id, team_id=team.id, cohort_id=cohort.id, variant_id=variants[0].id,
        )


@pytest.mark.asyncio
async def test_assign_mission_run_creates_and_resumes_one_shared_team_attempt(db):
    """The Phase 2 LMS Program flow (2026-09): two teammates each assigned
    the same team-scoped mission_run checklist item resolve to the exact
    same MissionAttempt, since `assign_lms_program`/`sync_assignment_items`
    call this with the same team_id + cohort_id for both, and the resume
    logic in `start_attempt` matches on (mission_id, team_id, cohort_id)."""
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author, team_policy="team")
    cohort = await _cohort(db)
    team = Team(id=uuid.uuid4(), name=f"Team-{uuid.uuid4().hex[:6]}", cohort_id=cohort.id)
    db.add(team)
    await db.flush()

    first = await assign_mission_run(
        db, mission_id=mission.id, team_id=team.id, cohort_id=cohort.id, variant_id=variants[0].id,
    )
    again = await assign_mission_run(
        db, mission_id=mission.id, team_id=team.id, cohort_id=cohort.id, variant_id=variants[0].id,
    )
    assert again.id == first.id
    assert first.team_id == team.id
    assert first.user_id is None
    assert first.cohort_id == cohort.id


@pytest.mark.asyncio
async def test_start_attempt_sets_cohort_id_for_a_team_attempt(db):
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author)
    cohort = await _cohort(db)
    team = Team(id=uuid.uuid4(), name=f"Team-{uuid.uuid4().hex[:6]}", cohort_id=cohort.id)
    db.add(team)
    await db.flush()

    attempt = await start_attempt(
        db, team_id=team.id, mission_id=mission.id, variant_id=variants[0].id, cohort_id=team.cohort_id,
    )
    assert attempt.cohort_id == cohort.id


@pytest.mark.asyncio
async def test_start_attempt_resume_keeps_original_cohort_id_when_scope_matches(db):
    """A resumed in-progress attempt keeps whatever cohort_id it started
    with — not re-resolved on resume, same as variant_id — but only when
    the resuming call asks for that *same* scope. See the next test for the
    mismatch case."""
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author)
    cohort = await _cohort(db)
    student = await _registered_student(db, cohort=cohort)

    first = await start_attempt(
        db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id, cohort_id=cohort.id,
    )
    # Same cohort_id again, different variant_id — the resume path should
    # still ignore the variant change and hand back the same attempt.
    resumed = await start_attempt(
        db, user_id=student.id, mission_id=mission.id, variant_id=variants[1].id, cohort_id=cohort.id,
    )
    assert resumed.id == first.id
    assert resumed.cohort_id == cohort.id


@pytest.mark.asyncio
async def test_start_attempt_never_resumes_across_a_cohort_scope_mismatch(db):
    """Found live (2026-08-22): a student's own independent attempt
    (cohort_id=None) was getting silently handed back to an ops cohort-
    assign call, and vice versa, because the old resume lookup ignored
    cohort_id entirely — a checklist's mission_run item ended up pointing at
    the student's unrelated solo run instead of a fresh cohort-scoped one.
    An in-progress attempt in a different scope must never be resumed; a
    new attempt is minted in the newly-requested scope instead, and the
    original is left exactly as it was."""
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author)
    cohort = await _cohort(db)
    student = await _registered_student(db, cohort=cohort)

    solo = await start_attempt(
        db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id, cohort_id=None,
    )
    cohort_run = await start_attempt(
        db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id, cohort_id=cohort.id,
    )
    assert cohort_run.id != solo.id
    assert cohort_run.cohort_id == cohort.id
    assert solo.cohort_id is None  # untouched, still resumable independently

    # And the reverse: with the cohort-scoped run still in_progress, asking
    # for cohort_id=None again must not resume it either — it goes back to
    # resuming the original solo attempt.
    solo_again = await start_attempt(
        db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id, cohort_id=None,
    )
    assert solo_again.id == solo.id


@pytest.mark.asyncio
async def test_start_attempt_increments_attempt_no_after_a_decision(db):
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author)
    student = await _user(db)

    first = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id)
    await decide_attempt(db, attempt=first, passed=False)

    second = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id)
    assert second.id != first.id
    assert second.attempt_no == 2


# ── decide_attempt: flat 500 pts on pass, idempotent per mission (2026-12) ──

@pytest.mark.asyncio
async def test_decide_attempt_passed_awards_flat_mission_points(db):
    from app.services.lms.points import MISSION_COMPLETION_POINTS
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author, points=(30,))
    student = await _user(db)
    attempt = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id)

    decided = await decide_attempt(db, attempt=attempt, passed=True, score=90)
    assert decided.status == "passed"
    assert decided.decided_at is not None
    assert await _points_total(db, student.id) == MISSION_COMPLETION_POINTS


@pytest.mark.asyncio
async def test_decide_attempt_failed_awards_nothing(db):
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author, points=(30,))
    student = await _user(db)
    attempt = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id)

    decided = await decide_attempt(db, attempt=attempt, passed=False, score=10)
    assert decided.status == "failed"
    assert await _points_total(db, student.id) == 0


@pytest.mark.asyncio
async def test_passing_the_same_variant_twice_does_not_double_award(db):
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author, points=(30,))
    student = await _user(db)

    first = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id)
    await decide_attempt(db, attempt=first, passed=True, score=90)

    second = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id)
    await decide_attempt(db, attempt=second, passed=True, score=95)

    from app.services.lms.points import MISSION_COMPLETION_POINTS
    assert await _points_total(db, student.id) == MISSION_COMPLETION_POINTS  # not 2x


@pytest.mark.asyncio
async def test_passing_a_harder_variant_does_not_double_award(db):
    from app.services.lms.points import MISSION_COMPLETION_POINTS
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author, points=(30, 60))
    student = await _user(db)

    easy = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id)
    await decide_attempt(db, attempt=easy, passed=True, score=90)
    await decide_attempt(db, attempt=await start_attempt(
        db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id
    ), passed=False)  # unrelated failed attempt shouldn't matter

    hard = MissionAttempt(
        id=uuid.uuid4(), mission_id=mission.id, variant_id=variants[1].id, user_id=student.id,
        attempt_no=3, status="in_progress",
    )
    db.add(hard)
    await db.flush()
    await decide_attempt(db, attempt=hard, passed=True, score=95)

    assert await _points_total(db, student.id) == MISSION_COMPLETION_POINTS  # flat once per mission


# ── submission verifier kind ────────────────────────────────────────────

@pytest.mark.asyncio
async def test_submission_flow_end_to_end_reviewer_passes(db):
    author = await _user(db, roles=["operations"])
    reviewer = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author, points=(40,))
    student = await _user(db)

    attempt = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id)
    submitted = await submit_submission_attempt(
        db, attempt=attempt, artifact_url="https://example.com/my-radio", notes="built with a coil"
    )
    assert submitted.status == "submitted"
    assert submitted.payload["artifact_url"] == "https://example.com/my-radio"

    reviewed = await review_submission_attempt(
        db, attempt=submitted, reviewer_id=reviewer.id, passed=True, score=88, review_comment="Great work"
    )
    from app.services.lms.points import MISSION_COMPLETION_POINTS
    assert reviewed.status == "passed"
    assert reviewed.decided_by == reviewer.id
    assert reviewed.payload["review_comment"] == "Great work"
    assert await _points_total(db, student.id) == MISSION_COMPLETION_POINTS


@pytest.mark.asyncio
async def test_submission_flow_reviewer_fails_awards_nothing(db):
    author = await _user(db, roles=["operations"])
    reviewer = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author, points=(40,))
    student = await _user(db)

    attempt = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id)
    submitted = await submit_submission_attempt(db, attempt=attempt, artifact_url="https://example.com/x")
    reviewed = await review_submission_attempt(
        db, attempt=submitted, reviewer_id=reviewer.id, passed=False, score=20, review_comment="Needs rework"
    )
    assert reviewed.status == "failed"
    assert await _points_total(db, student.id) == 0


@pytest.mark.asyncio
async def test_cannot_submit_an_attempt_that_is_not_in_progress(db):
    author = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author)
    student = await _user(db)

    attempt = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id)
    await submit_submission_attempt(db, attempt=attempt, artifact_url="https://example.com/x")

    with pytest.raises(Exception):
        await submit_submission_attempt(db, attempt=attempt, artifact_url="https://example.com/y")


@pytest.mark.asyncio
async def test_cannot_review_an_attempt_that_is_not_submitted(db):
    author = await _user(db, roles=["operations"])
    reviewer = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author)
    student = await _user(db)

    attempt = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id)

    with pytest.raises(Exception):
        await review_submission_attempt(db, attempt=attempt, reviewer_id=reviewer.id, passed=True)


# ── override_attempt_outcome ─────────────────────────────────────────────

@pytest.mark.asyncio
async def test_override_can_pass_a_still_in_progress_attempt(db):
    """The point of the override — unblock a stuck run — unlike review,
    which only ever touches a `submitted` attempt."""
    author = await _user(db, roles=["operations"])
    ops = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author, points=(50,))
    student = await _user(db)
    attempt = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id)
    assert attempt.status == "in_progress"

    decided = await override_attempt_outcome(
        db, attempt=attempt, passed=True, reason="Data-entry bug blocked auto-grading", decided_by=ops.id,
    )
    from app.services.lms.points import MISSION_COMPLETION_POINTS
    assert decided.status == "passed"
    assert decided.payload["override"]["reason"] == "Data-entry bug blocked auto-grading"
    assert decided.payload["override"]["previous_status"] == "in_progress"
    assert await _points_total(db, student.id) == MISSION_COMPLETION_POINTS


@pytest.mark.asyncio
async def test_override_can_re_decide_an_already_passed_attempt(db):
    author = await _user(db, roles=["operations"])
    ops = await _user(db, roles=["operations"])
    mission, variants = await _mission_with_variants(db, author=author, points=(50,))
    student = await _user(db)
    attempt = await start_attempt(db, user_id=student.id, mission_id=mission.id, variant_id=variants[0].id)
    await decide_attempt(db, attempt=attempt, passed=True, score=100)
    assert attempt.status == "passed"

    decided = await override_attempt_outcome(
        db, attempt=attempt, passed=False, reason="Passed by mistake", decided_by=ops.id,
    )
    assert decided.status == "failed"
    assert decided.payload["override"]["previous_status"] == "passed"
