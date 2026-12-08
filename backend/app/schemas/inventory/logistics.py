"""Pydantic schemas for Generalized Shop Delivery Options, Providers & Checkout Policy."""

from __future__ import annotations

import uuid
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

DeliveryOptionKind = Literal["delivery", "pickup", "international"]
ProviderScope = Literal["domestic", "international", "both"]
StripeMode = Literal["disabled", "all", "rules"]
CheckoutProductType = Literal["item", "kit", "training"]


class DeliveryOptionConfig(BaseModel):
    """Customer-facing delivery option shown at storefront checkout."""

    id: str = Field(min_length=1, max_length=24)
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=160)
    kind: DeliveryOptionKind = "delivery"
    is_active: bool = True
    customer_fee_aed: float = Field(default=0.0, ge=0)
    free_above_aed: float | None = Field(default=None, ge=0)
    remote_surcharge_aed: float = Field(default=0.0, ge=0)
    requires_team_quote: bool = False
    require_in_stock_single_warehouse: bool = False
    sort_order: int = 0


class DeliveryProviderConfig(BaseModel):
    """Internal courier / fulfillment provider used by Operations to compare rates and dispatch."""

    id: str = Field(min_length=1, max_length=32)
    name: str = Field(min_length=1, max_length=80)
    logo_url: str | None = Field(default=None, max_length=512)
    is_active: bool = True
    scope: ProviderScope = "domestic"
    base_fee_aed: float = Field(default=0.0, ge=0)
    base_weight_kg: float = Field(default=5.0, ge=0)
    extra_kg_fee_aed: float = Field(default=0.0, ge=0)
    max_weight_kg: float | None = Field(default=None, ge=0)
    remote_extra_aed: float = Field(default=0.0, ge=0)
    eta_note: str = Field(default="", max_length=120)


class CheckoutPolicyConfig(BaseModel):
    """Generalized Stripe vs. Team Request checkout policy."""

    stripe_mode: StripeMode = "rules"
    allowed_product_types: list[CheckoutProductType] = Field(
        default_factory=lambda: ["item"]
    )
    max_stripe_total_aed: float | None = Field(default=None, ge=0)
    require_team_for_international: bool = True
    require_team_for_split_warehouse: bool = True
    require_team_for_preorders: bool = False
    require_team_for_institutional_care_plus: bool = True
    allow_quote_request_button: bool = True


def default_delivery_options() -> list[DeliveryOptionConfig]:
    return [
        DeliveryOptionConfig(
            id="standard",
            name="UAE Standard Delivery",
            description="1-2 business days across the UAE",
            kind="delivery",
            is_active=True,
            customer_fee_aed=20.0,
            free_above_aed=500.0,
            remote_surcharge_aed=40.0,
            requires_team_quote=False,
            sort_order=1,
        ),
        DeliveryOptionConfig(
            id="same_day",
            name="UAE Same-Day Delivery",
            description="Same-day dispatch for orders before 11:00 GST",
            kind="delivery",
            is_active=True,
            customer_fee_aed=35.0,
            free_above_aed=None,
            remote_surcharge_aed=40.0,
            requires_team_quote=False,
            require_in_stock_single_warehouse=True,
            sort_order=2,
        ),
        DeliveryOptionConfig(
            id="pickup",
            name="Warehouse Pickup",
            description="Collect directly from an active SpacePoint warehouse",
            kind="pickup",
            is_active=True,
            customer_fee_aed=0.0,
            free_above_aed=None,
            remote_surcharge_aed=0.0,
            requires_team_quote=False,
            sort_order=3,
        ),
        DeliveryOptionConfig(
            id="international",
            name="International Shipping",
            description="Custom freight quotation calculated by our team",
            kind="international",
            is_active=True,
            customer_fee_aed=0.0,
            free_above_aed=None,
            remote_surcharge_aed=0.0,
            requires_team_quote=True,
            sort_order=4,
        ),
    ]


JEEBLY_LOGO_URL = "/public/website/logos/jeebly_logo.png"


def default_delivery_providers() -> list[DeliveryProviderConfig]:
    """Production seeded carrier rates from the official Jeebly LMD UAE rate card
    (1–250 monthly shipments tier, incl. 2% fuel surcharge, AED 0.25 packaging,
    Emirates Post levy, and 5% VAT; +2.00 AED/kg above 5 kg up to 20 kg max)."""
    return [
        DeliveryProviderConfig(
            id="jeebly_ndd",
            name="Jeebly — Next Day Delivery (NDD)",
            logo_url=JEEBLY_LOGO_URL,
            is_active=True,
            scope="domestic",
            base_fee_aed=18.43,
            base_weight_kg=5.0,
            extra_kg_fee_aed=2.0,
            max_weight_kg=20.0,
            remote_extra_aed=40.76,
            eta_note="Next day (cut-off 4:00 PM, Mon–Sat)",
        ),
        DeliveryProviderConfig(
            id="jeebly_sdd",
            name="Jeebly — Same Day Delivery (SDD)",
            logo_url=JEEBLY_LOGO_URL,
            is_active=True,
            scope="domestic",
            base_fee_aed=29.74,
            base_weight_kg=5.0,
            extra_kg_fee_aed=2.0,
            max_weight_kg=20.0,
            remote_extra_aed=41.23,
            eta_note="Same day (cut-off 11:00 AM, Mon–Sat)",
        ),
    ]


class ShopLogisticsConfig(BaseModel):
    delivery_options: list[DeliveryOptionConfig] = Field(
        default_factory=default_delivery_options
    )
    delivery_providers: list[DeliveryProviderConfig] = Field(
        default_factory=default_delivery_providers
    )
    checkout_policy: CheckoutPolicyConfig = Field(default_factory=CheckoutPolicyConfig)


class PickupWarehouseSummary(BaseModel):
    id: uuid.UUID
    name: str
    code: str | None = None
    location_name: str | None = None
    address: str | None = None
    pickup_enabled: bool
    pickup_allow_backorder: bool = False
    pickup_hours: str | None = None
    pickup_address: str | None = None


class ShopLogisticsSettingsOut(BaseModel):
    store_visible: bool
    config: ShopLogisticsConfig
    pickup_warehouses: list[PickupWarehouseSummary] = []


class ShopLogisticsSettingsUpdate(BaseModel):
    store_visible: bool | None = None
    config: ShopLogisticsConfig | None = None


class ProviderRateQuote(BaseModel):
    provider_id: str
    provider_name: str
    logo_url: str | None = None
    scope: ProviderScope
    estimated_cost_aed: float
    margin_aed: float
    eligible: bool
    ineligible_reason: str | None = None
    eta_note: str = ""


class LogisticsSimulateIn(BaseModel):
    order_subtotal_aed: Decimal = Field(ge=0)
    weight_kg: Decimal = Field(default=Decimal("1.0"), ge=0)
    delivery_option_id: str = "standard"
    is_remote: bool = False


class LogisticsSimulateOut(BaseModel):
    delivery_option_id: str
    delivery_option_name: str
    customer_fee_aed: float
    lowest_provider_cost_aed: float | None = None
    best_margin_aed: float | None = None
    routes_to_team: bool
    provider_quotes: list[ProviderRateQuote] = []
