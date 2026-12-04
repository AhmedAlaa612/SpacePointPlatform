"""End-to-end API tests for RocketLab (`kind = "rocketlab"`) missions."""

import uuid
from datetime import date

import pytest

from app.core.security import create_access_token
from app.models.lms.program import LmsProgram, LmsProgramAssignment, LmsProgramItem, LmsProgramItemProgress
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
        full_name="Ops Aero",
        email=f"aero-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",
        roles=["operations"],
        status="active",
    )
    db.add(u)
    await db.flush()
    return u


async def _student(db, *, cohort_id: uuid.UUID | None = None) -> User:
    contact = Contact(id=uuid.uuid4(), full_name="Cadet Tariq", contact_roles=["student"])
    db.add(contact)
    await db.flush()
    u = User(
        id=uuid.uuid4(),
        full_name="Cadet Tariq",
        email=f"tariq-{uuid.uuid4().hex[:8]}@example.com",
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
        code=f"RK-{uuid.uuid4().hex[:6]}",
        name="Aero Program",
        program_type="workshop",
        pricing_model="free",
        active=True,
    )
    db.add(program)
    await db.flush()
    cohort = Cohort(
        id=uuid.uuid4(),
        program_id=program.id,
        name="Rocket Cohort",
        status="running",
        starts_on=date(2026, 9, 1),
        ends_on=date(2026, 9, 5),
    )
    db.add(cohort)
    await db.flush()
    return cohort


async def _create_rocket_mission(db, *, creator_id: uuid.UUID) -> tuple[Mission, MissionVariant]:
    mission = Mission(
        id=uuid.uuid4(),
        title="RocketLab: Propulsion, Vehicles & Flight",
        slug=f"rocketlab-{uuid.uuid4().hex[:6]}",
        summary="Aerospace design & flight simulation.",
        description="Full RocketLab mission.",
        kind="rocketlab",
        track="aerospace",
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
async def test_rocketlab_progression_and_analytics(db, client):
    staff = await _staff(db)
    cohort = await _cohort(db)
    student = await _student(db, cohort_id=cohort.id)
    mission, variant = await _create_rocket_mission(db, creator_id=staff.id)
    lms_prog = LmsProgram(id=uuid.uuid4(), program_id=cohort.program_id, name="Aero Checklist")
    db.add(lms_prog)
    await db.flush()
    item = LmsProgramItem(
        id=uuid.uuid4(),
        owner_type="program",
        owner_id=lms_prog.id,
        position=1,
        item_type="mission_run",
        title="RocketLab Mission",
        mission_id=mission.id,
        scope="individual",
    )
    db.add(item)
    await db.flush()
    assign = LmsProgramAssignment(
        id=uuid.uuid4(),
        user_id=student.id,
        lms_program_id=lms_prog.id,
        cohort_id=cohort.id,
        mode="participant",
    )
    db.add(assign)
    await db.commit()

    # Briefing
    b_res = await client.get(f"/missions/rocketlab/briefing/{mission.id}", headers=_headers(student))
    assert b_res.status_code == 200
    assert b_res.json()["points"] == 300

    # Start attempt scoped to cohort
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
    await db.flush()
    db.add(
        LmsProgramItemProgress(
            id=uuid.uuid4(),
            assignment_id=assign.id,
            item_id=item.id,
            mission_attempt_id=attempt.id,
        )
    )
    await db.commit()

    st0 = await client.get(f"/missions/rocketlab/attempts/{attempt.id}", headers=_headers(student))
    assert st0.status_code == 200
    assert st0.json()["active_step"] == "basics"

    # Cannot confirm basics prematurely
    bad = await client.post(
        f"/missions/rocketlab/attempts/{attempt.id}/steps/basics/confirm",
        headers=_headers(student),
    )
    assert bad.status_code == 400

    # Complete all 7 steps
    design_state = {
        "basics": {
            "completed": {k: True for k in ("forces", "thrust", "rocketeq", "phases", "stability", "recovery")}
        },
        "dynamics": {
            "completed": {k: True for k in ("powered", "coast", "apogee", "descent")}
        },
        "propulsion_lab": {
            "completed": {k: True for k in ("select_vehicle", "select_propulsion", "configure", "predict", "simulate", "compare", "optimize")}
        },
        "engines_vehicles": {
            "completed": {k: True for k in ("engines", "vehicles", "compare", "exercises")}
        },
        "vehicle_design": {
            "completed": {k: True for k in ("plan", "vehicle", "propulsion", "configure", "simulate")}
        },
        "flight_campaign": {
            "completed": {k: True for k in ("predict", "fly", "analyze", "diagnose", "improve", "communicate")}
        },
        "r2s": {
            "completed": {k: True for k in ("brief", "design", "pid", "safety", "cold", "hot", "analyse", "report")}
        },
    }

    p_res = await client.patch(
        f"/missions/rocketlab/attempts/{attempt.id}",
        json={"rocket_class": "hpr", "rocket_name": "Artemis-7", "design_state": design_state},
        headers=_headers(student),
    )
    assert p_res.status_code == 200
    assert all(p_res.json()["steps_valid"].values()) is True

    # Log flights across campaign & R2S
    for kind in ("propulsion_sim", "flight_campaign", "r2s_cold", "r2s_hot"):
        fl = await client.post(
            f"/missions/rocketlab/attempts/{attempt.id}/flights",
            json={
                "run_kind": kind,
                "rocket_class": "hpr",
                "passed": True,
                "max_alt_m": 420.5,
                "max_vel_ms": 115.2,
                "max_mach": 0.34,
                "apogee_t_s": 9.1,
                "stability_cal": 1.8,
                "peak_thrust_n": 310.0,
                "total_impulse_ns": 680.0,
                "telemetry_summary": [{"t": 0.0, "alt": 0.0}, {"t": 9.1, "alt": 420.5}],
            },
            headers=_headers(student),
        )
        assert fl.status_code == 201

    for step_key in ("basics", "dynamics", "propulsion_lab", "engines_vehicles", "vehicle_design", "flight_campaign", "r2s"):
        c_res = await client.post(
            f"/missions/rocketlab/attempts/{attempt.id}/steps/{step_key}/confirm",
            headers=_headers(student),
        )
        assert c_res.status_code == 200

    fin = await client.post(
        f"/missions/rocketlab/attempts/{attempt.id}/complete",
        headers=_headers(student),
    )
    assert fin.status_code == 200
    assert fin.json()["attempt_status"] == "passed"
    assert len(fin.json()["flight_runs"]) == 4

    # Instructor read-only detail endpoint
    det = await client.get(
        f"/missions/instructor/attempts/{attempt.id}/rocketlab-detail",
        headers=_headers(staff),
    )
    assert det.status_code == 200
    assert det.json()["rocket_name"] == "Artemis-7"

    # Cohort Analytics reflects rocketlab mission
    an_res = await client.get(
        f"/competitions/admin/cohorts/{cohort.id}/team-analytics",
        headers=_headers(staff),
    )
    assert an_res.status_code == 200
    missions = an_res.json()["missions"]
    assert any(m["mission_id"] == str(mission.id) and m["mission_kind"] == "rocketlab" and m["passed"] == 1 for m in missions)


@pytest.mark.asyncio
async def test_checklist_edit_reconciles_stale_mission_attempt_and_returns_program_id(db, client):
    admin = User(
        id=uuid.uuid4(),
        full_name="Ops Admin",
        email=f"admin-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",
        roles=["admin"],
        status="active",
    )
    db.add(admin)
    await db.flush()

    cohort = await _cohort(db)
    student = await _student(db, cohort_id=cohort.id)
    rocket_mission, rocket_variant = await _create_rocket_mission(db, creator_id=admin.id)

    drone_mission = Mission(
        id=uuid.uuid4(),
        title="Drone Bench",
        slug=f"drone-{uuid.uuid4().hex[:6]}",
        summary="Drone mission",
        description="Drone bench",
        kind="drone",
        track="embedded",
        status="published",
        access_mode="open",
        team_policy="either",
        authored_by=admin.id,
    )
    db.add(drone_mission)
    await db.flush()
    drone_variant = MissionVariant(
        id=uuid.uuid4(), mission_id=drone_mission.id, label="Standard", points=300, position=1, config={},
    )
    db.add(drone_variant)
    await db.flush()

    lms_prog = LmsProgram(id=uuid.uuid4(), program_id=cohort.program_id, name="Aero Checklist")
    db.add(lms_prog)
    await db.flush()

    item = LmsProgramItem(
        id=uuid.uuid4(),
        owner_type="program",
        owner_id=lms_prog.id,
        position=1,
        item_type="mission_run",
        title="Step 1",
        scope="individual",
        mission_id=drone_mission.id,
        variant_id=drone_variant.id,
        mission_step_key="basics",
    )
    db.add(item)
    await db.flush()

    assignment = LmsProgramAssignment(
        id=uuid.uuid4(),
        user_id=student.id,
        lms_program_id=lms_prog.id,
        cohort_id=cohort.id,
    )
    db.add(assignment)
    await db.flush()

    drone_attempt = MissionAttempt(
        id=uuid.uuid4(),
        mission_id=drone_mission.id,
        variant_id=drone_variant.id,
        user_id=student.id,
        cohort_id=cohort.id,
        status="in_progress",
    )
    db.add(drone_attempt)
    await db.flush()

    prog = LmsProgramItemProgress(
        id=uuid.uuid4(),
        assignment_id=assignment.id,
        item_id=item.id,
        mission_attempt_id=drone_attempt.id,
    )
    db.add(prog)
    await db.commit()

    # 1. Editing the checklist item from Drone -> RocketLab reconciles progress.mission_attempt_id
    upd = await client.patch(
        f"/lms/admin/programs/{lms_prog.id}/items/{item.id}",
        json={
            "item_type": "mission_run",
            "title": "Rocket Foundations",
            "scope": "individual",
            "mission_id": str(rocket_mission.id),
            "variant_id": str(rocket_variant.id),
            "mission_step_key": "basics",
            "gated": False,
            "optional": False,
        },
        headers=_headers(admin),
    )
    assert upd.status_code == 200, upd.text
    await db.refresh(prog)
    assert prog.mission_attempt_id is not None
    assert prog.mission_attempt_id != drone_attempt.id

    state_res = await client.get(
        f"/missions/rocketlab/attempts/{prog.mission_attempt_id}",
        headers=_headers(student),
    )
    assert state_res.status_code == 200
    assert state_res.json()["program_assignment_id"] == str(assignment.id)

    # 2. Simulate an already-corrupted legacy row (RocketLab item still pointing to drone_attempt) -> JIT heals
    prog.mission_attempt_id = drone_attempt.id
    await db.commit()

    cl = await client.get(f"/lms/programs/{assignment.id}", headers=_headers(student))
    assert cl.status_code == 200, cl.text
    healed_id = cl.json()["items"][0]["mission_attempt_id"]
    assert healed_id is not None
    assert healed_id != str(drone_attempt.id)

    healed_state = await client.get(
        f"/missions/rocketlab/attempts/{healed_id}",
        headers=_headers(student),
    )
    assert healed_state.status_code == 200
