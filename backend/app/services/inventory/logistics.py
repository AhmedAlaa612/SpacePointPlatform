"""Generalized Shop Delivery Options, Delivery Providers, Checkout Policy & Pickup service."""

from __future__ import annotations

import json
import math
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.location import Location
from app.models.inventory.warehouse import Warehouse
from app.models.website_config import WebsiteConfig
from app.schemas.inventory.logistics import (
    DeliveryOptionConfig,
    DeliveryProviderConfig,
    LogisticsSimulateOut,
    PickupWarehouseSummary,
    ProviderRateQuote,
    ShopLogisticsConfig,
    ShopLogisticsSettingsOut,
)
from app.services.settings import get_portal_setting, set_portal_setting

SETTING_LOGISTICS_CONFIG = "shop_logistics_config"

LEGACY_OPTION_ALIASES: dict[str, str] = {
    "ndd": "standard",
    "sdd": "same_day",
}


def _q2(val: Decimal | float | int | str) -> Decimal:
    return Decimal(str(val or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


async def _get_or_seed_website_config(db: AsyncSession) -> WebsiteConfig:
    row = (await db.execute(select(WebsiteConfig).where(WebsiteConfig.id == 1))).scalars().first()
    if row is None:
        row = WebsiteConfig(id=1)
        db.add(row)
        await db.commit()
        await db.refresh(row)
    return row


async def get_logistics_config(db: AsyncSession) -> ShopLogisticsConfig:
    raw = await get_portal_setting(db, SETTING_LOGISTICS_CONFIG, "")
    if not raw.strip():
        return ShopLogisticsConfig()
    try:
        data = json.loads(raw)
        # If an older pre-generalization JSON blob exists (no delivery_options key),
        # cleanly seed the generalized defaults without crashing.
        if not isinstance(data, dict) or "delivery_options" not in data:
            return ShopLogisticsConfig()
        # Backfill single-warehouse stock rule on legacy saved same_day options
        # only when the field was never configured yet.
        for raw_opt in data.get("delivery_options") or []:
            if (
                isinstance(raw_opt, dict)
                and str(raw_opt.get("id") or "").lower() in ("same_day", "sdd")
                and "require_in_stock_single_warehouse" not in raw_opt
            ):
                raw_opt["require_in_stock_single_warehouse"] = True
        return ShopLogisticsConfig.model_validate(data)
    except Exception:
        return ShopLogisticsConfig()


async def get_logistics_settings(db: AsyncSession) -> ShopLogisticsSettingsOut:
    cfg_row = await _get_or_seed_website_config(db)
    config = await get_logistics_config(db)

    wh_rows = (
        await db.execute(
            select(Warehouse, Location.name.label("location_name"))
            .join(Location, Warehouse.location_id == Location.id)
            .where(Warehouse.is_active.is_(True))
            .order_by(Location.name, Warehouse.name)
        )
    ).all()

    warehouses = [
        PickupWarehouseSummary(
            id=wh.id,
            name=wh.name,
            code=wh.code,
            location_name=loc_name,
            address=wh.address,
            pickup_enabled=bool(wh.pickup_enabled),
            pickup_allow_backorder=bool(getattr(wh, "pickup_allow_backorder", False)),
            pickup_hours=wh.pickup_hours,
            pickup_address=wh.pickup_address,
        )
        for wh, loc_name in wh_rows
    ]
    return ShopLogisticsSettingsOut(
        store_visible=bool(cfg_row.store_visible),
        config=config,
        pickup_warehouses=warehouses,
    )


async def update_logistics_settings(
    db: AsyncSession,
    *,
    store_visible: bool | None,
    config: ShopLogisticsConfig | None,
) -> ShopLogisticsSettingsOut:
    if store_visible is not None:
        cfg_row = await _get_or_seed_website_config(db)
        cfg_row.store_visible = bool(store_visible)

    if config is not None:
        await set_portal_setting(
            db, SETTING_LOGISTICS_CONFIG, json.dumps(config.model_dump())
        )

    await db.commit()
    return await get_logistics_settings(db)


def resolve_delivery_option(
    config: ShopLogisticsConfig,
    option_id: str | None,
    *,
    active_only: bool = True,
) -> DeliveryOptionConfig | None:
    if not option_id:
        return None
    clean = LEGACY_OPTION_ALIASES.get(option_id.strip().lower(), option_id.strip())
    for opt in config.delivery_options:
        if opt.id == clean or opt.id.lower() == clean.lower():
            if active_only and not opt.is_active:
                return None
            return opt
    return None


def calculate_option_customer_fee(
    option: DeliveryOptionConfig,
    *,
    order_subtotal_aed: Decimal,
    is_remote: bool,
) -> Decimal:
    if option.kind == "pickup" or option.kind == "international":
        return Decimal("0.00")
    fee = _q2(option.customer_fee_aed)
    if option.free_above_aed is not None and order_subtotal_aed >= _q2(option.free_above_aed):
        fee = Decimal("0.00")
    if is_remote and option.remote_surcharge_aed > 0:
        fee = _q2(fee + _q2(option.remote_surcharge_aed))
    return fee


def quote_provider(
    provider: DeliveryProviderConfig,
    *,
    option_kind: str,
    customer_fee_aed: Decimal,
    weight_kg: Decimal,
    is_remote: bool,
) -> ProviderRateQuote:
    w = float(weight_kg)
    eligible = True
    reason: str | None = None

    if option_kind == "international" and provider.scope == "domestic":
        eligible = False
        reason = "Domestic only"
    elif option_kind == "delivery" and provider.scope == "international":
        eligible = False
        reason = "International only"
    elif provider.max_weight_kg is not None and w > provider.max_weight_kg:
        eligible = False
        reason = f"Exceeds {provider.max_weight_kg} kg limit"

    extra_kgs = (
        max(0, math.ceil(w - provider.base_weight_kg))
        if w > provider.base_weight_kg
        else 0
    )
    cost = _q2(
        Decimal(str(provider.base_fee_aed))
        + Decimal(extra_kgs) * Decimal(str(provider.extra_kg_fee_aed))
        + (Decimal(str(provider.remote_extra_aed)) if is_remote else Decimal("0"))
    )
    margin = _q2(customer_fee_aed - cost)

    return ProviderRateQuote(
        provider_id=provider.id,
        provider_name=provider.name,
        logo_url=provider.logo_url,
        scope=provider.scope,
        estimated_cost_aed=float(cost),
        margin_aed=float(margin),
        eligible=eligible,
        ineligible_reason=reason,
        eta_note=provider.eta_note,
    )


def simulate_shipping(
    config: ShopLogisticsConfig,
    *,
    order_subtotal_aed: Decimal,
    weight_kg: Decimal,
    delivery_option_id: str,
    is_remote: bool,
) -> LogisticsSimulateOut:
    option = resolve_delivery_option(config, delivery_option_id, active_only=False)
    if option is None:
        return LogisticsSimulateOut(
            delivery_option_id=delivery_option_id,
            delivery_option_name=delivery_option_id,
            customer_fee_aed=0.0,
            lowest_provider_cost_aed=None,
            best_margin_aed=None,
            routes_to_team=True,
            provider_quotes=[],
        )

    customer_fee = calculate_option_customer_fee(
        option, order_subtotal_aed=order_subtotal_aed, is_remote=is_remote
    )

    if option.kind == "pickup":
        return LogisticsSimulateOut(
            delivery_option_id=option.id,
            delivery_option_name=option.name,
            customer_fee_aed=0.0,
            lowest_provider_cost_aed=0.0,
            best_margin_aed=0.0,
            routes_to_team=option.requires_team_quote,
            provider_quotes=[],
        )

    quotes = [
        quote_provider(
            p,
            option_kind=option.kind,
            customer_fee_aed=customer_fee,
            weight_kg=weight_kg,
            is_remote=is_remote,
        )
        for p in config.delivery_providers
        if p.is_active
    ]
    quotes.sort(key=lambda q: (not q.eligible, q.estimated_cost_aed))
    eligible_quotes = [q for q in quotes if q.eligible]
    lowest = eligible_quotes[0].estimated_cost_aed if eligible_quotes else None
    best_margin = (
        float(_q2(customer_fee - _q2(lowest))) if lowest is not None else None
    )

    routes_to_team = bool(
        option.requires_team_quote
        or (option.kind == "international" and config.checkout_policy.require_team_for_international)
    )

    return LogisticsSimulateOut(
        delivery_option_id=option.id,
        delivery_option_name=option.name,
        customer_fee_aed=float(customer_fee),
        lowest_provider_cost_aed=lowest,
        best_margin_aed=best_margin,
        routes_to_team=routes_to_team,
        provider_quotes=quotes,
    )
