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
    assert rows[0]["Letter Status"] == "Signed"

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


@pytest.mark.asyncio
async def test_users_filter_options_and_intern_multi_filters(db, client):
    from app.models.inventory.city import City

    admin = await _make_user(db, roles=[UserRole.admin], full_name="Admin")
    tag = uuid.uuid4().hex[:6]
    city_dxb = City(name=f"DubaiTest-{tag}", country="AE", is_active=True)
    city_auh = City(name=f"AbuDhabiTest-{tag}", country="AE", is_active=True)
    db.add_all([city_dxb, city_auh])
    await db.flush()

    aff_1 = await resolve_or_create_affiliation(db, f"Uni One {tag}")
    aff_2 = await resolve_or_create_affiliation(db, f"Uni Two {tag}")

    u_signed = await _make_user(
        db,
        roles=[UserRole.intern],
        full_name="Signed Dubai Intern",
        affiliation_id=aff_1.id,
    )
    u_signed.country = "AE"
    u_signed.status = "active"
    u_signed.invitation_code_used = f"UNI-{tag}"

    u_unsigned = await _make_user(
        db,
        roles=[UserRole.intern],
        full_name="Unsigned AUH Intern",
        affiliation_id=aff_2.id,
    )
    u_unsigned.country = "EG"
    u_unsigned.status = "inactive"
    u_unsigned.invitation_code_used = None

    u_no_letter = await _make_user(
        db,
        roles=[UserRole.intern],
        full_name="Historical Intern",
        affiliation_id=aff_1.id,
    )
    u_no_letter.country = "AE"
    u_no_letter.status = "active"
    u_no_letter.invitation_code_used = None

    db.add_all([
        InternProfile(
            user_id=u_signed.id,
            work_city_id=city_dxb.id,
            start_date=date(2026, 12, 1),
            duration_weeks=8,
            letter_date=date(2026, 11, 20),
            letter_path="letters/signed.pdf",
            letter_signed_at=datetime(2026, 11, 22, tzinfo=timezone.utc),
        ),
        InternProfile(
            user_id=u_unsigned.id,
            work_city_id=city_auh.id,
            start_date=date(2027, 1, 15),
            duration_weeks=12,
            letter_date=date(2026, 12, 20),
            letter_path="letters/unsigned.pdf",
            letter_signed_at=None,
        ),
        InternProfile(
            user_id=u_no_letter.id,
            work_city_id=city_dxb.id,
            start_date=date(2025, 6, 1),
            duration_weeks=4,
            letter_date=None,
            letter_path=None,
            letter_signed_at=None,
        ),
    ])
    await db.commit()

    # /admin/users/filter-options returns scoped facets including cities, durations, countries, invite codes, letter statuses
    opts_resp = await client.get(
        "/admin/users/filter-options",
        params={"view": "staff", "role": "intern"},
        headers=_headers(admin),
    )
    assert opts_resp.status_code == 200, opts_resp.text
    opts = opts_resp.json()
    city_map = {c["id"]: c for c in opts["cities"]}
    assert city_map[str(city_dxb.id)]["count"] == 2
    assert city_map[str(city_auh.id)]["count"] == 1
    assert any(d["weeks"] == 8 and d["count"] >= 1 for d in opts["durations"])
    assert any(ic["code"] == f"UNI-{tag}" and ic["count"] == 1 for ic in opts["invite_codes"])
    assert opts["no_invite_code_count"] >= 2
    assert opts["letter_statuses"]["signed"] >= 1
    assert opts["letter_statuses"]["unsigned"] >= 1
    assert opts["letter_statuses"]["no_letter"] >= 1

    # Filter by work_city_ids + letter_statuses
    r_city = await client.get(
        "/admin/users/paged",
        params=[
            ("view", "staff"),
            ("role", "intern"),
            ("work_city_ids", str(city_dxb.id)),
            ("letter_statuses", "signed"),
        ],
        headers=_headers(admin),
    )
    assert r_city.status_code == 200, r_city.text
    assert [i["id"] for i in r_city.json()["items"]] == [str(u_signed.id)]
    assert r_city.json()["items"][0]["intern_city_name"] == city_dxb.name
    assert r_city.json()["items"][0]["intern_duration_weeks"] == 8
    assert r_city.json()["items"][0]["intern_letter_status"] == "signed"

    # Filter by start_date range + duration + status + country
    r_start = await client.get(
        "/admin/users/paged",
        params=[
            ("view", "staff"),
            ("role", "intern"),
            ("start_from", "2027-01-01"),
            ("start_to", "2027-02-01"),
            ("duration_weeks", "12"),
            ("statuses", "inactive"),
            ("countries", "EG"),
        ],
        headers=_headers(admin),
    )
    assert r_start.status_code == 200, r_start.text
    assert [i["id"] for i in r_start.json()["items"]] == [str(u_unsigned.id)]

    # Filter by invite_codes including __none__ sentinel scoped to our two affiliations
    r_ic = await client.get(
        "/admin/users/paged",
        params=[
            ("view", "staff"),
            ("role", "intern"),
            ("affiliation_ids", str(aff_1.id)),
            ("affiliation_ids", str(aff_2.id)),
            ("invite_codes", "__none__"),
        ],
        headers=_headers(admin),
    )
    assert r_ic.status_code == 200, r_ic.text
    assert {i["id"] for i in r_ic.json()["items"]} == {str(u_unsigned.id), str(u_no_letter.id)}

    # CSV export includes Work City + Country + Letter Status columns
    csv_resp = await client.get(
        "/admin/users/export.csv",
        params=[
            ("view", "staff"),
            ("role", "intern"),
            ("work_city_ids", str(city_dxb.id)),
            ("letter_statuses", "signed"),
        ],
        headers=_headers(admin),
    )
    assert csv_resp.status_code == 200, csv_resp.text
    rows = list(csv.DictReader(io.StringIO(csv_resp.content.decode("utf-8-sig"))))
    assert len(rows) == 1
    assert rows[0]["Work City"] == city_dxb.name
    assert rows[0]["Country"] == "United Arab Emirates"
    assert rows[0]["Letter Status"] == "Signed"

    # Excel (.xlsx) export returns styled workbook with identical filtered rows
    import openpyxl

    xlsx_resp = await client.get(
        "/admin/users/export.xlsx",
        params=[
            ("view", "staff"),
            ("role", "intern"),
            ("work_city_ids", str(city_dxb.id)),
            ("letter_statuses", "signed"),
        ],
        headers=_headers(admin),
    )
    assert xlsx_resp.status_code == 200, xlsx_resp.text
    assert "spreadsheetml.sheet" in xlsx_resp.headers["content-type"]
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_resp.content))
    ws = wb.active
    assert ws.title == "Interns"
    assert ws.freeze_panes == "A2"
    assert ws.auto_filter.ref is not None
    sheet_rows = list(ws.iter_rows(values_only=True))
    assert len(sheet_rows) == 2
    header_map = {h: idx for idx, h in enumerate(sheet_rows[0])}
    data_row = sheet_rows[1]
    assert data_row[header_map["Full Name"]] == "Signed Dubai Intern"
    assert data_row[header_map["Work City"]] == city_dxb.name
    assert data_row[header_map["Country"]] == "United Arab Emirates"
    assert data_row[header_map["Letter Status"]] == "Signed"
    assert data_row[header_map["Duration (Weeks)"]] == 8


@pytest.mark.asyncio
async def test_learner_role_request_cv_dossier_excel_links_and_bulk_zip(db, client, monkeypatch):
    import zipfile
    import openpyxl
    from app.models.internship import RoleRequest
    from app.services import storage

    admin = await _make_user(db, roles=[UserRole.admin], full_name="Admin")
    intern = await _make_user(db, roles=[UserRole.intern], full_name="Learner Intern")

    cv_path = f"intern/{intern.id}.pdf"
    letter_path = f"signed/{intern.id}.pdf"
    db.add(RoleRequest(
        requester_user_id=intern.id,
        target_role="intern",
        status="approved",
        details={"cv_path": cv_path},
    ))
    db.add(InternProfile(
        user_id=intern.id,
        ref_number="99/2027",
        letter_date=date(2027, 1, 1),
        letter_path=f"unsigned/{intern.id}.pdf",
        signed_letter_path=letter_path,
        letter_signed_at=datetime(2027, 1, 1, tzinfo=timezone.utc),
    ))
    await db.commit()

    async def _fake_resolve_url(bucket, path, fallback_url=None, expires_in=3600, *, backend=None):
        if path:
            return f"https://storage.test/{bucket}/{path}?exp={expires_in}"
        return fallback_url

    async def _fake_download_file(bucket, path, *, backend=None):
        return b"%PDF-1.4 fake-pdf-bytes"

    monkeypatch.setattr(storage, "resolve_url", _fake_resolve_url)
    monkeypatch.setattr(storage, "download_file", _fake_download_file)

    # 1. Dossier surfaces RoleRequest CV and Internship Letters
    dossier_resp = await client.get(f"/admin/users/{intern.id}/documents", headers=_headers(admin))
    assert dossier_resp.status_code == 200, dossier_resp.text
    labels = [it["label"] for it in dossier_resp.json()["items"]]
    assert "CV / Resume" in labels
    assert "Signed Internship Letter" in labels

    # 2. Excel export includes clickable 7-day signed URL columns for selected docs
    xlsx_resp = await client.get(
        "/admin/users/export.xlsx",
        params=[
            ("view", "staff"),
            ("role", "intern"),
            ("q", intern.email),
            ("include_docs", "cv"),
            ("include_docs", "internship_letter"),
        ],
        headers=_headers(admin),
    )
    assert xlsx_resp.status_code == 200, xlsx_resp.text
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_resp.content))
    ws = wb.active
    headers_row = [c.value for c in ws[1]]
    cv_col = headers_row.index("CV / Resume") + 1
    letter_col = headers_row.index("Internship Letter") + 1
    cv_cell = ws.cell(row=2, column=cv_col)
    letter_cell = ws.cell(row=2, column=letter_col)
    assert cv_cell.value == f"https://storage.test/cvs/{cv_path}?exp=604800"
    assert cv_cell.hyperlink is not None and cv_cell.hyperlink.target == cv_cell.value
    assert letter_cell.value == f"https://storage.test/internship-letters/{letter_path}?exp=604800"
    assert letter_cell.hyperlink is not None

    # 3. Bulk filtered Docs ZIP bundles the selected CV inside the intern's folder
    zip_resp = await client.get(
        "/admin/users/documents/export.zip",
        params=[
            ("view", "staff"),
            ("role", "intern"),
            ("q", intern.email),
            ("include_docs", "cv"),
        ],
        headers=_headers(admin),
    )
    assert zip_resp.status_code == 200, zip_resp.text
    assert zip_resp.headers["content-type"] == "application/zip"
    with zipfile.ZipFile(io.BytesIO(zip_resp.content)) as zf:
        names = zf.namelist()
        assert any(name.startswith("Learner_Intern/CV_Resume") and name.endswith(".pdf") for name in names), names


@pytest.mark.asyncio
async def test_intern_documents_status_and_personalized_reminders(db, client, monkeypatch):
    from app.models.instructors.instructor_document import InstructorDocument
    from app.models.notification import Notification
    from app.services.internship import doc_reminders as reminder_mod

    admin = await _make_user(db, roles=[UserRole.admin], full_name="Admin")
    tag = uuid.uuid4().hex[:6]
    aff = await resolve_or_create_affiliation(db, f"Reminder Uni {tag}")

    incomplete = await _make_user(
        db, roles=[UserRole.intern], full_name="Incomplete Intern", affiliation_id=aff.id
    )
    complete = await _make_user(
        db, roles=[UserRole.intern], full_name="Complete Intern", affiliation_id=aff.id
    )

    # Incomplete intern: unsigned letter, no CV, only 1 vault doc (Passport)
    db.add(InternProfile(
        user_id=incomplete.id,
        ref_number="10/2027",
        letter_date=date(2027, 1, 1),
        letter_path=f"unsigned/{incomplete.id}.pdf",
        letter_signed_at=None,
    ))
    db.add(InstructorDocument(
        user_id=incomplete.id,
        document_type="Passport",
        file_url="https://example.test/p.pdf",
        bucket="instructor-documents",
        file_path="p.pdf",
    ))

    # Complete intern: signed letter, CV + all 5 mandatory vault docs
    db.add(InternProfile(
        user_id=complete.id,
        ref_number="11/2027",
        letter_date=date(2027, 1, 1),
        letter_path=f"unsigned/{complete.id}.pdf",
        signed_letter_path=f"signed/{complete.id}.pdf",
        letter_signed_at=datetime(2027, 1, 1, tzinfo=timezone.utc),
    ))
    for dtype in [
        "CV",
        "Emirates ID / National ID",
        "Passport",
        "Personal Picture",
        "Clearance Document 1",
        "Clearance Document 2",
    ]:
        db.add(InstructorDocument(
            user_id=complete.id,
            document_type=dtype,
            file_url="https://example.test/doc.pdf",
            bucket="instructor-documents",
            file_path=f"{dtype}.pdf",
        ))
    await db.commit()

    # 1. GET /intern/documents-status for incomplete vs complete
    st_inc = await client.get("/intern/documents-status", headers=_headers(incomplete))
    assert st_inc.status_code == 200, st_inc.text
    inc_data = st_inc.json()
    assert inc_data["is_complete"] is False
    assert inc_data["unsigned_letter"] is True
    assert inc_data["missing_cv"] is True
    assert "Passport" not in inc_data["missing_vault_docs"]
    assert "Emirates ID / National ID" in inc_data["missing_vault_docs"]

    st_comp = await client.get("/intern/documents-status", headers=_headers(complete))
    assert st_comp.status_code == 200, st_comp.text
    assert st_comp.json()["is_complete"] is True
    assert st_comp.json()["missing_items"] == []

    # 2. POST /admin/users/interns/send-doc-reminders sends personalized email only to incomplete intern
    sent_emails: list[tuple[str, str, list[str]]] = []

    async def _fake_send(to_email: str, name: str, missing_items: list[str]) -> bool:
        sent_emails.append((to_email, name, list(missing_items)))
        return True

    monkeypatch.setattr(reminder_mod, "send_intern_documents_reminder_email", _fake_send)

    rem_resp = await client.post(
        "/admin/users/interns/send-doc-reminders",
        params={"view": "staff", "affiliation_id": str(aff.id)},
        headers=_headers(admin),
    )
    assert rem_resp.status_code == 200, rem_resp.text
    summary = rem_resp.json()
    assert summary["sent_count"] == 1
    assert summary["skipped_count"] == 1
    assert len(sent_emails) == 1
    assert sent_emails[0][0] == incomplete.email
    assert "Sign your Internship Letter" in sent_emails[0][2]
    assert "Upload your CV / Resume" in sent_emails[0][2]
    assert "Upload Passport" not in sent_emails[0][2]

    # Verify in-app notification was recorded for incomplete intern only
    from sqlalchemy import select
    notifs = (
        await db.execute(
            select(Notification).where(
                Notification.user_id.in_([incomplete.id, complete.id]),
                Notification.type == "intern_docs_reminder",
            )
        )
    ).scalars().all()
    assert [n.user_id for n in notifs] == [incomplete.id]
