"""Tests for the decoupled `affiliations` table, API, partner-org safety,
and admin Users intern filtering + CSV export."""

import csv
import io
import uuid
from datetime import date, datetime, timezone

import httpx
import pytest
import pytest_asyncio

from app.core.security import create_access_token, get_password_hash
from app.db.session import get_db
from app.main import app
from app.models.affiliation import Affiliation
from app.models.application import Application
from app.models.enums import UserRole
from app.models.instructors.applicant_profile import ApplicantProfile
from app.models.internship import InternProfile
from app.models.spine.organization import Organization
from app.models.user import User
from app.services.affiliations import resolve_or_create_affiliation


@pytest_asyncio.fixture
async def client(db):
    async def _override_get_db():
        yield db

    app.dependency_overrides[get_db] = _override_get_db
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c
    app.dependency_overrides.clear()


def _headers(user: User) -> dict:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role_values)}"}


async def _make_user(
    db,
    *,
    roles: list[UserRole],
    full_name: str = "Test User",
    email: str | None = None,
    organization_id=None,
    affiliation_id=None,
) -> User:
    u = User(
        id=uuid.uuid4(),
        full_name=full_name,
        email=email or f"aff-{uuid.uuid4().hex[:8]}@example.com",
        password_hash=get_password_hash("pw123456"),
        roles=roles,
        status="active",
        organization_id=organization_id,
        affiliation_id=affiliation_id,
    )
    db.add(u)
    await db.flush()
    return u


@pytest.mark.asyncio
async def test_update_me_university_never_overwrites_partner_organization(db, client):
    owner = await _make_user(db, roles=[UserRole.organization], full_name="Partner Owner")
    partner_org = Organization(
        id=uuid.uuid4(),
        name_latin=f"Partner Org {uuid.uuid4().hex[:6]}",
        org_type="company",
        owner_user_id=owner.id,
        is_approved=True,
    )
    db.add(partner_org)
    await db.flush()
    owner.organization_id = partner_org.id
    await db.commit()

    uni_name = f"Khalifa University {uuid.uuid4().hex[:4]}"
    resp = await client.patch(
        "/auth/me",
        json={"university_name": uni_name},
        headers=_headers(owner),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["affiliation_name"] == uni_name
    assert body["organization_id"] == str(partner_org.id), "partner organization_id must NEVER be overwritten"

    await db.refresh(owner)
    assert owner.organization_id == partner_org.id
    assert owner.affiliation_id is not None

    # Clearing university clears affiliation only, never partner organization_id
    clear_resp = await client.patch(
        "/auth/me",
        json={"affiliation_name": ""},
        headers=_headers(owner),
    )
    assert clear_resp.status_code == 200, clear_resp.text
    assert clear_resp.json()["affiliation_name"] is None
    assert clear_resp.json()["organization_id"] == str(partner_org.id)


@pytest.mark.asyncio
async def test_public_affiliations_search_merge_and_alias(db, client):
    admin = await _make_user(db, roles=[UserRole.admin], full_name="Admin")
    tag = uuid.uuid4().hex[:6]
    canon = await resolve_or_create_affiliation(db, f"Khalifa University {tag}", kind="university")
    dup = await resolve_or_create_affiliation(db, f"KU {tag}", kind="university")
    u1 = await _make_user(db, roles=[UserRole.intern], full_name="Intern One", affiliation_id=canon.id)
    u2 = await _make_user(db, roles=[UserRole.intern], full_name="Intern Two", affiliation_id=dup.id)
    await db.commit()

    # Merge duplicate into canonical
    merge_resp = await client.post(
        f"/admin/affiliations/{canon.id}/merge",
        json={"source_id": str(dup.id)},
        headers=_headers(admin),
    )
    assert merge_resp.status_code == 200, merge_resp.text
    merged = merge_resp.json()
    assert merged["id"] == str(canon.id)
    assert merged["user_count"] == 2
    assert f"KU {tag}" in merged["aliases"]

    # Alias resolves back to canonical without creating a new row
    resolved = await resolve_or_create_affiliation(db, f"ku {tag}")
    assert resolved is not None and resolved.id == canon.id

    # Public search by alias finds canonical (without exposing per-role counts)
    search_resp = await client.get(
        "/public/affiliations",
        params={"q": f"KU {tag}"},
    )
    assert search_resp.status_code == 200, search_resp.text
    items = search_resp.json()
    assert any(item["id"] == str(canon.id) and item["user_count"] == 0 for item in items)

    # Admin search with role scope returns accurate counts
    admin_search = await client.get(
        "/admin/affiliations",
        params={"q": f"KU {tag}", "role": "intern"},
        headers=_headers(admin),
    )
    assert admin_search.status_code == 200, admin_search.text
    assert any(item["id"] == str(canon.id) and item["user_count"] == 2 for item in admin_search.json())

    # Non-admin cannot hit /admin/affiliations
    forbidden = await client.get("/admin/affiliations", headers=_headers(u1))
    assert forbidden.status_code == 403

    await db.refresh(u1)
    await db.refresh(u2)
    assert u1.affiliation_id == canon.id
    assert u2.affiliation_id == canon.id


@pytest.mark.asyncio
async def test_users_tab_intern_affiliation_date_filter_and_csv_export(db, client):
    admin = await _make_user(db, roles=[UserRole.admin], full_name="Admin")
    tag = uuid.uuid4().hex[:6]
    aff_a = await resolve_or_create_affiliation(db, f"UAE University {tag}")
    aff_b = await resolve_or_create_affiliation(db, f"AUS {tag}")

    recent = await _make_user(db, roles=[UserRole.intern], full_name="Recent Intern", affiliation_id=aff_a.id)
    old = await _make_user(db, roles=[UserRole.intern], full_name="Old Intern", affiliation_id=aff_a.id)
    other = await _make_user(db, roles=[UserRole.intern], full_name="Other Uni Intern", affiliation_id=aff_b.id)

    db.add(InternProfile(
        user_id=recent.id,
        ref_number="101/2026",
        university_id_number="U-101",
        department="R&D",
        start_date=date(2026, 12, 15),
        duration_weeks=8,
        hours_per_week=40,
        letter_date=date(2026, 12, 10),
        letter_signed_at=datetime(2026, 12, 11, tzinfo=timezone.utc),
    ))
    db.add(InternProfile(
        user_id=old.id,
        ref_number="12/2026",
        university_id_number="U-012",
        department="R&D",
        start_date=date(2026, 2, 1),
        duration_weeks=8,
        hours_per_week=40,
        letter_date=date(2026, 1, 20),
    ))
    db.add(InternProfile(
        user_id=other.id,
        ref_number="102/2026",
        university_id_number="A-202",
        department="R&D",
        start_date=date(2026, 12, 15),
        duration_weeks=12,
        hours_per_week=40,
        letter_date=date(2026, 12, 12),
    ))
    await db.commit()

    # Filter by affiliation_id + onboarded_from/to -> only recent intern
    paged_resp = await client.get(
        "/admin/users/paged",
        params={
            "view": "staff",
            "role": "intern",
            "affiliation_id": str(aff_a.id),
            "onboarded_from": "2026-12-01",
            "onboarded_to": "2026-12-31",
        },
        headers=_headers(admin),
    )
    assert paged_resp.status_code == 200, paged_resp.text
    items = paged_resp.json()["items"]
    assert [i["id"] for i in items] == [str(recent.id)]
    assert items[0]["affiliation_name"] == aff_a.name
    assert items[0]["intern_ref_number"] == "101/2026"
    assert items[0]["intern_onboarded_at"] == "2026-12-10"

    # CSV export returns the exact same filtered set with BOM + internship columns
    csv_resp = await client.get(
        "/admin/users/export.csv",
        params={
            "view": "staff",
            "role": "intern",
            "affiliation_id": str(aff_a.id),
            "onboarded_from": "2026-12-01",
            "onboarded_to": "2026-12-31",
        },
        headers=_headers(admin),
    )
    assert csv_resp.status_code == 200, csv_resp.text
    text = csv_resp.content.decode("utf-8-sig")
    rows = list(csv.DictReader(io.StringIO(text)))
    assert len(rows) == 1
    assert rows[0]["Full Name"] == "Recent Intern"
    assert rows[0]["Affiliation"] == aff_a.name
    assert rows[0]["University ID"] == "U-101"
    assert rows[0]["Ref Number"] == "101/2026"
    assert rows[0]["Letter Signed"] == "Yes"

    # Profile endpoint exposes intern_profile to admin and self, but NEVER to other non-admin users
    prof_resp = await client.get(f"/auth/users/{recent.id}", headers=_headers(admin))
    assert prof_resp.status_code == 200, prof_resp.text
    prof = prof_resp.json()
    assert prof["affiliation_name"] == aff_a.name
    assert prof["intern_profile"]["ref_number"] == "101/2026"
    assert prof["intern_profile"]["university_id_number"] == "U-101"

    self_resp = await client.get(f"/auth/users/{recent.id}", headers=_headers(recent))
    assert self_resp.status_code == 200
    assert self_resp.json()["intern_profile"]["ref_number"] == "101/2026"

    other_resp = await client.get(f"/auth/users/{recent.id}", headers=_headers(other))
    assert other_resp.status_code == 200
    assert other_resp.json()["intern_profile"] is None

    # Explicit null affiliation_id on PATCH /admin/users/{id} clears affiliation
    clear_aff_resp = await client.patch(
        f"/admin/users/{old.id}",
        json={"affiliation_id": None},
        headers=_headers(admin),
    )
    assert clear_aff_resp.status_code == 200, clear_aff_resp.text
    assert clear_aff_resp.json()["affiliation_id"] is None
    await db.refresh(old)
    assert old.affiliation_id is None


@pytest.mark.asyncio
async def test_csv_formula_sanitization_and_profile_completion_with_affiliation(db, client):
    from app.services.profile_completion import _has_profile_value

    admin = await _make_user(db, roles=[UserRole.admin], full_name="Admin")
    aff = await resolve_or_create_affiliation(db, f"=HYPERLINK(\"http://evil\") {uuid.uuid4().hex[:4]}")
    student = await _make_user(
        db,
        roles=[UserRole.intern],
        full_name="=CMD|'/C calc'!A0",
        affiliation_id=aff.id,
    )
    assert student.organization_id is None
    assert _has_profile_value("university_name", student, None, None, None) is True
    assert _has_profile_value("graduated_university", student, None, None, None) is True

    db.add(InternProfile(
        user_id=student.id,
        ref_number="200/2026",
        university_id_number="U-200",
        letter_date=date(2026, 12, 20),
    ))
    await db.commit()

    csv_resp = await client.get(
        "/admin/users/export.csv",
        params={"view": "staff", "role": "intern", "affiliation_id": str(aff.id)},
        headers=_headers(admin),
    )
    assert csv_resp.status_code == 200, csv_resp.text
    rows = list(csv.DictReader(io.StringIO(csv_resp.content.decode("utf-8-sig"))))
    assert len(rows) == 1
    assert rows[0]["Full Name"].startswith("'=")
    assert rows[0]["Affiliation"].startswith("'=")


@pytest.mark.asyncio
async def test_onboard_application_populates_affiliation_and_applicant_university(db, client, monkeypatch):
    admin = await _make_user(db, roles=[UserRole.admin], full_name="Admin")

    async def _noop_email(*args, **kwargs):
        return True

    from app.routers.admin import applications as apps_router
    monkeypatch.setattr(apps_router, "send_moved_to_onboarding_email", _noop_email)

    uni_name = f"Zayed University {uuid.uuid4().hex[:5]}"
    email = f"zu-{uuid.uuid4().hex[:8]}@example.com"
    application = Application(
        id=uuid.uuid4(),
        role="intern",
        status="pending",
        full_name="Sara Student",
        email=email,
        password_hash=get_password_hash("pw123456"),
        answers={"university": uni_name, "university_id_number": "ZU-555"},
    )
    db.add(application)
    await db.commit()

    resp = await client.post(
        f"/admin/applications/{application.id}/onboard",
        json={
            "internship": {
                "salutation": "Ms.",
                "activity_description": "research and development",
                "supervisor_title": "Mr.",
                "supervisor_name": "Supervisor",
                "supervisor_email": "sup@example.com",
                "supervisor_phone": "+971500000000",
            }
        },
        headers=_headers(admin),
    )
    assert resp.status_code == 200, resp.text
    uid = uuid.UUID(resp.json()["user_id"])
    user = await db.get(User, uid)
    assert user is not None
    assert user.organization_id is None, "intern onboarding must not link partner organization_id"
    assert user.affiliation_id is not None
    aff = await db.get(Affiliation, user.affiliation_id)
    assert aff is not None and aff.name == uni_name

    ap = await db.get(ApplicantProfile, uid)
    assert ap is not None and ap.university == uni_name
