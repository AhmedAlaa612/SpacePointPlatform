"""M5 Hardware Coverage (Warranty & Care+), Public Lookup, Support Tickets & RMA tests."""

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.core.security import create_access_token, get_password_hash
from app.models.inventory import (
    CoverageIncident,
    HardwareCoverage,
    Item,
    Kit,
    KitItem,
    KitTemplate,
    KitTemplateItem,
    Location,
    Movement,
    StockLevel,
    SupportTicket,
    Warehouse,
)
from app.models.notification import Notification
from app.models.spine.contact import Contact
from app.models.user import User
from app.services.spine.identity import merge_contacts, resolve_or_create_contact
from app.workers.tasks.inventory import COVERAGE_EXPIRING_TYPE, _remind_expiring_coverages


async def _make_user(db, *roles: str) -> User:
    user = User(
        id=uuid.uuid4(),
        full_name=f"{roles[0].title()} User",
        email=f"{roles[0]}-{uuid.uuid4().hex[:8]}@example.com",
        password_hash=get_password_hash("test-password"),
        roles=list(roles),
        status="active",
    )
    db.add(user)
    await db.flush()
    return user


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role_values)}"}


async def _seed_wh(db, name: str) -> tuple[Location, Warehouse]:
    loc = Location(id=uuid.uuid4(), name=f"Loc {name} {uuid.uuid4().hex[:4]}", country="AE")
    db.add(loc)
    await db.flush()
    wh = Warehouse(
        id=uuid.uuid4(),
        location_id=loc.id,
        name=name,
        code=f"WH-{uuid.uuid4().hex[:4].upper()}",
        is_active=True,
        pickup_enabled=True,
    )
    db.add(wh)
    await db.flush()
    return loc, wh


async def _seed_kit(db, wh: Warehouse, *, prefix: str = "SP-COV") -> tuple[Item, KitTemplate, Kit]:
    board = Item(
        id=uuid.uuid4(),
        name=f"Flight Board {uuid.uuid4().hex[:4]}",
        category="kits",
    )
    db.add(board)
    await db.flush()
    tpl = KitTemplate(
        id=uuid.uuid4(),
        name=f"CubeSat Trainer {uuid.uuid4().hex[:4]}",
        code=f"TPL-{uuid.uuid4().hex[:6].upper()}",
    )
    db.add(tpl)
    await db.flush()
    db.add(
        KitTemplateItem(
            id=uuid.uuid4(),
            template_id=tpl.id,
            item_id=board.id,
            required_qty=1,
        )
    )
    kit = Kit(
        id=uuid.uuid4(),
        template_id=tpl.id,
        label=f"{prefix}-{uuid.uuid4().hex[:6].upper()}",
        public_token=uuid.uuid4().hex * 2,
        status="working",
        current_location_id=wh.location_id,
        current_warehouse_id=wh.id,
    )
    db.add(kit)
    await db.flush()
    db.add(KitItem(id=uuid.uuid4(), kit_id=kit.id, item_id=board.id, qty=1))
    await db.flush()
    return board, tpl, kit


@pytest.mark.asyncio
async def test_auto_coverage_on_kit_sale_incidents_renewal_and_reminders(db, client):
    ops = await _make_user(db, "operations")
    keeper = await _make_user(db, "storekeeper")
    ops_h = _headers(ops)
    keeper_h = _headers(keeper)

    _, wh = await _seed_wh(db, "Sharjah Hub")
    _, tpl, kit = await _seed_kit(db, wh, prefix="SP-SALE")

    prod_res = await client.post(
        "/admin/shop/items",
        headers=ops_h,
        json={
            "slug": f"care-kit-{uuid.uuid4().hex[:6]}",
            "display_name": "SpacePoint CubeSat Trainer Kit",
            "product_type": "kit",
            "kit_template_id": str(tpl.id),
            "checkout_mode": "team_only",
            "price_aed": 2500.0,
            "care_plus_enabled": True,
            "care_plus_price_aed": 399.0,
            "is_published": True,
        },
    )
    assert prod_res.status_code == 201, prod_res.text
    shop_item_id = prod_res.json()["id"]

    cust_email = f"buyer-{uuid.uuid4().hex[:6]}@school.ae"
    manual_res = await client.post(
        "/admin/shop/orders/manual",
        headers=ops_h,
        json={
            "customer_name": "Noura Al Mazrouei",
            "customer_email": cust_email,
            "organization_name": "Al Noor STEM Academy",
            "delivery_method": "pickup",
            "pickup_warehouse_id": str(wh.id),
            "status": "processed",
            "items": [
                {
                    "shop_item_id": shop_item_id,
                    "quantity": 1,
                    "care_plus_tier": "standard",
                }
            ],
        },
    )
    assert manual_res.status_code == 201, manual_res.text
    order = manual_res.json()

    ful_res = await client.post(
        f"/admin/shop/orders/{order['id']}/fulfill",
        headers=keeper_h,
        json={"warehouse_id": str(wh.id), "notes": "Dispatched with Care+"},
    )
    assert ful_res.status_code == 200, ful_res.text

    # Storekeeper can list and read automatically created Care+ coverage
    cov_list = await client.get(
        "/inventory/coverages", headers=keeper_h, params={"q": kit.label}
    )
    assert cov_list.status_code == 200
    assert len(cov_list.json()) == 1
    cov = cov_list.json()[0]
    cov_id = cov["id"]
    assert cov["serial_number"] == kit.label
    assert cov["plan_tier"] == "care_plus"
    assert cov["max_incidents"] == 2
    assert cov["incidents_used"] == 0
    assert cov["incidents_remaining"] == 2
    assert cov["service_fee_aed"] == 150.0
    assert cov["annual_inspection_included"] is False

    # 1) warranty_defect does NOT count toward accidental damage allowance
    w_res = await client.post(
        f"/inventory/coverages/{cov_id}/incidents",
        headers=ops_h,
        json={
            "incident_type": "warranty_defect",
            "counts_toward_allowance": False,
            "summary": "Faulty barometer sensor replaced under manufacturer warranty",
        },
    )
    assert w_res.status_code == 201, w_res.text
    assert w_res.json()["incidents_used"] == 0
    assert w_res.json()["incidents_remaining"] == 2

    # 2) Two accidental_damage claims succeed; third returns 409 Conflict
    for idx in (1, 2):
        a_res = await client.post(
            f"/inventory/coverages/{cov_id}/incidents",
            headers=ops_h,
            json={
                "incident_type": "accidental_damage",
                "counts_toward_allowance": True,
                "summary": f"Drop damage claim #{idx}",
            },
        )
        assert a_res.status_code == 201, a_res.text
        assert a_res.json()["incidents_used"] == idx
        assert a_res.json()["incidents_remaining"] == 2 - idx

    blocked = await client.post(
        f"/inventory/coverages/{cov_id}/incidents",
        headers=ops_h,
        json={
            "incident_type": "accidental_damage",
            "counts_toward_allowance": True,
            "summary": "Third accidental claim should be rejected",
        },
    )
    assert blocked.status_code == 409

    # 3) 1-click renewal quotation commercial doc
    quote_res = await client.post(
        f"/inventory/coverages/{cov_id}/renewal-quote",
        headers=ops_h,
        json={"plan_tier": "care_plus", "renewal_price_aed": 399.0},
    )
    assert quote_res.status_code == 201, quote_res.text
    assert quote_res.json()["doc_type"] == "quotation"
    assert quote_res.json()["total_aed"] >= 399.0

    # 4) Renew for 12m -> resets incidents_used = 0, increments renewed_count = 1
    prev_exp = datetime.fromisoformat(cov["care_plus_expires_at"]).date()
    renew_res = await client.post(
        f"/inventory/coverages/{cov_id}/renew",
        headers=ops_h,
        json={"plan_tier": "institutional_care_plus", "months": 12},
    )
    assert renew_res.status_code == 200, renew_res.text
    renewed = renew_res.json()
    assert renewed["plan_tier"] == "institutional_care_plus"
    assert renewed["incidents_used"] == 0
    assert renewed["incidents_remaining"] == 2
    assert renewed["renewed_count"] == 1
    assert renewed["service_fee_aed"] == 150.0
    assert renewed["annual_inspection_included"] is True
    new_exp = datetime.fromisoformat(renewed["care_plus_expires_at"]).date()
    assert new_exp > prev_exp

    # 5) Expiring coverage ARQ reminder deduplication
    cov_row = await db.get(HardwareCoverage, uuid.UUID(cov_id))
    cov_row.care_plus_expires_at = datetime.now(timezone.utc).date() + timedelta(days=10)
    await db.flush()

    created_first = await _remind_expiring_coverages(db)
    assert created_first >= 1
    notifs = (
        await db.execute(
            select(Notification).where(
                Notification.type == COVERAGE_EXPIRING_TYPE,
                Notification.body.contains(str(cov_row.id)),
            )
        )
    ).scalars().all()
    assert len(notifs) >= 1

    created_second = await _remind_expiring_coverages(db)
    assert created_second == 0


@pytest.mark.asyncio
async def test_public_support_lookup_email_isolation_ticket_thread_and_internal_notes(db, client):
    ops = await _make_user(db, "operations")
    ops_h = _headers(ops)

    _, wh = await _seed_wh(db, "Dubai Warehouse")
    _, _, kit = await _seed_kit(db, wh, prefix="SP-PUB")

    owner_email = f"owner-{uuid.uuid4().hex[:6]}@university.ae"
    cov_res = await client.post(
        "/inventory/coverages",
        headers=ops_h,
        json={
            "kit_id": str(kit.id),
            "serial_number": kit.label,
            "product_name": "SpacePoint Orbital Kit v2",
            "plan_tier": "care_plus",
        },
    )
    assert cov_res.status_code == 201, cov_res.text
    cov_id = cov_res.json()["id"]

    # Bind contact with owner_email onto the coverage so lookup isolates by email
    contact = Contact(
        id=uuid.uuid4(),
        full_name="Dr. Tariq Al Qasimi",
        email=owner_email,
        contact_roles=["client"],
    )
    db.add(contact)
    await db.flush()
    cov_row = await db.get(HardwareCoverage, uuid.UUID(cov_id))
    cov_row.contact_id = contact.id
    await db.flush()

    # Wrong email cannot see the serial number
    bad_lookup = await client.post(
        "/public/support/lookup",
        json={"email": "stranger@other.ae", "reference": kit.label},
    )
    assert bad_lookup.status_code == 404

    # Owner email gets coverage details cleanly
    good_lookup = await client.post(
        "/public/support/lookup",
        json={"email": owner_email, "reference": kit.label},
    )
    assert good_lookup.status_code == 200, good_lookup.text
    assert len(good_lookup.json()["coverages"]) == 1
    assert good_lookup.json()["coverages"][0]["serial_number"] == kit.label

    # Public creates ticket referencing kit serial -> auto-links Coverage, Kit & Contact
    tkt_res = await client.post(
        "/public/support/tickets",
        json={
            "subject": "Telemetry module drops packets after impact",
            "category": "accidental_damage",
            "customer_name": "Dr. Tariq Al Qasimi",
            "customer_email": owner_email,
            "serial_number_ref": kit.label,
            "message": "The transceiver antenna cracked during outdoor launch test.",
        },
    )
    assert tkt_res.status_code == 201, tkt_res.text
    pub_tkt = tkt_res.json()
    ticket_num = pub_tkt["ticket_number"]
    assert pub_tkt["coverage"]["id"] == cov_id
    assert len(pub_tkt["messages"]) == 1

    # Ops reads full ticket, posts an internal staff note, and sets status waiting_on_client
    all_tkt = (await client.get("/inventory/tickets", headers=ops_h)).json()
    ticket_id = next(t["id"] for t in all_tkt if t["ticket_number"] == ticket_num)

    note_res = await client.post(
        f"/inventory/tickets/{ticket_id}/messages",
        headers=ops_h,
        json={"body": "INTERNAL: Check spare shelf B2 before approving swap", "is_internal_note": True},
    )
    assert note_res.status_code == 201, note_res.text
    assert any(m["is_internal_note"] for m in note_res.json()["messages"])

    await client.patch(
        f"/inventory/tickets/{ticket_id}",
        headers=ops_h,
        json={"status": "waiting_on_client"},
    )

    # Public GET strips internal notes
    pub_get = await client.get(
        f"/public/support/tickets/{ticket_num}", params={"email": owner_email}
    )
    assert pub_get.status_code == 200
    assert all(not m["is_internal_note"] for m in pub_get.json()["messages"])
    assert len(pub_get.json()["messages"]) == 1

    # Wrong email cannot GET or reply
    assert (
        await client.get(
            f"/public/support/tickets/{ticket_num}", params={"email": "wrong@university.ae"}
        )
    ).status_code == 404

    # Client reply reopens waiting_on_client -> triaged
    reply_res = await client.post(
        f"/public/support/tickets/{ticket_num}/messages",
        json={"email": owner_email, "body": "Uploaded photo below, please proceed with swap."},
    )
    assert reply_res.status_code == 200
    assert reply_res.json()["status"] == "triaged"
    assert len(reply_res.json()["messages"]) == 2

    # Public attachment upload works and attaches to thread
    att_res = await client.post(
        f"/public/support/tickets/{ticket_num}/attachments",
        params={"email": owner_email},
        files={"file": ("damage.jpg", b"fake-jpeg-bytes", "image/jpeg")},
    )
    assert att_res.status_code == 200, att_res.text
    assert len(att_res.json()["attachments"]) == 1
    assert att_res.json()["attachments"][0]["filename"] == "damage.jpg"


@pytest.mark.asyncio
async def test_rma_kit_swap_damaged_return_and_spine_merge(db, client):
    ops = await _make_user(db, "operations")
    keeper = await _make_user(db, "storekeeper")
    ops_h = _headers(ops)
    keeper_h = _headers(keeper)

    _, wh = await _seed_wh(db, "Main RMA Hub")
    board, _, sold_kit = await _seed_kit(db, wh, prefix="SP-DEF")
    _, _, replacement_kit = await _seed_kit(db, wh, prefix="SP-REP")

    c1, _ = await resolve_or_create_contact(
        db,
        full_name="Hessa Al Suwaidi",
        email=f"hessa-{uuid.uuid4().hex[:5]}@stem.ae",
        contact_roles=["client"],
        role_event_source="test_m5",
    )
    c2, _ = await resolve_or_create_contact(
        db,
        full_name="Hessa Duplicate",
        email=f"hessa-dup-{uuid.uuid4().hex[:5]}@stem.ae",
        contact_roles=["client"],
        role_event_source="test_m5",
    )
    await db.flush()

    sold_kit.status = "sold"
    sold_kit.sold_to_contact_id = c2.id
    await db.flush()

    cov_res = await client.post(
        "/inventory/coverages",
        headers=ops_h,
        json={
            "kit_id": str(sold_kit.id),
            "serial_number": sold_kit.label,
            "product_name": "SpacePoint CubeSat Kit",
            "contact_id": str(c2.id),
            "plan_tier": "care_plus",
        },
    )
    assert cov_res.status_code == 201
    cov_id = cov_res.json()["id"]

    # Staff opens ticket linked to duplicate contact c2 & sold_kit serial
    tkt_res = await client.post(
        "/inventory/tickets",
        headers=ops_h,
        json={
            "subject": "Need Care+ kit swap after drop damage",
            "category": "care_plus_claim",
            "priority": "high",
            "customer_name": c2.full_name,
            "customer_email": c2.email,
            "serial_number_ref": sold_kit.label,
            "initial_message": "Customer brought kit to warehouse for Care+ replacement.",
        },
    )
    assert tkt_res.status_code == 201, tkt_res.text
    ticket_id = tkt_res.json()["id"]

    # Storekeeper executes RMA kit_swap consuming 1 Care+ incident
    rma_res = await client.post(
        f"/inventory/tickets/{ticket_id}/rma",
        headers=keeper_h,
        json={
            "rma_action": "kit_swap",
            "warehouse_id": str(wh.id),
            "kit_id": str(sold_kit.id),
            "replacement_kit_id": str(replacement_kit.id),
            "consume_care_plus_incident": True,
            "notes": "Swapped at Sharjah desk",
        },
    )
    assert rma_res.status_code == 200, rma_res.text
    assert rma_res.json()["status"] == "resolved"
    assert rma_res.json()["rma_action"] == "kit_swap"

    await db.refresh(sold_kit)
    await db.refresh(replacement_kit)
    assert sold_kit.status == "damaged"
    assert sold_kit.sold_to_contact_id is None
    assert replacement_kit.status == "sold"
    assert replacement_kit.sold_to_contact_id == c2.id

    cov_after = (await client.get(f"/inventory/coverages/{cov_id}", headers=keeper_h)).json()
    assert cov_after["kit_id"] == str(replacement_kit.id)
    assert cov_after["serial_number"] == replacement_kit.label
    assert cov_after["incidents_used"] == 1
    assert cov_after["incidents_remaining"] == 1

    # Verify both Movement rows written cleanly
    moves = (
        await db.execute(
            select(Movement).where(
                Movement.kit_id.in_([sold_kit.id, replacement_kit.id])
            )
        )
    ).scalars().all()
    reasons = {m.kit_id: m.reason for m in moves}
    assert reasons.get(sold_kit.id) == "return"
    assert reasons.get(replacement_kit.id) == "sold"

    # Also verify loose-item return_damaged updates StockLevel.damaged_qty
    tkt2 = (
        await client.post(
            "/inventory/tickets",
            headers=ops_h,
            json={
                "subject": "Damaged spare sensor returned",
                "category": "hardware_defect",
                "customer_name": c1.full_name,
                "customer_email": c1.email,
                "initial_message": "Returning 2 crushed boards.",
            },
        )
    ).json()
    rma2 = await client.post(
        f"/inventory/tickets/{tkt2['id']}/rma",
        headers=keeper_h,
        json={
            "rma_action": "return_damaged",
            "warehouse_id": str(wh.id),
            "item_id": str(board.id),
            "qty": 2,
            "notes": "Quarantined in damaged bin",
        },
    )
    assert rma2.status_code == 200, rma2.text
    lvl = (
        await db.execute(
            select(StockLevel).where(
                StockLevel.warehouse_id == wh.id,
                StockLevel.item_id == board.id,
            )
        )
    ).scalars().first()
    assert lvl is not None and lvl.damaged_qty == 2

    # Finally test Spine merge_contacts repoints hardware_coverages & support_tickets cleanly
    await merge_contacts(db, winner_id=c1.id, loser_id=c2.id, actor_user_id=ops.id)
    cov_row = await db.get(HardwareCoverage, uuid.UUID(cov_id))
    tkt_row = await db.get(SupportTicket, uuid.UUID(ticket_id))
    assert cov_row.contact_id == c1.id
    assert tkt_row.contact_id == c1.id


@pytest.mark.asyncio
async def test_program_request_lead_to_client_doc_flow_and_storekeeper_ticket(db, client):
    """End-to-end check of:
    - Public /estimate program request auto-creating a Spine Contact tagged as Lead
    - Issuing a Quotation linked to the Program Request auto-promoting Lead -> Client
      and advancing status new -> proposal_sent
    - Converting Quotation -> Tax Invoice preserving website_lead_id
    - Manual Lead <-> Client toggle in Clients Hub
    - Storekeeper can log manual support tickets (201) but cannot delete them (403)
    """
    keeper = await _make_user(db, "storekeeper")
    ops = await _make_user(db, "operations")
    coo = await _make_user(db, "coo")
    keeper_h = _headers(keeper)
    ops_h = _headers(ops)
    coo_h = _headers(coo)

    # 1. Public program estimator request auto-links a Lead contact
    lead_email = f"prog.lead.{uuid.uuid4().hex[:6]}@example.com"
    pub_res = await client.post(
        "/public/leads",
        json={
            "lead_type": "estimator",
            "request_mode": "proposal",
            "contact_name": "Nadia Al Mansoori",
            "organization_name": "Emirates STEM Hub",
            "email": lead_email,
            "phone": "+971501234567",
            "audience_slug": "school",
            "audience_label": "Schools & Teachers",
            "program_slug": "mission",
            "program_name": "Mission Workshop",
            "participants": 30,
            "cohorts": 2,
            "estimated_total_aed": 18000,
        },
    )
    assert pub_res.status_code == 200, pub_res.text

    # COO can list Program Requests and see the auto-linked contact_id
    reqs_res = await client.get(
        "/admin/website/estimator/requests",
        headers=coo_h,
        params={"search": lead_email},
    )
    assert reqs_res.status_code == 200, reqs_res.text
    reqs = reqs_res.json()
    assert len(reqs) == 1
    req = reqs[0]
    lead_id = req["id"]
    contact_id = req["contact_id"]
    assert contact_id is not None
    assert req["status"] == "new"

    # Verify a regular student contact (lifecycle_stage="lead", role="student")
    # does NOT leak into Sales -> Clients
    student_contact = Contact(
        id=uuid.uuid4(),
        full_name="Non-Sales Student",
        email=f"student.only.{uuid.uuid4().hex[:6]}@example.com",
        contact_roles=["student"],
        lifecycle_stage="lead",
    )
    db.add(student_contact)
    await db.flush()
    all_sales_clients = (
        await client.get("/inventory/clients/individuals", headers=ops_h)
    ).json()
    assert all(c["id"] != str(student_contact.id) for c in all_sales_clients)

    # Contact appears in Clients Hub as a Lead with 1 program request
    c_detail = await client.get(f"/inventory/clients/individuals/{contact_id}", headers=ops_h)
    assert c_detail.status_code == 200, c_detail.text
    cd = c_detail.json()
    assert cd["is_lead"] is True
    assert cd["program_request_count"] == 1
    assert len(cd["program_requests"]) == 1
    assert cd["program_requests"][0]["id"] == lead_id

    # 2. Issuing a Quotation for the Program Request promotes Lead -> Client and advances status
    q_res = await client.post(
        "/inventory/commercial-docs",
        headers=ops_h,
        json={
            "doc_type": "quotation",
            "contact_id": contact_id,
            "website_lead_id": lead_id,
            "title": "Training Program — Mission Workshop",
            "lines": [
                {
                    "title": "Mission Workshop",
                    "description": "30 participants, 2 cohorts",
                    "quantity": 1,
                    "unit_price_aed": 18000,
                    "vat_rate_pct": 5,
                }
            ],
        },
    )
    assert q_res.status_code == 201, q_res.text
    q_doc = q_res.json()
    assert q_doc["website_lead_id"] == lead_id

    # Verify Lead was promoted to Client and request advanced to proposal_sent
    c_after = (await client.get(f"/inventory/clients/individuals/{contact_id}", headers=ops_h)).json()
    assert c_after["is_lead"] is False
    req_after = (
        await client.get(f"/admin/website/estimator/requests/{lead_id}", headers=coo_h)
    ).json()
    assert req_after["status"] == "proposal_sent"
    assert req_after["document_count"] == 1

    # 3. Convert Quotation -> Tax Invoice preserves website_lead_id
    inv_res = await client.post(
        f"/inventory/commercial-docs/{q_doc['id']}/convert",
        headers=ops_h,
        json={"target_type": "invoice"},
    )
    assert inv_res.status_code == 201, inv_res.text
    assert inv_res.json()["website_lead_id"] == lead_id

    # 4. Manual Client -> Lead -> Client toggle works
    to_lead = await client.patch(
        f"/inventory/clients/individuals/{contact_id}",
        headers=ops_h,
        json={"client_stage": "lead"},
    )
    assert to_lead.status_code == 200 and to_lead.json()["is_lead"] is True
    to_client = await client.patch(
        f"/inventory/clients/individuals/{contact_id}",
        headers=ops_h,
        json={"client_stage": "client"},
    )
    assert to_client.status_code == 200 and to_client.json()["is_lead"] is False

    # 5. Storekeeper can log a manual support ticket, cannot delete it
    sk_tkt = await client.post(
        "/inventory/tickets",
        headers=keeper_h,
        json={
            "subject": "Missing cable reported at desk",
            "category": "missing_part",
            "contact_id": contact_id,
            "customer_name": "Nadia Al Mansoori",
            "customer_email": lead_email,
            "initial_message": "Logged by storekeeper",
        },
    )
    assert sk_tkt.status_code == 201, sk_tkt.text
    sk_del = await client.delete(f"/inventory/tickets/{sk_tkt.json()['id']}", headers=keeper_h)
    assert sk_del.status_code == 403
