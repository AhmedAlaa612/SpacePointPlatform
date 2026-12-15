"""Cohort Tournament Management service (2026-12).

Zero-N+1, cohort-scoped tournament engine supporting:
- Knockout Cup ("cup" / Loser Out): single-elimination tree generation,
  automatic bye advancement, optional 3rd-place playoff, cascading score/winner
  overrides, and smart Champion-only vs Top-3 podium resolution.
- Points League ("league"): repeat-avoiding round generation (1 or X rounds),
  batch round-card pairing builder, manual match creation, configurable
  W/D/L points table (ranked by Points -> Goal Diff -> Goals For), and
  rank-to-rubric competition points sync.
- Live Match Console: server-anchored countdown clock (Start / Pause / Resume /
  End / Reset) and timestamped goal event logging (+Goal / Undo Goal).
"""

from __future__ import annotations

import math
import random
import uuid
from collections import defaultdict
from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.models.competitions.tournament import (
    CohortTournament,
    CohortTournamentGoal,
    CohortTournamentMatch,
)
from app.models.sessions.cohort import Cohort
from app.models.team import Team
from app.models.user import User
from app.schemas.tournaments import (
    AddManualMatchIn,
    AddRoundMatchesIn,
    ApplyRubricResultOut,
    GenerateCupBracketIn,
    GenerateLeagueRoundsIn,
    OpsEditMatchIn,
    TournamentCreateIn,
    TournamentDetailOut,
    TournamentGoalOut,
    TournamentMatchOut,
    TournamentPodiumEntryOut,
    TournamentPodiumOut,
    TournamentRubricCriterionOptionOut,
    TournamentSetScoreOut,
    TournamentStandingRowOut,
    TournamentSummaryOut,
    TournamentTeamOptionOut,
    TournamentUpdateIn,
)


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def effective_remaining_seconds(match: CohortTournamentMatch, now: datetime | None = None) -> int:
    """Compute live remaining countdown seconds from server-anchored timer state."""
    base = max(0, int(match.remaining_seconds or 0))
    if match.status != "live" or match.timer_started_at is None:
        return base
    ref = now or _utc_now()
    started = match.timer_started_at
    if started.tzinfo is None:
        started = started.replace(tzinfo=timezone.utc)
    delta = int((ref - started).total_seconds())
    return max(0, base - max(0, delta))


def _cup_round_label(round_num: int, total_rounds: int) -> str:
    if round_num == total_rounds:
        return "Grand Final"
    if round_num == total_rounds - 1 and total_rounds >= 2:
        return "Semifinals"
    if round_num == total_rounds - 2 and total_rounds >= 3:
        return "Quarterfinals"
    return f"Round {round_num}"


def _lookup_rank_points(rank_points_config: dict | None, rank: int) -> float | None:
    if not rank_points_config:
        return None
    val = rank_points_config.get(str(rank))
    if val is None:
        val = rank_points_config.get("default")
    if val is None:
        return None
    try:
        return float(val)
    except (TypeError, ValueError):
        return None


def _parse_excluded_ids(t: CohortTournament) -> set[uuid.UUID]:
    """Safely parse persisted excluded team UUID strings from a tournament row."""
    raw = getattr(t, "excluded_team_ids", None)
    if not isinstance(raw, list):
        return set()
    parsed: set[uuid.UUID] = set()
    for item in raw:
        try:
            parsed.add(item if isinstance(item, uuid.UUID) else uuid.UUID(str(item)))
        except (TypeError, ValueError):
            continue
    return parsed


async def _selectable_cohort_team_ids(
    db: AsyncSession, cohort_id: uuid.UUID
) -> tuple[list[uuid.UUID], set[uuid.UUID]]:
    """Return (selectable_ids, all_valid_ids) for a cohort's teams."""
    teams = (
        await db.execute(
            select(Team)
            .where(Team.cohort_id == cohort_id)
            .order_by(Team.is_observer.asc(), Team.name.asc())
        )
    ).scalars().all()
    all_valid_ids = {tm.id for tm in teams}
    non_obs = [tm.id for tm in teams if not getattr(tm, "is_observer", False)]
    selectable_ids = non_obs if non_obs else [tm.id for tm in teams]
    return selectable_ids, all_valid_ids


def _init_sets_data(sets_per_match: int) -> list[dict]:
    """Initialize blank set entries for multi-set matches (empty list for legacy 1-set)."""
    if int(sets_per_match or 1) <= 1:
        return []
    return [
        {
            "set_number": idx,
            "is_tiebreaker": False,
            "score_a": 0,
            "score_b": 0,
            "winner_side": None,
            "status": "scheduled",
        }
        for idx in range(1, int(sets_per_match) + 1)
    ]


def _normalize_sets_data(raw: list | None) -> list[dict]:
    if not isinstance(raw, list):
        return []
    normalized: list[dict] = []
    for idx, item in enumerate(raw, start=1):
        if not isinstance(item, dict):
            continue
        sa = max(0, int(item.get("score_a") or 0))
        sb = max(0, int(item.get("score_b") or 0))
        ws = item.get("winner_side")
        if ws not in ("a", "b", "draw"):
            ws = None
        st = item.get("status")
        if st not in ("scheduled", "live", "paused", "completed"):
            st = "scheduled"
        normalized.append(
            {
                "set_number": int(item.get("set_number") or idx),
                "is_tiebreaker": bool(item.get("is_tiebreaker", False)),
                "score_a": sa,
                "score_b": sb,
                "winner_side": ws,
                "status": st,
            }
        )
    return normalized


def _recompute_match_sets_score(m: CohortTournamentMatch) -> tuple[int, int]:
    """Sum completed set wins into m.score_a / m.score_b and return (sets_a, sets_b)."""
    sets_a = 0
    sets_b = 0
    for s in _normalize_sets_data(getattr(m, "sets_data", None)):
        if s["status"] != "completed":
            continue
        ws = s.get("winner_side")
        if ws == "a" or (ws is None and s["score_a"] > s["score_b"]):
            sets_a += 1
        elif ws == "b" or (ws is None and s["score_b"] > s["score_a"]):
            sets_b += 1
    m.score_a = sets_a
    m.score_b = sets_b
    return sets_a, sets_b


def _ensure_active_set(
    t: CohortTournament, m: CohortTournamentMatch
) -> tuple[list[dict], dict | None]:
    """Return (sets_list, active_set_dict) if multi-set, else ([], None)."""
    sets_list = _normalize_sets_data(getattr(m, "sets_data", None))
    t_sets = max(1, int(getattr(t, "sets_per_match", 1) or 1))
    if t_sets <= 1 and not sets_list:
        return [], None
    if not sets_list:
        sets_list = _init_sets_data(t_sets)
    cur_num = max(1, int(getattr(m, "current_set", 1) or 1))
    active = next((s for s in sets_list if s["set_number"] == cur_num), None)
    if active is None:
        idx = min(len(sets_list) - 1, cur_num - 1)
        active = sets_list[max(0, idx)]
        m.current_set = active["set_number"]
    return sets_list, active


def _summary_out(
    t: CohortTournament,
    *,
    total_matches: int = 0,
    completed_matches: int = 0,
    live_matches: int = 0,
) -> TournamentSummaryOut:
    raw_cfg = t.rank_points_config if isinstance(t.rank_points_config, dict) else {}
    cfg: dict[str, float] = {}
    for k, v in raw_cfg.items():
        try:
            cfg[str(k)] = float(v)
        except (TypeError, ValueError):
            continue
    excluded_ids = sorted(_parse_excluded_ids(t), key=str)
    return TournamentSummaryOut(
        id=t.id,
        cohort_id=t.cohort_id,
        name=t.name,
        format=t.format,  # type: ignore[arg-type]
        match_duration_seconds=t.match_duration_seconds,
        sets_per_match=max(1, int(getattr(t, "sets_per_match", 1) or 1)),
        tiebreaker_duration_seconds=max(15, int(getattr(t, "tiebreaker_duration_seconds", 60) or 60)),
        points_win=t.points_win,
        points_draw=t.points_draw,
        points_loss=t.points_loss,
        rubric_criterion_key=t.rubric_criterion_key,
        rank_points_config=cfg,
        excluded_team_ids=excluded_ids,
        status=t.status,  # type: ignore[arg-type]
        total_matches=total_matches,
        completed_matches=completed_matches,
        live_matches=live_matches,
        created_at=t.created_at,
        updated_at=t.updated_at,
    )


async def list_tournaments(db: AsyncSession, *, cohort_id: uuid.UUID) -> list[TournamentSummaryOut]:
    tournaments = (
        await db.execute(
            select(CohortTournament)
            .where(CohortTournament.cohort_id == cohort_id)
            .order_by(CohortTournament.created_at.desc())
        )
    ).scalars().all()
    if not tournaments:
        return []

    t_ids = [t.id for t in tournaments]
    counts_rows = (
        await db.execute(
            select(
                CohortTournamentMatch.tournament_id,
                func.count(CohortTournamentMatch.id),
                func.count(CohortTournamentMatch.id).filter(CohortTournamentMatch.status == "completed"),
                func.count(CohortTournamentMatch.id).filter(CohortTournamentMatch.status == "live"),
            )
            .where(CohortTournamentMatch.tournament_id.in_(t_ids))
            .group_by(CohortTournamentMatch.tournament_id)
        )
    ).all()
    counts_by_tid = {tid: (int(tot), int(comp), int(live)) for tid, tot, comp, live in counts_rows}

    return [
        _summary_out(
            t,
            total_matches=counts_by_tid.get(t.id, (0, 0, 0))[0],
            completed_matches=counts_by_tid.get(t.id, (0, 0, 0))[1],
            live_matches=counts_by_tid.get(t.id, (0, 0, 0))[2],
        )
        for t in tournaments
    ]


async def get_tournament_or_404(db: AsyncSession, tournament_id: uuid.UUID) -> CohortTournament:
    t = await db.get(CohortTournament, tournament_id)
    if t is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Tournament not found")
    return t


async def get_match_or_404(
    db: AsyncSession, tournament_id: uuid.UUID, match_id: uuid.UUID
) -> CohortTournamentMatch:
    m = await db.get(CohortTournamentMatch, match_id)
    if m is None or m.tournament_id != tournament_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Match not found")
    return m


async def create_tournament(
    db: AsyncSession,
    *,
    cohort_id: uuid.UUID,
    payload: TournamentCreateIn,
    actor: User,
) -> TournamentDetailOut:
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")

    deduped_excluded: list[str] = []
    if payload.excluded_team_ids:
        _, valid_ids = await _selectable_cohort_team_ids(db, cohort_id)
        seen_ex: set[uuid.UUID] = set()
        for tid in payload.excluded_team_ids:
            if tid not in valid_ids:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="One or more teams do not belong to this cohort")
            if tid not in seen_ex:
                seen_ex.add(tid)
                deduped_excluded.append(str(tid))

    t = CohortTournament(
        cohort_id=cohort_id,
        name=payload.name.strip(),
        format=payload.format,
        match_duration_seconds=payload.match_duration_seconds,
        sets_per_match=payload.sets_per_match,
        tiebreaker_duration_seconds=payload.tiebreaker_duration_seconds,
        points_win=payload.points_win,
        points_draw=payload.points_draw,
        points_loss=payload.points_loss,
        rubric_criterion_key=payload.rubric_criterion_key.strip() if payload.rubric_criterion_key else None,
        rank_points_config={str(k): float(v) for k, v in (payload.rank_points_config or {}).items()},
        excluded_team_ids=deduped_excluded,
        status="active",
        created_by=actor.id,
    )
    db.add(t)
    await db.commit()
    await db.refresh(t)
    return await get_tournament_detail(db, tournament_id=t.id)


async def update_tournament(
    db: AsyncSession,
    *,
    tournament_id: uuid.UUID,
    payload: TournamentUpdateIn,
) -> TournamentDetailOut:
    t = await get_tournament_or_404(db, tournament_id)
    if payload.name is not None:
        t.name = payload.name.strip()
    if payload.format is not None:
        t.format = payload.format
    if payload.match_duration_seconds is not None:
        t.match_duration_seconds = payload.match_duration_seconds
    if payload.sets_per_match is not None:
        t.sets_per_match = payload.sets_per_match
    if payload.tiebreaker_duration_seconds is not None:
        t.tiebreaker_duration_seconds = payload.tiebreaker_duration_seconds
    if payload.points_win is not None:
        t.points_win = payload.points_win
    if payload.points_draw is not None:
        t.points_draw = payload.points_draw
    if payload.points_loss is not None:
        t.points_loss = payload.points_loss
    if payload.clear_rubric_criterion:
        t.rubric_criterion_key = None
    elif payload.rubric_criterion_key is not None:
        t.rubric_criterion_key = payload.rubric_criterion_key.strip() or None
    if payload.rank_points_config is not None:
        t.rank_points_config = {str(k): float(v) for k, v in payload.rank_points_config.items()}
        flag_modified(t, "rank_points_config")
    if payload.excluded_team_ids is not None:
        _, valid_ids = await _selectable_cohort_team_ids(db, t.cohort_id)
        deduped_excluded: list[str] = []
        seen_ex: set[uuid.UUID] = set()
        for tid in payload.excluded_team_ids:
            if tid not in valid_ids:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="One or more teams do not belong to this cohort")
            if tid not in seen_ex:
                seen_ex.add(tid)
                deduped_excluded.append(str(tid))
        t.excluded_team_ids = deduped_excluded
        flag_modified(t, "excluded_team_ids")
    if payload.status is not None:
        t.status = payload.status
    t.updated_at = _utc_now()
    await db.commit()
    return await get_tournament_detail(db, tournament_id=t.id)


async def delete_tournament(db: AsyncSession, *, tournament_id: uuid.UUID) -> None:
    t = await get_tournament_or_404(db, tournament_id)
    await db.delete(t)
    await db.commit()


# ── Standings & Podium computation ───────────────────────────────────────

def _compute_standings(
    tournament: CohortTournament,
    teams: list[Team],
    matches: list[CohortTournamentMatch],
) -> list[TournamentStandingRowOut]:
    stats: dict[uuid.UUID, dict[str, int]] = {}
    team_name_map = {tm.id: tm.name for tm in teams}

    # Include all teams participating in matches + all non-observer cohort teams (minus excluded)
    excluded_ids = _parse_excluded_ids(tournament)
    participant_ids: set[uuid.UUID] = {tm.id for tm in teams if not getattr(tm, "is_observer", False)}
    if not participant_ids:
        participant_ids = {tm.id for tm in teams}
    participant_ids -= excluded_ids
    for m in matches:
        if m.team_a_id and m.team_a_id in team_name_map:
            participant_ids.add(m.team_a_id)
        if m.team_b_id and m.team_b_id in team_name_map:
            participant_ids.add(m.team_b_id)

    for tid in participant_ids:
        stats[tid] = {
            "p": 0, "w": 0, "d": 0, "l": 0,
            "gf": 0, "ga": 0, "sw": 0, "sl": 0, "pts": 0,
        }

    t_sets = max(1, int(getattr(tournament, "sets_per_match", 1) or 1))
    for m in matches:
        if m.status != "completed":
            continue
        if not m.team_a_id or not m.team_b_id:
            continue
        if m.team_a_id not in stats or m.team_b_id not in stats:
            continue

        a = stats[m.team_a_id]
        b = stats[m.team_b_id]
        sets_list = _normalize_sets_data(getattr(m, "sets_data", None))

        a["p"] += 1
        b["p"] += 1

        if sets_list:
            # Multi-set match: GF/GA come from total goals across completed sets;
            # W/D/L and SW/SL come from completed sets won.
            sa_sets = 0
            sb_sets = 0
            gf_a = 0
            gf_b = 0
            for s in sets_list:
                if s["status"] != "completed":
                    continue
                gf_a += s["score_a"]
                gf_b += s["score_b"]
                ws = s.get("winner_side")
                if ws == "a" or (ws is None and s["score_a"] > s["score_b"]):
                    sa_sets += 1
                elif ws == "b" or (ws is None and s["score_b"] > s["score_a"]):
                    sb_sets += 1
            a["gf"] += gf_a
            a["ga"] += gf_b
            b["gf"] += gf_b
            b["ga"] += gf_a
            a["sw"] += sa_sets
            a["sl"] += sb_sets
            b["sw"] += sb_sets
            b["sl"] += sa_sets
            sa, sb = sa_sets, sb_sets
        else:
            sa = int(m.score_a or 0)
            sb = int(m.score_b or 0)
            a["gf"] += sa
            a["ga"] += sb
            b["gf"] += sb
            b["ga"] += sa
            if t_sets > 1:
                if sa > sb or (sa == sb and m.winner_team_id == m.team_a_id):
                    a["sw"] += 1
                    b["sl"] += 1
                elif sb > sa or (sa == sb and m.winner_team_id == m.team_b_id):
                    b["sw"] += 1
                    a["sl"] += 1

        if sa > sb:
            a["w"] += 1
            b["l"] += 1
            a["pts"] += tournament.points_win
            b["pts"] += tournament.points_loss
        elif sb > sa:
            b["w"] += 1
            a["l"] += 1
            b["pts"] += tournament.points_win
            a["pts"] += tournament.points_loss
        else:
            if m.winner_team_id == m.team_a_id:
                a["w"] += 1
                b["l"] += 1
                a["pts"] += tournament.points_win
                b["pts"] += tournament.points_loss
            elif m.winner_team_id == m.team_b_id:
                b["w"] += 1
                a["l"] += 1
                b["pts"] += tournament.points_win
                a["pts"] += tournament.points_loss
            else:
                a["d"] += 1
                b["d"] += 1
                a["pts"] += tournament.points_draw
                b["pts"] += tournament.points_draw

    rows_raw = []
    for tid, st in stats.items():
        gd = st["gf"] - st["ga"]
        sd = st["sw"] - st["sl"]
        rows_raw.append((tid, team_name_map.get(tid, "Unknown"), st, gd, sd))

    if t_sets > 1:
        rows_raw.sort(
            key=lambda item: (
                -item[2]["pts"],
                -item[4],
                -item[2]["sw"],
                -item[3],
                -item[2]["gf"],
                item[1].lower(),
            )
        )
    else:
        rows_raw.sort(
            key=lambda item: (
                -item[2]["pts"],
                -item[3],
                -item[2]["gf"],
                item[1].lower(),
            )
        )

    out: list[TournamentStandingRowOut] = []
    for idx, (tid, name, st, gd, sd) in enumerate(rows_raw, start=1):
        out.append(
            TournamentStandingRowOut(
                rank=idx,
                team_id=tid,
                team_name=name,
                played=st["p"],
                won=st["w"],
                drawn=st["d"],
                lost=st["l"],
                goals_for=st["gf"],
                goals_against=st["ga"],
                goal_diff=gd,
                sets_won=st["sw"],
                sets_lost=st["sl"],
                set_diff=sd,
                points=st["pts"],
                competition_points=_lookup_rank_points(tournament.rank_points_config, idx),
            )
        )
    return out


def _compute_podium(
    tournament: CohortTournament,
    team_name_map: dict[uuid.UUID, str],
    matches: list[CohortTournamentMatch],
    standings: list[TournamentStandingRowOut],
) -> TournamentPodiumOut:
    cfg = tournament.rank_points_config

    if tournament.format == "cup":
        main_matches = [m for m in matches if not m.is_third_place]
        third_match = next((m for m in matches if m.is_third_place), None)
        if not main_matches:
            return TournamentPodiumOut(mode="none")

        max_round = max(m.round_number for m in main_matches)
        final_candidates = [m for m in main_matches if m.round_number == max_round]
        # Grand Final is the single match in the highest main round
        final_match = final_candidates[0] if len(final_candidates) == 1 else None
        if final_match is None or final_match.status != "completed" or final_match.winner_team_id is None:
            return TournamentPodiumOut(mode="none")

        first_id = final_match.winner_team_id
        second_id: uuid.UUID | None = None
        if final_match.team_a_id and final_match.team_b_id:
            second_id = final_match.team_b_id if first_id == final_match.team_a_id else final_match.team_a_id

        third_id: uuid.UUID | None = None
        if third_match is not None and third_match.status == "completed" and third_match.winner_team_id:
            third_id = third_match.winner_team_id

        first_entry = TournamentPodiumEntryOut(
            rank=1,
            team_id=first_id,
            team_name=team_name_map.get(first_id, "Champion"),
            competition_points=_lookup_rank_points(cfg, 1),
        )
        second_entry = (
            TournamentPodiumEntryOut(
                rank=2,
                team_id=second_id,
                team_name=team_name_map.get(second_id, "Runner-Up"),
                competition_points=_lookup_rank_points(cfg, 2),
            )
            if second_id
            else None
        )
        third_entry = (
            TournamentPodiumEntryOut(
                rank=3,
                team_id=third_id,
                team_name=team_name_map.get(third_id, "Third Place"),
                competition_points=_lookup_rank_points(cfg, 3),
            )
            if third_id
            else None
        )

        # Operator requirement: if 2nd & 3rd aren't both decided yet, show ONLY the winner!
        if second_entry and third_entry:
            return TournamentPodiumOut(mode="full", first=first_entry, second=second_entry, third=third_entry)
        return TournamentPodiumOut(mode="winner_only", first=first_entry, second=None, third=None)

    # League mode: show podium once at least one match is completed
    any_completed = any(m.status == "completed" for m in matches)
    if not any_completed or not standings:
        return TournamentPodiumOut(mode="none")

    def _entry(row: TournamentStandingRowOut) -> TournamentPodiumEntryOut:
        return TournamentPodiumEntryOut(
            rank=row.rank,
            team_id=row.team_id,
            team_name=row.team_name,
            competition_points=row.competition_points,
        )

    if len(standings) >= 3:
        return TournamentPodiumOut(
            mode="full",
            first=_entry(standings[0]),
            second=_entry(standings[1]),
            third=_entry(standings[2]),
        )
    return TournamentPodiumOut(mode="winner_only", first=_entry(standings[0]))


async def get_tournament_detail(
    db: AsyncSession, *, tournament_id: uuid.UUID
) -> TournamentDetailOut:
    t = await get_tournament_or_404(db, tournament_id)
    now = _utc_now()

    teams = (
        await db.execute(
            select(Team)
            .where(Team.cohort_id == t.cohort_id)
            .order_by(Team.is_observer.asc(), Team.name.asc())
        )
    ).scalars().all()
    team_name_map = {tm.id: tm.name for tm in teams}

    matches = (
        await db.execute(
            select(CohortTournamentMatch)
            .where(CohortTournamentMatch.tournament_id == t.id)
            .order_by(
                CohortTournamentMatch.round_number.asc(),
                CohortTournamentMatch.is_third_place.asc(),
                CohortTournamentMatch.match_order.asc(),
                CohortTournamentMatch.created_at.asc(),
            )
        )
    ).scalars().all()

    match_ids = [m.id for m in matches]
    goals_by_match: dict[uuid.UUID, list[TournamentGoalOut]] = defaultdict(list)
    if match_ids:
        goal_rows = (
            await db.execute(
                select(CohortTournamentGoal)
                .where(CohortTournamentGoal.match_id.in_(match_ids))
                .order_by(CohortTournamentGoal.scored_at.desc())
            )
        ).scalars().all()
        for g in goal_rows:
            goals_by_match[g.match_id].append(
                TournamentGoalOut(
                    id=g.id,
                    match_id=g.match_id,
                    team_id=g.team_id,
                    team_name=team_name_map.get(g.team_id, "Team"),
                    side=g.side,  # type: ignore[arg-type]
                    set_number=max(1, int(getattr(g, "set_number", 1) or 1)),
                    elapsed_seconds=g.elapsed_seconds,
                    remaining_seconds=g.remaining_seconds,
                    scored_at=g.scored_at,
                )
            )

    played_pairs_set: set[tuple[str, str]] = set()
    match_outs: list[TournamentMatchOut] = []
    completed_cnt = 0
    live_cnt = 0
    for m in matches:
        if m.status == "completed":
            completed_cnt += 1
        elif m.status == "live":
            live_cnt += 1
        if m.team_a_id and m.team_b_id:
            pair = tuple(sorted([str(m.team_a_id), str(m.team_b_id)]))
            played_pairs_set.add(pair)  # type: ignore[arg-type]
        match_outs.append(
            TournamentMatchOut(
                id=m.id,
                tournament_id=m.tournament_id,
                round_number=m.round_number,
                round_label=m.round_label,
                match_order=m.match_order,
                is_third_place=bool(m.is_third_place),
                team_a_id=m.team_a_id,
                team_a_name=team_name_map.get(m.team_a_id) if m.team_a_id else None,
                team_b_id=m.team_b_id,
                team_b_name=team_name_map.get(m.team_b_id) if m.team_b_id else None,
                score_a=m.score_a,
                score_b=m.score_b,
                current_set=max(1, int(getattr(m, "current_set", 1) or 1)),
                sets_data=[
                    TournamentSetScoreOut(**s)
                    for s in _normalize_sets_data(getattr(m, "sets_data", None))
                ],
                winner_team_id=m.winner_team_id,
                next_match_id=m.next_match_id,
                next_match_slot=m.next_match_slot,
                status=m.status,  # type: ignore[arg-type]
                duration_seconds=m.duration_seconds,
                remaining_seconds=m.remaining_seconds,
                effective_remaining_seconds=effective_remaining_seconds(m, now),
                timer_started_at=m.timer_started_at,
                started_at=m.started_at,
                ended_at=m.ended_at,
                goals=goals_by_match.get(m.id, []),
            )
        )

    standings = _compute_standings(t, teams, matches)
    podium = _compute_podium(t, team_name_map, matches, standings)

    from app.services.competitions.judging import get_rubric

    rubric_criteria: list[TournamentRubricCriterionOptionOut] = []
    rubric_tuple = await get_rubric(db, cohort_id=t.cohort_id)
    if rubric_tuple:
        _, criteria_list = rubric_tuple
        rubric_criteria = [
            TournamentRubricCriterionOptionOut(
                key=c.key,
                label=c.label,
                max_points=c.max_points,
                scored_by=getattr(c, "scored_by", "judge") or "judge",
            )
            for c in criteria_list
        ]

    # Prefer official non-observer teams; fall back to all teams if cohort only has observer teams
    non_obs = [tm for tm in teams if not getattr(tm, "is_observer", False)]
    selectable_teams = non_obs if non_obs else teams

    return TournamentDetailOut(
        tournament=_summary_out(
            t,
            total_matches=len(matches),
            completed_matches=completed_cnt,
            live_matches=live_cnt,
        ),
        teams=[
            TournamentTeamOptionOut(
                id=tm.id,
                name=tm.name,
                roster_team_id=getattr(tm, "roster_team_id", None),
                is_observer=bool(getattr(tm, "is_observer", False)),
            )
            for tm in selectable_teams
        ],
        matches=match_outs,
        standings=standings,
        podium=podium,
        rubric_criteria=rubric_criteria,
        played_pairs=[[a, b] for a, b in sorted(played_pairs_set)],
    )


# ── Cup Bracket Generation & Cascading Advancement ───────────────────────

async def _sync_cup_advancement(db: AsyncSession, tournament_id: uuid.UUID) -> None:
    """Propagate completed match winners forward along Cup bracket links and
    feed Semifinal losers into the 3rd-place match if one exists."""
    matches = (
        await db.execute(
            select(CohortTournamentMatch)
            .where(CohortTournamentMatch.tournament_id == tournament_id)
            .order_by(CohortTournamentMatch.round_number.asc(), CohortTournamentMatch.match_order.asc())
        )
    ).scalars().all()
    by_id = {m.id: m for m in matches}
    main_matches = [m for m in matches if not m.is_third_place]
    third_match = next((m for m in matches if m.is_third_place), None)
    max_round = max((m.round_number for m in main_matches), default=1)

    for m in main_matches:
        if not m.next_match_id or m.next_match_id not in by_id:
            continue
        nxt = by_id[m.next_match_id]
        advancing_id = m.winner_team_id if m.status == "completed" else None

        if m.next_match_slot == "a":
            if nxt.team_a_id != advancing_id:
                nxt.team_a_id = advancing_id
                if nxt.winner_team_id and nxt.winner_team_id not in (nxt.team_a_id, nxt.team_b_id):
                    nxt.winner_team_id = None
                    if nxt.status == "completed":
                        nxt.status = "scheduled"
        elif m.next_match_slot == "b":
            if nxt.team_b_id != advancing_id:
                nxt.team_b_id = advancing_id
                if nxt.winner_team_id and nxt.winner_team_id not in (nxt.team_a_id, nxt.team_b_id):
                    nxt.winner_team_id = None
                    if nxt.status == "completed":
                        nxt.status = "scheduled"

        # If this is a Semifinal and a 3rd Place Match exists, place the loser there
        if third_match is not None and m.round_number == max_round - 1:
            loser_id = None
            if m.status == "completed" and m.winner_team_id and m.team_a_id and m.team_b_id:
                loser_id = m.team_b_id if m.winner_team_id == m.team_a_id else m.team_a_id
            if m.next_match_slot == "a":
                third_match.team_a_id = loser_id
            elif m.next_match_slot == "b":
                third_match.team_b_id = loser_id
            if third_match.winner_team_id and third_match.winner_team_id not in (
                third_match.team_a_id,
                third_match.team_b_id,
            ):
                third_match.winner_team_id = None
                if third_match.status == "completed":
                    third_match.status = "scheduled"


async def _resolve_cohort_team_ids(
    db: AsyncSession,
    cohort_id: uuid.UUID,
    requested_ids: list[uuid.UUID],
    excluded_ids: set[uuid.UUID] | None = None,
) -> tuple[list[uuid.UUID], list[uuid.UUID]]:
    """Resolve participating team IDs and return (participating_ids, selectable_ids)."""
    selectable_ids, valid_ids = await _selectable_cohort_team_ids(db, cohort_id)
    if requested_ids:
        deduped: list[uuid.UUID] = []
        seen: set[uuid.UUID] = set()
        for tid in requested_ids:
            if tid not in valid_ids:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="One or more teams do not belong to this cohort")
            if tid not in seen:
                seen.add(tid)
                deduped.append(tid)
        return deduped, selectable_ids
    ex = excluded_ids or set()
    return [tid for tid in selectable_ids if tid not in ex], selectable_ids


async def generate_cup_bracket(
    db: AsyncSession,
    *,
    tournament_id: uuid.UUID,
    payload: GenerateCupBracketIn,
) -> TournamentDetailOut:
    t = await get_tournament_or_404(db, tournament_id)
    team_ids, selectable_ids = await _resolve_cohort_team_ids(
        db, t.cohort_id, payload.team_ids, excluded_ids=_parse_excluded_ids(t)
    )
    if len(team_ids) < 2:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="At least 2 teams are required to generate a bracket")

    if payload.team_ids:
        included_set = set(team_ids)
        t.excluded_team_ids = [str(tid) for tid in selectable_ids if tid not in included_set]
        flag_modified(t, "excluded_team_ids")

    if payload.reset:
        await db.execute(delete(CohortTournamentMatch).where(CohortTournamentMatch.tournament_id == t.id))
        await db.flush()

    seeded = list(team_ids)
    if payload.shuffle_teams:
        random.shuffle(seeded)

    bracket_size = 1 << (len(seeded) - 1).bit_length()
    total_rounds = int(math.log2(bracket_size))

    # Build round nodes from Final backwards so next_match_id is wired in one pass
    rounds_nodes: dict[int, list[CohortTournamentMatch]] = {}
    for r in range(total_rounds, 0, -1):
        count = 1 << (total_rounds - r)
        label = _cup_round_label(r, total_rounds)
        nodes: list[CohortTournamentMatch] = []
        for idx in range(count):
            next_m = rounds_nodes[r + 1][idx // 2] if r < total_rounds else None
            slot = ("a" if idx % 2 == 0 else "b") if next_m else None
            node = CohortTournamentMatch(
                id=uuid.uuid4(),
                tournament_id=t.id,
                round_number=r,
                round_label=label,
                match_order=idx,
                is_third_place=False,
                next_match_id=next_m.id if next_m else None,
                next_match_slot=slot,
                duration_seconds=t.match_duration_seconds,
                remaining_seconds=t.match_duration_seconds,
                current_set=1,
                sets_data=_init_sets_data(getattr(t, "sets_per_match", 1)),
                status="scheduled",
            )
            nodes.append(node)
        rounds_nodes[r] = nodes

    # Seed Round 1 slots cleanly so byes are spread out (no bye vs bye)
    r1_nodes = rounds_nodes[1]
    num_r1 = len(r1_nodes)
    # First assign one team to every match's slot A, then remaining teams to slot B
    for i, tid in enumerate(seeded):
        if i < num_r1:
            r1_nodes[i].team_a_id = tid
        else:
            r1_nodes[i - num_r1].team_b_id = tid

    # Auto-advance any Round 1 bye
    now = _utc_now()
    for node in r1_nodes:
        if node.team_a_id and not node.team_b_id:
            node.status = "completed"
            node.winner_team_id = node.team_a_id
            node.ended_at = now

    all_nodes: list[CohortTournamentMatch] = []
    for r in range(total_rounds, 0, -1):
        all_nodes.extend(rounds_nodes[r])

    if payload.include_third_place and total_rounds >= 2:
        all_nodes.append(
            CohortTournamentMatch(
                id=uuid.uuid4(),
                tournament_id=t.id,
                round_number=total_rounds,
                round_label="3rd Place Match",
                match_order=1,
                is_third_place=True,
                duration_seconds=t.match_duration_seconds,
                remaining_seconds=t.match_duration_seconds,
                current_set=1,
                sets_data=_init_sets_data(getattr(t, "sets_per_match", 1)),
                status="scheduled",
            )
        )

    db.add_all(all_nodes)
    await db.flush()
    await _sync_cup_advancement(db, t.id)
    t.updated_at = _utc_now()
    await db.commit()
    return await get_tournament_detail(db, tournament_id=t.id)


# ── League Round Generation (Repeat-Avoiding) & Batch Pairing Cards ──────

def _circle_rounds(team_ids: list[uuid.UUID]) -> list[list[tuple[uuid.UUID, uuid.UUID]]]:
    """Generate a full round-robin schedule using the circle method."""
    items: list[uuid.UUID | None] = list(team_ids)
    if len(items) % 2 == 1:
        items.append(None)
    n = len(items)
    rounds: list[list[tuple[uuid.UUID, uuid.UUID]]] = []
    ring = items[1:]
    for _ in range(n - 1):
        current = [items[0]] + ring
        pairs: list[tuple[uuid.UUID, uuid.UUID]] = []
        for i in range(n // 2):
            a = current[i]
            b = current[n - 1 - i]
            if a is not None and b is not None:
                pairs.append((a, b))
        rounds.append(pairs)
        ring = [ring[-1]] + ring[:-1]
    return rounds


def _pick_min_repeat_round(
    team_ids: list[uuid.UUID],
    pair_counts: dict[frozenset[uuid.UUID], int],
) -> list[tuple[uuid.UUID, uuid.UUID]]:
    """Build one round of pairings minimizing repeat matchups against pair_counts."""
    # Evaluate all circle-method rotations on a shuffled ordering and pick the lowest-repeat round
    best_pairs: list[tuple[uuid.UUID, uuid.UUID]] = []
    best_cost: tuple[int, int] | None = None

    for _attempt in range(6):
        shuffled = list(team_ids)
        random.shuffle(shuffled)
        for candidate in _circle_rounds(shuffled):
            total_repeats = sum(pair_counts.get(frozenset((a, b)), 0) for a, b in candidate)
            max_repeat = max((pair_counts.get(frozenset((a, b)), 0) for a, b in candidate), default=0)
            cost = (max_repeat, total_repeats)
            if best_cost is None or cost < best_cost:
                best_cost = cost
                best_pairs = candidate
            if cost == (0, 0):
                return best_pairs
    return best_pairs


async def generate_league_rounds(
    db: AsyncSession,
    *,
    tournament_id: uuid.UUID,
    payload: GenerateLeagueRoundsIn,
) -> TournamentDetailOut:
    t = await get_tournament_or_404(db, tournament_id)
    team_ids, selectable_ids = await _resolve_cohort_team_ids(
        db, t.cohort_id, payload.team_ids, excluded_ids=_parse_excluded_ids(t)
    )
    if len(team_ids) < 2:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="At least 2 teams are required to generate rounds")

    if payload.team_ids:
        included_set = set(team_ids)
        t.excluded_team_ids = [str(tid) for tid in selectable_ids if tid not in included_set]
        flag_modified(t, "excluded_team_ids")

    existing = (
        await db.execute(
            select(CohortTournamentMatch).where(CohortTournamentMatch.tournament_id == t.id)
        )
    ).scalars().all()

    pair_counts: dict[frozenset[uuid.UUID], int] = defaultdict(int)
    max_round = 0
    for m in existing:
        if m.round_number > max_round:
            max_round = m.round_number
        if m.team_a_id and m.team_b_id:
            pair_counts[frozenset((m.team_a_id, m.team_b_id))] += 1

    new_matches: list[CohortTournamentMatch] = []
    for offset in range(1, payload.num_rounds + 1):
        round_num = max_round + offset
        pairs = _pick_min_repeat_round(team_ids, pair_counts)
        for idx, (a_id, b_id) in enumerate(pairs):
            pair_counts[frozenset((a_id, b_id))] += 1
            new_matches.append(
                CohortTournamentMatch(
                    tournament_id=t.id,
                    round_number=round_num,
                    round_label=f"Round {round_num}",
                    match_order=idx,
                    is_third_place=False,
                    team_a_id=a_id,
                    team_b_id=b_id,
                    duration_seconds=t.match_duration_seconds,
                    remaining_seconds=t.match_duration_seconds,
                    current_set=1,
                    sets_data=_init_sets_data(getattr(t, "sets_per_match", 1)),
                    status="scheduled",
                )
            )

    db.add_all(new_matches)
    t.updated_at = _utc_now()
    await db.commit()
    return await get_tournament_detail(db, tournament_id=t.id)


async def add_round_matches(
    db: AsyncSession,
    *,
    tournament_id: uuid.UUID,
    payload: AddRoundMatchesIn,
) -> TournamentDetailOut:
    """Batch-add matches for a round from the visual card pairing builder.
    Ensures no team is duplicated across cards in the same submission."""
    t = await get_tournament_or_404(db, tournament_id)
    _, cohort_team_ids = await _selectable_cohort_team_ids(db, t.cohort_id)

    used_in_batch: set[uuid.UUID] = set()
    for p in payload.pairings:
        if p.team_a_id == p.team_b_id:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="A team cannot play against itself")
        if p.team_a_id not in cohort_team_ids or p.team_b_id not in cohort_team_ids:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="One or more teams do not belong to this cohort")
        if p.team_a_id in used_in_batch or p.team_b_id in used_in_batch:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Each team can only be placed once per round batch",
            )
        used_in_batch.add(p.team_a_id)
        used_in_batch.add(p.team_b_id)

    max_round_row = await db.scalar(
        select(func.max(CohortTournamentMatch.round_number)).where(
            CohortTournamentMatch.tournament_id == t.id
        )
    )
    round_num = payload.round_number or (int(max_round_row or 0) + 1)
    round_label = (payload.round_label or "").strip() or f"Round {round_num}"

    existing_order = await db.scalar(
        select(func.max(CohortTournamentMatch.match_order)).where(
            CohortTournamentMatch.tournament_id == t.id,
            CohortTournamentMatch.round_number == round_num,
        )
    )
    start_order = (int(existing_order) + 1) if existing_order is not None else 0

    new_matches = [
        CohortTournamentMatch(
            tournament_id=t.id,
            round_number=round_num,
            round_label=round_label,
            match_order=start_order + idx,
            is_third_place=False,
            team_a_id=p.team_a_id,
            team_b_id=p.team_b_id,
            duration_seconds=t.match_duration_seconds,
            remaining_seconds=t.match_duration_seconds,
            current_set=1,
            sets_data=_init_sets_data(getattr(t, "sets_per_match", 1)),
            status="scheduled",
        )
        for idx, p in enumerate(payload.pairings)
    ]
    db.add_all(new_matches)
    t.updated_at = _utc_now()
    await db.commit()
    return await get_tournament_detail(db, tournament_id=t.id)


async def add_manual_match(
    db: AsyncSession,
    *,
    tournament_id: uuid.UUID,
    payload: AddManualMatchIn,
) -> TournamentDetailOut:
    t = await get_tournament_or_404(db, tournament_id)
    _, cohort_team_ids = await _selectable_cohort_team_ids(db, t.cohort_id)
    if payload.team_a_id and payload.team_a_id not in cohort_team_ids:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Team A does not belong to this cohort")
    if payload.team_b_id and payload.team_b_id not in cohort_team_ids:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Team B does not belong to this cohort")
    if payload.team_a_id and payload.team_b_id and payload.team_a_id == payload.team_b_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="A team cannot play against itself")

    existing_order = await db.scalar(
        select(func.max(CohortTournamentMatch.match_order)).where(
            CohortTournamentMatch.tournament_id == t.id,
            CohortTournamentMatch.round_number == payload.round_number,
        )
    )
    next_order = (int(existing_order) + 1) if existing_order is not None else 0
    dur = payload.duration_seconds or t.match_duration_seconds
    label = (payload.round_label or "").strip() or (
        "3rd Place Match" if payload.is_third_place else f"Round {payload.round_number}"
    )

    m = CohortTournamentMatch(
        tournament_id=t.id,
        round_number=payload.round_number,
        round_label=label,
        match_order=next_order,
        is_third_place=payload.is_third_place,
        team_a_id=payload.team_a_id,
        team_b_id=payload.team_b_id,
        duration_seconds=dur,
        remaining_seconds=dur,
        current_set=1,
        sets_data=_init_sets_data(getattr(t, "sets_per_match", 1)),
        status="scheduled",
    )
    db.add(m)
    t.updated_at = _utc_now()
    await db.commit()
    return await get_tournament_detail(db, tournament_id=t.id)


# ── Ops Edit / Delete Match Anytime ──────────────────────────────────────

async def ops_edit_match(
    db: AsyncSession,
    *,
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    payload: OpsEditMatchIn,
) -> TournamentDetailOut:
    t = await get_tournament_or_404(db, tournament_id)
    m = await get_match_or_404(db, tournament_id, match_id)
    _, cohort_team_ids = await _selectable_cohort_team_ids(db, t.cohort_id)

    if payload.round_label is not None:
        m.round_label = payload.round_label.strip() or m.round_label

    if payload.clear_team_a:
        m.team_a_id = None
    elif payload.team_a_id is not None:
        if payload.team_a_id not in cohort_team_ids:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Team A does not belong to this cohort")
        m.team_a_id = payload.team_a_id

    if payload.clear_team_b:
        m.team_b_id = None
    elif payload.team_b_id is not None:
        if payload.team_b_id not in cohort_team_ids:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Team B does not belong to this cohort")
        m.team_b_id = payload.team_b_id

    if m.team_a_id and m.team_b_id and m.team_a_id == m.team_b_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Team A and Team B cannot be the same team")

    if payload.sets_data is not None:
        normalized_sets = _normalize_sets_data([s.model_dump() for s in payload.sets_data])
        for s in normalized_sets:
            if s["status"] == "completed":
                if s["score_a"] > s["score_b"]:
                    s["winner_side"] = "a"
                elif s["score_b"] > s["score_a"]:
                    s["winner_side"] = "b"
                elif s["is_tiebreaker"] and s["winner_side"] in ("a", "b"):
                    pass
                else:
                    s["winner_side"] = "draw"
            else:
                s["winner_side"] = None
        m.sets_data = normalized_sets
        flag_modified(m, "sets_data")
        sets_a, sets_b = _recompute_match_sets_score(m)
        if m.status == "completed":
            if sets_a > sets_b:
                m.winner_team_id = m.team_a_id
            elif sets_b > sets_a:
                m.winner_team_id = m.team_b_id
    else:
        if payload.score_a is not None:
            m.score_a = payload.score_a
        if payload.score_b is not None:
            m.score_b = payload.score_b
    if payload.current_set is not None:
        m.current_set = payload.current_set
    if payload.duration_seconds is not None:
        m.duration_seconds = payload.duration_seconds
        if m.status == "scheduled":
            m.remaining_seconds = payload.duration_seconds

    now = _utc_now()
    if payload.status is not None:
        if payload.status != "live" and m.status == "live":
            m.remaining_seconds = effective_remaining_seconds(m, now)
            m.timer_started_at = None
        elif payload.status == "live" and m.status != "live":
            m.timer_started_at = now
            m.started_at = m.started_at or now
        m.status = payload.status
        if payload.status == "completed":
            m.ended_at = m.ended_at or now
        elif payload.status == "scheduled":
            m.ended_at = None
            m.winner_team_id = None

    if payload.clear_winner:
        m.winner_team_id = None
    elif payload.winner_team_id is not None:
        if payload.winner_team_id not in (m.team_a_id, m.team_b_id):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Winner must be one of the teams in this match")
        m.winner_team_id = payload.winner_team_id
        # Ensure winning side has strictly higher score if scores were tied or inverted during quick-pick
        if m.status != "completed":
            m.status = "completed"
            m.ended_at = now
            m.timer_started_at = None
    elif m.status == "completed":
        if m.score_a > m.score_b:
            m.winner_team_id = m.team_a_id
        elif m.score_b > m.score_a:
            m.winner_team_id = m.team_b_id
        elif m.winner_team_id not in (m.team_a_id, m.team_b_id):
            m.winner_team_id = None

    m.updated_at = now
    await db.flush()
    if t.format == "cup":
        await _sync_cup_advancement(db, t.id)
    t.updated_at = now
    await db.commit()
    return await get_tournament_detail(db, tournament_id=t.id)


async def delete_match(
    db: AsyncSession, *, tournament_id: uuid.UUID, match_id: uuid.UUID
) -> TournamentDetailOut:
    t = await get_tournament_or_404(db, tournament_id)
    m = await get_match_or_404(db, tournament_id, match_id)
    await db.delete(m)
    await db.flush()
    if t.format == "cup":
        await _sync_cup_advancement(db, t.id)
    t.updated_at = _utc_now()
    await db.commit()
    return await get_tournament_detail(db, tournament_id=t.id)


# ── Live Match Controls (Judge & Ops) ────────────────────────────────────

async def start_match(
    db: AsyncSession, *, tournament_id: uuid.UUID, match_id: uuid.UUID, actor: User
) -> TournamentDetailOut:
    t = await get_tournament_or_404(db, tournament_id)
    m = await get_match_or_404(db, tournament_id, match_id)
    if not m.team_a_id or not m.team_b_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Both teams must be assigned before starting a match")
    if m.status == "completed":
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Match is already completed")

    now = _utc_now()
    if m.status != "live":
        m.status = "live"
        m.timer_started_at = now
        m.started_at = m.started_at or now
        m.judged_by = actor.id
        m.updated_at = now
        sets_list, active_set = _ensure_active_set(t, m)
        if active_set is not None:
            active_set["status"] = "live"
            m.sets_data = sets_list
            flag_modified(m, "sets_data")
        t.updated_at = now
        await db.commit()
    return await get_tournament_detail(db, tournament_id=t.id)


async def pause_match(
    db: AsyncSession, *, tournament_id: uuid.UUID, match_id: uuid.UUID
) -> TournamentDetailOut:
    t = await get_tournament_or_404(db, tournament_id)
    m = await get_match_or_404(db, tournament_id, match_id)
    now = _utc_now()
    if m.status == "live":
        m.remaining_seconds = effective_remaining_seconds(m, now)
        m.timer_started_at = None
        m.status = "paused"
        m.updated_at = now
        sets_list, active_set = _ensure_active_set(t, m)
        if active_set is not None:
            active_set["status"] = "paused"
            m.sets_data = sets_list
            flag_modified(m, "sets_data")
        t.updated_at = now
        await db.commit()
    return await get_tournament_detail(db, tournament_id=t.id)


async def add_extra_time(
    db: AsyncSession,
    *,
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    extra_seconds: int,
) -> TournamentDetailOut:
    t = await get_tournament_or_404(db, tournament_id)
    m = await get_match_or_404(db, tournament_id, match_id)
    if m.status == "completed":
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Match is already completed")

    now = _utc_now()
    if m.status == "live":
        rem = effective_remaining_seconds(m, now)
        m.remaining_seconds = rem + extra_seconds
        m.timer_started_at = now
    else:
        m.remaining_seconds = max(0, int(m.remaining_seconds or 0)) + extra_seconds

    m.duration_seconds = max(0, int(m.duration_seconds or 0)) + extra_seconds
    m.updated_at = now
    t.updated_at = now
    await db.commit()
    return await get_tournament_detail(db, tournament_id=t.id)


async def record_goal(
    db: AsyncSession,
    *,
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    side: str,
    actor: User,
) -> TournamentDetailOut:
    t = await get_tournament_or_404(db, tournament_id)
    m = await get_match_or_404(db, tournament_id, match_id)
    if m.status == "completed":
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Match is already completed")
    team_id = m.team_a_id if side == "a" else m.team_b_id
    if team_id is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Selected side has no team assigned")

    now = _utc_now()
    rem = effective_remaining_seconds(m, now)
    elapsed = max(0, int(m.duration_seconds) - rem)
    sets_list, active_set = _ensure_active_set(t, m)
    set_num = active_set["set_number"] if active_set is not None else 1

    goal = CohortTournamentGoal(
        match_id=m.id,
        team_id=team_id,
        side=side,
        set_number=set_num,
        elapsed_seconds=elapsed,
        remaining_seconds=rem,
        scored_at=now,
        recorded_by=actor.id,
    )
    db.add(goal)
    if active_set is not None:
        if side == "a":
            active_set["score_a"] = int(active_set.get("score_a") or 0) + 1
        else:
            active_set["score_b"] = int(active_set.get("score_b") or 0) + 1
        m.sets_data = sets_list
        flag_modified(m, "sets_data")
    else:
        if side == "a":
            m.score_a = int(m.score_a or 0) + 1
        else:
            m.score_b = int(m.score_b or 0) + 1
    m.judged_by = actor.id
    m.updated_at = now
    t.updated_at = now
    await db.commit()
    return await get_tournament_detail(db, tournament_id=t.id)


async def undo_goal(
    db: AsyncSession,
    *,
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    side: str,
) -> TournamentDetailOut:
    t = await get_tournament_or_404(db, tournament_id)
    m = await get_match_or_404(db, tournament_id, match_id)
    if m.status == "completed":
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Match is already completed")

    sets_list, active_set = _ensure_active_set(t, m)
    filters = [
        CohortTournamentGoal.match_id == m.id,
        CohortTournamentGoal.side == side,
    ]
    if active_set is not None:
        filters.append(CohortTournamentGoal.set_number == active_set["set_number"])

    latest_goal = await db.scalar(
        select(CohortTournamentGoal)
        .where(*filters)
        .order_by(CohortTournamentGoal.scored_at.desc())
        .limit(1)
    )
    if latest_goal is not None:
        await db.delete(latest_goal)

    if active_set is not None:
        if side == "a":
            active_set["score_a"] = max(0, int(active_set.get("score_a") or 0) - 1)
        else:
            active_set["score_b"] = max(0, int(active_set.get("score_b") or 0) - 1)
        m.sets_data = sets_list
        flag_modified(m, "sets_data")
    else:
        if side == "a":
            m.score_a = max(0, int(m.score_a or 0) - 1)
        else:
            m.score_b = max(0, int(m.score_b or 0) - 1)

    now = _utc_now()
    m.updated_at = now
    t.updated_at = now
    await db.commit()
    return await get_tournament_detail(db, tournament_id=t.id)


async def end_set(
    db: AsyncSession,
    *,
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    actor: User,
    winner_team_id: uuid.UUID | None = None,
) -> TournamentDetailOut:
    """Complete the active set in a multi-set match, advancing to the next set,
    spawning a Tie-Breaker set when sets are tied after regulation sets, or
    completing the match when decided."""
    t = await get_tournament_or_404(db, tournament_id)
    m = await get_match_or_404(db, tournament_id, match_id)
    if not m.team_a_id or not m.team_b_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Both teams must be assigned before ending a set")

    sets_list, active_set = _ensure_active_set(t, m)
    if active_set is None:
        return await end_match(
            db, tournament_id=tournament_id, match_id=match_id, actor=actor, winner_team_id=winner_team_id
        )
    if m.status == "completed":
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Match is already completed")

    sa = int(active_set.get("score_a") or 0)
    sb = int(active_set.get("score_b") or 0)
    if sa > sb:
        active_set["winner_side"] = "a"
    elif sb > sa:
        active_set["winner_side"] = "b"
    elif active_set.get("is_tiebreaker"):
        if winner_team_id is not None:
            if winner_team_id not in (m.team_a_id, m.team_b_id):
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Winner must be one of the teams in this match")
            active_set["winner_side"] = "a" if winner_team_id == m.team_a_id else "b"
        else:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Tie-breaker set is tied — add extra time or pick a winner",
            )
    else:
        active_set["winner_side"] = "draw"
    active_set["status"] = "completed"

    m.sets_data = sets_list
    sets_a, sets_b = _recompute_match_sets_score(m)
    now = _utc_now()
    m.timer_started_at = None
    m.judged_by = actor.id
    m.updated_at = now

    t_sets = max(1, int(getattr(t, "sets_per_match", 1) or 1))
    tb_dur = max(15, int(getattr(t, "tiebreaker_duration_seconds", 60) or 60))

    if not active_set.get("is_tiebreaker") and active_set["set_number"] < t_sets:
        m.current_set = active_set["set_number"] + 1
        m.status = "paused"
        m.duration_seconds = t.match_duration_seconds
        m.remaining_seconds = t.match_duration_seconds
    elif not active_set.get("is_tiebreaker") and sets_a == sets_b:
        tb_num = len(sets_list) + 1
        sets_list.append(
            {
                "set_number": tb_num,
                "is_tiebreaker": True,
                "score_a": 0,
                "score_b": 0,
                "winner_side": None,
                "status": "scheduled",
            }
        )
        m.sets_data = sets_list
        m.current_set = tb_num
        m.status = "paused"
        m.duration_seconds = tb_dur
        m.remaining_seconds = tb_dur
    else:
        m.remaining_seconds = 0
        m.status = "completed"
        m.ended_at = now
        if sets_a > sets_b:
            m.winner_team_id = m.team_a_id
        elif sets_b > sets_a:
            m.winner_team_id = m.team_b_id
        else:
            m.winner_team_id = winner_team_id

    flag_modified(m, "sets_data")
    await db.flush()
    if m.status == "completed" and t.format == "cup":
        await _sync_cup_advancement(db, t.id)
    t.updated_at = now
    await db.commit()
    return await get_tournament_detail(db, tournament_id=t.id)


async def end_match(
    db: AsyncSession,
    *,
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    actor: User,
    winner_team_id: uuid.UUID | None = None,
) -> TournamentDetailOut:
    t = await get_tournament_or_404(db, tournament_id)
    m = await get_match_or_404(db, tournament_id, match_id)
    if not m.team_a_id or not m.team_b_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Both teams must be assigned before ending a match")

    sets_list, active_set = _ensure_active_set(t, m)
    if active_set is not None and winner_team_id is None:
        return await end_set(
            db, tournament_id=tournament_id, match_id=match_id, actor=actor, winner_team_id=None
        )

    resolved_winner: uuid.UUID | None = None
    if winner_team_id is not None:
        if winner_team_id not in (m.team_a_id, m.team_b_id):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Winner must be one of the teams in this match")
        resolved_winner = winner_team_id
    elif m.score_a > m.score_b:
        resolved_winner = m.team_a_id
    elif m.score_b > m.score_a:
        resolved_winner = m.team_b_id
    elif t.format == "cup":
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Cup match is tied — pick a tie-breaker winner to end the match",
        )

    now = _utc_now()
    if active_set is not None and resolved_winner is not None and active_set["status"] != "completed":
        sa = int(active_set.get("score_a") or 0)
        sb = int(active_set.get("score_b") or 0)
        if sa > sb:
            active_set["winner_side"] = "a"
        elif sb > sa:
            active_set["winner_side"] = "b"
        else:
            active_set["winner_side"] = "a" if resolved_winner == m.team_a_id else "b"
        active_set["status"] = "completed"
        m.sets_data = sets_list
        flag_modified(m, "sets_data")
        _recompute_match_sets_score(m)

    m.remaining_seconds = effective_remaining_seconds(m, now)
    m.timer_started_at = None
    m.status = "completed"
    m.winner_team_id = resolved_winner
    m.ended_at = now
    m.judged_by = actor.id
    m.updated_at = now

    await db.flush()
    if t.format == "cup":
        await _sync_cup_advancement(db, t.id)
    t.updated_at = now
    await db.commit()
    return await get_tournament_detail(db, tournament_id=t.id)


async def reset_match(
    db: AsyncSession, *, tournament_id: uuid.UUID, match_id: uuid.UUID
) -> TournamentDetailOut:
    t = await get_tournament_or_404(db, tournament_id)
    m = await get_match_or_404(db, tournament_id, match_id)

    await db.execute(delete(CohortTournamentGoal).where(CohortTournamentGoal.match_id == m.id))
    m.score_a = 0
    m.score_b = 0
    m.winner_team_id = None
    m.status = "scheduled"
    m.current_set = 1
    m.sets_data = _init_sets_data(getattr(t, "sets_per_match", 1))
    flag_modified(m, "sets_data")
    m.duration_seconds = t.match_duration_seconds
    m.remaining_seconds = t.match_duration_seconds
    m.timer_started_at = None
    m.started_at = None
    m.ended_at = None
    m.updated_at = _utc_now()
    await db.flush()
    if t.format == "cup":
        await _sync_cup_advancement(db, t.id)
    t.updated_at = _utc_now()
    await db.commit()
    return await get_tournament_detail(db, tournament_id=t.id)


# ── Apply Tournament Rankings to Competition Rubric (Ops Criterion) ──────

async def apply_tournament_to_rubric(
    db: AsyncSession, *, tournament_id: uuid.UUID, actor: User
) -> ApplyRubricResultOut:
    t = await get_tournament_or_404(db, tournament_id)
    if not t.rubric_criterion_key:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Select a linked Rubric criterion in Tournament Settings first",
        )
    from app.services.competitions.judging import get_rubric

    rubric_tuple = await get_rubric(db, cohort_id=t.cohort_id)
    if rubric_tuple is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="No rubric exists for this cohort")
    _, criteria = rubric_tuple
    criterion = next((c for c in criteria if c.key == t.rubric_criterion_key), None)
    if criterion is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Linked rubric criterion was not found")
    if getattr(criterion, "scored_by", "judge") != "operations":
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Linked rubric criterion must be an Operations-graded criterion",
        )

    detail = await get_tournament_detail(db, tournament_id=t.id)

    # Determine rank order: Cup uses podium + standings fallback; League uses standings
    ranked_team_ids: list[tuple[uuid.UUID, int]] = []
    seen: set[uuid.UUID] = set()
    if t.format == "cup":
        if detail.podium.first:
            ranked_team_ids.append((detail.podium.first.team_id, 1))
            seen.add(detail.podium.first.team_id)
        if detail.podium.second:
            ranked_team_ids.append((detail.podium.second.team_id, 2))
            seen.add(detail.podium.second.team_id)
        if detail.podium.third:
            ranked_team_ids.append((detail.podium.third.team_id, 3))
            seen.add(detail.podium.third.team_id)
        next_rank = len(ranked_team_ids) + 1
        for row in detail.standings:
            if row.team_id not in seen:
                ranked_team_ids.append((row.team_id, next_rank))
                seen.add(row.team_id)
                next_rank += 1
    else:
        for row in detail.standings:
            ranked_team_ids.append((row.team_id, row.rank))

    if not ranked_team_ids:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="No ranked teams to apply yet")

    team_ids = [tid for tid, _ in ranked_team_ids]
    teams = (
        await db.execute(select(Team).where(Team.id.in_(team_ids)))
    ).scalars().all()
    teams_by_id = {tm.id: tm for tm in teams}

    now = _utc_now()
    applied: dict[str, float] = {}
    for tid, rank in ranked_team_ids:
        pts = _lookup_rank_points(t.rank_points_config, rank)
        if pts is None:
            continue
        clamped = round(max(0.0, min(float(criterion.max_points), float(pts))), 2)
        team = teams_by_id.get(tid)
        if team is None:
            continue
        scores = dict(getattr(team, "ops_criterion_scores", None) or {})
        scores[criterion.key] = clamped
        team.ops_criterion_scores = scores
        flag_modified(team, "ops_criterion_scores")
        team.ops_scored_by = actor.id
        team.ops_scored_at = now
        applied[str(tid)] = clamped

    await db.commit()
    return ApplyRubricResultOut(
        criterion_key=criterion.key,
        criterion_label=criterion.label,
        updated_teams=len(applied),
        scores_applied=applied,
    )


async def resolve_cohort_tournament_points(
    db: AsyncSession, *, cohort_id: uuid.UUID, teams: list[Team]
) -> dict[uuid.UUID, dict]:
    """Compute live tournament rank bonus points per team for a cohort (zero N+1).

    For each tournament in the cohort that has a non-empty `rank_points_config`
    and at least one completed match:
    - Computes the team's rank (Cup uses completed Final/3rd-place + standings
      fallback; League uses the standings table).
    - Double-count guard: if the tournament is linked to an Operations rubric
      criterion (`rubric_criterion_key`) and the team already has a saved score
      for that criterion in `ops_criterion_scores`, skips adding it again here.
    Returns `{team_id: {"points": float, "breakdown": [dict, ...]}}`.
    """
    if not teams:
        return {}

    tournaments = (
        await db.execute(
            select(CohortTournament)
            .where(CohortTournament.cohort_id == cohort_id)
            .order_by(CohortTournament.created_at.asc())
        )
    ).scalars().all()

    configured = [
        t for t in tournaments if isinstance(t.rank_points_config, dict) and bool(t.rank_points_config)
    ]
    if not configured:
        return {}

    t_ids = [t.id for t in configured]
    all_matches = (
        await db.execute(
            select(CohortTournamentMatch)
            .where(CohortTournamentMatch.tournament_id.in_(t_ids))
            .order_by(
                CohortTournamentMatch.round_number.asc(),
                CohortTournamentMatch.is_third_place.asc(),
                CohortTournamentMatch.match_order.asc(),
            )
        )
    ).scalars().all()

    matches_by_tid: dict[uuid.UUID, list[CohortTournamentMatch]] = defaultdict(list)
    for m in all_matches:
        matches_by_tid[m.tournament_id].append(m)

    team_by_id = {tm.id: tm for tm in teams}
    team_name_map = {tm.id: tm.name for tm in teams}
    result: dict[uuid.UUID, dict] = {}

    for t in configured:
        t_matches = matches_by_tid.get(t.id, [])
        if not any(m.status == "completed" for m in t_matches):
            continue

        standings = _compute_standings(t, teams, t_matches)
        ranked_team_ids: list[tuple[uuid.UUID, int]] = []
        seen: set[uuid.UUID] = set()

        if t.format == "cup":
            main_matches = [m for m in t_matches if not m.is_third_place]
            third_match = next((m for m in t_matches if m.is_third_place), None)
            if main_matches:
                max_round = max(m.round_number for m in main_matches)
                final_candidates = [m for m in main_matches if m.round_number == max_round]
                final_match = final_candidates[0] if len(final_candidates) == 1 else None
                if (
                    final_match is not None
                    and final_match.status == "completed"
                    and final_match.winner_team_id
                ):
                    first_id = final_match.winner_team_id
                    ranked_team_ids.append((first_id, 1))
                    seen.add(first_id)
                    if final_match.team_a_id and final_match.team_b_id:
                        second_id = (
                            final_match.team_b_id
                            if first_id == final_match.team_a_id
                            else final_match.team_a_id
                        )
                        if second_id not in seen:
                            ranked_team_ids.append((second_id, 2))
                            seen.add(second_id)
            if (
                third_match is not None
                and third_match.status == "completed"
                and third_match.winner_team_id
                and third_match.winner_team_id not in seen
            ):
                ranked_team_ids.append((third_match.winner_team_id, 3))
                seen.add(third_match.winner_team_id)

            next_rank = max((r for _, r in ranked_team_ids), default=0) + 1
            for row in standings:
                if row.team_id not in seen:
                    ranked_team_ids.append((row.team_id, next_rank))
                    seen.add(row.team_id)
                    next_rank += 1
        else:
            for row in standings:
                ranked_team_ids.append((row.team_id, row.rank))

        for tid, rank in ranked_team_ids:
            team = team_by_id.get(tid)
            if team is None:
                continue
            if t.rubric_criterion_key:
                ops_scores = getattr(team, "ops_criterion_scores", None) or {}
                if ops_scores.get(t.rubric_criterion_key) is not None:
                    continue
            pts = _lookup_rank_points(t.rank_points_config, rank)
            if pts is None or float(pts) == 0.0:
                continue
            pts_val = round(float(pts), 2)
            entry = result.setdefault(tid, {"points": 0.0, "breakdown": []})
            entry["points"] = round(entry["points"] + pts_val, 2)
            entry["breakdown"].append({
                "tournament_id": t.id,
                "tournament_name": t.name,
                "format": t.format,
                "rank": rank,
                "points": pts_val,
            })

    return result
