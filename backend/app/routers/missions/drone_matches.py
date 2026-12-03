"""Live Cohort Drone Soccer match routes (`/missions/drone/matches/*`)."""

from __future__ import annotations

import json
import logging
import secrets
import uuid
from datetime import datetime, timezone

import redis.asyncio as redis
from fastapi import APIRouter, Depends, HTTPException, WebSocket, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_active_user
from app.db.session import get_db
from app.models.lms.program import LmsProgramAssignment
from app.models.missions.drone import (
    DroneBenchRun,
    DroneFlightLog,
    DroneSoccerMatch,
    DroneSoccerMatchPlayer,
)
from app.models.missions.mission import Mission, MissionAttempt, MissionAttemptMember
from app.models.sessions.registration import Registration
from app.models.team import Team, TeamMember
from app.models.user import User
from app.schemas.missions_drone import (
    DroneMatchCreateIn,
    DroneMatchGoalIn,
    DroneMatchJoinIn,
    DroneMatchOut,
    DroneMatchPlayerOut,
)
from app.services.games.realtime import get_realtime_redis_dep
from app.services.missions.cohort_access import instructor_cohort_ids, require_cohort_access
from app.services.missions.verifiers.drone import ensure_drone_run, sync_and_evaluate_drone_run

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/missions/drone/matches", tags=["missions-drone-matches"])

_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_LOCAL_MATCH_SOCKETS: dict[str, set[WebSocket]] = {}


def drone_match_channel(match_id: str) -> str:
    return f"drone:match:{match_id}"


def register_local_socket(match_id: str, ws: WebSocket) -> None:
    _LOCAL_MATCH_SOCKETS.setdefault(match_id, set()).add(ws)


def unregister_local_socket(match_id: str, ws: WebSocket) -> None:
    conns = _LOCAL_MATCH_SOCKETS.get(match_id)
    if conns:
        conns.discard(ws)
        if not conns:
            _LOCAL_MATCH_SOCKETS.pop(match_id, None)


async def publish_drone_match_event(
    redis_client: redis.Redis | None,
    match_id: uuid.UUID | str,
    event_type: str,
    payload: dict,
    *,
    skip_ws: WebSocket | None = None,
) -> None:
    mid = str(match_id)
    raw = json.dumps({"type": event_type, "payload": payload})
    if redis_client is not None:
        try:
            await redis_client.publish(drone_match_channel(mid), raw)
            return
        except Exception:
            logger.warning("Drone match Redis publish failed for %s; falling back locally", mid, exc_info=True)
    for ws in list(_LOCAL_MATCH_SOCKETS.get(mid, ())):
        if skip_ws is not None and ws is skip_ws:
            continue
        try:
            await ws.send_text(raw)
        except Exception:
            unregister_local_socket(mid, ws)


async def user_can_access_cohort_match(db: AsyncSession, *, cohort_id: uuid.UUID, user: User) -> bool:
    allowed = await instructor_cohort_ids(db, user=user)
    if allowed is None or cohort_id in allowed:
        return True
    has_assign = (
        await db.execute(
            select(LmsProgramAssignment.id).where(
                LmsProgramAssignment.cohort_id == cohort_id,
                LmsProgramAssignment.user_id == user.id,
            ).limit(1)
        )
    ).first()
    if has_assign is not None:
        return True
    has_attempt = (
        await db.execute(
            select(MissionAttempt.id).where(
                MissionAttempt.cohort_id == cohort_id,
                MissionAttempt.user_id == user.id,
            ).limit(1)
        )
    ).first()
    if has_attempt is not None:
        return True
    has_team = (
        await db.execute(
            select(TeamMember.team_id)
            .join(Team, Team.id == TeamMember.team_id)
            .where(Team.cohort_id == cohort_id, TeamMember.user_id == user.id)
            .limit(1)
        )
    ).first()
    if has_team is not None:
        return True
    if user.contact_id is not None:
        has_reg = (
            await db.execute(
                select(Registration.id).where(
                    Registration.cohort_id == cohort_id,
                    Registration.contact_id == user.contact_id,
                ).limit(1)
            )
        ).first()
        if has_reg is not None:
            return True
    return False


async def _match_out(db: AsyncSession, match: DroneSoccerMatch) -> DroneMatchOut:
    players = (
        await db.execute(
            select(DroneSoccerMatchPlayer)
            .where(DroneSoccerMatchPlayer.match_id == match.id)
            .order_by(DroneSoccerMatchPlayer.joined_at.asc())
        )
    ).scalars().all()
    return DroneMatchOut(
        id=match.id,
        cohort_id=match.cohort_id,
        join_code=match.join_code,
        mode=match.mode,
        status=match.status,
        duration_s=match.duration_s,
        score_a=match.score_a,
        score_b=match.score_b,
        started_at=match.started_at,
        ended_at=match.ended_at,
        created_at=match.created_at,
        players=[
            DroneMatchPlayerOut(
                id=p.id,
                user_id=p.user_id,
                team_id=p.team_id,
                side=p.side,
                role=p.role,
                callsign=p.callsign,
                goals=p.goals,
                joined_at=p.joined_at,
            )
            for p in players
        ],
    )


async def _new_join_code(db: AsyncSession) -> str:
    for _ in range(12):
        code = "".join(secrets.choice(_CODE_ALPHABET) for _ in range(6))
        exists = (
            await db.execute(select(DroneSoccerMatch.id).where(DroneSoccerMatch.join_code == code))
        ).first()
        if exists is None:
            return code
    return "".join(secrets.choice(_CODE_ALPHABET) for _ in range(8))


@router.post("", response_model=DroneMatchOut, status_code=status.HTTP_201_CREATED)
async def create_drone_match(
    body: DroneMatchCreateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    await require_cohort_access(db, cohort_id=body.cohort_id, user=current_user)
    code = await _new_join_code(db)
    match = DroneSoccerMatch(
        id=uuid.uuid4(),
        cohort_id=body.cohort_id,
        created_by=current_user.id,
        join_code=code,
        mode=body.mode,
        status="lobby",
        duration_s=body.duration_s,
        score_a=0,
        score_b=0,
    )
    db.add(match)
    await db.commit()
    await db.refresh(match)
    return await _match_out(db, match)


@router.get("/cohort/{cohort_id}", response_model=list[DroneMatchOut])
async def list_cohort_drone_matches(
    cohort_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    if not await user_can_access_cohort_match(db, cohort_id=cohort_id, user=current_user):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    matches = (
        await db.execute(
            select(DroneSoccerMatch)
            .where(DroneSoccerMatch.cohort_id == cohort_id)
            .order_by(DroneSoccerMatch.created_at.desc())
            .limit(10)
        )
    ).scalars().all()
    return [await _match_out(db, m) for m in matches]


@router.get("/code/{join_code}", response_model=DroneMatchOut)
async def get_match_by_code(
    join_code: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    code = join_code.strip().upper()
    match = (
        await db.execute(select(DroneSoccerMatch).where(DroneSoccerMatch.join_code == code))
    ).scalars().first()
    if match is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Match not found")
    if not await user_can_access_cohort_match(db, cohort_id=match.cohort_id, user=current_user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Not enrolled in this cohort")
    return await _match_out(db, match)


@router.post("/{match_id}/join", response_model=DroneMatchOut)
async def join_drone_match(
    match_id: uuid.UUID,
    body: DroneMatchJoinIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
    realtime_redis: redis.Redis | None = Depends(get_realtime_redis_dep),
):
    match = await db.get(DroneSoccerMatch, match_id)
    if match is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Match not found")
    if not await user_can_access_cohort_match(db, cohort_id=match.cohort_id, user=current_user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Not enrolled in this cohort")
    if match.status == "over":
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Match has already ended")

    team_id = (
        await db.execute(
            select(Team.id)
            .join(TeamMember, TeamMember.team_id == Team.id)
            .where(Team.cohort_id == match.cohort_id, TeamMember.user_id == current_user.id)
            .limit(1)
        )
    ).scalars().first()

    callsign = (body.callsign or current_user.full_name or "Pilot").strip()[:40] or "Pilot"
    player = (
        await db.execute(
            select(DroneSoccerMatchPlayer).where(
                DroneSoccerMatchPlayer.match_id == match.id,
                DroneSoccerMatchPlayer.user_id == current_user.id,
            )
        )
    ).scalars().first()

    if player is None:
        player = DroneSoccerMatchPlayer(
            id=uuid.uuid4(),
            match_id=match.id,
            user_id=current_user.id,
            team_id=team_id,
            side=body.side,
            role=body.role,
            callsign=callsign,
            goals=0,
        )
        db.add(player)
    else:
        player.team_id = team_id
        player.side = body.side
        player.role = body.role
        player.callsign = callsign

    await db.commit()
    out = await _match_out(db, match)
    await publish_drone_match_event(
        realtime_redis, match.id, "roster_update", out.model_dump(mode="json")
    )
    return out


@router.post("/{match_id}/leave", response_model=DroneMatchOut)
async def leave_drone_match(
    match_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
    realtime_redis: redis.Redis | None = Depends(get_realtime_redis_dep),
):
    """Remove the current pilot from a match roster and broadcast the update."""
    match = await db.get(DroneSoccerMatch, match_id)
    if match is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Match not found")

    player = (
        await db.execute(
            select(DroneSoccerMatchPlayer).where(
                DroneSoccerMatchPlayer.match_id == match.id,
                DroneSoccerMatchPlayer.user_id == current_user.id,
            )
        )
    ).scalars().first()
    if player is not None:
        await db.delete(player)
        await db.commit()

    out = await _match_out(db, match)
    await publish_drone_match_event(
        realtime_redis, match.id, "roster_update", out.model_dump(mode="json")
    )
    return out


@router.post("/{match_id}/start", response_model=DroneMatchOut)
async def start_drone_match(
    match_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
    realtime_redis: redis.Redis | None = Depends(get_realtime_redis_dep),
):
    match = await db.get(DroneSoccerMatch, match_id)
    if match is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Match not found")
    await require_cohort_access(db, cohort_id=match.cohort_id, user=current_user)
    if match.status == "over":
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Match has already ended")

    match.status = "live"
    match.started_at = datetime.now(timezone.utc)
    match.score_a = 0
    match.score_b = 0
    await db.commit()
    await db.refresh(match)
    out = await _match_out(db, match)
    await publish_drone_match_event(
        realtime_redis, match.id, "match_started", out.model_dump(mode="json")
    )
    return out


@router.post("/{match_id}/goal", response_model=DroneMatchOut)
async def score_drone_match_goal(
    match_id: uuid.UUID,
    body: DroneMatchGoalIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
    realtime_redis: redis.Redis | None = Depends(get_realtime_redis_dep),
):
    match = await db.get(DroneSoccerMatch, match_id)
    if match is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Match not found")
    if match.status != "live":
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Match is not live")

    player = (
        await db.execute(
            select(DroneSoccerMatchPlayer).where(
                DroneSoccerMatchPlayer.match_id == match.id,
                DroneSoccerMatchPlayer.user_id == current_user.id,
            )
        )
    ).scalars().first()
    if player is None:
        await require_cohort_access(db, cohort_id=match.cohort_id, user=current_user)

    if body.side == "A":
        match.score_a += 1
    else:
        match.score_b += 1
    if player is not None:
        player.goals += 1

    await db.commit()
    await db.refresh(match)
    out = await _match_out(db, match)
    await publish_drone_match_event(
        realtime_redis, match.id, "score_update", out.model_dump(mode="json")
    )
    return out


@router.post("/{match_id}/end", response_model=DroneMatchOut)
async def end_drone_match(
    match_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
    realtime_redis: redis.Redis | None = Depends(get_realtime_redis_dep),
):
    match = await db.get(DroneSoccerMatch, match_id)
    if match is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Match not found")

    is_instructor = True
    try:
        await require_cohort_access(db, cohort_id=match.cohort_id, user=current_user)
    except HTTPException:
        is_instructor = False

    if not is_instructor:
        if not match.started_at:
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Only instructors can close lobby")
        elapsed = (datetime.now(timezone.utc) - match.started_at).total_seconds()
        if elapsed < match.duration_s - 2:
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Match clock still running")

    if match.status != "over":
        match.status = "over"
        match.ended_at = datetime.now(timezone.utc)
        elapsed_s = (
            float((match.ended_at - match.started_at).total_seconds())
            if match.started_at
            else float(match.duration_s)
        )
        players = (
            await db.execute(
                select(DroneSoccerMatchPlayer).where(DroneSoccerMatchPlayer.match_id == match.id)
            )
        ).scalars().all()
        touched_runs: dict[uuid.UUID, DroneBenchRun] = {}
        for p in players:
            attempts_indiv = (
                await db.execute(
                    select(MissionAttempt)
                    .join(Mission, Mission.id == MissionAttempt.mission_id)
                    .where(
                        Mission.kind == "drone",
                        MissionAttempt.cohort_id == match.cohort_id,
                        MissionAttempt.user_id == p.user_id,
                        MissionAttempt.status == "in_progress",
                    )
                )
            ).scalars().all()
            attempts_team = (
                await db.execute(
                    select(MissionAttempt)
                    .join(Mission, Mission.id == MissionAttempt.mission_id)
                    .join(MissionAttemptMember, MissionAttemptMember.attempt_id == MissionAttempt.id)
                    .where(
                        Mission.kind == "drone",
                        MissionAttempt.cohort_id == match.cohort_id,
                        MissionAttemptMember.user_id == p.user_id,
                        MissionAttempt.status == "in_progress",
                    )
                )
            ).scalars().all()
            my_score = match.score_a if p.side == "A" else match.score_b
            opp_score = match.score_b if p.side == "A" else match.score_a
            for attempt in [*attempts_indiv, *attempts_team]:
                run = await ensure_drone_run(db, attempt=attempt)
                if run.id in touched_runs:
                    continue
                touched_runs[run.id] = run
                db.add(
                    DroneFlightLog(
                        id=uuid.uuid4(),
                        run_id=run.id,
                        mission_id_key="soccer_mp",
                        kit=run.active_kit,
                        passed=True,
                        score=max(0, my_score),
                        duration_s=round(elapsed_s, 2),
                        metrics={
                            "match_id": str(match.id),
                            "join_code": match.join_code,
                            "side": p.side,
                            "score_a": match.score_a,
                            "score_b": match.score_b,
                            "won": my_score > opp_score,
                        },
                        telemetry_summary=[],
                        logged_by=p.user_id,
                    )
                )
        await db.flush()
        for run in touched_runs.values():
            await sync_and_evaluate_drone_run(db, run=run)
        await db.commit()

    await db.refresh(match)
    out = await _match_out(db, match)
    await publish_drone_match_event(
        realtime_redis, match.id, "match_ended", out.model_dump(mode="json")
    )
    return out
