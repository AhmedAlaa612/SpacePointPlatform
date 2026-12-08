"""Ground Station storefront & Shop 2.0 service (Step 7 + M4)."""

from __future__ import annotations

import logging
import secrets
import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from urllib.parse import urlencode

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.enums import UserRole
from app.models.inventory.item import Item
from app.models.inventory.kit import Kit
from app.models.inventory.movement import Movement
from app.models.inventory.session_kit import SessionKit
from app.models.inventory.shop_item import ShopItem, ShopItemWarehouse
from app.models.inventory.shop_order import ShopOrder, ShopOrderItem
from app.models.inventory.stock import StockLevel
from app.models.inventory.warehouse import Warehouse
from app.models.sessions.session import Session
from app.models.spine.contact import Contact
from app.models.spine.organization import Organization
from app.models.user import User
from app.schemas.shop import (
    FulfillmentKitOption,
    FulfillmentLineOptionsOut,
    FulfillmentWarehouseBrief,
    FulfillmentWarehouseKitOption,
    FulfillmentWarehouseStockOption,
    ShopCartQuoteRequest,
    ShopCartQuoteResponse,
    ShopCheckoutRequest,
    ShopItemAdminOut,
    ShopItemPublicResponse,
    ShopItemWarehouseOut,
    ShopManualOrderCreateIn,
    ShopMovementOut,
    ShopOrderAttachmentOut,
    ShopOrderFulfillIn,
    ShopOrderFulfillLineIn,
    ShopOrderFulfillmentOptionsOut,
    ShopOrderOut,
    ShopPickupWarehouseOut,
    ShopPublicConfigOut,
    ShopQuoteLineOut,
)
from app.services import storage
from app.services.inventory.commercial_docs import create_commercial_document
from app.services.inventory.completeness import shortages_for_kits
from app.services.inventory.logistics import (
    get_logistics_config,
    resolve_delivery_option,
    simulate_shipping,
)
from app.services.email import send_email
from app.services.inventory.clients import promote_contact_to_client
from app.services.notification import create_notification
from app.services.spine.identity import resolve_or_create_contact

logger = logging.getLogger(__name__)

SHOP_SITE_URL = "https://spacepoint.ae/shop"

ORDER_ATTACHMENT_BUCKET = "documents"
ORDER_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024
ORDER_ATTACHMENT_ALLOWED_TYPES = {
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
    "text/plain",
    "text/csv",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}


def _actor_identity(actor: User) -> tuple[str, str]:
    role_priority = ("admin", "coo", "operations", "storekeeper")
    roles = list(actor.role_values or [])
    primary_role = next((r for r in role_priority if r in roles), roles[0] if roles else "staff")
    name = (
        getattr(actor, "full_name", None)
        or getattr(actor, "name", None)
        or actor.email
    )
    return str(name), str(primary_role)


async def serialize_shop_order_out(order: ShopOrder) -> ShopOrderOut:
    """Serialize ShopOrder and resolve fresh signed URLs for all file attachments."""
    base = ShopOrderOut.model_validate(order)
    raw_atts = list(order.attachments or [])
    if not raw_atts:
        return base
    resolved: list[ShopOrderAttachmentOut] = []
    for att in raw_atts:
        url = await storage.resolve_url(att.get("bucket"), att.get("path"))
        resolved.append(
            ShopOrderAttachmentOut(
                id=str(att.get("id") or ""),
                label=str(att.get("label") or "File"),
                filename=str(att.get("filename") or "file"),
                content_type=str(att.get("content_type") or "application/octet-stream"),
                size_bytes=int(att.get("size_bytes") or 0),
                uploaded_by_user_id=att.get("uploaded_by_user_id"),
                uploaded_by_name=str(att.get("uploaded_by_name") or "Staff"),
                uploaded_by_role=str(att.get("uploaded_by_role") or "staff"),
                created_at=str(att.get("created_at") or ""),
                url=url,
            )
        )
    return base.model_copy(update={"attachments": resolved})

SHOP_ORDER_STATUSES = (
    "pending_payment",
    "submitted",
    "under_review",
    "paid",
    "processed",
    "fulfilled",
    "delivered",
    "failed",
    "expired",
    "cancelled",
)


def _q2(val: Decimal | float | int | str) -> Decimal:
    return Decimal(str(val or 0)).quantize(Decimal("0.01"))


def generate_order_number() -> str:
    return f"SP-{datetime.now(timezone.utc).year}-{secrets.token_hex(3).upper()}"


def to_fils(amount_aed: Decimal | float) -> int:
    """Stripe takes integer minor units (fils for AED)."""
    return int(round(Decimal(str(amount_aed)) * 100))


async def get_booked_kit_ids(db: AsyncSession) -> set[uuid.UUID]:
    """Kits earmarked to upcoming sessions or still out with an instructor."""
    today = date.today()
    rows = (
        await db.execute(
            select(SessionKit.kit_id)
            .join(Session, Session.id == SessionKit.session_id)
            .where(
                SessionKit.ops_confirmed_at.is_(None),
                or_(
                    SessionKit.received_at.is_not(None),
                    Session.meeting_date >= today,
                ),
            )
        )
    ).scalars().all()
    return set(rows)


async def get_eligible_kits_for_template(
    db: AsyncSession,
    template_id: uuid.UUID,
    *,
    warehouse_id: uuid.UUID | None = None,
) -> list[Kit]:
    """Working, unheld, complete, unbooked, active-warehouse kits for a template."""
    stmt = (
        select(Kit)
        .join(Warehouse, Warehouse.id == Kit.current_warehouse_id)
        .where(
            Kit.template_id == template_id,
            Kit.status == "working",
            Kit.current_holder_user_id.is_(None),
            Warehouse.is_active.is_(True),
        )
        .order_by(Kit.label)
    )
    if warehouse_id is not None:
        stmt = stmt.where(Kit.current_warehouse_id == warehouse_id)

    candidates = list((await db.execute(stmt)).scalars().all())
    if not candidates:
        return []

    booked = await get_booked_kit_ids(db)
    unbooked = [k for k in candidates if k.id not in booked]
    if not unbooked:
        return []

    shortages = await shortages_for_kits(db, [k.id for k in unbooked])
    return [k for k in unbooked if shortages.get(k.id, 0) == 0]


async def compute_warehouse_availability(
    db: AsyncSession, item: ShopItem
) -> tuple[list[ShopItemWarehouseOut], int]:
    """Compute raw and soft-allocated sellable stock per active warehouse."""
    warehouses = list(
        (
            await db.execute(
                select(Warehouse).where(Warehouse.is_active.is_(True)).order_by(Warehouse.name)
            )
        ).scalars().all()
    )
    if not warehouses:
        return [], 0

    alloc_rows = list(
        (
            await db.execute(
                select(ShopItemWarehouse).where(ShopItemWarehouse.shop_item_id == item.id)
            )
        ).scalars().all()
    )
    alloc_by_wh = {a.warehouse_id: a for a in alloc_rows}

    raw_by_wh: dict[uuid.UUID, int] = {}
    if item.product_type == "kit" and item.kit_template_id is not None:
        kits = await get_eligible_kits_for_template(db, item.kit_template_id)
        for k in kits:
            raw_by_wh[k.current_warehouse_id] = raw_by_wh.get(k.current_warehouse_id, 0) + 1
    elif item.product_type == "item" and item.item_id is not None:
        sl_rows = (
            await db.execute(
                select(StockLevel.warehouse_id, StockLevel.qty).where(
                    StockLevel.item_id == item.item_id
                )
            )
        ).all()
        for wh_id, qty in sl_rows:
            raw_by_wh[wh_id] = max(0, int(qty or 0))

    results: list[ShopItemWarehouseOut] = []
    total_sellable = 0
    for wh in warehouses:
        raw = raw_by_wh.get(wh.id, 0)
        alloc = alloc_by_wh.get(wh.id)
        mode = alloc.allocation_mode if alloc else "all_available"
        cap = alloc.sellable_cap if alloc else None
        if mode == "disabled":
            eff = 0
        elif mode == "capped":
            eff = min(raw, max(0, int(cap or 0)))
        else:
            eff = raw
        total_sellable += eff
        results.append(
            ShopItemWarehouseOut(
                warehouse_id=wh.id,
                warehouse_name=wh.name,
                allocation_mode=mode,
                sellable_cap=cap,
                raw_available=raw,
                effective_sellable=eff,
            )
        )
    return results, total_sellable


async def compute_stock(db: AsyncSession, item: ShopItem) -> int:
    """Total sellable stock respecting warehouse allocations."""
    _, total = await compute_warehouse_availability(db, item)
    return total


async def _resolve_shop_item_category(db: AsyncSession, item: ShopItem) -> str | None:
    if item.item_id is not None:
        inv_item = await db.get(Item, item.item_id)
        if inv_item is not None and inv_item.category:
            return inv_item.category
    if (item.product_type or "item") == "kit":
        return item.category or "Kits"
    return item.category


async def to_public_response(db: AsyncSession, item: ShopItem) -> ShopItemPublicResponse:
    wh_stock, total_stock = await compute_warehouse_availability(db, item)
    visible_wh = [w for w in wh_stock if w.allocation_mode != "disabled" and (w.effective_sellable > 0 or w.allocation_mode == "capped")]
    resolved_cat = await _resolve_shop_item_category(db, item)
    return ShopItemPublicResponse(
        id=item.id,
        slug=item.slug,
        display_name=item.display_name,
        subtitle=item.subtitle,
        description=item.description,
        product_type=item.product_type or "item",
        category=resolved_cat,
        checkout_mode=item.checkout_mode or "stripe_eligible",
        price_aed=float(item.price_aed),
        compare_at_price_aed=(
            float(item.compare_at_price_aed) if item.compare_at_price_aed is not None else None
        ),
        weight_kg=float(item.weight_kg or 0),
        cover_image_url=item.cover_image_url,
        gallery_images=list(item.gallery_images or []),
        specs=list(item.specs or []),
        customization_options=list(item.customization_options or []),
        care_plus_enabled=bool(item.care_plus_enabled),
        care_plus_price_aed=(
            float(item.care_plus_price_aed) if item.care_plus_price_aed is not None else None
        ),
        care_plus_institutional_enabled=bool(item.care_plus_institutional_enabled),
        care_plus_institutional_price_aed=(
            float(item.care_plus_institutional_price_aed)
            if item.care_plus_institutional_price_aed is not None
            else None
        ),
        total_stock=total_stock,
        stock_status="in_stock" if total_stock > 0 else "pre_order",
        is_preorder_enabled=item.is_preorder_enabled,
        preorder_message=item.preorder_message,
        warehouse_stock=visible_wh,
    )


async def to_admin_item_out(db: AsyncSession, item: ShopItem) -> ShopItemAdminOut:
    wh_stock, total_stock = await compute_warehouse_availability(db, item)
    resolved_cat = await _resolve_shop_item_category(db, item)
    return ShopItemAdminOut(
        id=item.id,
        item_id=item.item_id,
        product_type=item.product_type or "item",
        category=resolved_cat,
        kit_template_id=item.kit_template_id,
        checkout_mode=item.checkout_mode or "stripe_eligible",
        slug=item.slug,
        display_name=item.display_name,
        subtitle=item.subtitle,
        description=item.description,
        price_aed=float(item.price_aed),
        compare_at_price_aed=(
            float(item.compare_at_price_aed) if item.compare_at_price_aed is not None else None
        ),
        weight_kg=float(item.weight_kg or 0),
        cover_image_url=item.cover_image_url,
        gallery_images=list(item.gallery_images or []),
        specs=list(item.specs or []),
        customization_options=list(item.customization_options or []),
        care_plus_enabled=bool(item.care_plus_enabled),
        care_plus_price_aed=(
            float(item.care_plus_price_aed) if item.care_plus_price_aed is not None else None
        ),
        care_plus_institutional_enabled=bool(item.care_plus_institutional_enabled),
        care_plus_institutional_price_aed=(
            float(item.care_plus_institutional_price_aed)
            if item.care_plus_institutional_price_aed is not None
            else None
        ),
        is_published=item.is_published,
        is_preorder_enabled=item.is_preorder_enabled,
        preorder_message=item.preorder_message,
        display_order=item.display_order,
        total_stock=total_stock,
        allocations=wh_stock,
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


async def list_pickup_warehouses(db: AsyncSession) -> list[ShopPickupWarehouseOut]:
    rows = (
        await db.execute(
            select(Warehouse, func.coalesce(Warehouse.pickup_address, Warehouse.address))
            .where(Warehouse.is_active.is_(True), Warehouse.pickup_enabled.is_(True))
            .order_by(Warehouse.name)
        )
    ).all()
    if not rows:
        return []
    from app.models.inventory.location import Location

    loc_ids = {wh.location_id for wh, _ in rows if wh.location_id}
    loc_map = (
        dict(
            (
                await db.execute(
                    select(Location.id, Location.name).where(Location.id.in_(loc_ids))
                )
            ).all()
        )
        if loc_ids
        else {}
    )
    return [
        ShopPickupWarehouseOut(
            id=wh.id,
            name=wh.name,
            code=wh.code,
            location_name=loc_map.get(wh.location_id),
            pickup_hours=wh.pickup_hours,
            pickup_address=resolved_addr,
            pickup_allow_backorder=bool(getattr(wh, "pickup_allow_backorder", False)),
        )
        for wh, resolved_addr in rows
    ]


async def resolve_shop_item(db: AsyncSession, ref: str) -> ShopItem | None:
    """Match a checkout line by id, then slug, then display name."""
    try:
        candidate = uuid.UUID(str(ref))
    except (ValueError, AttributeError):
        candidate = None
    if candidate is not None:
        row = await db.get(ShopItem, candidate)
        if row is not None:
            return row
    row = (
        await db.execute(select(ShopItem).where(ShopItem.slug == ref))
    ).scalars().first()
    if row is not None:
        return row
    return (
        await db.execute(select(ShopItem).where(ShopItem.display_name == ref))
    ).scalars().first()


def _build_shop_order_email_html(order: ShopOrder, *, kind: str) -> tuple[str, str]:
    is_paid = kind == "paid"
    subject = (
        f"Order Confirmed — {order.order_number} | SpacePoint Ground Station"
        if is_paid
        else f"Order Submitted — {order.order_number} | SpacePoint Ground Station"
    )
    heading = "Payment Confirmed" if is_paid else "Order Submitted"
    intro = (
        "Thank you for your order with SpacePoint Ground Station. We have received your payment and are preparing your items."
        if is_paid
        else "Your order has been submitted. We will send your quotation to your email."
    )
    rows_html = ""
    for ln in order.items or []:
        line_total = float(ln.unit_price_aed) * int(ln.quantity) + float(ln.care_plus_fee_aed or 0)
        care_txt = f" (Care+: {ln.care_plus_tier})" if ln.care_plus_tier and ln.care_plus_tier != "none" else ""
        rows_html += (
            f"<tr>"
            f"<td style='padding:8px 0;border-bottom:1px solid #2b1a40;color:#ffffff;'>{ln.quantity} x {ln.item_name}{care_txt}</td>"
            f"<td style='padding:8px 0;border-bottom:1px solid #2b1a40;color:#d7d2cb;text-align:right;'>AED {line_total:,.2f}</td>"
            f"</tr>"
        )
    html = (
        "<div style='font-family:Inter,Arial,sans-serif;background:#05030a;color:#ffffff;padding:28px;border-radius:10px;max-width:600px;margin:0 auto;'>"
        "<div style='color:#a77dff;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;'>SpacePoint Ground Station</div>"
        f"<h2 style='margin:8px 0 12px;font-size:22px;color:#ffffff;'>{heading}</h2>"
        f"<p style='color:#d7d2cb;font-size:14px;line-height:1.6;'>Hi {order.customer_name},<br/>{intro}</p>"
        f"<div style='margin:18px 0;padding:14px;border:1px solid #653f84;border-radius:10px;background:#130921;'>"
        f"<div style='font-size:13px;color:#a77dff;font-weight:700;margin-bottom:8px;'>Order Reference: {order.order_number}</div>"
        f"<table style='width:100%;border-collapse:collapse;font-size:13px;'>{rows_html}"
        f"<tr><td style='padding:8px 0;color:#d7d2cb;'>Shipping</td><td style='padding:8px 0;color:#d7d2cb;text-align:right;'>AED {float(order.shipping_fee_aed or 0):,.2f}</td></tr>"
        f"<tr><td style='padding:10px 0 0;font-weight:700;color:#ffffff;'>Total</td><td style='padding:10px 0 0;font-weight:700;color:#a77dff;text-align:right;'>AED {float(order.total_amount_aed or 0):,.2f}</td></tr>"
        "</table></div>"
        "<p style='color:#d7d2cb;font-size:13px;line-height:1.6;'>You can check your order status, warranty coverage, or open a support request anytime at "
        "<a href='https://spacepoint.ae/support' style='color:#a77dff;'>spacepoint.ae/support</a>.</p>"
        "</div>"
    )
    return subject, html


async def _send_shop_order_email(order: ShopOrder, *, kind: str) -> None:
    if not order.customer_email:
        return
    try:
        subject, html = _build_shop_order_email_html(order, kind=kind)
        await send_email(to=order.customer_email, subject=subject, body=html, html=True)
    except Exception as exc:
        logger.warning("Could not send shop order email for %s: %s", order.order_number, exc)


def _mock_checkout_url(order: ShopOrder, success_url: str, session_id: str) -> str:
    sep = "&" if "?" in success_url else "?"
    return f"{success_url}{sep}{urlencode({'session_id': session_id, 'mock': '1'})}"


async def get_public_shop_config(db: AsyncSession, *, store_visible: bool) -> ShopPublicConfigOut:
    logistics_cfg = await get_logistics_config(db)
    pickup_warehouses = await list_pickup_warehouses(db) if store_visible else []
    active_options = sorted(
        [o for o in logistics_cfg.delivery_options if o.is_active],
        key=lambda o: (o.sort_order, o.name.lower()),
    )
    if not pickup_warehouses:
        active_options = [o for o in active_options if o.kind != "pickup"]
    return ShopPublicConfigOut(
        store_visible=store_visible,
        stripe_mode=logistics_cfg.checkout_policy.stripe_mode,
        allow_quote_request_button=logistics_cfg.checkout_policy.allow_quote_request_button,
        delivery_options=active_options if store_visible else [],
        pickup_warehouses=pickup_warehouses,
    )


async def quote_cart(
    db: AsyncSession,
    payload: ShopCartQuoteRequest,
    *,
    require_published: bool = True,
) -> tuple[ShopCartQuoteResponse, list[tuple[ShopItem, object, Decimal]]]:
    """Compute totals, Care+ add-ons, shipping/carrier cost, and smart Stripe vs Team routing."""
    routing_reasons: list[str] = []
    subtotal = Decimal("0.00")
    care_total = Decimal("0.00")
    total_weight = Decimal("0.00")

    resolved_lines: list[tuple[ShopItem, object, Decimal]] = []
    out_lines: list[ShopQuoteLineOut] = []

    req_qty_by_item: dict[uuid.UUID, int] = {}
    avail_by_item: dict[uuid.UUID, dict[uuid.UUID, int]] = {}
    physical_linked_ids: set[uuid.UUID] = set()

    logistics_cfg = await get_logistics_config(db)
    policy = logistics_cfg.checkout_policy

    for entry in payload.items:
        item = await resolve_shop_item(db, entry.shop_item_id)
        if item is None or (require_published and not item.is_published):
            raise HTTPException(
                status_code=404, detail=f"Product not available: {entry.shop_item_id}"
            )

        tier = entry.care_plus_tier or "none"
        care_unit = Decimal("0.00")
        if tier == "standard":
            if not item.care_plus_enabled or item.care_plus_price_aed is None:
                raise HTTPException(
                    status_code=400,
                    detail=f"Standard Care+ is not available for {item.display_name}",
                )
            care_unit = _q2(item.care_plus_price_aed)
        elif tier == "institutional":
            if not item.care_plus_institutional_enabled or item.care_plus_institutional_price_aed is None:
                raise HTTPException(
                    status_code=400,
                    detail=f"Institutional Care+ is not available for {item.display_name}",
                )
            care_unit = _q2(item.care_plus_institutional_price_aed)
            if policy.stripe_mode == "rules" and policy.require_team_for_institutional_care_plus:
                routing_reasons.append(f"Institutional Care+ selected for {item.display_name}")

        item_type = item.product_type or "item"
        if policy.stripe_mode == "rules":
            if (item.checkout_mode or "stripe_eligible") == "team_only":
                routing_reasons.append(f"{item.display_name} requires SpacePoint team confirmation")
            elif item_type not in policy.allowed_product_types:
                routing_reasons.append(
                    f"{item.display_name} ({item_type}) is configured for team order review"
                )

        wh_avail, total_stock = await compute_warehouse_availability(db, item)
        avail_by_item[item.id] = {w.warehouse_id: w.effective_sellable for w in wh_avail}
        req_qty_by_item[item.id] = req_qty_by_item.get(item.id, 0) + entry.quantity

        if policy.stripe_mode == "rules" and policy.require_team_for_preorders and total_stock < entry.quantity:
            routing_reasons.append(f"{item.display_name} is on pre-order")

        if (item.product_type == "kit" and item.kit_template_id is not None) or (
            item.product_type == "item" and item.item_id is not None
        ):
            physical_linked_ids.add(item.id)

        unit_price = _q2(item.price_aed)
        line_care_fee = _q2(care_unit * entry.quantity)
        line_sub = _q2(unit_price * entry.quantity)
        line_tot = _q2(line_sub + line_care_fee)
        item_weight = Decimal(str(item.weight_kg or 0))
        total_weight += item_weight * entry.quantity

        subtotal += line_sub
        care_total += line_care_fee
        resolved_lines.append((item, entry, line_care_fee))
        out_lines.append(
            ShopQuoteLineOut(
                shop_item_id=item.id,
                slug=item.slug,
                display_name=item.display_name,
                product_type=item.product_type or "item",
                checkout_mode=item.checkout_mode or "stripe_eligible",
                unit_price_aed=float(unit_price),
                care_plus_tier=tier,
                care_plus_fee_aed=float(line_care_fee),
                quantity=entry.quantity,
                line_total_aed=float(line_tot),
                weight_kg=float(_q2(item_weight * entry.quantity)),
                in_stock_total=total_stock,
            )
        )

    # Single-warehouse fulfillment eligibility across all physical linked lines
    all_wh_ids = sorted(
        {wid for m in avail_by_item.values() for wid in m.keys()}, key=str
    )
    single_warehouse_ids: list[uuid.UUID] = []
    if physical_linked_ids:
        for wid in all_wh_ids:
            if all(avail_by_item[sid].get(wid, 0) >= req_qty_by_item[sid] for sid in physical_linked_ids):
                single_warehouse_ids.append(wid)
        if policy.stripe_mode == "rules" and policy.require_team_for_split_warehouse and not single_warehouse_ids:
            routing_reasons.append(
                "No single warehouse holds all requested stock — routed to SpacePoint team"
            )
    else:
        single_warehouse_ids = list(all_wh_ids)

    raw_pickup_warehouses = await list_pickup_warehouses(db)
    all_lines_physically_linked = bool(req_qty_by_item) and len(physical_linked_ids) == len(
        req_qty_by_item
    )
    single_wh_set = set(single_warehouse_ids)
    eligible_pickup: list[ShopPickupWarehouseOut] = []
    for wh in raw_pickup_warehouses:
        ready = bool(all_lines_physically_linked and wh.id in single_wh_set)
        if ready or wh.pickup_allow_backorder:
            eligible_pickup.append(wh.model_copy(update={"all_items_ready": ready}))
    pickup_warehouses = sorted(
        eligible_pickup,
        key=lambda w: (not bool(w.all_items_ready), w.name.lower()),
    )
    has_single_warehouse_stock = bool(all_lines_physically_linked and len(single_warehouse_ids) > 0)
    eligible_delivery_option_ids: list[str] = []
    for opt in sorted(
        [o for o in logistics_cfg.delivery_options if o.is_active],
        key=lambda o: (o.sort_order, o.name.lower()),
    ):
        if opt.kind == "pickup" and not pickup_warehouses:
            continue
        if opt.require_in_stock_single_warehouse and not has_single_warehouse_stock:
            continue
        eligible_delivery_option_ids.append(opt.id)

    shipping_fee = Decimal("0.00")
    carrier_cost: Decimal | None = None

    if payload.delivery_method is not None:
        option = resolve_delivery_option(
            logistics_cfg, payload.delivery_method, active_only=require_published
        )
        if option is None:
            raise HTTPException(
                status_code=400,
                detail=f"Delivery option '{payload.delivery_method}' is not available",
            )
        if option.kind == "pickup":
            if payload.pickup_warehouse_id is not None:
                wh = await db.get(Warehouse, payload.pickup_warehouse_id)
                if wh is None or not wh.is_active or not wh.pickup_enabled:
                    raise HTTPException(
                        status_code=400, detail="Selected warehouse is not enabled for customer pickup"
                    )
            shipping_fee = Decimal("0.00")
            carrier_cost = Decimal("0.00")
        else:
            sim = simulate_shipping(
                logistics_cfg,
                order_subtotal_aed=_q2(subtotal + care_total),
                weight_kg=total_weight,
                delivery_option_id=option.id,
                is_remote=payload.is_remote_area,
            )
            shipping_fee = _q2(sim.customer_fee_aed)
            carrier_cost = (
                _q2(sim.lowest_provider_cost_aed)
                if sim.lowest_provider_cost_aed is not None
                else None
            )
        if policy.stripe_mode == "rules":
            if option.requires_team_quote:
                routing_reasons.append(f"{option.name} requires team quotation")
            elif option.kind == "international" and policy.require_team_for_international:
                routing_reasons.append("International shipping requires team freight quotation")

    grand_total = _q2(subtotal + care_total + shipping_fee)

    if policy.stripe_mode == "disabled":
        routing_reasons = [
            "Online card payments are currently disabled — our team will confirm your order"
        ]
    elif policy.stripe_mode == "all":
        routing_reasons = []
    elif (
        policy.stripe_mode == "rules"
        and policy.max_stripe_total_aed is not None
        and grand_total > _q2(policy.max_stripe_total_aed)
    ):
        routing_reasons.append(
            f"Order total exceeds AED {policy.max_stripe_total_aed:,.2f} online card limit"
        )

    # Deduplicate reasons cleanly preserving order
    dedup_reasons = list(dict.fromkeys(routing_reasons))
    channel = "team_request" if dedup_reasons else "stripe"

    quote_out = ShopCartQuoteResponse(
        checkout_channel=channel,
        routing_reasons=dedup_reasons,
        subtotal_aed=float(_q2(subtotal)),
        care_plus_total_aed=float(_q2(care_total)),
        shipping_fee_aed=float(_q2(shipping_fee)),
        carrier_cost_aed=float(_q2(carrier_cost)) if carrier_cost is not None else None,
        total_amount_aed=float(grand_total),
        total_weight_kg=float(_q2(total_weight)),
        single_warehouse_ids=single_warehouse_ids,
        eligible_delivery_option_ids=eligible_delivery_option_ids,
        pickup_warehouses=pickup_warehouses,
        lines=out_lines,
    )
    return quote_out, resolved_lines


async def _resolve_order_spine_links(
    db: AsyncSession,
    *,
    full_name: str,
    email: str,
    phone: str | None,
    organization_name: str | None = None,
    organization_id: uuid.UUID | None = None,
    client_trn: str | None = None,
    address_text: str | None = None,
) -> tuple[uuid.UUID | None, uuid.UUID | None]:
    clean_org = (organization_name or "").strip() or None
    contact, _ = await resolve_or_create_contact(
        db,
        full_name=full_name,
        phone=phone,
        email=email,
        contact_roles=["client"],
        lifecycle_stage="customer",
        role_event_source="shop_checkout",
        organization_name=clean_org,
        organization_id=organization_id,
    )
    await promote_contact_to_client(db, contact, source="shop_checkout")
    if client_trn and not contact.trn:
        contact.trn = client_trn.strip()
    if address_text and not contact.billing_address:
        contact.billing_address = address_text
    if contact.organization_id and client_trn:
        org = await db.get(Organization, contact.organization_id)
        if org is not None and not org.trn:
            org.trn = client_trn.strip()
    await db.flush()
    return contact.id, contact.organization_id


async def create_checkout_session(
    db: AsyncSession,
    payload: ShopCheckoutRequest,
) -> tuple[ShopOrder, str | None]:
    quote_req = ShopCartQuoteRequest(
        items=payload.items,
        delivery_method=payload.delivery_method,
        is_remote_area=payload.is_remote_area,
        pickup_warehouse_id=payload.pickup_warehouse_id,
    )
    quote, resolved_lines = await quote_cart(db, quote_req, require_published=True)

    if (
        payload.delivery_method
        and quote.eligible_delivery_option_ids
        and payload.delivery_method not in quote.eligible_delivery_option_ids
    ):
        logistics_cfg = await get_logistics_config(db)
        resolved_opt = resolve_delivery_option(
            logistics_cfg, payload.delivery_method, active_only=True
        )
        if resolved_opt and resolved_opt.id not in quote.eligible_delivery_option_ids:
            raise HTTPException(
                status_code=400,
                detail=f"{resolved_opt.name} is only available when all items are in stock at a single warehouse.",
            )

    reasons = list(quote.routing_reasons)
    if payload.force_team_request and "Requested direct team quotation" not in reasons:
        reasons.append("Requested direct team quotation")
    checkout_channel = "team_request" if (reasons or payload.force_team_request) else "stripe"

    addr = payload.shipping_address.model_dump()
    addr_line = ", ".join(
        p for p in [addr.get("street"), addr.get("city"), addr.get("emirate"), addr.get("country")] if p
    )
    contact_id, org_id = await _resolve_order_spine_links(
        db,
        full_name=payload.customer_name.strip(),
        email=payload.customer_email.strip().lower(),
        phone=(payload.customer_phone or "").strip() or None,
        organization_name=payload.organization_name,
        client_trn=payload.client_trn,
        address_text=addr_line or None,
    )

    is_team = checkout_channel == "team_request"
    order = ShopOrder(
        id=uuid.uuid4(),
        order_number=generate_order_number(),
        customer_name=payload.customer_name.strip(),
        customer_email=payload.customer_email.strip().lower(),
        customer_phone=(payload.customer_phone or "").strip() or None,
        shipping_address=addr,
        status="submitted" if is_team else "pending_payment",
        order_type="team_request" if is_team else "standard",
        checkout_channel=checkout_channel,
        routing_reason="; ".join(reasons) if reasons else None,
        delivery_method=payload.delivery_method,
        is_remote_area=payload.is_remote_area,
        pickup_warehouse_id=payload.pickup_warehouse_id,
        subtotal_aed=_q2(quote.subtotal_aed + quote.care_plus_total_aed),
        shipping_fee_aed=_q2(quote.shipping_fee_aed),
        carrier_cost_aed=_q2(quote.carrier_cost_aed) if quote.carrier_cost_aed is not None else None,
        total_weight_kg=_q2(quote.total_weight_kg),
        total_amount_aed=_q2(quote.total_amount_aed),
        currency="AED",
        contact_id=contact_id,
        organization_id=org_id,
        organization_name=(payload.organization_name or "").strip() or None,
        client_trn=(payload.client_trn or "").strip() or None,
        customer_notes=(payload.customer_notes or "").strip() or None,
    )
    db.add(order)
    await db.flush()

    for item, entry, line_care_fee in resolved_lines:
        db.add(
            ShopOrderItem(
                id=uuid.uuid4(),
                order_id=order.id,
                shop_item_id=item.id,
                item_name=item.display_name,
                product_type=item.product_type or "item",
                unit_price_aed=item.price_aed,
                quantity=entry.quantity,
                is_preorder=item.is_preorder_enabled,
                selected_options=dict(entry.selected_options or {}),
                care_plus_tier=entry.care_plus_tier if entry.care_plus_tier != "none" else None,
                care_plus_fee_aed=line_care_fee,
            )
        )

    checkout_url: str | None = None
    if is_team:
        ops_roles = [UserRole.operations, UserRole.coo]
        uids = (
            await db.execute(
                select(User.id).where(
                    User.status == "active",
                    or_(*[User.roles.any(r) for r in ops_roles]),
                )
            )
        ).scalars().all()
        for uid in uids:
            await create_notification(
                db,
                uid,
                title=f"New Shop Team Request {order.order_number}",
                body=f"{order.customer_name} submitted a cart requiring team review ({order.routing_reason or 'Team checkout'}).",
                type="shop_order",
                link="/operations/inventory/shop",
            )
    else:
        success_url = payload.success_url or f"{SHOP_SITE_URL}?success=1"
        cancel_url = payload.cancel_url or SHOP_SITE_URL
        if settings.STRIPE_SECRET_KEY:
            import stripe

            stripe.api_key = settings.STRIPE_SECRET_KEY
            stripe_lines = []
            for item, entry, line_care_fee in resolved_lines:
                stripe_lines.append(
                    {
                        "price_data": {
                            "currency": "aed",
                            "unit_amount": to_fils(item.price_aed),
                            "product_data": {"name": item.display_name},
                        },
                        "quantity": entry.quantity,
                    }
                )
                if line_care_fee > 0:
                    stripe_lines.append(
                        {
                            "price_data": {
                                "currency": "aed",
                                "unit_amount": to_fils(line_care_fee),
                                "product_data": {
                                    "name": f"SpacePoint Care+ ({entry.care_plus_tier}) — {item.display_name}"
                                },
                            },
                            "quantity": 1,
                        }
                    )
            if quote.shipping_fee_aed > 0:
                stripe_lines.append(
                    {
                        "price_data": {
                            "currency": "aed",
                            "unit_amount": to_fils(quote.shipping_fee_aed),
                            "product_data": {
                                "name": f"Shipping ({payload.delivery_method or 'standard'})"
                            },
                        },
                        "quantity": 1,
                    }
                )
            session = await stripe.checkout.Session.create_async(
                mode="payment",
                line_items=stripe_lines,
                success_url=success_url
                + ("&" if "?" in success_url else "?")
                + "session_id={CHECKOUT_SESSION_ID}",
                cancel_url=cancel_url,
                customer_email=order.customer_email,
                metadata={"shop_order_id": str(order.id), "order_number": order.order_number},
                idempotency_key=str(order.id),
            )
            order.stripe_checkout_session_id = session.id
            checkout_url = session.url
        else:
            logger.warning("STRIPE_SECRET_KEY is empty — issuing mock shop checkout session")
            order.stripe_checkout_session_id = f"mock_cs_{secrets.token_hex(8)}"
            checkout_url = _mock_checkout_url(order, success_url, order.stripe_checkout_session_id)

    await db.commit()
    await db.refresh(order)
    if is_team:
        await _send_shop_order_email(order, kind="team_request")
    return order, checkout_url


def _clean_labels(raw: list[str] | None) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in raw or []:
        lbl = str(item or "").strip()
        if not lbl:
            continue
        key = lbl.lower()
        if key not in seen:
            seen.add(key)
            out.append(lbl[:48])
    return out


def _append_label(existing: list[str] | None, label: str) -> list[str]:
    return _clean_labels([*(existing or []), label])


async def settle_checkout_session(
    db: AsyncSession, session_id: str, payment_intent_id: str | None = None
) -> ShopOrder | None:
    """Mark a pending order paid. Idempotent on replays."""
    order = (
        await db.execute(
            select(ShopOrder).where(ShopOrder.stripe_checkout_session_id == session_id)
        )
    ).scalars().first()
    if order is None:
        return None
    if order.status != "pending_payment":
        return order
    order.status = "paid"
    order.labels = _append_label(order.labels, "Paid")
    if payment_intent_id:
        order.stripe_payment_intent_id = payment_intent_id
    order.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(order)
    await _send_shop_order_email(order, kind="paid")
    return order


async def verify_checkout_session(db: AsyncSession, session_id: str) -> ShopOrder | None:
    """Verify a Stripe (or mock) checkout session on return and settle the order."""
    order = (
        await db.execute(
            select(ShopOrder).where(ShopOrder.stripe_checkout_session_id == session_id)
        )
    ).scalars().first()
    if order is None:
        return None
    if order.status != "pending_payment":
        return order

    if session_id.startswith("mock_cs_") and not settings.STRIPE_SECRET_KEY:
        return await settle_checkout_session(db, session_id)

    if settings.STRIPE_SECRET_KEY:
        import stripe

        stripe.api_key = settings.STRIPE_SECRET_KEY
        session = await stripe.checkout.Session.retrieve_async(session_id)
        payment_status = getattr(session, "payment_status", None) or (
            session.get("payment_status") if isinstance(session, dict) else None
        )
        session_status = getattr(session, "status", None) or (
            session.get("status") if isinstance(session, dict) else None
        )
        payment_intent = getattr(session, "payment_intent", None) or (
            session.get("payment_intent") if isinstance(session, dict) else None
        )
        if payment_status == "paid" or session_status == "complete":
            return await settle_checkout_session(
                db,
                session_id,
                str(payment_intent) if payment_intent else None,
            )
    return order


async def create_manual_order(
    db: AsyncSession,
    payload: ShopManualOrderCreateIn,
    *,
    actor_user_id: uuid.UUID,
) -> ShopOrder:
    """Log an off-platform or commercial B2B order directly in the Portal."""
    quote_req = ShopCartQuoteRequest(
        items=payload.items,
        delivery_method=payload.delivery_method,
        is_remote_area=payload.is_remote_area,
        pickup_warehouse_id=payload.pickup_warehouse_id,
    )
    quote, resolved_lines = await quote_cart(db, quote_req, require_published=False)

    shipping_fee = (
        _q2(payload.shipping_fee_aed)
        if payload.shipping_fee_aed is not None
        else _q2(quote.shipping_fee_aed)
    )
    subtotal_val = _q2(quote.subtotal_aed + quote.care_plus_total_aed)
    grand_total = _q2(subtotal_val + shipping_fee)

    addr = payload.shipping_address.model_dump()
    addr_line = ", ".join(
        p for p in [addr.get("street"), addr.get("city"), addr.get("emirate"), addr.get("country")] if p
    )

    if payload.contact_id is not None:
        c = await db.get(Contact, payload.contact_id)
        if c is None:
            raise HTTPException(status_code=404, detail="Selected contact not found")
        await promote_contact_to_client(
            db, c, source="manual_order", actor_user_id=actor_user_id
        )
        contact_id = c.id
        org_id = payload.organization_id or c.organization_id
    else:
        contact_id, org_id = await _resolve_order_spine_links(
            db,
            full_name=payload.customer_name.strip(),
            email=payload.customer_email.strip().lower(),
            phone=(payload.customer_phone or "").strip() or None,
            organization_name=payload.organization_name,
            organization_id=payload.organization_id,
            client_trn=payload.client_trn,
            address_text=addr_line or None,
        )

    order = ShopOrder(
        id=uuid.uuid4(),
        order_number=generate_order_number(),
        customer_name=payload.customer_name.strip(),
        customer_email=payload.customer_email.strip().lower(),
        customer_phone=(payload.customer_phone or "").strip() or None,
        shipping_address=addr,
        status=payload.status,
        order_type="manual",
        checkout_channel="manual",
        routing_reason="Manually logged order",
        delivery_method=payload.delivery_method,
        is_remote_area=payload.is_remote_area,
        pickup_warehouse_id=payload.pickup_warehouse_id,
        subtotal_aed=subtotal_val,
        shipping_fee_aed=shipping_fee,
        carrier_cost_aed=_q2(quote.carrier_cost_aed) if quote.carrier_cost_aed is not None else None,
        total_weight_kg=_q2(quote.total_weight_kg),
        total_amount_aed=grand_total,
        currency="AED",
        contact_id=contact_id,
        organization_id=org_id,
        organization_name=(payload.organization_name or "").strip() or None,
        client_trn=(payload.client_trn or "").strip() or None,
        customer_notes=(payload.customer_notes or "").strip() or None,
        labels=_clean_labels(payload.labels),
        created_by_user_id=actor_user_id,
    )
    db.add(order)
    await db.flush()

    for item, entry, line_care_fee in resolved_lines:
        db.add(
            ShopOrderItem(
                id=uuid.uuid4(),
                order_id=order.id,
                shop_item_id=item.id,
                item_name=item.display_name,
                product_type=item.product_type or "item",
                unit_price_aed=item.price_aed,
                quantity=entry.quantity,
                is_preorder=item.is_preorder_enabled,
                selected_options=dict(entry.selected_options or {}),
                care_plus_tier=entry.care_plus_tier if entry.care_plus_tier != "none" else None,
                care_plus_fee_aed=line_care_fee,
            )
        )

    await db.commit()
    await db.refresh(order)
    return order


async def update_order_status(
    db: AsyncSession,
    order: ShopOrder,
    *,
    new_status: str,
    notes: str | None,
    actor: User,
) -> ShopOrder:
    if new_status not in SHOP_ORDER_STATUSES:
        raise HTTPException(status_code=400, detail=f"Unknown status: {new_status}")

    roles = set(actor.role_values)
    is_manager = "admin" in roles or "operations" in roles or "coo" in roles
    if not is_manager and new_status != "delivered":
        raise HTTPException(
            status_code=403,
            detail="Storekeeper can only mark fulfilled orders as delivered",
        )
    if not is_manager and new_status == "delivered" and order.status not in ("fulfilled", "processed"):
        raise HTTPException(
            status_code=400,
            detail=f"Order must be fulfilled or processed before marking delivered (current: {order.status})",
        )

    order.status = new_status
    if notes and notes.strip():
        order.fulfillment_notes = notes.strip()
    order.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(order)
    return order


async def get_order_fulfillment_options(
    db: AsyncSession, order: ShopOrder
) -> ShopOrderFulfillmentOptionsOut:
    """Return live warehouse stock and eligible unbooked kits per line item."""
    warehouses = list(
        (
            await db.execute(
                select(Warehouse).where(Warehouse.is_active.is_(True)).order_by(Warehouse.name)
            )
        ).scalars().all()
    )
    wh_briefs = [FulfillmentWarehouseBrief(id=w.id, name=w.name) for w in warehouses]

    order_lines = list(
        (
            await db.execute(
                select(ShopOrderItem).where(ShopOrderItem.order_id == order.id)
            )
        ).scalars().all()
    )

    out_lines: list[FulfillmentLineOptionsOut] = []
    for ln in order_lines:
        filled_qty = sum(int(f.get("qty") or 0) for f in (ln.fulfillments or []))
        remaining = max(0, int(ln.quantity) - filled_qty)
        shop_item = await db.get(ShopItem, ln.shop_item_id)
        wh_stock: list[FulfillmentWarehouseStockOption] = []
        wh_kits: list[FulfillmentWarehouseKitOption] = []
        is_linked = False

        if shop_item is not None and shop_item.product_type == "kit" and shop_item.kit_template_id is not None:
            is_linked = True
            eligible = await get_eligible_kits_for_template(db, shop_item.kit_template_id)
            kits_by_wh: dict[uuid.UUID, list[FulfillmentKitOption]] = {}
            for k in eligible:
                kits_by_wh.setdefault(k.current_warehouse_id, []).append(
                    FulfillmentKitOption(id=k.id, label=k.label)
                )
            for w in warehouses:
                wh_kits.append(
                    FulfillmentWarehouseKitOption(
                        warehouse_id=w.id,
                        warehouse_name=w.name,
                        kits=kits_by_wh.get(w.id, []),
                    )
                )
        elif shop_item is not None and shop_item.item_id is not None:
            is_linked = True
            sl_rows = (
                await db.execute(
                    select(StockLevel.warehouse_id, StockLevel.qty).where(
                        StockLevel.item_id == shop_item.item_id
                    )
                )
            ).all()
            qty_by_wh = {wid: max(0, int(q or 0)) for wid, q in sl_rows}
            for w in warehouses:
                wh_stock.append(
                    FulfillmentWarehouseStockOption(
                        warehouse_id=w.id,
                        warehouse_name=w.name,
                        available_qty=qty_by_wh.get(w.id, 0),
                    )
                )

        out_lines.append(
            FulfillmentLineOptionsOut(
                order_item_id=ln.id,
                shop_item_id=ln.shop_item_id,
                item_name=ln.item_name,
                product_type=ln.product_type or "item",
                quantity=int(ln.quantity),
                filled_qty=filled_qty,
                remaining_qty=remaining,
                is_linked=is_linked,
                warehouse_stock=wh_stock,
                warehouse_kits=wh_kits,
            )
        )

    return ShopOrderFulfillmentOptionsOut(
        order_id=order.id,
        order_number=order.order_number,
        warehouses=wh_briefs,
        lines=out_lines,
    )


async def fulfill_order(
    db: AsyncSession,
    order: ShopOrder,
    *,
    warehouse_id: uuid.UUID | None,
    notes: str | None,
    actor_user_id: uuid.UUID,
    kit_ids: list[uuid.UUID] | None = None,
    lines_payload: list[ShopOrderFulfillLineIn] | None = None,
    actor: User | None = None,
) -> ShopOrder:
    """Fulfill an order either via per-item split allocations or legacy single-warehouse flow."""
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()
    actor_name, actor_role = _actor_identity(actor) if actor is not None else ("Staff", "staff")

    if lines_payload:
        if order.status in ("cancelled", "failed", "expired"):
            raise HTTPException(
                status_code=400,
                detail=f"Cannot record fulfillment on a {order.status} order",
            )

        order_lines = list(
            (
                await db.execute(
                    select(ShopOrderItem).where(ShopOrderItem.order_id == order.id)
                )
            ).scalars().all()
        )
        lines_by_id = {ln.id: ln for ln in order_lines}
        used_kit_ids: set[uuid.UUID] = set()
        last_wh_id: uuid.UUID | None = None

        for ln_in in lines_payload:
            line = lines_by_id.get(ln_in.order_item_id)
            if line is None:
                raise HTTPException(
                    status_code=404,
                    detail=f"Order line {ln_in.order_item_id} not found on this order",
                )
            existing_fulfillments = list(line.fulfillments or [])
            already_filled = sum(int(f.get("qty") or 0) for f in existing_fulfillments)
            incoming_total = sum(int(a.qty) for a in ln_in.allocations)
            if already_filled + incoming_total > int(line.quantity):
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"Cannot fulfill {incoming_total} more of '{line.item_name}' "
                        f"(already filled {already_filled} of {line.quantity})"
                    ),
                )

            shop_item = await db.get(ShopItem, line.shop_item_id)
            new_entries: list[dict] = []
            assigned_ids = list(line.assigned_kit_ids or [])

            for alloc in ln_in.allocations:
                entry_id = str(uuid.uuid4())
                note_clean = (alloc.note or "").strip() or None

                if alloc.source_type == "warehouse":
                    if alloc.warehouse_id is None:
                        raise HTTPException(
                            status_code=400,
                            detail=f"Select a warehouse for '{line.item_name}'",
                        )
                    wh = await db.get(Warehouse, alloc.warehouse_id)
                    if wh is None:
                        raise HTTPException(status_code=404, detail="Selected warehouse not found")
                    last_wh_id = wh.id

                    picked_kit_ids: list[str] = []
                    picked_kit_labels: list[str] = []

                    if (
                        shop_item is not None
                        and shop_item.product_type == "kit"
                        and shop_item.kit_template_id is not None
                    ):
                        eligible = await get_eligible_kits_for_template(
                            db, shop_item.kit_template_id, warehouse_id=wh.id
                        )
                        eligible = [k for k in eligible if k.id not in used_kit_ids]
                        eligible_map = {k.id: k for k in eligible}

                        if alloc.kit_ids:
                            if len(alloc.kit_ids) != alloc.qty:
                                raise HTTPException(
                                    status_code=400,
                                    detail=(
                                        f"Select exactly {alloc.qty} kit(s) for '{line.item_name}' "
                                        f"in {wh.name}"
                                    ),
                                )
                            picked: list[Kit] = []
                            for kid in alloc.kit_ids:
                                if kid not in eligible_map or kid in used_kit_ids:
                                    raise HTTPException(
                                        status_code=409,
                                        detail=f"Selected kit is not available in {wh.name}",
                                    )
                                used_kit_ids.add(kid)
                                picked.append(eligible_map[kid])
                        else:
                            if len(eligible) < alloc.qty:
                                raise HTTPException(
                                    status_code=409,
                                    detail=(
                                        f"Only {len(eligible)} complete unbooked kit(s) available for "
                                        f"'{shop_item.display_name}' in {wh.name} (requested {alloc.qty})"
                                    ),
                                )
                            picked = eligible[: alloc.qty]
                            for k in picked:
                                used_kit_ids.add(k.id)

                        from app.services.inventory.coverage import ensure_coverage_for_sold_kit

                        for k in picked:
                            k.status = "sold"
                            k.sold_to_contact_id = order.contact_id
                            k.sold_order_id = order.id
                            k.sold_at = now
                            k.current_holder_user_id = None
                            db.add(
                                Movement(
                                    id=uuid.uuid4(),
                                    kit_id=k.id,
                                    qty=None,
                                    from_warehouse_id=k.current_warehouse_id,
                                    from_location_id=k.current_location_id,
                                    reason="sold",
                                    note=f"Shop order {order.order_number}",
                                    created_by=actor_user_id,
                                )
                            )
                            await ensure_coverage_for_sold_kit(
                                db, kit=k, order=order, order_line=line
                            )
                            picked_kit_ids.append(str(k.id))
                            picked_kit_labels.append(k.label)
                            if str(k.id) not in assigned_ids:
                                assigned_ids.append(str(k.id))

                    elif shop_item is not None and shop_item.item_id is not None:
                        level = (
                            await db.execute(
                                select(StockLevel).where(
                                    StockLevel.item_id == shop_item.item_id,
                                    StockLevel.warehouse_id == wh.id,
                                )
                            )
                        ).scalars().first()
                        available = int(level.qty or 0) if level is not None else 0
                        if available < alloc.qty:
                            raise HTTPException(
                                status_code=409,
                                detail=(
                                    f"Only {available} unit(s) of '{shop_item.display_name}' "
                                    f"available in {wh.name} (requested {alloc.qty})"
                                ),
                            )
                        level.qty = available - alloc.qty
                        db.add(
                            Movement(
                                id=uuid.uuid4(),
                                item_id=shop_item.item_id,
                                qty=alloc.qty,
                                from_warehouse_id=wh.id,
                                from_location_id=wh.location_id,
                                reason="sold",
                                note=f"Shop order {order.order_number}",
                                created_by=actor_user_id,
                            )
                        )
                        if (
                            (line.care_plus_tier and line.care_plus_tier != "none")
                            or shop_item.care_plus_enabled
                            or shop_item.care_plus_institutional_enabled
                        ):
                            from app.services.inventory.coverage import (
                                ensure_coverage_for_fulfilled_units,
                            )

                            await ensure_coverage_for_fulfilled_units(
                                db,
                                order=order,
                                order_line=line,
                                qty=int(alloc.qty),
                            )

                    new_entries.append(
                        {
                            "id": entry_id,
                            "source_type": "warehouse",
                            "warehouse_id": str(wh.id),
                            "warehouse_name": wh.name,
                            "qty": int(alloc.qty),
                            "kit_ids": picked_kit_ids,
                            "kit_labels": picked_kit_labels,
                            "note": note_clean,
                            "fulfilled_by_user_id": str(actor_user_id),
                            "fulfilled_by_name": actor_name,
                            "fulfilled_by_role": actor_role,
                            "fulfilled_at": now_iso,
                        }
                    )
                else:
                    # Direct / external fill — no warehouse stock deduction
                    clean_manual_labels = [
                        str(lbl).strip() for lbl in (alloc.manual_kit_labels or []) if str(lbl).strip()
                    ]
                    if (
                        (line.care_plus_tier and line.care_plus_tier != "none")
                        or (
                            shop_item is not None
                            and (
                                shop_item.product_type == "kit"
                                or shop_item.care_plus_enabled
                                or shop_item.care_plus_institutional_enabled
                            )
                        )
                    ):
                        from app.services.inventory.coverage import (
                            ensure_coverage_for_fulfilled_units,
                        )

                        await ensure_coverage_for_fulfilled_units(
                            db,
                            order=order,
                            order_line=line,
                            qty=int(alloc.qty),
                            serial_labels=clean_manual_labels,
                        )
                    new_entries.append(
                        {
                            "id": entry_id,
                            "source_type": "direct",
                            "warehouse_id": None,
                            "warehouse_name": None,
                            "qty": int(alloc.qty),
                            "kit_ids": [],
                            "kit_labels": clean_manual_labels,
                            "note": note_clean,
                            "fulfilled_by_user_id": str(actor_user_id),
                            "fulfilled_by_name": actor_name,
                            "fulfilled_by_role": actor_role,
                            "fulfilled_at": now_iso,
                        }
                    )

            line.assigned_kit_ids = assigned_ids
            line.fulfillments = [*existing_fulfillments, *new_entries]

        # Recompute whether every line on the order is now completely filled
        all_filled = all(
            sum(int(f.get("qty") or 0) for f in (ln.fulfillments or [])) >= int(ln.quantity)
            for ln in order_lines
        )
        if last_wh_id is not None:
            order.fulfilled_warehouse_id = last_wh_id
        if notes and notes.strip():
            order.fulfillment_notes = notes.strip()
        if all_filled:
            order.labels = _append_label(order.labels, "Filled")
            order.fulfilled_at = now
            if order.status in ("submitted", "under_review", "paid", "processed"):
                order.status = "fulfilled"
        elif order.status in ("submitted", "under_review"):
            order.status = "processed"
        order.updated_at = now

        await db.commit()
        await db.refresh(order)
        return order

    # Legacy whole-order fulfillment path
    if order.status not in ("paid", "processed"):
        raise HTTPException(
            status_code=400,
            detail=f"Only paid or processed orders can be fulfilled (status: {order.status})",
        )

    lines = (
        await db.execute(select(ShopOrderItem).where(ShopOrderItem.order_id == order.id))
    ).scalars().all()
    requested_kit_pool = list(kit_ids or [])

    if warehouse_id is not None:
        wh = await db.get(Warehouse, warehouse_id)
        if wh is None:
            raise HTTPException(status_code=404, detail="Selected warehouse not found")

        for line in lines:
            shop_item = await db.get(ShopItem, line.shop_item_id)
            if shop_item is None:
                continue

            if shop_item.product_type == "kit" and shop_item.kit_template_id is not None:
                eligible = await get_eligible_kits_for_template(
                    db, shop_item.kit_template_id, warehouse_id=warehouse_id
                )
                eligible_map = {k.id: k for k in eligible}

                picked = []
                if requested_kit_pool:
                    remaining_pool: list[uuid.UUID] = []
                    for kid in requested_kit_pool:
                        if len(picked) < line.quantity and kid in eligible_map:
                            picked.append(eligible_map[kid])
                        else:
                            remaining_pool.append(kid)
                    requested_kit_pool = remaining_pool
                    if len(picked) < line.quantity:
                        raise HTTPException(
                            status_code=409,
                            detail=(
                                f"Selected kits do not match {line.quantity} eligible complete unbooked "
                                f"kits of '{shop_item.display_name}' in warehouse {wh.name}"
                            ),
                        )
                else:
                    if len(eligible) < line.quantity:
                        raise HTTPException(
                            status_code=409,
                            detail=(
                                f"Only {len(eligible)} complete unbooked kit(s) available for "
                                f"'{shop_item.display_name}' in warehouse {wh.name} (need {line.quantity})"
                            ),
                        )
                    picked = eligible[: line.quantity]

                for k in picked:
                    k.status = "sold"
                    k.sold_to_contact_id = order.contact_id
                    k.sold_order_id = order.id
                    k.sold_at = now
                    k.current_holder_user_id = None
                    db.add(
                        Movement(
                            id=uuid.uuid4(),
                            kit_id=k.id,
                            qty=None,
                            from_warehouse_id=k.current_warehouse_id,
                            from_location_id=k.current_location_id,
                            reason="sold",
                            note=f"Shop order {order.order_number}",
                            created_by=actor_user_id,
                        )
                    )
                    from app.services.inventory.coverage import ensure_coverage_for_sold_kit

                    await ensure_coverage_for_sold_kit(db, kit=k, order=order, order_line=line)
                line.assigned_kit_ids = [str(k.id) for k in picked]
                line.fulfillments = [
                    *(line.fulfillments or []),
                    {
                        "id": str(uuid.uuid4()),
                        "source_type": "warehouse",
                        "warehouse_id": str(wh.id),
                        "warehouse_name": wh.name,
                        "qty": int(line.quantity),
                        "kit_ids": [str(k.id) for k in picked],
                        "kit_labels": [k.label for k in picked],
                        "note": (notes or "").strip() or None,
                        "fulfilled_by_user_id": str(actor_user_id),
                        "fulfilled_by_name": actor_name,
                        "fulfilled_by_role": actor_role,
                        "fulfilled_at": now_iso,
                    },
                ]

            elif shop_item.item_id is not None:
                level = (
                    await db.execute(
                        select(StockLevel).where(
                            StockLevel.item_id == shop_item.item_id,
                            StockLevel.warehouse_id == warehouse_id,
                        )
                    )
                ).scalars().first()
                available = level.qty if level is not None else 0
                take = min(available, line.quantity)
                if take <= 0:
                    continue
                level.qty = available - take
                db.add(
                    Movement(
                        id=uuid.uuid4(),
                        item_id=shop_item.item_id,
                        qty=take,
                        from_warehouse_id=warehouse_id,
                        from_location_id=wh.location_id,
                        reason="sold",
                        note=f"Shop order {order.order_number}",
                        created_by=actor_user_id,
                    )
                )
                if (
                    (line.care_plus_tier and line.care_plus_tier != "none")
                    or shop_item.care_plus_enabled
                    or shop_item.care_plus_institutional_enabled
                ):
                    from app.services.inventory.coverage import (
                        ensure_coverage_for_fulfilled_units,
                    )

                    await ensure_coverage_for_fulfilled_units(
                        db,
                        order=order,
                        order_line=line,
                        qty=int(take),
                    )
                line.fulfillments = [
                    *(line.fulfillments or []),
                    {
                        "id": str(uuid.uuid4()),
                        "source_type": "warehouse",
                        "warehouse_id": str(wh.id),
                        "warehouse_name": wh.name,
                        "qty": int(take),
                        "kit_ids": [],
                        "kit_labels": [],
                        "note": (notes or "").strip() or None,
                        "fulfilled_by_user_id": str(actor_user_id),
                        "fulfilled_by_name": actor_name,
                        "fulfilled_by_role": actor_role,
                        "fulfilled_at": now_iso,
                    },
                ]

    order.status = "fulfilled"
    order.labels = _append_label(order.labels, "Filled")
    order.fulfilled_warehouse_id = warehouse_id
    order.fulfillment_notes = (notes or "").strip() or None
    order.fulfilled_at = now
    order.updated_at = now

    await db.commit()
    await db.refresh(order)
    return order


async def undo_order_fulfillment(
    db: AsyncSession,
    order: ShopOrder,
    *,
    fulfillment_id: str,
    actor: User,
) -> ShopOrder:
    """Undo a single recorded fulfillment allocation and restore warehouse stock / kits."""
    order_lines = list(
        (
            await db.execute(
                select(ShopOrderItem).where(ShopOrderItem.order_id == order.id)
            )
        ).scalars().all()
    )
    target_line: ShopOrderItem | None = None
    target_entry: dict | None = None
    for ln in order_lines:
        for f in ln.fulfillments or []:
            if str(f.get("id")) == fulfillment_id:
                target_line = ln
                target_entry = f
                break
        if target_line is not None:
            break

    if target_line is None or target_entry is None:
        raise HTTPException(status_code=404, detail="Fulfillment record not found")

    roles = set(actor.role_values or [])
    is_manager = bool(roles & {"admin", "coo", "operations"})
    if str(target_entry.get("fulfilled_by_user_id") or "") != str(actor.id) and not is_manager:
        raise HTTPException(
            status_code=403,
            detail="You can only undo fulfillment records you created",
        )

    shop_item = await db.get(ShopItem, target_line.shop_item_id)
    if target_entry.get("source_type") == "warehouse":
        kit_id_strs = list(target_entry.get("kit_ids") or [])
        if kit_id_strs:
            for kid_str in kit_id_strs:
                try:
                    kid = uuid.UUID(str(kid_str))
                except ValueError:
                    continue
                k = await db.get(Kit, kid)
                if k is not None and k.sold_order_id == order.id:
                    k.status = "working"
                    k.sold_to_contact_id = None
                    k.sold_order_id = None
                    k.sold_at = None
                    db.add(
                        Movement(
                            id=uuid.uuid4(),
                            kit_id=k.id,
                            qty=None,
                            to_warehouse_id=k.current_warehouse_id,
                            to_location_id=k.current_location_id,
                            reason="return",
                            note=f"Undo fulfillment on shop order {order.order_number}",
                            created_by=actor.id,
                        )
                    )
            removed_set = set(kit_id_strs)
            target_line.assigned_kit_ids = [
                kid for kid in (target_line.assigned_kit_ids or []) if str(kid) not in removed_set
            ]
        elif shop_item is not None and shop_item.item_id is not None and target_entry.get("warehouse_id"):
            wh_uuid = uuid.UUID(str(target_entry["warehouse_id"]))
            wh = await db.get(Warehouse, wh_uuid)
            qty_back = int(target_entry.get("qty") or 0)
            if qty_back > 0 and wh is not None:
                level = (
                    await db.execute(
                        select(StockLevel).where(
                            StockLevel.item_id == shop_item.item_id,
                            StockLevel.warehouse_id == wh_uuid,
                        )
                    )
                ).scalars().first()
                if level is None:
                    level = StockLevel(
                        id=uuid.uuid4(),
                        item_id=shop_item.item_id,
                        warehouse_id=wh_uuid,
                        location_id=wh.location_id,
                        qty=qty_back,
                    )
                    db.add(level)
                else:
                    level.qty = int(level.qty or 0) + qty_back
                db.add(
                    Movement(
                        id=uuid.uuid4(),
                        item_id=shop_item.item_id,
                        qty=qty_back,
                        to_warehouse_id=wh_uuid,
                        to_location_id=wh.location_id,
                        reason="return",
                        note=f"Undo fulfillment on shop order {order.order_number}",
                        created_by=actor.id,
                    )
                )

    target_line.fulfillments = [
        f for f in (target_line.fulfillments or []) if str(f.get("id")) != fulfillment_id
    ]

    all_filled = all(
        sum(int(f.get("qty") or 0) for f in (ln.fulfillments or [])) >= int(ln.quantity)
        for ln in order_lines
    )
    if not all_filled:
        order.labels = [l for l in (order.labels or []) if l.lower() != "filled"]
        if order.status == "fulfilled":
            order.status = "processed"
    order.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(order)
    return order


async def upload_shop_order_attachment(
    db: AsyncSession,
    order: ShopOrder,
    *,
    label: str,
    filename: str,
    data: bytes,
    content_type: str | None,
    actor: User,
) -> ShopOrder:
    ctype = (content_type or "application/octet-stream").lower().split(";")[0].strip()
    if ctype not in ORDER_ATTACHMENT_ALLOWED_TYPES:
        raise HTTPException(
            status_code=400,
            detail="Allowed file types: PDF, PNG, JPG, WEBP, DOCX, XLSX, CSV, TXT",
        )
    if len(data) == 0 or len(data) > ORDER_ATTACHMENT_MAX_BYTES:
        raise HTTPException(status_code=400, detail="File must be between 1 byte and 10 MB")

    safe_name = (filename or "file").replace("/", "_").replace("\\", "_").strip() or "file"
    path = f"shop-orders/{order.id}/{uuid.uuid4().hex}_{safe_name}"
    await storage.upload_file(ORDER_ATTACHMENT_BUCKET, path, data, content_type=ctype)

    uploader_name, uploader_role = _actor_identity(actor)
    entry = {
        "id": str(uuid.uuid4()),
        "label": (label or "").strip()[:80] or "Order File",
        "filename": safe_name[:180],
        "content_type": ctype,
        "size_bytes": len(data),
        "bucket": ORDER_ATTACHMENT_BUCKET,
        "path": path,
        "uploaded_by_user_id": str(actor.id),
        "uploaded_by_name": uploader_name,
        "uploaded_by_role": uploader_role,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    order.attachments = [*(order.attachments or []), entry]
    order.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(order)
    return order


async def delete_shop_order_attachment(
    db: AsyncSession,
    order: ShopOrder,
    *,
    attachment_id: str,
    actor: User,
) -> ShopOrder:
    atts = list(order.attachments or [])
    target = next((a for a in atts if str(a.get("id")) == attachment_id), None)
    if target is None:
        raise HTTPException(status_code=404, detail="Attachment not found")

    roles = set(actor.role_values or [])
    is_manager = bool(roles & {"admin", "coo", "operations"})
    if str(target.get("uploaded_by_user_id") or "") != str(actor.id) and not is_manager:
        raise HTTPException(status_code=403, detail="You can only delete files you uploaded")

    if target.get("bucket") and target.get("path"):
        try:
            await storage.delete_file(target["bucket"], target["path"])
        except Exception as exc:
            logger.warning("Could not delete order attachment from storage: %s", exc)

    order.attachments = [a for a in atts if str(a.get("id")) != attachment_id]
    order.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(order)
    return order


async def create_commercial_doc_for_order(
    db: AsyncSession,
    order: ShopOrder,
    *,
    doc_type: str,
    payment_method: str | None,
    payment_reference: str | None,
    notes: str | None,
    actor_user_id: uuid.UUID,
):
    """Bridge a ShopOrder directly into the M3 Branded Commercial PDF engine."""
    lines_payload = []
    for ln in order.items or []:
        desc_parts = []
        if ln.selected_options:
            desc_parts.append(
                ", ".join(f"{k}: {v}" for k, v in ln.selected_options.items())
            )
        if ln.assigned_kit_ids:
            kit_rows = (
                await db.execute(
                    select(Kit.label).where(
                        Kit.id.in_([uuid.UUID(kid) for kid in ln.assigned_kit_ids])
                    )
                )
            ).scalars().all()
            if kit_rows:
                desc_parts.append("Serials: " + ", ".join(kit_rows))
        lines_payload.append(
            {
                "title": ln.item_name,
                "description": " | ".join(desc_parts) if desc_parts else None,
                "quantity": Decimal(ln.quantity),
                "unit_price_aed": Decimal(str(ln.unit_price_aed)),
                "discount_aed": Decimal("0"),
                "vat_rate_pct": Decimal("5"),
            }
        )
        if ln.care_plus_fee_aed and float(ln.care_plus_fee_aed) > 0:
            lines_payload.append(
                {
                    "title": f"SpacePoint Care+ ({ln.care_plus_tier or 'standard'}) — {ln.item_name}",
                    "description": "Hardware protection coverage",
                    "quantity": Decimal("1"),
                    "unit_price_aed": Decimal(str(ln.care_plus_fee_aed)),
                    "discount_aed": Decimal("0"),
                    "vat_rate_pct": Decimal("5"),
                }
            )
    if order.shipping_fee_aed and float(order.shipping_fee_aed) > 0:
        lines_payload.append(
            {
                "title": f"Delivery & Handling ({order.delivery_method or 'standard'})",
                "description": "Remote UAE" if order.is_remote_area else None,
                "quantity": Decimal("1"),
                "unit_price_aed": Decimal(str(order.shipping_fee_aed)),
                "discount_aed": Decimal("0"),
                "vat_rate_pct": Decimal("5"),
            }
        )

    addr = order.shipping_address or {}
    addr_str = ", ".join(
        str(addr.get(k)) for k in ("street", "city", "emirate", "country") if addr.get(k)
    ) or None

    return await create_commercial_document(
        db,
        actor_user_id=actor_user_id,
        data={
            "doc_type": doc_type,
            "status": "paid" if doc_type == "receipt" else "issued",
            "title": f"Shop Order {order.order_number}",
            "contact_id": order.contact_id,
            "organization_id": order.organization_id,
            "shop_order_id": order.id,
            "client_name": order.customer_name,
            "client_organization_name": order.organization_name,
            "client_trn": order.client_trn,
            "client_email": order.customer_email,
            "client_phone": order.customer_phone,
            "client_address": addr_str,
            "payment_method": payment_method,
            "payment_reference": payment_reference,
            "notes": (notes or "").strip() or f"Generated from shop order {order.order_number}",
            "lines": lines_payload,
        },
    )


async def list_shop_movements(db: AsyncSession, *, limit: int = 100) -> list[ShopMovementOut]:
    rows = (
        await db.execute(
            select(Movement)
            .where(Movement.reason == "sold")
            .order_by(Movement.created_at.desc())
            .limit(max(1, min(limit, 300)))
        )
    ).scalars().all()
    if not rows:
        return []

    item_ids = {m.item_id for m in rows if m.item_id}
    kit_ids = {m.kit_id for m in rows if m.kit_id}
    wh_ids = {m.from_warehouse_id for m in rows if m.from_warehouse_id}
    user_ids = {m.created_by for m in rows if m.created_by}

    items_map = (
        dict((await db.execute(select(Item.id, Item.name).where(Item.id.in_(item_ids)))).all())
        if item_ids
        else {}
    )
    kits_map = (
        dict((await db.execute(select(Kit.id, Kit.label).where(Kit.id.in_(kit_ids)))).all())
        if kit_ids
        else {}
    )
    wh_map = (
        dict((await db.execute(select(Warehouse.id, Warehouse.name).where(Warehouse.id.in_(wh_ids)))).all())
        if wh_ids
        else {}
    )
    user_map = (
        dict((await db.execute(select(User.id, User.full_name).where(User.id.in_(user_ids)))).all())
        if user_ids
        else {}
    )

    return [
        ShopMovementOut(
            id=m.id,
            created_at=m.created_at,
            item_id=m.item_id,
            item_name=items_map.get(m.item_id) if m.item_id else None,
            kit_id=m.kit_id,
            kit_label=kits_map.get(m.kit_id) if m.kit_id else None,
            qty=m.qty,
            from_warehouse_id=m.from_warehouse_id,
            from_warehouse_name=wh_map.get(m.from_warehouse_id) if m.from_warehouse_id else None,
            note=m.note,
            created_by_name=user_map.get(m.created_by) if m.created_by else None,
        )
        for m in rows
    ]
