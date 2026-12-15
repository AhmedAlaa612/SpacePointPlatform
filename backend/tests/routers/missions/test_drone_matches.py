"""End-to-end API tests for Kahoot-style live Drone Soccer cohort matches."""

import uuid
from datetime import date

import pytest

from app.core.security import create_access_token
from app.models.missions.mission import Mission, MissionAttempt, MissionVariant
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.sessions.registration import Registration
from app.models.spine.contact import Contact
from app.models.user import User


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role_values)}"}


async def _staff(db) -> User:
    u = User(
        id=uuid.uuid4(),
        full_name="Ops Host",
        email=f"ops-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",
        roles=["operations"],
        status="active",
    )
    db.add(u)
    await db.flush()
    return u


async def _student(db, *, cohort_id: uuid.UUID | None = None, name: str = "Pilot") -> User:
    contact = Contact(id=uuid.uuid4(), full_name=name, contact_roles=["student"])
    db.add(contact)
    await db.flush()
    u = User(
        id=uuid.uuid4(),
        full_name=name,
        email=f"pilot-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",
        roles=["student"],
        status="active",
        contact_id=contact.id,
    )
    db.add(u)
    await db.flush()
    if cohort_id is not None:
        db.add(
            Registration(
                id=uuid.uuid4(),
                contact_id=contact.id,
                cohort_id=cohort_id,
                status="registered",
                ticket_token=uuid.uuid4().hex,
                registered_via="desk",
                payment_status="waived",
            )
        )
        await db.flush()
    return u


async def _cohort(db) -> Cohort:
    program = Program(
        id=uuid.uuid4(),
        code=f"DSM-{uuid.uuid4().hex[:6]}",
        name="Drone Soccer Program",
        program_type="workshop",
        pricing_model="free",
        active=True,
    )
    db.add(program)
    await db.flush()
    cohort = Cohort(
        id=uuid.uuid4(),
        program_id=program.id,
        name="Soccer Cohort",
        status="running",
        starts_on=date(2026, 9, 1),
        ends_on=date(2026, 9, 5),
    )
    db.add(cohort)
    await db.flush()
    return cohort


@pytest.mark.asyncio
async def test_drone_soccer_match_lifecycle_and_flight_log(db, client):
    staff = await _staff(db)
    cohort = await _cohort(db)
    s1 = await _student(db, cohort_id=cohort.id, name="Striker A")
    s2 = await _student(db, cohort_id=cohort.id, name="Keeper B")
    outsider = await _student(db, cohort_id=None, name="Outsider")

    # Student 1 opens a Drone Bench attempt so ending the live match logs soccer_mp on it
    mission = Mission(
        id=uuid.uuid4(),
        title="Drone Bench Live",
        slug=f"db-live-{uuid.uuid4().hex[:6]}",
        summary="Live soccer test",
        description="Live match test mission.",
        kind="drone",
        track="embedded",
        status="published",
        access_mode="open",
        team_policy="either",
        authored_by=staff.id,
    )
    db.add(mission)
    await db.flush()
    variant = MissionVariant(
        id=uuid.uuid4(),
        mission_id=mission.id,
        label="Standard",
        points=300,
        position=1,
        config={},
    )
    db.add(variant)
    await db.flush()
    attempt = MissionAttempt(
        id=uuid.uuid4(),
        mission_id=mission.id,
        variant_id=variant.id,
        user_id=s1.id,
        cohort_id=cohort.id,
        status="in_progress",
    )
    db.add(attempt)
    await db.commit()
    attempt_id = str(attempt.id)

    # 1. Instructor opens cohort live match
    create_res = await client.post(
        "/missions/drone/matches",
        headers=_headers(staff),
        json={"cohort_id": str(cohort.id), "mode": "individual_pickup", "duration_s": 120},
    )
    assert create_res.status_code == 201, create_res.text
    match = create_res.json()
    join_code = match["join_code"]
    match_id = match["id"]
    assert len(join_code) == 6
    assert match["status"] == "lobby"
    assert match["handling"] == "easy"
    assert match["sensitivity"] == 1.0

    # 2. Outsider cannot lookup/join
    out_res = await client.get(f"/missions/drone/matches/code/{join_code}", headers=_headers(outsider))
    assert out_res.status_code == 403

    # 3. Students join by code
    lookup = await client.get(f"/missions/drone/matches/code/{join_code}", headers=_headers(s1))
    assert lookup.status_code == 200
    j1 = await client.post(
        f"/missions/drone/matches/{match_id}/join",
        headers=_headers(s1),
        json={"side": "A", "role": "S", "callsign": "Falcon-1"},
    )
    assert j1.status_code == 200
    j2 = await client.post(
        f"/missions/drone/matches/{match_id}/join",
        headers=_headers(s2),
        json={"side": "B", "role": "D", "callsign": "Shield-2"},
    )
    assert j2.status_code == 200
    assert len(j2.json()["players"]) == 2

    # Leave removes only the leaving pilot, then rejoin restores them on the chosen side
    lv = await client.post(f"/missions/drone/matches/{match_id}/leave", headers=_headers(s2))
    assert lv.status_code == 200
    assert [p["callsign"] for p in lv.json()["players"]] == ["Falcon-1"]
    rj = await client.post(
        f"/missions/drone/matches/{match_id}/join",
        headers=_headers(s2),
        json={"side": "B", "role": "D", "callsign": "Shield-2"},
    )
    assert rj.status_code == 200
    assert len(rj.json()["players"]) == 2

    # 4. Instructor starts match -> live
    start_res = await client.post(f"/missions/drone/matches/{match_id}/start", headers=_headers(staff))
    assert start_res.status_code == 200
    assert start_res.json()["status"] == "live"

    # 5. Scoring updates scoreboard + player goals
    g1 = await client.post(
        f"/missions/drone/matches/{match_id}/goal",
        headers=_headers(s1),
        json={"side": "A"},
    )
    assert g1.status_code == 200
    assert g1.json()["score_a"] == 1
    assert g1.json()["score_b"] == 0

    # 6. Ending match persists soccer_mp flight log and marks flight_lab.soccer_mp True
    end_res = await client.post(f"/missions/drone/matches/{match_id}/end", headers=_headers(staff))
    assert end_res.status_code == 200
    assert end_res.json()["status"] == "over"

    run_state = await client.get(f"/missions/drone/attempts/{attempt_id}", headers=_headers(s1))
    assert run_state.status_code == 200
    body = run_state.json()
    assert body["substeps_done"]["flight_lab"]["soccer_mp"] is True
    assert any(log["mission_id_key"] == "soccer_mp" and log["score"] == 1 for log in body["flight_logs"])

    # Staff overview endpoint returns cohorts and matches
    staff_ov = await client.get("/missions/drone/matches/overview", headers=_headers(staff))
    assert staff_ov.status_code == 200
    staff_ov_data = staff_ov.json()
    assert any(c["id"] == str(cohort.id) for c in staff_ov_data["cohorts"])
    assert any(m["id"] == match_id for m in staff_ov_data["matches"])


@pytest.mark.asyncio
async def test_student_pickup_match_limits_goal_auth_and_standings(db, client):
    cohort = await _cohort(db)
    s1 = await _student(db, cohort_id=cohort.id, name="Ace One")
    s2 = await _student(db, cohort_id=cohort.id, name="Ace Two")
    s3 = await _student(db, cohort_id=cohort.id, name="Extra Pilot")
    await db.commit()

    # 1. Student creates a 1v1 individual_pickup match
    create_res = await client.post(
        "/missions/drone/matches",
        headers=_headers(s1),
        json={
            "cohort_id": str(cohort.id),
            "mode": "individual_pickup",
            "duration_s": 120,
            "max_per_side": 1,
            "title": "1v1 Duel",
            "handling": "hard",
            "sensitivity": 1.25,
        },
    )
    assert create_res.status_code == 201, create_res.text
    created = create_res.json()
    match_id = created["id"]
    assert created["can_manage"] is True
    assert created["max_per_side"] == 1
    assert created["title"] == "1v1 Duel"
    assert created["handling"] == "hard"
    assert created["sensitivity"] == 1.25

    # Student cannot create a second active pickup match simultaneously in the same cohort
    dup_res = await client.post(
        "/missions/drone/matches",
        headers=_headers(s1),
        json={
            "cohort_id": str(cohort.id),
            "mode": "individual_pickup",
            "duration_s": 120,
            "max_per_side": 1,
        },
    )
    assert dup_res.status_code == 409

    # 2. Team capacity limit (max_per_side=1) is enforced
    j1 = await client.post(
        f"/missions/drone/matches/{match_id}/join",
        headers=_headers(s1),
        json={"side": "A", "role": "S", "callsign": "Ace One"},
    )
    assert j1.status_code == 200

    j3_full = await client.post(
        f"/missions/drone/matches/{match_id}/join",
        headers=_headers(s3),
        json={"side": "A", "role": "D", "callsign": "Extra Pilot"},
    )
    assert j3_full.status_code == 409

    j2 = await client.post(
        f"/missions/drone/matches/{match_id}/join",
        headers=_headers(s2),
        json={"side": "B", "role": "S", "callsign": "Ace Two"},
    )
    assert j2.status_code == 200

    # Overview lists cohort and active match for student
    ov = await client.get("/missions/drone/matches/overview", headers=_headers(s1))
    assert ov.status_code == 200
    ov_data = ov.json()
    assert any(c["id"] == str(cohort.id) for c in ov_data["cohorts"])
    assert any(m["id"] == match_id for m in ov_data["matches"])

    # 3. Match creator starts match; only striker on matching side can score
    st = await client.post(f"/missions/drone/matches/{match_id}/start", headers=_headers(s1))
    assert st.status_code == 200
    assert st.json()["status"] == "live"

    wrong_side = await client.post(
        f"/missions/drone/matches/{match_id}/goal",
        headers=_headers(s2),
        json={"side": "A"},
    )
    assert wrong_side.status_code == 403

    outsider_goal = await client.post(
        f"/missions/drone/matches/{match_id}/goal",
        headers=_headers(s3),
        json={"side": "A"},
    )
    assert outsider_goal.status_code in (403, 404)

    for _ in range(2):
        res_a = await client.post(
            f"/missions/drone/matches/{match_id}/goal",
            headers=_headers(s1),
            json={"side": "A"},
        )
        assert res_a.status_code == 200
    res_b = await client.post(
        f"/missions/drone/matches/{match_id}/goal",
        headers=_headers(s2),
        json={"side": "B"},
    )
    assert res_b.status_code == 200

    # 4. Student cannot end match early while clock is still running
    early_end = await client.post(f"/missions/drone/matches/{match_id}/end", headers=_headers(s1))
    assert early_end.status_code == 403

    # 5. Opponent leaves live match -> departed_sides=['B'], timer stays live; rejoin continues game
    lv_live = await client.post(f"/missions/drone/matches/{match_id}/leave", headers=_headers(s2))
    assert lv_live.status_code == 200
    assert lv_live.json()["status"] == "live"
    assert lv_live.json()["departed_sides"] == ["B"]
    assert [p["user_id"] for p in lv_live.json()["players"]] == [str(s1.id)]

    rejoin_live = await client.post(
        f"/missions/drone/matches/{match_id}/join",
        headers=_headers(s2),
        json={"side": "B", "role": "S", "callsign": "Ace Two"},
    )
    assert rejoin_live.status_code == 200
    assert rejoin_live.json()["departed_sides"] == []
    assert len(rejoin_live.json()["players"]) == 2

    cannot_claim = await client.post(
        f"/missions/drone/matches/{match_id}/resolve",
        headers=_headers(s1),
        json={"action": "claim_win"},
    )
    assert cannot_claim.status_code == 409

    # 6. Opponent leaves again -> remaining player claims forfeit win -> standings reflect 2-1 win for Ace One
    await client.post(f"/missions/drone/matches/{match_id}/leave", headers=_headers(s2))
    claim_res = await client.post(
        f"/missions/drone/matches/{match_id}/resolve",
        headers=_headers(s1),
        json={"action": "claim_win"},
    )
    assert claim_res.status_code == 200
    assert claim_res.json()["status"] == "over"

    stand_res = await client.get(
        f"/missions/drone/matches/cohort/{cohort.id}/standings",
        headers=_headers(s1),
    )
    assert stand_res.status_code == 200
    rows = stand_res.json()["standings"]
    assert len(rows) == 2
    assert rows[0]["callsign"] == "Ace One"
    assert rows[0]["rank"] == 1
    assert rows[0]["wins"] == 1
    assert rows[0]["goals_for"] == 2
    assert rows[0]["goals_against"] == 1
    assert rows[0]["points"] == 3
    assert rows[1]["callsign"] == "Ace Two"
    assert rows[1]["rank"] == 2
    assert rows[1]["losses"] == 1
    assert rows[1]["points"] == 0


@pytest.mark.asyncio
async def test_opponent_leave_cancel_empty_lobby_and_no_solo_win_farm(db, client):
    cohort = await _cohort(db)
    s1 = await _student(db, cohort_id=cohort.id, name="Pilot One")
    s2 = await _student(db, cohort_id=cohort.id, name="Pilot Two")
    await db.commit()

    # 1. Empty pickup lobby auto-cancels when the last player leaves, unblocking creation of a new room
    c1 = await client.post(
        "/missions/drone/matches",
        headers=_headers(s1),
        json={"cohort_id": str(cohort.id), "mode": "individual_pickup", "duration_s": 120, "max_per_side": 1},
    )
    assert c1.status_code == 201
    m1_id = c1.json()["id"]
    await client.post(
        f"/missions/drone/matches/{m1_id}/join",
        headers=_headers(s1),
        json={"side": "A", "role": "S", "callsign": "Pilot One"},
    )
    lv1 = await client.post(f"/missions/drone/matches/{m1_id}/leave", headers=_headers(s1))
    assert lv1.status_code == 200
    assert lv1.json()["status"] == "cancelled"

    # 2. Solo 1v0 live match cannot be farmed via claim_win
    c2 = await client.post(
        "/missions/drone/matches",
        headers=_headers(s1),
        json={"cohort_id": str(cohort.id), "mode": "individual_pickup", "duration_s": 120, "max_per_side": 1},
    )
    assert c2.status_code == 201
    m2_id = c2.json()["id"]
    await client.post(
        f"/missions/drone/matches/{m2_id}/join",
        headers=_headers(s1),
        json={"side": "A", "role": "S", "callsign": "Pilot One"},
    )
    await client.post(f"/missions/drone/matches/{m2_id}/start", headers=_headers(s1))
    farm_res = await client.post(
        f"/missions/drone/matches/{m2_id}/resolve",
        headers=_headers(s1),
        json={"action": "claim_win"},
    )
    assert farm_res.status_code == 409

    # 3. Opponent joins, leaves, and remaining player chooses cancel -> cancelled and excluded from standings
    await client.post(
        f"/missions/drone/matches/{m2_id}/join",
        headers=_headers(s2),
        json={"side": "B", "role": "S", "callsign": "Pilot Two"},
    )
    lv2 = await client.post(f"/missions/drone/matches/{m2_id}/leave", headers=_headers(s2))
    assert lv2.status_code == 200
    assert lv2.json()["departed_sides"] == ["B"]

    cancel_res = await client.post(
        f"/missions/drone/matches/{m2_id}/resolve",
        headers=_headers(s1),
        json={"action": "cancel"},
    )
    assert cancel_res.status_code == 200
    assert cancel_res.json()["status"] == "cancelled"

    stand_res = await client.get(
        f"/missions/drone/matches/cohort/{cohort.id}/standings",
        headers=_headers(s1),
    )
    assert stand_res.status_code == 200
    assert stand_res.json()["completed_matches"] == 0
    assert stand_res.json()["standings"] == []
