"""Cohort Tournament Management tests (2026-12) — Cup (Loser Out) brackets,
League (Points Table) round generators, visual round-card batch pairings,
Judge live match timer & goal logging, Ops match editing, smart Winner-Only vs
Top-3 podiums, and Rubric competition-points sync.
"""

from __future__ import annotations

import uuid

import pytest
from fastapi import status as http_status

from app.core.security import create_access_token
from app.models.competitions.judging import (
    CompetitionJudge,
    CompetitionRubric,
    CompetitionRubricCriterion,
)
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.team import Team
from app.models.user import User


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role_values)}"}


async def _make_user(db, *, role: str, name: str) -> User:
    user = User(
        id=uuid.uuid4(),
        full_name=name,
        email=f"{role}-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",
        roles=[role],
        status="active",
    )
    db.add(user)
    await db.flush()
    return user


async def _make_cohort_with_teams(db, team_names: list[str]) -> tuple[Program, Cohort, list[Team]]:
    program = Program(
        id=uuid.uuid4(),
        code=f"DRONE-{uuid.uuid4().hex[:6]}",
        name="Drone Soccer Championship",
        program_type="competition",
        pricing_model="free",
        active=True,
    )
    db.add(program)
    await db.flush()
    cohort = Cohort(id=uuid.uuid4(), program_id=program.id, name="Cohort A", status="running")
    db.add(cohort)
    await db.flush()

    teams: list[Team] = []
    for tname in team_names:
        tm = Team(
            id=uuid.uuid4(),
            cohort_id=cohort.id,
            name=tname,
            is_observer=False,
        )
        db.add(tm)
        teams.append(tm)
    await db.flush()
    return program, cohort, teams


@pytest.mark.asyncio
async def test_cup_bracket_generation_live_scoring_advancement_and_podium(db, client):
    ops = await _make_user(db, role="operations", name="Tournament Ops")
    judge = await _make_user(db, role="judge", name="Arena Judge")
    other_judge = await _make_user(db, role="judge", name="Unassigned Judge")
    _, cohort, teams = await _make_cohort_with_teams(
        db, ["Falcon Dynamics", "Orbital Strikers", "AeroVanguard", "Nebula Wings"]
    )
    db.add(CompetitionJudge(id=uuid.uuid4(), cohort_id=cohort.id, user_id=judge.id))
    await db.commit()

    # Create Cup tournament
    create_resp = await client.post(
        f"/competitions/admin/cohorts/{cohort.id}/tournaments",
        headers=_headers(ops),
        json={
            "name": "Drone Soccer Cup",
            "format": "cup",
            "match_duration_seconds": 300,
            "sets_per_match": 1,
            "rank_points_config": {"1": 25, "2": 20, "3": 15},
        },
    )
    assert create_resp.status_code == http_status.HTTP_201_CREATED
    tid = create_resp.json()["tournament"]["id"]

    # Unassigned judge cannot access cohort tournaments (404 per cohort-access isolation)
    denied = await client.get(
        f"/competitions/judge/cohorts/{cohort.id}/tournaments",
        headers=_headers(other_judge),
    )
    assert denied.status_code == http_status.HTTP_404_NOT_FOUND

    # Generate 4-team Cup bracket WITHOUT 3rd place match first -> winner_only podium test
    gen_resp = await client.post(
        f"/competitions/admin/tournaments/{tid}/generate-cup",
        headers=_headers(ops),
        json={
            "team_ids": [str(t.id) for t in teams],
            "include_third_place": False,
            "shuffle_teams": False,
            "reset": True,
        },
    )
    assert gen_resp.status_code == http_status.HTTP_200_OK
    data = gen_resp.json()
    matches = data["matches"]
    assert len(matches) == 3  # 2 Semifinals + 1 Grand Final

    sf_matches = [m for m in matches if m["round_number"] == 1]
    final_match = next(m for m in matches if m["round_number"] == 2)
    assert len(sf_matches) == 2
    assert final_match["round_label"] == "Grand Final"

    # Judge runs Semifinal 1 live: start -> 2 goals A -> 1 goal B -> undo 1 goal A -> 1 goal A -> pause -> end
    sf1 = sf_matches[0]
    r = await client.post(
        f"/competitions/judge/tournaments/{tid}/matches/{sf1['id']}/start",
        headers=_headers(judge),
    )
    assert r.status_code == http_status.HTTP_200_OK
    assert next(m for m in r.json()["matches"] if m["id"] == sf1["id"])["status"] == "live"

    await client.post(
        f"/competitions/judge/tournaments/{tid}/matches/{sf1['id']}/goal",
        headers=_headers(judge),
        json={"side": "a"},
    )
    await client.post(
        f"/competitions/judge/tournaments/{tid}/matches/{sf1['id']}/goal",
        headers=_headers(judge),
        json={"side": "a"},
    )
    await client.post(
        f"/competitions/judge/tournaments/{tid}/matches/{sf1['id']}/goal",
        headers=_headers(judge),
        json={"side": "b"},
    )
    r_undo = await client.post(
        f"/competitions/judge/tournaments/{tid}/matches/{sf1['id']}/undo-goal",
        headers=_headers(judge),
        json={"side": "a"},
    )
    sf1_after_undo = next(m for m in r_undo.json()["matches"] if m["id"] == sf1["id"])
    assert sf1_after_undo["score_a"] == 1
    assert sf1_after_undo["score_b"] == 1
    assert len(sf1_after_undo["goals"]) == 2

    # Tied Cup match cannot end without picking tie-breaker winner
    r_tie = await client.post(
        f"/competitions/judge/tournaments/{tid}/matches/{sf1['id']}/end",
        headers=_headers(judge),
        json={},
    )
    assert r_tie.status_code == http_status.HTTP_400_BAD_REQUEST

    # Score winning goal for A, pause, then end -> A advances to Grand Final slot A
    await client.post(
        f"/competitions/judge/tournaments/{tid}/matches/{sf1['id']}/goal",
        headers=_headers(judge),
        json={"side": "a"},
    )
    r_pause = await client.post(
        f"/competitions/judge/tournaments/{tid}/matches/{sf1['id']}/pause",
        headers=_headers(judge),
    )
    paused_sf1 = next(m for m in r_pause.json()["matches"] if m["id"] == sf1["id"])
    assert paused_sf1["status"] == "paused"

    # Judge adds +2 min extra time -> duration & remaining seconds increase by 120s
    r_extra = await client.post(
        f"/competitions/judge/tournaments/{tid}/matches/{sf1['id']}/extra-time",
        headers=_headers(judge),
        json={"extra_seconds": 120},
    )
    assert r_extra.status_code == http_status.HTTP_200_OK
    extra_sf1 = next(m for m in r_extra.json()["matches"] if m["id"] == sf1["id"])
    assert extra_sf1["duration_seconds"] == paused_sf1["duration_seconds"] + 120
    assert extra_sf1["remaining_seconds"] == paused_sf1["remaining_seconds"] + 120

    r_end1 = await client.post(
        f"/competitions/judge/tournaments/{tid}/matches/{sf1['id']}/end",
        headers=_headers(judge),
        json={},
    )
    assert r_end1.status_code == http_status.HTTP_200_OK
    updated_final = next(m for m in r_end1.json()["matches"] if m["id"] == final_match["id"])
    assert updated_final["team_a_id"] == sf1["team_a_id"]

    # Ops quickly picks winner for Semifinal 2 via edit endpoint
    sf2 = sf_matches[1]
    r_sf2 = await client.patch(
        f"/competitions/admin/tournaments/{tid}/matches/{sf2['id']}",
        headers=_headers(ops),
        json={"status": "completed", "score_a": 1, "score_b": 4, "winner_team_id": sf2["team_b_id"]},
    )
    assert r_sf2.status_code == http_status.HTTP_200_OK
    updated_final = next(m for m in r_sf2.json()["matches"] if m["id"] == final_match["id"])
    assert updated_final["team_b_id"] == sf2["team_b_id"]

    # Ops finishes Grand Final -> since there's no 3rd place match, podium mode is "winner_only"
    r_fin = await client.patch(
        f"/competitions/admin/tournaments/{tid}/matches/{final_match['id']}",
        headers=_headers(ops),
        json={"status": "completed", "score_a": 3, "score_b": 1},
    )
    assert r_fin.status_code == http_status.HTTP_200_OK
    podium = r_fin.json()["podium"]
    assert podium["mode"] == "winner_only"
    assert podium["first"]["team_id"] == sf1["team_a_id"]
    assert podium["first"]["competition_points"] == 25.0
    assert podium["second"] is None
    assert podium["third"] is None

    # Now regenerate WITH 3rd-place match -> complete SFs + Final + 3rd Place -> full Top-3 podium!
    gen3 = await client.post(
        f"/competitions/admin/tournaments/{tid}/generate-cup",
        headers=_headers(ops),
        json={
            "team_ids": [str(t.id) for t in teams],
            "include_third_place": True,
            "shuffle_teams": False,
            "reset": True,
        },
    )
    assert gen3.status_code == http_status.HTTP_200_OK
    m3 = gen3.json()["matches"]
    assert len(m3) == 4
    sfs = [m for m in m3 if m["round_number"] == 1]
    fin3 = next(m for m in m3 if m["round_number"] == 2 and not m["is_third_place"])
    third_m = next(m for m in m3 if m["is_third_place"])

    await client.patch(
        f"/competitions/admin/tournaments/{tid}/matches/{sfs[0]['id']}",
        headers=_headers(ops),
        json={"status": "completed", "score_a": 3, "score_b": 0},
    )
    r_after_sfs = await client.patch(
        f"/competitions/admin/tournaments/{tid}/matches/{sfs[1]['id']}",
        headers=_headers(ops),
        json={"status": "completed", "score_a": 2, "score_b": 1},
    )
    third_filled = next(m for m in r_after_sfs.json()["matches"] if m["id"] == third_m["id"])
    assert third_filled["team_a_id"] == sfs[0]["team_b_id"]
    assert third_filled["team_b_id"] == sfs[1]["team_b_id"]

    await client.patch(
        f"/competitions/admin/tournaments/{tid}/matches/{fin3['id']}",
        headers=_headers(ops),
        json={"status": "completed", "score_a": 4, "score_b": 2},
    )
    r_full = await client.patch(
        f"/competitions/admin/tournaments/{tid}/matches/{third_m['id']}",
        headers=_headers(ops),
        json={"status": "completed", "score_a": 1, "score_b": 3},
    )
    podium_full = r_full.json()["podium"]
    assert podium_full["mode"] == "full"
    assert podium_full["first"]["team_id"] == sfs[0]["team_a_id"]
    assert podium_full["second"]["team_id"] == sfs[1]["team_a_id"]
    assert podium_full["third"]["team_id"] == sfs[1]["team_b_id"]


@pytest.mark.asyncio
async def test_league_round_generation_pairing_cards_standings_and_rubric_sync(db, client):
    ops = await _make_user(db, role="operations", name="League Ops")
    program, cohort, teams = await _make_cohort_with_teams(
        db, ["Alpha Drones", "Beta Rotors", "Gamma Wings", "Delta Flyers"]
    )
    # Create cohort rubric with an operations criterion
    rubric = CompetitionRubric(
        id=uuid.uuid4(),
        program_id=program.id,
        cohort_id=cohort.id,
        name="Drone Soccer Rubric",
    )
    db.add(rubric)
    await db.flush()
    db.add(
        CompetitionRubricCriterion(
            id=uuid.uuid4(),
            rubric_id=rubric.id,
            key="tournament_rank",
            label="Drone Soccer Standing",
            max_points=25,
            position=0,
            scored_by="operations",
        )
    )
    await db.commit()

    # Create League tournament linked to rubric criterion
    create_resp = await client.post(
        f"/competitions/admin/cohorts/{cohort.id}/tournaments",
        headers=_headers(ops),
        json={
            "name": "Cohort A League",
            "format": "league",
            "match_duration_seconds": 300,
            "sets_per_match": 1,
            "points_win": 3,
            "points_draw": 1,
            "points_loss": 0,
            "rubric_criterion_key": "tournament_rank",
            "rank_points_config": {"1": 25, "2": 20, "3": 15, "default": 10},
        },
    )
    assert create_resp.status_code == http_status.HTTP_201_CREATED
    tid = create_resp.json()["tournament"]["id"]

    # Test "+ Add Round Matches" batch pairing builder rejects duplicate team in same round
    dup_resp = await client.post(
        f"/competitions/admin/tournaments/{tid}/round-matches",
        headers=_headers(ops),
        json={
            "round_number": 1,
            "round_label": "Round 1",
            "pairings": [
                {"team_a_id": str(teams[0].id), "team_b_id": str(teams[1].id)},
                {"team_a_id": str(teams[0].id), "team_b_id": str(teams[2].id)},
            ],
        },
    )
    assert dup_resp.status_code == http_status.HTTP_400_BAD_REQUEST

    # Valid Round 1 pairing cards
    r1_resp = await client.post(
        f"/competitions/admin/tournaments/{tid}/round-matches",
        headers=_headers(ops),
        json={
            "round_number": 1,
            "round_label": "Round 1",
            "pairings": [
                {"team_a_id": str(teams[0].id), "team_b_id": str(teams[1].id)},
                {"team_a_id": str(teams[2].id), "team_b_id": str(teams[3].id)},
            ],
        },
    )
    assert r1_resp.status_code == http_status.HTTP_200_OK
    r1_matches = r1_resp.json()["matches"]
    assert len(r1_matches) == 2

    # Generate 2 more rounds -> should avoid repeating Round 1 pairings (all 6 unique pairs for 4 teams!)
    gen_resp = await client.post(
        f"/competitions/admin/tournaments/{tid}/generate-rounds",
        headers=_headers(ops),
        json={"num_rounds": 2},
    )
    assert gen_resp.status_code == http_status.HTTP_200_OK
    all_matches = gen_resp.json()["matches"]
    assert len(all_matches) == 6
    unique_pairs = {
        frozenset((m["team_a_id"], m["team_b_id"])) for m in all_matches
    }
    assert len(unique_pairs) == 6

    # Record results for Round 1: Alpha 4-1 Beta (Alpha +3), Gamma 2-2 Delta (both +1)
    await client.patch(
        f"/competitions/admin/tournaments/{tid}/matches/{r1_matches[0]['id']}",
        headers=_headers(ops),
        json={"status": "completed", "score_a": 4, "score_b": 1},
    )
    r_stand = await client.patch(
        f"/competitions/admin/tournaments/{tid}/matches/{r1_matches[1]['id']}",
        headers=_headers(ops),
        json={"status": "completed", "score_a": 2, "score_b": 2},
    )
    standings = r_stand.json()["standings"]
    assert standings[0]["team_id"] == str(teams[0].id)
    assert standings[0]["points"] == 3
    assert standings[0]["won"] == 1
    assert standings[0]["goals_for"] == 4
    assert standings[0]["goals_against"] == 1
    assert standings[0]["goal_diff"] == 3
    assert standings[0]["competition_points"] == 25.0

    # Gamma & Delta both 1 pt, 0 GD, 2 GF (alphabetical tiebreak: Delta before Gamma)
    assert standings[1]["points"] == 1
    assert standings[2]["points"] == 1
    assert standings[3]["team_id"] == str(teams[1].id)
    assert standings[3]["points"] == 0
    assert standings[3]["lost"] == 1
    assert standings[3]["competition_points"] == 10.0

    # Before apply-rubric: live tournament rank points automatically feed into leaderboard & breakdown
    lb_before = await client.get(
        f"/competitions/admin/cohorts/{cohort.id}/leaderboard",
        headers=_headers(ops),
    )
    assert lb_before.status_code == http_status.HTTP_200_OK
    lb_before_by_team = {row["team_id"]: row for row in lb_before.json()}
    assert lb_before_by_team[str(teams[0].id)]["tournament_points"] == 25.0
    assert lb_before_by_team[str(teams[0].id)]["score"] == 25.0
    assert lb_before_by_team[str(teams[0].id)]["tournament_breakdown"][0]["rank"] == 1
    assert lb_before_by_team[str(teams[1].id)]["tournament_points"] == 10.0

    bd_before = await client.get(
        f"/competitions/admin/cohorts/{cohort.id}/teams/{teams[0].id}/score-breakdown",
        headers=_headers(ops),
    )
    assert bd_before.status_code == http_status.HTTP_200_OK
    bd_json = bd_before.json()
    assert bd_json["tournament_points"] == 25.0
    assert bd_json["final_score"] == 25.0
    assert bd_json["tournament_breakdown"][0]["tournament_name"] == "Cohort A League"

    # Apply tournament rankings to Rubric -> transfers into ops_score with zero double-counting!
    apply_resp = await client.post(
        f"/competitions/admin/tournaments/{tid}/apply-rubric",
        headers=_headers(ops),
    )
    assert apply_resp.status_code == http_status.HTTP_200_OK
    assert apply_resp.json()["updated_teams"] == 4
    assert apply_resp.json()["scores_applied"][str(teams[0].id)] == 25.0

    lb_resp = await client.get(
        f"/competitions/admin/cohorts/{cohort.id}/leaderboard",
        headers=_headers(ops),
    )
    assert lb_resp.status_code == http_status.HTTP_200_OK
    lb_by_team = {row["team_id"]: row for row in lb_resp.json()}
    assert lb_by_team[str(teams[0].id)]["ops_score"] == 25.0
    assert lb_by_team[str(teams[0].id)]["tournament_points"] == 0.0
    assert lb_by_team[str(teams[0].id)]["score"] == 25.0
    assert lb_by_team[str(teams[1].id)]["ops_score"] == 10.0
    assert lb_by_team[str(teams[1].id)]["tournament_points"] == 0.0
    assert lb_by_team[str(teams[1].id)]["score"] == 10.0


@pytest.mark.asyncio
async def test_league_team_exclusion_persists_omits_rounds_standings_and_bonus(db, client):
    ops = await _make_user(db, role="operations", name="Exclusion Ops")
    _, cohort, teams = await _make_cohort_with_teams(
        db, ["Alpha", "Beta", "Gamma", "Excluded Team"]
    )
    await db.commit()

    # Create League tournament with default rank bonus configured
    create_resp = await client.post(
        f"/competitions/admin/cohorts/{cohort.id}/tournaments",
        headers=_headers(ops),
        json={
            "name": "Filtered League",
            "format": "league",
            "match_duration_seconds": 300,
            "sets_per_match": 1,
            "points_win": 3,
            "points_draw": 1,
            "points_loss": 0,
            "rank_points_config": {"1": 25, "2": 20, "3": 15, "default": 5},
        },
    )
    assert create_resp.status_code == http_status.HTTP_201_CREATED
    tid = create_resp.json()["tournament"]["id"]
    included_ids = [str(teams[0].id), str(teams[1].id), str(teams[2].id)]
    excluded_id = str(teams[3].id)

    # Generate rounds passing only 3 teams -> persists excluded_team_ids & omits Excluded Team
    gen_resp = await client.post(
        f"/competitions/admin/tournaments/{tid}/generate-rounds",
        headers=_headers(ops),
        json={"num_rounds": 1, "team_ids": included_ids},
    )
    assert gen_resp.status_code == http_status.HTTP_200_OK
    detail = gen_resp.json()
    assert detail["tournament"]["excluded_team_ids"] == [excluded_id]
    assert len(detail["matches"]) == 1  # 3 teams -> 1 match + 1 bye in a single round
    for m in detail["matches"]:
        assert m["team_a_id"] != excluded_id
        assert m["team_b_id"] != excluded_id

    standings_ids = {row["team_id"] for row in detail["standings"]}
    assert standings_ids == set(included_ids)
    assert excluded_id not in standings_ids

    # Complete the match so tournament rank points become active
    m0 = detail["matches"][0]
    await client.patch(
        f"/competitions/admin/tournaments/{tid}/matches/{m0['id']}",
        headers=_headers(ops),
        json={"status": "completed", "score_a": 3, "score_b": 1},
    )

    # Excluded team receives NO default tournament rank bonus points on the leaderboard
    lb_resp = await client.get(
        f"/competitions/admin/cohorts/{cohort.id}/leaderboard",
        headers=_headers(ops),
    )
    assert lb_resp.status_code == http_status.HTTP_200_OK
    lb_by_team = {row["team_id"]: row for row in lb_resp.json()}
    assert lb_by_team[m0["team_a_id"]]["tournament_points"] == 25.0
    assert lb_by_team[excluded_id]["tournament_points"] == 0.0
    assert lb_by_team[excluded_id]["score"] is None

    # Updating excluded_team_ids via PATCH removes another team from future empty team_ids generation
    patch_resp = await client.patch(
        f"/competitions/admin/tournaments/{tid}",
        headers=_headers(ops),
        json={"excluded_team_ids": [str(teams[2].id), excluded_id]},
    )
    assert patch_resp.status_code == http_status.HTTP_200_OK
    patched = patch_resp.json()
    assert set(patched["tournament"]["excluded_team_ids"]) == {str(teams[2].id), excluded_id}

    gen2_resp = await client.post(
        f"/competitions/admin/tournaments/{tid}/generate-rounds",
        headers=_headers(ops),
        json={"num_rounds": 1},
    )
    assert gen2_resp.status_code == http_status.HTTP_200_OK
    r2_matches = [m for m in gen2_resp.json()["matches"] if m["round_number"] == 2]
    assert len(r2_matches) == 1
    assert {r2_matches[0]["team_a_id"], r2_matches[0]["team_b_id"]} == {str(teams[0].id), str(teams[1].id)}


@pytest.mark.asyncio
async def test_multi_set_league_match_flow_tiebreaker_and_standings(db, client):
    ops = await _make_user(db, role="operations", name="MultiSet Ops")
    judge = await _make_user(db, role="judge", name="MultiSet Judge")
    _, cohort, teams = await _make_cohort_with_teams(db, ["Team Alpha", "Team Beta"])
    db.add(CompetitionJudge(id=uuid.uuid4(), cohort_id=cohort.id, user_id=judge.id))
    await db.commit()

    # Default multi-set config: 2 sets per match, 120s per set, 60s tie-breaker
    create_resp = await client.post(
        f"/competitions/admin/cohorts/{cohort.id}/tournaments",
        headers=_headers(ops),
        json={"name": "Multi-Set League", "format": "league"},
    )
    assert create_resp.status_code == http_status.HTTP_201_CREATED
    t_meta = create_resp.json()["tournament"]
    tid = t_meta["id"]
    assert t_meta["sets_per_match"] == 2
    assert t_meta["match_duration_seconds"] == 120
    assert t_meta["tiebreaker_duration_seconds"] == 60

    gen_resp = await client.post(
        f"/competitions/admin/tournaments/{tid}/generate-rounds",
        headers=_headers(ops),
        json={"num_rounds": 1},
    )
    assert gen_resp.status_code == http_status.HTTP_200_OK
    match = gen_resp.json()["matches"][0]
    assert match["current_set"] == 1
    assert match["duration_seconds"] == 120
    assert len(match["sets_data"]) == 2
    assert match["sets_data"][0]["score_a"] == 0
    assert match["sets_data"][1]["score_a"] == 0

    mid = match["id"]
    # Set 1: start -> Team A 2 goals, Team B 1 goal -> end-set
    await client.post(f"/competitions/judge/tournaments/{tid}/matches/{mid}/start", headers=_headers(judge))
    await client.post(f"/competitions/judge/tournaments/{tid}/matches/{mid}/goal", headers=_headers(judge), json={"side": "a"})
    await client.post(f"/competitions/judge/tournaments/{tid}/matches/{mid}/goal", headers=_headers(judge), json={"side": "a"})
    r_g3 = await client.post(f"/competitions/judge/tournaments/{tid}/matches/{mid}/goal", headers=_headers(judge), json={"side": "b"})
    m_after_g3 = r_g3.json()["matches"][0]
    assert all(g["set_number"] == 1 for g in m_after_g3["goals"])
    assert m_after_g3["sets_data"][0]["score_a"] == 2
    assert m_after_g3["sets_data"][0]["score_b"] == 1

    r_s1 = await client.post(f"/competitions/judge/tournaments/{tid}/matches/{mid}/end-set", headers=_headers(judge), json={})
    assert r_s1.status_code == http_status.HTTP_200_OK
    m_s1 = r_s1.json()["matches"][0]
    assert m_s1["status"] == "paused"
    assert m_s1["current_set"] == 2
    assert m_s1["duration_seconds"] == 120
    assert m_s1["remaining_seconds"] == 120
    assert m_s1["score_a"] == 1
    assert m_s1["score_b"] == 0

    # Set 2: Team B scores 1 -> end-set -> sets tied 1-1 -> spawns 60s Tie-Breaker Set 3
    await client.post(f"/competitions/judge/tournaments/{tid}/matches/{mid}/start", headers=_headers(judge))
    await client.post(f"/competitions/judge/tournaments/{tid}/matches/{mid}/goal", headers=_headers(judge), json={"side": "b"})
    r_s2 = await client.post(f"/competitions/judge/tournaments/{tid}/matches/{mid}/end-set", headers=_headers(judge), json={})
    assert r_s2.status_code == http_status.HTTP_200_OK
    m_s2 = r_s2.json()["matches"][0]
    assert m_s2["status"] == "paused"
    assert m_s2["current_set"] == 3
    assert m_s2["duration_seconds"] == 60
    assert m_s2["remaining_seconds"] == 60
    assert len(m_s2["sets_data"]) == 3
    assert m_s2["sets_data"][2]["is_tiebreaker"] is True

    # Tied Tie-Breaker rejects end-set without extra time or winner pick
    r_tb_tied = await client.post(f"/competitions/judge/tournaments/{tid}/matches/{mid}/end-set", headers=_headers(judge), json={})
    assert r_tb_tied.status_code == http_status.HTTP_400_BAD_REQUEST

    # Judge adds extra time on Tie-Breaker OR picks winner -> pick Team A directly
    r_et = await client.post(
        f"/competitions/judge/tournaments/{tid}/matches/{mid}/extra-time",
        headers=_headers(judge),
        json={"extra_seconds": 60},
    )
    assert r_et.status_code == http_status.HTTP_200_OK
    assert r_et.json()["matches"][0]["duration_seconds"] == 120

    r_tb_win = await client.post(
        f"/competitions/judge/tournaments/{tid}/matches/{mid}/end-set",
        headers=_headers(judge),
        json={"winner_team_id": match["team_a_id"]},
    )
    assert r_tb_win.status_code == http_status.HTTP_200_OK
    done_m = r_tb_win.json()["matches"][0]
    assert done_m["status"] == "completed"
    assert done_m["winner_team_id"] == match["team_a_id"]
    assert done_m["score_a"] == 2
    assert done_m["score_b"] == 1

    standings = r_tb_win.json()["standings"]
    winner_row = next(s for s in standings if s["team_id"] == match["team_a_id"])
    loser_row = next(s for s in standings if s["team_id"] == match["team_b_id"])
    assert winner_row["sets_won"] == 2
    assert winner_row["sets_lost"] == 1
    assert winner_row["set_diff"] == 1
    assert winner_row["goals_for"] == 2
    assert winner_row["goals_against"] == 2
    assert winner_row["goal_diff"] == 0
    assert winner_row["won"] == 1
    assert loser_row["sets_won"] == 1
    assert loser_row["sets_lost"] == 2


@pytest.mark.asyncio
async def test_ops_per_set_edit_and_cup_multi_set_advancement(db, client):
    ops = await _make_user(db, role="operations", name="SetEdit Ops")
    _, cohort, teams = await _make_cohort_with_teams(db, ["T1", "T2", "T3", "T4"])
    await db.commit()

    create_resp = await client.post(
        f"/competitions/admin/cohorts/{cohort.id}/tournaments",
        headers=_headers(ops),
        json={"name": "Multi-Set Cup", "format": "cup"},
    )
    assert create_resp.status_code == http_status.HTTP_201_CREATED
    tid = create_resp.json()["tournament"]["id"]

    gen_resp = await client.post(
        f"/competitions/admin/tournaments/{tid}/generate-cup",
        headers=_headers(ops),
        json={"team_ids": [str(t.id) for t in teams], "include_third_place": False, "shuffle_teams": False},
    )
    assert gen_resp.status_code == http_status.HTTP_200_OK
    matches = gen_resp.json()["matches"]
    sf1 = next(m for m in matches if m["round_number"] == 1 and m["match_order"] == 0)
    sf2 = next(m for m in matches if m["round_number"] == 1 and m["match_order"] == 1)
    final_m = next(m for m in matches if m["round_number"] == 2)

    # Ops edits SF1 per-set results without affecting SF2
    edit_resp = await client.patch(
        f"/competitions/admin/tournaments/{tid}/matches/{sf1['id']}",
        headers=_headers(ops),
        json={
            "status": "completed",
            "sets_data": [
                {"set_number": 1, "is_tiebreaker": False, "score_a": 3, "score_b": 0, "winner_side": "a", "status": "completed"},
                {"set_number": 2, "is_tiebreaker": False, "score_a": 1, "score_b": 2, "winner_side": "b", "status": "completed"},
                {"set_number": 3, "is_tiebreaker": True, "score_a": 2, "score_b": 1, "winner_side": "a", "status": "completed"},
            ],
        },
    )
    assert edit_resp.status_code == http_status.HTTP_200_OK
    updated_matches = edit_resp.json()["matches"]
    edited_sf1 = next(m for m in updated_matches if m["id"] == sf1["id"])
    untouched_sf2 = next(m for m in updated_matches if m["id"] == sf2["id"])
    updated_final = next(m for m in updated_matches if m["id"] == final_m["id"])

    assert edited_sf1["score_a"] == 2
    assert edited_sf1["score_b"] == 1
    assert edited_sf1["winner_team_id"] == sf1["team_a_id"]
    assert updated_final["team_a_id"] == sf1["team_a_id"]
    assert untouched_sf2["status"] == "scheduled"
    assert untouched_sf2["score_a"] == 0
