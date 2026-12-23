"""Tests for per-cohort `organization_access_mode` ('manage' | 'read_only')."""

from __future__ import annotations

from datetime import date
import uuid

import pytest

from app.core.security import create_access_token
from app.models.lms.program import LmsProgram, LmsProgramItem
from app.models.scoped_access import ScopedAccessGrant
from app.models.sessions.cohort import Cohort
from app.models.sessions.delivery_role import DeliveryRole
from app.models.sessions.program import Program
from app.models.sessions.registration import Registration
from app.models.sessions.session import Session, SessionInstructor
from app.models.spine.contact import Contact
from app.models.spine.organization import Organization
from app.models.user import User


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role_values)}"}


async def _make_user(
    db,
    *,
    roles: list[str],
    full_name: str,
    organization_id=None,
    org_role: str | None = None,
    org_roles: list[str] | None = None,
) -> User:
    contact = Contact(
        id=uuid.uuid4(),
        full_name=full_name,
        email=f"ro-{uuid.uuid4().hex[:8]}@example.com",
        contact_roles=[],
        secondary_phones=[],
        preferred_language="en",
        lifecycle_stage="lead",
    )
    db.add(contact)
    await db.flush()

    user = User(
        id=uuid.uuid4(),
        full_name=full_name,
        email=f"rou-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",
        roles=roles,
        status="active",
        contact_id=contact.id,
        organization_id=organization_id,
        org_role=org_role,
        org_roles=org_roles if org_roles is not None else ([org_role] if org_role else []),
    )
    db.add(user)
    await db.flush()
    return user


async def _seed_world(db):
    ops = await _make_user(db, roles=["operations"], full_name="Ops User")
    owner = await _make_user(
        db,
        roles=["organization"],
        full_name="Partner Owner",
        org_role="owner",
        org_roles=["owner"],
    )
    org = Organization(
        id=uuid.uuid4(),
        name_latin=f"Partner Org {uuid.uuid4().hex[:6]}",
        org_type="university",
        country="uae",
        city="Dubai",
        owner_user_id=owner.id,
        is_approved=True,
        can_publish_events=True,
        can_author_courses=True,
        max_programs=10,
        max_cohorts=10,
        max_students_per_cohort=50,
    )
    db.add(org)
    await db.flush()
    owner.organization_id = org.id

    coord = await _make_user(
        db,
        roles=["organization"],
        full_name="Partner Coord",
        organization_id=org.id,
        org_role="coordinator",
        org_roles=["coordinator"],
    )
    partner_instructor = await _make_user(
        db,
        roles=["organization", "instructor"],
        full_name="Partner Instructor",
        organization_id=org.id,
        org_role="coordinator",
        org_roles=["coordinator"],
    )
    scoped_grantee = await _make_user(
        db,
        roles=["instructor"],
        full_name="Scoped Ops User",
    )

    program = Program(
        id=uuid.uuid4(),
        name="Partner Robotics",
        code=f"PR-{uuid.uuid4().hex[:5]}",
        program_type="course",
        pricing_model="free",
        organization_id=org.id,
        active=True,
    )
    db.add(program)
    await db.flush()

    lms_prog = LmsProgram(
        id=uuid.uuid4(),
        program_id=program.id,
        name="Partner Robotics LMS",
    )
    db.add(lms_prog)
    await db.flush()
    db.add(
        LmsProgramItem(
            id=uuid.uuid4(),
            owner_type="program",
            owner_id=lms_prog.id,
            position=1,
            item_type="lesson",
            title="Intro Lesson",
        )
    )

    ro_cohort = Cohort(
        id=uuid.uuid4(),
        program_id=program.id,
        name="Read-Only Cohort",
        organization_id=org.id,
        management_mode="partner",
        organization_access_mode="read_only",
        status="registration_open",
        visibility="private",
    )
    manage_cohort = Cohort(
        id=uuid.uuid4(),
        program_id=program.id,
        name="Manageable Cohort",
        organization_id=org.id,
        management_mode="partner",
        organization_access_mode="manage",
        status="registration_open",
        visibility="private",
    )
    db.add_all([ro_cohort, manage_cohort])
    await db.flush()

    ro_session = Session(
        id=uuid.uuid4(),
        cohort_id=ro_cohort.id,
        meeting_date=date(2026, 12, 30),
        title="RO Session 1",
    )
    db.add(ro_session)
    await db.flush()

    delivery_role = DeliveryRole(
        id=uuid.uuid4(),
        name=f"Lead {uuid.uuid4().hex[:5]}",
        sort_order=1,
    )
    db.add(delivery_role)
    await db.flush()

    db.add(
        SessionInstructor(
            id=uuid.uuid4(),
            session_id=ro_session.id,
            user_id=partner_instructor.id,
            role_id=delivery_role.id,
        )
    )

    student_contact = Contact(
        id=uuid.uuid4(),
        full_name="Student One",
        email=f"st-{uuid.uuid4().hex[:8]}@example.com",
        contact_roles=["student"],
        secondary_phones=[],
        preferred_language="en",
        lifecycle_stage="lead",
    )
    db.add(student_contact)
    await db.flush()

    ro_reg = Registration(
        id=uuid.uuid4(),
        cohort_id=ro_cohort.id,
        contact_id=student_contact.id,
        status="registered",
        registered_via="admin",
        ticket_token=f"tok-{uuid.uuid4().hex[:10]}",
    )
    db.add(ro_reg)

    db.add(
        ScopedAccessGrant(
            id=uuid.uuid4(),
            user_id=scoped_grantee.id,
            cohort_id=ro_cohort.id,
            mode="operations",
            created_by_user_id=ops.id,
        )
    )
    await db.flush()
    return {
        "ops": ops,
        "owner": owner,
        "coord": coord,
        "partner_instructor": partner_instructor,
        "scoped_grantee": scoped_grantee,
        "org": org,
        "program": program,
        "ro_cohort": ro_cohort,
        "manage_cohort": manage_cohort,
        "ro_session": ro_session,
        "ro_reg": ro_reg,
    }


@pytest.mark.asyncio
async def test_per_cohort_organization_access_mode_enforcement(client, db_session):
    w = await _seed_world(db_session)
    ro_id = str(w["ro_cohort"].id)
    manage_id = str(w["manage_cohort"].id)
    sess_id = str(w["ro_session"].id)
    reg_id = str(w["ro_reg"].id)

    # 1. Partner owner cannot set organization_access_mode on create or update
    r = await client.post(
        "/organization/cohorts",
        headers=_headers(w["owner"]),
        json={
            "program_id": str(w["program"].id),
            "name": "Attempt RO",
            "organization_access_mode": "read_only",
        },
    )
    assert r.status_code == 403

    r = await client.patch(
        f"/sessions/cohorts/{manage_id}",
        headers=_headers(w["owner"]),
        json={"organization_access_mode": "read_only"},
    )
    assert r.status_code == 403

    r = await client.patch(
        f"/organization/cohorts/{ro_id}",
        headers=_headers(w["owner"]),
        json={"organization_access_mode": "manage"},
    )
    assert r.status_code == 403

    # 2. Partner owner CAN read the read_only cohort, sessions, and roster
    assert (await client.get(f"/sessions/cohorts/{ro_id}", headers=_headers(w["owner"]))).status_code == 200
    assert (await client.get(f"/sessions/cohorts/{ro_id}/sessions", headers=_headers(w["owner"]))).status_code == 200
    assert (await client.get(f"/sessions/{sess_id}/delivery", headers=_headers(w["owner"]))).status_code == 200

    # 3. Partner owner & coordinator CANNOT mutate the read_only cohort
    for actor in (w["owner"], w["coord"]):
        r = await client.patch(
            f"/sessions/cohorts/{ro_id}",
            headers=_headers(actor),
            json={"name": "Hacked Name"},
        )
        assert r.status_code == 403
        assert "view-only" in r.json()["detail"].lower()

        r = await client.patch(
            f"/organization/cohorts/{ro_id}",
            headers=_headers(actor),
            json={"name": "Hacked Name"},
        )
        assert r.status_code == 403
        assert "view-only" in r.json()["detail"].lower()

        r = await client.post(
            f"/sessions/cohorts/{ro_id}/sessions",
            headers=_headers(actor),
            json={"meeting_date": "2027-01-05"},
        )
        assert r.status_code == 403

        r = await client.post(
            f"/lms/admin/cohorts/{ro_id}/program-override/items",
            headers=_headers(actor),
            json={"item_type": "submission", "title": "Sneaky", "submission_prompt": "Test"},
        )
        assert r.status_code == 403

        r = await client.post(
            f"/lms/instructor/cohorts/{ro_id}/program-override/items",
            headers=_headers(actor),
            json={"item_type": "mission_run", "title": "Sneaky Mission"},
        )
        assert r.status_code == 403

    # 4. Partner instructor assigned to read_only cohort cannot deliver/mark attendance
    r = await client.post(
        f"/sessions/{sess_id}/delivery/start",
        headers=_headers(w["partner_instructor"]),
    )
    assert r.status_code == 403

    r = await client.put(
        f"/sessions/{sess_id}/delivery/attendance/{reg_id}",
        headers=_headers(w["partner_instructor"]),
        json={"att_status": "present"},
    )
    assert r.status_code == 403

    # 5. Same partner owner CAN still edit the sibling 'manage' cohort
    r = await client.patch(
        f"/sessions/cohorts/{manage_id}",
        headers=_headers(w["owner"]),
        json={"name": "Updated Manageable Cohort"},
    )
    assert r.status_code == 200
    assert r.json()["name"] == "Updated Manageable Cohort"

    # 6. Ops & scoped operations grantee remain exempt on the read_only cohort
    r = await client.patch(
        f"/sessions/cohorts/{ro_id}",
        headers=_headers(w["scoped_grantee"]),
        json={"notes": "Scoped ops note"},
    )
    assert r.status_code == 200

    # 7. Ops can toggle read_only -> manage, unlocking partner edits
    r = await client.patch(
        f"/sessions/cohorts/{ro_id}",
        headers=_headers(w["ops"]),
        json={"organization_access_mode": "manage"},
    )
    assert r.status_code == 200
    assert r.json()["organization_access_mode"] == "manage"

    r = await client.patch(
        f"/sessions/cohorts/{ro_id}",
        headers=_headers(w["owner"]),
        json={"name": "Now Editable"},
    )
    assert r.status_code == 200
    assert r.json()["name"] == "Now Editable"
