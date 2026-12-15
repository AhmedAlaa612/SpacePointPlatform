"""Live Cohort Drone Soccer match routes (`/missions/drone/matches/*`)."""

from __future__ import annotations

import json
import logging
import secrets
import uuid
from collections import defaultdict
from datetime import datetime, timezone

import redis.asyncio as redis
from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, status
from sqlalchemy import and_, exists, or_, select, update
from sqlalchemy.exc import IntegrityError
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
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.sessions.registration import Registration
from app.models.team import Team, TeamMember
from app.models.user import User
from app.schemas.missions_drone import (
    DroneMatchCreateIn,
    DroneMatchGoalIn,
        DroneMatchJoinIn,
    DroneMatchOut,
    DroneMatchPlayerOut,
    DroneMatchResolveIn,
    DroneMatchStandingRowOut,
    DroneMatchStandingsOut,
    StudentDroneMatchesOverviewOut,
    StudentMatchCohortOut,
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


async def _user_accessible_cohorts(db: AsyncSession, *, user: User) -> tuple[list[StudentMatchCohortOut], set[uuid.UUID] | None]:
    allowed = await instructor_cohort_ids(db, user=user)
    if allowed is None:
        rows = (
            await db.execute(
                select(Cohort.id, Cohort.name, Program.name)
                .join(Program, Program.id == Cohort.program_id)
                .order_by(Cohort.created_at.desc())
                .limit(50)
            )
        ).all()
        return [
            StudentMatchCohortOut(id=cid, name=cname, program_name=pname)
            for cid, cname, pname in rows
        ], None

    cohort_ids: set[uuid.UUID] = set(allowed)
    assign_ids = (
        await db.execute(
            select(LmsProgramAssignment.cohort_id)
            .where(LmsProgramAssignment.user_id == user.id, LmsProgramAssignment.cohort_id.is_not(None))
            .distinct()
        )
    ).scalars().all()
    cohort_ids.update(cid for cid in assign_ids if cid is not None)

    attempt_ids = (
        await db.execute(
            select(MissionAttempt.cohort_id)
            .where(MissionAttempt.user_id == user.id, MissionAttempt.cohort_id.is_not(None))
            .distinct()
        )
    ).scalars().all()
    cohort_ids.update(cid for cid in attempt_ids if cid is not None)

    team_ids = (
        await db.execute(
            select(Team.cohort_id)
            .join(TeamMember, TeamMember.team_id == Team.id)
            .where(TeamMember.user_id == user.id, Team.cohort_id.is_not(None))
            .distinct()
        )
    ).scalars().all()
    cohort_ids.update(cid for cid in team_ids if cid is not None)

    if user.contact_id is not None:
        reg_ids = (
            await db.execute(
                select(Registration.cohort_id)
                .where(Registration.contact_id == user.contact_id, Registration.cohort_id.is_not(None))
                .distinct()
            )
        ).scalars().all()
        cohort_ids.update(cid for cid in reg_ids if cid is not None)

    if not cohort_ids:
        return [], allowed

    rows = (
        await db.execute(
            select(Cohort.id, Cohort.name, Program.name)
            .join(Program, Program.id == Cohort.program_id)
            .where(Cohort.id.in_(list(cohort_ids)))
            .order_by(Cohort.created_at.desc())
        )
    ).all()
    return [
        StudentMatchCohortOut(id=cid, name=cname, program_name=pname)
        for cid, cname, pname in rows
    ], allowed


def _can_manage_match(
    match: DroneSoccerMatch,
    *,
    viewer: User | None,
    staff_cohorts: set[uuid.UUID] | None,
) -> bool:
    if viewer is None:
        return False
    if staff_cohorts is None or match.cohort_id in staff_cohorts:
        return True
    return match.mode == "individual_pickup" and match.created_by == viewer.id


def _serialize_match(
    match: DroneSoccerMatch,
    players: list[DroneSoccerMatchPlayer],
    *,
    can_manage: bool = False,
) -> DroneMatchOut:
    active_players = [p for p in players if p.role != "L"]
    departed_sides: list[str] = []
    if match.status == "live":
        for side_code in ("A", "B"):
            has_active = any(p.side == side_code for p in active_players)
            has_departed = any(p.side == side_code and p.role == "L" for p in players)
            if not has_active and has_departed:
                departed_sides.append(side_code)
    visible_players = players if match.status == "over" else active_players
    return DroneMatchOut(
        id=match.id,
        cohort_id=match.cohort_id,
        created_by=match.created_by,
        title=match.title,
        join_code=match.join_code,
        mode=match.mode,
        status=match.status,
        duration_s=match.duration_s,
        max_per_side=int(match.max_per_side or 3),
        handling=match.handling or "easy",
        sensitivity=float(match.sensitivity if match.sensitivity is not None else 1.0),
        score_a=match.score_a,
        score_b=match.score_b,
        started_at=match.started_at,
        ended_at=match.ended_at,
        created_at=match.created_at,
        can_manage=can_manage,
        departed_sides=departed_sides,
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
            for p in visible_players
        ],
    )


async def _matches_out_batch(
    db: AsyncSession,
    matches: list[DroneSoccerMatch],
    *,
    viewer: User | None = None,
    staff_cohorts: set[uuid.UUID] | None = None,
) -> list[DroneMatchOut]:
    if not matches:
        return []
    if viewer is not None and staff_cohorts is None:
        staff_cohorts = await instructor_cohort_ids(db, user=viewer)
    match_ids = [m.id for m in matches]
    all_players = (
        await db.execute(
            select(DroneSoccerMatchPlayer)
            .where(DroneSoccerMatchPlayer.match_id.in_(match_ids))
            .order_by(DroneSoccerMatchPlayer.joined_at.asc())
        )
    ).scalars().all()
    players_by_match: dict[uuid.UUID, list[DroneSoccerMatchPlayer]] = defaultdict(list)
    for p in all_players:
        players_by_match[p.match_id].append(p)
    return [
        _serialize_match(
            m,
            players_by_match.get(m.id, []),
            can_manage=_can_manage_match(m, viewer=viewer, staff_cohorts=staff_cohorts),
        )
        for m in matches
    ]


async def _match_out(
    db: AsyncSession,
    match: DroneSoccerMatch,
    *,
    viewer: User | None = None,
    staff_cohorts: set[uuid.UUID] | None = None,
) -> DroneMatchOut:
    items = await _matches_out_batch(db, [match], viewer=viewer, staff_cohorts=staff_cohorts)
    return items[0]


async def _new_join_code(db: AsyncSession) -> str:
    for _ in range(12):
        code = "".join(secrets.choice(_CODE_ALPHABET) for _ in range(6))
        exists = (
            await db.execute(select(DroneSoccerMatch.id).where(DroneSoccerMatch.join_code == code))
        ).first()
        if exists is None:
            return code
    return "".join(secrets.choice(_CODE_ALPHABET) for _ in range(8))


@router.get("/overview", response_model=StudentDroneMatchesOverviewOut)
async def get_student_matches_overview(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    cohorts, staff_cohorts = await _user_accessible_cohorts(db, user=current_user)
    if not cohorts:
        return StudentDroneMatchesOverviewOut(cohorts=[], matches=[])
    c_ids = [c.id for c in cohorts]
    matches = (
        await db.execute(
            select(DroneSoccerMatch)
            .where(DroneSoccerMatch.cohort_id.in_(c_ids))
            .order_by(DroneSoccerMatch.created_at.desc())
            .limit(20)
        )
    ).scalars().all()
    out_matches = await _matches_out_batch(db, list(matches), viewer=current_user, staff_cohorts=staff_cohorts)
    return StudentDroneMatchesOverviewOut(cohorts=cohorts, matches=out_matches)


@router.post("", response_model=DroneMatchOut, status_code=status.HTTP_201_CREATED)
async def create_drone_match(
    body: DroneMatchCreateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    staff_cohorts = await instructor_cohort_ids(db, user=current_user)
    is_cohort_staff = staff_cohorts is None or body.cohort_id in staff_cohorts
    if not is_cohort_staff:
        if not await user_can_access_cohort_match(db, cohort_id=body.cohort_id, user=current_user):
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
        if body.mode != "individual_pickup":
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                detail="Only instructors or operations can create team_vs_team matches",
            )
        existing_active = (
            await db.execute(
                select(DroneSoccerMatch.id)
                .where(
                    DroneSoccerMatch.cohort_id == body.cohort_id,
                    DroneSoccerMatch.created_by == current_user.id,
                    or_(
                        DroneSoccerMatch.status == "lobby",
                        and_(
                            DroneSoccerMatch.status == "live",
                            exists().where(
                                DroneSoccerMatchPlayer.match_id == DroneSoccerMatch.id,
                                DroneSoccerMatchPlayer.user_id == current_user.id,
                                DroneSoccerMatchPlayer.role != "L",
                            ),
                        ),
                    ),
                )
                .limit(1)
            )
        ).first()
        if existing_active is not None:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail="You already have an active match room open in this cohort",
            )

    clean_title = body.title.strip()[:120] if body.title and body.title.strip() else None
    code = await _new_join_code(db)
    match = DroneSoccerMatch(
        id=uuid.uuid4(),
        cohort_id=body.cohort_id,
        created_by=current_user.id,
        title=clean_title,
        join_code=code,
        mode=body.mode,
        status="lobby",
        duration_s=body.duration_s,
        max_per_side=body.max_per_side,
        handling=body.handling,
        sensitivity=1.0 if body.handling == "easy" else round(float(body.sensitivity), 2),
        score_a=0,
        score_b=0,
    )
    db.add(match)
    await db.commit()
    await db.refresh(match)
    return await _match_out(db, match, viewer=current_user, staff_cohorts=staff_cohorts)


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
            .limit(20)
        )
    ).scalars().all()
    return await _matches_out_batch(db, list(matches), viewer=current_user)


@router.get("/cohort/{cohort_id}/standings", response_model=DroneMatchStandingsOut)
async def get_cohort_drone_match_standings(
    cohort_id: uuid.UUID,
    points_win: int = Query(default=3, ge=0, le=100),
    points_draw: int = Query(default=1, ge=0, le=100),
    points_loss: int = Query(default=0, ge=0, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    if not await user_can_access_cohort_match(db, cohort_id=cohort_id, user=current_user):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")

    matches = (
        await db.execute(
            select(DroneSoccerMatch).where(DroneSoccerMatch.cohort_id == cohort_id)
        )
    ).scalars().all()

    running_count = sum(1 for m in matches if m.status in ("lobby", "live"))
    completed = [m for m in matches if m.status == "over"]
    if not completed:
        return DroneMatchStandingsOut(
            cohort_id=cohort_id,
            running_matches=running_count,
            completed_matches=0,
            points_win=points_win,
            points_draw=points_draw,
            points_loss=points_loss,
            standings=[],
        )

    completed_by_id = {m.id: m for m in completed}
    player_rows = (
        await db.execute(
            select(DroneSoccerMatchPlayer)
            .where(DroneSoccerMatchPlayer.match_id.in_(list(completed_by_id.keys())))
            .order_by(DroneSoccerMatchPlayer.joined_at.asc())
        )
    ).scalars().all()

    agg: dict[uuid.UUID, dict] = {}
    for p in player_rows:
        m = completed_by_id.get(p.match_id)
        if m is None:
            continue
        my_score = m.score_a if p.side == "A" else m.score_b
        opp_score = m.score_b if p.side == "A" else m.score_a
        rec = agg.setdefault(
            p.user_id,
            {
                "user_id": p.user_id,
                "callsign": p.callsign,
                "matches_played": 0,
                "wins": 0,
                "draws": 0,
                "losses": 0,
                "goals_for": 0,
                "goals_against": 0,
                "points": 0,
            },
        )
        rec["callsign"] = p.callsign or rec["callsign"]
        rec["matches_played"] += 1
        rec["goals_for"] += my_score
        rec["goals_against"] += opp_score
        if my_score > opp_score:
            rec["wins"] += 1
            rec["points"] += points_win
        elif my_score == opp_score:
            rec["draws"] += 1
            rec["points"] += points_draw
        else:
            rec["losses"] += 1
            rec["points"] += points_loss

    ordered = sorted(
        agg.values(),
        key=lambda r: (
            -r["points"],
            -(r["goals_for"] - r["goals_against"]),
            -r["goals_for"],
            r["callsign"].lower(),
        ),
    )
    standings = [
        DroneMatchStandingRowOut(rank=idx, **row)
        for idx, row in enumerate(ordered, start=1)
    ]
    return DroneMatchStandingsOut(
        cohort_id=cohort_id,
        running_matches=running_count,
        completed_matches=len(completed),
        points_win=points_win,
        points_draw=points_draw,
        points_loss=points_loss,
        standings=standings,
    )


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
    return await _match_out(db, match, viewer=current_user)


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
    if match.status in ("over", "cancelled"):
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
    current_players = (
        await db.execute(
            select(DroneSoccerMatchPlayer).where(DroneSoccerMatchPlayer.match_id == match.id)
        )
    ).scalars().all()

    player = next((p for p in current_players if p.user_id == current_user.id), None)
    max_side = int(match.max_per_side or 3)
    side_count = sum(
        1
        for p in current_players
        if p.side == body.side and p.role != "L" and p.user_id != current_user.id
    )
    if side_count >= max_side:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail=f"Side {body.side} already has {max_side} pilots",
        )

    if player is None:
        new_player = DroneSoccerMatchPlayer(
            id=uuid.uuid4(),
            match_id=match.id,
            user_id=current_user.id,
            team_id=team_id,
            side=body.side,
            role=body.role,
            callsign=callsign,
            goals=0,
        )
        try:
            async with db.begin_nested():
                db.add(new_player)
                await db.flush()
            player = new_player
        except IntegrityError:
            player = (
                await db.execute(
                    select(DroneSoccerMatchPlayer).where(
                        DroneSoccerMatchPlayer.match_id == match.id,
                        DroneSoccerMatchPlayer.user_id == current_user.id,
                    )
                )
            ).scalars().first()
            if player is None:
                raise
            player.team_id = team_id
            player.side = body.side
            player.role = body.role
            player.callsign = callsign
    else:
        player.team_id = team_id
        player.side = body.side
        player.role = body.role
        player.callsign = callsign

    await db.commit()
    out = await _match_out(db, match, viewer=current_user)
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
    """Remove or mark departed the current pilot and cancel empty lobbies/live rooms."""
    match = await db.get(DroneSoccerMatch, match_id)
    if match is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Match not found")
    if not await user_can_access_cohort_match(db, cohort_id=match.cohort_id, user=current_user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Not enrolled in this cohort")
    if match.status in ("over", "cancelled"):
        return await _match_out(db, match, viewer=current_user)

    player = (
        await db.execute(
            select(DroneSoccerMatchPlayer).where(
                DroneSoccerMatchPlayer.match_id == match.id,
                DroneSoccerMatchPlayer.user_id == current_user.id,
            )
        )
    ).scalars().first()

    if match.status == "lobby":
        if player is not None:
            await db.delete(player)
            await db.flush()
        remaining = (
            await db.execute(
                select(DroneSoccerMatchPlayer)
                .where(DroneSoccerMatchPlayer.match_id == match.id)
                .order_by(DroneSoccerMatchPlayer.joined_at.asc())
            )
        ).scalars().all()
        if match.mode == "individual_pickup":
            if not remaining:
                match.status = "cancelled"
                match.ended_at = datetime.now(timezone.utc)
            elif match.created_by == current_user.id:
                match.created_by = remaining[0].user_id
        await db.commit()
        await db.refresh(match)
    else:
        # Live match: keep row with role='L' so departed_sides triggers and forfeit/loss stands if win claimed.
        if player is not None and player.role != "L":
            player.role = "L"
            await db.flush()
        all_players = (
            await db.execute(
                select(DroneSoccerMatchPlayer).where(DroneSoccerMatchPlayer.match_id == match.id)
            )
        ).scalars().all()
        active_remaining = [p for p in all_players if p.role != "L"]
        if not active_remaining:
            match.status = "cancelled"
            match.ended_at = datetime.now(timezone.utc)
        await db.commit()
        await db.refresh(match)

    out = await _match_out(db, match, viewer=current_user)
    event_type = "match_ended" if match.status == "cancelled" else "roster_update"
    await publish_drone_match_event(
        realtime_redis, match.id, event_type, out.model_dump(mode="json")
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

    staff_cohorts = await instructor_cohort_ids(db, user=current_user)
    is_creator_pickup = match.mode == "individual_pickup" and match.created_by == current_user.id
    if staff_cohorts is not None and match.cohort_id not in staff_cohorts and not is_creator_pickup:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")

    if match.status == "over":
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Match has already ended")

    match.status = "live"
    match.started_at = datetime.now(timezone.utc)
    match.score_a = 0
    match.score_b = 0
    await db.commit()
    await db.refresh(match)
    out = await _match_out(db, match, viewer=current_user, staff_cohorts=staff_cohorts)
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
    elif player.side != body.side or player.role != "S":
        # Only staff or the active Striker on that side may record a goal
        staff_cohorts = await instructor_cohort_ids(db, user=current_user)
        if staff_cohorts is not None and match.cohort_id not in staff_cohorts:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                detail="Only a Striker on that side or an instructor can record a goal",
            )

    if body.side == "A":
        await db.execute(
            update(DroneSoccerMatch)
            .where(DroneSoccerMatch.id == match.id)
            .values(score_a=DroneSoccerMatch.score_a + 1)
        )
    else:
        await db.execute(
            update(DroneSoccerMatch)
            .where(DroneSoccerMatch.id == match.id)
            .values(score_b=DroneSoccerMatch.score_b + 1)
        )
    if player is not None:
        await db.execute(
            update(DroneSoccerMatchPlayer)
            .where(DroneSoccerMatchPlayer.id == player.id)
            .values(goals=DroneSoccerMatchPlayer.goals + 1)
        )

    await db.commit()
    await db.refresh(match)
    out = await _match_out(db, match, viewer=current_user)
    await publish_drone_match_event(
        realtime_redis, match.id, "score_update", out.model_dump(mode="json")
    )
    return out


async def _finalize_match_over(
    db: AsyncSession,
    *,
    match: DroneSoccerMatch,
    players: list[DroneSoccerMatchPlayer],
) -> None:
    """Mark match over and log soccer_mp progress for active participants."""
    match.status = "over"
    match.ended_at = datetime.now(timezone.utc)
    if match.started_at:
        started = match.started_at
        if started.tzinfo is None:
            started = started.replace(tzinfo=timezone.utc)
        elapsed_s = float((match.ended_at - started).total_seconds())
    else:
        elapsed_s = float(match.duration_s)

    active_players = [p for p in players if p.role != "L"]
    player_user_ids = [p.user_id for p in active_players]

    if player_user_ids:
        indiv_rows = (
            await db.execute(
                select(MissionAttempt)
                .join(Mission, Mission.id == MissionAttempt.mission_id)
                .where(
                    Mission.kind == "drone",
                    MissionAttempt.cohort_id == match.cohort_id,
                    MissionAttempt.user_id.in_(player_user_ids),
                    MissionAttempt.status == "in_progress",
                )
            )
        ).scalars().all()
        team_rows = (
            await db.execute(
                select(MissionAttemptMember.user_id, MissionAttempt)
                .join(MissionAttempt, MissionAttempt.id == MissionAttemptMember.attempt_id)
                .join(Mission, Mission.id == MissionAttempt.mission_id)
                .where(
                    Mission.kind == "drone",
                    MissionAttempt.cohort_id == match.cohort_id,
                    MissionAttemptMember.user_id.in_(player_user_ids),
                    MissionAttempt.status == "in_progress",
                )
            )
        ).all()

        attempts_by_user: dict[uuid.UUID, list[MissionAttempt]] = defaultdict(list)
        for att in indiv_rows:
            if att.user_id is not None:
                attempts_by_user[att.user_id].append(att)
        for uid, att in team_rows:
            attempts_by_user[uid].append(att)

        all_attempts = {att.id: att for atts in attempts_by_user.values() for att in atts}
        existing_runs = {}
        if all_attempts:
            runs_list = (
                await db.execute(
                    select(DroneBenchRun).where(DroneBenchRun.attempt_id.in_(list(all_attempts.keys())))
                )
            ).scalars().all()
            existing_runs = {r.attempt_id: r for r in runs_list}

        touched_runs: dict[uuid.UUID, DroneBenchRun] = {}
        for p in active_players:
            my_score = match.score_a if p.side == "A" else match.score_b
            opp_score = match.score_b if p.side == "A" else match.score_a
            for attempt in attempts_by_user.get(p.user_id, []):
                run = existing_runs.get(attempt.id)
                if run is None:
                    run = await ensure_drone_run(db, attempt=attempt)
                    existing_runs[attempt.id] = run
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

    staff_cohorts = await instructor_cohort_ids(db, user=current_user)
    is_instructor = staff_cohorts is None or match.cohort_id in staff_cohorts

    if not is_instructor:
        if not match.started_at:
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Only instructors can end a match early")
        started = match.started_at
        if started.tzinfo is None:
            started = started.replace(tzinfo=timezone.utc)
        elapsed = (datetime.now(timezone.utc) - started).total_seconds()
        if elapsed < match.duration_s - 2:
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Match clock still running")

    if match.status == "cancelled":
        return await _match_out(db, match, viewer=current_user, staff_cohorts=staff_cohorts)

    if match.status != "over":
        players = (
            await db.execute(
                select(DroneSoccerMatchPlayer).where(DroneSoccerMatchPlayer.match_id == match.id)
            )
        ).scalars().all()
        await _finalize_match_over(db, match=match, players=list(players))

    await db.refresh(match)
    out = await _match_out(db, match, viewer=current_user, staff_cohorts=staff_cohorts)
    await publish_drone_match_event(
        realtime_redis, match.id, "match_ended", out.model_dump(mode="json")
    )
    return out


@router.post("/{match_id}/resolve", response_model=DroneMatchOut)
async def resolve_drone_match(
    match_id: uuid.UUID,
    body: DroneMatchResolveIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
    realtime_redis: redis.Redis | None = Depends(get_realtime_redis_dep),
):
    """Allow a remaining active player to claim a forfeit win or cancel when the opposing side left."""
    match = await db.get(DroneSoccerMatch, match_id)
    if match is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Match not found")
    if match.status != "live":
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Match is not live")

    players = (
        await db.execute(
            select(DroneSoccerMatchPlayer).where(DroneSoccerMatchPlayer.match_id == match.id)
        )
    ).scalars().all()
    caller = next((p for p in players if p.user_id == current_user.id and p.role != "L"), None)
    if caller is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="You are not an active player in this match")

    opp_side = "B" if caller.side == "A" else "A"
    opp_active = any(p.side == opp_side and p.role != "L" for p in players)
    if opp_active:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Opponent is in the match")
    opp_departed = any(p.side == opp_side and p.role == "L" for p in players)
    if not opp_departed:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="No opponent has left this match")

    if body.action == "cancel":
        match.status = "cancelled"
        match.ended_at = datetime.now(timezone.utc)
        await db.commit()
    else:
        if caller.side == "A" and match.score_a <= match.score_b:
            match.score_a = match.score_b + 1
        elif caller.side == "B" and match.score_b <= match.score_a:
            match.score_b = match.score_a + 1
        await _finalize_match_over(db, match=match, players=list(players))

    await db.refresh(match)
    out = await _match_out(db, match, viewer=current_user)
    await publish_drone_match_event(
        realtime_redis, match.id, "match_ended", out.model_dump(mode="json")
    )
    return out
