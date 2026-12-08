import { api } from "./client"
import type { PaginatedResponse } from "@/types/pagination"
import type {
  ShopAllocationMode,
  ShopItem,
  ShopItemCreate,
  ShopItemUpdate,
  ShopManualOrderCreate,
  ShopMovement,
  ShopOrder,
  ShopOrderFulfillmentOptions,
  ShopOrderStatus,
} from "@/types/shop"
import type { CommercialDocumentDetail } from "@/types/inventory"

// ── Catalogue ─────────────────────────────────────────────────────────────────

export const getShopItems = () =>
  api.get<ShopItem[]>("/admin/shop/items").then((r) => r.data)

export const createShopItem = (payload: ShopItemCreate) =>
  api.post<ShopItem>("/admin/shop/items", payload).then((r) => r.data)

export const updateShopItem = (id: string, payload: ShopItemUpdate) =>
  api.put<ShopItem>(`/admin/shop/items/${id}`, payload).then((r) => r.data)

export const updateShopItemAllocations = (
  id: string,
  allocations: Array<{
    warehouse_id: string
    allocation_mode: ShopAllocationMode
    sellable_cap?: number | null
  }>
) =>
  api
    .put<ShopItem>(`/admin/shop/items/${id}/allocations`, { allocations })
    .then((r) => r.data)

export const deleteShopItem = (id: string) =>
  api.delete(`/admin/shop/items/${id}`).then((r) => r.data)

// ── Orders & Fulfillment ──────────────────────────────────────────────────────

export const getShopOrders = (params?: { status?: string; channel?: string; q?: string }) =>
  api
    .get<ShopOrder[]>("/admin/shop/orders", {
      params: {
        ...(params?.status ? { status: params.status } : {}),
        ...(params?.channel ? { channel: params.channel } : {}),
        ...(params?.q ? { q: params.q } : {}),
      },
    })
    .then((r) => r.data)

export const getShopOrdersPagedApi = (params?: {
  status?: string
  channel?: string
  q?: string
  label?: string
  page?: number
  page_size?: number
}) =>
  api
    .get<PaginatedResponse<ShopOrder>>("/admin/shop/orders/paged", {
      params: {
        ...(params?.status ? { status: params.status } : {}),
        ...(params?.channel ? { channel: params.channel } : {}),
        ...(params?.q ? { q: params.q } : {}),
        ...(params?.label ? { label: params.label } : {}),
        page: params?.page ?? 1,
        page_size: params?.page_size ?? 20,
      },
    })
    .then((r) => r.data)

export const getShopOrder = (id: string) =>
  api.get<ShopOrder>(`/admin/shop/orders/${id}`).then((r) => r.data)

export const createManualShopOrder = (payload: ShopManualOrderCreate) =>
  api.post<ShopOrder>("/admin/shop/orders/manual", payload).then((r) => r.data)

export const updateShopOrderStatus = (
  id: string,
  payload: { status: ShopOrderStatus; notes?: string | null }
) => api.patch<ShopOrder>(`/admin/shop/orders/${id}/status`, payload).then((r) => r.data)

export const getShopOrderFulfillmentOptions = (id: string) =>
  api
    .get<ShopOrderFulfillmentOptions>(`/admin/shop/orders/${id}/fulfillment-options`)
    .then((r) => r.data)

export const updateShopOrderDispatch = (
  id: string,
  payload: {
    dispatch_mode?: "provider" | "pickup" | "other" | null
    delivery_provider_id?: string | null
    delivery_provider_name?: string | null
    carrier_cost_aed?: number | null
    pickup_warehouse_id?: string | null
    dispatch_details?: string | null
    tracking_number?: string | null
  }
) => api.patch<ShopOrder>(`/admin/shop/orders/${id}/dispatch`, payload).then((r) => r.data)

export const updateShopOrderLabels = (id: string, labels: string[]) =>
  api.patch<ShopOrder>(`/admin/shop/orders/${id}/labels`, { labels }).then((r) => r.data)

export const addShopOrderNote = (id: string, body: string) =>
  api.post<ShopOrder>(`/admin/shop/orders/${id}/notes`, { body }).then((r) => r.data)

export const updateShopOrderNote = (orderId: string, noteId: string, body: string) =>
  api.patch<ShopOrder>(`/admin/shop/orders/${orderId}/notes/${noteId}`, { body }).then((r) => r.data)

export const deleteShopOrderNote = (orderId: string, noteId: string) =>
  api.delete<ShopOrder>(`/admin/shop/orders/${orderId}/notes/${noteId}`).then((r) => r.data)

export const fulfillShopOrder = (
  id: string,
  payload: {
    warehouse_id?: string | null
    notes?: string | null
    kit_ids?: string[]
    lines?: Array<{
      order_item_id: string
      allocations: Array<{
        source_type: "warehouse" | "direct"
        warehouse_id?: string | null
        qty: number
        kit_ids?: string[]
        manual_kit_labels?: string[]
        note?: string | null
      }>
    }>
  }
) => api.post<ShopOrder>(`/admin/shop/orders/${id}/fulfill`, payload).then((r) => r.data)

export const undoShopOrderFulfillment = (orderId: string, fulfillmentId: string) =>
  api
    .delete<ShopOrder>(`/admin/shop/orders/${orderId}/fulfillments/${fulfillmentId}`)
    .then((r) => r.data)

export const uploadShopOrderAttachment = (orderId: string, file: File, label: string) => {
  const form = new FormData()
  form.append("file", file)
  form.append("label", label.trim() || "Order File")
  return api
    .post<ShopOrder>(`/admin/shop/orders/${orderId}/attachments`, form, {
      headers: { "Content-Type": "multipart/form-data" },
    })
    .then((r) => r.data)
}

export const deleteShopOrderAttachment = (orderId: string, attachmentId: string) =>
  api
    .delete<ShopOrder>(`/admin/shop/orders/${orderId}/attachments/${attachmentId}`)
    .then((r) => r.data)

export const generateOrderCommercialDoc = (
  id: string,
  payload: {
    doc_type: "quotation" | "invoice" | "receipt"
    payment_method?: string | null
    payment_reference?: string | null
    notes?: string | null
  }
) =>
  api
    .post<CommercialDocumentDetail>(`/admin/shop/orders/${id}/commercial-doc`, payload)
    .then((r) => r.data)

export const getShopMovements = (limit = 100) =>
  api.get<ShopMovement[]>("/admin/shop/movements", { params: { limit } }).then((r) => r.data)
