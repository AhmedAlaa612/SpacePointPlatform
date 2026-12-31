"""Focused tests for optional team-member CC on cohort & competition invitations:
- Classification rule: user holds at least one role other than student/applicant/bd_applicant
- Tenant scoping: partner org managers only see/CC their own org's team members
- Per-email CC (`cc_mode="each"`) vs single summary email (`cc_mode="summary"`)
- Security invariant: password-setup onboarding emails never receive `Cc:` headers
- `send_email` header normalization & `.local` filtering
"""

from __future__ import annotations

import uuid

import pytest

from app.core.security import create_access_token
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.spine.organization import Organization
from app.models.team import Team
from app.models.user import User
from app.services import email as email_service
from app.services.competitions import progression as progression_service
from app.services.sessions import registration as registration_service
from app.services.teams import create_team


def _auth_headers(user: User) -> dict[str, str]:
    token = create_access_token(str(user.id), user.role_values)
    return {"Authorization": f"Bearer {token}"}


async def _make_cohort(db, *, org_id: uuid.UUID | None = None, name: str = "Hands-On Cohort") -> tuple[Program, Cohort]:
    program = Program(
        id=uuid.uuid4(),
        code=f"CC-{uuid.uuid4().hex[:8]}",
        name="Hands-On Program",
        program_type="workshop",
        pricing_model="free",
        active=True,
        organization_id=org_id,
    )
    db.add(program)
    await db.flush()
    cohort = Cohort(
        id=uuid.uuid4(),
        program_id=program.id,
        name=name,
        status="registration_open",
        visibility="public",
        organization_id=org_id,
    )
    db.add(cohort)
    await db.flush()
    return program, cohort


@pytest.mark.asyncio
async def test_cc_recipients_classification_and_search_for_spacepoint(db, client, operations_headers):
    tag = uuid.uuid4().hex[:6]
    _, cohort = await _make_cohort(db)

    u_ops = User(
        id=uuid.uuid4(), full_name=f"Rayan Ops {tag}", email=f"rayan-{tag}@example.com",
        password_hash="x", roles=["operations"], status="active",
    )
    u_dual = User(
        id=uuid.uuid4(), full_name=f"Dual Student Intern {tag}", email=f"dual-{tag}@example.com",
        password_hash="x", roles=["student", "intern"], status="active",
    )
    u_student = User(
        id=uuid.uuid4(), full_name=f"Pure Student {tag}", email=f"student-{tag}@example.com",
        password_hash="x", roles=["student"], status="active",
    )
    u_applicant = User(
        id=uuid.uuid4(), full_name=f"Pure Applicant {tag}", email=f"applicant-{tag}@example.com",
        password_hash="x", roles=["applicant"], status="active",
    )
    u_both_excl = User(
        id=uuid.uuid4(), full_name=f"Student Applicant {tag}", email=f"studapp-{tag}@example.com",
        password_hash="x", roles=["student", "applicant"], status="active",
    )
    u_bd_app = User(
        id=uuid.uuid4(), full_name=f"BD Applicant {tag}", email=f"bdapp-{tag}@example.com",
        password_hash="x", roles=["bd_applicant"], status="active",
    )
    u_inactive = User(
        id=uuid.uuid4(), full_name=f"Inactive Ops {tag}", email=f"inactive-{tag}@example.com",
        password_hash="x", roles=["operations"], status="inactive",
    )
    db.add_all([u_ops, u_dual, u_student, u_applicant, u_both_excl, u_bd_app, u_inactive])
    await db.commit()

    resp = await client.get(
        f"/sessions/cohorts/{cohort.id}/cc-recipients",
        params={"q": tag},
        headers=operations_headers,
    )
    assert resp.status_code == 200, resp.text
    ids = {row["id"] for row in resp.json()}
    assert str(u_ops.id) in ids
    assert str(u_dual.id) in ids
    assert str(u_student.id) not in ids
    assert str(u_applicant.id) not in ids
    assert str(u_both_excl.id) not in ids
    assert str(u_bd_app.id) not in ids
    assert str(u_inactive.id) not in ids


@pytest.mark.asyncio
async def test_cc_recipients_tenant_scoping_for_partner_organization(db, client):
    tag = uuid.uuid4().hex[:6]

    org_owner = User(
        id=uuid.uuid4(), full_name=f"Org Owner {tag}", email=f"owner-{tag}@example.com",
        password_hash="x", roles=["organization"], org_role="owner", org_roles=["owner"], status="active",
    )
    other_owner = User(
        id=uuid.uuid4(), full_name=f"Other Owner {tag}", email=f"other-owner-{tag}@example.com",
        password_hash="x", roles=["organization"], org_role="owner", org_roles=["owner"], status="active",
    )
    sp_ops = User(
        id=uuid.uuid4(), full_name=f"SP Ops {tag}", email=f"sp-ops-{tag}@example.com",
        password_hash="x", roles=["operations"], status="active",
    )
    db.add_all([org_owner, other_owner, sp_ops])
    await db.flush()

    org = Organization(
        id=uuid.uuid4(), name_latin=f"Org Alpha {tag}", org_type="school", owner_user_id=org_owner.id, is_approved=True,
    )
    other_org = Organization(
        id=uuid.uuid4(), name_latin=f"Org Beta {tag}", org_type="school", owner_user_id=other_owner.id, is_approved=True,
    )
    db.add_all([org, other_org])
    await db.flush()

    org_owner.organization_id = org.id
    other_owner.organization_id = other_org.id

    org_coord = User(
        id=uuid.uuid4(), full_name=f"Org Coord {tag}", email=f"coord-{tag}@example.com",
        password_hash="x", roles=["organization"], organization_id=org.id,
        org_role="coordinator", org_roles=["coordinator"], status="active",
    )
    org_student = User(
        id=uuid.uuid4(), full_name=f"Org Student {tag}", email=f"orgstud-{tag}@example.com",
        password_hash="x", roles=["student"], organization_id=org.id, status="active",
    )
    other_member = User(
        id=uuid.uuid4(), full_name=f"Other Coord {tag}", email=f"other-coord-{tag}@example.com",
        password_hash="x", roles=["organization"], organization_id=other_org.id,
        org_role="coordinator", org_roles=["coordinator"], status="active",
    )
    db.add_all([org_coord, org_student, other_member])
    _, cohort = await _make_cohort(db, org_id=org.id)
    await db.commit()

    resp = await client.get(
        f"/sessions/cohorts/{cohort.id}/cc-recipients",
        headers=_auth_headers(org_owner),
    )
    assert resp.status_code == 200, resp.text
    ids = {row["id"] for row in resp.json()}
    assert str(org_owner.id) in ids
    assert str(org_coord.id) in ids
    assert str(org_student.id) not in ids
    assert str(other_member.id) not in ids
    assert str(sp_ops.id) not in ids

    # Trying to CC a user from another org or a pure student must be rejected (422)
    bad = await client.post(
        f"/sessions/cohorts/{cohort.id}/registrations",
        json={
            "student_name": "Attempt Student",
            "email": f"attempt-{tag}@example.com",
            "phone": "050 123 4567",
            "cc_user_ids": [str(other_member.id)],
            "cc_mode": "each",
        },
        headers=_auth_headers(org_owner),
    )
    assert bad.status_code == 422


@pytest.mark.asyncio
async def test_desk_register_cc_each_vs_summary_and_no_password_link_cc(db, client, operations_headers, monkeypatch):
    tag = uuid.uuid4().hex[:6]
    _, cohort = await _make_cohort(db)

    teammate = User(
        id=uuid.uuid4(), full_name=f"Ops Teammate {tag}", email=f"teammate-{tag}@example.com",
        password_hash="x", roles=["operations"], status="active",
    )
    db.add(teammate)
    await db.commit()

    enqueued: list[tuple] = []
    sent_emails: list[dict] = []

    async def fake_enqueue(arq_redis, job_name, *args, **kwargs):
        enqueued.append((job_name, args, kwargs))
        return "queued"

    async def fake_try_send_email(to: str, subject: str, body: str, **kwargs):
        sent_emails.append({"to": to, "subject": subject, "body": body, "kwargs": kwargs})
        return True

    from app.routers.sessions import cohorts as cohorts_router
    from app.services import email_cc as email_cc_service
    from app.services.lms import ops_integration as lms_ops

    monkeypatch.setattr(cohorts_router, "safe_enqueue", fake_enqueue)
    monkeypatch.setattr(email_cc_service, "try_send_email", fake_try_send_email)
    monkeypatch.setattr(lms_ops, "try_send_email", fake_try_send_email)

    # 1. Per-email CC with ticket + onboarding: ticket job gets cc_emails, password-set email NEVER gets cc
    r1 = await client.post(
        f"/sessions/cohorts/{cohort.id}/registrations",
        json={
            "student_name": "Student One",
            "email": f"s1-{tag}@example.com",
            "phone": "050 222 1111",
            "send_ticket_email": True,
            "send_welcome_email": True,
            "cc_user_ids": [str(teammate.id)],
            "cc_mode": "each",
        },
        headers=operations_headers,
    )
    assert r1.status_code == 201, r1.text
    assert len(enqueued) == 1
    assert enqueued[0][0] == "send_ticket_email"
    assert enqueued[0][2].get("cc_emails") == [teammate.email]
    # No password-setup email had a cc kwarg
    for m in sent_emails:
        assert not m["kwargs"].get("cc")

    # 2. Summary mode: ticket job has no cc_emails; teammate gets ONE summary email
    enqueued.clear()
    sent_emails.clear()
    r2 = await client.post(
        f"/sessions/cohorts/{cohort.id}/registrations",
        json={
            "student_name": "Student Two",
            "email": f"s2-{tag}@example.com",
            "phone": "050 222 2222",
            "send_ticket_email": True,
            "send_welcome_email": True,
            "cc_user_ids": [str(teammate.id)],
            "cc_mode": "summary",
        },
        headers=operations_headers,
    )
    assert r2.status_code == 201, r2.text
    assert len(enqueued) == 1
    assert "cc_emails" not in enqueued[0][2]
    summary_msgs = [m for m in sent_emails if m["to"] == teammate.email]
    assert len(summary_msgs) == 1
    assert "Student Two" in summary_msgs[0]["body"]
    assert "set-password" not in summary_msgs[0]["body"].lower()

    # 3. Onboarding-only with cc_mode="each": falls back to summary email (never CCs password email)
    enqueued.clear()
    sent_emails.clear()
    r3 = await client.post(
        f"/sessions/cohorts/{cohort.id}/registrations",
        json={
            "student_name": "Student Three",
            "email": f"s3-{tag}@example.com",
            "phone": "050 222 3333",
            "send_ticket_email": False,
            "send_welcome_email": True,
            "cc_user_ids": [str(teammate.id)],
            "cc_mode": "each",
        },
        headers=operations_headers,
    )
    assert r3.status_code == 201, r3.text
    assert len(enqueued) == 0
    summary_msgs = [m for m in sent_emails if m["to"] == teammate.email]
    assert len(summary_msgs) == 1
    assert "Student Three" in summary_msgs[0]["body"]


@pytest.mark.asyncio
async def test_advance_teams_cc_each_and_summary(db, client, operations_headers, monkeypatch):
    tag = uuid.uuid4().hex[:6]
    program, from_cohort = await _make_cohort(db, name=f"Qualifiers {tag}")
    to_cohort = Cohort(
        id=uuid.uuid4(), program_id=program.id, name=f"Finals {tag}",
        status="registration_open", visibility="public",
    )
    db.add(to_cohort)
    await db.flush()

    teammate = User(
        id=uuid.uuid4(), full_name=f"Comp Ops {tag}", email=f"comp-ops-{tag}@example.com",
        password_hash="x", roles=["operations"], status="active",
    )
    student = User(
        id=uuid.uuid4(), full_name=f"Finalist Student {tag}", email=f"finalist-{tag}@example.com",
        password_hash="x", roles=["student"], status="active",
    )
    db.add_all([teammate, student])
    await db.flush()

    team = await create_team(
        db, name=f"Team Orbit {tag}", created_by=student.id, cohort_id=from_cohort.id, member_ids=[student.id],
    )
    await db.commit()

    sent_emails: list[dict] = []

    async def fake_try_send_email(to: str, subject: str, body: str, **kwargs):
        sent_emails.append({"to": to, "subject": subject, "body": body, "kwargs": kwargs})
        return True

    from app.services import email_cc as email_cc_service

    monkeypatch.setattr(progression_service, "try_send_email", fake_try_send_email)
    monkeypatch.setattr(email_cc_service, "try_send_email", fake_try_send_email)

    # 1. Per-email CC
    resp1 = await client.post(
        f"/competitions/admin/cohorts/{from_cohort.id}/advance-teams",
        json={
            "team_ids": [str(team.id)],
            "to_cohort_id": str(to_cohort.id),
            "send_ticket_email": False,
            "send_welcome_email": False,
            "cc_user_ids": [str(teammate.id)],
            "cc_mode": "each",
        },
        headers=operations_headers,
    )
    assert resp1.status_code == 200, resp1.text
    congrats = [m for m in sent_emails if m["to"] == student.email]
    assert len(congrats) == 1
    assert congrats[0]["kwargs"].get("cc") == [teammate.email]

    # 2. Summary CC (idempotent re-run)
    sent_emails.clear()
    resp2 = await client.post(
        f"/competitions/admin/cohorts/{from_cohort.id}/advance-teams",
        json={
            "team_ids": [str(team.id)],
            "to_cohort_id": str(to_cohort.id),
            "send_ticket_email": False,
            "send_welcome_email": False,
            "cc_user_ids": [str(teammate.id)],
            "cc_mode": "summary",
        },
        headers=operations_headers,
    )
    assert resp2.status_code == 200, resp2.text
    congrats = [m for m in sent_emails if m["to"] == student.email]
    assert len(congrats) == 1
    assert not congrats[0]["kwargs"].get("cc")
    summaries = [m for m in sent_emails if m["to"] == teammate.email]
    assert len(summaries) == 1
    assert f"Team Orbit {tag}" in summaries[0]["body"]


@pytest.mark.asyncio
async def test_send_email_sets_clean_cc_header(monkeypatch):
    captured: list = []

    async def fake_smtp_send(message, **kwargs):
        captured.append(message)

    monkeypatch.setattr(email_service.aiosmtplib, "send", fake_smtp_send)
    monkeypatch.setattr(email_service.settings, "SMTP_USER", "noreply@example.com")
    monkeypatch.setattr(email_service.settings, "SMTP_PASSWORD", "secret")

    await email_service.send_email(
        to="participant@example.com",
        subject="Test Invite",
        body="Hello",
        cc=[
            "ops1@example.com",
            "OPS1@example.com",
            "participant@example.com",
            "local-only@spacepoint.local",
            "ops2@example.com",
        ],
    )
    assert len(captured) == 1
    assert captured[0]["Cc"] == "ops1@example.com, ops2@example.com"
