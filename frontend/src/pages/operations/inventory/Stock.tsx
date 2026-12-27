import { useEffect, useMemo, useState } from "react"
import { Link } from "@tanstack/react-router"
import { useQuery } from "@tanstack/react-query"
import { AlertTriangle, ArrowLeftRight, Box, Boxes, ChevronDown, ChevronUp, ClipboardList, Clock, FileSpreadsheet, FileText, ImageOff, MapPin, Pencil, RotateCcw, Search, Tag, Users } from "lucide-react"
import type { Item, StockHeld, StockLevel } from "@/types/inventory"
import {
  getHeldStockApi,
  getItemCategoriesApi,
  getItemsApi,
  getLocationsApi,
  getOverdueApi,
  getStockApi,
  getWarehouseBoxesApi,
  getWarehouseCabinsApi,
  getWarehousesApi,
} from "@/api/inventory"
import { PaginationBar } from "@/components/ui/PaginationBar"
import { DEFAULT_PAGE_SIZE } from "@/types/pagination"
import { useAuth } from "@/context/AuthContext"
import { Field, Spinner } from "@/pages/admin/components/common"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PdfViewer } from "@/components/documents/PdfViewer"
import { ExpectedLevelsImportModal } from "@/pages/operations/inventory/ExpectedLevelsImportModal"
import { ItemCabinsModal } from "@/pages/operations/inventory/ItemCabinsModal"
import { MoveStockModal } from "@/pages/operations/inventory/MoveStockModal"
import { EditHeldStockModal } from "@/pages/operations/inventory/EditHeldStockModal"
import { ReturnHeldStockModal } from "@/pages/operations/inventory/ReturnHeldStockModal"
import { StockCountModal } from "@/pages/operations/inventory/StockCountModal"
import { StockDamageModal } from "@/pages/operations/inventory/StockDamageModal"
import { VariantsModal } from "@/pages/operations/inventory/VariantsModal"
import { WarehouseStockTakeModal } from "@/pages/operations/inventory/WarehouseStockTakeModal"

/** One card per item — "how many do we own, and where" — with location and
 *  warehouse as filters rather than the unit of grouping. A warehouse filter
 *  swaps the headline number for that warehouse's count and drops cards with
 *  nothing there; it doesn't change what a card *is*. */
export default function Stock() {
  const { activeRole } = useAuth()
  const canManage = activeRole !== "storekeeper"
  const [locationId, setLocationId] = useState("")
  const [warehouseId, setWarehouseId] = useState("")
  const [cabinId, setCabinId] = useState("")
  const [boxId, setBoxId] = useState("")
  const [category, setCategory] = useState("")
  const [subcategory, setSubcategory] = useState("")
  const [search, setSearch] = useState("")
  const [onlyInStock, setOnlyInStock] = useState(false)
  const [onlyOutOfStock, setOnlyOutOfStock] = useState(false)
  const [onlyUnstocked, setOnlyUnstocked] = useState(false)
  const [onlyBelowExpected, setOnlyBelowExpected] = useState(false)
  const [onlyDamaged, setOnlyDamaged] = useState(false)
  const [onlyWithPeople, setOnlyWithPeople] = useState(false)
  const [view, setView] = useState<"shelves" | "people">("shelves")
  const [peopleSearch, setPeopleSearch] = useState("")
  const [peopleOverdueOnly, setPeopleOverdueOnly] = useState(false)
  const [editingHolding, setEditingHolding] = useState<StockHeld | null>(null)
  const [returningHolding, setReturningHolding] = useState<StockHeld | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [overdueExpanded, setOverdueExpanded] = useState(false)
  const [counting, setCounting] = useState<{ itemId: string; itemName: string } | null>(null)
  const [damaging, setDamaging] = useState<{ itemId: string; itemName: string } | null>(null)
  const [importExpectedOpen, setImportExpectedOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [stockTakeOpen, setStockTakeOpen] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const [viewingGroup, setViewingGroup] = useState<string | null>(null)
  const [managingCabinsItem, setManagingCabinsItem] = useState<Item | null>(null)
  const [viewingPdf, setViewingPdf] = useState<{ url: string; title: string } | null>(null)

  const { data: locations = [] } = useQuery({ queryKey: ["inv-locations"], queryFn: () => getLocationsApi() })
  const { data: warehouses = [] } = useQuery({ queryKey: ["inv-warehouses-all"], queryFn: () => getWarehousesApi() })
  const { data: warehouseCabins = [] } = useQuery({
    queryKey: ["inv-warehouse-cabins", warehouseId],
    queryFn: () => getWarehouseCabinsApi(warehouseId),
    enabled: !!warehouseId,
  })
  const { data: warehouseBoxes = [] } = useQuery({
    queryKey: ["inv-warehouse-boxes", warehouseId],
    queryFn: () => getWarehouseBoxesApi(warehouseId),
    enabled: !!warehouseId,
  })
  const { data: categories = [] } = useQuery({ queryKey: ["inv-categories"], queryFn: () => getItemCategoriesApi() })
  // Unfiltered — location/warehouse/category/search all narrow client-side,
  // so switching a filter never needs a second round trip.
  const { data: stock = [], isLoading } = useQuery<StockLevel[]>({
    queryKey: ["inv-stock", "all"], queryFn: () => getStockApi(),
  })
  const { data: heldStock = [], isLoading: heldLoading } = useQuery<StockHeld[]>({
    queryKey: ["inv-stock-held", "all"], queryFn: () => getHeldStockApi(),
  })
  const { data: items = [] } = useQuery({ queryKey: ["inv-items"], queryFn: () => getItemsApi() })
  const { data: overdue = [] } = useQuery({ queryKey: ["inv-overdue"], queryFn: getOverdueApi })

  const warehousesForLocation = locationId ? warehouses.filter((w) => w.location_id === locationId) : warehouses

  const selectedCategoryDef = useMemo(
    () => categories.find((c) => c.name === category),
    [categories, category],
  )
  const availableSubcategories = selectedCategoryDef?.subcategories ?? []

  const heldQtyByItem = useMemo(() => {
    const map = new Map<string, number>()
    for (const h of heldStock) map.set(h.item_id, (map.get(h.item_id) ?? 0) + h.qty)
    return map
  }, [heldStock])

  const totalUnitsWithPeople = useMemo(
    () => heldStock.reduce((sum, h) => sum + h.qty, 0),
    [heldStock],
  )

  const peopleGroups = useMemo(() => {
    const q = peopleSearch.trim().toLowerCase()
    const today = new Date().toISOString().slice(0, 10)
    const filtered = heldStock.filter((h) => {
      if (peopleOverdueOnly && (!h.due_back_on || h.due_back_on >= today)) return false
      if (!q) return true
      return (
        h.user_name.toLowerCase().includes(q) ||
        h.item_name.toLowerCase().includes(q) ||
        (h.last_from_warehouse_name ?? "").toLowerCase().includes(q)
      )
    })
    const byUser = new Map<string, { userId: string; userName: string; totalQty: number; items: StockHeld[] }>()
    for (const h of filtered) {
      const entry = byUser.get(h.user_id) ?? { userId: h.user_id, userName: h.user_name, totalQty: 0, items: [] }
      entry.totalQty += h.qty
      entry.items.push(h)
      byUser.set(h.user_id, entry)
    }
    return Array.from(byUser.values()).sort((a, b) => a.userName.localeCompare(b.userName))
  }, [heldStock, peopleSearch, peopleOverdueOnly])

  const cards = useMemo(() => {
    const rowsByItem = new Map<string, StockLevel[]>()
    for (const s of stock) {
      const rows = rowsByItem.get(s.item_id)
      if (rows) rows.push(s)
      else rowsByItem.set(s.item_id, [s])
    }

    const inScope = (level: StockLevel) => {
      if (warehouseId) {
        if (level.warehouse_id !== warehouseId) return false
        const itemCabins = level.cabins ?? []
        if (cabinId) {
          if (cabinId === "unassigned") {
            return itemCabins.length === 0
          }
          const matchesCabin = itemCabins.some((c) => c.cabin_id === cabinId)
          if (!matchesCabin) return false
          if (boxId) {
            if (boxId === "loose") {
              return itemCabins.some((c) => c.cabin_id === cabinId && !c.box_id)
            }
            return itemCabins.some((c) => c.cabin_id === cabinId && c.box_id === boxId)
          }
          return true
        }
        if (boxId) {
          if (boxId === "loose") {
            return itemCabins.some((c) => !c.box_id)
          }
          return itemCabins.some((c) => c.box_id === boxId)
        }
        return true
      }
      if (locationId) return level.location_id === locationId
      return true
    }

    const perItem = items
      .filter((item) => !category || item.category === category)
      .filter((item) => !subcategory || item.subcategory === subcategory)
      .filter((item) => !search.trim() || item.name.toLowerCase().includes(search.trim().toLowerCase()))
      .map((item) => {
        const allRows = rowsByItem.get(item.id) ?? []
        const scopedRows = allRows.filter(inScope)
        const byLocation = new Map<string, { name: string; qty: number }>()
        for (const r of scopedRows) {
          const entry = byLocation.get(r.location_id) ?? { name: r.location_name, qty: 0 }
          entry.qty += r.qty
          byLocation.set(r.location_id, entry)
        }
        const cabinSummary: { name: string; box_name?: string | null }[] = []
        for (const r of scopedRows) {
          for (const c of r.cabins ?? []) {
            const key = c.box_name ? `${c.cabin_name} › ${c.box_name}` : c.cabin_name
            if (!cabinSummary.some((existing) => (existing.box_name ? `${existing.name} › ${existing.box_name}` : existing.name) === key)) {
              cabinSummary.push({ name: c.cabin_name, box_name: c.box_name })
            }
          }
        }
        return {
          item,
          total: scopedRows.reduce((sum, r) => sum + r.qty, 0),
          heldTotal: heldQtyByItem.get(item.id) ?? 0,
          damagedTotal: scopedRows.reduce((sum, r) => sum + (r.damaged_qty ?? 0), 0),
          shortfallTotal: scopedRows.reduce((sum, r) => sum + (r.shortfall ?? 0), 0),
          expectedTotal: scopedRows.some((r) => r.expected_amount != null)
            ? scopedRows.reduce((sum, r) => sum + (r.expected_amount ?? 0), 0)
            : null,
          hasRowsInScope: scopedRows.length > 0,
          stockedAnywhere: allRows.length > 0,
          breakdown: Array.from(byLocation.values()).sort((a, b) => b.qty - a.qty),
          cabins: cabinSummary,
        }
      })

    // Sized/variant merchandise browses as one card summing every size —
    // "not stocked anywhere"/"out of stock" and the location/warehouse scope
    // all roll up across the group rather than applying per size.
    const byGroup = new Map<string, typeof perItem>()
    const singles: typeof perItem = []
    for (const entry of perItem) {
      if (entry.item.variant_group) {
        const members = byGroup.get(entry.item.variant_group)
        if (members) members.push(entry)
        else byGroup.set(entry.item.variant_group, [entry])
      } else {
        singles.push(entry)
      }
    }

    const groupCards = Array.from(byGroup.entries()).map(([groupName, members]) => {
      const sorted = [...members].sort((a, b) => a.item.name.localeCompare(b.item.name))
      const byLocation = new Map<string, { name: string; qty: number }>()
      for (const m of sorted) for (const b of m.breakdown) {
        const entry = byLocation.get(b.name) ?? { name: b.name, qty: 0 }
        entry.qty += b.qty
        byLocation.set(b.name, entry)
      }
      const cabinSummary: { name: string; box_name?: string | null }[] = []
      for (const m of sorted) {
        for (const c of m.cabins) {
          const key = c.box_name ? `${c.name} › ${c.box_name}` : c.name
          if (!cabinSummary.some((existing) => (existing.box_name ? `${existing.name} › ${existing.box_name}` : existing.name) === key)) {
            cabinSummary.push(c)
          }
        }
      }
      return {
        kind: "group" as const,
        groupName,
        representative: sorted[0].item,
        memberCount: sorted.length,
        total: sorted.reduce((sum, m) => sum + m.total, 0),
        heldTotal: sorted.reduce((sum, m) => sum + m.heldTotal, 0),
        damagedTotal: sorted.reduce((sum, m) => sum + m.damagedTotal, 0),
        shortfallTotal: sorted.reduce((sum, m) => sum + m.shortfallTotal, 0),
        expectedTotal: sorted.some((m) => m.expectedTotal != null)
          ? sorted.reduce((sum, m) => sum + (m.expectedTotal ?? 0), 0)
          : null,
        hasRowsInScope: sorted.some((m) => m.hasRowsInScope),
        stockedAnywhere: sorted.some((m) => m.stockedAnywhere),
        breakdown: Array.from(byLocation.values()).sort((a, b) => b.qty - a.qty),
        cabins: cabinSummary,
      }
    })
    const singleCards = singles.map((entry) => ({ kind: "single" as const, ...entry }))

    return [...groupCards, ...singleCards]
      .filter((c) => {
        if (onlyUnstocked && c.stockedAnywhere) return false
        if (onlyInStock && c.total <= 0) return false
        if ((locationId || warehouseId) && !c.hasRowsInScope) return false
        if (onlyOutOfStock && !(c.hasRowsInScope && c.total === 0)) return false
        if (onlyBelowExpected && c.shortfallTotal <= 0) return false
        if (onlyDamaged && c.damagedTotal <= 0) return false
        if (onlyWithPeople && c.heldTotal <= 0) return false
        return true
      })
      .sort((a, b) => {
        const nameA = a.kind === "group" ? a.groupName : a.item.name
        const nameB = b.kind === "group" ? b.groupName : b.item.name
        return nameA.localeCompare(nameB)
      })
  }, [items, stock, heldQtyByItem, category, subcategory, search, locationId, warehouseId, cabinId, boxId, onlyInStock, onlyOutOfStock, onlyUnstocked, onlyBelowExpected, onlyDamaged, onlyWithPeople])

  useEffect(() => {
    setPage(1)
  }, [category, subcategory, search, locationId, warehouseId, cabinId, boxId, onlyInStock, onlyOutOfStock, onlyUnstocked, onlyBelowExpected, onlyDamaged, onlyWithPeople])

  const totalPages = Math.max(1, Math.ceil(cards.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedCards = cards.slice((safePage - 1) * pageSize, safePage * pageSize)

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-bold text-foreground tracking-tight">Stock</h1>
          <p className="text-sm text-muted-foreground mt-0.5">What we own, and where it is</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {canManage && (
            <button
              onClick={() => setImportExpectedOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-4 border border-border text-foreground text-sm font-medium rounded-[10px] hover:bg-muted transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet size={14} /> Import par levels
            </button>
          )}
          <button
            onClick={() => setMoveOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-4 border border-border text-foreground text-sm font-medium rounded-[10px] hover:bg-muted transition-colors whitespace-nowrap cursor-pointer"
          >
            <ArrowLeftRight size={14} /> Transfer / receive
          </button>
          <button
            onClick={() => setStockTakeOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-4 border border-border text-foreground text-sm font-medium rounded-[10px] hover:bg-muted transition-colors whitespace-nowrap cursor-pointer"
          >
            <ClipboardList size={14} /> Stock take
          </button>
          <button
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-4 bg-primary text-primary-foreground text-sm font-medium rounded-[10px] hover:opacity-90 transition-colors whitespace-nowrap cursor-pointer"
          >
            Record a count
          </button>
        </div>
      </div>

      {overdue.length > 0 && (
        <div className="rounded-[10px] border border-rose-600/30 bg-rose-600/5 p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <p className="flex items-center gap-2 text-sm font-semibold text-rose-700 dark:text-rose-400">
                <Clock size={15} /> {overdue.length} thing{overdue.length === 1 ? "" : "s"} overdue
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Issued with a return date that has passed and not yet returned.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOverdueExpanded((v) => !v)}
              className="inline-flex items-center gap-1.5 h-8 px-3 border border-rose-600/30 bg-background text-rose-700 dark:text-rose-400 text-xs font-semibold rounded-[10px] hover:bg-rose-600/10 cursor-pointer"
            >
              {overdueExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              {overdueExpanded ? "Hide list" : "View overdue list"}
            </button>
          </div>
          {overdueExpanded && (
            <div className="overflow-x-auto border border-rose-600/20 rounded-[10px] bg-card">
              <table className="w-full text-sm text-left">
                <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Subject</th>
                    <th className="px-3 py-2 font-semibold">Holder</th>
                    <th className="px-3 py-2 font-semibold">From</th>
                    <th className="px-3 py-2 font-semibold">Due Back</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {overdue.map((od) => (
                    <tr key={od.id}>
                      <td className="px-3 py-2 font-semibold text-foreground">
                        {od.kit_id ? (
                          <Link
                            to="/operations/inventory/kits/$kitId"
                            params={{ kitId: od.kit_id }}
                            className="font-mono text-primary hover:underline"
                          >
                            {od.kit_label || od.kit_id}
                          </Link>
                        ) : (
                          <span>{od.qty ?? 1} × {od.item_name || od.item_id}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-foreground">{od.to_user_name || "—"}</td>
                      <td className="px-3 py-2 text-muted-foreground">{od.from_warehouse_name || "—"}</td>
                      <td className="px-3 py-2 text-xs text-rose-700 dark:text-rose-400 font-semibold tabular-nums">
                        {od.due_back_on || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="flex items-center gap-1.5 p-1 bg-muted rounded-xl w-fit">
        <button
          type="button"
          onClick={() => setView("shelves")}
          className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
            view === "shelves" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Boxes size={13} /> On shelves
        </button>
        <button
          type="button"
          onClick={() => setView("people")}
          className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
            view === "people" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Users size={13} /> With people
          {totalUnitsWithPeople > 0 && (
            <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-amber-600/15 text-amber-700 dark:text-amber-400 text-[11px] font-semibold tabular-nums">
              {totalUnitsWithPeople}
            </span>
          )}
        </button>
      </div>

      {view === "people" ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-end gap-3 flex-wrap">
            <Field label="Search person or item" className="w-full sm:w-72">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={peopleSearch}
                  onChange={(e) => setPeopleSearch(e.target.value)}
                  placeholder="Name, item, warehouse…"
                  className="h-9 w-full pl-8 pr-3 border border-border bg-background text-foreground rounded-xl text-sm"
                />
              </div>
            </Field>
            <label className="flex items-center gap-1.5 h-9 text-sm text-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={peopleOverdueOnly}
                onChange={(e) => setPeopleOverdueOnly(e.target.checked)}
              />
              Overdue only
            </label>
          </div>

          {heldLoading ? <Spinner /> : peopleGroups.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 h-40 border border-dashed border-border rounded-2xl text-center px-6">
              <Users size={20} className="text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                {heldStock.length === 0
                  ? "No stock is currently assigned to anyone."
                  : "No held stock matches these filters."}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {peopleGroups.map((group) => (
                <div key={group.userId} className="rounded-[10px] border border-border bg-card overflow-hidden">
                  <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-muted/40 border-b border-border">
                    <p className="text-sm font-semibold text-foreground flex items-center gap-2">
                      <Users size={14} className="text-muted-foreground" />
                      {group.userName}
                    </p>
                    <span className="text-xs font-medium text-muted-foreground tabular-nums">
                      {group.totalQty} unit{group.totalQty === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="divide-y divide-border">
                    {group.items.map((h) => {
                      const isOverdue = !!h.due_back_on && h.due_back_on < new Date().toISOString().slice(0, 10)
                      const assignedLabel = h.assigned_at
                        ? new Date(h.assigned_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
                        : null
                      return (
                        <div
                          key={`${h.user_id}-${h.item_id}`}
                          onClick={() => setEditingHolding(h)}
                          className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-muted/30 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-foreground truncate">
                              {h.item_name}
                              {h.variant_label && (
                                <span className="ml-1.5 text-xs font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                                  {h.variant_label}
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              <span className="font-semibold text-foreground tabular-nums">{h.qty}</span> unit{h.qty === 1 ? "" : "s"}
                              {h.last_from_warehouse_name ? ` · from ${h.last_from_warehouse_name}` : ""}
                              {assignedLabel ? ` · assigned ${assignedLabel}` : ""}
                              {h.due_back_on && (
                                <span className={isOverdue ? " text-rose-700 dark:text-rose-400 font-semibold" : ""}>
                                  {" "}· due {h.due_back_on}{isOverdue ? " (overdue)" : ""}
                                </span>
                              )}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                setEditingHolding(h)
                              }}
                              className="inline-flex items-center gap-1.5 h-8 px-2.5 border border-border bg-background text-foreground text-xs font-medium rounded-[10px] hover:bg-muted/60 transition-colors cursor-pointer"
                            >
                              <Pencil size={12} /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                setReturningHolding(h)
                              }}
                              className="inline-flex items-center gap-1.5 h-8 px-3 border border-border bg-background text-foreground text-xs font-medium rounded-[10px] hover:bg-muted/60 transition-colors cursor-pointer"
                            >
                              <RotateCcw size={12} /> Return
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
      <>
      <div className="flex flex-col gap-3">
        <div className="flex items-end gap-3 flex-wrap">
          {/* 1. Search */}
          <Field label="Search stock" className="w-full sm:w-56">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name…"
                className="h-9 w-full pl-8 pr-3 border border-border bg-background text-foreground rounded-xl text-sm"
              />
            </div>
          </Field>

          {/* 2. Category and Sub */}
          <div className="grid grid-cols-2 gap-3 w-full sm:w-auto sm:flex sm:items-end">
            <Field label="Category" className="w-full sm:w-44">
              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value)
                  setSubcategory("")
                }}
                className="h-9 px-3 border border-border bg-card text-foreground rounded-xl text-sm w-full cursor-pointer focus:outline-none focus:border-primary capitalize"
              >
                <option value="">All categories</option>
                {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Subcategory" className="w-full sm:w-44">
              <select
                value={subcategory}
                onChange={(e) => setSubcategory(e.target.value)}
                disabled={!category || availableSubcategories.length === 0}
                className="h-9 px-3 border border-border bg-card text-foreground rounded-xl text-sm w-full cursor-pointer focus:outline-none focus:border-primary capitalize disabled:opacity-50"
              >
                <option value="">All subcategories</option>
                {availableSubcategories.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
              </select>
            </Field>
          </div>

          {/* 3. Location and Warehouse */}
          <div className="grid grid-cols-2 gap-3 w-full sm:w-auto sm:flex sm:items-end">
            <Field label="Location" className="w-full sm:w-44">
              <select
                value={locationId}
                onChange={(e) => {
                  setLocationId(e.target.value)
                  setWarehouseId("")
                  setCabinId("")
                  setBoxId("")
                }}
                className="h-9 px-3 border border-border bg-card text-foreground rounded-xl text-sm w-full cursor-pointer focus:outline-none focus:border-primary"
              >
                <option value="">All locations</option>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </Field>
            <Field label="Warehouse" className="w-full sm:w-44">
              <select
                value={warehouseId}
                onChange={(e) => {
                  setWarehouseId(e.target.value)
                  setCabinId("")
                  setBoxId("")
                }}
                className="h-9 px-3 border border-border bg-card text-foreground rounded-xl text-sm w-full cursor-pointer focus:outline-none focus:border-primary"
              >
                <option value="">All warehouses</option>
                {warehousesForLocation.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </Field>
            {warehouseId && (
              <>
                <Field label="Cabin" className="w-full sm:w-36">
                  <select
                    value={cabinId}
                    onChange={(e) => {
                      setCabinId(e.target.value)
                      setBoxId("")
                    }}
                    className="h-9 px-3 border border-border bg-card text-foreground rounded-xl text-sm w-full cursor-pointer focus:outline-none focus:border-primary"
                  >
                    <option value="">All cabins</option>
                    <option value="unassigned">Unassigned</option>
                    {warehouseCabins.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Box" className="w-full sm:w-36">
                  <select
                    value={boxId}
                    onChange={(e) => setBoxId(e.target.value)}
                    disabled={cabinId === "unassigned"}
                    className="h-9 px-3 border border-border bg-card text-foreground rounded-xl text-sm w-full cursor-pointer focus:outline-none focus:border-primary disabled:opacity-50"
                  >
                    <option value="">All boxes</option>
                    {cabinId && <option value="loose">Loose (no box)</option>}
                    {(cabinId ? warehouseBoxes.filter((b) => b.cabin_id === cabinId) : warehouseBoxes).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </>
            )}
          </div>
        </div>

        {/* 4. Filter Checkboxes */}
        <div className="flex items-center gap-4 flex-wrap pt-0.5">
          <label className="flex items-center gap-1.5 text-sm text-foreground cursor-pointer select-none">
            <input
              type="checkbox" checked={onlyInStock}
              onChange={(e) => { setOnlyInStock(e.target.checked); if (e.target.checked) { setOnlyOutOfStock(false); setOnlyUnstocked(false) } }}
            />
            In stock only
          </label>
          <label className="flex items-center gap-1.5 text-sm text-foreground cursor-pointer select-none">
            <input
              type="checkbox" checked={onlyUnstocked}
              onChange={(e) => { setOnlyUnstocked(e.target.checked); if (e.target.checked) { setOnlyOutOfStock(false); setOnlyInStock(false) } }}
            />
            Not stocked
          </label>
          <label className="flex items-center gap-1.5 text-sm text-foreground cursor-pointer select-none">
            <input
              type="checkbox" checked={onlyOutOfStock}
              onChange={(e) => { setOnlyOutOfStock(e.target.checked); if (e.target.checked) { setOnlyUnstocked(false); setOnlyInStock(false) } }}
            />
            Out of stock
          </label>
          <label className="flex items-center gap-1.5 text-sm text-foreground cursor-pointer select-none">
            <input
              type="checkbox" checked={onlyBelowExpected}
              onChange={(e) => setOnlyBelowExpected(e.target.checked)}
            />
            Below expected
          </label>
          <label className="flex items-center gap-1.5 text-sm text-foreground cursor-pointer select-none">
            <input
              type="checkbox" checked={onlyDamaged}
              onChange={(e) => setOnlyDamaged(e.target.checked)}
            />
            Has damaged
          </label>
          <label className="flex items-center gap-1.5 text-sm text-foreground cursor-pointer select-none">
            <input
              type="checkbox" checked={onlyWithPeople}
              onChange={(e) => setOnlyWithPeople(e.target.checked)}
            />
            With people
          </label>
        </div>
      </div>

      {isLoading ? <Spinner /> : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {pagedCards.map((card) => {
            const item = card.kind === "group" ? card.representative : card.item
            return (
              <StockCard
                key={card.kind === "group" ? card.groupName : item.id}
                item={item}
                displayName={card.kind === "group" ? card.groupName : item.name}
                memberCount={card.kind === "group" ? card.memberCount : undefined}
                total={card.total}
                heldTotal={card.heldTotal}
                damagedTotal={card.damagedTotal}
                shortfallTotal={card.shortfallTotal}
                expectedTotal={card.expectedTotal}
                breakdown={card.breakdown}
                cabins={card.cabins}
                onEdit={() => card.kind === "group"
                  ? setViewingGroup(card.groupName)
                  : setCounting({ itemId: item.id, itemName: item.name })}
                onDamage={card.kind === "single"
                  ? () => setDamaging({ itemId: item.id, itemName: item.name })
                  : undefined}
                onManageCabins={() => setManagingCabinsItem(card.kind === "group" ? card.representative : card.item)}
                onViewDatasheet={item.datasheet_url ? () => setViewingPdf({ url: item.datasheet_url!, title: `${card.kind === "group" ? card.groupName : item.name} Datasheet` }) : undefined}
              />
            )
          })}
          {cards.length === 0 && (
            <div className="col-span-full flex flex-col items-center justify-center gap-2 h-40 border border-dashed border-border rounded-2xl text-center px-6">
              <Boxes size={20} className="text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                {stock.length === 0
                  ? "Nothing on the shelves yet — use “Record a count” or “Stock take” to enter what's there."
                  : "Nothing matches these filters."}
              </p>
            </div>
          )}
          </div>
          <PaginationBar
            page={safePage}
            pageSize={pageSize}
            total={cards.length}
            totalPages={totalPages}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="items"
          />
        </>
      )}
      </>
      )}

      {(counting || addOpen) && (
        <StockCountModal
          itemId={counting?.itemId}
          itemName={counting?.itemName}
          warehouseId={warehouseId || undefined}
          onClose={() => { setCounting(null); setAddOpen(false) }}
        />
      )}
      {stockTakeOpen && <WarehouseStockTakeModal onClose={() => setStockTakeOpen(false)} />}
      {moveOpen && <MoveStockModal onClose={() => setMoveOpen(false)} />}
      {viewingGroup && (
        <VariantsModal
          groupName={viewingGroup}
          warehouseId={warehouseId || undefined}
          onClose={() => setViewingGroup(null)}
        />
      )}
      {managingCabinsItem && (
        <ItemCabinsModal
          item={managingCabinsItem}
          defaultWarehouseId={warehouseId}
          onClose={() => setManagingCabinsItem(null)}
        />
      )}
      {damaging && (
        <StockDamageModal
          itemId={damaging.itemId}
          itemName={damaging.itemName}
          initialWarehouseId={warehouseId || undefined}
          onClose={() => setDamaging(null)}
        />
      )}
      {importExpectedOpen && (
        <ExpectedLevelsImportModal onClose={() => setImportExpectedOpen(false)} />
      )}
      {editingHolding && (
        <EditHeldStockModal
          holding={editingHolding}
          onClose={() => setEditingHolding(null)}
        />
      )}
      {returningHolding && (
        <ReturnHeldStockModal
          holding={returningHolding}
          onClose={() => setReturningHolding(null)}
        />
      )}

      {/* PDF Datasheet Reader Modal */}
      <Dialog open={!!viewingPdf} onOpenChange={(open) => !open && setViewingPdf(null)}>
        <DialogContent className="sm:max-w-[95vw] max-w-[95vw] w-[95vw] h-[92vh] max-h-[92vh] flex flex-col p-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-primary" />
              <span>{viewingPdf?.title ?? "Datasheet"}</span>
            </DialogTitle>
          </DialogHeader>
          {viewingPdf && <PdfViewer url={viewingPdf.url} className="flex flex-col gap-3 flex-1 min-h-0" />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function StockCard({ item, displayName, memberCount, total, heldTotal, damagedTotal, shortfallTotal, expectedTotal, breakdown, cabins, onEdit, onDamage, onManageCabins, onViewDatasheet }: {
  item: Item
  displayName: string
  memberCount?: number
  total: number
  heldTotal: number
  damagedTotal: number
  shortfallTotal: number
  expectedTotal: number | null
  breakdown: { name: string; qty: number }[]
  cabins?: { name: string; box_name?: string | null; qty?: number | null }[]
  onEdit: () => void
  onDamage?: () => void
  onManageCabins?: () => void
  onViewDatasheet?: () => void
}) {
  const shown = breakdown.slice(0, 3)
  const hidden = breakdown.length - shown.length

  return (
    <div className="rounded-[10px] border border-border bg-card overflow-hidden flex flex-col">
      <div className="w-full aspect-square bg-muted/40 border-b border-border flex items-center justify-center">
        {item.image_url ? (
          <img src={item.image_url} alt="" className="w-full h-full object-cover" />
        ) : (
          <ImageOff size={24} className="text-muted-foreground" />
        )}
      </div>
      <div className="p-3 flex flex-col gap-2 flex-1">
        <div>
          <p className="text-sm font-semibold text-foreground">{displayName}</p>
          <div className="flex items-center gap-1.5 flex-wrap mt-1">
            <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-[10px] bg-muted text-muted-foreground capitalize">
              <Tag size={11} /> {item.category}
            </span>
            {item.subcategory && (
              <span className="inline-flex items-center text-xs px-2 py-0.5 rounded-[10px] bg-muted/60 text-muted-foreground capitalize">
                {item.subcategory}
              </span>
            )}
            {memberCount !== undefined && (
              <span className="text-xs px-2 py-0.5 rounded-[10px] bg-secondary text-secondary-foreground">
                {memberCount} sizes
              </span>
            )}
            {expectedTotal !== null && (
              <span className="text-xs px-2 py-0.5 rounded-[10px] bg-primary/10 text-primary font-medium tabular-nums">
                Par {expectedTotal}
              </span>
            )}
            {shortfallTotal > 0 && (
              <span className="text-xs px-2 py-0.5 rounded-[10px] bg-rose-600/10 text-rose-700 dark:text-rose-400 font-semibold tabular-nums">
                Short {shortfallTotal}
              </span>
            )}
            {damagedTotal > 0 && (
              <span className="text-xs px-2 py-0.5 rounded-[10px] bg-rose-600/10 text-rose-700 dark:text-rose-400 font-semibold tabular-nums">
                {damagedTotal} damaged
              </span>
            )}
            {heldTotal > 0 && (
              <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-[10px] bg-amber-600/10 text-amber-700 dark:text-amber-400 font-semibold tabular-nums">
                <Users size={11} /> {heldTotal} with people
              </span>
            )}
          </div>
          {cabins && cabins.length > 0 && (
            <div className="flex items-center gap-1 flex-wrap mt-2">
              {cabins.map((c, idx) => {
                const label = c.box_name ? `${c.name} / ${c.box_name}` : c.name
                return (
                  <span
                    key={`${label}-${idx}`}
                    className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-[10px] bg-primary/10 text-primary border border-primary/20"
                  >
                    {c.box_name ? <Box size={10} /> : <MapPin size={10} />}
                    <span>{label}</span>
                    {c.qty != null && <span className="opacity-75 font-mono">({c.qty})</span>}
                  </span>
                )
              })}
            </div>
          )}
        </div>
        <div className="mt-auto pt-1">
          <p className="text-lg font-bold text-foreground tabular-nums">{total}</p>
          {breakdown.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 mt-1">
              {shown.map((b) => (
                <span key={b.name} className="text-xs text-muted-foreground tabular-nums">
                  {b.name}: {b.qty}
                </span>
              ))}
              {hidden > 0 && <span className="text-xs text-muted-foreground">+{hidden} more</span>}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Not stocked here</p>
          )}
        </div>
        {item.datasheet_url && (
          <button
            type="button"
            onClick={onViewDatasheet}
            className="w-full flex items-center justify-center gap-1.5 h-8 px-2 border border-primary/25 bg-primary/5 text-primary text-xs font-medium rounded-[10px] hover:bg-primary/10 transition-colors cursor-pointer"
          >
            <FileText size={13} /> View datasheet
          </button>
        )}
        <div className="flex items-center gap-1.5 mt-1">
          <button
            onClick={onEdit}
            className="flex-1 flex items-center justify-center gap-1.5 h-8 px-2 border border-border bg-background text-foreground text-xs font-medium rounded-[10px] hover:bg-muted/60 transition-colors cursor-pointer"
          >
            <Pencil size={12} /> {memberCount !== undefined ? "View sizes" : "Edit counts"}
          </button>
          {onDamage && (
            <button
              type="button"
              onClick={onDamage}
              title="Damage & write-off"
              className="flex items-center justify-center gap-1 h-8 px-2.5 border border-rose-600/25 bg-rose-600/5 text-rose-700 dark:text-rose-400 text-xs font-medium rounded-[10px] hover:bg-rose-600/10 transition-colors cursor-pointer"
            >
              <AlertTriangle size={12} />
            </button>
          )}
          {onManageCabins && (
            <button
              type="button"
              onClick={onManageCabins}
              title="Cabin placement"
              className="flex items-center justify-center gap-1 h-8 px-2.5 border border-border bg-background text-foreground text-xs font-medium rounded-[10px] hover:bg-muted/60 transition-colors cursor-pointer"
            >
              <MapPin size={12} className="text-primary" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
