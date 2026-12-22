"""Live games — instructor live-play routes (Live Games Phase 2C, 8-7):
`/games/live/*`, gated by `require_session_delivery` (instructor +
facilitator + operations; admin passes automatically) — running a game
is a delivery action, the same population that marks attendance and
manages session materials, not the narrower authoring-only
`require_lms_content` the template/assignment routers use.

Every mutating endpoint here does two things: change the database, then
broadcast over the run's Redis channel (`services/games/realtime.py`) so
every connected WS client — instructor and every student, 8-5 — updates
without polling. **Broadcasts are always the redacted/public shape**
(`schemas/games_live.py::PublicQuestionOut`, no `is_correct`; a
blackout-aware leaderboard) — the run channel is shared by students, so
nothing sent there can carry the answer key or (during the blackout
round, D10) anyone else's score. Anything richer (the answer key, the
full leaderboard, a real-name reveal) is a separate staff-gated HTTP GET,
never broadcast.

Two close-in-meaning actions on purpose: `/reveal` closes the answering
window and shows results for the *current* question without moving
position; `/next` is the separate action that actually advances (or
ends the run past the last question). This matches the console's own
two states (Frame 02a live, 02b between-questions) — `/reveal` is what
transitions 2a → 2b, `/next` is what transitions 2b → the next 2a (or
the end).
"""

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_session_delivery
from app.db.session import get_db
from app.models.games.run import GameParticipant, GameRun
from app.models.games.session_assignment import GameSessionAssignment, GameSessionQuestion
from app.models.user import User
from app.schemas.games_live import (
    GameRunOut,
    LeaderboardEntryOut,
    LiveQuestionOptionOut,
    LiveQuestionOut,
    PublicQuestionOptionOut,
    PublicQuestionOut,
    QuestionResultOut,
    RevealNameOut,
    RosterEntryOut,
)
import redis.asyncio as redis

from app.services.games.points import max_points_for
from app.services.games.realtime import (
    get_realtime_redis_dep,
    publish_to_participant,
    safe_publish_to_run,
)
from app.services.games.runs import (
    advance_run,
    count_questions,
    end_run,
    get_current_question,
    get_or_create_open_run,
    is_blackout_active,
    question_results,
    restart_run,
    run_leaderboard,
    run_roster,
    start_run,
)

router = APIRouter(prefix="/games/live", tags=["games-live"], dependencies=[Depends(require_session_delivery)])


async def _run_or_404(db: AsyncSession, run_id: uuid.UUID) -> GameRun:
    run = await db.get(GameRun, run_id)
    if run is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Run not found")
    return run


def _public_question(question: GameSessionQuestion, assignment: GameSessionAssignment) -> PublicQuestionOut:
    return PublicQuestionOut(
        id=question.id, position=question.position, prompt=question.prompt,
        image_url=question.image_url,
        options=[PublicQuestionOptionOut(text=o["text"]) for o in question.options],
        time_limit_seconds=question.time_limit_seconds or assignment.time_limit_seconds,
        max_points=max_points_for(question.points_mode),
    )


def _question_started_payload(question: GameSessionQuestion, assignment: GameSessionAssignment) -> dict:
    """`started_at` is broadcast-only, never persisted (no migration for
    this rework) — a wall-clock moment generated fresh at broadcast time so
    every connected client's 3-2-1 lead-in and answer-timing clock anchor
    to the same instant instead of drifting per-device."""
    payload = _public_question(question, assignment).model_dump(mode="json")
    payload["started_at"] = datetime.now(timezone.utc).isoformat()
    return payload


def _live_question(question: GameSessionQuestion, assignment: GameSessionAssignment) -> LiveQuestionOut:
    return LiveQuestionOut(
        id=question.id, position=question.position, prompt=question.prompt,
        image_url=question.image_url,
        options=[LiveQuestionOptionOut(text=o["text"], is_correct=o["is_correct"]) for o in question.options],
        time_limit_seconds=question.time_limit_seconds or assignment.time_limit_seconds,
        max_points=max_points_for(question.points_mode),
    )


async def _run_out(db: AsyncSession, run: GameRun) -> GameRunOut:
    total = await count_questions(db, run.assignment_id)
    assignment = await db.get(GameSessionAssignment, run.assignment_id)
    return GameRunOut(
        id=run.id, assignment_id=run.assignment_id, run_no=run.run_no, status=run.status,
        current_question_position=run.current_question_position, total_questions=total,
        blackout_active=is_blackout_active(
            current_question_position=run.current_question_position, total_questions=total,
            blackout_count=assignment.blackout_count,
        ),
        started_at=run.started_at, ended_at=run.ended_at,
    )


# ── lifecycle ────────────────────────────────────────────────────────────

@router.post("/assignments/{assignment_id}/runs", response_model=GameRunOut, status_code=status.HTTP_201_CREATED)
async def open_run(assignment_id: uuid.UUID, db: AsyncSession = Depends(get_db), current: User = Depends(require_session_delivery)):
    assignment = await db.get(GameSessionAssignment, assignment_id)
    if assignment is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Assignment not found")
    run = await get_or_create_open_run(db, assignment=assignment, actor_id=current.id)
    await db.commit()
    return await _run_out(db, run)


@router.get("/runs/{run_id}", response_model=GameRunOut)
async def get_run(run_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    run = await _run_or_404(db, run_id)
    return await _run_out(db, run)


@router.get("/runs/{run_id}/question", response_model=LiveQuestionOut)
async def get_current_question_full(run_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    run = await _run_or_404(db, run_id)
    question = await get_current_question(db, run)
    if question is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No question is live")
    assignment = await db.get(GameSessionAssignment, run.assignment_id)
    return _live_question(question, assignment)


@router.post("/runs/{run_id}/start", response_model=GameRunOut)
async def start(run_id: uuid.UUID, db: AsyncSession = Depends(get_db), rt: redis.Redis | None = Depends(get_realtime_redis_dep)):
    run = await _run_or_404(db, run_id)
    await start_run(db, run=run)
    await db.commit()
    question = await get_current_question(db, run)
    assignment = await db.get(GameSessionAssignment, run.assignment_id)
    await safe_publish_to_run(rt, str(run_id), "question_started", _question_started_payload(question, assignment))
    return await _run_out(db, run)


@router.post("/runs/{run_id}/reveal", response_model=list[QuestionResultOut])
async def reveal(run_id: uuid.UUID, db: AsyncSession = Depends(get_db), rt: redis.Redis | None = Depends(get_realtime_redis_dep)):
    """Closes the answering window for the current question without
    advancing position — broadcasts the leaderboard (redacted during
    blackout, D10) so every connected client moves to the between-
    questions view. Returns the full per-option results for the
    instructor's own screen.

    World-class rework: the broadcast now also carries `question_id` +
    `results` (the same per-option counts/percentages/is_correct this
    endpoint already returns over HTTP) — always included, blackout or
    not, since D10 only hides *rank*, never which answer was correct. This
    is what lets every student's screen recolor to red/green simultaneously
    off one broadcast, instead of each one discovering correctness the
    instant they personally submitted."""
    run = await _run_or_404(db, run_id)
    question = await get_current_question(db, run)
    if question is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="No question is live")
    assignment = await db.get(GameSessionAssignment, run.assignment_id)
    total = await count_questions(db, run.assignment_id)
    blackout = is_blackout_active(
        current_question_position=run.current_question_position, total_questions=total,
        blackout_count=assignment.blackout_count,
    )
    results = await question_results(db, run=run, question=question)
    payload = {"blackout": blackout, "question_id": str(question.id), "results": results}
    if not blackout:
        board = await run_leaderboard(db, run_id)
        payload["leaderboard"] = [
            {"participant_id": str(r["participant_id"]), "nickname": r["nickname"], "avatar": r["avatar"], "score": r["score"]}
            for r in board
        ]
    await safe_publish_to_run(rt, str(run_id), "leaderboard_update", payload)
    return results


@router.post("/runs/{run_id}/next", response_model=GameRunOut)
async def next_question(run_id: uuid.UUID, db: AsyncSession = Depends(get_db), rt: redis.Redis | None = Depends(get_realtime_redis_dep)):
    run = await _run_or_404(db, run_id)
    await advance_run(db, run=run)
    await db.commit()
    if run.status == "ended":
        await safe_publish_to_run(rt, str(run_id), "game_ended", {})
    else:
        question = await get_current_question(db, run)
        assignment = await db.get(GameSessionAssignment, run.assignment_id)
        await safe_publish_to_run(rt, str(run_id), "question_started", _question_started_payload(question, assignment))
    return await _run_out(db, run)


@router.post("/runs/{run_id}/restart", response_model=GameRunOut)
async def restart(
    run_id: uuid.UUID, db: AsyncSession = Depends(get_db), current: User = Depends(require_session_delivery),
    rt: redis.Redis | None = Depends(get_realtime_redis_dep),
):
    run = await _run_or_404(db, run_id)
    await restart_run(db, run=run, actor_id=current.id)
    await db.commit()
    # `new_run_id` is still the same run — a restart resets this row in place
    # rather than creating a successor, so connected students stay where they
    # are and simply find themselves back in the lobby. The field keeps its
    # name so an older client that reconnects to it still lands correctly.
    await safe_publish_to_run(
        rt, str(run_id), "game_restarted",
        {"new_run_id": str(run.id), "run_id": str(run.id), "restart_no": run.restart_no},
    )
    return await _run_out(db, run)


@router.post("/runs/{run_id}/end", response_model=GameRunOut)
async def end(run_id: uuid.UUID, db: AsyncSession = Depends(get_db), rt: redis.Redis | None = Depends(get_realtime_redis_dep)):
    run = await _run_or_404(db, run_id)
    await end_run(db, run=run)
    await db.commit()
    await safe_publish_to_run(rt, str(run_id), "game_ended", {})
    return await _run_out(db, run)


# ── staff-only reads (never broadcast) ──────────────────────────────────

@router.get("/runs/{run_id}/roster", response_model=list[RosterEntryOut])
async def roster(run_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    run = await _run_or_404(db, run_id)
    return await run_roster(db, run=run)


@router.get("/runs/{run_id}/leaderboard", response_model=list[LeaderboardEntryOut])
async def leaderboard(run_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    """Instructor's own view — full leaderboard regardless of blackout
    (D10: staff always sees everything); students never call this."""
    await _run_or_404(db, run_id)
    return await run_leaderboard(db, run_id)


@router.get("/runs/{run_id}/participants/{participant_id}/reveal", response_model=RevealNameOut)
async def reveal_name(run_id: uuid.UUID, participant_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    """D9's per-row staff popover — the real-name mapping, never sent to
    students, never broadcast."""
    participant = await db.get(GameParticipant, participant_id)
    if participant is None or participant.run_id != run_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Participant not found")
    user = await db.get(User, participant.user_id)
    return RevealNameOut(participant_id=participant.id, real_name=user.full_name if user else "(unknown)")


@router.get("/runs/{run_id}/reveal-all", response_model=list[RevealNameOut])
async def reveal_all_names(run_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    """8-8b's podium-screen global "Reveal names" toggle — distinct from
    the per-row popover above (same data, one request instead of one per
    participant). Still staff-only, still never broadcast."""
    participants = (
        await db.execute(select(GameParticipant).where(GameParticipant.run_id == run_id))
    ).scalars().all()
    users = {
        u.id: u for u in (
            await db.execute(select(User).where(User.id.in_([p.user_id for p in participants])))
        ).scalars().all()
    }
    return [
        RevealNameOut(participant_id=p.id, real_name=users[p.user_id].full_name if p.user_id in users else "(unknown)")
        for p in participants
    ]


@router.delete("/runs/{run_id}/participants/{participant_id}", status_code=status.HTTP_204_NO_CONTENT)
async def kick_participant(
    run_id: uuid.UUID,
    participant_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    rt: redis.Redis | None = Depends(get_realtime_redis_dep),
):
    """Host kicks a participant from the run (cascade-deletes their answers),
    broadcasts `participant_removed` on the run channel without PII, and sends
    `participant_kicked` privately to that student's channel."""
    participant = await db.get(GameParticipant, participant_id)
    if participant is None or participant.run_id != run_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Participant not found")
    target_user_id = str(participant.user_id)
    await db.delete(participant)
    await db.commit()
    await safe_publish_to_run(rt, str(run_id), "participant_removed", {"participant_id": str(participant_id)})
    if rt is not None:
        try:
            await publish_to_participant(
                rt, str(run_id), target_user_id, "participant_kicked", {"participant_id": str(participant_id)},
            )
        except Exception:
            pass
    return None
