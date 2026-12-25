"""Focused tests for Orbit DB catalog, points-per-lesson >=60%, refill-only Daily Mission, Excel import, and Instructor/Ops scoping."""

import io
import uuid

import pytest
from sqlalchemy import select

from app.models.lms.orbit import OrbitQuestionAttempt
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.sessions.registration import Registration
from app.models.spine.contact import Contact
from app.models.user import User
from app.services.lms import orbit as orbit_service
from app.services.lms import orbit_admin as orbit_admin_service
from app.services.lms.orbit_catalog_seed import get_active_catalog_payload, seed_orbit_catalog
from app.services.lms.orbit_importer import generate_orbit_question_template_xlsx, import_orbit_questions_xlsx


async def _mk_user(db, *, role: str = "student", name: str = "Orbit Tester", contact_id=None) -> User:
    u = User(
        id=uuid.uuid4(),
        full_name=name,
        email=f"orb-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",
        roles=[role],
        status="active",
        contact_id=contact_id,
    )
    db.add(u)
    await db.flush()
    return u


@pytest.mark.asyncio
async def test_orbit_catalog_seed_and_lesson_points_vs_daily_refill(db):
    seeded = await seed_orbit_catalog(db)
    assert seeded["tracks"] >= 0
    cat = await get_active_catalog_payload(db)
    assert len(cat["tracks"]) == 25
    assert sum(len(tr["lessons"]) for tr in cat["tracks"]) == 142

    student = await _mk_user(db)

    # 1. Failing a lesson (< 60%) awards 0 pts and does NOT mark today completed.
    fail_res = await orbit_service.complete_lesson(
        db,
        user_id=student.id,
        lesson_id="uae-1",
        track_id="uae-space",
        correct=1,
        total=5,
        reviews=[{"question_id": "uae-1-q1", "correct": True}] + [{"question_id": f"uae-1-q{i}", "correct": False} for i in range(2, 6)],
    )
    assert fail_res["passed"] is False
    assert fail_res["awarded_points"] == 0
    assert fail_res["completed_today"] is False
    assert fail_res["streak"] == 0

    # 2. Passing a lesson (>= 60%) awards +10 once, marks today completed, and starts streak.
    pass_res = await orbit_service.complete_lesson(
        db,
        user_id=student.id,
        lesson_id="uae-1",
        track_id="uae-space",
        correct=4,
        total=5,
        reviews=[{"question_id": f"uae-1-q{i}", "correct": i <= 4} for i in range(1, 6)],
    )
    assert pass_res["passed"] is True
    assert pass_res["lesson_points_awarded"] == 10
    assert pass_res["awarded_points"] == 10
    assert pass_res["completed_today"] is True
    assert pass_res["streak"] == 1
    assert pass_res["orbit_points"] == 10

    # 3. Replaying the same lesson gives 0 extra LMS points.
    replay_res = await orbit_service.complete_lesson(
        db,
        user_id=student.id,
        lesson_id="uae-1",
        track_id="uae-space",
        correct=5,
        total=5,
        reviews=[{"question_id": f"uae-1-q{i}", "correct": True} for i in range(1, 6)],
    )
    assert replay_res["awarded_points"] == 0
    assert replay_res["orbit_points"] == 10

    # 4. Spend fuel down to 2, then run Daily Mission (>= 60%) -> refills +2, +10 pts, keeps streak!
    await orbit_service.spend_fuel(db, user_id=student.id)
    await orbit_service.spend_fuel(db, user_id=student.id)
    spent_res = await orbit_service.spend_fuel(db, user_id=student.id)
    assert spent_res["fuel"] == 2

    daily_res = await orbit_service.complete_daily_mission(
        db,
        user_id=student.id,
        correct=3,
        total=5,
        reviews=[{"question_id": f"uae-1-q{i}", "correct": i <= 3} for i in range(1, 6)],
    )
    assert daily_res["passed"] is True
    assert daily_res["fuel_refilled"] == 2
    assert daily_res["fuel"] == 4
    assert daily_res["daily_points_awarded"] == 10
    assert daily_res["awarded_points"] == 10
    assert daily_res["orbit_points"] == 20
    assert daily_res["daily_mission_used_today"] is True

    # 4b. A fresh student passing ONLY Daily Mission still secures today's streak and gets +10 pts
    daily_only_student = await _mk_user(db, name="Daily Streak Student")
    daily_only_res = await orbit_service.complete_daily_mission(
        db,
        user_id=daily_only_student.id,
        correct=4,
        total=5,
        reviews=[{"question_id": f"uae-1-q{i}", "correct": i <= 4} for i in range(1, 6)],
    )
    assert daily_only_res["passed"] is True
    assert daily_only_res["daily_points_awarded"] == 10
    assert daily_only_res["completed_today"] is True
    assert daily_only_res["streak"] == 1

    # 5. Calling Daily Mission again on same day is locked out (0 extra pts/energy).
    daily_second = await orbit_service.complete_daily_mission(
        db,
        user_id=student.id,
        correct=5,
        total=5,
        reviews=[{"question_id": f"uae-1-q{i}", "correct": True} for i in range(1, 6)],
    )
    assert daily_second["already_used_today"] is True
    assert daily_second["fuel_refilled"] == 0
    assert daily_second["awarded_points"] == 0
    assert daily_second["fuel"] == 4

    # 6. Verify attempts telemetry recorded cleanly.
    attempts = (await db.execute(select(OrbitQuestionAttempt).where(OrbitQuestionAttempt.user_id == student.id))).scalars().all()
    assert len(attempts) == 20  # 3 lesson runs * 5 + 1 daily run * 5


@pytest.mark.asyncio
async def test_orbit_excel_template_and_import_roundtrip(db):
    import openpyxl

    await seed_orbit_catalog(db)
    template_bytes = generate_orbit_question_template_xlsx()
    assert len(template_bytes) > 1000

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append([
        "Track ID", "Lesson ID", "Kind", "Prompt",
        "Option A", "Option B", "Option C", "Option D",
        "Correct Answer", "Tolerance", "Unit", "Min", "Max", "Step",
        "Hint", "Explanation", "In Daily Pool",
    ])
    unique_prompt = f"What is CubeSat 1U edge length ({uuid.uuid4().hex[:6]})?"
    ws.append([
        "uae-space", "uae-1", "mcq", unique_prompt,
        "10 cm", "25 cm", "50 cm", "1 m",
        "A", "", "", "", "", "",
        "Standard cubesat unit", "One 1U CubeSat measures 10 x 10 x 10 cm.", "yes",
    ])
    import io
    buf = io.BytesIO()
    wb.save(buf)

    dry = await import_orbit_questions_xlsx(db, buf.getvalue(), dry_run=True)
    assert dry["errors"] == []
    assert dry["created"] == 1
    assert dry["skipped_duplicates"] == 0

    committed = await import_orbit_questions_xlsx(db, buf.getvalue(), dry_run=False)
    assert committed["errors"] == []
    assert committed["created"] == 1

    dup = await import_orbit_questions_xlsx(db, buf.getvalue(), dry_run=True)
    assert dup["created"] == 0
    assert dup["skipped_duplicates"] == 1


@pytest.mark.asyncio
async def test_orbit_instructor_cohort_scoping_and_ops_access(db):
    await seed_orbit_catalog(db)

    prog = Program(
        id=uuid.uuid4(), code=f"ORB-{uuid.uuid4().hex[:6]}", name="Orbit Scope Program",
        program_type="workshop", pricing_model="free", active=True,
    )
    db.add(prog)
    await db.flush()

    cohort_in = Cohort(id=uuid.uuid4(), program_id=prog.id, name="Cohort In", status="registration_open", visibility="public")
    cohort_out = Cohort(id=uuid.uuid4(), program_id=prog.id, name="Cohort Out", status="registration_open", visibility="public")
    db.add_all([cohort_in, cohort_out])
    await db.flush()

    c_in = Contact(id=uuid.uuid4(), full_name="In Student", email=f"in-{uuid.uuid4().hex[:6]}@example.com")
    c_out = Contact(id=uuid.uuid4(), full_name="Out Student", email=f"out-{uuid.uuid4().hex[:6]}@example.com")
    db.add_all([c_in, c_out])
    await db.flush()

    s_in = await _mk_user(db, role="student", name="In Student", contact_id=c_in.id)
    s_out = await _mk_user(db, role="student", name="Out Student", contact_id=c_out.id)
    db.add_all([
        Registration(id=uuid.uuid4(), contact_id=c_in.id, cohort_id=cohort_in.id, status="registered", ticket_token=uuid.uuid4().hex, registered_via="desk", payment_status="waived"),
        Registration(id=uuid.uuid4(), contact_id=c_out.id, cohort_id=cohort_out.id, status="registered", ticket_token=uuid.uuid4().hex, registered_via="desk", payment_status="waived"),
    ])
    await db.flush()

    # Instructor sees ONLY cohort_in students
    scoped_page = await orbit_admin_service.list_orbit_students_paged(
        db,
        restrict_to_cohort_ids=[cohort_in.id],
    )
    scoped_ids = {row["user_id"] for row in scoped_page["items"]}
    assert s_in.id in scoped_ids
    assert s_out.id not in scoped_ids

    # Ops overview succeeds
    overview = await orbit_admin_service.get_orbit_overview(db)
    assert overview["active_questions"] >= 604
    assert "hardest_questions" in overview
    assert "avg_minutes_per_learner" in overview


@pytest.mark.asyncio
async def test_orbit_rich_telemetry_hardest_and_quality_audit(db):
    await seed_orbit_catalog(db)
    student = await _mk_user(db, role="student", name="Telemetry Learner")

    # Fetch actual seeded question IDs from uae-1 so all attempts match active OrbitQuestion rows
    from app.models.lms.orbit import OrbitQuestion
    uae_qids = (
        await db.execute(
            select(OrbitQuestion.id)
            .where(OrbitQuestion.lesson_id == "uae-1", OrbitQuestion.is_active.is_(True))
            .order_by(OrbitQuestion.sort_order.asc())
        )
    ).scalars().all()
    assert len(uae_qids) >= 2
    wrong_qid, *right_qids = uae_qids

    # Submit 22 lesson runs with wrong distractor choice_index=2 and 12s duration per question
    for _run in range(22):
        reviews = [{"question_id": wrong_qid, "correct": False, "choice_index": 2, "duration_sec": 12}]
        reviews.extend({"question_id": qid, "correct": True, "choice_index": 0, "duration_sec": 10} for qid in right_qids)
        await orbit_service.complete_lesson(
            db,
            user_id=student.id,
            lesson_id="uae-1",
            track_id="uae-space",
            correct=len(right_qids),
            total=len(uae_qids),
            reviews=reviews,
        )

    overview = await orbit_admin_service.get_orbit_overview(db, period="today")
    assert overview["avg_minutes_per_learner"] > 0
    hardest_ids = {q["question_id"]: q for q in overview["hardest_questions"]}
    assert wrong_qid in hardest_ids
    assert hardest_ids[wrong_qid]["accuracy_pct"] == 0.0
    assert hardest_ids[wrong_qid]["top_wrong_choice_index"] == 2
    assert hardest_ids[wrong_qid]["top_wrong_share_pct"] == 100.0

    students_page = await orbit_admin_service.list_orbit_students_paged(db, period="today", q="Telemetry Learner")
    assert len(students_page["items"]) == 1
    assert students_page["items"][0]["days_active"] == 1
    assert students_page["items"][0]["minutes_spent"] > 0

    quality = await orbit_admin_service.get_orbit_question_quality(db)
    assert quality["total_answers_analyzed"] >= 22 * len(uae_qids)
    flagged = {item["question_id"]: item for item in quality["items"]}
    assert wrong_qid in flagged
    assert "too-hard" in flagged[wrong_qid]["flags"]
    assert right_qids[0] in flagged
    assert "too-easy" in flagged[right_qids[0]]["flags"]

    csv_bytes = await orbit_admin_service.export_orbit_question_quality_csv(db)
    csv_text = csv_bytes.decode("utf-8-sig")
    assert wrong_qid in csv_text
    assert "too-hard" in csv_text


@pytest.mark.asyncio
async def test_orbit_org_blocked_from_admin_question_bank_and_scoped(client, db):
    from app.core.security import create_access_token
    from app.models.spine.organization import Organization

    await seed_orbit_catalog(db)
    org_a = Organization(id=uuid.uuid4(), name_latin="Org Alpha", org_type="school")
    org_b = Organization(id=uuid.uuid4(), name_latin="Org Beta", org_type="school")
    db.add_all([org_a, org_b])
    await db.flush()

    prog_a = Program(id=uuid.uuid4(), code=f"ORGA-{uuid.uuid4().hex[:5]}", name="Org A Prog", program_type="workshop", pricing_model="free", active=True, organization_id=org_a.id)
    prog_b = Program(id=uuid.uuid4(), code=f"ORGB-{uuid.uuid4().hex[:5]}", name="Org B Prog", program_type="workshop", pricing_model="free", active=True, organization_id=org_b.id)
    db.add_all([prog_a, prog_b])
    await db.flush()

    cohort_a = Cohort(id=uuid.uuid4(), program_id=prog_a.id, organization_id=org_a.id, name="Cohort A", status="registration_open", visibility="public")
    cohort_b = Cohort(id=uuid.uuid4(), program_id=prog_b.id, organization_id=org_b.id, name="Cohort B", status="registration_open", visibility="public")
    db.add_all([cohort_a, cohort_b])
    await db.flush()

    c_a = Contact(id=uuid.uuid4(), full_name="Org A Learner", email=f"orga-{uuid.uuid4().hex[:6]}@example.com")
    c_b = Contact(id=uuid.uuid4(), full_name="Org B Learner", email=f"orgb-{uuid.uuid4().hex[:6]}@example.com")
    db.add_all([c_a, c_b])
    await db.flush()

    s_a = await _mk_user(db, role="student", name="Org A Learner", contact_id=c_a.id)
    s_b = await _mk_user(db, role="student", name="Org B Learner", contact_id=c_b.id)
    db.add_all([
        Registration(id=uuid.uuid4(), contact_id=c_a.id, cohort_id=cohort_a.id, status="registered", ticket_token=uuid.uuid4().hex, registered_via="desk", payment_status="waived"),
        Registration(id=uuid.uuid4(), contact_id=c_b.id, cohort_id=cohort_b.id, status="registered", ticket_token=uuid.uuid4().hex, registered_via="desk", payment_status="waived"),
    ])

    org_owner = User(
        id=uuid.uuid4(),
        email=f"owner-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",
        roles=["organization"],
        org_role="owner",
        org_roles=["owner"],
        organization_id=org_a.id,
        full_name="Org Alpha Owner",
        status="active",
    )
    db.add(org_owner)
    await db.flush()
    org_a.owner_user_id = org_owner.id
    await db.flush()

    token = create_access_token(org_owner.id, "organization")
    headers = {"Authorization": f"Bearer {token}"}

    # Organization role MUST be blocked (403) from admin overview, admin students, and question bank
    res_admin_q = await client.get("/lms/admin/orbit/questions/paged", headers=headers)
    assert res_admin_q.status_code == 403
    res_admin_stu = await client.get("/lms/admin/orbit/students/paged", headers=headers)
    assert res_admin_stu.status_code == 403

    # Instructor-scoped endpoint MUST only show Org Alpha students, never Org Beta students
    res_scoped = await client.get("/lms/instructor/orbit/students/paged", headers=headers)
    assert res_scoped.status_code == 200
    uids = {row["user_id"] for row in res_scoped.json()["items"]}
    assert str(s_a.id) in uids
    assert str(s_b.id) not in uids

    # Even a multi-role admin+organization switching to X-Active-Role: organization
    # MUST be blocked from /lms/admin/orbit/* and strictly scoped on /lms/instructor/orbit/*
    multi_user = User(
        id=uuid.uuid4(),
        email=f"multi-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",
        roles=["admin", "organization"],
        org_role="owner",
        org_roles=["owner"],
        organization_id=org_a.id,
        full_name="Multi Org Switcher",
        status="active",
    )
    db.add(multi_user)
    await db.flush()
    multi_headers = {
        "Authorization": f"Bearer {create_access_token(multi_user.id, 'admin')}",
        "X-Active-Role": "organization",
    }
    res_multi_admin = await client.get("/lms/admin/orbit/questions/paged", headers=multi_headers)
    assert res_multi_admin.status_code == 403
    res_multi_scoped = await client.get("/lms/instructor/orbit/students/paged", headers=multi_headers)
    assert res_multi_scoped.status_code == 200
    multi_uids = {row["user_id"] for row in res_multi_scoped.json()["items"]}
    assert str(s_a.id) in multi_uids
    assert str(s_b.id) not in multi_uids

    # Cohorts filter endpoints scope to org vs global
    admin_user = await _mk_user(db, role="admin", name="Orbit Admin")
    admin_headers = {"Authorization": f"Bearer {create_access_token(admin_user.id, 'admin')}"}
    res_org_cohorts = await client.get("/lms/instructor/orbit/cohorts", headers=headers)
    assert res_org_cohorts.status_code == 200
    org_cohort_ids = {c["id"] for c in res_org_cohorts.json()}
    assert str(cohort_a.id) in org_cohort_ids
    assert str(cohort_b.id) not in org_cohort_ids

    res_admin_cohorts = await client.get("/lms/admin/orbit/cohorts", headers=admin_headers)
    assert res_admin_cohorts.status_code == 200
    admin_cohort_ids = {c["id"] for c in res_admin_cohorts.json()}
    assert str(cohort_a.id) in admin_cohort_ids
    assert str(cohort_b.id) in admin_cohort_ids


@pytest.mark.asyncio
async def test_orbit_regressions_validation_choice_labels_and_zero_cohort_org(client, db):
    from fastapi import HTTPException
    from app.core.security import create_access_token
    from app.models.spine.organization import Organization

    await seed_orbit_catalog(db)
    student = await _mk_user(db, role="student", name="Regression Student")

    # 1. Unknown lesson_id raises 404 (no arbitrary lesson point farming)
    with pytest.raises(HTTPException) as exc_info:
        await orbit_service.complete_lesson(
            db, user_id=student.id, lesson_id="does-not-exist-999",
            track_id="uae-space", correct=5, total=5, reviews=[],
        )
    assert exc_info.value.status_code == 404

    # 2. 0/0 empty submission MUST fail with 0 points
    empty_res = await orbit_service.complete_lesson(
        db, user_id=student.id, lesson_id="uae-1",
        track_id="uae-space", correct=0, total=0, reviews=[],
    )
    assert empty_res["passed"] is False
    assert empty_res["awarded_points"] == 0

    # 3. _resolve_choice_label extracts {"en": "..."} dicts and hotspot "parts"
    assert orbit_admin_service._resolve_choice_label(
        "mcq", {"options": [{"en": "Alpha"}, {"en": "Beta"}]}, 1
    ) == "Beta"
    assert orbit_admin_service._resolve_choice_label(
        "hotspot", {"parts": [{"label": "Solar panel"}, {"label": "Antenna"}]}, 0
    ) == "Solar panel"

    # 4. CSV neutralization prevents spreadsheet formula injection
    assert orbit_admin_service._csv_safe("=SUM(A1:A2)") == "'=SUM(A1:A2)"
    assert orbit_admin_service._csv_safe("normal text") == "normal text"

    # 5. Org with 0 cohorts still sees its org-invited students
    org_zero = Organization(id=uuid.uuid4(), name_latin="Zero Cohort Org", org_type="school")
    db.add(org_zero)
    await db.flush()
    owner_zero = User(
        id=uuid.uuid4(),
        email=f"zero-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",
        roles=["organization"],
        org_role="owner",
        org_roles=["owner"],
        organization_id=org_zero.id,
        full_name="Zero Cohort Owner",
        status="active",
    )
    invited_stu = User(
        id=uuid.uuid4(),
        email=f"invstu-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",
        roles=["student"],
        organization_id=org_zero.id,
        full_name="Org Invited Student",
        status="active",
    )
    db.add_all([owner_zero, invited_stu])
    await db.flush()
    org_zero.owner_user_id = owner_zero.id
    await db.flush()

    zero_headers = {"Authorization": f"Bearer {create_access_token(owner_zero.id, 'organization')}"}
    res_zero_cohorts = await client.get("/lms/instructor/orbit/cohorts", headers=zero_headers)
    assert res_zero_cohorts.status_code == 200
    assert res_zero_cohorts.json() == []

    res_zero_stu = await client.get("/lms/instructor/orbit/students/paged", headers=zero_headers)
    assert res_zero_stu.status_code == 200
    assert str(invited_stu.id) in {r["user_id"] for r in res_zero_stu.json()["items"]}

    # 6. UpdateMeRequest validates mascot_id & clears empty string to None via PATCH /auth/me
    from pydantic import ValidationError
    from app.schemas.auth import UpdateMeRequest
    assert UpdateMeRequest(mascot_id="").mascot_id is None
    assert UpdateMeRequest(mascot_id="  emirati-astronaut  ").mascot_id == "emirati-astronaut"
    with pytest.raises(ValidationError):
        UpdateMeRequest(mascot_id="invalid-mascot-slug")
    student_headers = {"Authorization": f"Bearer {create_access_token(student.id, 'student')}"}
    set_res = await client.patch("/auth/me", headers=student_headers, json={"mascot_id": "emirati-astronaut"})
    assert set_res.status_code == 200
    assert set_res.json()["mascot_id"] == "emirati-astronaut"
    clear_res = await client.patch("/auth/me", headers=student_headers, json={"mascot_id": ""})
    assert clear_res.status_code == 200
    assert clear_res.json()["mascot_id"] is None

    # 7. join_run truncates >64-char full_name cleanly
    from app.models.games.game import Game
    from app.models.games.session_assignment import GameSessionAssignment
    from app.models.sessions.session import Session as SpSession
    from app.services.games.runs import create_run, join_run
    from datetime import date
    long_name_user = await _mk_user(db, role="student", name="A" * 90)
    ops = await _mk_user(db, role="operations", name="Ops")
    game = Game(id=uuid.uuid4(), title="LongName Game", created_by=ops.id)
    prog = Program(id=uuid.uuid4(), code=f"LN-{uuid.uuid4().hex[:5]}", name="LN", program_type="workshop", pricing_model="free", active=True)
    db.add_all([game, prog])
    await db.flush()
    coh = Cohort(id=uuid.uuid4(), program_id=prog.id, name="LN Coh", status="running")
    db.add(coh)
    await db.flush()
    sess = SpSession(id=uuid.uuid4(), cohort_id=coh.id, meeting_date=date.today())
    db.add(sess)
    await db.flush()
    assign = GameSessionAssignment(
        id=uuid.uuid4(), session_id=sess.id, game_id=game.id,
        time_limit_seconds=20, floor_pct=25, blackout_count=1, assigned_by=ops.id,
    )
    db.add(assign)
    await db.flush()
    run = await create_run(db, assignment=assign, actor_id=ops.id)
    part = await join_run(db, run=run, user=long_name_user)
    assert len(part.nickname_snapshot) == 64
