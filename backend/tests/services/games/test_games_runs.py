"""Live Games Phase 2C, 8-6 — run/participant/answer schema + scoring
(D8, D14). Redis-free, no HTTP surface yet (8-7/8-8 build the routers
that call these functions).
"""

import uuid

import pytest
from sqlalchemy import select

from app.models.games.game import Game, GameQuestion
from app.models.games.session_assignment import GameSessionAssignment, GameSessionQuestion
from app.models.lms.points import PointEvent
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.sessions.session import Session
from app.models.user import User
from app.services.games.runs import (
    advance_run, create_run, get_current_question, get_or_create_open_run, join_run,
    run_leaderboard, start_run, submit_answer,
)
from app.services.games.scoring import score_answer
from app.services.lms.leaderboard import leaderboard as platform_leaderboard


async def _user(db, *, nickname="NebulaFalcon482", full_name="Run Test User") -> User:
    user = User(
        id=uuid.uuid4(), full_name=full_name, email=f"run-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x", roles=["student"], status="active", nickname=nickname,
    )
    db.add(user)
    await db.flush()
    return user


async def _assignment_with_questions(db, *, floor_pct=25, time_limit=20, count=2) -> GameSessionAssignment:
    ops = User(
        id=uuid.uuid4(), full_name="Ops", email=f"ops-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x", roles=["operations"], status="active",
    )
    db.add(ops)
    await db.flush()
    game = Game(id=uuid.uuid4(), title="Transfer Orbits", created_by=ops.id)
    db.add(game)
    await db.flush()
    program = Program(id=uuid.uuid4(), code=f"P-{uuid.uuid4().hex[:8]}", name="P", program_type="workshop", pricing_model="free", active=True)
    db.add(program)
    await db.flush()
    cohort = Cohort(id=uuid.uuid4(), program_id=program.id, name="C", status="running")
    db.add(cohort)
    await db.flush()
    from datetime import date
    session = Session(id=uuid.uuid4(), cohort_id=cohort.id, meeting_date=date.today())
    db.add(session)
    await db.flush()

    assignment = GameSessionAssignment(
        id=uuid.uuid4(), session_id=session.id, game_id=game.id,
        time_limit_seconds=time_limit, floor_pct=floor_pct, blackout_count=3, assigned_by=ops.id,
    )
    db.add(assignment)
    await db.flush()
    for i in range(1, count + 1):
        db.add(GameSessionQuestion(
            id=uuid.uuid4(), assignment_id=assignment.id, position=i, prompt=f"Q{i}",
            points_mode="double" if i == 1 else "normal",
            options=[{"text": "A", "is_correct": True}, {"text": "B", "is_correct": False}],
        ))
    await db.flush()
    return assignment


def test_score_answer_correct_matches_the_floored_linear_decay_formula():
    # max=100, floor=25% -> floor_pts=25; instant answer -> full 100
    assert score_answer(is_correct=True, max_points=100, floor_pct=25, elapsed_seconds=0, time_limit_seconds=20) == 100
    # at the buzzer -> exactly the floor, never zero
    assert score_answer(is_correct=True, max_points=100, floor_pct=25, elapsed_seconds=20, time_limit_seconds=20) == 25
    # halfway -> halfway between floor and max: 25 + 75*0.5 = 62.5 -> rounds to 62 (banker's rounding) or 63
    half = score_answer(is_correct=True, max_points=100, floor_pct=25, elapsed_seconds=10, time_limit_seconds=20)
    assert half in (62, 63)
    # double points scales the same way
    assert score_answer(is_correct=True, max_points=200, floor_pct=25, elapsed_seconds=0, time_limit_seconds=20) == 200
    assert score_answer(is_correct=True, max_points=200, floor_pct=25, elapsed_seconds=20, time_limit_seconds=20) == 50


def test_score_answer_wrong_or_missing_is_always_zero():
    assert score_answer(is_correct=False, max_points=200, floor_pct=25, elapsed_seconds=0, time_limit_seconds=20) == 0
    assert score_answer(is_correct=False, max_points=100, floor_pct=25, elapsed_seconds=20, time_limit_seconds=20) == 0


def test_score_answer_clamps_elapsed_past_the_time_limit_to_the_floor():
    assert score_answer(is_correct=True, max_points=100, floor_pct=25, elapsed_seconds=999, time_limit_seconds=20) == 25


@pytest.mark.asyncio
async def test_a_correct_answer_scores_in_game_and_podium_awards_ledger_on_end(db):
    from app.services.games.runs import end_run
    from app.services.lms.points import LIVE_QUIZ_PODIUM_POINTS
    assignment = await _assignment_with_questions(db, count=1)
    student = await _user(db)
    await db.flush()

    run = await create_run(db, assignment=assignment, actor_id=student.id)
    participant = await join_run(db, run=run, user=student)
    await start_run(db, run=run)

    question = await get_current_question(db, run)
    assert question is not None and question.points_mode == "double"

    answer = await submit_answer(db, run=run, participant=participant, question=question, selected_option_index=0, elapsed_seconds=0)
    assert answer.is_correct is True
    assert answer.points_awarded == 200  # double, instant answer (in-game ranking only)

    events_mid = (await db.execute(select(PointEvent).where(PointEvent.user_id == student.id))).scalars().all()
    assert events_mid == []

    await end_run(db, run=run)
    events = (await db.execute(select(PointEvent).where(PointEvent.user_id == student.id))).scalars().all()
    assert len(events) == 1
    assert events[0].source == "game"
    assert events[0].points == LIVE_QUIZ_PODIUM_POINTS[1]


@pytest.mark.asyncio
async def test_a_wrong_answer_scores_zero_and_awards_no_points(db):
    assignment = await _assignment_with_questions(db, count=1)
    student = await _user(db)
    await db.flush()

    run = await create_run(db, assignment=assignment, actor_id=student.id)
    participant = await join_run(db, run=run, user=student)
    await start_run(db, run=run)
    question = await get_current_question(db, run)

    answer = await submit_answer(db, run=run, participant=participant, question=question, selected_option_index=1, elapsed_seconds=3)
    assert answer.is_correct is False
    assert answer.points_awarded == 0

    events = (await db.execute(select(PointEvent).where(PointEvent.user_id == student.id))).scalars().all()
    assert events == []


@pytest.mark.asyncio
async def test_answering_the_same_question_twice_is_idempotent(db):
    assignment = await _assignment_with_questions(db, count=1)
    student = await _user(db)
    await db.flush()

    run = await create_run(db, assignment=assignment, actor_id=student.id)
    participant = await join_run(db, run=run, user=student)
    await start_run(db, run=run)
    question = await get_current_question(db, run)

    first = await submit_answer(db, run=run, participant=participant, question=question, selected_option_index=0, elapsed_seconds=0)
    second = await submit_answer(db, run=run, participant=participant, question=question, selected_option_index=1, elapsed_seconds=5)
    assert first.id == second.id  # second call is a no-op, returns the original

    from app.services.games.runs import end_run
    await end_run(db, run=run)
    await end_run(db, run=run)  # idempotent
    events = (await db.execute(select(PointEvent).where(PointEvent.user_id == student.id))).scalars().all()
    assert len(events) == 1


@pytest.mark.asyncio
async def test_new_run_can_earn_podium_points_again(db):
    from app.services.games.runs import end_run
    assignment = await _assignment_with_questions(db, count=1)
    student = await _user(db)
    await db.flush()

    run1 = await create_run(db, assignment=assignment, actor_id=student.id)
    p1 = await join_run(db, run=run1, user=student)
    await start_run(db, run=run1)
    q1 = await get_current_question(db, run1)
    await submit_answer(db, run=run1, participant=p1, question=q1, selected_option_index=0, elapsed_seconds=0)
    await end_run(db, run=run1)

    run2 = await create_run(db, assignment=assignment, actor_id=student.id)
    assert run2.run_no == run1.run_no + 1
    p2 = await join_run(db, run=run2, user=student)
    await start_run(db, run=run2)
    q2 = await get_current_question(db, run2)
    assert q2.id == q1.id  # same underlying question row
    answer2 = await submit_answer(db, run=run2, participant=p2, question=q2, selected_option_index=0, elapsed_seconds=0)
    assert answer2.points_awarded == 200
    await end_run(db, run=run2)

    events = (await db.execute(select(PointEvent).where(PointEvent.user_id == student.id))).scalars().all()
    assert len(events) == 2  # one podium award per run


@pytest.mark.asyncio
async def test_advance_run_moves_through_questions_then_ends(db):
    assignment = await _assignment_with_questions(db, count=2)
    student = await _user(db)
    await db.flush()
    run = await create_run(db, assignment=assignment, actor_id=student.id)
    await start_run(db, run=run)
    assert run.current_question_position == 1

    await advance_run(db, run=run)
    assert run.status == "live"
    assert run.current_question_position == 2

    await advance_run(db, run=run)
    assert run.status == "ended"
    assert run.current_question_position is None
    assert run.ended_at is not None


@pytest.mark.asyncio
async def test_run_leaderboard_shows_real_name_and_avatar(db):
    assignment = await _assignment_with_questions(db, count=1)
    alice = await _user(db, nickname="NebulaFalcon482", full_name="Alice Real")
    bob = await _user(db, nickname="CometOtter113", full_name="Bob Real")
    await db.flush()

    run = await create_run(db, assignment=assignment, actor_id=alice.id)
    pa = await join_run(db, run=run, user=alice, avatar="fox")
    pb = await join_run(db, run=run, user=bob)
    await start_run(db, run=run)
    question = await get_current_question(db, run)

    await submit_answer(db, run=run, participant=pa, question=question, selected_option_index=0, elapsed_seconds=0)
    await submit_answer(db, run=run, participant=pb, question=question, selected_option_index=1, elapsed_seconds=0)

    board = await run_leaderboard(db, run.id)
    assert len(board) == 2
    assert board[0]["nickname"] == "Alice Real"
    assert board[0]["avatar"] == "fox"
    assert board[0]["score"] == 200
    assert board[1]["nickname"] == "Bob Real"
    assert board[1]["score"] == 0


@pytest.mark.asyncio
async def test_late_join_has_no_retroactive_catchup(db):
    assignment = await _assignment_with_questions(db, count=2)
    early = await _user(db, nickname="EarlyBird1", full_name="Early Student")
    late = await _user(db, nickname="LateOwl2", full_name="Late Student")
    await db.flush()

    run = await create_run(db, assignment=assignment, actor_id=early.id)
    p_early = await join_run(db, run=run, user=early)
    await start_run(db, run=run)
    q1 = await get_current_question(db, run)
    await submit_answer(db, run=run, participant=p_early, question=q1, selected_option_index=0, elapsed_seconds=0)

    await advance_run(db, run=run)  # question 2 now live
    p_late = await join_run(db, run=run, user=late)  # joins after Q1 already passed
    q2 = await get_current_question(db, run)
    await submit_answer(db, run=run, participant=p_late, question=q2, selected_option_index=0, elapsed_seconds=0)

    board = {row["nickname"]: row["score"] for row in await run_leaderboard(db, run.id)}
    assert board["Early Student"] == 200  # Q1 (double)
    assert board["Late Student"] == 100   # only Q2 (normal), no points for the missed Q1


@pytest.mark.asyncio
async def test_game_podium_points_flow_into_the_platform_leaderboard(db):
    from app.services.games.runs import end_run
    from app.services.lms.points import LIVE_QUIZ_PODIUM_POINTS
    assignment = await _assignment_with_questions(db, count=1)
    student = await _user(db, nickname="LedgerCheck99", full_name="Ledger Student")
    await db.flush()

    run = await create_run(db, assignment=assignment, actor_id=student.id)
    participant = await join_run(db, run=run, user=student)
    await start_run(db, run=run)
    question = await get_current_question(db, run)
    await submit_answer(db, run=run, participant=participant, question=question, selected_option_index=0, elapsed_seconds=0)
    await end_run(db, run=run)

    board = await platform_leaderboard(db)
    entry = next(row for row in board if row["user_id"] == student.id)
    assert entry["display_name"] == "Ledger Student"
    assert entry["points"] == LIVE_QUIZ_PODIUM_POINTS[1]


@pytest.mark.asyncio
async def test_get_or_create_open_run_creates_when_none_exists(db):
    assignment = await _assignment_with_questions(db, count=1)
    student = await _user(db)
    await db.flush()
    run = await get_or_create_open_run(db, assignment=assignment, actor_id=student.id)
    assert run.run_no == 1
    assert run.status == "lobby"


@pytest.mark.asyncio
async def test_get_or_create_open_run_resumes_an_existing_lobby(db):
    """The resumable-run fix: navigating away and clicking "Run" again must
    land on the same lobby, not orphan it behind a second one."""
    assignment = await _assignment_with_questions(db, count=1)
    student = await _user(db)
    await db.flush()
    first = await get_or_create_open_run(db, assignment=assignment, actor_id=student.id)
    again = await get_or_create_open_run(db, assignment=assignment, actor_id=student.id)
    assert again.id == first.id
    assert again.run_no == first.run_no


@pytest.mark.asyncio
async def test_get_or_create_open_run_resumes_an_existing_live_run(db):
    assignment = await _assignment_with_questions(db, count=1)
    student = await _user(db)
    await db.flush()
    run = await get_or_create_open_run(db, assignment=assignment, actor_id=student.id)
    await start_run(db, run=run)
    resumed = await get_or_create_open_run(db, assignment=assignment, actor_id=student.id)
    assert resumed.id == run.id
    assert resumed.status == "live"


@pytest.mark.asyncio
async def test_get_or_create_open_run_self_heals_stale_sibling_lobbies(db):
    """Simulates the pre-fix bug's leftover state: two "lobby" rows for the
    same assignment (from two separate old-behavior create_run calls).
    Resolving should pick the newest and end the other, not just ignore it."""
    assignment = await _assignment_with_questions(db, count=1)
    student = await _user(db)
    await db.flush()
    stale = await create_run(db, assignment=assignment, actor_id=student.id)
    newest = await create_run(db, assignment=assignment, actor_id=student.id)
    assert stale.status == "lobby" and newest.status == "lobby"

    resolved = await get_or_create_open_run(db, assignment=assignment, actor_id=student.id)
    assert resolved.id == newest.id

    await db.refresh(stale)
    assert stale.status == "ended"
    assert stale.ended_at is not None


@pytest.mark.asyncio
async def test_get_or_create_open_run_does_not_touch_an_ended_run(db):
    assignment = await _assignment_with_questions(db, count=1)
    student = await _user(db)
    await db.flush()
    ended_run = await create_run(db, assignment=assignment, actor_id=student.id)
    ended_run.status = "ended"
    await db.flush()

    fresh = await get_or_create_open_run(db, assignment=assignment, actor_id=student.id)
    assert fresh.id != ended_run.id
    assert fresh.run_no == ended_run.run_no + 1
