"""End-to-end API tests for Drone Bench (`kind = "drone"`) missions."""

import uuid
from datetime import date

import pytest

from app.core.security import create_access_token
from app.models.lms.program import LmsProgram, LmsProgramItem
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
        full_name="Ops Lead",
        email=f"ops-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",
        roles=["operations"],
        status="active",
    )
    db.add(u)
    await db.flush()
    return u


async def _student(db, *, cohort_id: uuid.UUID | None = None, name: str = "Pilot Sara") -> User:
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
        code=f"DR-{uuid.uuid4().hex[:6]}",
        name="Drone Program",
        program_type="workshop",
        pricing_model="free",
        active=True,
    )
    db.add(program)
    await db.flush()
    cohort = Cohort(
        id=uuid.uuid4(),
        program_id=program.id,
        name="Drone Cohort",
        status="running",
        starts_on=date(2026, 9, 1),
        ends_on=date(2026, 9, 5),
    )
    db.add(cohort)
    await db.flush()
    return cohort


async def _create_drone_mission(db, *, creator_id: uuid.UUID) -> tuple[Mission, MissionVariant]:
    mission = Mission(
        id=uuid.uuid4(),
        title="SpacePoint Drone Bench",
        slug=f"drone-bench-{uuid.uuid4().hex[:6]}",
        summary="Build, wire, program, and fly quadcopters.",
        description="Full Drone Bench mission.",
        kind="drone",
        track="embedded",
        status="published",
        access_mode="open",
        team_policy="either",
        authored_by=creator_id,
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
    return mission, variant


@pytest.mark.asyncio
async def test_drone_full_progression_aio_and_detail(db, client):
    staff = await _staff(db)
    cohort = await _cohort(db)
    student = await _student(db, cohort_id=cohort.id)
    mission, variant = await _create_drone_mission(db, creator_id=staff.id)
    await db.commit()

    # Briefing & Start attempt
    b_res = await client.get(f"/missions/drone/briefing/{mission.id}", headers=_headers(student))
    assert b_res.status_code == 200
    assert b_res.json()["points"] == 300

    start_res = await client.post(
        f"/missions/{mission.id}/attempts",
        json={"variant_id": str(variant.id)},
        headers=_headers(student),
    )
    assert start_res.status_code == 201
    attempt_id = start_res.json()["id"]

    # Initial GET creates DroneBenchRun
    st_res = await client.get(f"/missions/drone/attempts/{attempt_id}", headers=_headers(student))
    assert st_res.status_code == 200
    data = st_res.json()
    assert data["active_kit"] == "aio"
    assert data["active_step"] == "basics"
    assert data["confirmed_steps"] == []

    # Cannot confirm basics before completing required basics substeps
    bad_confirm = await client.post(
        f"/missions/drone/attempts/{attempt_id}/steps/basics/confirm",
        headers=_headers(student),
    )
    assert bad_confirm.status_code == 400

    # Complete all 6 step state dictionaries for AIO
    full_state = {
        "basics": {
            "completed": {
                "components": True,
                "gotchas": True,
                "flight_theory": True,
                "kits": True,
            },
            "quiz": {},
        },
        "elec": {
            "completed": {
                "id": True,
                "harness": True,
                "check": True,
                "power": True,
                "cam": True,
                "test": True,
                "fault": True,
            }
        },
        "mech": {"aio": {"completed": {}, "pre_ok": True}},
        "soft": {
            "passed": {f"aio_f0{i}": True for i in range(1, 10)},
        },
        "verified": {
            "mechanical": {
                "aio": {
                    "inspect": True,
                    "gear": True,
                    "motors": True,
                    "arms": True,
                    "aio": True,
                    "plugs": True,
                    "cam": True,
                    "bat": True,
                    "xt": True,
                    "props": True,
                    "preflight": True,
                }
            },
            "software": {
                "aio": {
                    **{f"f0{i}": True for i in range(1, 10)},
                    "setup_io": True,
                }
            },
        },
    }

    patch_res = await client.patch(
        f"/missions/drone/attempts/{attempt_id}",
        json={"state": full_state, "pcb_waived": True, "points_earned": 450},
        headers=_headers(student),
    )
    assert patch_res.status_code == 200
    patched = patch_res.json()
    assert patched["pcb_waived"] is True
    assert patched["steps_valid"]["basics"] is True
    assert patched["steps_valid"]["electrical"] is True
    assert patched["steps_valid"]["pcb"] is True
    assert patched["steps_valid"]["mechanical"] is True
    assert patched["steps_valid"]["software"] is True
    assert patched["steps_valid"]["flight_lab"] is False

    # Confirm steps in order
    for step_key in ("basics", "electrical", "pcb", "mechanical", "software"):
        c_res = await client.post(
            f"/missions/drone/attempts/{attempt_id}/steps/{step_key}/confirm",
            headers=_headers(student),
        )
        assert c_res.status_code == 200

    # Log required Flight Lab sorties
    required_sorties = ("hover", "gates", "land", "step", "endure", "fault", "soccer", "soccer_ai")
    for sortie in required_sorties:
        f_res = await client.post(
            f"/missions/drone/attempts/{attempt_id}/flights",
            json={
                "mission_id_key": sortie,
                "kit": "aio",
                "passed": True,
                "score": 100,
                "duration_s": 24.5,
                "metrics": {"summary": f"{sortie} ok"},
                "telemetry_summary": [{"t": 0.0, "y": 1.0}, {"t": 10.0, "y": 1.0}],
            },
            headers=_headers(student),
        )
        assert f_res.status_code == 201

    c_flab = await client.post(
        f"/missions/drone/attempts/{attempt_id}/steps/flight_lab/confirm",
        headers=_headers(student),
    )
    assert c_flab.status_code == 200
    assert c_flab.json()["steps_valid"]["flight_lab"] is True

    # Complete mission
    comp_res = await client.post(
        f"/missions/drone/attempts/{attempt_id}/complete",
        headers=_headers(student),
    )
    assert comp_res.status_code == 200
    comp = comp_res.json()
    assert comp["attempt_status"] == "passed"
    assert len(comp["flight_logs"]) == 8

    # Instructor detail inspection endpoint works
    det_res = await client.get(
        f"/missions/instructor/attempts/{attempt_id}/drone-detail",
        headers=_headers(staff),
    )
    assert det_res.status_code == 200
    assert det_res.json()["attempt_status"] == "passed"
    assert len(det_res.json()["flight_logs"]) == 8


@pytest.mark.asyncio
async def test_drone_gating_and_analytics_integration(db, client):
    staff = await _staff(db)
    cohort = await _cohort(db)
    student = await _student(db, cohort_id=cohort.id)
    mission, variant = await _create_drone_mission(db, creator_id=staff.id)
    lms_prog = LmsProgram(id=uuid.uuid4(), program_id=cohort.program_id, name="Drone Checklist")
    db.add(lms_prog)
    await db.flush()
    db.add(
        LmsProgramItem(
            id=uuid.uuid4(),
            owner_type="program",
            owner_id=lms_prog.id,
            position=1,
            item_type="mission_run",
            title="Drone Bench Mission",
            mission_id=mission.id,
            scope="individual",
        )
    )
    await db.commit()

    # Configure per-cohort gate on electrical
    g_res = await client.put(
        f"/missions/instructor/cohorts/{cohort.id}/missions/{mission.id}/gates/electrical",
        json={"is_unlocked": False},
        headers=_headers(staff),
    )
    assert g_res.status_code in (200, 204)

    attempt = MissionAttempt(
        id=uuid.uuid4(),
        mission_id=mission.id,
        variant_id=variant.id,
        user_id=student.id,
        cohort_id=cohort.id,
        attempt_no=1,
        status="in_progress",
    )
    db.add(attempt)
    await db.commit()

    # Check step_gates reflects locked electrical
    st_res = await client.get(f"/missions/drone/attempts/{attempt.id}", headers=_headers(student))
    assert st_res.status_code == 200
    assert st_res.json()["step_gates"]["electrical"] is False

    # Analytics endpoint shows Drone step/sub-step breakdown
    an_res = await client.get(
        f"/competitions/admin/cohorts/{cohort.id}/team-analytics",
        headers=_headers(staff),
    )
    assert an_res.status_code == 200
    missions = an_res.json()["missions"]
    assert any(m["mission_id"] == str(mission.id) and m["mission_kind"] == "drone" for m in missions)


@pytest.mark.asyncio
async def test_br_kit_f07_and_flights_state_preservation(db, client):
    staff = await _staff(db)
    cohort = await _cohort(db)
    student = await _student(db, cohort_id=cohort.id)
    mission, variant = await _create_drone_mission(db, creator_id=staff.id)

    attempt = MissionAttempt(
        id=uuid.uuid4(),
        mission_id=mission.id,
        variant_id=variant.id,
        user_id=student.id,
        cohort_id=cohort.id,
        attempt_no=1,
        status="in_progress",
    )
    db.add(attempt)
    await db.commit()
    attempt_id = str(attempt.id)

    # Open run on br kit
    init_res = await client.get(f"/missions/drone/attempts/{attempt_id}", headers=_headers(student))
    assert init_res.status_code == 200

    sw_state = {
        "kit": "br",
        "phase": "software",
        "diy": {
            "aio": {"completed": {}, "faults": {}, "done": {}},
            "bl": {"completed": {}, "faults": {}, "done": {}},
            "br": {"completed": {}, "faults": {}, "done": {}},
        },
        "pcb": {"completed": {}, "rules": {}},
        "mech": {"br": {}},
        "soft": {
            "passed": {f"br_{k}": True for k in ["f00", "f01", "f02", "f03", "f04", "f05", "f06", "f08", "f09"]},
            "cfg": {"arm": 1, "fs": 1, "pid": 1, "modes": 1},
        },
        "flight": {},
    }
    p_res = await client.patch(
        f"/missions/drone/attempts/{attempt_id}",
        json={"active_kit": "br", "active_step": "software", "state": sw_state, "points_earned": 100},
        headers=_headers(student),
    )
    assert p_res.status_code == 200
    body = p_res.json()
    assert body["substeps_done"]["software"]["f07"] is True
    assert body["steps_valid"]["software"] is True

    # Log flight, re-log lower score (no double award), log higher score (+delta only)
    f1 = await client.post(
        f"/missions/drone/attempts/{attempt_id}/flights",
        json={
            "mission_id_key": "hover",
            "kit": "br",
            "passed": True,
            "score": 100,
            "duration_s": 12.0,
            "metrics": {"summary": "hover 100"},
            "telemetry_summary": [{"t": 0.0, "y": 1.0}],
        },
        headers=_headers(student),
    )
    assert f1.status_code == 201
    pts_after_1 = f1.json()["points_earned"]

    f2 = await client.post(
        f"/missions/drone/attempts/{attempt_id}/flights",
        json={
            "mission_id_key": "hover",
            "kit": "br",
            "passed": True,
            "score": 80,
            "duration_s": 11.0,
            "metrics": {"summary": "hover 80"},
            "telemetry_summary": [{"t": 0.0, "y": 1.0}],
        },
        headers=_headers(student),
    )
    assert f2.status_code == 201
    assert f2.json()["points_earned"] == pts_after_1

    f3 = await client.post(
        f"/missions/drone/attempts/{attempt_id}/flights",
        json={
            "mission_id_key": "hover",
            "kit": "br",
            "passed": True,
            "score": 130,
            "duration_s": 10.5,
            "metrics": {"summary": "hover 130"},
            "telemetry_summary": [{"t": 0.0, "y": 1.0}],
        },
        headers=_headers(student),
    )
    assert f3.status_code == 201
    assert f3.json()["points_earned"] == pts_after_1 + 30

    # Stale client autosave missing state["flights"] must preserve server flights
    p2_res = await client.patch(
        f"/missions/drone/attempts/{attempt_id}",
        json={"state": {**sw_state, "flights": {}}},
        headers=_headers(student),
    )
    assert p2_res.status_code == 200
    assert p2_res.json()["state"]["flights"]["hover"]["best_score"] == 130
