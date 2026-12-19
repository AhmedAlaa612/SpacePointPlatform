"""Tests for Sales Config persistence, shared WebsiteProgram toggles, and Receipt commissions."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, get_password_hash
from app.models.enums import UserRole
from app.models.inventory.commercial_document import CommercialDocument
from app.models.sales.partner import SalesPartnerProfile
from app.models.user import User
from app.models.website_estimator import WebsiteEstimatorProgram


def _hdrs(user: User) -> dict[str, str]:
    roles = [r.value if hasattr(r, "value") else str(r) for r in (user.roles or [])]
    return {"Authorization": f"Bearer {create_access_token(str(user.id), roles)}"}


@pytest.mark.asyncio
async def test_config_updates_and_receipt_commission_flow(
    client: AsyncClient, db: AsyncSession
):
    suf = uuid.uuid4().hex[:6]
    ops = User(
        id=uuid.uuid4(),
        email=f"ops_cfg_{suf}@spacepoint.test",
        full_name="Ops Config",
        password_hash=get_password_hash("Test1234!"),
        roles=[UserRole.operations],
        status="active",
    )
    partner = User(
        id=uuid.uuid4(),
        email=f"bd_cfg_{suf}@spacepoint.test",
        full_name="Partner Config",
        password_hash=get_password_hash("Test1234!"),
        roles=[UserRole.bd_partner],
        status="active",
    )
    prog = WebsiteEstimatorProgram(
        id=uuid.uuid4(),
        slug=f"satkit-lab-{suf}",
        name="University SatKit Lab",
        tagline="University aerospace engineering lab",
        duration="24 hours",
        basis="Per cohort",
        pricing_mode="fixed_cohort",
        base_price=50000,
        is_active=True,
        show_in_sales=True,
    )
    db.add_all([ops, partner, prog])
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
    ops_h = _hdrs(ops)
    partner_h = _hdrs(partner)

    # Update time limits and offering visibility
    tl_res = await client.put(
        "/sales/admin/config/time-limits",
        headers=ops_h,
        json={
            "review_sla_business_days": 3,
            "first_outreach_days": 10,
            "update_interval_days": 21,
            "initial_protection_days": 90,
            "default_extension_days": 45,
            "max_extensions": 3,
            "expiry_warning_days": 10,
        },
    )
    assert tl_res.status_code == 200
    assert tl_res.json()["initial_protection_days"] == 90

    off_res = await client.patch(
        f"/sales/admin/config/offerings/{prog.id}",
        headers=ops_h,
        json={"show_on_website": False, "show_in_sales": True},
    )
    assert off_res.status_code == 200
    assert off_res.json()["show_on_website"] is False

    # Dynamic pipeline stage create + delete
    st_res = await client.post(
        "/sales/admin/config/stages",
        headers=ops_h,
        json={
            "key": f"custom_demo_{suf}",
            "label": "Custom Demo Stage",
            "sort_order": 99,
            "partner_can_set": True,
            "is_terminal": False,
            "is_active": True,
        },
    )
    assert st_res.status_code == 201
    st_id = st_res.json()["id"]
    assert (
        await client.delete(f"/sales/admin/config/stages/{st_id}", headers=ops_h)
    ).status_code == 204

    # Create lead -> assign to partner -> adjust commission rate to 6% -> close won with receipt
    lead_id = (
        await client.post(
            "/sales/admin/leads",
            headers=ops_h,
            json={
                "org_name": f"Commission Uni {suf}",
                "org_type": "University",
                "country": "UAE",
                "offering_ids": [str(prog.id)],
                "estimated_value_aed": 50000,
                "priority": "A",
                "is_anonymized_in_pool": False,
            },
        )
    ).json()["id"]

    asg_res = await client.post(
        f"/sales/pool/{lead_id}/request",
        headers=partner_h,
        json={"track_key": "active_bd"},
    )
    assert asg_res.status_code == 200
    assert asg_res.json()["commission_rate_pct"] == 10.0
    asg_id = asg_res.json()["id"]
    await client.post(
        f"/sales/admin/assignments/{asg_id}/decision",
        headers=ops_h,
        json={"approve": True},
    )
    rate_res = await client.patch(
        f"/sales/admin/assignments/{asg_id}/rate",
        headers=ops_h,
        json={"commission_rate_pct": 6.0},
    )
    assert rate_res.status_code == 200
    assert rate_res.json()["commission_rate_pct"] == 6.0

    quotation = CommercialDocument(
        id=uuid.uuid4(),
        doc_type="quotation",
        doc_number=f"QUO-2026-{suf}",
        status="issued",
        client_name=f"Commission Uni {suf}",
        issue_date=date.today(),
        subtotal_aed=40000,
        vat_amount_aed=2000,
        total_aed=42000,
    )
    receipt = CommercialDocument(
        id=uuid.uuid4(),
        doc_type="receipt",
        doc_number=f"REC-2026-{suf}",
        status="paid",
        client_name=f"Commission Uni {suf}",
        issue_date=date.today(),
        subtotal_aed=40000,
        vat_amount_aed=2000,
        total_aed=42000,
    )
    db.add_all([quotation, receipt])
    await db.flush()

    # Non-receipt commercial document rejected (422)
    bad_comm = await client.post(
        "/sales/admin/commissions/from-receipt",
        headers=ops_h,
        json={"assignment_id": asg_id, "commercial_document_id": str(quotation.id)},
    )
    assert bad_comm.status_code == 422

    # Valid receipt creates commission from ex-VAT subtotal (6% of 40,000 = 2,400)
    ok_comm = await client.post(
        "/sales/admin/commissions/from-receipt",
        headers=ops_h,
        json={"assignment_id": asg_id, "commercial_document_id": str(receipt.id)},
    )
    assert ok_comm.status_code == 200
    c_data = ok_comm.json()
    assert c_data["eligible_collected_aed"] == 40000.0
    assert c_data["rate_pct"] == 6.0
    assert c_data["commission_aed"] == 2400.0

    # Duplicate receipt commission blocked (409)
    dup_comm = await client.post(
        "/sales/admin/commissions/from-receipt",
        headers=ops_h,
        json={"assignment_id": asg_id, "commercial_document_id": str(receipt.id)},
    )
    assert dup_comm.status_code == 409

    # Approve and mark paid; partner sees it on /sales/commissions/paged
    await client.patch(
        f"/sales/admin/commissions/{c_data['id']}",
        headers=ops_h,
        json={"status": "approved"},
    )
    paid_res = await client.patch(
        f"/sales/admin/commissions/{c_data['id']}",
        headers=ops_h,
        json={"status": "paid", "payout_reference": "WIRE-991"},
    )
    assert paid_res.status_code == 200
    assert paid_res.json()["status"] == "paid"

    partner_comms = await client.get("/sales/commissions/paged", headers=partner_h)
    assert partner_comms.status_code == 200
    assert any(item["id"] == c_data["id"] and item["status"] == "paid" for item in partner_comms.json()["items"])
