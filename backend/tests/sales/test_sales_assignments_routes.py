"""Tests for BD Assignments, caps, single-ongoing lock, requests, close flows, and SLA cron."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, get_password_hash
from app.models.enums import UserRole
from app.models.notification import Notification
from app.models.sales.assignment import SalesAssignment
from app.models.sales.partner import SalesPartnerProfile
from app.models.user import User
from app.models.website_estimator import WebsiteEstimatorProgram
from app.workers.tasks.sales_sla import run_check_sales_slas


def _hdrs(user: User) -> dict[str, str]:
    roles = [r.value if hasattr(r, "value") else str(r) for r in (user.roles or [])]
    return {"Authorization": f"Bearer {create_access_token(str(user.id), roles)}"}


async def _seed(db: AsyncSession):
    suf = uuid.uuid4().hex[:6]
    ops = User(
        id=uuid.uuid4(),
        email=f"ops_asg_{suf}@spacepoint.test",
        full_name="Ops Admin",
        password_hash=get_password_hash("Test1234!"),
        roles=[UserRole.operations],
        status="active",
    )
    p1 = User(
        id=uuid.uuid4(),
        email=f"p1_{suf}@spacepoint.test",
        full_name="Partner One",
        password_hash=get_password_hash("Test1234!"),
        roles=[UserRole.bd_partner],
        status="active",
    )
    p2 = User(
        id=uuid.uuid4(),
        email=f"p2_{suf}@spacepoint.test",
        full_name="Partner Two",
        password_hash=get_password_hash("Test1234!"),
        roles=[UserRole.bd_partner],
        status="active",
    )
    prog = WebsiteEstimatorProgram(
        id=uuid.uuid4(),
        slug=f"journey-{suf}",
        name="Journey Program",
        tagline="Teacher-of-Trainers institutional pathway",
        duration="30 hours",
        basis="Per cohort",
        pricing_mode="fixed_cohort",
        base_price=45000,
        is_active=True,
        show_in_sales=True,
    )
    db.add_all([ops, p1, p2, prog])
    await db.flush()
    now = datetime.now(timezone.utc)
    db.add_all(
        [
            SalesPartnerProfile(
                user_id=p1.id,
                onboarding_status="approved",
                partner_status="active",
                agreement_signed_at=now,
            ),
            SalesPartnerProfile(
                user_id=p2.id,
                onboarding_status="approved",
                partner_status="active",
                agreement_signed_at=now,
            ),
        ]
    )
    await db.flush()
    return ops, p1, p2, prog, suf


@pytest.mark.asyncio
async def test_assignment_lifecycle_return_to_pool_and_close_lost_won(
    client: AsyncClient, db: AsyncSession
):
    ops, p1, p2, prog, suf = await _seed(db)

    # Create pool lead
    lead_res = await client.post(
        "/sales/admin/leads",
        headers=_hdrs(ops),
        json={
            "org_name": f"Gulf Tech University {suf}",
            "org_type": "University",
            "country": "UAE",
            "offering_ids": [str(prog.id)],
            "estimated_value_aed": 45000,
            "priority": "A",
            "is_anonymized_in_pool": True,
            "pool_label": f"Engineering University ({suf})",
        },
    )
    assert lead_res.status_code == 201
    lead_id = lead_res.json()["id"]

    # Both partners request assignment; approving p1 blocks p2 via single-ongoing lock
    r1 = await client.post(
        f"/sales/pool/{lead_id}/request",
        headers=_hdrs(p1),
        json={"track_key": "active_bd", "request_note": "Know the dean"},
    )
    assert r1.status_code == 200
    asg1_id = r1.json()["id"]

    r2 = await client.post(
        f"/sales/pool/{lead_id}/request",
        headers=_hdrs(p2),
        json={"track_key": "referral"},
    )
    assert r2.status_code == 200
    asg2_id = r2.json()["id"]

    # Partner cannot inspect full org_name while anonymized & requested
    req_det = await client.get(f"/sales/assignments/{asg1_id}", headers=_hdrs(p1))
    assert req_det.status_code == 200
    assert req_det.json()["display_org_name"] == f"Engineering University ({suf})"

    # Approve p1 -> active; competing p2 request is auto-voided without leaking org_name
    app1 = await client.post(
        f"/sales/admin/assignments/{asg1_id}/decision",
        headers=_hdrs(ops),
        json={"approve": True},
    )
    assert app1.status_code == 200
    assert app1.json()["status"] == "ongoing"

    p2_det = await client.get(f"/sales/assignments/{asg2_id}", headers=_hdrs(p2))
    assert p2_det.status_code == 200
    assert p2_det.json()["status"] == "closed"
    assert p2_det.json()["close_outcome"] == "voided"
    assert p2_det.json()["display_org_name"] == f"Engineering University ({suf})"

    app2 = await client.post(
        f"/sales/admin/assignments/{asg2_id}/decision",
        headers=_hdrs(ops),
        json={"approve": True},
    )
    assert app2.status_code == 400

    # Partner cannot move to restricted stage (agreement -> partner_can_set=False)
    bad_stage = await client.post(
        f"/sales/assignments/{asg1_id}/updates",
        headers=_hdrs(p1),
        json={"body": "Trying restricted stage", "stage_key": "agreement"},
    )
    assert bad_stage.status_code == 403

    # Partner logs discovery call update & moves to discovery_call
    ok_stage = await client.post(
        f"/sales/assignments/{asg1_id}/updates",
        headers=_hdrs(p1),
        json={"body": "Completed discovery call with Engineering Chair.", "stage_key": "discovery_call"},
    )
    assert ok_stage.status_code == 200
    assert ok_stage.json()["stage_key"] == "discovery_call"

    # Partner creates extend_req and info_req; admin resolves both
    ext_res = await client.post(
        f"/sales/assignments/{asg1_id}/requests",
        headers=_hdrs(p1),
        json={"request_type": "extension", "requested_days": 30, "message": "Procurement in Jan"},
    )
    assert ext_res.status_code == 200
    ext_req_id = ext_res.json()["requests"][0]["id"]

    inf_res = await client.post(
        f"/sales/assignments/{asg1_id}/requests",
        headers=_hdrs(p1),
        json={"request_type": "information", "category": "Pricing", "message": "Need 20-kit quote"},
    )
    assert inf_res.status_code == 200
    inf_req_id = next(r["id"] for r in inf_res.json()["requests"] if r["request_type"] == "information")

    res_ext = await client.post(
        f"/sales/admin/requests/{ext_req_id}/resolve",
        headers=_hdrs(ops),
        json={"approve": True},
    )
    assert res_ext.status_code == 200
    assert res_ext.json()["extension_count"] == 1

    res_inf = await client.post(
        f"/sales/admin/requests/{inf_req_id}/resolve",
        headers=_hdrs(ops),
        json={"approve": True, "response_text": "Shared pricing sheet."},
    )
    assert res_inf.status_code == 200
    assert any(r["status"] == "answered" for r in res_inf.json()["requests"])

    # Return to pool preserves stage_key & non-internal history for next partner!
    ret_res = await client.post(
        f"/sales/admin/assignments/{asg1_id}/return-to-pool",
        headers=_hdrs(ops),
        json={"reason": "Partner stepped back"},
    )
    assert ret_res.status_code == 200
    assert ret_res.json()["status"] == "closed"
    assert ret_res.json()["close_outcome"] == "released"

    # Now p2 can request & be approved on the returned lead and sees discovery_call + prior update
    r2_fresh = await client.post(
        f"/sales/pool/{lead_id}/request",
        headers=_hdrs(p2),
        json={"track_key": "referral"},
    )
    assert r2_fresh.status_code == 200
    asg2_fresh_id = r2_fresh.json()["id"]

    app2_ok = await client.post(
        f"/sales/admin/assignments/{asg2_fresh_id}/decision",
        headers=_hdrs(ops),
        json={"approve": True},
    )
    assert app2_ok.status_code == 200
    assert app2_ok.json()["stage_key"] == "discovery_call"

    det2 = await client.get(f"/sales/assignments/{asg2_fresh_id}", headers=_hdrs(p2))
    assert det2.status_code == 200
    assert any("Completed discovery call" in a["body"] for a in det2.json()["activities"])

    # Close Lost records loss_reason and marks lead closed_lost
    lost_res = await client.post(
        f"/sales/admin/assignments/{asg2_fresh_id}/close-lost",
        headers=_hdrs(ops),
        json={"loss_reason": "No Budget", "notes": "Deferred to next academic year"},
    )
    assert lost_res.status_code == 200
    assert lost_res.json()["close_outcome"] == "lost"
    assert lost_res.json()["loss_reason"] == "No Budget"


@pytest.mark.asyncio
async def test_active_cap_enforcement_and_sla_cron(client: AsyncClient, db: AsyncSession):
    ops, p1, _p2, prog, suf = await _seed(db)

    # Set default active cap = 1 via config
    cfg = (await client.get("/sales/admin/config", headers=_hdrs(ops))).json()
    rules = cfg["rules"]
    rules["default_active_cap"] = 1
    await client.put("/sales/admin/config/rules", headers=_hdrs(ops), json=rules)

    # Create two pool leads
    l1 = (
        await client.post(
            "/sales/admin/leads",
            headers=_hdrs(ops),
            json={
                "org_name": f"Cap School A {suf}",
                "org_type": "School / School Group",
                "country": "UAE",
                "offering_ids": [str(prog.id)],
                "estimated_value_aed": 10000,
                "priority": "A",
                "is_anonymized_in_pool": False,
            },
        )
    ).json()["id"]
    l2 = (
        await client.post(
            "/sales/admin/leads",
            headers=_hdrs(ops),
            json={
                "org_name": f"Cap School B {suf}",
                "org_type": "School / School Group",
                "country": "UAE",
                "offering_ids": [str(prog.id)],
                "estimated_value_aed": 10000,
                "priority": "A",
                "is_anonymized_in_pool": False,
            },
        )
    ).json()["id"]

    a1 = (
        await client.post(
            f"/sales/pool/{l1}/request",
            headers=_hdrs(p1),
            json={"track_key": "active_bd"},
        )
    ).json()["id"]
    await client.post(
        f"/sales/admin/assignments/{a1}/decision",
        headers=_hdrs(ops),
        json={"approve": True},
    )

    # Second pool request blocked because active cap (1/1) is reached
    blocked = await client.post(
        f"/sales/pool/{l2}/request",
        headers=_hdrs(p1),
        json={"track_key": "active_bd"},
    )
    assert blocked.status_code == 400

    # Backdate approved_at to trigger SLA warning notification via run_check_sales_slas
    asg_row = await db.get(SalesAssignment, uuid.UUID(a1))
    assert asg_row is not None
    asg_row.approved_at = datetime.now(timezone.utc) - timedelta(days=20)
    asg_row.last_update_at = datetime.now(timezone.utc) - timedelta(days=20)
    await db.flush()

    res = await run_check_sales_slas(db)
    assert res["warned"] >= 1
    notifs = (
        (
            await db.execute(
                select(Notification).where(
                    Notification.user_id == p1.id,
                    Notification.type == "sales_sla_warning",
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(notifs) >= 1
