"""Comprehensive tests for the standalone Forms & Survey module (Phase 1 Golden Spine)."""

from __future__ import annotations

import io
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from openpyxl import load_workbook

from app.core.security import create_access_token
from app.models.spine.organization import Organization
from app.models.user import User


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role_values)}"}


async def _make_user(
    db,
    *,
    roles: list[str],
    full_name: str = "Test User",
    organization_id=None,
    org_role: str | None = None,
    org_roles: list[str] | None = None,
) -> User:
    user = User(
        id=uuid.uuid4(),
        full_name=full_name,
        email=f"forms-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",
        roles=roles,
        status="active",
        organization_id=organization_id,
        org_role=org_role,
        org_roles=org_roles or ([org_role] if org_role else []),
    )
    db.add(user)
    await db.flush()
    return user


async def _make_org(db, name: str) -> Organization:
    org = Organization(
        id=uuid.uuid4(),
        name_latin=name,
        org_type="company",
    )
    db.add(org)
    await db.flush()
    return org


@pytest.mark.asyncio
async def test_crud_version_snapshot_isolation_and_public_serving(client, db):
    admin = await _make_user(db, roles=["admin"], full_name="SP Admin")

    # 1. Create draft form with bilingual title & blocks
    create_res = await client.post(
        "/forms",
        headers=_headers(admin),
        json={
            "title": {"en": "Cohort Registration", "ar": "تسجيل الدفعة"},
            "description": {"en": "Join our program", "ar": "انضم إلى برنامجنا"},
            "presentation_style": "classic",
            "language_mode": "both",
            "default_language": "en",
            "draft_schema": {
                "schema_version": 1,
                "blocks": [
                    {
                        "id": "blk_name",
                        "type": "short_text",
                        "label": {"en": "Full Name", "ar": "الاسم الكامل"},
                        "required": True,
                    }
                ],
            },
        },
    )
    assert create_res.status_code == 201, create_res.text
    form = create_res.json()
    form_id = form["id"]
    slug = form["slug"]

    # Draft is NOT publicly visible before publish
    pub_before = await client.get(f"/public/forms/{slug}")
    assert pub_before.status_code == 404

    # 2. Publish v1
    pub_res = await client.post(f"/forms/{form_id}/publish", headers=_headers(admin))
    assert pub_res.status_code == 200, pub_res.text
    assert pub_res.json()["version"]["version_number"] == 1

    # 3. Edit draft (add a second block) WITHOUT re-publishing
    patch_res = await client.patch(
        f"/forms/{form_id}",
        headers=_headers(admin),
        json={
            "draft_schema": {
                "schema_version": 1,
                "blocks": [
                    {
                        "id": "blk_name",
                        "type": "short_text",
                        "label": {"en": "Full Name", "ar": "الاسم الكامل"},
                        "required": True,
                    },
                    {
                        "id": "blk_email",
                        "type": "email",
                        "label": {"en": "Email", "ar": "البريد الإلكتروني"},
                        "required": True,
                    },
                ],
            }
        },
    )
    assert patch_res.status_code == 200, patch_res.text

    # Public MUST still serve v1 (1 block) until re-published
    pub_v1 = await client.get(f"/public/forms/{slug}")
    assert pub_v1.status_code == 200
    assert pub_v1.json()["version_number"] == 1
    assert len(pub_v1.json()["schema_snapshot"]["blocks"]) == 1

    # 4. Re-publish v2 -> public now serves 2 blocks
    pub_res2 = await client.post(f"/forms/{form_id}/publish", headers=_headers(admin))
    assert pub_res2.status_code == 200
    assert pub_res2.json()["version"]["version_number"] == 2

    pub_v2 = await client.get(f"/public/forms/{slug}")
    assert pub_v2.status_code == 200
    assert pub_v2.json()["version_number"] == 2
    assert len(pub_v2.json()["schema_snapshot"]["blocks"]) == 2


@pytest.mark.asyncio
async def test_bilingual_resolution_modes(client, db):
    ops = await _make_user(db, roles=["operations"], full_name="SP Ops")

    # Mode = both, default = ar
    r_both = await client.post(
        "/forms",
        headers=_headers(ops),
        json={
            "title": {"en": "Feedback", "ar": "تقييم"},
            "language_mode": "both",
            "default_language": "ar",
        },
    )
    slug_both = r_both.json()["slug"]
    await client.post(f"/forms/{r_both.json()['id']}/publish", headers=_headers(ops))

    assert (await client.get(f"/public/forms/{slug_both}")).json()["effective_language"] == "ar"
    assert (await client.get(f"/public/forms/{slug_both}?lang=en")).json()["effective_language"] == "en"

    # Mode = ar only -> requesting ?lang=en still resolves to ar
    r_ar = await client.post(
        "/forms",
        headers=_headers(ops),
        json={
            "title": {"ar": "استبيان عربي"},
            "language_mode": "ar",
            "default_language": "en",  # normalized to ar
        },
    )
    assert r_ar.json()["default_language"] == "ar"
    slug_ar = r_ar.json()["slug"]
    await client.post(f"/forms/{r_ar.json()['id']}/publish", headers=_headers(ops))

    assert (await client.get(f"/public/forms/{slug_ar}?lang=en")).json()["effective_language"] == "ar"


@pytest.mark.asyncio
async def test_conditional_logic_and_validation(client, db):
    admin = await _make_user(db, roles=["admin"])

    res = await client.post(
        "/forms",
        headers=_headers(admin),
        json={
            "title": {"en": "Conditional Survey"},
            "draft_schema": {
                "schema_version": 1,
                "blocks": [
                    {
                        "id": "blk_role",
                        "type": "single_choice",
                        "label": {"en": "Track"},
                        "required": True,
                        "options": [
                            {"id": "opt_student", "label": {"en": "Student", "ar": "طالب"}},
                            {"id": "opt_teacher", "label": {"en": "Teacher", "ar": "معلم"}},
                        ],
                    },
                    {
                        "id": "blk_school",
                        "type": "short_text",
                        "label": {"en": "School Name"},
                        "required": True,
                        "show_if": {
                            "match": "all",
                            "rules": [{"field_id": "blk_role", "operator": "eq", "value": "opt_teacher"}],
                        },
                    },
                    {
                        "id": "blk_age",
                        "type": "number",
                        "label": {"en": "Age"},
                        "validation": {"min": 10, "max": 99},
                    },
                    {
                        "id": "blk_code",
                        "type": "short_text",
                        "label": {"en": "Code"},
                        "validation": {"pattern": r"^SP-\d{3}$"},
                    },
                ],
            },
        },
    )
    fid = res.json()["id"]
    slug = res.json()["slug"]
    await client.post(f"/forms/{fid}/publish", headers=_headers(admin))

    # Student -> blk_school is hidden, succeeds without it
    ok = await client.post(
        f"/public/forms/{slug}/submit",
        json={"answers": {"blk_role": "opt_student", "blk_age": 18, "blk_code": "SP-101"}},
    )
    assert ok.status_code == 201, ok.text

    # Teacher -> blk_school is visible & required -> 422
    bad_teacher = await client.post(
        f"/public/forms/{slug}/submit",
        json={"answers": {"blk_role": "opt_teacher"}},
    )
    assert bad_teacher.status_code == 422
    assert "blk_school" in bad_teacher.json()["detail"]["field_errors"]

    # Invalid option, out-of-range number, and bad regex -> 422
    bad_vals = await client.post(
        f"/public/forms/{slug}/submit",
        json={"answers": {"blk_role": "opt_fake", "blk_age": 5, "blk_code": "BAD"}},
    )
    assert bad_vals.status_code == 422
    errs = bad_vals.json()["detail"]["field_errors"]
    assert set(["blk_role", "blk_age", "blk_code"]).issubset(errs.keys())


@pytest.mark.asyncio
async def test_closing_date_and_submission_limit(client, db):
    admin = await _make_user(db, roles=["admin"])

    # Closed date form
    past = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    r1 = await client.post(
        "/forms",
        headers=_headers(admin),
        json={
            "title": {"en": "Expired Form"},
            "settings": {"close_at": past},
            "draft_schema": {"schema_version": 1, "blocks": [{"id": "b1", "type": "short_text", "label": "Name"}]},
        },
    )
    await client.post(f"/forms/{r1.json()['id']}/publish", headers=_headers(admin))
    pub1 = await client.get(f"/public/forms/{r1.json()['slug']}")
    assert pub1.json()["availability"] == "closed"
    sub1 = await client.post(f"/public/forms/{r1.json()['slug']}/submit", json={"answers": {"b1": "Alice"}})
    assert sub1.status_code == 410

    # Max submissions = 1
    r2 = await client.post(
        "/forms",
        headers=_headers(admin),
        json={
            "title": {"en": "Capped Form"},
            "settings": {"max_submissions": 1},
            "draft_schema": {"schema_version": 1, "blocks": [{"id": "b1", "type": "short_text", "label": "Name"}]},
        },
    )
    await client.post(f"/forms/{r2.json()['id']}/publish", headers=_headers(admin))
    first = await client.post(f"/public/forms/{r2.json()['slug']}/submit", json={"answers": {"b1": "First"}})
    assert first.status_code == 201
    second = await client.post(f"/public/forms/{r2.json()['slug']}/submit", json={"answers": {"b1": "Second"}})
    assert second.status_code == 410
    assert (await client.get(f"/public/forms/{r2.json()['slug']}")).json()["availability"] == "limit_reached"


@pytest.mark.asyncio
async def test_partner_tenant_isolation(client, db):
    org_a = await _make_org(db, "Org A")
    org_b = await _make_org(db, "Org B")

    sp_admin = await _make_user(db, roles=["admin"], full_name="SP Admin")
    user_a = await _make_user(
        db, roles=["organization"], organization_id=org_a.id, org_role="owner", org_roles=["owner"]
    )
    user_b = await _make_user(
        db, roles=["organization"], organization_id=org_b.id, org_role="coordinator", org_roles=["coordinator"]
    )
    observer_a = await _make_user(
        db, roles=["organization"], organization_id=org_a.id, org_role="observer", org_roles=["observer"]
    )

    # Observer cannot manage forms
    assert (await client.get("/forms/paged", headers=_headers(observer_a))).status_code == 403

    # SP internal form
    sp_form = (await client.post("/forms", headers=_headers(sp_admin), json={"title": {"en": "SP Internal"}})).json()

    # Org A form
    res_a = await client.post("/forms", headers=_headers(user_a), json={"title": {"en": "Org A Form"}})
    assert res_a.status_code == 201
    form_a = res_a.json()
    assert form_a["tenant_id"] == str(org_a.id)

    # Org A cannot see SP internal form
    assert (await client.get(f"/forms/{sp_form['id']}", headers=_headers(user_a))).status_code == 404

    # Org B cannot access, edit, delete, inspect analytics, or export Org A's form
    assert (await client.get(f"/forms/{form_a['id']}", headers=_headers(user_b))).status_code == 404
    assert (await client.patch(f"/forms/{form_a['id']}", headers=_headers(user_b), json={"title": {"en": "Hacked"}})).status_code == 404
    assert (await client.delete(f"/forms/{form_a['id']}", headers=_headers(user_b))).status_code == 404
    assert (await client.get(f"/forms/{form_a['id']}/submissions/paged", headers=_headers(user_b))).status_code == 404
    assert (await client.get(f"/forms/{form_a['id']}/analytics", headers=_headers(user_b))).status_code == 404
    assert (await client.get(f"/forms/{form_a['id']}/submissions/export", headers=_headers(user_b))).status_code == 404

    # Org B paged list excludes Org A and SP internal
    list_b = (await client.get("/forms/paged", headers=_headers(user_b))).json()
    assert list_b["total"] == 0

    # SP Admin sees all forms
    list_sp = (await client.get("/forms/paged", headers=_headers(sp_admin))).json()
    ids_sp = {item["id"] for item in list_sp["items"]}
    assert {sp_form["id"], form_a["id"]}.issubset(ids_sp)


@pytest.mark.asyncio
async def test_import_duplicate_templates_analytics_and_exports(client, db):
    admin = await _make_user(db, roles=["admin"])

    # Import JSON (auto-generates missing block & option IDs)
    imp = await client.post(
        "/forms/import-json",
        headers=_headers(admin),
        json={
            "payload": {
                "title": {"en": "Imported Workshop", "ar": "ورشة مستوردة"},
                "presentation_style": "focused",
                "language_mode": "both",
                "blocks": [
                    {"type": "short_text", "label": {"en": "Name", "ar": "الاسم"}, "required": True},
                    {
                        "type": "single_choice",
                        "label": {"en": "Session", "ar": "الجلسة"},
                        "required": True,
                        "options": [
                            {"label": {"en": "Morning", "ar": "صباحي"}},
                            {"label": {"en": "Evening", "ar": "مسائي"}},
                        ],
                    },
                ],
            }
        },
    )
    assert imp.status_code == 201, imp.text
    form = imp.json()
    fid = form["id"]
    slug = form["slug"]
    blocks = form["draft_schema"]["blocks"]
    name_id = blocks[0]["id"]
    choice_id = blocks[1]["id"]
    opt_morning = blocks[1]["options"][0]["id"]
    opt_evening = blocks[1]["options"][1]["id"]

    # Duplicate form
    dup = await client.post(f"/forms/{fid}/duplicate", headers=_headers(admin))
    assert dup.status_code == 201
    assert dup.json()["slug"] != slug

    # Save as template & instantiate
    tpl = await client.post(
        "/forms/templates",
        headers=_headers(admin),
        json={"name": {"en": "Workshop Template"}, "category": "events", "source_form_id": fid},
    )
    assert tpl.status_code == 201
    from_tpl = await client.post(f"/forms/from-template/{tpl.json()['id']}", headers=_headers(admin))
    assert from_tpl.status_code == 201

    # Publish & record funnel events + bilingual submissions
    await client.post(f"/forms/{fid}/publish", headers=_headers(admin))
    for sk in ("sess_1", "sess_2", "sess_3"):
        await client.post(
            f"/public/forms/{slug}/events",
            json={"session_key": sk, "event_type": "view", "utm_source": "instagram"},
        )
    await client.post(
        f"/public/forms/{slug}/events",
        json={"session_key": "sess_1", "event_type": "start", "block_id": name_id},
    )
    await client.post(
        f"/public/forms/{slug}/events",
        json={"session_key": "sess_2", "event_type": "start", "block_id": name_id},
    )

    s1 = await client.post(
        f"/public/forms/{slug}/submit",
        json={
            "answers": {name_id: "Tariq", choice_id: opt_morning},
            "language": "en",
            "session_key": "sess_1",
            "duration_ms": 12000,
            "utm_source": "instagram",
        },
    )
    assert s1.status_code == 201
    s2 = await client.post(
        f"/public/forms/{slug}/submit",
        json={
            "answers": {name_id: "سارة", choice_id: opt_evening},
            "language": "ar",
            "session_key": "sess_2",
            "duration_ms": 18000,
            "utm_source": "direct",
        },
    )
    assert s2.status_code == 201

    # Paginated submissions
    paged = (await client.get(f"/forms/{fid}/submissions/paged?page=1&page_size=20", headers=_headers(admin))).json()
    assert paged["total"] == 2
    assert len(paged["items"]) == 2

    # SQL analytics
    analytics = (await client.get(f"/forms/{fid}/analytics", headers=_headers(admin))).json()
    assert analytics["total_views"] == 3
    assert analytics["total_starts"] == 2
    assert analytics["total_submissions"] == 2
    assert analytics["completion_rate"] == pytest.approx(66.7, abs=0.2)
    assert analytics["avg_duration_ms"] == pytest.approx(15000.0, abs=1.0)
    assert len(analytics["choice_breakdowns"]) == 1
    opts_map = {o["option_id"]: o["count"] for o in analytics["choice_breakdowns"][0]["options"]}
    assert opts_map[opt_morning] == 1
    assert opts_map[opt_evening] == 1

    # CSV export (UTF-8 BOM + Arabic resolved labels)
    csv_res = await client.get(f"/forms/{fid}/submissions/export?format=csv&lang=ar", headers=_headers(admin))
    assert csv_res.status_code == 200
    assert csv_res.content.startswith(b"\xef\xbb\xbf")
    decoded_csv = csv_res.content.decode("utf-8-sig")
    assert "صباحي" in decoded_csv
    assert "مسائي" in decoded_csv

    # XLSX export
    xlsx_res = await client.get(f"/forms/{fid}/submissions/export?format=xlsx&lang=en", headers=_headers(admin))
    assert xlsx_res.status_code == 200
    wb = load_workbook(io.BytesIO(xlsx_res.content))
    ws = wb.active
    assert ws.max_row == 3  # header + 2 rows
    rows_text = " ".join(str(cell.value or "") for row in ws.iter_rows() for cell in row)
    assert "Morning" in rows_text
    assert "Evening" in rows_text


@pytest.mark.asyncio
async def test_allow_other_option_validation_analytics_and_export(client, db):
    admin = await _make_user(db, roles=["admin"])

    res = await client.post(
        "/forms",
        headers=_headers(admin),
        json={
            "title": {"en": "Other Option Survey"},
            "draft_schema": {
                "schema_version": 1,
                "blocks": [
                    {
                        "id": "blk_source",
                        "type": "single_choice",
                        "label": {"en": "Heard via", "ar": "المصدر"},
                        "required": True,
                        "config": {"allow_other": True},
                        "options": [
                            {"id": "opt_ig", "label": {"en": "Instagram", "ar": "إنستغرام"}},
                        ],
                    },
                    {
                        "id": "blk_strict",
                        "type": "dropdown",
                        "label": {"en": "Strict Choice"},
                        "options": [
                            {"id": "opt_a", "label": {"en": "Option A"}},
                        ],
                    },
                ],
            },
        },
    )
    assert res.status_code == 201, res.text
    fid = res.json()["id"]
    slug = res.json()["slug"]
    await client.post(f"/forms/{fid}/publish", headers=_headers(admin))

    # Blank custom text for Other is rejected
    blank_other = await client.post(
        f"/public/forms/{slug}/submit",
        json={"answers": {"blk_source": "__other__:   "}},
    )
    assert blank_other.status_code == 422
    assert "blk_source" in blank_other.json()["detail"]["field_errors"]

    # Other rejected when allow_other is false
    disallowed = await client.post(
        f"/public/forms/{slug}/submit",
        json={"answers": {"blk_source": "opt_ig", "blk_strict": "__other__:Nope"}},
    )
    assert disallowed.status_code == 422
    assert "blk_strict" in disallowed.json()["detail"]["field_errors"]

    # Valid custom Other answer accepted and formatted in export & analytics
    ok = await client.post(
        f"/public/forms/{slug}/submit",
        json={"answers": {"blk_source": "__other__:Friend referral", "blk_strict": "opt_a"}},
    )
    assert ok.status_code == 201, ok.text

    analytics = (await client.get(f"/forms/{fid}/analytics", headers=_headers(admin))).json()
    source_breakdown = next(b for b in analytics["choice_breakdowns"] if b["block_id"] == "blk_source")
    opts_map = {o["option_id"]: o["count"] for o in source_breakdown["options"]}
    assert opts_map["__other__"] == 1

    csv_en = await client.get(f"/forms/{fid}/submissions/export?format=csv&lang=en", headers=_headers(admin))
    assert csv_en.status_code == 200
    assert "Other: Friend referral" in csv_en.content.decode("utf-8-sig")

    csv_ar = await client.get(f"/forms/{fid}/submissions/export?format=csv&lang=ar", headers=_headers(admin))
    assert csv_ar.status_code == 200
    assert "أخرى: Friend referral" in csv_ar.content.decode("utf-8-sig")


@pytest.mark.asyncio
async def test_option_capacity_limits_and_sold_out_enforcement(client, db):
    admin = await _make_user(db, roles=["admin"])

    res = await client.post(
        "/forms",
        headers=_headers(admin),
        json={
            "title": {"en": "Race Slots"},
            "draft_schema": {
                "schema_version": 1,
                "blocks": [
                    {
                        "id": "blk_slot",
                        "type": "single_choice",
                        "label": {"en": "Heat"},
                        "required": True,
                        "options": [
                            {"id": "opt_am", "label": {"en": "Morning Heat"}, "max_capacity": 1},
                            {"id": "opt_pm", "label": {"en": "Evening Heat"}, "max_capacity": 2},
                        ],
                    }
                ],
            },
        },
    )
    assert res.status_code == 201, res.text
    fid = res.json()["id"]
    slug = res.json()["slug"]
    await client.post(f"/forms/{fid}/publish", headers=_headers(admin))

    # First booking succeeds
    s1 = await client.post(f"/public/forms/{slug}/submit", json={"answers": {"blk_slot": "opt_am"}})
    assert s1.status_code == 201, s1.text

    # Public form reports live usage
    pub = (await client.get(f"/public/forms/{slug}")).json()
    assert pub["option_usage"]["blk_slot"]["opt_am"] == 1

    # Second booking for same capped option returns 409 Conflict
    s2 = await client.post(f"/public/forms/{slug}/submit", json={"answers": {"blk_slot": "opt_am"}})
    assert s2.status_code == 409, s2.text
    detail = s2.json()["detail"]
    assert "blk_slot" in detail["field_errors"]
    assert detail["option_usage"]["blk_slot"]["opt_am"] == 1

    # Booking the other open slot succeeds
    s3 = await client.post(f"/public/forms/{slug}/submit", json={"answers": {"blk_slot": "opt_pm"}})
    assert s3.status_code == 201, s3.text


@pytest.mark.asyncio
async def test_save_resume_partial_and_edit_after_submit(client, db):
    admin = await _make_user(db, roles=["admin"])

    res = await client.post(
        "/forms",
        headers=_headers(admin),
        json={
            "title": {"en": "Long Application"},
            "settings": {"allow_save_resume": True, "allow_edit_after_submit": True},
            "draft_schema": {
                "schema_version": 1,
                "blocks": [
                    {"id": "blk_name", "type": "short_text", "label": {"en": "Name"}, "required": True},
                    {"id": "blk_note", "type": "long_text", "label": {"en": "Note"}},
                ],
            },
        },
    )
    assert res.status_code == 201, res.text
    fid = res.json()["id"]
    slug = res.json()["slug"]
    await client.post(f"/forms/{fid}/publish", headers=_headers(admin))

    # Save partial draft (without required field complete)
    draft_res = await client.post(
        f"/public/forms/{slug}/draft",
        json={"answers": {"blk_note": "Halfway done"}, "language": "en"},
    )
    assert draft_res.status_code == 200, draft_res.text
    token = draft_res.json()["resume_token"]
    assert draft_res.json()["status"] == "partial"

    # Admin partial filter lists it, completed filter does not
    partials = (await client.get(f"/forms/{fid}/submissions/paged?status_filter=partial", headers=_headers(admin))).json()
    assert partials["total"] == 1
    completed_before = (await client.get(f"/forms/{fid}/submissions/paged?status_filter=completed", headers=_headers(admin))).json()
    assert completed_before["total"] == 0

    # Resume endpoint loads saved draft
    loaded = (await client.get(f"/public/forms/{slug}/draft/{token}")).json()
    assert loaded["answers"]["blk_note"] == "Halfway done"

    # Submit using resume_token promotes partial -> completed and returns edit_token
    sub_res = await client.post(
        f"/public/forms/{slug}/submit",
        json={"answers": {"blk_name": "Tariq", "blk_note": "Done"}, "resume_token": token},
    )
    assert sub_res.status_code == 201, sub_res.text
    edit_token = sub_res.json()["edit_token"]
    assert edit_token == token

    partials_after = (await client.get(f"/forms/{fid}/submissions/paged?status_filter=partial", headers=_headers(admin))).json()
    assert partials_after["total"] == 0
    completed_after = (await client.get(f"/forms/{fid}/submissions/paged?status_filter=completed", headers=_headers(admin))).json()
    assert completed_after["total"] == 1

    # Respondent edits their completed submission via edit_token
    edit_res = await client.post(
        f"/public/forms/{slug}/submit",
        json={"answers": {"blk_name": "Tariq Updated", "blk_note": "Revised"}, "resume_token": edit_token},
    )
    assert edit_res.status_code == 201, edit_res.text
    final_list = (await client.get(f"/forms/{fid}/submissions/paged?status_filter=completed", headers=_headers(admin))).json()
    assert final_list["total"] == 1
    assert final_list["items"][0]["answers"]["blk_name"] == "Tariq Updated"


@pytest.mark.asyncio
async def test_quiz_scoring_computed_export_and_pdf_receipt(client, db):
    admin = await _make_user(db, roles=["admin"])

    res = await client.post(
        "/forms",
        headers=_headers(admin),
        json={
            "title": {"en": "Orbit Quiz", "ar": "اختبار المدار"},
            "settings": {
                "quiz_enabled": True,
                "pass_score": 3,
                "enable_pdf_receipt": True,
            },
            "draft_schema": {
                "schema_version": 1,
                "blocks": [
                    {
                        "id": "blk_q1",
                        "type": "single_choice",
                        "label": {"en": "Planet count?", "ar": "عدد الكواكب؟"},
                        "required": True,
                        "options": [
                            {"id": "opt_8", "label": {"en": "8"}, "points": 2, "is_correct": True},
                            {"id": "opt_9", "label": {"en": "9"}, "points": 0, "is_correct": False},
                        ],
                    },
                    {
                        "id": "blk_q2",
                        "type": "multi_select",
                        "label": {"en": "CubeSat subsystems"},
                        "options": [
                            {"id": "opt_adcs", "label": {"en": "ADCS"}, "points": 1, "is_correct": True},
                            {"id": "opt_eps", "label": {"en": "EPS"}, "points": 1, "is_correct": True},
                            {"id": "opt_none", "label": {"en": "Tire"}, "points": 0, "is_correct": False},
                        ],
                    },
                ],
            },
        },
    )
    assert res.status_code == 201, res.text
    fid = res.json()["id"]
    slug = res.json()["slug"]
    await client.post(f"/forms/{fid}/publish", headers=_headers(admin))

    sub_res = await client.post(
        f"/public/forms/{slug}/submit",
        json={"answers": {"blk_q1": "opt_8", "blk_q2": ["opt_adcs", "opt_eps"]}, "language": "en"},
    )
    assert sub_res.status_code == 201, sub_res.text
    body = sub_res.json()
    quiz = body["computed"]["quiz"]
    assert quiz["score"] == 4
    assert quiz["max_score"] == 4
    assert quiz["percentage"] == 100.0
    assert quiz["correct_count"] == 2
    assert quiz["passed"] is True
    assert body["receipt_token"]

    # Public PDF receipt works with valid token and rejects invalid token
    bad_pdf = await client.get(
        f"/public/forms/{slug}/submissions/{body['submission_id']}/receipt?token=invalidtoken"
    )
    assert bad_pdf.status_code == 403

    ok_pdf = await client.get(
        f"/public/forms/{slug}/submissions/{body['submission_id']}/receipt?token={body['receipt_token']}&lang=en"
    )
    assert ok_pdf.status_code == 200
    assert ok_pdf.headers["content-type"].startswith("application/pdf")
    assert ok_pdf.content.startswith(b"%PDF-")

    # Admin PDF receipt (Arabic)
    ar_pdf = await client.get(
        f"/forms/{fid}/submissions/{body['submission_id']}/receipt?lang=ar",
        headers=_headers(admin),
    )
    assert ar_pdf.status_code == 200
    assert ar_pdf.content.startswith(b"%PDF-")

    # CSV export includes Score columns
    csv_res = await client.get(f"/forms/{fid}/submissions/export?format=csv&lang=en", headers=_headers(admin))
    assert csv_res.status_code == 200
    decoded = csv_res.content.decode("utf-8-sig")
    assert "Score" in decoded
    assert "Passed" in decoded


@pytest.mark.asyncio
async def test_delivery_outbox_jobs_and_retry(client, db, monkeypatch):
    from app.adapters.forms_spacepoint import spacepoint_forms_adapter

    sent_emails: list[dict] = []

    async def fake_send_email(*, to: str, subject: str, html_body: str, attachments=None):
        sent_emails.append({"to": to, "subject": subject, "has_att": bool(attachments)})

    monkeypatch.setattr(spacepoint_forms_adapter, "send_email", fake_send_email)

    admin = await _make_user(db, roles=["admin"])
    res = await client.post(
        "/forms",
        headers=_headers(admin),
        json={
            "title": {"en": "Notify Test"},
            "settings": {
                "notify_emails": ["team@spacepoint.local"],
                "send_respondent_confirmation": True,
                "enable_pdf_receipt": True,
                "webhook_url": "https://example.invalid/hook",
                "webhook_secret": "testsecret",
            },
            "draft_schema": {
                "schema_version": 1,
                "blocks": [
                    {"id": "blk_email", "type": "email", "label": {"en": "Email"}, "required": True},
                ],
            },
        },
    )
    assert res.status_code == 201, res.text
    fid = res.json()["id"]
    slug = res.json()["slug"]
    await client.post(f"/forms/{fid}/publish", headers=_headers(admin))

    sub = await client.post(
        f"/public/forms/{slug}/submit",
        json={"answers": {"blk_email": "alice@spacepoint.local"}},
    )
    assert sub.status_code == 201, sub.text

    deliveries = (await client.get(f"/forms/{fid}/deliveries", headers=_headers(admin))).json()
    job_types = {j["job_type"] for j in deliveries}
    assert {"email_staff", "email_respondent", "webhook"}.issubset(job_types)

    # Retry the email_respondent job explicitly via API using the test DB session
    resp_job = next(j for j in deliveries if j["job_type"] == "email_respondent")
    retried = await client.post(
        f"/forms/{fid}/deliveries/{resp_job['id']}/retry",
        headers=_headers(admin),
    )
    assert retried.status_code == 200, retried.text
    assert retried.json()["status"] == "sent"
    assert any(m["to"] == "alice@spacepoint.local" and m["has_att"] for m in sent_emails)


@pytest.mark.asyncio
async def test_stripe_payments_checkout_webhook_verify_and_exports(client, db, monkeypatch):
    from app.adapters.forms_spacepoint import spacepoint_forms_adapter

    created_sessions: list[dict] = []
    webhook_events: list[dict] = []
    retrieved_sessions: dict[str, dict] = {}

    async def fake_create_checkout_session(
        *,
        currency: str,
        line_items: list[dict],
        success_url: str,
        cancel_url: str,
        customer_email: str | None,
        metadata: dict[str, str],
        allow_promotion_codes: bool,
        automatic_tax: bool = False,
        idempotency_key: str,
    ) -> dict[str, str]:
        sid = f"cs_test_{len(created_sessions) + 1}"
        created_sessions.append(
            {
                "id": sid,
                "currency": currency,
                "line_items": line_items,
                "success_url": success_url,
                "cancel_url": cancel_url,
                "customer_email": customer_email,
                "metadata": metadata,
                "allow_promotion_codes": allow_promotion_codes,
                "idempotency_key": idempotency_key,
            }
        )
        retrieved_sessions[sid] = {
            "id": sid,
            "status": "open",
            "payment_status": "unpaid",
            "payment_intent": None,
            "amount_total": sum(int(i["unit_amount_minor"]) for i in line_items),
            "currency": currency,
            "metadata": metadata,
        }
        return {"session_id": sid, "checkout_url": f"https://checkout.stripe.test/pay/{sid}"}

    async def fake_retrieve_checkout_session(session_id: str) -> dict:
        return retrieved_sessions[session_id]

    def fake_construct_webhook_event(payload: bytes, sig_header: str) -> dict:
        if sig_header != "good_sig":
            raise ValueError("Invalid signature")
        return webhook_events.pop(0)

    monkeypatch.setattr(spacepoint_forms_adapter, "create_checkout_session", fake_create_checkout_session)
    monkeypatch.setattr(spacepoint_forms_adapter, "retrieve_checkout_session", fake_retrieve_checkout_session)
    monkeypatch.setattr(spacepoint_forms_adapter, "construct_stripe_webhook_event", fake_construct_webhook_event)

    admin = await _make_user(db, roles=["admin"])
    create_res = await client.post(
        "/forms",
        headers=_headers(admin),
        json={
            "title": {"en": "Paid Workshop", "ar": "ورشة مدفوعة"},
            "settings": {
                "payment_enabled": True,
                "payment_currency": "AED",
                "payment_amount": 100,
                "payment_label": {"en": "Base Ticket", "ar": "التذكرة الأساسية"},
                "payment_allow_promo_codes": True,
                "enable_pdf_receipt": True,
                "notify_emails": ["finance@spacepoint.local"],
            },
            "draft_schema": {
                "schema_version": 1,
                "blocks": [
                    {
                        "id": "blk_email",
                        "type": "email",
                        "label": {"en": "Email"},
                        "required": True,
                    },
                    {
                        "id": "blk_tier",
                        "type": "single_choice",
                        "label": {"en": "Add-on"},
                        "required": True,
                        "options": [
                            {"id": "opt_free", "label": {"en": "Standard"}, "price": 0},
                            {"id": "opt_vip", "label": {"en": "VIP Kit"}, "price": 50},
                        ],
                    },
                ],
            },
        },
    )
    assert create_res.status_code == 201, create_res.text
    fid = create_res.json()["id"]
    slug = create_res.json()["slug"]
    assert (await client.post(f"/forms/{fid}/publish", headers=_headers(admin))).status_code == 200

    # 1. Submit paid selection (100 base + 50 VIP = 150 AED)
    sub_res = await client.post(
        f"/public/forms/{slug}/submit",
        json={"answers": {"blk_email": "payer@spacepoint.local", "blk_tier": "opt_vip"}},
    )
    assert sub_res.status_code == 201, sub_res.text
    sub_body = sub_res.json()
    sub_id = sub_body["submission_id"]
    assert sub_body["checkout_url"] == "https://checkout.stripe.test/pay/cs_test_1"
    assert sub_body["payment_status"] == "pending"
    assert sub_body["receipt_token"] is None
    assert created_sessions[0]["customer_email"] == "payer@spacepoint.local"
    assert created_sessions[0]["allow_promotion_codes"] is True
    assert sum(i["unit_amount_minor"] for i in created_sessions[0]["line_items"]) == 15000
    assert created_sessions[0]["metadata"]["forms_submission_id"] == sub_id

    # Submission stored as pending_payment with no delivery jobs yet
    pending_list = (
        await client.get(
            f"/forms/{fid}/submissions/paged?status_filter=pending_payment",
            headers=_headers(admin),
        )
    ).json()
    assert pending_list["total"] == 1
    assert pending_list["items"][0]["id"] == sub_id
    assert pending_list["items"][0]["computed"]["payment"]["amount"] == 150
    assert pending_list["items"][0]["computed"]["payment"]["amount_minor"] == 15000
    assert (await client.get(f"/forms/{fid}/deliveries", headers=_headers(admin))).json() == []

    # Cancelled checkout resume URL restores answers even when allow_save_resume is False
    cancel_url = created_sessions[0]["cancel_url"]
    assert "resume=" in cancel_url
    resume_tok = cancel_url.split("resume=")[1].split("&")[0]
    draft_res = await client.get(f"/public/forms/{slug}/draft/{resume_tok}")
    assert draft_res.status_code == 200, draft_res.text
    assert draft_res.json()["answers"]["blk_tier"] == "opt_vip"

    # 2. Invalid webhook signature rejected
    bad_wh = await client.post(
        "/public/forms/stripe/webhook",
        content=b"{}",
        headers={"stripe-signature": "bad_sig"},
    )
    assert bad_wh.status_code == 400

    # 3. Signed checkout.session.completed promotes pending_payment -> completed & enqueues delivery
    webhook_events.append(
        {
            "type": "checkout.session.completed",
            "data": {
                "id": "cs_test_1",
                "payment_status": "paid",
                "payment_intent": "pi_test_123",
                "amount_total": 15000,
                "metadata": created_sessions[0]["metadata"],
            },
        }
    )
    ok_wh = await client.post(
        "/public/forms/stripe/webhook",
        content=b"{}",
        headers={"stripe-signature": "good_sig"},
    )
    assert ok_wh.status_code == 200, ok_wh.text
    assert ok_wh.json()["status"] == "handled"

    deliveries_after_first = (await client.get(f"/forms/{fid}/deliveries", headers=_headers(admin))).json()
    assert len(deliveries_after_first) == 1
    assert deliveries_after_first[0]["job_type"] == "email_staff"

    # 4. Duplicate webhook + verify endpoint are strictly idempotent
    webhook_events.append(
        {
            "type": "checkout.session.completed",
            "data": {
                "id": "cs_test_1",
                "payment_status": "paid",
                "payment_intent": "pi_test_123",
                "amount_total": 15000,
                "metadata": created_sessions[0]["metadata"],
            },
        }
    )
    dup_wh = await client.post(
        "/public/forms/stripe/webhook",
        content=b"{}",
        headers={"stripe-signature": "good_sig"},
    )
    assert dup_wh.status_code == 200
    assert len((await client.get(f"/forms/{fid}/deliveries", headers=_headers(admin))).json()) == 1

    retrieved_sessions["cs_test_1"]["payment_status"] = "paid"
    retrieved_sessions["cs_test_1"]["payment_intent"] = "pi_test_123"
    verify_res = await client.get(f"/public/forms/{slug}/payment/verify?session_id=cs_test_1")
    assert verify_res.status_code == 200, verify_res.text
    verify_body = verify_res.json()
    assert verify_body["payment_status"] == "paid"
    assert verify_body["receipt_token"]
    assert verify_body["computed"]["payment"]["payment_intent_id"] == "pi_test_123"

    # 5. CSV export & PDF receipt include payment information
    csv_res = await client.get(f"/forms/{fid}/submissions/export?format=csv&lang=en", headers=_headers(admin))
    assert csv_res.status_code == 200
    csv_text = csv_res.content.decode("utf-8-sig")
    assert "Payment Status" in csv_text
    assert "Paid" in csv_text
    assert "150" in csv_text
    assert "AED" in csv_text

    pdf_res = await client.get(
        f"/public/forms/{slug}/submissions/{sub_id}/receipt?token={verify_body['receipt_token']}&lang=en"
    )
    assert pdf_res.status_code == 200
    assert pdf_res.content.startswith(b"%PDF-")

    # 6. charge.refunded marks payment status as refunded
    webhook_events.append(
        {
            "type": "charge.refunded",
            "data": {
                "id": "ch_test_1",
                "refunded": True,
                "payment_intent": "pi_test_123",
                "metadata": {},
            },
        }
    )
    ref_wh = await client.post(
        "/public/forms/stripe/webhook",
        content=b"{}",
        headers={"stripe-signature": "good_sig"},
    )
    assert ref_wh.status_code == 200
    sub_detail = (await client.get(f"/forms/{fid}/submissions/{sub_id}", headers=_headers(admin))).json()
    assert sub_detail["computed"]["payment"]["status"] == "refunded"

    # 7. Zero-amount bypass completes immediately without Stripe redirect
    await client.patch(
        f"/forms/{fid}",
        headers=_headers(admin),
        json={
            "settings": {
                "payment_enabled": True,
                "payment_currency": "AED",
                "payment_amount": 0,
            }
        },
    )
    assert (await client.post(f"/forms/{fid}/publish", headers=_headers(admin))).status_code == 200
    free_res = await client.post(
        f"/public/forms/{slug}/submit",
        json={"answers": {"blk_email": "free@spacepoint.local", "blk_tier": "opt_free"}},
    )
    assert free_res.status_code == 201, free_res.text
    assert free_res.json()["checkout_url"] is None
    assert len(created_sessions) == 1


@pytest.mark.asyncio
async def test_stripe_payments_vat_modes_and_regional_currencies(client, db, monkeypatch):
    from app.adapters.forms_spacepoint import spacepoint_forms_adapter

    captured: list[dict] = []

    async def fake_create_checkout_session(
        *,
        currency: str,
        line_items: list[dict],
        success_url: str,
        cancel_url: str,
        customer_email: str | None,
        metadata: dict[str, str],
        allow_promotion_codes: bool,
        automatic_tax: bool = False,
        idempotency_key: str,
    ) -> dict[str, str]:
        sid = f"cs_vat_{len(captured) + 1}"
        captured.append(
            {
                "id": sid,
                "currency": currency,
                "line_items": line_items,
                "metadata": metadata,
                "automatic_tax": automatic_tax,
                "total_minor": sum(int(i["unit_amount_minor"]) for i in line_items),
            }
        )
        return {"session_id": sid, "checkout_url": f"https://checkout.stripe.test/pay/{sid}"}

    async def fake_retrieve_checkout_session(session_id: str) -> dict:
        match = next(c for c in captured if c["id"] == session_id)
        return {
            "id": session_id,
            "status": "complete",
            "payment_status": "paid",
            "payment_intent": f"pi_{session_id}",
            "amount_total": match["total_minor"],
            "currency": match["currency"],
            "metadata": match["metadata"],
        }

    monkeypatch.setattr(spacepoint_forms_adapter, "create_checkout_session", fake_create_checkout_session)
    monkeypatch.setattr(spacepoint_forms_adapter, "retrieve_checkout_session", fake_retrieve_checkout_session)
    admin = await _make_user(db, roles=["admin"])

    # 1. Exclusive 5% VAT on AED (100 + 5 = 105 AED -> 10500 minor, 2 Stripe line items)
    r1 = await client.post(
        "/forms",
        headers=_headers(admin),
        json={
            "title": {"en": "UAE VAT Exclusive"},
            "settings": {
                "payment_enabled": True,
                "payment_currency": "AED",
                "payment_amount": 100,
                "payment_tax_mode": "exclusive",
                "payment_tax_rate": 5,
                "payment_tax_label": {"en": "UAE VAT", "ar": "ضريبة القيمة المضافة"},
            },
            "draft_schema": {"schema_version": 1, "blocks": []},
        },
    )
    assert r1.status_code == 201, r1.text
    f1, s1 = r1.json()["id"], r1.json()["slug"]
    await client.post(f"/forms/{f1}/publish", headers=_headers(admin))
    sub1 = await client.post(f"/public/forms/{s1}/submit", json={"answers": {}})
    assert sub1.status_code == 201, sub1.text
    assert captured[-1]["currency"] == "AED"
    assert captured[-1]["total_minor"] == 10500
    assert len(captured[-1]["line_items"]) == 2
    assert captured[-1]["automatic_tax"] is False
    pay1 = sub1.json()["computed"]["payment"]
    assert pay1["subtotal"] == 100
    assert pay1["tax_amount"] == 5
    assert pay1["amount"] == 105

    # 2. Inclusive 15% VAT on SAR (115 SAR total, 15 SAR included tax, 11500 minor)
    r2 = await client.post(
        "/forms",
        headers=_headers(admin),
        json={
            "title": {"en": "KSA VAT Inclusive"},
            "settings": {
                "payment_enabled": True,
                "payment_currency": "SAR",
                "payment_amount": 115,
                "payment_tax_mode": "inclusive",
                "payment_tax_rate": 15,
            },
            "draft_schema": {"schema_version": 1, "blocks": []},
        },
    )
    assert r2.status_code == 201, r2.text
    f2, s2 = r2.json()["id"], r2.json()["slug"]
    await client.post(f"/forms/{f2}/publish", headers=_headers(admin))
    sub2 = await client.post(f"/public/forms/{s2}/submit", json={"answers": {}})
    assert sub2.status_code == 201, sub2.text
    assert captured[-1]["currency"] == "SAR"
    assert captured[-1]["total_minor"] == 11500
    assert len(captured[-1]["line_items"]) == 1
    assert sub2.json()["computed"]["payment"]["tax_amount"] == 15

    # 3. 3-decimal currency KWD (10.25 KWD -> 10250 minor, divisible by 10!)
    r3 = await client.post(
        "/forms",
        headers=_headers(admin),
        json={
            "title": {"en": "Kuwait Fee"},
            "settings": {
                "payment_enabled": True,
                "payment_currency": "KWD",
                "payment_amount": 10.25,
                "payment_tax_mode": "none",
            },
            "draft_schema": {"schema_version": 1, "blocks": []},
        },
    )
    assert r3.status_code == 201, r3.text
    f3, s3 = r3.json()["id"], r3.json()["slug"]
    await client.post(f"/forms/{f3}/publish", headers=_headers(admin))
    sub3 = await client.post(f"/public/forms/{s3}/submit", json={"answers": {}})
    assert sub3.status_code == 201, sub3.text
    assert captured[-1]["currency"] == "KWD"
    assert captured[-1]["total_minor"] == 10250
    assert captured[-1]["total_minor"] % 10 == 0

    # 4. Nigerian Naira (NGN) with Stripe Automatic Tax
    r4 = await client.post(
        "/forms",
        headers=_headers(admin),
        json={
            "title": {"en": "Nigeria Workshop"},
            "settings": {
                "payment_enabled": True,
                "payment_currency": "NGN",
                "payment_amount": 5000,
                "payment_tax_mode": "stripe_automatic",
            },
            "draft_schema": {"schema_version": 1, "blocks": []},
        },
    )
    assert r4.status_code == 201, r4.text
    f4, s4 = r4.json()["id"], r4.json()["slug"]
    await client.post(f"/forms/{f4}/publish", headers=_headers(admin))
    sub4 = await client.post(f"/public/forms/{s4}/submit", json={"answers": {}})
    assert sub4.status_code == 201, sub4.text
    assert captured[-1]["currency"] == "NGN"
    assert captured[-1]["total_minor"] == 500000
    assert captured[-1]["automatic_tax"] is True

    # 5. Finalize sub1 as paid, then check CSV export includes VAT column & PDF receipt works
    verify1 = await client.get(f"/public/forms/{s1}/payment/verify?session_id=cs_vat_1")
    assert verify1.status_code == 200, verify1.text
    assert verify1.json()["payment_status"] == "paid"
    csv_res = await client.get(f"/forms/{f1}/submissions/export?format=csv&lang=en", headers=_headers(admin))
    assert csv_res.status_code == 200
    csv_text = csv_res.content.decode("utf-8-sig")
    assert "VAT" in csv_text
    assert "105" in csv_text
    pdf_res = await client.get(
        f"/forms/{f1}/submissions/{sub1.json()['submission_id']}/receipt?lang=en",
        headers=_headers(admin),
    )
    assert pdf_res.status_code == 200
    assert pdf_res.content.startswith(b"%PDF-")

    # 6. Verify BHD, OMR, EGP, EUR, USD are all accepted by FormSettings schema
    for cur in ("BHD", "OMR", "EGP", "EUR", "USD"):
        rc = await client.post(
            "/forms",
            headers=_headers(admin),
            json={
                "title": {"en": f"Test {cur}"},
                "settings": {"payment_enabled": True, "payment_currency": cur, "payment_amount": 10},
                "draft_schema": {"schema_version": 1, "blocks": []},
            },
        )
        assert rc.status_code == 201, f"Failed for {cur}: {rc.text}"

    # 7. Conditional "payment" block: hidden skips checkout, visible charges
    rc_blk = await client.post(
        "/forms",
        headers=_headers(admin),
        json={
            "title": {"en": "Conditional Payment Block"},
            "settings": {
                "payment_enabled": True,
                "payment_currency": "AED",
                "payment_amount": 200,
            },
            "draft_schema": {
                "schema_version": 1,
                "blocks": [
                    {
                        "id": "blk_paid_q",
                        "type": "toggle",
                        "label": {"en": "Need VIP pass?"},
                        "required": False,
                    },
                    {
                        "id": "blk_pay",
                        "type": "payment",
                        "label": {"en": "Payment"},
                        "show_if": {
                            "match": "all",
                            "rules": [{"field_id": "blk_paid_q", "operator": "eq", "value": True}],
                        },
                    },
                ],
            },
        },
    )
    assert rc_blk.status_code == 201, rc_blk.text
    fp, sp = rc_blk.json()["id"], rc_blk.json()["slug"]
    assert any(b["type"] == "payment" for b in rc_blk.json()["draft_schema"]["blocks"])
    await client.post(f"/forms/{fp}/publish", headers=_headers(admin))

    skip_res = await client.post(f"/public/forms/{sp}/submit", json={"answers": {"blk_paid_q": False}})
    assert skip_res.status_code == 201, skip_res.text
    assert skip_res.json()["checkout_url"] is None

    charge_res = await client.post(f"/public/forms/{sp}/submit", json={"answers": {"blk_paid_q": True}})
    assert charge_res.status_code == 201, charge_res.text
    assert charge_res.json()["checkout_url"] is not None
    assert captured[-1]["total_minor"] == 20000
