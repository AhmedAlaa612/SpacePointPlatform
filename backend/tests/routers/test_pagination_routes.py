"""Comprehensive tests for the shared pagination helper and all `/paged` routes."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone

import pytest

from app.core.security import create_access_token, get_password_hash
from app.models.announcement import Announcement
from app.models.application import Application
from app.models.inventory.item import Item
from app.models.inventory.vendor import Vendor
from app.models.lms.course import Course
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.sessions.registration import Registration
from app.models.spine.contact import Contact
from app.models.team import Team, TeamMember
from app.models.user import User
from app.schemas.pagination import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    build_page,
    clamp_pagination,
    slice_page,
    total_pages_for,
)


_TEST_PW_HASH = get_password_hash("TestPass123!")


def _headers(user: User) -> dict[str, str]:
    token = create_access_token(user.id, list(user.role_values))
    return {"Authorization": f"Bearer {token}"}


async def _make_user(
    db,
    *,
    email: str,
    full_name: str,
    roles: list[str],
    status: str = "active",
) -> User:
    u = User(
        id=uuid.uuid4(),
        email=email,
        full_name=full_name,
        password_hash=_TEST_PW_HASH,
        roles=roles,
        status=status,
    )
    db.add(u)
    await db.flush()
    return u


def test_pagination_helper_primitives():
    assert DEFAULT_PAGE_SIZE == 20
    assert MAX_PAGE_SIZE == 100
    assert clamp_pagination(0, 0) == (1, 20, 0)
    assert clamp_pagination(2, 20) == (2, 20, 20)
    assert clamp_pagination(1, 500) == (1, 100, 0)
    assert total_pages_for(0, 20) == 1
    assert total_pages_for(20, 20) == 1
    assert total_pages_for(21, 20) == 2

    page = build_page(["a", "b"], total=25, page=1, page_size=20)
    assert page["total"] == 25
    assert page["total_pages"] == 2
    assert page["items"] == ["a", "b"]

    sliced = slice_page(list(range(25)), page=2, page_size=20)
    assert sliced["items"] == [20, 21, 22, 23, 24]
    assert sliced["total"] == 25
    assert sliced["total_pages"] == 2


@pytest.mark.asyncio
async def test_users_and_students_paged(client, db):
    tag = uuid.uuid4().hex[:8]
    admin = await _make_user(
        db,
        email=f"pg-admin-{tag}@test.local",
        full_name="Pagination Admin",
        roles=["admin"],
    )
    for i in range(25):
        await _make_user(
            db,
            email=f"pg-stu-{tag}-{i:02d}@test.local",
            full_name=f"Paginated Student {tag} {i:02d}",
            roles=["student"],
        )

    # Page 1 (default 20) filtered by unique tag
    r1 = await client.get(
        f"/admin/users/paged?view=students&q={tag}",
        headers=_headers(admin),
    )
    assert r1.status_code == 200, r1.text
    d1 = r1.json()
    assert d1["total"] == 25
    assert d1["page"] == 1
    assert d1["page_size"] == 20
    assert d1["total_pages"] == 2
    assert len(d1["items"]) == 20

    # Page 2 returns remaining 5
    r2 = await client.get(
        f"/admin/users/paged?view=students&q={tag}&page=2&page_size=20",
        headers=_headers(admin),
    )
    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["total"] == 25
    assert len(d2["items"]) == 5

    # LMS students paged also splits 25 -> 20 + 5
    s1 = await client.get(
        f"/lms/admin/students/paged?q={tag}&page=1&page_size=20",
        headers=_headers(admin),
    )
    assert s1.status_code == 200, s1.text
    sd1 = s1.json()
    assert sd1["total"] == 25
    assert sd1["total_pages"] == 2
    assert len(sd1["items"]) == 20

    s2 = await client.get(
        f"/lms/admin/students/paged?q={tag}&page=2&page_size=20",
        headers=_headers(admin),
    )
    assert s2.status_code == 200
    assert len(s2.json()["items"]) == 5


@pytest.mark.asyncio
async def test_cohorts_registrations_and_teams_paged(client, db):
    tag = uuid.uuid4().hex[:8]
    admin = await _make_user(
        db,
        email=f"pg-ops-{tag}@test.local",
        full_name="Pagination Ops",
        roles=["admin", "operations"],
    )

    program = Program(
        id=uuid.uuid4(),
        name=f"PG Program {tag}",
        code=f"PG{tag[:4].upper()}",
        program_type="competition",
        pricing_model="free",
    )
    db.add(program)
    await db.flush()

    completed_cohort = Cohort(
        id=uuid.uuid4(),
        program_id=program.id,
        name=f"Completed Cohort {tag}",
        status="completed",
        management_mode="spacepoint",
    )
    running_cohort = Cohort(
        id=uuid.uuid4(),
        program_id=program.id,
        name=f"Running Cohort {tag}",
        status="running",
        management_mode="spacepoint",
    )
    db.add_all([completed_cohort, running_cohort])
    await db.flush()

    # Running cohort must sort ahead of completed cohort on page 1
    cr = await client.get(
        f"/sessions/cohorts/paged?q={tag}&page=1&page_size=20",
        headers=_headers(admin),
    )
    assert cr.status_code == 200, cr.text
    cd = cr.json()
    assert cd["total"] == 2
    assert cd["items"][0]["status"] == "running"
    assert cd["items"][1]["status"] == "completed"

    # Seed 23 registrations on running_cohort
    for i in range(23):
        contact = Contact(
            id=uuid.uuid4(),
            full_name=f"Reg Learner {tag} {i:02d}",
            email=f"pg-reg-{tag}-{i:02d}@test.local",
            contact_roles=["student"],
        )
        db.add(contact)
        await db.flush()
        db.add(
            Registration(
                id=uuid.uuid4(),
                cohort_id=running_cohort.id,
                contact_id=contact.id,
                status="registered",
                registered_via="desk",
                ticket_token=f"pg-tk-{tag}-{i:02d}",
            )
        )
    await db.flush()

    rr1 = await client.get(
        f"/sessions/cohorts/{running_cohort.id}/registrations/paged?page=1&page_size=20",
        headers=_headers(admin),
    )
    assert rr1.status_code == 200, rr1.text
    rd1 = rr1.json()
    assert rd1["total"] == 23
    assert rd1["total_pages"] == 2
    assert len(rd1["items"]) == 20

    rr2 = await client.get(
        f"/sessions/cohorts/{running_cohort.id}/registrations/paged?page=2&page_size=20",
        headers=_headers(admin),
    )
    assert rr2.status_code == 200
    assert len(rr2.json()["items"]) == 3

    # Seed 5 competition teams with members and verify page_size=2
    for i in range(5):
        member_user = await _make_user(
            db,
            email=f"pg-tm-{tag}-{i}@test.local",
            full_name=f"Team Member {tag} {i}",
            roles=["student"],
        )
        team = Team(
            id=uuid.uuid4(),
            cohort_id=running_cohort.id,
            name=f"PG Team {tag} {i}",
        )
        db.add(team)
        await db.flush()
        db.add(TeamMember(team_id=team.id, user_id=member_user.id))
    await db.flush()

    tr1 = await client.get(
        f"/competitions/admin/cohorts/{running_cohort.id}/teams/paged?page=1&page_size=2",
        headers=_headers(admin),
    )
    assert tr1.status_code == 200, tr1.text
    td1 = tr1.json()
    assert td1["total"] == 5
    assert td1["total_pages"] == 3
    assert len(td1["items"]) == 2
    assert len(td1["items"][0]["member_ids"]) == 1


@pytest.mark.asyncio
async def test_all_paged_routes_resolve_and_return_envelope(client, db):
    """Smoke-test every `/paged` route to guarantee FastAPI route ordering (no UUID path collision)
    and consistent `PaginatedResponse` envelopes."""
    tag = uuid.uuid4().hex[:8]
    admin = await _make_user(
        db,
        email=f"pg-smoke-{tag}@test.local",
        full_name="Pagination Smoke Admin",
        roles=["admin", "operations", "coo"],
    )

    # Seed 1 vendor, 1 item, 1 application, 1 announcement for non-empty hits
    db.add(Vendor(id=uuid.uuid4(), name=f"PG Vendor {tag}", is_active=True))
    db.add(Item(id=uuid.uuid4(), name=f"PG Item {tag}", category="electronics", returnable_default=False))
    db.add(
        Application(
            id=uuid.uuid4(),
            role="ambassador",
            full_name=f"PG Applicant {tag}",
            email=f"pg-app-{tag}@test.local",
            password_hash=_TEST_PW_HASH,
            status="pending",
        )
    )
    db.add(
        Announcement(
            id=uuid.uuid4(),
            title=f"PG Announcement {tag}",
            subject=f"PG Subject {tag}",
            theme="dark",
            eyebrow="UPDATE",
            headline="Hello",
            status="draft",
            created_by_user_id=admin.id,
        )
    )
    course = Course(
        id=uuid.uuid4(),
        title=f"PG Course {tag}",
        created_by=admin.id,
    )
    db.add(course)
    await db.flush()

    cp = await client.get(
        f"/lms/admin/progress/courses/paged?course_id={course.id}&page=1&page_size=20",
        headers=_headers(admin),
    )
    assert cp.status_code == 200, cp.text
    cp_body = cp.json()
    assert cp_body["page"] == 1
    assert cp_body["page_size"] == 20
    assert cp_body["total"] == 0
    assert cp_body["total_pages"] == 1

    paged_endpoints = [
        "/admin/users/paged?page=1&page_size=20",
        "/lms/admin/students/paged?page=1&page_size=20",
        "/missions/admin/teams/paged?page=1&page_size=20",
        "/inventory/clients/individuals/paged?page=1&page_size=20",
        f"/inventory/vendors/paged?q={tag}&page=1&page_size=20",
        "/inventory/commercial-docs/paged?page=1&page_size=20",
        "/inventory/procurement/paged?page=1&page_size=20",
        "/inventory/tickets/paged?page=1&page_size=20",
        "/inventory/coverages/paged?page=1&page_size=20",
        f"/inventory/items/paged?q={tag}&page=1&page_size=20",
        "/admin/shop/orders/paged?page=1&page_size=20",
        "/admin/website/estimator/requests/paged?page=1&page_size=20",
        "/sessions/cohorts/paged?page=1&page_size=20",
        "/instructors/admin/instructors/paged?page=1&page_size=20",
        "/instructor-assessment/performance/paged?page=1&page_size=20",
        "/instructors/admin/payments/letters/paged?page=1&page_size=20",
        f"/admin/applications/paged?q={tag}&page=1&page_size=20",
        "/admin/website/organizations/paged?page=1&page_size=20",
        f"/admin/announcements/paged?search={tag}&page=1&page_size=20",
    ]

    for url in paged_endpoints:
        resp = await client.get(url, headers=_headers(admin))
        assert resp.status_code == 200, f"{url} returned {resp.status_code}: {resp.text}"
        body = resp.json()
        assert isinstance(body.get("items"), list), f"{url} missing items list"
        assert isinstance(body.get("total"), int), f"{url} missing int total"
        assert body.get("page") == 1, f"{url} wrong page"
        assert body.get("page_size") == 20, f"{url} wrong page_size"
        assert isinstance(body.get("total_pages"), int) and body["total_pages"] >= 1, f"{url} wrong total_pages"
