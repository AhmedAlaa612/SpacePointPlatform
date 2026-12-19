"""Tests for Sales Leads, zero-leakage duplicate detection, pool anonymization, and Website bridge."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, get_password_hash
from app.models.enums import UserRole
from app.models.sales.partner import SalesPartnerProfile
from app.models.spine.organization import Organization
from app.models.user import User
from app.models.website_estimator import WebsiteEstimatorProgram
from app.models.website_newsletter import WebsiteLead


def _hdrs(user: User) -> dict[str, str]:
    roles = [r.value if hasattr(r, "value") else str(r) for r in (user.roles or [])]
    return {"Authorization": f"Bearer {create_access_token(str(user.id), roles)}"}


async def _seed_sales_basics(db: AsyncSession):
    suf = uuid.uuid4().hex[:6]
    ops = User(
        id=uuid.uuid4(),
        email=f"ops_lead_{suf}@spacepoint.test",
        full_name="Ops Lead",
        password_hash=get_password_hash("Test1234!"),
        roles=[UserRole.operations],
        status="active",
    )
    partner = User(
        id=uuid.uuid4(),
        email=f"bd_lead_{suf}@spacepoint.test",
        full_name="Partner Lead",
        password_hash=get_password_hash("Test1234!"),
        roles=[UserRole.bd_partner],
        status="active",
    )
    prog = WebsiteEstimatorProgram(
        id=uuid.uuid4(),
        slug=f"quick-flight-{suf}",
        name="Quick Flight Workshop",
        tagline="Introductory CubeSat session",
        duration="3 hours",
        basis="Per cohort",
        pricing_mode="fixed_cohort",
        base_price=4500,
        is_active=True,
        show_in_sales=True,
    )
    org = Organization(
        id=uuid.uuid4(),
        name_latin=f"Al Noor International School {suf}",
        org_type="school",
        country="UAE",
        website_domain=f"alnoor-{suf}.edu.ae",
        aliases=[f"Al Noor {suf}"],
        source="Team",
    )
    db.add_all([ops, partner, prog, org])
    await db.flush()
    db.add(
        SalesPartnerProfile(
            user_id=partner.id,
            onboarding_status="approved",
            partner_status="active",
            agreement_signed_at=datetime.now(timezone.utc),
        )
    )
    await db.flush()
    return ops, partner, prog, org, suf


@pytest.mark.asyncio
async def test_partner_submit_zero_leakage_and_admin_duplicate_match(
    client: AsyncClient, db: AsyncSession
):
    ops, partner, prog, org, suf = await _seed_sales_basics(db)

    # Partner submits a lead matching existing Organization domain
    sub_res = await client.post(
        "/sales/leads/submit",
        headers=_hdrs(partner),
        json={
            "org_name": f"Al Noor Academy {suf}",
            "org_type": "School / School Group",
            "country": "UAE",
            "website_url": f"https://www.alnoor-{suf}.edu.ae/stem",
            "offering_ids": [str(prog.id)],
            "track_key": "active_bd",
            "existing_connection": "I know a relevant contact",
            "business_case": "Interested in a 3-hour Quick Flight workshop for Grade 10.",
            "estimated_value_aed": 18000,
        },
    )
    assert sub_res.status_code == 200
    body = sub_res.json()
    assert body["message"] == "Lead submitted for team review"
    lead_id = body["id"]

    # Admin reviews pending lead manually and links existing org + approves to submitter
    pend_res = await client.get("/sales/admin/leads/pending", headers=_hdrs(ops))
    assert pend_res.status_code == 200
    assert any(r["id"] == lead_id for r in pend_res.json())

    # Admin links existing org and approves directly to submitting partner
    dec_res = await client.post(
        f"/sales/admin/leads/{lead_id}/decide",
        headers=_hdrs(ops),
        json={
            "action": "approve_and_assign_submitter",
            "link_organization_id": str(org.id),
        },
    )
    assert dec_res.status_code == 200
    assert dec_res.json()["pool_status"] == "assigned"
    assert dec_res.json()["organization_id"] == str(org.id)


@pytest.mark.asyncio
async def test_pool_anonymization_and_website_lead_bridge(
    client: AsyncClient, db: AsyncSession
):
    ops, partner, prog, _org, suf = await _seed_sales_basics(db)

    # Team creates an anonymized pool lead
    secret_name = f"Secret Royal Academy {suf}"
    tl_res = await client.post(
        "/sales/admin/leads",
        headers=_hdrs(ops),
        json={
            "org_name": secret_name,
            "org_type": "School / School Group",
            "country": "UAE",
            "offering_ids": [str(prog.id)],
            "estimated_value_aed": 30000,
            "priority": "A",
            "is_anonymized_in_pool": True,
            "pool_label": f"Private School Group ({suf})",
        },
    )
    assert tl_res.status_code == 201

    pool_res = await client.get("/sales/pool/paged", headers=_hdrs(partner))
    assert pool_res.status_code == 200
    items = pool_res.json()["items"]
    matched = next(i for i in items if suf in i["display_label"])
    assert secret_name not in matched["display_label"]

    # Website lead stays separate until 1-click Send to Pool (idempotent)
    wl = WebsiteLead(
        id=uuid.uuid4(),
        email=f"web_{suf}@school.ae",
        lead_type="estimator",
        status="new",
        reference_code=f"SP-WEB-{suf}",
        organization_name=f"Web Inquiry School {suf}",
        contact_name="Dr. Mona",
        program_slug=prog.slug,
        program_name=prog.name,
        estimated_total_aed=25000,
    )
    db.add(wl)
    await db.flush()

    send1 = await client.post(
        f"/sales/admin/website-leads/{wl.id}/send-to-pool",
        headers=_hdrs(ops),
    )
    assert send1.status_code == 200
    assert send1.json()["source"] == "Website"
    assert send1.json()["pool_status"] == "pool"

    send2 = await client.post(
        f"/sales/admin/website-leads/{wl.id}/send-to-pool",
        headers=_hdrs(ops),
    )
    assert send2.status_code == 200
    assert send2.json()["id"] == send1.json()["id"]
