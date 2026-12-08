export type ShopProductType = "item" | "kit" | "training"
export type ShopCheckoutMode = "stripe_eligible" | "team_only"
export type ShopAllocationMode = "all_available" | "capped" | "disabled"
export type ShopCheckoutChannel = "stripe" | "team_request" | "manual"
export type ShopDeliveryMethod = string
export type CarePlusTier = "none" | "standard" | "institutional"

export type ShopOrderStatus =
  | "pending_payment"
  | "submitted"
  | "under_review"
  | "paid"
  | "processed"
  | "fulfilled"
  | "delivered"
  | "failed"
  | "expired"
  | "cancelled"

export interface ShopSpecItem {
  label: string
  value: string
}

export interface ShopCustomizationOption {
  name: string
  choices: string[]
  required: boolean
}

export interface ShopItemWarehouse {
  warehouse_id: string
  warehouse_name: string
  allocation_mode: ShopAllocationMode
  sellable_cap: number | null
  raw_available: number
  effective_sellable: number
}

export interface ShopItem {
  id: string
  item_id: string | null
  product_type: ShopProductType
  category: string | null
  kit_template_id: string | null
  checkout_mode: ShopCheckoutMode
  slug: string
  display_name: string
  subtitle: string | null
  description: string | null
  price_aed: number
  compare_at_price_aed: number | null
  weight_kg: number
  cover_image_url: string | null
  gallery_images: string[]
  specs: ShopSpecItem[]
  customization_options: ShopCustomizationOption[]
  care_plus_enabled: boolean
  care_plus_price_aed: number | null
  care_plus_institutional_enabled: boolean
  care_plus_institutional_price_aed: number | null
  is_published: boolean
  is_preorder_enabled: boolean
  preorder_message: string
  display_order: number
  total_stock: number
  allocations: ShopItemWarehouse[]
  created_at: string
  updated_at: string
}

export interface ShopItemCreate {
  slug: string
  display_name: string
  subtitle: string | null
  description: string | null
  product_type: ShopProductType
  category: string | null
  kit_template_id: string | null
  checkout_mode: ShopCheckoutMode
  price_aed: number
  compare_at_price_aed: number | null
  weight_kg: number
  cover_image_url: string | null
  gallery_images: string[]
  specs: ShopSpecItem[]
  customization_options: ShopCustomizationOption[]
  care_plus_enabled: boolean
  care_plus_price_aed: number | null
  care_plus_institutional_enabled: boolean
  care_plus_institutional_price_aed: number | null
  item_id: string | null
  is_published: boolean
  is_preorder_enabled: boolean
  preorder_message: string
  display_order: number
}

export type ShopItemUpdate = Partial<ShopItemCreate>

export interface ShopOrderItemFulfillment {
  id: string
  source_type: "warehouse" | "direct"
  warehouse_id: string | null
  warehouse_name: string | null
  qty: number
  kit_ids: string[]
  kit_labels: string[]
  note: string | null
  fulfilled_by_user_id: string | null
  fulfilled_by_name: string
  fulfilled_by_role: string
  fulfilled_at: string
}

export interface ShopOrderItem {
  id: string
  shop_item_id: string
  item_name: string
  product_type: string
  unit_price_aed: number
  quantity: number
  is_preorder: boolean
  selected_options: Record<string, string>
  care_plus_tier: string | null
  care_plus_fee_aed: number
  assigned_kit_ids: string[]
  fulfillments: ShopOrderItemFulfillment[]
}

export interface ShopOrderAttachment {
  id: string
  label: string
  filename: string
  content_type: string
  size_bytes: number
  uploaded_by_user_id: string | null
  uploaded_by_name: string
  uploaded_by_role: string
  created_at: string
  url: string | null
}

export interface ShopOrderNote {
  id: string
  body: string
  author_user_id: string | null
  author_name: string
  author_role: string
  created_at: string
  updated_at?: string | null
}

export interface ShopOrder {
  id: string
  order_number: string
  customer_name: string
  customer_email: string
  customer_phone: string | null
  shipping_address: Record<string, string>
  status: ShopOrderStatus | string
  order_type: string
  checkout_channel: ShopCheckoutChannel | string
  routing_reason: string | null
  delivery_method: ShopDeliveryMethod | null
  is_remote_area: boolean
  pickup_warehouse_id: string | null
  subtotal_aed: number
  shipping_fee_aed: number
  carrier_cost_aed: number | null
  dispatch_mode: "provider" | "pickup" | "other" | null
  delivery_provider_id: string | null
  delivery_provider_name: string | null
  dispatch_details: string | null
  tracking_number: string | null
  total_weight_kg: number
  total_amount_aed: number
  currency: string
  contact_id: string | null
  organization_id: string | null
  organization_name: string | null
  client_trn: string | null
  customer_notes: string | null
  created_by_user_id: string | null
  stripe_checkout_session_id: string | null
  fulfilled_warehouse_id: string | null
  fulfilled_at: string | null
  fulfillment_notes: string | null
  labels: string[]
  internal_notes: ShopOrderNote[]
  attachments: ShopOrderAttachment[]
  created_at: string
  items: ShopOrderItem[]
}

export interface ShopOrderFulfillmentOptions {
  order_id: string
  order_number: string
  warehouses: Array<{ id: string; name: string }>
  lines: Array<{
    order_item_id: string
    shop_item_id: string
    item_name: string
    product_type: string
    quantity: number
    filled_qty: number
    remaining_qty: number
    is_linked: boolean
    warehouse_stock: Array<{
      warehouse_id: string
      warehouse_name: string
      available_qty: number
    }>
    warehouse_kits: Array<{
      warehouse_id: string
      warehouse_name: string
      kits: Array<{ id: string; label: string }>
    }>
  }>
}

export interface ShopManualOrderCreate {
  customer_name: string
  customer_email: string
  customer_phone?: string | null
  contact_id?: string | null
  organization_id?: string | null
  organization_name?: string | null
  client_trn?: string | null
  delivery_method?: ShopDeliveryMethod | null
  is_remote_area?: boolean
  pickup_warehouse_id?: string | null
  status?: "submitted" | "under_review" | "paid" | "processed" | "delivered"
  labels?: string[]
  shipping_fee_aed?: number | null
  customer_notes?: string | null
  items: Array<{
    shop_item_id: string
    quantity: number
    care_plus_tier?: CarePlusTier
    selected_options?: Record<string, string>
  }>
}

export interface ShopMovement {
  id: string
  created_at: string
  item_id: string | null
  item_name: string | null
  kit_id: string | null
  kit_label: string | null
  qty: number | null
  from_warehouse_id: string | null
  from_warehouse_name: string | null
  note: string | null
  created_by_name: string | null
}
