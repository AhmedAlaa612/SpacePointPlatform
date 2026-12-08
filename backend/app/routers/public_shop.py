"""Public Ground Station & Shop 2.0 endpoints — no auth required."""

import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.session import get_db
from app.models.inventory.shop_item import ShopItem
from app.models.website_config import WebsiteConfig
from app.schemas.shop import (
    ShopCartQuoteRequest,
    ShopCartQuoteResponse,
    ShopCheckoutRequest,
    ShopCheckoutResponse,
    ShopItemPublicResponse,
    ShopPickupWarehouseOut,
    ShopPublicConfigOut,
)
from app.services.shop_service import (
    create_checkout_session,
    get_public_shop_config,
    list_pickup_warehouses,
    quote_cart,
    settle_checkout_session,
    to_public_response,
    verify_checkout_session,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/public/shop", tags=["public-shop"])


async def _is_store_frozen(db: AsyncSession) -> bool:
    try:
        cfg = (await db.execute(select(WebsiteConfig).where(WebsiteConfig.id == 1))).scalars().first()
    except Exception:
        return False
    return cfg is not None and cfg.store_visible is False


@router.get("/products", response_model=list[ShopItemPublicResponse])
async def list_public_products(
    category: str | None = None,
    product_type: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    if await _is_store_frozen(db):
        return []
    try:
        stmt = (
            select(ShopItem)
            .where(ShopItem.is_published.is_(True))
            .order_by(ShopItem.display_order, ShopItem.display_name)
        )
        if category:
            stmt = stmt.where(ShopItem.category == category)
        if product_type:
            stmt = stmt.where(ShopItem.product_type == product_type)
        rows = (await db.execute(stmt)).scalars().all()
    except Exception:
        return []
    return [await to_public_response(db, row) for row in rows]


@router.get("/products/{slug}", response_model=ShopItemPublicResponse)
async def get_public_product(slug: str, db: AsyncSession = Depends(get_db)):
    if await _is_store_frozen(db):
        raise HTTPException(status_code=403, detail="Store is currently offline")
    row = (
        await db.execute(
            select(ShopItem).where(ShopItem.slug == slug, ShopItem.is_published.is_(True))
        )
    ).scalars().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Product not found")
    return await to_public_response(db, row)


@router.get("/config", response_model=ShopPublicConfigOut)
async def get_public_shop_config_route(db: AsyncSession = Depends(get_db)):
    frozen = await _is_store_frozen(db)
    return await get_public_shop_config(db, store_visible=not frozen)


@router.get("/pickup-warehouses", response_model=list[ShopPickupWarehouseOut])
async def get_public_pickup_warehouses(db: AsyncSession = Depends(get_db)):
    if await _is_store_frozen(db):
        return []
    return await list_pickup_warehouses(db)


@router.post("/quote-cart", response_model=ShopCartQuoteResponse)
async def quote_shop_cart(body: ShopCartQuoteRequest, db: AsyncSession = Depends(get_db)):
    if await _is_store_frozen(db):
        raise HTTPException(status_code=403, detail="Store is currently offline")
    quote, _ = await quote_cart(db, body, require_published=True)
    return quote


@router.post("/checkout", response_model=ShopCheckoutResponse)
async def start_shop_checkout(body: ShopCheckoutRequest, db: AsyncSession = Depends(get_db)):
    if await _is_store_frozen(db):
        raise HTTPException(status_code=403, detail="Store is currently offline")
    order, checkout_url = await create_checkout_session(db, body)
    reasons = [r.strip() for r in (order.routing_reason or "").split(";") if r.strip()]
    return ShopCheckoutResponse(
        order_id=order.id,
        order_number=order.order_number,
        checkout_channel=order.checkout_channel or "stripe",
        status=order.status,
        routing_reasons=reasons,
        checkout_url=checkout_url,
    )


@router.post("/checkout/verify")
async def verify_shop_checkout(request: Request, db: AsyncSession = Depends(get_db)):
    try:
        data = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Expected JSON body with session_id")
    session_id = str((data or {}).get("session_id") or "").strip()
    if not session_id:
        raise HTTPException(status_code=400, detail="session_id is required")
    order = await verify_checkout_session(db, session_id)
    if order is None:
        raise HTTPException(status_code=404, detail="Order not found for session")
    return {"order_number": order.order_number, "status": order.status}


@router.post("/webhook")
async def shop_webhook(request: Request, db: AsyncSession = Depends(get_db)):
    payload = await request.body()
    if settings.STRIPE_WEBHOOK_SECRET:
        import stripe

        sig_header = request.headers.get("stripe-signature", "")
        try:
            event = stripe.Webhook.construct_event(payload, sig_header, settings.STRIPE_WEBHOOK_SECRET)
        except stripe.SignatureVerificationError:
            raise HTTPException(status_code=400, detail="Invalid webhook signature")
        if event["type"] != "checkout.session.completed":
            return {"received": True}
        session_obj = event["data"]["object"]
        order = await settle_checkout_session(
            db, session_obj["id"], session_obj.get("payment_intent")
        )
        if order is None:
            logger.warning("Shop webhook for unknown session %s", session_obj.get("id"))
            return {"received": True}
        return {"received": True, "order_number": order.order_number, "status": order.status}

    try:
        data = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Expected JSON body with session_id")
    session_id = (data or {}).get("session_id", "")
    if not session_id:
        raise HTTPException(status_code=400, detail="Expected JSON body with session_id")
    order = await settle_checkout_session(db, session_id)
    if order is None:
        raise HTTPException(status_code=404, detail="Unknown checkout session")
    return {"received": True, "order_number": order.order_number, "status": order.status}
