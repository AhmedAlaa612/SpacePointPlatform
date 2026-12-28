import { api } from "@/api/client"
import type { PaginatedResponse } from "@/types/pagination"
import type {
  City,
  ClientIndividual,
  ClientIndividualDetail,
  ClientOrganization,
  ClientOrganizationDetail,
  CommercialDocLineInput,
  CommercialDocStatus,
  CommercialDocType,
  CommercialDocument,
  CommercialDocumentDetail,
  CommercialSettings,
  CoverageIncidentType,
  CoveragePlanTier,
  CoverageStatus,
  CoverageTierConfig,
  CoverageTiersConfig,
  ExpectedImportResult,
  HardwareCoverage,
  HardwareCoverageDetail,
  RmaAction,
  SupportTicket,
  SupportTicketDetail,
  TicketCategory,
  TicketPriority,
  TicketStatus,
  InventoryDashboardData,
  Item,
  ItemCategory,
  ItemCategoryDef,
  ItemSubcategoryDef,
  KitDetail,
  KitListItem,
  KitStatus,
  KitTemplate,
  KitTemplateDetail,
  Location,
  LogisticsSimulationResult,
  Warehouse,
  WarehouseCabin,
  WarehouseBox,
  ItemCabinAssignment,
  Movement,
  MovementReason,
  MyHeldItem,
  MyKit,
  ProcurementEligibilityResult,
  ProcurementFulfillmentMode,
  ProcurementImportResult,
  ProcurementLineInput,
  ProcurementParseResult,
  ProcurementPriority,
  ProcurementRequestDetail,
  ShopLogisticsConfig,
  ShopLogisticsSettings,
  ProcurementRequestListItem,
  ProcurementRequestType,
  ProcurementSettings,
  ProcurementSummary,
  StockDamageActionResult,
  StockDamageActionType,
  StockHeld,
  StockLevel,
  Vendor,
  VendorCategoryDef,
  VendorDetail,
  VendorImportResult,
  VendorItem,
  VendorItemPriceLog,
} from "@/types/inventory"

/* ── locations ─────────────────────────────────────────────────────────── */

export const getLocationsApi = (includeInactive = false, organizationId?: string) =>
  api.get<Location[]>("/inventory/locations", {
    params: {
      include_inactive: includeInactive,
      ...(organizationId ? { organization_id: organizationId } : {}),
    },
  }).then((r) => r.data)

/** A location is in a city — `city_id` is required; the country is derived
 *  from the city server-side and never sent. */
export const createLocationApi = (body: {
  name: string
  city_id: string
  notes?: string
  address?: string | null
  maps_url?: string | null
  organization_id?: string | null
}) => api.post<Location>("/inventory/locations", body).then((r) => r.data)

export const updateLocationApi = ({ id, ...body }: { id: string } & Partial<Location>) =>
  api.patch<Location>(`/inventory/locations/${id}`, body).then((r) => r.data)

/* ── cities ────────────────────────────────────────────────────────────── */

export const getCitiesApi = (includeInactive = false) =>
  api.get<City[]>("/inventory/cities", { params: { include_inactive: includeInactive } })
    .then((r) => r.data)

export const createCityApi = (body: { name: string; country: string }) =>
  api.post<City>("/inventory/cities", body).then((r) => r.data)

export const updateCityApi = ({ id, ...body }: { id: string } & Partial<City>) =>
  api.patch<City>(`/inventory/cities/${id}`, body).then((r) => r.data)

/* ── warehouses ────────────────────────────────────────────────────────── */

export const getWarehousesApi = (location_id?: string, includeInactive = false) =>
  api.get<Warehouse[]>("/inventory/warehouses", { params: { location_id, include_inactive: includeInactive } })
    .then((r) => r.data)

export const createWarehouseApi = (body: {
  location_id: string
  name: string
  code?: string
  address?: string
  notes?: string
  pickup_enabled?: boolean
  pickup_allow_backorder?: boolean
  pickup_hours?: string | null
  pickup_address?: string | null
}) => api.post<Warehouse>("/inventory/warehouses", body).then((r) => r.data)

export const updateWarehouseApi = ({ id, ...body }: { id: string } & Partial<Warehouse>) =>
  api.patch<Warehouse>(`/inventory/warehouses/${id}`, body).then((r) => r.data)

export const setWarehouseImageApi = (warehouseId: string, file: File) => {
  const form = new FormData()
  form.append("file", file)
  return api.put<Warehouse>(`/inventory/warehouses/${warehouseId}/image`, form).then((r) => r.data)
}

export const removeWarehouseImageApi = (warehouseId: string) =>
  api.delete<Warehouse>(`/inventory/warehouses/${warehouseId}/image`).then((r) => r.data)

export const getWarehouseCabinsApi = (warehouseId: string) =>
  api.get<WarehouseCabin[]>(`/inventory/warehouses/${warehouseId}/cabins`).then((r) => r.data)

export const createWarehouseCabinApi = (warehouseId: string, body: {
  name: string
  description?: string | null
  pin_x?: number | null
  pin_y?: number | null
  sort_order?: number
}) => api.post<WarehouseCabin>(`/inventory/warehouses/${warehouseId}/cabins`, body).then((r) => r.data)

export const updateWarehouseCabinApi = (warehouseId: string, cabinId: string, body: Partial<WarehouseCabin>) =>
  api.patch<WarehouseCabin>(`/inventory/warehouses/${warehouseId}/cabins/${cabinId}`, body).then((r) => r.data)

export const deleteWarehouseCabinApi = (warehouseId: string, cabinId: string) =>
  api.delete(`/inventory/warehouses/${warehouseId}/cabins/${cabinId}`).then((r) => r.data)

export const setWarehouseCabinImageApi = (warehouseId: string, cabinId: string, file: File) => {
  const form = new FormData()
  form.append("file", file)
  return api.put<WarehouseCabin>(`/inventory/warehouses/${warehouseId}/cabins/${cabinId}/image`, form).then((r) => r.data)
}

export const removeWarehouseCabinImageApi = (warehouseId: string, cabinId: string) =>
  api.delete<WarehouseCabin>(`/inventory/warehouses/${warehouseId}/cabins/${cabinId}/image`).then((r) => r.data)

export const getWarehouseBoxesApi = (warehouseId: string, cabinId?: string) =>
  api.get<WarehouseBox[]>(`/inventory/warehouses/${warehouseId}/boxes`, { params: cabinId ? { cabin_id: cabinId } : {} }).then((r) => r.data)

export const createWarehouseBoxApi = (warehouseId: string, body: {
  cabin_id: string
  name: string
  description?: string | null
  sort_order?: number
}) => api.post<WarehouseBox>(`/inventory/warehouses/${warehouseId}/boxes`, body).then((r) => r.data)

export const updateWarehouseBoxApi = (warehouseId: string, boxId: string, body: Partial<WarehouseBox>) =>
  api.patch<WarehouseBox>(`/inventory/warehouses/${warehouseId}/boxes/${boxId}`, body).then((r) => r.data)

export const deleteWarehouseBoxApi = (warehouseId: string, boxId: string) =>
  api.delete(`/inventory/warehouses/${warehouseId}/boxes/${boxId}`).then((r) => r.data)

export const setWarehouseBoxImageApi = (warehouseId: string, boxId: string, file: File) => {
  const form = new FormData()
  form.append("file", file)
  return api.put<WarehouseBox>(`/inventory/warehouses/${warehouseId}/boxes/${boxId}/image`, form).then((r) => r.data)
}

export const removeWarehouseBoxImageApi = (warehouseId: string, boxId: string) =>
  api.delete<WarehouseBox>(`/inventory/warehouses/${warehouseId}/boxes/${boxId}/image`).then((r) => r.data)

export const setWarehouseBoxItemsApi = (warehouseId: string, boxId: string, itemIds: string[]) =>
  api.put<WarehouseBox>(`/inventory/warehouses/${warehouseId}/boxes/${boxId}/items`, { item_ids: itemIds }).then((r) => r.data)

export const getItemCabinsApi = (warehouseId: string, itemId: string) =>
  api.get<ItemCabinAssignment[]>(`/inventory/warehouses/${warehouseId}/items/${itemId}/cabins`).then((r) => r.data)

export const setItemCabinsApi = (
  warehouseId: string,
  itemId: string,
  assignments: { cabin_id: string; box_id?: string | null; notes?: string | null }[]
) =>
  api.put<ItemCabinAssignment[]>(`/inventory/warehouses/${warehouseId}/items/${itemId}/cabins`, assignments).then((r) => r.data)

/* ── items ─────────────────────────────────────────────────────────────── */

export const getItemsApi = (category?: string, subcategory?: string) => {
  const params: Record<string, string> = {}
  if (category) params.category = category
  if (subcategory) params.subcategory = subcategory
  return api.get<Item[]>("/inventory/items", { params }).then((r) => r.data)
}

export const getItemsPagedApi = (params: {
  category?: string
  subcategory?: string
  q?: string
  page?: number
  page_size?: number
} = {}) =>
  api.get<PaginatedResponse<Item>>("/inventory/items/paged", { params }).then((r) => r.data)

export const createItemApi = (body: {
  name: string
  category: ItemCategory
  subcategory?: string | null
  returnable_default: boolean
  description?: string | null
  variant_group?: string | null
  variant_label?: string | null
}) => api.post<Item>("/inventory/items", body).then((r) => r.data)

export const updateItemApi = ({ id, ...body }: { id: string } & Partial<Item>) =>
  api.patch<Item>(`/inventory/items/${id}`, body).then((r) => r.data)

export const deleteItemApi = (id: string) =>
  api.delete(`/inventory/items/${id}`).then((r) => r.data)

export const setItemImageApi = ({ id, file }: { id: string; file: File }) => {
  const form = new FormData()
  form.append("file", file)
  return api.put<Item>(`/inventory/items/${id}/image`, form).then((r) => r.data)
}

export const removeItemImageApi = (id: string) =>
  api.delete<Item>(`/inventory/items/${id}/image`).then((r) => r.data)

export const setItemDatasheetApi = ({ id, file }: { id: string; file: File }) => {
  const form = new FormData()
  form.append("file", file)
  return api.put<Item>(`/inventory/items/${id}/datasheet`, form).then((r) => r.data)
}

export const removeItemDatasheetApi = (id: string) =>
  api.delete<Item>(`/inventory/items/${id}/datasheet`).then((r) => r.data)

/* ── item categories & subcategories ───────────────────────────────────── */

export const getItemCategoriesApi = () =>
  api.get<ItemCategoryDef[]>("/inventory/categories").then((r) => r.data)

export const createItemCategoryApi = (name: string) =>
  api.post<ItemCategoryDef>("/inventory/categories", { name }).then((r) => r.data)

export const updateItemCategoryApi = ({ id, ...body }: {
  id: string; name?: string
}) => api.patch<ItemCategoryDef>(`/inventory/categories/${id}`, body).then((r) => r.data)

/** Refused with a 409 while any item still uses this category — reassign
 *  them to another category first. */
export const deleteItemCategoryApi = (id: string) =>
  api.delete(`/inventory/categories/${id}`).then((r) => r.data)

export const createItemSubcategoryApi = ({ categoryId, name }: { categoryId: string; name: string }) =>
  api.post<ItemSubcategoryDef>(`/inventory/categories/${categoryId}/subcategories`, { name }).then((r) => r.data)

export const updateItemSubcategoryApi = ({ categoryId, id, ...body }: {
  categoryId: string; id: string; name?: string; sort_order?: number
}) => api.patch<ItemSubcategoryDef>(`/inventory/categories/${categoryId}/subcategories/${id}`, body).then((r) => r.data)

export const deleteItemSubcategoryApi = ({ categoryId, id }: { categoryId: string; id: string }) =>
  api.delete(`/inventory/categories/${categoryId}/subcategories/${id}`).then((r) => r.data)

/* ── templates ─────────────────────────────────────────────────────────── */

export const getTemplatesApi = () =>
  api.get<KitTemplate[]>("/inventory/templates").then((r) => r.data)

export const getTemplateApi = (id: string) =>
  api.get<KitTemplateDetail>(`/inventory/templates/${id}`).then((r) => r.data)

export const createTemplateApi = (body: { name: string; code: string }) =>
  api.post<KitTemplate>("/inventory/templates", body).then((r) => r.data)

export const updateTemplateApi = ({ id, ...body }: {
  id: string; name?: string; code?: string; is_active?: boolean
}) => api.patch<KitTemplate>(`/inventory/templates/${id}`, body).then((r) => r.data)

/** Refused with a 409 while any kit was built from this template — retire
 *  those kits first. */
export const deleteTemplateApi = (id: string) =>
  api.delete(`/inventory/templates/${id}`).then((r) => r.data)

/** Replaces the whole bill of materials — the API takes the full list, not a diff. */
export const setTemplateItemsApi = ({ id, lines }: {
  id: string
  lines: { item_id: string; required_qty: number }[]
}) => api.put<KitTemplateDetail>(`/inventory/templates/${id}/items`, lines).then((r) => r.data)

export const uploadTemplatePhotoApi = ({ id, file, caption }: {
  id: string
  file: File
  caption?: string
}) => {
  const form = new FormData()
  form.append("file", file)
  if (caption?.trim()) form.append("caption", caption.trim())
  return api.post<{ id: string; caption: string | null; position: number; url: string | null }>(
    `/inventory/templates/${id}/photos`,
    form,
  ).then((r) => r.data)
}

export const deleteTemplatePhotoApi = ({ templateId, photoId }: {
  templateId: string
  photoId: string
}) => api.delete(`/inventory/templates/${templateId}/photos/${photoId}`).then((r) => r.data)

/* ── kits ──────────────────────────────────────────────────────────────── */

export const getKitsApi = (params: {
  location_id?: string
  warehouse_id?: string
  holder_user_id?: string
  template_id?: string
  status?: string
  /** On the shelf (nobody holding it) and in working order. */
  available_only?: boolean
} = {}) => api.get<KitListItem[]>("/inventory/kits", { params }).then((r) => r.data)

export const getKitApi = (id: string) =>
  api.get<KitDetail>(`/inventory/kits/${id}`).then((r) => r.data)

export const createKitApi = (body: {
  template_id: string
  label: string
  current_warehouse_id: string
  notes?: string | null
  complete?: boolean
}) => api.post<KitDetail>("/inventory/kits", body).then((r) => r.data)

export const bulkCreateKitsApi = (body: {
  template_id: string
  warehouse_id: string
  count: number
  complete: boolean
  labels?: string[]
}) => api.post<KitListItem[]>("/inventory/kits/bulk", body).then((r) => r.data)

export const updateKitApi = ({ id, ...body }: {
  id: string
  label?: string
  status?: KitStatus
  notes?: string | null
}) => api.patch<KitDetail>(`/inventory/kits/${id}`, body).then((r) => r.data)

export const sellKitApi = ({ id, ...body }: {
  id: string
  contact_id: string
  organization_id?: string | null
  plan_tier?: string | null
  notes?: string | null
}) => api.post<KitDetail>(`/inventory/kits/${id}/sell`, body).then((r) => r.data)

export const moveKitApi = ({ id, ...body }: {
  id: string
  to_warehouse_id?: string
  to_user_id?: string
  reason: MovementReason
  due_back_on?: string | null
  note?: string | null
}) => api.post<Movement>(`/inventory/kits/${id}/move`, body).then((r) => r.data)

export const getKitHistoryApi = (id: string) =>
  api.get<Movement[]>(`/inventory/kits/${id}/movements`).then((r) => r.data)

/** Set a kit's contents straight from a count. `fromShelf` ticked draws the
 *  difference off (or back onto) the kit's own warehouse shelf; unticked
 *  treats it as arriving from nowhere in particular (or a loss/correction
 *  with no destination) — see backend `count_kit()`. */
export const countKitApi = ({ kitId, reason, fromShelf, lines }: {
  kitId: string
  reason: string
  fromShelf: boolean
  lines: { item_id: string; new_qty: number }[]
}) => api.post<Movement[]>(`/inventory/kits/${kitId}/count`, {
  reason, from_shelf: fromShelf, lines,
}).then((r) => r.data)

export interface KitSession {
  session_id: string
  cohort_id: string
  cohort_name: string
  program_name: string
  title: string
  meeting_date: string
  starts_at: string | null
  return_status: "returned" | "return_later" | null
  received: boolean
  ops_confirmed: boolean
}

/** Every session this kit has been earmarked for — past and future. */
export const getKitSessionsApi = (id: string) =>
  api.get<KitSession[]>(`/inventory/kits/${id}/sessions`).then((r) => r.data)

/** People a kit can be handed to. Separate from /admin/users, which is
 *  admin-only — ops needs a recipient picker, not user management. */
export const getHoldersApi = () =>
  api.get<{ id: string; full_name: string; roles: string[] }[]>("/inventory/holders")
    .then((r) => r.data)

/* ── stock and the ledger ──────────────────────────────────────────────── */

/** `warehouse_id` is the real filter; `location_id` is a convenience that
 *  widens it to every warehouse under that location. */
export const getStockApi = (params: { location_id?: string; warehouse_id?: string; item_id?: string } = {}) =>
  api.get<StockLevel[]>("/inventory/stock", { params }).then((r) => r.data)

export const getHeldStockApi = (params: { item_id?: string; user_id?: string } = {}) =>
  api.get<StockHeld[]>("/inventory/stock/held", { params }).then((r) => r.data)

export const returnHeldStockApi = (body: {
  item_id: string
  from_user_id: string
  to_warehouse_id: string
  qty: number
  note?: string | null
}) => api.post<Movement>("/inventory/merch/return", body).then((r) => r.data)

export const adjustHeldStockApi = (body: {
  user_id: string
  item_id: string
  new_qty: number
  warehouse_id?: string | null
  due_back_on?: string | null
  update_due_back?: boolean
  note?: string | null
}) => api.patch<StockHeld | null>("/inventory/stock/held", body).then((r) => r.data)

export const moveStockApi = (body: {
  item_id: string
  qty: number
  reason: MovementReason
  from_warehouse_id?: string
  from_kit_id?: string
  to_warehouse_id?: string
  to_user_id?: string
  to_kit_id?: string
  due_back_on?: string | null
  note?: string | null
}) => api.post<Movement>("/inventory/stock/move", body).then((r) => r.data)

export const adjustStockApi = (body: {
  item_id: string
  warehouse_id: string
  new_qty: number
  reason: string
}) => api.post<Movement>("/inventory/stock/adjust", body).then((r) => r.data)

/** One stocktake, many item/warehouse counts, one reason. Skips lines that
 *  didn't change server-side; only send lines the caller actually edited. */
export const adjustStockBulkApi = (body: {
  reason: string
  levels: { item_id: string; warehouse_id: string; new_qty: number }[]
}) => api.post<Movement[]>("/inventory/stock/adjust-bulk", body).then((r) => r.data)

export const getOverdueApi = () =>
  api.get<Movement[]>("/inventory/overdue").then((r) => r.data)

export const confirmMovementApi = (id: string) =>
  api.post<Movement>(`/inventory/movements/${id}/confirm`).then((r) => r.data)

/* ── the session loop ──────────────────────────────────────────────────── */

export interface SessionKitStatus {
  kits: {
    kit_id: string
    label: string
    template_name: string
    status: string
    location_name: string
    pre_checked: boolean
    post_checked: boolean
    /** No custody leg: these are the instructor's own report and ops's
     *  review of it, not a movement or a holder. */
    received: boolean
    received_at: string | null
    return_status: "returned" | "return_later" | null
    returned_at: string | null
    ops_confirmed: boolean
    /** True when this kit came from the cohort's default assignment rather
     *  than this session's own explicit pick (2026-08-01 cohort kit defaults). */
    inherited?: boolean
  }[]
  outstanding_post_checks: string[]
  /** Mirrors exactly what mark_done enforces, so the UI can disable the
   *  button rather than let someone press it and get a 409. */
  can_finish: boolean
  /** Whether the list above is this session's own assignment, inherited from
   *  the cohort's defaults, or empty. */
  level?: "session" | "cohort" | "none"
}

/* ── cohort-level kit defaults (2026-08-01) ──────────────────────────────
 * What a session in this cohort is equipped with until it picks its own —
 * same "set it once, override per-session" pattern as MaterialsPanel. */

export interface CohortKit {
  kit_id: string
  label: string
  template_name: string
  location_name: string
}

export interface CohortKitStatus {
  kits: CohortKit[]
}

export const getCohortKitsApi = (cohortId: string) =>
  api.get<CohortKitStatus>(`/inventory/cohorts/${cohortId}/kits-defaults`).then((r) => r.data)

export const setCohortKitsApi = ({ cohortId, kitIds }: { cohortId: string; kitIds: string[] }) =>
  api.put<CohortKitStatus>(`/inventory/cohorts/${cohortId}/kits-defaults`, { kit_ids: kitIds }).then((r) => r.data)

export const removeCohortKitApi = ({ cohortId, kitId }: { cohortId: string; kitId: string }) =>
  api.delete<CohortKitStatus>(`/inventory/cohorts/${cohortId}/kits-defaults/${kitId}`).then((r) => r.data)

export interface ExpectedCount {
  item_id: string
  item_name: string
  required: number
  expected: number
}

export const getSessionKitsApi = (sessionId: string) =>
  api.get<SessionKitStatus>(`/inventory/sessions/${sessionId}/kits`).then((r) => r.data)

export const setSessionKitsApi = ({ sessionId, kitIds }: { sessionId: string; kitIds: string[] }) =>
  api.put<SessionKitStatus>(`/inventory/sessions/${sessionId}/kits`, { kit_ids: kitIds })
    .then((r) => r.data)

export const removeSessionKitApi = ({ sessionId, kitId }: { sessionId: string; kitId: string }) =>
  api.delete<SessionKitStatus>(`/inventory/sessions/${sessionId}/kits/${kitId}`).then((r) => r.data)

export const getCheckFormApi = ({ sessionId, kitId }: { sessionId: string; kitId: string }) =>
  api.get<ExpectedCount[]>(`/inventory/sessions/${sessionId}/kits/${kitId}/check`).then((r) => r.data)

export const submitCheckApi = ({ sessionId, kitId, ...body }: {
  sessionId: string
  kitId: string
  phase: "pre" | "post" | "adhoc"
  counts?: Record<string, number>
  skipped?: boolean
  note?: string | null
}) => api.post(`/inventory/sessions/${sessionId}/kits/${kitId}/check`, body).then((r) => r.data)

/** The instructor confirming they have these kits — one, several, or all
 *  selected at once. No custody movement behind this. */
export const receiveSessionKitsApi = ({ sessionId, kitIds }: { sessionId: string; kitIds: string[] }) =>
  api.post<SessionKitStatus>(`/inventory/sessions/${sessionId}/kits/receive`, { kit_ids: kitIds })
    .then((r) => r.data)

/** The instructor reporting kits back, or saying they're coming back later.
 *  No location to pick — ops decides where a kit lands when it reviews this. */
export const markKitsReturnedApi = ({ sessionId, kitIds, later, note }: {
  sessionId: string
  kitIds: string[]
  later?: boolean
  note?: string | null
}) => api.post<SessionKitStatus>(`/inventory/sessions/${sessionId}/kits/mark-returned`, {
  kit_ids: kitIds, later: later ?? false, note: note ?? null,
}).then((r) => r.data)

/** Ops reviewing the instructor's report in the session review screen.
 *  `restockWarehouseId` is optional — a kit that never left has nothing to move. */
export const confirmKitReturnsApi = ({ sessionId, kitIds, restockWarehouseId }: {
  sessionId: string
  kitIds: string[]
  restockWarehouseId?: string | null
}) => api.post<SessionKitStatus>(`/inventory/sessions/${sessionId}/kits/confirm-returns`, {
  kit_ids: kitIds, restock_warehouse_id: restockWarehouseId ?? null,
}).then((r) => r.data)

/* ── storekeeper fulfilment (I3-1) ─────────────────────────────────────── */

export interface FulfilmentShortage {
  item_id: string
  item_name: string
  required: number
  actual: number
  short_by: number
  /** On the shelf in this kit's own warehouse — what makes the queue
   *  actionable rather than merely informative. */
  available: number
}

export interface FulfilmentKit {
  kit_id: string
  label: string
  template_name: string
  status: string
  location_id: string
  location_name: string
  warehouse_id: string
  warehouse_name: string
  out_with_someone: boolean
  /** Set = someone looked and the shelf was empty. Null = nobody has been to
   *  it yet. That difference is the only thing this queue stores. */
  awaiting_parts_since: string | null
  awaiting_parts_note: string | null
  shortages: FulfilmentShortage[]
  fixable_now: number
}

/** `locationId` narrows to every warehouse under that location — a
 *  convenience filter, not the unit of "where." */
export const getFulfilmentQueueApi = (locationId?: string) =>
  api.get<FulfilmentKit[]>("/inventory/fulfilment", {
    params: locationId ? { location_id: locationId } : {},
  }).then((r) => r.data)

/** `fromWarehouseId` omitted means the kit's own shelf. */
export const fulfilKitApi = ({ kitId, lines, fromWarehouseId }: {
  kitId: string
  lines: { item_id: string; qty: number }[]
  fromWarehouseId?: string | null
}) => api.post<Movement[]>(`/inventory/fulfilment/${kitId}/fulfil`, {
  lines, from_warehouse_id: fromWarehouseId ?? null,
}).then((r) => r.data)

export const setAwaitingPartsApi = ({ kitId, awaiting, note }: {
  kitId: string
  awaiting: boolean
  note?: string | null
}) => api.put<FulfilmentKit>(`/inventory/fulfilment/${kitId}/awaiting`, {
  awaiting, note: note ?? null,
}).then((r) => r.data)

/* ── equipment pickup (I2-7) ───────────────────────────────────────────── */

export interface EquipmentSearchResult {
  item_id: string
  item_name: string
  category: string
  available: number
  returnable: boolean
  description: string | null
  image_url: string | null
}

export interface TakenEquipment {
  item_id: string
  item_name: string
  qty_taken: number
  qty_returned: number
  outstanding: number
  returnable: boolean
  /** Persisted "coming back later" — survives a reload. Always false once
   *  actually returned. */
  later: boolean
}

export interface SessionEquipment {
  /** Derived from the assigned kits — ops moves them to the session's
   *  warehouse first, so that is where the instructor collects. Null when
   *  there is nothing to derive from, which is the only time the UI asks. */
  warehouse_id: string | null
  warehouse_name: string | null
  lines: TakenEquipment[]
  outstanding_count: number
}

export const getSessionEquipmentApi = (sessionId: string) =>
  api.get<SessionEquipment>(`/inventory/sessions/${sessionId}/equipment`).then((r) => r.data)

/** B3: the whole shelf at the pickup point by default. `q` is an optional
 *  narrowing filter, not a gate — omitting it still returns everything. */
export const searchEquipmentApi = ({ sessionId, q = "", warehouseId }: {
  sessionId: string
  q?: string
  warehouseId?: string | null
}) => api.get<EquipmentSearchResult[]>(`/inventory/sessions/${sessionId}/equipment/search`, {
  params: { q, ...(warehouseId ? { warehouse_id: warehouseId } : {}) },
}).then((r) => r.data)

export const takeEquipmentApi = ({ sessionId, lines, warehouseId, note }: {
  sessionId: string
  lines: { item_id: string; qty: number }[]
  warehouseId?: string | null
  note?: string | null
}) => api.post<Movement[]>(`/inventory/sessions/${sessionId}/equipment/take`, {
  lines, warehouse_id: warehouseId ?? null, note: note ?? null,
}).then((r) => r.data)

/** Lines left out stay outstanding — that is how "returning later" is
 *  recorded, because it is what actually happened. */
export const returnEquipmentApi = ({ sessionId, lines, toWarehouseId }: {
  sessionId: string
  lines: { item_id: string; qty: number }[]
  toWarehouseId?: string | null
}) => api.post<Movement[]>(`/inventory/sessions/${sessionId}/equipment/return`, {
  lines, to_warehouse_id: toWarehouseId ?? null,
}).then((r) => r.data)

/** Flags items as coming back later — or, if one was already marked
 *  returned, undoes that and flags it instead. Same toggle a kit's return
 *  report gets. */
export const markEquipmentReturnLaterApi = ({ sessionId, itemIds }: {
  sessionId: string
  itemIds: string[]
}) => api.post<void>(`/inventory/sessions/${sessionId}/equipment/return-later`, {
  item_ids: itemIds,
}).then((r) => r.data)

/* ── instructor-facing ─────────────────────────────────────────────────── */

export const getMyKitsApi = () =>
  api.get<MyKit[]>("/inventory/my-kits").then((r) => r.data)

export const getMyMerchApi = () =>
  api.get<{ item_id: string; item_name: string; qty: number; due_back_on: string | null }[]>(
    "/inventory/my-merch",
  ).then((r) => r.data)

/* ── my holdings — self-serve returns (2026-08-01) ───────────────────────── */

export const getMyHeldItemsApi = () =>
  api.get<MyHeldItem[]>("/inventory/my-holdings/items").then((r) => r.data)

export const returnMyKitApi = ({ kitId, toWarehouseId, note }: { kitId: string; toWarehouseId?: string | null; note?: string | null }) =>
  api.post<Movement>(`/inventory/my-holdings/kits/${kitId}/return`, {
    to_warehouse_id: toWarehouseId ?? null,
    note: note ?? null,
  }).then((r) => r.data)

export const returnMyItemApi = ({ itemId, qty, toWarehouseId, note }: {
  itemId: string
  qty: number
  toWarehouseId?: string | null
  note?: string | null
}) => api.post<Movement>(`/inventory/my-holdings/items/${itemId}/return`, {
  qty, to_warehouse_id: toWarehouseId ?? null, note: note ?? null,
}).then((r) => r.data)

/* ── public scan (no auth) ─────────────────────────────────────────────── */

export interface PublicKit {
  label: string
  template_name: string
  status: string
  owner: string
  contact_email: string
}

export const getPublicKitApi = (token: string) =>
  api.get<PublicKit>(`/public/kit/${token}`).then((r) => r.data)

/* ── M1: dashboard, par levels, damage quarantine & vendors ────────────── */

export const getInventoryDashboardApi = (params: {
  location_id?: string
  warehouse_id?: string
} = {}) =>
  api
    .get<InventoryDashboardData>("/inventory/dashboard", { params })
    .then((r) => r.data)

export const setStockExpectedApi = (body: {
  item_id: string
  warehouse_id: string
  expected_amount: number | null
}) => api.put<StockLevel>("/inventory/stock/expected", body).then((r) => r.data)

export const setStockExpectedBulkApi = (body: {
  levels: { item_id: string; warehouse_id: string; expected_amount: number | null }[]
}) => api.put<StockLevel[]>("/inventory/stock/expected/bulk", body).then((r) => r.data)

export const downloadExpectedTemplateApi = async () => {
  const res = await api.get("/inventory/stock/expected/template", { responseType: "blob" })
  const url = URL.createObjectURL(res.data)
  const a = document.createElement("a")
  a.href = url
  a.download = "spacepoint_par_levels_template.xlsx"
  a.click()
  URL.revokeObjectURL(url)
}

export const importExpectedLevelsApi = ({
  file,
  dryRun,
}: {
  file: File
  dryRun: boolean
}) => {
  const form = new FormData()
  form.append("file", file)
  return api
    .post<ExpectedImportResult>("/inventory/stock/expected/import", form, {
      params: { dry_run: dryRun },
    })
    .then((r) => r.data)
}

export const applyStockDamageApi = (body: {
  item_id: string
  warehouse_id: string
  action: StockDamageActionType
  qty: number
  reason: string
}) => api.post<StockDamageActionResult>("/inventory/stock/damage", body).then((r) => r.data)

export const getVendorsApi = (params: {
  q?: string
  category?: string
  active_only?: boolean
} = {}) => api.get<Vendor[]>("/inventory/vendors", { params }).then((r) => r.data)

export const getVendorsPagedApi = (params: {
  q?: string
  category?: string
  active_only?: boolean
  page?: number
  page_size?: number
} = {}) =>
  api.get<PaginatedResponse<Vendor>>("/inventory/vendors/paged", { params }).then((r) => r.data)

export const getVendorApi = (vendorId: string) =>
  api.get<VendorDetail>(`/inventory/vendors/${vendorId}`).then((r) => r.data)

export const createVendorApi = (body: {
  name: string
  category?: string | null
  country?: string | null
  city?: string | null
  address?: string | null
  website_url?: string | null
  logo_url?: string | null
  contact_name?: string | null
  contact_email?: string | null
  contact_phone?: string | null
  contact_whatsapp?: string | null
  notes?: string | null
  is_active?: boolean
}) => api.post<Vendor>("/inventory/vendors", body).then((r) => r.data)

export const updateVendorApi = ({
  id,
  ...body
}: { id: string } & Partial<Omit<Vendor, "id" | "item_count" | "created_at" | "updated_at">>) =>
  api.patch<Vendor>(`/inventory/vendors/${id}`, body).then((r) => r.data)

export const deleteVendorApi = (vendorId: string) =>
  api.delete(`/inventory/vendors/${vendorId}`).then((r) => r.data)

export const getVendorCategoriesApi = () =>
  api.get<VendorCategoryDef[]>("/inventory/vendor-categories").then((r) => r.data)

export const createVendorCategoryApi = (name: string) =>
  api.post<VendorCategoryDef>("/inventory/vendor-categories", { name }).then((r) => r.data)

export const updateVendorCategoryApi = ({ id, name }: { id: string; name: string }) =>
  api.patch<VendorCategoryDef>(`/inventory/vendor-categories/${id}`, { name }).then((r) => r.data)

export const deleteVendorCategoryApi = (id: string) =>
  api.delete(`/inventory/vendor-categories/${id}`).then((r) => r.data)

export const attachVendorItemApi = ({
  vendorId,
  ...body
}: {
  vendorId: string
  item_id: string
  vendor_sku?: string | null
  product_url?: string | null
  unit_price_aed: number
  currency?: string
  lead_time_days?: number | null
  is_preferred?: boolean
  notes?: string | null
  price_change_note?: string | null
}) => api.post<VendorItem>(`/inventory/vendors/${vendorId}/items`, body).then((r) => r.data)

export const updateVendorItemApi = ({
  vendorItemId,
  ...body
}: {
  vendorItemId: string
  vendor_sku?: string | null
  product_url?: string | null
  unit_price_aed?: number
  currency?: string
  lead_time_days?: number | null
  is_preferred?: boolean
  notes?: string | null
  price_change_note?: string | null
}) => api.patch<VendorItem>(`/inventory/vendor-items/${vendorItemId}`, body).then((r) => r.data)

export const deleteVendorItemApi = (vendorItemId: string) =>
  api.delete(`/inventory/vendor-items/${vendorItemId}`).then((r) => r.data)

export const getVendorItemPriceLogsApi = (vendorItemId: string) =>
  api
    .get<VendorItemPriceLog[]>(`/inventory/vendor-items/${vendorItemId}/price-logs`)
    .then((r) => r.data)

export const getItemVendorsApi = (itemId: string) =>
  api.get<VendorItem[]>(`/inventory/items/${itemId}/vendors`).then((r) => r.data)

export const downloadVendorImportTemplateApi = async () => {
  const res = await api.get("/inventory/vendors/import/template", { responseType: "blob" })
  const url = URL.createObjectURL(res.data)
  const a = document.createElement("a")
  a.href = url
  a.download = "spacepoint_vendors_template.xlsx"
  a.click()
  URL.revokeObjectURL(url)
}

export const importVendorItemsApi = ({
  file,
  dryRun,
}: {
  file: File
  dryRun: boolean
}) => {
  const form = new FormData()
  form.append("file", file)
  return api
    .post<VendorImportResult>("/inventory/vendors/import", form, {
      params: { dry_run: dryRun },
    })
    .then((r) => r.data)
}

/* ── M2: procurement & COO approvals ───────────────────────────────────── */

export const getProcurementSettingsApi = () =>
  api.get<ProcurementSettings>("/inventory/procurement/settings").then((r) => r.data)

export const updateProcurementSettingsApi = (body: {
  auto_approve_cap_aed: number | null
  receipt_form_url: string | null
}) => api.put<ProcurementSettings>("/inventory/procurement/settings", body).then((r) => r.data)

export const getProcurementSummaryApi = () =>
  api.get<ProcurementSummary>("/inventory/procurement/summary").then((r) => r.data)

export const checkProcurementEligibilityApi = (body: {
  request_type: ProcurementRequestType
  target_warehouse_id?: string | null
  lines: ProcurementLineInput[]
  exclude_request_id?: string | null
}) =>
  api
    .post<ProcurementEligibilityResult>("/inventory/procurement/check-eligibility", body)
    .then((r) => r.data)

export const getProcurementRequestsApi = (params: {
  status?: string
  warehouse_id?: string
  fulfillment_mode?: string
  request_type?: string
  mine?: boolean
  q?: string
} = {}) =>
  api.get<ProcurementRequestListItem[]>("/inventory/procurement", { params }).then((r) => r.data)

export const getProcurementRequestsPagedApi = (params: {
  status?: string
  warehouse_id?: string
  fulfillment_mode?: string
  request_type?: string
  mine?: boolean
  q?: string
  label?: string
  page?: number
  page_size?: number
} = {}) =>
  api
    .get<PaginatedResponse<ProcurementRequestListItem>>("/inventory/procurement/paged", { params })
    .then((r) => r.data)

export const getProcurementRequestApi = (requestId: string) =>
  api.get<ProcurementRequestDetail>(`/inventory/procurement/${requestId}`).then((r) => r.data)

export const createProcurementRequestApi = (body: {
  title: string
  request_type: ProcurementRequestType
  category?: string | null
  department?: string | null
  priority: ProcurementPriority
  target_warehouse_id?: string | null
  delivery_location?: string | null
  needed_by?: string | null
  justification?: string | null
  options_considered?: string | null
  fulfillment_mode: ProcurementFulfillmentMode
  payment_proof_url?: string | null
  lines: ProcurementLineInput[]
}) => api.post<ProcurementRequestDetail>("/inventory/procurement", body).then((r) => r.data)

export const updateProcurementRequestApi = ({
  id,
  ...body
}: {
  id: string
  title?: string
  request_type?: ProcurementRequestType
  category?: string | null
  department?: string | null
  priority?: ProcurementPriority
  target_warehouse_id?: string | null
  delivery_location?: string | null
  needed_by?: string | null
  justification?: string | null
  options_considered?: string | null
  fulfillment_mode?: ProcurementFulfillmentMode
  payment_proof_url?: string | null
  lines?: ProcurementLineInput[]
}) => api.patch<ProcurementRequestDetail>(`/inventory/procurement/${id}`, body).then((r) => r.data)

export const approveProcurementRequestApi = ({ id, note }: { id: string; note?: string | null }) =>
  api
    .post<ProcurementRequestDetail>(`/inventory/procurement/${id}/approve`, { note: note ?? null })
    .then((r) => r.data)

export const rejectProcurementRequestApi = ({ id, note }: { id: string; note: string }) =>
  api
    .post<ProcurementRequestDetail>(`/inventory/procurement/${id}/reject`, { note })
    .then((r) => r.data)

export const requestProcurementClarificationApi = ({ id, note }: { id: string; note: string }) =>
  api
    .post<ProcurementRequestDetail>(`/inventory/procurement/${id}/request-clarification`, { note })
    .then((r) => r.data)

export const resubmitProcurementRequestApi = ({
  id,
  ...body
}: {
  id: string
  note?: string | null
  title?: string
  request_type?: ProcurementRequestType
  category?: string | null
  department?: string | null
  priority?: ProcurementPriority
  target_warehouse_id?: string | null
  delivery_location?: string | null
  needed_by?: string | null
  justification?: string | null
  options_considered?: string | null
  fulfillment_mode?: ProcurementFulfillmentMode
  payment_proof_url?: string | null
  lines?: ProcurementLineInput[]
}) =>
  api.post<ProcurementRequestDetail>(`/inventory/procurement/${id}/resubmit`, body).then((r) => r.data)

export const updateProcurementProcessingApi = ({
  id,
  ...body
}: {
  id: string
  fulfillment_mode?: ProcurementFulfillmentMode
  assigned_buyer_id?: string | null
  payment_proof_url?: string | null
  mark_purchased?: boolean | null
  note?: string | null
  lines?: {
    line_id: string
    vendor_id?: string | null
    actual_unit_price_aed?: number | null
    product_url?: string | null
    notes?: string | null
    sync_vendor_price?: boolean
  }[]
}) =>
  api
    .patch<ProcurementRequestDetail>(`/inventory/procurement/${id}/processing`, body)
    .then((r) => r.data)

export const uploadProcurementReceiptApi = ({ id, file }: { id: string; file: File }) => {
  const form = new FormData()
  form.append("file", file)
  return api
    .post<ProcurementRequestDetail>(`/inventory/procurement/${id}/receipt`, form)
    .then((r) => r.data)
}

export const confirmProcurementReceiptFormApi = ({
  id,
  note,
}: {
  id: string
  note?: string | null
}) =>
  api
    .post<ProcurementRequestDetail>(`/inventory/procurement/${id}/confirm-receipt-form`, {
      note: note ?? null,
    })
    .then((r) => r.data)

export const receiveProcurementRequestApi = ({
  id,
  ...body
}: {
  id: string
  target_warehouse_id?: string | null
  note?: string | null
  mark_closed_short?: boolean
  lines: {
    line_id: string
    receive_qty: number
    actual_unit_price_aed?: number | null
    vendor_id?: string | null
    product_url?: string | null
  }[]
}) =>
  api.post<ProcurementRequestDetail>(`/inventory/procurement/${id}/receive`, body).then((r) => r.data)

export const cancelProcurementRequestApi = ({ id, note }: { id: string; note?: string | null }) =>
  api
    .post<ProcurementRequestDetail>(`/inventory/procurement/${id}/cancel`, { note: note ?? null })
    .then((r) => r.data)

export const addProcurementNoteApi = ({ id, body }: { id: string; body: string }) =>
  api.post<ProcurementRequestDetail>(`/inventory/procurement/${id}/notes`, { body }).then((r) => r.data)

export const downloadProcurementTemplateApi = async () => {
  const res = await api.get("/inventory/procurement/import/template", { responseType: "blob" })
  const url = URL.createObjectURL(res.data)
  const a = document.createElement("a")
  a.href = url
  a.download = "spacepoint_procurement_list_template.xlsx"
  a.click()
  URL.revokeObjectURL(url)
}

export const parseProcurementXlsxApi = (file: File) => {
  const form = new FormData()
  form.append("file", file)
  return api.post<ProcurementParseResult>("/inventory/procurement/parse-xlsx", form).then((r) => r.data)
}

export const updateProcurementLabelsApi = ({
  id,
  labels,
}: {
  id: string
  labels: string[]
}) =>
  api
    .patch<ProcurementRequestDetail>(`/inventory/procurement/${id}/labels`, { labels })
    .then((r) => r.data)

export const importProcurementXlsxApi = ({
  file,
  title,
  target_warehouse_id,
  fulfillment_mode,
  priority,
  justification,
  dryRun,
}: {
  file: File
  title: string
  target_warehouse_id?: string | null
  fulfillment_mode?: ProcurementFulfillmentMode
  priority?: ProcurementPriority
  justification?: string | null
  dryRun: boolean
}) => {
  const form = new FormData()
  form.append("file", file)
  form.append("title", title)
  if (target_warehouse_id) form.append("target_warehouse_id", target_warehouse_id)
  if (fulfillment_mode) form.append("fulfillment_mode", fulfillment_mode)
  if (priority) form.append("priority", priority)
  if (justification) form.append("justification", justification)
  return api
    .post<ProcurementImportResult>("/inventory/procurement/import", form, {
      params: { dry_run: dryRun },
    })
    .then((r) => r.data)
}

/* ── M3: Clients Hub ───────────────────────────────────────────────────── */

export const getClientIndividualsApi = (params: {
  q?: string
  clients_only?: boolean
  stage?: "all" | "client" | "lead"
} = {}) =>
  api.get<ClientIndividual[]>("/inventory/clients/individuals", { params }).then((r) => r.data)

export const getClientIndividualsPagedApi = (params: {
  q?: string
  clients_only?: boolean
  stage?: "all" | "client" | "lead"
  page?: number
  page_size?: number
} = {}) =>
  api
    .get<PaginatedResponse<ClientIndividual>>("/inventory/clients/individuals/paged", { params })
    .then((r) => r.data)

export const getClientIndividualApi = (contactId: string) =>
  api.get<ClientIndividualDetail>(`/inventory/clients/individuals/${contactId}`).then((r) => r.data)

export const createClientIndividualApi = (body: {
  full_name: string
  email?: string | null
  primary_phone_e164?: string | null
  whatsapp_e164?: string | null
  country?: string | null
  city?: string | null
  trn?: string | null
  billing_address?: string | null
  organization_id?: string | null
  organization_name?: string | null
  notes?: string | null
  client_stage?: "lead" | "client"
}) => api.post<ClientIndividualDetail>("/inventory/clients/individuals", body).then((r) => r.data)

export const updateClientIndividualApi = ({
  id,
  ...body
}: {
  id: string
  full_name?: string
  email?: string | null
  primary_phone_e164?: string | null
  whatsapp_e164?: string | null
  country?: string | null
  city?: string | null
  trn?: string | null
  billing_address?: string | null
  organization_id?: string | null
  organization_name?: string | null
  notes?: string | null
  lifecycle_stage?: string
  client_stage?: "lead" | "client"
}) =>
  api.patch<ClientIndividualDetail>(`/inventory/clients/individuals/${id}`, body).then((r) => r.data)

export const deleteClientIndividualApi = (
  contactId: string,
  params?: { mode?: "hard" | "hide"; delete_records?: boolean },
) =>
  api.delete(`/inventory/clients/individuals/${contactId}`, { params }).then((r) => r.data)

export const getClientOrganizationsApi = (params: { q?: string } = {}) =>
  api.get<ClientOrganization[]>("/inventory/clients/organizations", { params }).then((r) => r.data)

export const getClientOrganizationApi = (orgId: string) =>
  api.get<ClientOrganizationDetail>(`/inventory/clients/organizations/${orgId}`).then((r) => r.data)

export const createClientOrganizationApi = (body: {
  name_latin: string
  name_arabic?: string | null
  org_type?: string
  country?: string | null
  city?: string | null
  trn?: string | null
  billing_address?: string | null
  billing_email?: string | null
  billing_phone?: string | null
  commercial_notes?: string | null
  primary_contact_id?: string | null
}) =>
  api.post<ClientOrganizationDetail>("/inventory/clients/organizations", body).then((r) => r.data)

export const updateClientOrganizationApi = ({
  id,
  ...body
}: {
  id: string
  name_latin?: string
  name_arabic?: string | null
  org_type?: string
  country?: string | null
  city?: string | null
  trn?: string | null
  billing_address?: string | null
  billing_email?: string | null
  billing_phone?: string | null
  commercial_notes?: string | null
  primary_contact_id?: string | null
}) =>
  api.patch<ClientOrganizationDetail>(`/inventory/clients/organizations/${id}`, body).then((r) => r.data)

/* ── M3: Commercial PDF Documents ──────────────────────────────────────── */

export const getCommercialSettingsApi = () =>
  api.get<CommercialSettings>("/inventory/commercial-docs/settings").then((r) => r.data)

export const updateCommercialSettingsApi = (body: Partial<CommercialSettings>) =>
  api.put<CommercialSettings>("/inventory/commercial-docs/settings", body).then((r) => r.data)

export const uploadCommercialStampApi = (file: File) => {
  const form = new FormData()
  form.append("file", file)
  return api
    .put<CommercialSettings>("/inventory/commercial-docs/settings/stamp", form)
    .then((r) => r.data)
}

export const deleteCommercialStampApi = () =>
  api.delete<CommercialSettings>("/inventory/commercial-docs/settings/stamp").then((r) => r.data)

export const uploadCommercialSignatureApi = (file: File) => {
  const form = new FormData()
  form.append("file", file)
  return api
    .put<CommercialSettings>("/inventory/commercial-docs/settings/signature", form)
    .then((r) => r.data)
}

export const deleteCommercialSignatureApi = () =>
  api.delete<CommercialSettings>("/inventory/commercial-docs/settings/signature").then((r) => r.data)

export const getCommercialDocsApi = (params: {
  doc_type?: string
  status?: string
  q?: string
  contact_id?: string
  organization_id?: string
  shop_order_id?: string
  website_lead_id?: string
} = {}) =>
  api.get<CommercialDocument[]>("/inventory/commercial-docs", { params }).then((r) => r.data)

export const getCommercialDocsPagedApi = (params: {
  doc_type?: string
  status?: string
  q?: string
  contact_id?: string
  organization_id?: string
  shop_order_id?: string
  website_lead_id?: string
  page?: number
  page_size?: number
} = {}) =>
  api
    .get<PaginatedResponse<CommercialDocument>>("/inventory/commercial-docs/paged", { params })
    .then((r) => r.data)

export const getCommercialDocApi = (docId: string) =>
  api.get<CommercialDocumentDetail>(`/inventory/commercial-docs/${docId}`).then((r) => r.data)

export const createCommercialDocApi = (body: {
  doc_type: CommercialDocType
  doc_number?: string | null
  status?: CommercialDocStatus
  title?: string | null
  contact_id?: string | null
  organization_id?: string | null
  shop_order_id?: string | null
  website_lead_id?: string | null
  client_name?: string | null
  client_organization_name?: string | null
  client_trn?: string | null
  client_email?: string | null
  client_phone?: string | null
  client_address?: string | null
  issue_date?: string | null
  due_or_valid_date?: string | null
  vat_rate_pct?: number
  payment_method?: string | null
  payment_reference?: string | null
  intro_text?: string | null
  payment_terms?: string | null
  terms_conditions?: string | null
  notes?: string | null
  include_stamp?: boolean
  include_signature?: boolean
  include_bank_details?: boolean
  lines: CommercialDocLineInput[]
}) =>
  api.post<CommercialDocumentDetail>("/inventory/commercial-docs", body).then((r) => r.data)

export const updateCommercialDocApi = ({
  id,
  ...body
}: {
  id: string
  doc_number?: string
  status?: CommercialDocStatus
  title?: string | null
  contact_id?: string | null
  organization_id?: string | null
  client_name?: string
  client_organization_name?: string | null
  client_trn?: string | null
  client_email?: string | null
  client_phone?: string | null
  client_address?: string | null
  issue_date?: string
  due_or_valid_date?: string | null
  vat_rate_pct?: number
  payment_method?: string | null
  payment_reference?: string | null
  intro_text?: string | null
  payment_terms?: string | null
  terms_conditions?: string | null
  notes?: string | null
  include_stamp?: boolean
  include_signature?: boolean
  include_bank_details?: boolean
  lines?: CommercialDocLineInput[]
}) =>
  api.patch<CommercialDocumentDetail>(`/inventory/commercial-docs/${id}`, body).then((r) => r.data)

export const deleteCommercialDocApi = (docId: string) =>
  api.delete(`/inventory/commercial-docs/${docId}`).then((r) => r.data)

export const convertCommercialDocApi = ({
  id,
  ...body
}: {
  id: string
  target_type: "invoice" | "receipt"
  payment_method?: string | null
  payment_reference?: string | null
  due_or_valid_date?: string | null
  notes?: string | null
}) =>
  api
    .post<CommercialDocumentDetail>(`/inventory/commercial-docs/${id}/convert`, body)
    .then((r) => r.data)

export const previewCommercialDocPdfApi = async (body: {
  doc_type: CommercialDocType
  doc_number?: string | null
  status?: CommercialDocStatus
  title?: string | null
  contact_id?: string | null
  organization_id?: string | null
  shop_order_id?: string | null
  client_name?: string | null
  client_organization_name?: string | null
  client_trn?: string | null
  client_email?: string | null
  client_phone?: string | null
  client_address?: string | null
  issue_date?: string | null
  due_or_valid_date?: string | null
  vat_rate_pct?: number
  payment_method?: string | null
  payment_reference?: string | null
  intro_text?: string | null
  payment_terms?: string | null
  terms_conditions?: string | null
  notes?: string | null
  include_stamp?: boolean
  include_signature?: boolean
  include_bank_details?: boolean
  lines: CommercialDocLineInput[]
}) => {
  const res = await api.post("/inventory/commercial-docs/preview-pdf", body, {
    responseType: "blob",
  })
  const url = URL.createObjectURL(res.data)
  window.open(url, "_blank", "noopener,noreferrer")
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export const openCommercialDocPdfApi = async ({
  id,
  docNumber,
  download = false,
}: {
  id: string
  docNumber: string
  download?: boolean
}) => {
  const res = await api.get(`/inventory/commercial-docs/${id}/pdf`, {
    params: { download },
    responseType: "blob",
  })
  const url = URL.createObjectURL(res.data)
  if (download) {
    const a = document.createElement("a")
    a.href = url
    a.download = `${docNumber}.pdf`
    a.click()
    URL.revokeObjectURL(url)
  } else {
    window.open(url, "_blank", "noopener,noreferrer")
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}

/* ── Shop Delivery Options, Providers, Checkout Policy & Store Visibility ─ */

export const getLogisticsSettingsApi = () =>
  api.get<ShopLogisticsSettings>("/inventory/logistics/settings").then((r) => r.data)

export const updateLogisticsSettingsApi = (body: {
  store_visible?: boolean
  config?: ShopLogisticsConfig
}) => api.put<ShopLogisticsSettings>("/inventory/logistics/settings", body).then((r) => r.data)

export const simulateLogisticsApi = (body: {
  order_subtotal_aed: number
  weight_kg: number
  delivery_option_id: string
  is_remote: boolean
}) => api.post<LogisticsSimulationResult>("/inventory/logistics/simulate", body).then((r) => r.data)

/* ── M5: Hardware Coverage (Warranty & Care+) & Support Tickets ──────────── */

export const getCoverageTiersApi = () =>
  api.get<CoverageTiersConfig>("/inventory/coverages/tiers").then((r) => r.data)

export const updateCoverageTiersApi = (tiers: CoverageTierConfig[]) =>
  api.put<CoverageTiersConfig>("/inventory/coverages/tiers", { tiers }).then((r) => r.data)

export const getCoveragesApi = (params: {
  plan_tier?: string
  status?: string
  expiring_days?: number
  q?: string
} = {}) =>
  api.get<HardwareCoverage[]>("/inventory/coverages", { params }).then((r) => r.data)

export const getCoveragesPagedApi = (params: {
  plan_tier?: string
  status?: string
  expiring_days?: number
  q?: string
  page?: number
  page_size?: number
} = {}) =>
  api
    .get<PaginatedResponse<HardwareCoverage>>("/inventory/coverages/paged", { params })
    .then((r) => r.data)

export const getCoverageApi = (id: string) =>
  api.get<HardwareCoverageDetail>(`/inventory/coverages/${id}`).then((r) => r.data)

export const createCoverageApi = (body: {
  kit_id?: string | null
  serial_number: string
  product_name: string
  plan_tier: CoveragePlanTier
  contact_id?: string | null
  organization_id?: string | null
  shop_order_id?: string | null
  purchase_date?: string | null
  warranty_expires_at?: string | null
  verification_deadline?: string | null
  care_plus_expires_at?: string | null
  max_incidents?: number | null
  service_fee_aed?: number | null
  annual_inspection_included?: boolean | null
  notes?: string | null
}) => api.post<HardwareCoverageDetail>("/inventory/coverages", body).then((r) => r.data)

export const updateCoverageApi = ({
  id,
  ...body
}: {
  id: string
  serial_number?: string
  product_name?: string
  contact_id?: string | null
  organization_id?: string | null
  plan_tier?: CoveragePlanTier
  status?: CoverageStatus
  purchase_date?: string | null
  warranty_expires_at?: string | null
  verification_deadline?: string | null
  care_plus_expires_at?: string | null
  max_incidents?: number | null
  incidents_used?: number | null
  service_fee_aed?: number | null
  annual_inspection_included?: boolean | null
  notes?: string | null
}) => api.patch<HardwareCoverageDetail>(`/inventory/coverages/${id}`, body).then((r) => r.data)

export const deleteCoverageApi = (id: string) =>
  api.delete(`/inventory/coverages/${id}`).then(() => undefined)

export const recordCoverageIncidentApi = ({
  coverageId,
  ...body
}: {
  coverageId: string
  ticket_id?: string | null
  incident_type: CoverageIncidentType
  counts_toward_allowance?: boolean
  service_fee_aed?: number | null
  summary: string
  resolution_notes?: string | null
}) =>
  api
    .post<HardwareCoverageDetail>(`/inventory/coverages/${coverageId}/incidents`, body)
    .then((r) => r.data)

export const createCoverageRenewalQuoteApi = ({
  coverageId,
  ...body
}: {
  coverageId: string
  plan_tier: string
  renewal_price_aed: number
  notes?: string | null
}) =>
  api
    .post<CommercialDocumentDetail>(`/inventory/coverages/${coverageId}/renewal-quote`, body)
    .then((r) => r.data)

export const renewCoverageApi = ({
  coverageId,
  ...body
}: {
  coverageId: string
  plan_tier: string
  months?: number
  notes?: string | null
}) =>
  api.post<HardwareCoverageDetail>(`/inventory/coverages/${coverageId}/renew`, body).then((r) => r.data)

export const getSupportTicketsApi = (params: {
  status?: string
  priority?: string
  q?: string
} = {}) =>
  api.get<SupportTicket[]>("/inventory/tickets", { params }).then((r) => r.data)

export const getSupportTicketsPagedApi = (params: {
  status?: string
  priority?: string
  q?: string
  label?: string
  page?: number
  page_size?: number
} = {}) =>
  api
    .get<PaginatedResponse<SupportTicket>>("/inventory/tickets/paged", { params })
    .then((r) => r.data)

export const getSupportTicketApi = (id: string) =>
  api.get<SupportTicketDetail>(`/inventory/tickets/${id}`).then((r) => r.data)

export const createSupportTicketApi = (body: {
  subject: string
  category: TicketCategory
  priority: TicketPriority
  customer_name: string
  customer_email: string
  customer_phone?: string | null
  organization_name?: string | null
  contact_id?: string | null
  organization_id?: string | null
  shop_order_id?: string | null
  order_number_ref?: string | null
  serial_number_ref?: string | null
  labels?: string[]
  initial_message: string
}) => api.post<SupportTicketDetail>("/inventory/tickets", body).then((r) => r.data)

export const updateSupportTicketApi = ({
  id,
  ...body
}: {
  id: string
  status?: TicketStatus
  priority?: TicketPriority
  category?: TicketCategory
  labels?: string[]
  order_number_ref?: string | null
  serial_number_ref?: string | null
}) => api.patch<SupportTicketDetail>(`/inventory/tickets/${id}`, body).then((r) => r.data)

export const deleteSupportTicketApi = (id: string) =>
  api.delete(`/inventory/tickets/${id}`).then(() => undefined)

export const postSupportTicketMessageApi = ({
  ticketId,
  body,
  is_internal_note,
}: {
  ticketId: string
  body: string
  is_internal_note: boolean
}) =>
  api
    .post<SupportTicketDetail>(`/inventory/tickets/${ticketId}/messages`, {
      body,
      is_internal_note,
    })
    .then((r) => r.data)

export const uploadSupportTicketAttachmentApi = ({
  ticketId,
  file,
}: {
  ticketId: string
  file: File
}) => {
  const fd = new FormData()
  fd.append("file", file)
  return api
    .post<SupportTicketDetail>(`/inventory/tickets/${ticketId}/attachments`, fd, {
      headers: { "Content-Type": "multipart/form-data" },
    })
    .then((r) => r.data)
}

export const processSupportTicketRmaApi = ({
  ticketId,
  ...body
}: {
  ticketId: string
  rma_action: RmaAction
  warehouse_id: string
  kit_id?: string | null
  replacement_kit_id?: string | null
  item_id?: string | null
  qty?: number
  consume_care_plus_incident?: boolean
  notes?: string | null
}) =>
  api.post<SupportTicketDetail>(`/inventory/tickets/${ticketId}/rma`, body).then((r) => r.data)
