"""M4 Shop 2.0 end-to-end tests:
soft warehouse allocations, complete unbooked kit counting, smart cart routing
(Stripe vs Team Request) + Jeebly shipping calculation, manual off-platform orders,
kit sale fulfillment (`kits.status='sold'` + Movement ledger), and 1-click commercial docs.
"""

import uuid
from datetime import date, timedelta

import pytest
from sqlalchemy import select

from app.core.config import settings
from app.core.security import create_access_token, get_password_hash
from app.models.inventory import (
    Item,
    Kit,
    KitItem,
    KitTemplate,
    KitTemplateItem,
    Location,
    Movement,
    SessionKit,
    ShopOrder,
    StockLevel,
    Warehouse,
)
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.sessions.session import Session
from app.models.spine.contact import Contact
from app.models.user import User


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


def _use_mock_stripe(monkeypatch):
    monkeypatch.setattr(settings, "STRIPE_SECRET_KEY", "")
    monkeypatch.setattr(settings, "STRIPE_WEBHOOK_SECRET", "")


async def _seed_wh(db, name: str, *, pickup_enabled: bool = False) -> tuple[Location, Warehouse]:
    loc = Location(id=uuid.uuid4(), name=f"Loc {name} {uuid.uuid4().hex[:4]}", country="AE")
    db.add(loc)
    await db.flush()
    wh = Warehouse(
        id=uuid.uuid4(),
        location_id=loc.id,
        name=name,
        code=f"WH-{uuid.uuid4().hex[:4].upper()}",
        is_active=True,
        pickup_enabled=pickup_enabled,
        pickup_hours="Mon-Fri 09:00-17:00" if pickup_enabled else None,
        pickup_address=f"{name} Counter" if pickup_enabled else None,
    )
    db.add(wh)
    await db.flush()
    return loc, wh


@pytest.mark.asyncio
async def test_soft_warehouse_allocations_and_unbooked_complete_kit_counting(db, client):
    ops = await _make_user(db, "operations")
    instructor = await _make_user(db, "instructor")
    ops_h = _headers(ops)

    _, wh_a = await _seed_wh(db, "Sharjah HQ", pickup_enabled=True)
    _, wh_b = await _seed_wh(db, "Dubai Hub")

    # Loose item stock: 10 in wh_a (capped to 3), 5 in wh_b (disabled) -> total_stock == 3
    sensor = Item(id=uuid.uuid4(), name=f"Sensor-{uuid.uuid4().hex[:6]}", category="sensor")
    db.add(sensor)
    await db.flush()
    db.add_all(
        [
            StockLevel(id=uuid.uuid4(), item_id=sensor.id, warehouse_id=wh_a.id, qty=10),
            StockLevel(id=uuid.uuid4(), item_id=sensor.id, warehouse_id=wh_b.id, qty=5),
        ]
    )
    await db.flush()

    created_item = (
        await client.post(
            "/admin/shop/items",
            headers=ops_h,
            json={
                "slug": f"sensor-pack-{uuid.uuid4().hex[:5]}",
                "display_name": "Sensor Module Pack",
                "product_type": "item",
                "category": "Sensors",
                "item_id": str(sensor.id),
                "price_aed": 120.0,
                "weight_kg": 0.4,
                "is_published": True,
            },
        )
    ).json()

    alloc_res = await client.put(
        f"/admin/shop/items/{created_item['id']}/allocations",
        headers=ops_h,
        json={
            "allocations": [
                {
                    "warehouse_id": str(wh_a.id),
                    "allocation_mode": "capped",
                    "sellable_cap": 3,
                },
                {
                    "warehouse_id": str(wh_b.id),
                    "allocation_mode": "disabled",
                },
            ]
        },
    )
    assert alloc_res.status_code == 200, alloc_res.text
    assert alloc_res.json()["total_stock"] == 3

    pub_item = (
        await client.get(f"/public/shop/products/{created_item['slug']}")
    ).json()
    assert pub_item["total_stock"] == 3
    assert pub_item["stock_status"] == "in_stock"

    # Serialized kit product: only complete, working, unheld, unsold, unbooked kits count
    tpl = KitTemplate(
        id=uuid.uuid4(),
        name="SatKit M4",
        code=f"M4K-{uuid.uuid4().hex[:4].upper()}",
    )
    db.add(tpl)
    await db.flush()
    db.add(
        KitTemplateItem(
            id=uuid.uuid4(), template_id=tpl.id, item_id=sensor.id, required_qty=2
        )
    )
    await db.flush()

    # Upcoming session that books k_booked
    prog = Program(
        id=uuid.uuid4(),
        code=f"P-{uuid.uuid4().hex[:6]}",
        name="Workshop",
        program_type="workshop",
        pricing_model="free",
        active=True,
    )
    db.add(prog)
    await db.flush()
    cohort = Cohort(id=uuid.uuid4(), program_id=prog.id, name="C1", status="running")
    db.add(cohort)
    await db.flush()
    sess = Session(
        id=uuid.uuid4(),
        cohort_id=cohort.id,
        meeting_date=date.today() + timedelta(days=3),
    )
    db.add(sess)
    await db.flush()

    def _new_kit(label_suffix: str, *, status: str = "working", holder=None):
        return Kit(
            id=uuid.uuid4(),
            template_id=tpl.id,
            label=f"SP-M4-{label_suffix}-{uuid.uuid4().hex[:4]}",
            public_token=uuid.uuid4().hex * 2,
            status=status,
            current_location_id=wh_a.location_id,
            current_warehouse_id=wh_a.id,
            current_holder_user_id=holder,
        )

    k_good = _new_kit("GOOD")
    k_incomplete = _new_kit("INC")
    k_held = _new_kit("HELD", holder=instructor.id)
    k_damaged = _new_kit("DMG", status="damaged")
    k_booked = _new_kit("BOOK")
    db.add_all([k_good, k_incomplete, k_held, k_damaged, k_booked])
    await db.flush()

    # Populate components: k_good, k_held, k_damaged, k_booked get qty=2; k_incomplete gets qty=1
    for kit_obj, qty in [
        (k_good, 2),
        (k_incomplete, 1),
        (k_held, 2),
        (k_damaged, 2),
        (k_booked, 2),
    ]:
        db.add(KitItem(id=uuid.uuid4(), kit_id=kit_obj.id, item_id=sensor.id, qty=qty))

    db.add(
        SessionKit(
            id=uuid.uuid4(),
            session_id=sess.id,
            kit_id=k_booked.id,
            created_by=ops.id,
        )
    )
    await db.flush()

    created_kit_prod = (
        await client.post(
            "/admin/shop/items",
            headers=ops_h,
            json={
                "slug": f"satkit-m4-{uuid.uuid4().hex[:5]}",
                "display_name": "SpacePoint Cubesat Trainer",
                "product_type": "kit",
                "kit_template_id": str(tpl.id),
                "checkout_mode": "team_only",
                "price_aed": 1800.0,
                "weight_kg": 2.5,
                "is_published": True,
            },
        )
    ).json()
    assert created_kit_prod["total_stock"] == 1


@pytest.mark.asyncio
async def test_smart_cart_routing_stripe_vs_team_and_spine_linking(db, client, monkeypatch):
    _use_mock_stripe(monkeypatch)
    ops = await _make_user(db, "operations")
    ops_h = _headers(ops)

    _, wh_a = await _seed_wh(db, "WH Alpha", pickup_enabled=True)
    _, wh_b = await _seed_wh(db, "WH Beta", pickup_enabled=False)

    item_a = Item(id=uuid.uuid4(), name=f"BoardA-{uuid.uuid4().hex[:5]}", category="board")
    item_b = Item(id=uuid.uuid4(), name=f"BoardB-{uuid.uuid4().hex[:5]}", category="board")
    db.add_all([item_a, item_b])
    await db.flush()
    db.add_all(
        [
            StockLevel(id=uuid.uuid4(), item_id=item_a.id, warehouse_id=wh_a.id, qty=4),
            StockLevel(id=uuid.uuid4(), item_id=item_b.id, warehouse_id=wh_b.id, qty=4),
        ]
    )
    await db.flush()

    prod_a = (
        await client.post(
            "/admin/shop/items",
            headers=ops_h,
            json={
                "slug": f"board-a-{uuid.uuid4().hex[:4]}",
                "display_name": "Board Alpha",
                "product_type": "item",
                "item_id": str(item_a.id),
                "checkout_mode": "stripe_eligible",
                "price_aed": 100.0,
                "weight_kg": 1.0,
                "care_plus_enabled": True,
                "care_plus_price_aed": 25.0,
                "care_plus_institutional_enabled": True,
                "care_plus_institutional_price_aed": 45.0,
                "is_published": True,
            },
        )
    ).json()
    prod_b = (
        await client.post(
            "/admin/shop/items",
            headers=ops_h,
            json={
                "slug": f"board-b-{uuid.uuid4().hex[:4]}",
                "display_name": "Board Beta",
                "product_type": "item",
                "item_id": str(item_b.id),
                "checkout_mode": "stripe_eligible",
                "price_aed": 150.0,
                "weight_kg": 1.0,
                "is_published": True,
            },
        )
    ).json()
    prod_training = (
        await client.post(
            "/admin/shop/items",
            headers=ops_h,
            json={
                "slug": f"workshop-{uuid.uuid4().hex[:4]}",
                "display_name": "On-Site CubeSat Bootcamp",
                "product_type": "training",
                "checkout_mode": "team_only",
                "price_aed": 2500.0,
                "weight_kg": 0.0,
                "is_published": True,
            },
        )
    ).json()

    # Pickup warehouses endpoint exposes wh_a only
    pickup_res = await client.get("/public/shop/pickup-warehouses")
    assert pickup_res.status_code == 200
    pickup_ids = {w["id"] for w in pickup_res.json()}
    assert str(wh_a.id) in pickup_ids
    assert str(wh_b.id) not in pickup_ids

    # 1. Single-WH Stripe eligible UAE NDD + Standard Care+ (100 + 25 = 125 subtotal + 20 shipping = 145)
    q1 = await client.post(
        "/public/shop/quote-cart",
        json={
            "items": [
                {"shop_item_id": prod_a["slug"], "quantity": 1, "care_plus_tier": "standard"}
            ],
            "delivery_method": "ndd",
            "is_remote_area": False,
        },
    )
    assert q1.status_code == 200, q1.text
    q1d = q1.json()
    assert q1d["checkout_channel"] == "stripe"
    assert q1d["subtotal_aed"] == 100.0
    assert q1d["care_plus_total_aed"] == 25.0
    assert q1d["shipping_fee_aed"] == 20.0
    assert q1d["carrier_cost_aed"] == 18.43
    assert q1d["total_amount_aed"] == 145.0

    buyer_email = f"buyer.m4.{uuid.uuid4().hex[:5]}@example.com"
    c1 = await client.post(
        "/public/shop/checkout",
        json={
            "items": [
                {"shop_item_id": prod_a["slug"], "quantity": 1, "care_plus_tier": "standard"}
            ],
            "customer_name": "Tariq Al Suwaidi",
            "customer_email": buyer_email,
            "customer_phone": "+971509876543",
            "delivery_method": "ndd",
            "success_url": "https://spacepoint.ae/shop?success=1",
            "cancel_url": "https://spacepoint.ae/shop",
        },
    )
    assert c1.status_code == 200, c1.text
    c1d = c1.json()
    assert c1d["checkout_channel"] == "stripe"
    assert c1d["status"] == "pending_payment"
    assert c1d["checkout_url"]
    order1 = await db.get(ShopOrder, uuid.UUID(c1d["order_id"]))
    assert order1.contact_id is not None
    linked_contact = await db.get(Contact, order1.contact_id)
    assert "client" in linked_contact.contact_roles

    # 2. Split-warehouse physical cart -> automatically routed to team_request
    c_split = await client.post(
        "/public/shop/checkout",
        json={
            "items": [
                {"shop_item_id": prod_a["slug"], "quantity": 1},
                {"shop_item_id": prod_b["slug"], "quantity": 1},
            ],
            "customer_name": "Split Order Client",
            "customer_email": f"split-{uuid.uuid4().hex[:4]}@example.com",
            "delivery_method": "ndd",
        },
    )
    assert c_split.status_code == 200, c_split.text
    assert c_split.json()["checkout_channel"] == "team_request"
    assert c_split.json()["status"] == "submitted"
    assert c_split.json()["checkout_url"] is None

    # 3. Institutional Care+, team_only product, international shipping, and >20kg oversize -> team_request
    for body in [
        {
            "items": [{"shop_item_id": prod_a["slug"], "quantity": 1, "care_plus_tier": "institutional"}],
            "delivery_method": "ndd",
        },
        {
            "items": [{"shop_item_id": prod_training["slug"], "quantity": 1}],
            "delivery_method": "pickup",
            "pickup_warehouse_id": str(wh_a.id),
        },
        {
            "items": [{"shop_item_id": prod_a["slug"], "quantity": 1}],
            "delivery_method": "international",
        },
        {
            "items": [{"shop_item_id": prod_a["slug"], "quantity": 25}],
            "delivery_method": "ndd",
        },
    ]:
        qr = await client.post("/public/shop/quote-cart", json=body)
        assert qr.status_code == 200, qr.text
        assert qr.json()["checkout_channel"] == "team_request"


@pytest.mark.asyncio
async def test_manual_order_kit_sale_fulfillment_commercial_doc_and_movements(db, client):
    ops = await _make_user(db, "operations")
    keeper = await _make_user(db, "storekeeper")
    ops_h = _headers(ops)
    keeper_h = _headers(keeper)

    _, wh = await _seed_wh(db, "SRTIP Depot", pickup_enabled=True)

    sensor = Item(id=uuid.uuid4(), name=f"Cam-{uuid.uuid4().hex[:5]}", category="optics")
    db.add(sensor)
    await db.flush()
    db.add(StockLevel(id=uuid.uuid4(), item_id=sensor.id, warehouse_id=wh.id, qty=10))

    tpl = KitTemplate(
        id=uuid.uuid4(), name="Trainer M4", code=f"TRN-{uuid.uuid4().hex[:4].upper()}"
    )
    db.add(tpl)
    await db.flush()
    db.add(KitTemplateItem(id=uuid.uuid4(), template_id=tpl.id, item_id=sensor.id, required_qty=1))
    kit = Kit(
        id=uuid.uuid4(),
        template_id=tpl.id,
        label=f"SP-SATKIT-M4-{uuid.uuid4().hex[:4].upper()}",
        public_token=uuid.uuid4().hex * 2,
        status="working",
        current_location_id=wh.location_id,
        current_warehouse_id=wh.id,
    )
    db.add(kit)
    await db.flush()
    db.add(KitItem(id=uuid.uuid4(), kit_id=kit.id, item_id=sensor.id, qty=1))
    await db.flush()

    kit_prod = (
        await client.post(
            "/admin/shop/items",
            headers=ops_h,
            json={
                "slug": f"kit-sale-{uuid.uuid4().hex[:4]}",
                "display_name": "Full CubeSat Trainer Kit",
                "product_type": "kit",
                "kit_template_id": str(tpl.id),
                "checkout_mode": "team_only",
                "price_aed": 2000.0,
                "is_published": True,
            },
        )
    ).json()
    item_prod = (
        await client.post(
            "/admin/shop/items",
            headers=ops_h,
            json={
                "slug": f"cam-sale-{uuid.uuid4().hex[:4]}",
                "display_name": "Spare Camera",
                "product_type": "item",
                "item_id": str(sensor.id),
                "price_aed": 150.0,
                "is_published": True,
            },
        )
    ).json()

    # Log off-platform B2B manual order
    manual_res = await client.post(
        "/admin/shop/orders/manual",
        headers=ops_h,
        json={
            "customer_name": "Khalid Al Nuaimi",
            "customer_email": f"khalid-{uuid.uuid4().hex[:5]}@school.ae",
            "organization_name": "Emirates Robotics High",
            "client_trn": "100777666555444",
            "delivery_method": "pickup",
            "pickup_warehouse_id": str(wh.id),
            "status": "under_review",
            "items": [
                {"shop_item_id": kit_prod["id"], "quantity": 1},
                {"shop_item_id": item_prod["id"], "quantity": 2},
            ],
        },
    )
    assert manual_res.status_code == 201, manual_res.text
    order = manual_res.json()
    order_id = order["id"]
    assert order["checkout_channel"] == "manual"
    assert order["total_amount_aed"] == 2300.0

    # Storekeeper cannot set status to processed
    assert (
        await client.patch(
            f"/admin/shop/orders/{order_id}/status",
            headers=keeper_h,
            json={"status": "processed"},
        )
    ).status_code == 403

    # Ops advances to processed
    proc_res = await client.patch(
        f"/admin/shop/orders/{order_id}/status",
        headers=ops_h,
        json={"status": "processed"},
    )
    assert proc_res.status_code == 200
    assert proc_res.json()["status"] == "processed"

    # Storekeeper fulfills order -> marks kit status='sold', decrements item stock, records Movements
    ful_res = await client.post(
        f"/admin/shop/orders/{order_id}/fulfill",
        headers=keeper_h,
        json={"warehouse_id": str(wh.id), "notes": "Handed over at SRTIP desk"},
    )
    assert ful_res.status_code == 200, ful_res.text
    assert ful_res.json()["status"] == "fulfilled"

    await db.refresh(kit)
    assert kit.status == "sold"
    assert str(kit.sold_order_id) == order_id
    assert kit.sold_to_contact_id is not None

    sl = (
        await db.execute(
            select(StockLevel).where(
                StockLevel.item_id == sensor.id, StockLevel.warehouse_id == wh.id
            )
        )
    ).scalars().one()
    assert sl.qty == 8

    # Sold kit must not appear in fulfilment shortage queue even if checked later
    queue_res = await client.get("/inventory/fulfilment", headers=keeper_h)
    assert queue_res.status_code == 200
    assert str(kit.id) not in {q["kit_id"] for q in queue_res.json()}

    # Storekeeper marks fulfilled order as delivered
    deliv_res = await client.patch(
        f"/admin/shop/orders/{order_id}/status",
        headers=keeper_h,
        json={"status": "delivered"},
    )
    assert deliv_res.status_code == 200
    assert deliv_res.json()["status"] == "delivered"

    # Shop movement logs show both the sold kit and sold loose items
    mov_res = await client.get("/admin/shop/movements", headers=keeper_h)
    assert mov_res.status_code == 200
    movs = mov_res.json()
    assert any(m["kit_id"] == str(kit.id) for m in movs)
    assert any(m["item_id"] == str(sensor.id) and m["qty"] == 2 for m in movs)

    # 1-click generate Tax Invoice from Shop Order -> branded PDF bytes
    inv_res = await client.post(
        f"/admin/shop/orders/{order_id}/commercial-doc",
        headers=ops_h,
        json={"doc_type": "invoice"},
    )
    assert inv_res.status_code == 201, inv_res.text
    inv = inv_res.json()
    assert inv["doc_number"].startswith("SP-INV-")
    assert inv["shop_order_id"] == order_id

    pdf_res = await client.get(f"/inventory/commercial-docs/{inv['id']}/pdf", headers=ops_h)
    assert pdf_res.status_code == 200
    assert pdf_res.content.startswith(b"%PDF-")
