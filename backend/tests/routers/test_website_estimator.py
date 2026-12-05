"""Tests for the Website Program & Quotation Estimator:
- Public GET /public/website/estimator-config seeds defaults & exposes only public data
- Public POST /public/website/estimator-events records drop-off funnel steps
- Public POST /public/leads with lead_type='estimator' persists full estimator snapshot,
  returns reference_code, and renders SpacePoint Portal Letterhead PDFs
- Admin /admin/website/estimator/* CRUD (audiences, programs, case-study mapping,
  requests, status updates, analytics drop-off) requires website_admin permissions
"""

import uuid

import pytest
from sqlalchemy import delete, select, text

from app.core.security import create_access_token, get_password_hash
from app.models.notification import Notification
from app.models.user import User
from app.models.website_case_study import WebsiteCaseStudy
from app.models.website_config import WebsiteConfig
from app.models.website_estimator import (
    WebsiteAudienceGroup,
    WebsiteEstimatorEvent,
    WebsiteEstimatorProgram,
)
from app.models.website_newsletter import WebsiteLead


async def _ensure_schema(db):
    conn = await db.connection()
    for tbl in (
        WebsiteConfig.__table__,
        WebsiteAudienceGroup.__table__,
        WebsiteEstimatorProgram.__table__,
        WebsiteEstimatorEvent.__table__,
        WebsiteCaseStudy.__table__,
        WebsiteLead.__table__,
    ):
        await conn.run_sync(lambda c, t=tbl: t.create(c, checkfirst=True))

    await db.execute(
        text("ALTER TABLE website_case_studies ADD COLUMN IF NOT EXISTS audience_groups JSONB NOT NULL DEFAULT '[]'::jsonb;")
    )
    await db.execute(
        text("ALTER TABLE website_case_studies ADD COLUMN IF NOT EXISTS age_groups JSONB NOT NULL DEFAULT '[]'::jsonb;")
    )
    await db.execute(
        text("ALTER TABLE website_audience_groups ADD COLUMN IF NOT EXISTS allowed_age_groups JSONB NOT NULL DEFAULT '[]'::jsonb;")
    )
    await db.execute(
        text("ALTER TABLE website_case_studies ADD COLUMN IF NOT EXISTS mapped_program_slug VARCHAR(64);")
    )
    await db.execute(
        text("ALTER TABLE website_case_studies ADD COLUMN IF NOT EXISTS default_participants INTEGER;")
    )
    for col_ddl in (
        "reference_code VARCHAR(32)",
        "request_mode VARCHAR(32)",
        "contact_name VARCHAR(255)",
        "organization_name VARCHAR(255)",
        "phone VARCHAR(64)",
        "audience_slug VARCHAR(64)",
        "audience_label VARCHAR(255)",
        "goal_text VARCHAR(512)",
        "program_slug VARCHAR(64)",
        "program_name VARCHAR(255)",
        "participants INTEGER",
        "age_group VARCHAR(64)",
        "language VARCHAR(64)",
        "location_pref VARCHAR(128)",
        "preferred_start VARCHAR(64)",
        "schedule_pref VARCHAR(128)",
        "cohorts INTEGER",
        "estimated_total_aed INTEGER",
        "per_participant_aed INTEGER",
        "estimated_list_total_aed INTEGER",
        "kits_needed INTEGER",
        "instructors_label VARCHAR(128)",
        "session_id VARCHAR(64)",
        "admin_notes TEXT",
        "snapshot JSONB NOT NULL DEFAULT '{}'::jsonb",
        "updated_at TIMESTAMP WITH TIME ZONE",
    ):
        await db.execute(text(f"ALTER TABLE website_leads ADD COLUMN IF NOT EXISTS {col_ddl};"))
    await db.flush()


async def _make_user(db, roles):
    user = User(
        id=uuid.uuid4(),
        full_name="Estimator Admin",
        email=f"est-{uuid.uuid4().hex[:8]}@example.com",
        password_hash=get_password_hash("pass"),
        roles=roles,
        status="active",
    )
    db.add(user)
    await db.flush()
    return user


def _headers(user):
    return {"Authorization": f"Bearer {create_access_token(user.id, user.roles)}"}


@pytest.mark.asyncio
async def test_public_estimator_config_seeds_and_serves(db, client):
    await _ensure_schema(db)
    await db.execute(delete(WebsiteAudienceGroup))
    await db.execute(delete(WebsiteEstimatorProgram))
    await db.flush()

    resp = await client.get("/public/website/estimator-config")
    assert resp.status_code == 200, resp.text
    data = resp.json()

    aud_slugs = {a["slug"] for a in data["audiences"]}
    assert {"school", "uni", "org", "family"}.issubset(aud_slugs)

    prog_slugs = {p["slug"] for p in data["programs"]}
    assert {
        "quick",
        "shallow",
        "mission",
        "journey",
        "lab",
        "family-day",
        "team",
        "upskill",
        "reward",
        "satparty",
        "rocket",
        "competition-event",
        "help",
    }.issubset(prog_slugs)
    assert "Mixed" not in data["age_groups"]
    school_aud = next(a for a in data["audiences"] if a["slug"] == "school")
    assert school_aud["allowed_age_groups"] == ["6–11", "12–14", "15–18"]
    org_aud = next(a for a in data["audiences"] if a["slug"] == "org")
    assert "Adults / Employees" in org_aud["allowed_age_groups"]


@pytest.mark.asyncio
async def test_public_estimator_funnel_submit_and_pdf(db, client, monkeypatch):
    await _ensure_schema(db)
    admin = await _make_user(db, ["admin"])

    sent_emails: list[str] = []

    async def _capture_send_email(*args, **kwargs):
        if kwargs.get("to"):
            sent_emails.append(kwargs["to"])
        return None

    monkeypatch.setattr("app.routers.public_content.send_email", _capture_send_email)

    session_id = f"sess-{uuid.uuid4().hex[:8]}"
    for stage in ("flow_started", "onboarding_completed", "estimate_viewed"):
        r_ev = await client.post(
            "/public/website/estimator-events",
            json={
                "session_id": session_id,
                "event_type": stage,
                "audience_slug": "school",
                "program_slug": "shallow",
                "participants": 30,
                "age_group": "12–14",
                "cohorts": 2,
            },
        )
        assert r_ev.status_code == 201, r_ev.text

    # Drop-off session that never submits
    drop_session = f"drop-{uuid.uuid4().hex[:8]}"
    await client.post(
        "/public/website/estimator-events",
        json={"session_id": drop_session, "event_type": "flow_started", "audience_slug": "family"},
    )

    submit_resp = await client.post(
        "/public/leads",
        json={
            "lead_type": "estimator",
            "request_mode": "proposal",
            "contact_name": "Noura Al Mazrouei",
            "email": "noura@gems-school.ae",
            "phone": "+971501112233",
            "organization_name": "GEMS STEM Academy",
            "audience_slug": "school",
            "audience_label": "Schools & Teachers",
            "goal_text": "Multi-session STEM camp",
            "program_slug": "shallow",
            "program_name": "Shallow Flight",
            "participants": 30,
            "age_group": "12–14",
            "language": "Bilingual",
            "location_pref": "On-site at venue",
            "preferred_start": "2027-01",
            "schedule_pref": "Weekdays (School / Work hours)",
            "cohorts": 2,
            "estimated_total_aed": 72000,
            "per_participant_aed": 2400,
            "estimated_list_total_aed": 75000,
            "kits_needed": 6,
            "instructors_label": "3 SpacePoint Instructors",
            "session_id": session_id,
            "details": {"duration": "4 weeks", "basis": "Per participant"},
        },
    )
    assert submit_resp.status_code == 200, submit_resp.text
    sub_data = submit_resp.json()
    assert sub_data["success"] is True
    assert sub_data["reference_code"].startswith("SP-REQ-")

    pdf_resp = await client.get(f"/public/website/leads/{sub_data['reference_code']}/pdf")
    assert pdf_resp.status_code == 200, pdf_resp.text
    assert pdf_resp.headers["content-type"] == "application/pdf"
    assert pdf_resp.content[:4] == b"%PDF"

    # Verify both email + Portal in-app Notification were triggered for admin
    from app.routers.public_content import flush_pending_lead_emails

    await flush_pending_lead_emails()
    assert admin.email in sent_emails
    notif_rows = (
        await db.execute(
            select(Notification).where(
                Notification.user_id == admin.id,
                Notification.type == "estimator_request",
            )
        )
    ).scalars().all()
    assert len(notif_rows) == 1
    assert sub_data["reference_code"] in notif_rows[0].title

    # Admin checks
    non_admin = await _make_user(db, ["student"])
    assert (await client.get("/admin/website/estimator/analytics", headers=_headers(non_admin))).status_code == 403

    analytics_resp = await client.get("/admin/website/estimator/analytics?days=30", headers=_headers(admin))
    assert analytics_resp.status_code == 200, analytics_resp.text
    analytics = analytics_resp.json()
    stage_counts = [s["sessions"] for s in analytics["stages"]]
    assert stage_counts == sorted(stage_counts, reverse=True)
    stage_map = {s["stage"]: s["sessions"] for s in analytics["stages"]}
    assert stage_map["flow_started"] >= 2
    assert stage_map["submitted"] >= 1
    assert any(p["program_slug"] == "shallow" for p in analytics["program_breakdown"])
    assert analytics["summary"]["total_submitted"] >= 1
    assert any(u["session_id"] == drop_session for u in analytics["recent_unconverted"])
    assert any(l["session_id"] == session_id and l["submitted"] for l in analytics["selection_log"])

    sliced_resp = await client.get(
        "/admin/website/estimator/analytics?days=30&audience_slugs=family",
        headers=_headers(admin),
    )
    assert sliced_resp.status_code == 200
    sliced = sliced_resp.json()
    assert all(l["audience_slug"] == "family" for l in sliced["selection_log"])
    assert any(l["session_id"] == drop_session for l in sliced["selection_log"])
    assert not any(l["session_id"] == session_id for l in sliced["selection_log"])

    req_list = await client.get("/admin/website/estimator/requests", headers=_headers(admin))
    assert req_list.status_code == 200
    items = req_list.json()
    created = next(i for i in items if i["id"] == sub_data["id"])
    assert created["reference_code"] == sub_data["reference_code"]
    assert created["estimated_total_aed"] == 72000

    patch_resp = await client.patch(
        f"/admin/website/estimator/requests/{sub_data['id']}",
        headers=_headers(admin),
        json={"status": "proposal_sent", "admin_notes": "Sent tailored proposal via email"},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["status"] == "proposal_sent"

    admin_pdf = await client.get(
        f"/admin/website/estimator/requests/{sub_data['id']}/pdf",
        headers=_headers(admin),
    )
    assert admin_pdf.status_code == 200
    assert admin_pdf.content[:4] == b"%PDF"


@pytest.mark.asyncio
async def test_admin_crud_audiences_programs_and_case_study_mapping(db, client):
    await _ensure_schema(db)
    admin = await _make_user(db, ["admin"])

    cs = WebsiteCaseStudy(
        id=uuid.uuid4(),
        title="Sharjah School CubeSat Week",
        slug=f"sharjah-cubesat-{uuid.uuid4().hex[:6]}",
        category="School Program",
        card_summary="Hands-on 30-student CubeSat build.",
        cover_image_url="https://example.com/cover.jpg",
        is_published=True,
    )
    db.add(cs)
    await db.flush()

    map_resp = await client.put(
        f"/admin/website/estimator/case-studies/{cs.id}/mapping",
        headers=_headers(admin),
        json={
            "audience_groups": ["school", "org"],
            "age_groups": ["12–14", "15–18"],
            "mapped_program_slug": "shallow",
            "default_participants": 35,
        },
    )
    assert map_resp.status_code == 200, map_resp.text
    assert map_resp.json()["audience_groups"] == ["school", "org"]
    assert map_resp.json()["mapped_program_slug"] == "shallow"

    aud_create = await client.post(
        "/admin/website/estimator/audiences",
        headers=_headers(admin),
        json={
            "slug": f"govt-{uuid.uuid4().hex[:4]}",
            "title": "Government Youth Councils",
            "subtitle": "National youth innovation labs",
            "default_participants": 80,
            "default_age_group": "Mixed",
            "goals": [
                {
                    "id": "govt-lab",
                    "title": "National Youth Space Lab",
                    "description": "Custom multi-cohort program",
                    "default_program_slug": "mission",
                    "default_participants": 80,
                }
            ],
            "display_order": 5,
            "is_active": True,
        },
    )
    assert aud_create.status_code == 201, aud_create.text
    aud_id = aud_create.json()["id"]

    prog_create = await client.post(
        "/admin/website/estimator/programs",
        headers=_headers(admin),
        json={
            "slug": f"hackathon-{uuid.uuid4().hex[:4]}",
            "name": "48-Hour Space Hackathon",
            "tagline": "Weekend mission sprint",
            "duration": "2 days",
            "basis": "Per participant",
            "pricing_mode": "per_head",
            "base_price": 450,
            "min_participants": 20,
            "max_participants": 200,
            "kit_ratio": 5,
            "kit_rule": "standard",
            "instructor_ratio": 10,
            "min_instructors": 2,
            "instructor_rule": "standard",
            "audience_slugs": ["uni", "org"],
            "display_order": 8,
            "is_active": True,
        },
    )
    assert prog_create.status_code == 201, prog_create.text
    prog_id = prog_create.json()["id"]

    assert (await client.delete(f"/admin/website/estimator/audiences/{aud_id}", headers=_headers(admin))).status_code == 204
    assert (await client.delete(f"/admin/website/estimator/programs/{prog_id}", headers=_headers(admin))).status_code == 204
