"""Routing an intern application into the instructor onboarding pipeline.

Reported from production (2026-07-27): a bare 500, `duplicate key value
violates unique constraint "ix_users_email"`. The endpoint always inserted a
brand-new User from the application, but `users.email` is unique while
`applications.email` is only indexed — so the moment the applicant already had
an account, it blew up.

That isn't an edge case, it's the normal shape of what this endpoint is for:
someone who applied through the instructor flow already has a User with the
applicant role, and routing their *intern* application into the same pipeline
is exactly how they come to hold both roles.

Redis-free — nothing here enqueues.
"""

import uuid

import httpx
import pytest
import pytest_asyncio

from app.core.security import create_access_token, get_password_hash
from app.db.session import get_db
from app.main import app
from app.models.application import Application
from app.models.instructors.applicant_profile import ApplicantProfile
from app.models.instructors.application_review import ApplicationReview
from app.models.user import User

_INTERNSHIP_BODY = {
    "internship": {
        "salutation": "Mr.", "activity_description": "engineering",
        "supervisor_title": "Mr.", "supervisor_name": "Test Supervisor",
        "supervisor_email": "sup@example.com", "supervisor_phone": "+971500000000",
    }
}


@pytest_asyncio.fixture
async def admin_user(db) -> User:
    user = User(
        id=uuid.uuid4(),
        full_name="Admin",
        email=f"admin-{uuid.uuid4().hex[:8]}@example.com",
        password_hash=get_password_hash("not-a-real-password"),
        roles=["admin"],
        status="active",
    )
    db.add(user)
    await db.flush()
    return user


@pytest_asyncio.fixture
async def admin_headers(admin_user: User) -> dict:
    return {"Authorization": f"Bearer {create_access_token(admin_user.id, ['admin'])}"}


@pytest_asyncio.fixture
async def client(db):
    async def _override_get_db():
        yield db

    app.dependency_overrides[get_db] = _override_get_db
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c
    app.dependency_overrides.clear()


async def _make_application(db, email: str) -> Application:
    application = Application(
        id=uuid.uuid4(), role="intern", status="pending",
        full_name="Bilal Ayyad", email=email,
        password_hash=get_password_hash("applicant-password"),
        answers={},
    )
    db.add(application)
    await db.flush()
    return application


@pytest.mark.asyncio
async def test_onboards_an_applicant_who_has_no_account_yet(db, client, admin_headers):
    application = await _make_application(db, f"fresh-{uuid.uuid4().hex[:8]}@example.com")
    await db.commit()

    resp = await client.post(
        f"/admin/applications/{application.id}/onboard", json=_INTERNSHIP_BODY, headers=admin_headers,
    )
    assert resp.status_code == 200, resp.text

    user = await db.get(User, uuid.UUID(resp.json()["user_id"]))
    assert "applicant" in user.role_values
    profile = await db.get(ApplicantProfile, user.id)
    assert profile is not None and profile.also_grant_role == "intern"


@pytest.mark.asyncio
async def test_onboards_an_applicant_who_already_has_an_account(db, client, admin_headers):
    """The production 500. They're already in the instructor pipeline; routing
    the intern application must reuse that account, not insert a second one."""
    email = f"dual-{uuid.uuid4().hex[:8]}@example.com"
    existing = User(
        id=uuid.uuid4(), full_name="Bilal Ayyad", email=email,
        password_hash=get_password_hash("x"), roles=["applicant"], status="active",
    )
    db.add(existing)
    await db.flush()
    application = await _make_application(db, email)
    await db.commit()

    resp = await client.post(
        f"/admin/applications/{application.id}/onboard", json=_INTERNSHIP_BODY, headers=admin_headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["user_id"] == str(existing.id), "must reuse the account, not create a second"

    profile = await db.get(ApplicantProfile, existing.id)
    assert profile is not None and profile.also_grant_role == "intern"
    await db.refresh(application)
    assert application.status == "onboarding"


@pytest.mark.asyncio
async def test_onboarding_someone_already_in_the_instructor_pipeline_is_not_a_duplicate(
    db, client, admin_headers,
):
    """applicant_profiles.user_id is the PK and application_reviews.user_id is
    unique — inserting rather than updating either would 500 just as loudly."""
    email = f"inpipe-{uuid.uuid4().hex[:8]}@example.com"
    existing = User(
        id=uuid.uuid4(), full_name="Already Applying", email=email,
        password_hash=get_password_hash("x"), roles=["applicant"], status="active",
    )
    db.add(existing)
    await db.flush()
    db.add(ApplicantProfile(user_id=existing.id, country="AE", cv_path="cvs/existing.pdf"))
    db.add(ApplicationReview(user_id=existing.id))
    application = await _make_application(db, email)
    await db.commit()

    resp = await client.post(
        f"/admin/applications/{application.id}/onboard", json=_INTERNSHIP_BODY, headers=admin_headers,
    )
    assert resp.status_code == 200, resp.text

    profile = await db.get(ApplicantProfile, existing.id)
    assert profile.also_grant_role == "intern", "routing here is what grants the second role"
    assert profile.cv_path == "cvs/existing.pdf", "an existing CV shouldn't be clobbered"


@pytest.mark.asyncio
async def test_only_intern_applications_can_be_routed(db, client, admin_headers):
    application = await _make_application(db, f"amb-{uuid.uuid4().hex[:8]}@example.com")
    application.role = "ambassador"
    await db.commit()

    resp = await client.post(
        f"/admin/applications/{application.id}/onboard", json={}, headers=admin_headers,
    )
    assert resp.status_code == 400, resp.text


@pytest.mark.asyncio
async def test_status_and_auth_expose_also_grant_role_for_intern_onboarding(db, client, admin_headers):
    """Intern-track applicants must receive also_grant_role='intern' on both
    /instructors/status and /auth/me + /auth/login, while regular instructor
    applicants receive None."""
    email = f"intern-track-{uuid.uuid4().hex[:8]}@example.com"
    application = await _make_application(db, email)
    await db.commit()

    onboard = await client.post(
        f"/admin/applications/{application.id}/onboard", json=_INTERNSHIP_BODY, headers=admin_headers,
    )
    assert onboard.status_code == 200, onboard.text

    login_resp = await client.post("/auth/login", json={"email": email, "password": "applicant-password"})
    assert login_resp.status_code == 200, login_resp.text
    assert login_resp.json()["user"]["applicant_also_grant_role"] == "intern"
    intern_headers = {"Authorization": f"Bearer {login_resp.json()['access_token']}"}

    me_resp = await client.get("/auth/me", headers=intern_headers)
    assert me_resp.status_code == 200, me_resp.text
    assert me_resp.json()["applicant_also_grant_role"] == "intern"

    status_resp = await client.get("/instructors/status", headers=intern_headers)
    assert status_resp.status_code == 200, status_resp.text
    assert status_resp.json()["also_grant_role"] == "intern"

    # Regular instructor applicant should see None on all three endpoints
    reg_email = f"regular-inst-{uuid.uuid4().hex[:8]}@example.com"
    regular = User(
        id=uuid.uuid4(),
        full_name="Regular Applicant",
        email=reg_email,
        password_hash=get_password_hash("applicant-password"),
        roles=["applicant"],
        status="active",
    )
    db.add(regular)
    await db.flush()
    db.add(ApplicantProfile(user_id=regular.id, country="AE"))
    db.add(ApplicationReview(user_id=regular.id))
    await db.commit()

    reg_login = await client.post("/auth/login", json={"email": reg_email, "password": "applicant-password"})
    assert reg_login.status_code == 200, reg_login.text
    assert reg_login.json()["user"]["applicant_also_grant_role"] is None
    reg_headers = {"Authorization": f"Bearer {reg_login.json()['access_token']}"}

    reg_me = await client.get("/auth/me", headers=reg_headers)
    assert reg_me.status_code == 200, reg_me.text
    assert reg_me.json()["applicant_also_grant_role"] is None

    reg_status = await client.get("/instructors/status", headers=reg_headers)
    assert reg_status.status_code == 200, reg_status.text
    assert reg_status.json()["also_grant_role"] is None


@pytest.mark.asyncio
async def test_bd_partner_onboarding_uses_bd_partner_email(db, client, admin_headers, monkeypatch):
    sent: list[tuple[str, str, str]] = []

    async def _fake_bd_email(to_email: str, name: str) -> bool:
        sent.append(("bd", to_email, name))
        return True

    async def _fake_intern_email(to_email: str, name: str) -> bool:
        sent.append(("intern", to_email, name))
        return True

    from app.routers.admin import applications as apps_router

    monkeypatch.setattr(apps_router, "send_bd_partner_moved_to_onboarding_email", _fake_bd_email)
    monkeypatch.setattr(apps_router, "send_moved_to_onboarding_email", _fake_intern_email)

    email = f"bd-onboard-{uuid.uuid4().hex[:8]}@example.com"
    application = await _make_application(db, email)
    application.role = "bd_partner"
    await db.commit()

    resp = await client.post(
        f"/admin/applications/{application.id}/onboard", json={}, headers=admin_headers,
    )
    assert resp.status_code == 200, resp.text
    assert sent == [("bd", email, "Bilal Ayyad")]


@pytest.mark.asyncio
async def test_moved_to_onboarding_email_mentions_instructor_onboarding(monkeypatch):
    captured: list[tuple[str, str, str]] = []

    async def _fake_try_send(to_email: str, subject: str, body: str, **kwargs) -> bool:
        captured.append((to_email, subject, body))
        return True

    from app.services import email as email_svc

    monkeypatch.setattr(email_svc, "try_send_email", _fake_try_send)

    ok = await email_svc.send_moved_to_onboarding_email("intern@example.com", "Alex")
    assert ok is True
    assert len(captured) == 1
    _to, subject, body = captured[0]
    assert "internship" in subject.lower()
    assert "instructor onboarding" in body.lower()
    assert "internship onboarding" in body.lower()
