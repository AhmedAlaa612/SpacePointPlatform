"""Pydantic schemas for Ground Station Storefront & Portal Shop 2.0 (Step 7 + M4)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.schemas.inventory.logistics import DeliveryOptionConfig, StripeMode

ShopProductType = Literal["item", "kit", "training"]
ShopCheckoutMode = Literal["stripe_eligible", "team_only"]
ShopAllocationMode = Literal["all_available", "capped", "disabled"]
ShopCheckoutChannel = Literal["stripe", "team_request", "manual"]
ShopDeliveryMethod = str
CarePlusTier = Literal["none", "standard", "institutional"]

ShopOrderStatus = Literal[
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
]


class ShopSpecItem(BaseModel):
    label: str = Field(min_length=1, max_length=120)
    value: str = Field(min_length=1, max_length=255)


class ShopCustomizationOption(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    choices: list[str] = []
    required: bool = False


class ShopItemWarehouseIn(BaseModel):
    warehouse_id: UUID
    allocation_mode: ShopAllocationMode = "all_available"
    sellable_cap: Optional[int] = Field(default=None, ge=0)


class ShopItemWarehouseOut(BaseModel):
    warehouse_id: UUID
    warehouse_name: str
    allocation_mode: ShopAllocationMode = "all_available"
    sellable_cap: Optional[int] = None
    raw_available: int = 0
    effective_sellable: int = 0


class ShopItemPublicResponse(BaseModel):
    """Public storefront shape consumed by spacepoint.ae/shop."""

    id: UUID
    slug: str
    display_name: str
    subtitle: Optional[str] = None
    description: Optional[str] = None
    product_type: ShopProductType = "item"
    category: Optional[str] = None
    checkout_mode: ShopCheckoutMode = "stripe_eligible"
    price_aed: float
    compare_at_price_aed: Optional[float] = None
    weight_kg: float = 0.5
    cover_image_url: Optional[str] = None
    gallery_images: list[str] = []
    specs: list[ShopSpecItem] = []
    customization_options: list[ShopCustomizationOption] = []
    care_plus_enabled: bool = False
    care_plus_price_aed: Optional[float] = None
    care_plus_institutional_enabled: bool = False
    care_plus_institutional_price_aed: Optional[float] = None
    total_stock: int = 0
    stock_status: str = "pre_order"
    is_preorder_enabled: bool = True
    preorder_message: str = ""
    warehouse_stock: list[ShopItemWarehouseOut] = []


class ShopItemAdminOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    item_id: Optional[UUID] = None
    product_type: ShopProductType = "item"
    category: Optional[str] = None
    kit_template_id: Optional[UUID] = None
    checkout_mode: ShopCheckoutMode = "stripe_eligible"
    slug: str
    display_name: str
    subtitle: Optional[str] = None
    description: Optional[str] = None
    price_aed: float
    compare_at_price_aed: Optional[float] = None
    weight_kg: float = 0.5
    cover_image_url: Optional[str] = None
    gallery_images: list[str] = []
    specs: list[dict] = []
    customization_options: list[dict] = []
    care_plus_enabled: bool = False
    care_plus_price_aed: Optional[float] = None
    care_plus_institutional_enabled: bool = False
    care_plus_institutional_price_aed: Optional[float] = None
    is_published: bool
    is_preorder_enabled: bool
    preorder_message: str
    display_order: int
    total_stock: int = 0
    allocations: list[ShopItemWarehouseOut] = []
    created_at: datetime
    updated_at: datetime


class ShopItemCreate(BaseModel):
    slug: str = Field(min_length=1, max_length=128)
    display_name: str = Field(min_length=1, max_length=255)
    subtitle: Optional[str] = Field(default=None, max_length=255)
    description: Optional[str] = None
    product_type: ShopProductType = "item"
    category: Optional[str] = Field(default=None, max_length=64)
    kit_template_id: Optional[UUID] = None
    checkout_mode: ShopCheckoutMode = "stripe_eligible"
    price_aed: float = Field(ge=0)
    compare_at_price_aed: Optional[float] = Field(default=None, ge=0)
    weight_kg: float = Field(default=0.5, ge=0)
    cover_image_url: Optional[str] = Field(default=None, max_length=512)
    gallery_images: list[str] = []
    specs: list[ShopSpecItem] = []
    customization_options: list[ShopCustomizationOption] = []
    care_plus_enabled: bool = False
    care_plus_price_aed: Optional[float] = Field(default=None, ge=0)
    care_plus_institutional_enabled: bool = False
    care_plus_institutional_price_aed: Optional[float] = Field(default=None, ge=0)
    item_id: Optional[UUID] = None
    is_published: bool = False
    is_preorder_enabled: bool = True
    preorder_message: str = Field(
        default="Pre-order available — Estimated dispatch within 2-3 weeks", max_length=255
    )
    display_order: int = 0


class ShopItemUpdate(BaseModel):
    slug: Optional[str] = Field(default=None, min_length=1, max_length=128)
    display_name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    subtitle: Optional[str] = Field(default=None, max_length=255)
    description: Optional[str] = None
    product_type: Optional[ShopProductType] = None
    category: Optional[str] = Field(default=None, max_length=64)
    kit_template_id: Optional[UUID] = None
    checkout_mode: Optional[ShopCheckoutMode] = None
    price_aed: Optional[float] = Field(default=None, ge=0)
    compare_at_price_aed: Optional[float] = Field(default=None, ge=0)
    weight_kg: Optional[float] = Field(default=None, ge=0)
    cover_image_url: Optional[str] = Field(default=None, max_length=512)
    gallery_images: Optional[list[str]] = None
    specs: Optional[list[ShopSpecItem]] = None
    customization_options: Optional[list[ShopCustomizationOption]] = None
    care_plus_enabled: Optional[bool] = None
    care_plus_price_aed: Optional[float] = Field(default=None, ge=0)
    care_plus_institutional_enabled: Optional[bool] = None
    care_plus_institutional_price_aed: Optional[float] = Field(default=None, ge=0)
    item_id: Optional[UUID] = None
    is_published: Optional[bool] = None
    is_preorder_enabled: Optional[bool] = None
    preorder_message: Optional[str] = Field(default=None, max_length=255)
    display_order: Optional[int] = None


class ShopItemAllocationsUpdate(BaseModel):
    allocations: list[ShopItemWarehouseIn]


class ShopCheckoutItem(BaseModel):
    shop_item_id: str
    quantity: int = Field(ge=1, le=99)
    selected_options: dict = {}
    care_plus_tier: CarePlusTier = "none"


class ShopAddress(BaseModel):
    street: str = ""
    city: str = ""
    emirate: str = ""
    country: str = ""
    postal_code: Optional[str] = None


class ShopCartQuoteRequest(BaseModel):
    items: list[ShopCheckoutItem] = Field(min_length=1)
    delivery_method: Optional[ShopDeliveryMethod] = None
    is_remote_area: bool = False
    pickup_warehouse_id: Optional[UUID] = None


class ShopQuoteLineOut(BaseModel):
    shop_item_id: UUID
    slug: str
    display_name: str
    product_type: ShopProductType
    checkout_mode: ShopCheckoutMode
    unit_price_aed: float
    care_plus_tier: CarePlusTier = "none"
    care_plus_fee_aed: float = 0.0
    quantity: int
    line_total_aed: float
    weight_kg: float
    in_stock_total: int


class ShopPickupWarehouseOut(BaseModel):
    id: UUID
    name: str
    code: Optional[str] = None
    location_name: Optional[str] = None
    pickup_hours: Optional[str] = None
    pickup_address: Optional[str] = None
    pickup_allow_backorder: bool = False
    all_items_ready: Optional[bool] = None


class ShopPublicConfigOut(BaseModel):
    store_visible: bool = True
    stripe_mode: StripeMode = "rules"
    allow_quote_request_button: bool = True
    delivery_options: list[DeliveryOptionConfig] = []
    pickup_warehouses: list[ShopPickupWarehouseOut] = []


class ShopCartQuoteResponse(BaseModel):
    checkout_channel: Literal["stripe", "team_request"]
    routing_reasons: list[str] = []
    subtotal_aed: float
    care_plus_total_aed: float
    shipping_fee_aed: float
    carrier_cost_aed: Optional[float] = None
    total_amount_aed: float
    total_weight_kg: float
    single_warehouse_ids: list[UUID] = []
    eligible_delivery_option_ids: list[str] = []
    pickup_warehouses: list[ShopPickupWarehouseOut] = []
    lines: list[ShopQuoteLineOut] = []


class ShopCheckoutRequest(BaseModel):
    items: list[ShopCheckoutItem] = Field(min_length=1)
    customer_name: str = Field(min_length=1, max_length=255)
    customer_email: EmailStr
    customer_phone: Optional[str] = Field(default=None, max_length=50)
    organization_name: Optional[str] = Field(default=None, max_length=255)
    client_trn: Optional[str] = Field(default=None, max_length=32)
    customer_notes: Optional[str] = None
    shipping_address: ShopAddress = ShopAddress()
    delivery_method: Optional[ShopDeliveryMethod] = None
    is_remote_area: bool = False
    pickup_warehouse_id: Optional[UUID] = None
    force_team_request: bool = False
    success_url: Optional[str] = None
    cancel_url: Optional[str] = None


class ShopCheckoutResponse(BaseModel):
    order_id: UUID
    order_number: str
    checkout_channel: ShopCheckoutChannel = "stripe"
    status: str = "pending_payment"
    routing_reasons: list[str] = []
    checkout_url: Optional[str] = None


class ShopOrderItemFulfillmentOut(BaseModel):
    id: str
    source_type: Literal["warehouse", "direct"] = "warehouse"
    warehouse_id: Optional[str] = None
    warehouse_name: Optional[str] = None
    qty: int
    kit_ids: list[str] = []
    kit_labels: list[str] = []
    note: Optional[str] = None
    fulfilled_by_user_id: Optional[str] = None
    fulfilled_by_name: str = ""
    fulfilled_by_role: str = ""
    fulfilled_at: str = ""


class ShopOrderItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    shop_item_id: UUID
    item_name: str
    product_type: str = "item"
    unit_price_aed: float
    quantity: int
    is_preorder: bool
    selected_options: dict = {}
    care_plus_tier: Optional[str] = None
    care_plus_fee_aed: float = 0.0
    assigned_kit_ids: list[str] = []
    fulfillments: list[ShopOrderItemFulfillmentOut] = []


class ShopOrderAttachmentOut(BaseModel):
    id: str
    label: str
    filename: str
    content_type: str
    size_bytes: int = 0
    uploaded_by_user_id: Optional[str] = None
    uploaded_by_name: str
    uploaded_by_role: str
    created_at: str
    url: Optional[str] = None


class ShopOrderNoteOut(BaseModel):
    id: str
    body: str
    author_user_id: Optional[str] = None
    author_name: str
    author_role: str
    created_at: str
    updated_at: Optional[str] = None


class ShopOrderNoteCreateIn(BaseModel):
    body: str = Field(min_length=1, max_length=2000)


class ShopOrderLabelsUpdateIn(BaseModel):
    labels: list[str] = Field(default_factory=list, max_length=30)


class ShopOrderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    order_number: str
    customer_name: str
    customer_email: str
    customer_phone: Optional[str] = None
    shipping_address: dict = {}
    status: str
    order_type: str
    checkout_channel: str = "stripe"
    routing_reason: Optional[str] = None
    delivery_method: Optional[str] = None
    is_remote_area: bool = False
    pickup_warehouse_id: Optional[UUID] = None
    subtotal_aed: float = 0.0
    shipping_fee_aed: float = 0.0
    carrier_cost_aed: Optional[float] = None
    dispatch_mode: Optional[str] = None
    delivery_provider_id: Optional[str] = None
    delivery_provider_name: Optional[str] = None
    dispatch_details: Optional[str] = None
    tracking_number: Optional[str] = None
    total_weight_kg: float = 0.0
    total_amount_aed: float
    currency: str
    contact_id: Optional[UUID] = None
    organization_id: Optional[UUID] = None
    organization_name: Optional[str] = None
    client_trn: Optional[str] = None
    customer_notes: Optional[str] = None
    created_by_user_id: Optional[UUID] = None
    stripe_checkout_session_id: Optional[str] = None
    fulfilled_warehouse_id: Optional[UUID] = None
    fulfilled_at: Optional[datetime] = None
    fulfillment_notes: Optional[str] = None
    labels: list[str] = []
    internal_notes: list[ShopOrderNoteOut] = []
    attachments: list[ShopOrderAttachmentOut] = []
    created_at: datetime
    items: list[ShopOrderItemOut] = []


class ShopOrderFulfillAllocationIn(BaseModel):
    source_type: Literal["warehouse", "direct"] = "warehouse"
    warehouse_id: Optional[UUID] = None
    qty: int = Field(default=1, ge=1)
    kit_ids: list[UUID] = []
    manual_kit_labels: list[str] = []
    note: Optional[str] = Field(default=None, max_length=500)


class ShopOrderFulfillLineIn(BaseModel):
    order_item_id: UUID
    allocations: list[ShopOrderFulfillAllocationIn] = Field(min_length=1)


class ShopOrderFulfillIn(BaseModel):
    # Legacy whole-order fields (kept for backward compatibility)
    warehouse_id: Optional[UUID] = None
    notes: Optional[str] = None
    kit_ids: list[UUID] = []
    # New per-item split fulfillment payload
    lines: list[ShopOrderFulfillLineIn] = []


class FulfillmentWarehouseBrief(BaseModel):
    id: UUID
    name: str


class FulfillmentWarehouseStockOption(BaseModel):
    warehouse_id: UUID
    warehouse_name: str
    available_qty: int = 0


class FulfillmentKitOption(BaseModel):
    id: UUID
    label: str


class FulfillmentWarehouseKitOption(BaseModel):
    warehouse_id: UUID
    warehouse_name: str
    kits: list[FulfillmentKitOption] = []


class FulfillmentLineOptionsOut(BaseModel):
    order_item_id: UUID
    shop_item_id: UUID
    item_name: str
    product_type: str = "item"
    quantity: int
    filled_qty: int
    remaining_qty: int
    is_linked: bool = False
    warehouse_stock: list[FulfillmentWarehouseStockOption] = []
    warehouse_kits: list[FulfillmentWarehouseKitOption] = []


class ShopOrderFulfillmentOptionsOut(BaseModel):
    order_id: UUID
    order_number: str
    warehouses: list[FulfillmentWarehouseBrief] = []
    lines: list[FulfillmentLineOptionsOut] = []


class ShopOrderStatusUpdateIn(BaseModel):
    status: ShopOrderStatus
    notes: Optional[str] = None


class ShopOrderDispatchUpdateIn(BaseModel):
    dispatch_mode: Optional[Literal["provider", "pickup", "other"]] = None
    delivery_provider_id: Optional[str] = Field(default=None, max_length=64)
    delivery_provider_name: Optional[str] = Field(default=None, max_length=128)
    carrier_cost_aed: Optional[float] = Field(default=None, ge=0)
    pickup_warehouse_id: Optional[UUID] = None
    dispatch_details: Optional[str] = Field(default=None, max_length=1000)
    tracking_number: Optional[str] = Field(default=None, max_length=128)


class ShopManualOrderCreateIn(BaseModel):
    customer_name: str = Field(min_length=1, max_length=255)
    customer_email: EmailStr
    customer_phone: Optional[str] = Field(default=None, max_length=50)
    contact_id: Optional[UUID] = None
    organization_id: Optional[UUID] = None
    organization_name: Optional[str] = Field(default=None, max_length=255)
    client_trn: Optional[str] = Field(default=None, max_length=32)
    shipping_address: ShopAddress = ShopAddress()
    delivery_method: Optional[ShopDeliveryMethod] = None
    is_remote_area: bool = False
    pickup_warehouse_id: Optional[UUID] = None
    status: Literal["submitted", "under_review", "paid", "processed", "delivered"] = "submitted"
    labels: list[str] = []
    shipping_fee_aed: Optional[float] = Field(default=None, ge=0)
    customer_notes: Optional[str] = None
    items: list[ShopCheckoutItem] = Field(min_length=1)


class ShopOrderCommercialDocIn(BaseModel):
    doc_type: Literal["quotation", "invoice", "receipt"]
    payment_method: Optional[str] = Field(default=None, max_length=64)
    payment_reference: Optional[str] = Field(default=None, max_length=128)
    notes: Optional[str] = None


class ShopMovementOut(BaseModel):
    id: UUID
    created_at: datetime
    item_id: Optional[UUID] = None
    item_name: Optional[str] = None
    kit_id: Optional[UUID] = None
    kit_label: Optional[str] = None
    qty: Optional[int] = None
    from_warehouse_id: Optional[UUID] = None
    from_warehouse_name: Optional[str] = None
    note: Optional[str] = None
    created_by_name: Optional[str] = None
