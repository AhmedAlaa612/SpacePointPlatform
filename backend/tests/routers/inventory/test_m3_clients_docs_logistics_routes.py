"""M3 Clients Hub, Branded Commercial PDFs, Jeebly Logistics, Pickup & Store Visibility tests."""

import io
import uuid

import pytest
from PIL import Image

from app.core.security import create_access_token, get_password_hash
from app.models.inventory.commercial_document import CommercialDocument
from app.models.inventory.location import Location
from app.models.inventory.shop_item import ShopItem
from app.models.inventory.shop_order import ShopOrder
from app.models.inventory.warehouse import Warehouse
from app.models.spine.contact import Contact
from app.models.user import User
from app.services.spine.identity import merge_contacts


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


def _make_png_bytes() -> bytes:
    img = Image.new("RGBA", (12, 12), (35, 17, 52, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


@pytest.mark.asyncio
async def test_clients_hub_rbac_crud_dedup_and_spine_merge(db, client):
    keeper = await _make_user(db, "storekeeper")
    ops = await _make_user(db, "operations")
    coo = await _make_user(db, "coo")
    keeper_h = _headers(keeper)
    ops_h = _headers(ops)
    coo_h = _headers(coo)

    # Storekeeper can read & create individual clients (for order/ticket pickers),
    # but is blocked from organizations and editing/deleting clients.
    assert (await client.get("/inventory/clients/individuals", headers=keeper_h)).status_code == 200
    assert (await client.get("/inventory/clients/organizations", headers=keeper_h)).status_code == 403
    keeper_created = await client.post(
        "/inventory/clients/individuals",
        headers=keeper_h,
        json={"full_name": f"Picker Client {uuid.uuid4().hex[:4]}"},
    )
    assert keeper_created.status_code == 201, keeper_created.text
    assert (
        await client.patch(
            f"/inventory/clients/individuals/{keeper_created.json()['id']}",
            headers=keeper_h,
            json={"notes": "Blocked edit"},
        )
    ).status_code == 403
    assert (
        await client.delete(
            f"/inventory/clients/individuals/{keeper_created.json()['id']}",
            headers=keeper_h,
        )
    ).status_code == 403

    # COO creates Organization client with TRN & billing fields
    org_res = await client.post(
        "/inventory/clients/organizations",
        headers=coo_h,
        json={
            "name_latin": f"Sharjah STEM Academy {uuid.uuid4().hex[:4]}",
            "org_type": "school",
            "country": "United Arab Emirates",
            "city": "Sharjah",
            "trn": "100222333444555",
            "billing_address": "University City Rd, Sharjah",
            "billing_email": "accounts@stem-academy.test",
            "billing_phone": "+971501112233",
            "commercial_notes": "Net 30 PO billing",
        },
    )
    assert org_res.status_code == 201, org_res.text
    org_data = org_res.json()
    org_id = org_data["id"]
    assert org_data["trn"] == "100222333444555"
    assert org_data["billing_email"] == "accounts@stem-academy.test"

    # Operations patches organization
    patch_org = await client.patch(
        f"/inventory/clients/organizations/{org_id}",
        headers=ops_h,
        json={"billing_email": "finance@stem-academy.test"},
    )
    assert patch_org.status_code == 200
    assert patch_org.json()["billing_email"] == "finance@stem-academy.test"

    # Operations creates individual client linked to organization
    buyer_email = f"client-{uuid.uuid4().hex[:6]}@example.com"
    ind_res = await client.post(
        "/inventory/clients/individuals",
        headers=ops_h,
        json={
            "full_name": "Layla Al Mansoori",
            "email": buyer_email,
            "primary_phone_e164": "+971504445566",
            "country": "United Arab Emirates",
            "city": "Sharjah",
            "organization_id": org_id,
        },
    )
    assert ind_res.status_code == 201, ind_res.text
    winner_id = uuid.UUID(ind_res.json()["id"])
    assert "client" in ind_res.json()["contact_roles"]

    # Spine exact-email dedup: creating another individual with case-variant same email returns same contact
    dup_res = await client.post(
        "/inventory/clients/individuals",
        headers=ops_h,
        json={
            "full_name": "Layla Mansoori",
            "email": buyer_email.upper(),
        },
    )
    assert dup_res.status_code == 201
    assert uuid.UUID(dup_res.json()["id"]) == winner_id

    # Create a distinct loser contact with its own ShopOrder and CommercialDocument, plus scalar TRN/address
    loser = Contact(
        id=uuid.uuid4(),
        full_name="Duplicate Contact Row",
        email=f"loser-{uuid.uuid4().hex[:6]}@example.com",
        trn="100999888777666",
        billing_address="Merged Address, Dubai",
        contact_roles=["client"],
        lifecycle_stage="customer",
    )
    db.add(loser)
    await db.flush()

    order = ShopOrder(
        id=uuid.uuid4(),
        order_number=f"SP-TEST-{uuid.uuid4().hex[:6].upper()}",
        customer_name="Duplicate Contact Row",
        customer_email=loser.email,
        total_amount_aed=250.0,
        currency="AED",
        status="paid",
        contact_id=loser.id,
    )
    db.add(order)

    # Create a CommercialDocument referencing loser
    doc = CommercialDocument(
        id=uuid.uuid4(),
        doc_type="quotation",
        doc_number=f"SP-QTN-TEST-{uuid.uuid4().hex[:6].upper()}",
        status="draft",
        contact_id=loser.id,
        client_name="Duplicate Contact Row",
        issue_date=(await db.run_sync(lambda _: __import__("datetime").date.today())),
        subtotal_aed=100,
        vat_amount_aed=5,
        total_aed=105,
        created_by=ops.id,
    )
    db.add(doc)
    await db.flush()

    # Merge loser into winner and confirm MERGE_FK_REGISTRY repoints both shop_orders & commercial_documents
    await merge_contacts(db, winner_id, loser.id, ops.id)
    await db.refresh(order)
    await db.refresh(doc)
    await db.refresh(loser)
    winner = await db.get(Contact, winner_id)

    assert loser.merged_into_id == winner_id
    assert order.contact_id == winner_id
    assert doc.contact_id == winner_id
    assert winner.trn == "100999888777666"
    assert winner.billing_address == "Merged Address, Dubai"


@pytest.mark.asyncio
async def test_commercial_docs_lifecycle_pdf_assets_and_conversion(db, client):
    keeper = await _make_user(db, "storekeeper")
    ops = await _make_user(db, "operations")
    keeper_h = _headers(keeper)
    ops_h = _headers(ops)

    # Storekeeper cannot access Commercial Docs
    assert (await client.get("/inventory/commercial-docs", headers=keeper_h)).status_code == 403
    assert (await client.get("/inventory/commercial-docs/settings", headers=keeper_h)).status_code == 403

    # Settings carry SpacePoint FZC + WIO Bank defaults and accept edits + branding PNG uploads
    cfg_res = await client.get("/inventory/commercial-docs/settings", headers=ops_h)
    assert cfg_res.status_code == 200
    cfg = cfg_res.json()
    assert cfg["company_name"] == "SpacePoint FZC"
    assert cfg["trn"] == "105112662900003"
    assert cfg["bank_iban"] == "AE080860000009500271494"

    put_cfg = await client.put(
        "/inventory/commercial-docs/settings",
        headers=ops_h,
        json={"signatory_title": "CEO & Co-Founder"},
    )
    assert put_cfg.status_code == 200

    png_bytes = _make_png_bytes()
    stamp_res = await client.put(
        "/inventory/commercial-docs/settings/stamp",
        headers=ops_h,
        files={"file": ("stamp.png", png_bytes, "image/png")},
    )
    assert stamp_res.status_code == 200, stamp_res.text
    assert stamp_res.json()["stamp_url"]

    sig_res = await client.put(
        "/inventory/commercial-docs/settings/signature",
        headers=ops_h,
        files={"file": ("sig.png", png_bytes, "image/png")},
    )
    assert sig_res.status_code == 200, sig_res.text
    assert sig_res.json()["signature_url"]

    # Seed client contact for doc linking & financial rollups
    ind = (
        await client.post(
            "/inventory/clients/individuals",
            headers=ops_h,
            json={
                "full_name": "Omar Al Hashimi",
                "email": f"omar-{uuid.uuid4().hex[:6]}@example.com",
                "trn": "104555666777888",
                "billing_address": "Building 7, DSO, Dubai",
            },
        )
    ).json()
    contact_id = ind["id"]

    # Create Quotation (Line 1: 2 * 150 - 50 = 250 + 12.50 VAT = 262.50; Line 2: 1 * 100 = 100 + 5 = 105)
    qtn_res = await client.post(
        "/inventory/commercial-docs",
        headers=ops_h,
        json={
            "doc_type": "quotation",
            "title": "CubeSat Training Kit Batch",
            "contact_id": contact_id,
            "include_stamp": True,
            "include_signature": True,
            "include_bank_details": True,
            "lines": [
                {
                    "title": "SpacePoint CubeSat Kit",
                    "description": "1U Educational Hardware",
                    "quantity": 2,
                    "unit_price_aed": 150.0,
                    "discount_aed": 50.0,
                    "vat_rate_pct": 5.0,
                },
                {
                    "title": "Ground Station License",
                    "quantity": 1,
                    "unit_price_aed": 100.0,
                    "discount_aed": 0.0,
                    "vat_rate_pct": 5.0,
                },
            ],
        },
    )
    assert qtn_res.status_code == 201, qtn_res.text
    qtn = qtn_res.json()
    qtn_id = qtn["id"]
    assert qtn["doc_number"].startswith("SP-QTN-")
    assert qtn["subtotal_aed"] == 350.0
    assert qtn["vat_amount_aed"] == 17.5
    assert qtn["total_aed"] == 367.5
    assert qtn["client_trn"] == "104555666777888"

    # Download Quotation PDF and confirm real %PDF- output
    pdf_res = await client.get(f"/inventory/commercial-docs/{qtn_id}/pdf", headers=ops_h)
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"].startswith("application/pdf")
    assert pdf_res.content.startswith(b"%PDF-")
    assert len(pdf_res.content) > 1500

    # Convert Quotation -> Tax Invoice
    inv_res = await client.post(
        f"/inventory/commercial-docs/{qtn_id}/convert",
        headers=ops_h,
        json={"target_type": "invoice"},
    )
    assert inv_res.status_code == 201, inv_res.text
    inv = inv_res.json()
    inv_id = inv["id"]
    assert inv["doc_type"] == "invoice"
    assert inv["doc_number"].startswith("SP-INV-")
    assert inv["status"] == "issued"
    assert inv["parent_document_id"] == qtn_id
    assert inv["total_aed"] == 367.5

    # Source quotation should now be accepted
    qtn_after = (await client.get(f"/inventory/commercial-docs/{qtn_id}", headers=ops_h)).json()
    assert qtn_after["status"] == "accepted"

    # Client detail reflects issued invoice total before payment
    client_mid = (await client.get(f"/inventory/clients/individuals/{contact_id}", headers=ops_h)).json()
    assert client_mid["total_invoiced_aed"] == 367.5
    assert client_mid["total_paid_aed"] == 0.0

    # Convert Invoice -> Payment Receipt
    rcp_res = await client.post(
        f"/inventory/commercial-docs/{inv_id}/convert",
        headers=ops_h,
        json={
            "target_type": "receipt",
            "payment_method": "Bank Transfer",
            "payment_reference": "WIO-TXN-2026-01",
        },
    )
    assert rcp_res.status_code == 201, rcp_res.text
    rcp = rcp_res.json()
    assert rcp["doc_type"] == "receipt"
    assert rcp["doc_number"].startswith("SP-RCP-")
    assert rcp["status"] == "paid"
    assert rcp["include_bank_details"] is False
    assert rcp["payment_reference"] == "WIO-TXN-2026-01"

    rcp_pdf = await client.get(f"/inventory/commercial-docs/{rcp['id']}/pdf", headers=ops_h)
    assert rcp_pdf.status_code == 200
    assert rcp_pdf.content.startswith(b"%PDF-")

    client_end = (await client.get(f"/inventory/clients/individuals/{contact_id}", headers=ops_h)).json()
    assert len(client_end["documents"]) == 3
    assert client_end["total_invoiced_aed"] == 367.5
    assert client_end["total_paid_aed"] >= 367.5


@pytest.mark.asyncio
async def test_logistics_jeebly_simulator_pickup_and_store_visibility(db, client):
    keeper = await _make_user(db, "storekeeper")
    ops = await _make_user(db, "operations")
    keeper_h = _headers(keeper)
    ops_h = _headers(ops)

    # Storekeeper can read settings & run rate simulator, but cannot toggle store visibility
    assert (await client.get("/inventory/logistics/settings", headers=keeper_h)).status_code == 200
    assert (
        await client.put(
            "/inventory/logistics/settings",
            headers=keeper_h,
            json={"store_visible": False},
        )
    ).status_code == 403
    assert (
        await client.post(
            "/inventory/logistics/simulate",
            headers=keeper_h,
            json={"order_subtotal_aed": 100, "weight_kg": 2, "service_type": "ndd", "is_remote": False},
        )
    ).status_code == 200

    # Warehouse pickup configuration round-trip
    loc = Location(id=uuid.uuid4(), name=f"Sharjah Hub {uuid.uuid4().hex[:4]}", country="AE")
    db.add(loc)
    await db.flush()
    wh = Warehouse(
        id=uuid.uuid4(),
        location_id=loc.id,
        name=f"SRTIP WH {uuid.uuid4().hex[:4]}",
        code=f"WH-{uuid.uuid4().hex[:4].upper()}",
        is_active=True,
    )
    db.add(wh)
    await db.flush()

    wh_patch = await client.patch(
        f"/inventory/warehouses/{wh.id}",
        headers=ops_h,
        json={
            "pickup_enabled": True,
            "pickup_hours": "Mon-Fri 09:00-17:00 GST",
            "pickup_address": "Block B-B45, SRTIP, Sharjah",
        },
    )
    assert wh_patch.status_code == 200, wh_patch.text
    assert wh_patch.json()["pickup_enabled"] is True

    settings_res = await client.get("/inventory/logistics/settings", headers=ops_h)
    assert settings_res.status_code == 200
    settings_data = settings_res.json()
    assert settings_data["store_visible"] is True
    pickup_whs = {w["id"]: w for w in settings_data["pickup_warehouses"]}
    assert str(wh.id) in pickup_whs
    assert pickup_whs[str(wh.id)]["pickup_enabled"] is True
    assert pickup_whs[str(wh.id)]["pickup_hours"] == "Mon-Fri 09:00-17:00 GST"

    # Seeded providers must be Jeebly ONLY (official LMD NDD & SDD rate cards)
    seeded_providers = settings_data["config"]["delivery_providers"]
    assert [p["id"] for p in seeded_providers] == ["jeebly_ndd", "jeebly_sdd"]
    assert all(p["logo_url"] == "/public/website/logos/jeebly_logo.png" for p in seeded_providers)

    # Bundled Jeebly logo is publicly served from /public/website/logos/
    logo_res = await client.get("/public/website/logos/jeebly_logo.png")
    assert logo_res.status_code == 200
    assert logo_res.headers["content-type"].startswith("image/png")

    # Generalized provider rate comparator checks (Jeebly LMD UAE rate card)
    # 1. Standard 2kg, 100 AED -> customer 20.0, jeebly_ndd 18.43, jeebly_sdd 29.74
    sim1 = (
        await client.post(
            "/inventory/logistics/simulate",
            headers=ops_h,
            json={"order_subtotal_aed": 100, "weight_kg": 2.0, "delivery_option_id": "standard", "is_remote": False},
        )
    ).json()
    assert sim1["customer_fee_aed"] == 20.0
    assert sim1["routes_to_team"] is False
    quotes1 = {q["provider_id"]: q for q in sim1["provider_quotes"]}
    assert set(quotes1.keys()) == {"jeebly_ndd", "jeebly_sdd"}
    assert quotes1["jeebly_ndd"]["estimated_cost_aed"] == 18.43
    assert quotes1["jeebly_ndd"]["eligible"] is True
    assert quotes1["jeebly_ndd"]["logo_url"] == "/public/website/logos/jeebly_logo.png"
    assert quotes1["jeebly_sdd"]["estimated_cost_aed"] == 29.74

    # 2. Free shipping threshold >= 500 AED
    sim_free = (
        await client.post(
            "/inventory/logistics/simulate",
            headers=ops_h,
            json={"order_subtotal_aed": 550, "weight_kg": 2.0, "delivery_option_id": "standard", "is_remote": False},
        )
    ).json()
    assert sim_free["customer_fee_aed"] == 0.0

    # 3. Same-Day 3kg -> customer 35.0, jeebly_sdd 29.74
    sim_sdd = (
        await client.post(
            "/inventory/logistics/simulate",
            headers=ops_h,
            json={"order_subtotal_aed": 100, "weight_kg": 3.0, "delivery_option_id": "same_day", "is_remote": False},
        )
    ).json()
    assert sim_sdd["customer_fee_aed"] == 35.0
    quotes_sdd = {q["provider_id"]: q for q in sim_sdd["provider_quotes"]}
    assert quotes_sdd["jeebly_sdd"]["estimated_cost_aed"] == 29.74

    # 4. Remote Standard -> 60.0 customer (20 base + 40 remote), jeebly_ndd 59.19, jeebly_sdd 70.97
    sim_remote = (
        await client.post(
            "/inventory/logistics/simulate",
            headers=ops_h,
            json={"order_subtotal_aed": 100, "weight_kg": 2.0, "delivery_option_id": "standard", "is_remote": True},
        )
    ).json()
    assert sim_remote["customer_fee_aed"] == 60.0
    quotes_remote = {q["provider_id"]: q for q in sim_remote["provider_quotes"]}
    assert quotes_remote["jeebly_ndd"]["estimated_cost_aed"] == 59.19
    assert quotes_remote["jeebly_sdd"]["estimated_cost_aed"] == 70.97

    # 5. Overweight 6.2kg -> ceil(1.2) = 2 extra kg * 2.00 = 22.43 for jeebly_ndd
    sim_heavy = (
        await client.post(
            "/inventory/logistics/simulate",
            headers=ops_h,
            json={"order_subtotal_aed": 100, "weight_kg": 6.2, "delivery_option_id": "standard", "is_remote": False},
        )
    ).json()
    quotes_heavy = {q["provider_id"]: q for q in sim_heavy["provider_quotes"]}
    assert quotes_heavy["jeebly_ndd"]["estimated_cost_aed"] == 22.43
    assert quotes_heavy["jeebly_ndd"]["eligible"] is True

    # 6. Over courier max weight (25kg > 20kg) marks both Jeebly tiers ineligible
    sim_oversize = (
        await client.post(
            "/inventory/logistics/simulate",
            headers=ops_h,
            json={"order_subtotal_aed": 100, "weight_kg": 25.0, "delivery_option_id": "standard", "is_remote": False},
        )
    ).json()
    quotes_over = {q["provider_id"]: q for q in sim_oversize["provider_quotes"]}
    assert quotes_over["jeebly_ndd"]["eligible"] is False
    assert quotes_over["jeebly_sdd"]["eligible"] is False
    assert sim_oversize["lowest_provider_cost_aed"] is None

    # 7. Pickup & International
    sim_pickup = (
        await client.post(
            "/inventory/logistics/simulate",
            headers=ops_h,
            json={"order_subtotal_aed": 100, "weight_kg": 2.0, "delivery_option_id": "pickup", "is_remote": False},
        )
    ).json()
    assert sim_pickup["customer_fee_aed"] == 0.0
    assert sim_pickup["routes_to_team"] is False

    sim_intl = (
        await client.post(
            "/inventory/logistics/simulate",
            headers=ops_h,
            json={"order_subtotal_aed": 100, "weight_kg": 2.0, "delivery_option_id": "international", "is_remote": False},
        )
    ).json()
    assert sim_intl["routes_to_team"] is True

    # Store visibility gate on public shop endpoints
    slug = f"m3-widget-{uuid.uuid4().hex[:6]}"
    item = ShopItem(
        id=uuid.uuid4(),
        slug=slug,
        display_name="M3 Satellite Kit",
        price_aed=350.0,
        is_published=True,
    )
    db.add(item)
    await db.flush()

    assert (await client.get(f"/public/shop/products/{slug}")).status_code == 200

    freeze = await client.put(
        "/inventory/logistics/settings",
        headers=ops_h,
        json={"store_visible": False},
    )
    assert freeze.status_code == 200
    assert freeze.json()["store_visible"] is False

    try:
        frozen_list = await client.get("/public/shop/products")
        assert frozen_list.status_code == 200
        assert frozen_list.json() == []

        frozen_detail = await client.get(f"/public/shop/products/{slug}")
        assert frozen_detail.status_code == 403
        assert frozen_detail.json()["detail"] == "Store is currently offline"

        frozen_checkout = await client.post(
            "/public/shop/checkout",
            json={
                "items": [{"shop_item_id": str(item.id), "quantity": 1}],
                "customer_name": "Frozen Buyer",
                "customer_email": "frozen@example.com",
            },
        )
        assert frozen_checkout.status_code == 403
        assert frozen_checkout.json()["detail"] == "Store is currently offline"
    finally:
        unfreeze = await client.put(
            "/inventory/logistics/settings",
            headers=ops_h,
            json={"store_visible": True},
        )
        assert unfreeze.status_code == 200

    assert (await client.get(f"/public/shop/products/{slug}")).status_code == 200


@pytest.mark.asyncio
async def test_admin_client_deletion_modes_and_multi_role_protection(db, client):
    admin = await _make_user(db, "admin")
    ops = await _make_user(db, "operations")
    admin_h = _headers(admin)
    ops_h = _headers(ops)

    # 1. Client-only contact -> hide mode preserves contact, order & doc, hides from list
    c_hide = (
        await client.post(
            "/inventory/clients/individuals",
            headers=admin_h,
            json={"full_name": "Hideable Client", "email": f"hide.{uuid.uuid4().hex[:5]}@example.com"},
        )
    ).json()
    c_hide_id = uuid.UUID(c_hide["id"])
    ord_hide = ShopOrder(
        id=uuid.uuid4(),
        order_number=f"SP-HIDE-{uuid.uuid4().hex[:4].upper()}",
        customer_name="Hideable Client",
        customer_email=c_hide["email"],
        status="paid",
        total_amount_aed=250,
        contact_id=c_hide_id,
    )
    db.add(ord_hide)
    await db.flush()

    # Non-admin (operations) cannot delete clients
    assert (
        await client.delete(f"/inventory/clients/individuals/{c_hide_id}", headers=ops_h)
    ).status_code == 403

    # Admin hides client
    hide_res = await client.delete(
        f"/inventory/clients/individuals/{c_hide_id}",
        headers=admin_h,
        params={"mode": "hide"},
    )
    assert hide_res.status_code == 204
    listed_ids = {
        row["id"]
        for row in (await client.get("/inventory/clients/individuals", headers=admin_h)).json()
    }
    assert str(c_hide_id) not in listed_ids
    assert await db.get(Contact, c_hide_id) is not None
    assert await db.get(ShopOrder, ord_hide.id) is not None

    # 2. Client-only contact -> hard delete with delete_records=true deletes contact, order & doc
    c_hard = (
        await client.post(
            "/inventory/clients/individuals",
            headers=admin_h,
            json={"full_name": "Hard Delete Client", "email": f"hard.{uuid.uuid4().hex[:5]}@example.com"},
        )
    ).json()
    c_hard_id = uuid.UUID(c_hard["id"])
    ord_hard = ShopOrder(
        id=uuid.uuid4(),
        order_number=f"SP-HARD-{uuid.uuid4().hex[:4].upper()}",
        customer_name="Hard Delete Client",
        customer_email=c_hard["email"],
        status="paid",
        total_amount_aed=400,
        contact_id=c_hard_id,
    )
    db.add(ord_hard)
    await db.flush()
    doc_hard = (
        await client.post(
            "/inventory/commercial-docs",
            headers=admin_h,
            json={
                "doc_type": "quotation",
                "contact_id": str(c_hard_id),
                "lines": [{"title": "SatKit", "quantity": 1, "unit_price_aed": 400, "vat_rate_pct": 5}],
            },
        )
    ).json()

    hard_res = await client.delete(
        f"/inventory/clients/individuals/{c_hard_id}",
        headers=admin_h,
        params={"mode": "hard", "delete_records": True},
    )
    assert hard_res.status_code == 204
    assert await db.get(Contact, c_hard_id) is None
    assert await db.get(ShopOrder, ord_hard.id) is None
    assert await db.get(CommercialDocument, uuid.UUID(doc_hard["id"])) is None

    # 3. Multi-role contact (student + client) -> only strips client profile, keeps student role & order
    c_multi = Contact(
        id=uuid.uuid4(),
        full_name="Student And Client",
        email=f"multi.{uuid.uuid4().hex[:5]}@example.com",
        contact_roles=["client", "student"],
        lifecycle_stage="customer",
    )
    db.add(c_multi)
    await db.flush()
    ord_multi = ShopOrder(
        id=uuid.uuid4(),
        order_number=f"SP-MULTI-{uuid.uuid4().hex[:4].upper()}",
        customer_name="Student And Client",
        customer_email=c_multi.email,
        status="paid",
        total_amount_aed=120,
        contact_id=c_multi.id,
    )
    db.add(ord_multi)
    await db.flush()

    detail_multi = (
        await client.get(f"/inventory/clients/individuals/{c_multi.id}", headers=admin_h)
    ).json()
    assert detail_multi["has_other_portal_roles"] is True
    assert "student" in detail_multi["other_portal_roles"]

    rm_res = await client.delete(
        f"/inventory/clients/individuals/{c_multi.id}",
        headers=admin_h,
        params={"mode": "hard", "delete_records": False},
    )
    assert rm_res.status_code == 204
    await db.refresh(c_multi)
    assert c_multi is not None
    assert "student" in (c_multi.contact_roles or [])
    assert "client" not in (c_multi.contact_roles or [])
    # Order preserved with contact_id unlinked
    await db.refresh(ord_multi)
    assert ord_multi.contact_id is None
