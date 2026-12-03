"""End-to-end authorization tests for scoped instructor LMS & Operations grants."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import select

from app.core.security import create_access_token
from app.models.lms.book import LmsBook
from app.models.lms.course import Course
from app.models.lms.program import CohortLmsEditor, LmsProgram, LmsProgramItem
from app.models.missions.mission import Mission
from app.models.scoped_access import ScopedAccessGrant
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.user import User


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role_values)}"}


async def _make_user(db, *, roles: list[str], name: str = "User") -> User:
    user = User(
        id=uuid.uuid4(),
        full_name=name,
        email=f"sa-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",
        roles=roles,
        status="active",
    )
    db.add(user)
    await db.flush()
    return user


async def _seed_world(db):
    ops = await _make_user(db, roles=["operations"], name="Ops Admin")
    inst = await _make_user(db, roles=["instructor"], name="Scoped Instructor")
    other_inst = await _make_user(db, roles=["instructor"], name="Unassigned Instructor")

    prog_a = Program(
        id=uuid.uuid4(),
        code=f"PRGA-{uuid.uuid4().hex[:6]}",
        name="Alpha CubeSat Program",
        program_type="workshop",
        pricing_model="free",
        active=True,
    )
    prog_b = Program(
        id=uuid.uuid4(),
        code=f"PRGB-{uuid.uuid4().hex[:6]}",
        name="Beta Rover Program",
        program_type="course",
        pricing_model="free",
        active=True,
    )
    db.add_all([prog_a, prog_b])
    await db.flush()

    cohort_a = Cohort(
        id=uuid.uuid4(),
        program_id=prog_a.id,
        name="Alpha Cohort 1",
        status="running",
        visibility="public",
    )
    cohort_b = Cohort(
        id=uuid.uuid4(),
        program_id=prog_b.id,
        name="Beta Cohort 1",
        status="running",
        visibility="public",
    )
    db.add_all([cohort_a, cohort_b])
    await db.flush()

    lms_a = LmsProgram(id=uuid.uuid4(), program_id=prog_a.id, name="Alpha Checklist")
    lms_b = LmsProgram(id=uuid.uuid4(), program_id=prog_b.id, name="Beta Checklist")
    db.add_all([lms_a, lms_b])
    await db.flush()

    course_1 = Course(
        id=uuid.uuid4(),
        title="Orbital Mechanics 101",
        track="systems",
        level="beginner",
        created_by=ops.id,
        is_published=True,
    )
    course_2 = Course(
        id=uuid.uuid4(),
        title="Telemetry Ground Systems",
        track="comms",
        level="intermediate",
        created_by=ops.id,
        is_published=True,
    )
    book_1 = LmsBook(
        id=uuid.uuid4(),
        slug=f"book-{uuid.uuid4().hex[:6]}",
        title="SatKit Handbook",
        access_mode="open",
        is_published=True,
        created_by=ops.id,
    )
    mission_1 = Mission(
        id=uuid.uuid4(),
        title="Telemetry Design Mission",
        slug=f"telemetry-mission-{uuid.uuid4().hex[:6]}",
        kind="submission",
        team_policy="either",
        status="published",
        authored_by=ops.id,
    )
    db.add_all([course_1, course_2, book_1, mission_1])
    await db.flush()

    prog_a_item = LmsProgramItem(
        id=uuid.uuid4(),
        owner_type="program",
        owner_id=lms_a.id,
        position=1,
        item_type="manual",
        title="Kickoff Orientation",
    )
    src_b_item = LmsProgramItem(
        id=uuid.uuid4(),
        owner_type="program",
        owner_id=lms_b.id,
        position=1,
        item_type="course",
        title="Take Telemetry Course",
        course_id=course_2.id,
    )
    db.add_all([prog_a_item, src_b_item])
    await db.flush()

    return {
        "ops": ops,
        "inst": inst,
        "other_inst": other_inst,
        "prog_a": prog_a,
        "prog_b": prog_b,
        "cohort_a": cohort_a,
        "cohort_b": cohort_b,
        "lms_a": lms_a,
        "lms_b": lms_b,
        "course_1": course_1,
        "course_2": course_2,
        "book_1": book_1,
        "mission_1": mission_1,
        "prog_a_item": prog_a_item,
        "src_b_item": src_b_item,
    }


@pytest.mark.asyncio
async def test_grant_management_requires_operations_and_active_instructor(db, client):
    w = await _seed_world(db)
    ops_h = _headers(w["ops"])
    inst_h = _headers(w["inst"])
    student = await _make_user(db, roles=["student"], name="Plain Student")

    # Instructors cannot grant themselves or others access.
    r = await client.put(
        f"/access-grants/cohorts/{w['cohort_a'].id}",
        json={"user_id": str(w["inst"].id), "mode": "lms", "can_author_courses": False},
        headers=inst_h,
    )
    assert r.status_code == 403

    # Non-instructor accounts cannot receive scoped program/cohort grants.
    r = await client.put(
        f"/access-grants/cohorts/{w['cohort_a'].id}",
        json={"user_id": str(student.id), "mode": "lms", "can_author_courses": False},
        headers=ops_h,
    )
    assert r.status_code == 400


@pytest.mark.asyncio
async def test_cohort_lms_grant_allows_catalog_adding_and_importing_without_ops_parity(db, client):
    w = await _seed_world(db)
    ops_h = _headers(w["ops"])
    inst_h = _headers(w["inst"])
    other_h = _headers(w["other_inst"])
    cohort_a = w["cohort_a"]
    cohort_b = w["cohort_b"]

    # Ops grants Cohort A LMS access (without can_author_courses).
    grant_resp = await client.put(
        f"/access-grants/cohorts/{cohort_a.id}",
        json={"user_id": str(w["inst"].id), "mode": "lms", "can_author_courses": False},
        headers=ops_h,
    )
    assert grant_resp.status_code == 200, grant_resp.text
    assert len(grant_resp.json()["direct_grants"]) == 1

    # /access-grants/me reflects the grant cleanly.
    me_resp = await client.get("/access-grants/me", headers=inst_h)
    assert me_resp.status_code == 200
    me = me_resp.json()
    assert me["has_any_grant"] is True
    assert me["has_ops_grant"] is False
    assert me["can_author_courses"] is False
    assert me["effective_cohort_modes"] == {str(cohort_a.id): "lms"}

    # Unassigned instructor has no grants and still gets 403 on catalog/import sources.
    assert (await client.get("/lms/admin/import-sources", headers=other_h)).status_code == 403

    # Granted instructor can browse all platform catalog resources for picking & importing.
    courses_resp = await client.get("/lms/admin/courses?for_picker=true", headers=inst_h)
    assert courses_resp.status_code == 200, courses_resp.text
    assert {c["id"] for c in courses_resp.json()} >= {str(w["course_1"].id), str(w["course_2"].id)}

    books_resp = await client.get("/lms/books", headers=inst_h)
    assert books_resp.status_code == 200, books_resp.text
    assert any(b["id"] == str(w["book_1"].id) for b in books_resp.json())

    missions_resp = await client.get("/missions/admin", headers=inst_h)
    assert missions_resp.status_code == 200, missions_resp.text
    assert any(m["id"] == str(w["mission_1"].id) for m in missions_resp.json())

    src_resp = await client.get("/lms/admin/import-sources", headers=inst_h)
    assert src_resp.status_code == 200, src_resp.text
    assert any(c["id"] == str(cohort_b.id) for c in src_resp.json()["cohorts"])

    # Can preview Cohort B override when for_import=true, but NOT edit or inspect without for_import.
    assert (
        await client.get(f"/lms/admin/cohorts/{cohort_b.id}/program-override?for_import=true", headers=inst_h)
    ).status_code == 200
    assert (
        await client.get(f"/lms/admin/cohorts/{cohort_b.id}/program-override", headers=inst_h)
    ).status_code == 403

    # Previously broken action #1: adding a Course item to Cohort A's override works now.
    add_course = await client.post(
        f"/lms/admin/cohorts/{cohort_a.id}/program-override/items",
        json={
            "item_type": "course",
            "title": "Complete Orbital Mechanics",
            "course_id": str(w["course_1"].id),
            "scope": "individual",
        },
        headers=inst_h,
    )
    assert add_course.status_code == 201, add_course.text

    # Can also add a Book item to Cohort A's override.
    add_book = await client.post(
        f"/lms/admin/cohorts/{cohort_a.id}/program-override/items",
        json={
            "item_type": "book",
            "title": "Read SatKit Handbook",
            "book_id": str(w["book_1"].id),
            "scope": "individual",
        },
        headers=inst_h,
    )
    assert add_book.status_code == 201, add_book.text

    # Previously broken action #2: importing items from another program/cohort via both admin and instructor URLs.
    imp_admin = await client.post(
        f"/lms/admin/cohorts/{cohort_a.id}/program-override/import-items",
        json={
            "source_type": "cohort",
            "source_id": str(cohort_b.id),
            "item_ids": [str(w["src_b_item"].id)],
            "replace_existing": False,
        },
        headers=inst_h,
    )
    assert imp_admin.status_code == 200, imp_admin.text
    titles = [i["title"] for i in imp_admin.json()["items"]]
    assert "Take Telemetry Course" in titles
    assert "Complete Orbital Mechanics" in titles

    imp_inst = await client.post(
        f"/lms/instructor/cohorts/{cohort_a.id}/program-override/import-items",
        json={
            "source_type": "program",
            "source_id": str(w["lms_b"].id),
            "item_ids": [str(w["src_b_item"].id)],
            "replace_existing": True,
        },
        headers=inst_h,
    )
    assert imp_inst.status_code == 200, imp_inst.text
    assert [i["title"] for i in imp_inst.json()["items"]] == ["Take Telemetry Course"]

    # LMS-only grantee CANNOT author master courses without can_author_courses=True.
    assert (
        await client.post(
            "/lms/admin/courses",
            json={"title": "Blocked Course", "track": "systems", "level": "beginner"},
            headers=inst_h,
        )
    ).status_code == 403

    # LMS-only grantee CANNOT run Operations mutations on Cohort A or Program A.
    assert (
        await client.patch(
            f"/sessions/cohorts/{cohort_a.id}",
            json={"name": "Renamed by LMS"},
            headers=inst_h,
        )
    ).status_code == 403
    assert (
        await client.post(
            "/sessions/cohorts",
            json={"program_id": str(w["prog_a"].id), "name": "Unauthorized Cohort"},
            headers=inst_h,
        )
    ).status_code == 403
    assert (await client.delete(f"/sessions/cohorts/{cohort_a.id}", headers=inst_h)).status_code == 403


@pytest.mark.asyncio
async def test_program_lms_grant_cascades_to_existing_and_future_cohorts(db, client):
    w = await _seed_world(db)
    ops_h = _headers(w["ops"])
    inst_h = _headers(w["inst"])
    prog_a = w["prog_a"]

    # Ops grants Program A LMS access.
    r = await client.put(
        f"/access-grants/programs/{prog_a.id}",
        json={"user_id": str(w["inst"].id), "mode": "lms", "can_author_courses": False},
        headers=ops_h,
    )
    assert r.status_code == 200, r.text

    # Existing cohort_a is immediately editable in LMS mode.
    me = (await client.get("/access-grants/me", headers=inst_h)).json()
    assert me["effective_cohort_modes"][str(w["cohort_a"].id)] == "lms"

    # Program LMS checklist is editable directly.
    add_prog_item = await client.post(
        f"/lms/admin/programs/{w['lms_a'].id}/items",
        json={
            "item_type": "course",
            "title": "Program Template Course",
            "course_id": str(w["course_1"].id),
            "scope": "individual",
        },
        headers=inst_h,
    )
    assert add_prog_item.status_code == 201, add_prog_item.text

    # Ops creates a brand-new cohort under Program A later — cascade grants LMS access automatically.
    new_cohort_resp = await client.post(
        "/sessions/cohorts",
        json={"program_id": str(prog_a.id), "name": "Alpha Future Cohort"},
        headers=ops_h,
    )
    assert new_cohort_resp.status_code == 201, new_cohort_resp.text
    new_cohort_id = new_cohort_resp.json()["id"]

    me2 = (await client.get("/access-grants/me", headers=inst_h)).json()
    assert me2["effective_cohort_modes"][new_cohort_id] == "lms"

    # Instructor can read/edit the new cohort's override immediately.
    ov_resp = await client.get(f"/lms/admin/cohorts/{new_cohort_id}/program-override", headers=inst_h)
    assert ov_resp.status_code == 200
    assert ov_resp.json()["can_edit"] is True

    # Program LMS grant still blocks editing Program metadata on /sessions/programs.
    assert (
        await client.patch(
            f"/sessions/programs/{prog_a.id}",
            json={"name": "Nope"},
            headers=inst_h,
        )
    ).status_code == 403


@pytest.mark.asyncio
async def test_program_and_cohort_operations_grants_parity_and_precedence(db, client):
    w = await _seed_world(db)
    ops_h = _headers(w["ops"])
    inst_h = _headers(w["inst"])
    prog_a = w["prog_a"]
    prog_b = w["prog_b"]
    cohort_a = w["cohort_a"]
    cohort_b = w["cohort_b"]

    # 1. Start with Program A = lms AND Cohort A = operations (cohort ops beats program lms).
    await client.put(
        f"/access-grants/programs/{prog_a.id}",
        json={"user_id": str(w["inst"].id), "mode": "lms", "can_author_courses": False},
        headers=ops_h,
    )
    await client.put(
        f"/access-grants/cohorts/{cohort_a.id}",
        json={"user_id": str(w["inst"].id), "mode": "operations", "can_author_courses": False},
        headers=ops_h,
    )
    me = (await client.get("/access-grants/me", headers=inst_h)).json()
    assert me["has_ops_grant"] is True
    assert me["effective_cohort_modes"][str(cohort_a.id)] == "operations"

    # Scoped cohorts list contains Cohort A, excludes Cohort B.
    cohorts_list = await client.get("/sessions/cohorts?management_mode=all", headers=inst_h)
    assert cohorts_list.status_code == 200, cohorts_list.text
    cohort_ids = {c["id"] for c in cohorts_list.json()}
    assert str(cohort_a.id) in cohort_ids
    assert str(cohort_b.id) not in cohort_ids

    # Cohort Ops grantee has Ops parity inside Cohort A (edit cohort, read kits defaults).
    patch_cohort_a = await client.patch(
        f"/sessions/cohorts/{cohort_a.id}",
        json={"name": "Alpha Cohort 1 Updated"},
        headers=inst_h,
    )
    assert patch_cohort_a.status_code == 200, patch_cohort_a.text
    assert patch_cohort_a.json()["name"] == "Alpha Cohort 1 Updated"

    kits_resp = await client.get(f"/inventory/cohorts/{cohort_a.id}/kits-defaults", headers=inst_h)
    assert kits_resp.status_code == 200, kits_resp.text

    # Cohort B remains forbidden.
    assert (
        await client.patch(
            f"/sessions/cohorts/{cohort_b.id}",
            json={"name": "Blocked"},
            headers=inst_h,
        )
    ).status_code == 403

    # With only program=lms, creating a cohort in Program A is still 403.
    assert (
        await client.post(
            "/sessions/cohorts",
            json={"program_id": str(prog_a.id), "name": "Not Yet Allowed"},
            headers=inst_h,
        )
    ).status_code == 403

    # 2. Upgrade Program A grant to operations -> full Program & new-cohort Ops parity on Program A.
    await client.put(
        f"/access-grants/programs/{prog_a.id}",
        json={"user_id": str(w["inst"].id), "mode": "operations", "can_author_courses": False},
        headers=ops_h,
    )

    patch_prog_a = await client.patch(
        f"/sessions/programs/{prog_a.id}",
        json={"name": "Alpha CubeSat Updated"},
        headers=inst_h,
    )
    assert patch_prog_a.status_code == 200, patch_prog_a.text

    create_in_a = await client.post(
        "/sessions/cohorts",
        json={"program_id": str(prog_a.id), "name": "Alpha Instructor-Created Cohort"},
        headers=inst_h,
    )
    assert create_in_a.status_code == 201, create_in_a.text

    # Creating in unrelated Program B is still 403.
    assert (
        await client.post(
            "/sessions/cohorts",
            json={"program_id": str(prog_b.id), "name": "Forbidden Beta Cohort"},
            headers=inst_h,
        )
    ).status_code == 403

    # Program A certificate templates & openings defaults are accessible too.
    assert (
        await client.get(f"/sessions/programs/{prog_a.id}/openings-defaults", headers=inst_h)
    ).status_code == 200
    assert (
        await client.get(f"/sessions/programs/{prog_b.id}/openings-defaults", headers=inst_h)
    ).status_code == 403


@pytest.mark.asyncio
async def test_can_author_courses_allows_own_master_content_only(db, client):
    w = await _seed_world(db)
    ops_h = _headers(w["ops"])
    inst_h = _headers(w["inst"])

    await client.put(
        f"/access-grants/cohorts/{w['cohort_a'].id}",
        json={"user_id": str(w["inst"].id), "mode": "lms", "can_author_courses": True},
        headers=ops_h,
    )

    # Can create an own master course.
    create_course = await client.post(
        "/lms/admin/courses",
        json={"title": "Instructor Authored Course", "track": "payload", "level": "intermediate"},
        headers=inst_h,
    )
    assert create_course.status_code == 201, create_course.text
    own_course_id = create_course.json()["id"]

    # Can edit own course, CANNOT edit Ops's course_1.
    patch_own = await client.patch(
        f"/lms/admin/courses/{own_course_id}",
        json={"title": "Instructor Authored Course v2"},
        headers=inst_h,
    )
    assert patch_own.status_code == 200, patch_own.text

    assert (
        await client.patch(
            f"/lms/admin/courses/{w['course_1'].id}",
            json={"title": "Hijacked Course"},
            headers=inst_h,
        )
    ).status_code == 404


@pytest.mark.asyncio
async def test_legacy_cohort_editors_endpoint_syncs_and_revokes_cleanly(db, client):
    w = await _seed_world(db)
    ops_h = _headers(w["ops"])
    inst_h = _headers(w["inst"])
    cohort_a = w["cohort_a"]

    # Grant via legacy /lms/admin/cohorts/{id}/editors endpoint.
    resp = await client.post(
        f"/lms/admin/cohorts/{cohort_a.id}/editors",
        json={"user_id": str(w["inst"].id)},
        headers=ops_h,
    )
    assert resp.status_code == 201, resp.text

    grant_row = await db.scalar(
        select(ScopedAccessGrant).where(
            ScopedAccessGrant.cohort_id == cohort_a.id,
            ScopedAccessGrant.user_id == w["inst"].id,
        )
    )
    assert grant_row is not None
    assert grant_row.mode == "lms"

    # Admin overview lists it cleanly; revoking via /access-grants/admin/{id} clears both tables.
    overview = (await client.get("/access-grants/admin", headers=ops_h)).json()
    assert any(g["id"] == str(grant_row.id) for g in overview["grants"])

    del_resp = await client.delete(f"/access-grants/admin/{grant_row.id}", headers=ops_h)
    assert del_resp.status_code == 204

    assert (
        await db.scalar(
            select(CohortLmsEditor).where(
                CohortLmsEditor.cohort_id == cohort_a.id,
                CohortLmsEditor.user_id == w["inst"].id,
            )
        )
    ) is None
    assert (await client.get("/access-grants/me", headers=inst_h)).json()["has_any_grant"] is False


@pytest.mark.asyncio
async def test_granted_instructor_can_author_shared_quiz_bank(db, client):
    """A scoped LMS grant is enough to build a quiz (the shared Quiz Bank),
    even with `can_author_courses=False` — the checklist item form opens the
    bank inline so the instructor can create the quiz they're attaching.
    Ungranted instructors still get 403, and no platform role is required."""
    w = await _seed_world(db)
    ops_h = _headers(w["ops"])
    inst_h = _headers(w["inst"])
    other_h = _headers(w["other_inst"])

    grant_resp = await client.put(
        f"/access-grants/cohorts/{w['cohort_a'].id}",
        json={"user_id": str(w["inst"].id), "mode": "lms", "can_author_courses": False},
        headers=ops_h,
    )
    assert grant_resp.status_code == 200, grant_resp.text

    question_payload = {
        "topic": "Orbits",
        "difficulty": "Easy",
        "time_limit_seconds": 30,
        "prompt": "What keeps a satellite in orbit?",
        "options": [
            {"text": "Gravity", "is_correct": True},
            {"text": "Magnetism", "is_correct": False},
        ],
    }

    # Ungranted instructor: still locked out of both read and write.
    denied = await client.post("/lms/admin/cohort-quiz/questions", json=question_payload, headers=other_h)
    assert denied.status_code == 403, denied.text
    assert (await client.get("/lms/admin/cohort-quiz/templates", headers=other_h)).status_code == 403

    # Granted instructor: create a question, a template, and pin the question.
    q_resp = await client.post("/lms/admin/cohort-quiz/questions", json=question_payload, headers=inst_h)
    assert q_resp.status_code == 201, q_resp.text
    question_id = q_resp.json()["id"]

    t_resp = await client.post(
        "/lms/admin/cohort-quiz/templates",
        json={"name": "Cohort A check-in", "description": None},
        headers=inst_h,
    )
    assert t_resp.status_code == 201, t_resp.text
    template_id = t_resp.json()["id"]

    add_resp = await client.post(
        f"/lms/admin/cohort-quiz/templates/{template_id}/questions",
        json={"question_id": question_id},
        headers=inst_h,
    )
    assert add_resp.status_code == 201, add_resp.text
    assert add_resp.json()["question_count"] == 1

    # And the new shared template is selectable on their cohort's checklist.
    detail = await client.get(f"/lms/admin/cohort-quiz/templates/{template_id}", headers=inst_h)
    assert detail.status_code == 200, detail.text
    assert detail.json()["questions"][0]["question"]["id"] == question_id
