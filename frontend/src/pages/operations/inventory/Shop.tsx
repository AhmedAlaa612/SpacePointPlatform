import { useEffect, useState } from "react"
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Clock,
  Columns3,
  List,
  MessageSquare,
  Package,
  Pencil,
  Plus,
  Search,
  ShoppingCart,
  Tag,
  Trash2,
  Truck,
  User as UserIcon,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Spinner } from "@/components/ui/primitives"
import { ShopLogisticsPanel } from "@/pages/operations/inventory/ShopLogisticsPanel"
import { ShopMovementsPanel } from "@/pages/operations/inventory/ShopMovementsPanel"
import { ShopOrderDetailDrawer } from "@/pages/operations/inventory/ShopOrderDetailDrawer"
import { ManualOrderModal } from "@/pages/operations/inventory/ShopOrderModals"
import {
  ShopProductModal,
  resolveWebsiteAsset,
  shopErrorDetail,
} from "@/pages/operations/inventory/ShopProductModal"
import { PaginationBar } from "@/components/ui/PaginationBar"
import { useToast } from "@/components/ui/toast"
import { useAuth } from "@/context/AuthContext"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { DEFAULT_PAGE_SIZE } from "@/types/pagination"
import {
  getLogisticsSettingsApi,
  updateLogisticsSettingsApi,
} from "@/api/inventory"
import {
  deleteShopItem,
  getShopItems,
  getShopOrders,
  getShopOrdersPagedApi,
  updateShopItem,
} from "@/api/shop"
import type { DeliveryOptionConfig } from "@/types/inventory"
import type { ShopItem, ShopOrder } from "@/types/shop"

type Tab = "catalog" | "orders" | "movements" | "logistics"

const ORDER_STATUS_STYLES: Record<string, string> = {
  submitted: "border-primary/50 text-primary bg-transparent",
  under_review: "border-primary/50 text-primary bg-transparent",
  pending_payment: "border-primary/50 text-primary bg-transparent",
  paid: "border-primary text-primary bg-transparent",
  processed: "border-primary text-primary bg-transparent",
  fulfilled: "border-green-600/50 text-green-700 dark:text-green-400 bg-transparent",
  delivered: "border-green-600/50 text-green-700 dark:text-green-400 bg-transparent",
  failed: "border-rose-600/50 text-rose-700 dark:text-rose-400 bg-transparent",
  cancelled: "border-rose-600/50 text-rose-700 dark:text-rose-400 bg-transparent",
  expired: "border-border text-muted-foreground bg-transparent",
}

const ORDER_BOARD_COLUMNS = [
  {
    id: "submitted",
    title: "Submitted",
    statuses: new Set(["submitted", "under_review", "pending_payment"]),
  },
  {
    id: "processing",
    title: "Under Processing",
    statuses: new Set(["paid", "processed", "fulfilled"]),
  },
  {
    id: "closed",
    title: "Closed",
    statuses: new Set(["delivered", "cancelled", "failed", "expired"]),
  },
] as const

function orderMainStateLabel(status: string): "Submitted" | "Under Processing" | "Closed" {
  if (["submitted", "under_review", "pending_payment"].includes(status)) return "Submitted"
  if (["paid", "processed", "fulfilled"].includes(status)) return "Under Processing"
  return "Closed"
}

export default function Shop() {
  const qc = useQueryClient()
  const toast = useToast()
  const { activeRole } = useAuth()
  const canManage = activeRole !== "storekeeper"
  const [tab, setTab] = useState<Tab>("orders")

  const { data: logistics } = useQuery({
    queryKey: ["inv-logistics", "settings"],
    queryFn: getLogisticsSettingsApi,
  })

  const toggleFreezeMut = useMutation({
    mutationFn: (nextVisible: boolean) =>
      updateLogisticsSettingsApi({ store_visible: nextVisible }),
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ["inv-logistics"] })
      qc.invalidateQueries({ queryKey: ["website-config"] })
      toast.success(saved.store_visible ? "Store is now live" : "Store is frozen")
    },
    onError: (e) => toast.error(shopErrorDetail(e, "Could not toggle store visibility")),
  })

  const visibleTabs: { id: Tab; label: string }[] = [
    { id: "orders", label: "Orders" },
    { id: "catalog", label: "Catalog" },
    { id: "movements", label: "Movement Logs" },
    { id: "logistics", label: "Shipping & Pickup" },
  ]

  const storeVisible = logistics?.store_visible ?? true

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-2xl font-bold text-foreground tracking-tight">Shop</h1>
          {logistics && (
            <span
              className={cn(
                "inline-flex px-2.5 py-0.5 rounded-[10px] text-xs font-semibold border-[3px] bg-transparent",
                storeVisible
                  ? "border-green-600/50 text-green-700 dark:text-green-400"
                  : "border-rose-600/50 text-rose-700 dark:text-rose-400",
              )}
            >
              {storeVisible ? "Store Live" : "Store Frozen"}
            </span>
          )}
        </div>

        {canManage && logistics && (
          <button
            type="button"
            disabled={toggleFreezeMut.isPending}
            onClick={() => toggleFreezeMut.mutate(!storeVisible)}
            className={cn(
              "inline-flex items-center gap-1.5 h-10 px-4 rounded-[10px] text-sm font-semibold border-[3px] bg-transparent cursor-pointer",
              storeVisible
                ? "border-rose-600/50 text-rose-700 dark:text-rose-400 hover:bg-rose-600/10"
                : "border-green-600/50 text-green-700 dark:text-green-400 hover:bg-green-600/10",
            )}
          >
            {storeVisible ? "Freeze Store" : "Unfreeze Store"}
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {visibleTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              "h-9 px-3.5 rounded-[10px] text-xs font-semibold border cursor-pointer",
              tab === t.id
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-card text-foreground border-border hover:bg-muted",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "catalog" && <CatalogSection canManage={canManage} />}
      {tab === "orders" && (
        <OrdersSection
          canManage={canManage}
          deliveryOptions={logistics?.config.delivery_options ?? []}
        />
      )}
      {tab === "movements" && <ShopMovementsPanel />}
      {tab === "logistics" && <ShopLogisticsPanel />}
    </div>
  )
}

// ── Catalogue ─────────────────────────────────────────────────────────────────

function CatalogSection({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [modal, setModal] = useState<{ open: boolean; item: ShopItem | null }>({
    open: false,
    item: null,
  })
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)

  const { data: items = [], isLoading, isError } = useQuery({
    queryKey: ["shop-items"],
    queryFn: getShopItems,
  })

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedItems = items.slice((safePage - 1) * pageSize, safePage * pageSize)

  const togglePublished = useMutation({
    mutationFn: (item: ShopItem) =>
      updateShopItem(item.id, { is_published: !item.is_published }),
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ["shop-items"] })
      toast.success(
        saved.is_published
          ? `"${saved.display_name}" is live on /shop`
          : `"${saved.display_name}" unpublished`,
      )
    },
    onError: (e) => toast.error(shopErrorDetail(e, "Could not update this product")),
  })

  const remove = useMutation({
    mutationFn: (id: string) => deleteShopItem(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["shop-items"] })
      toast.success("Product deleted")
    },
    onError: (e) => toast.error(shopErrorDetail(e, "Could not delete this product")),
  })

  if (isLoading) return <Spinner />
  if (isError) {
    return (
      <p className="text-sm text-rose-700 dark:text-rose-400">
        Could not load the catalogue.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-end">
        <button
          onClick={() => setModal({ open: true, item: null })}
          className="h-9 px-4 bg-primary text-primary-foreground text-sm font-semibold rounded-[10px] hover:opacity-90 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus size={15} /> Add Product
        </button>
      </div>

      {items.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-border p-10 text-center">
          <Package size={20} className="mx-auto mb-2 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">No shop items configured yet.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {pagedItems.map((item) => (
            <div
              key={item.id}
              className="rounded-[10px] border border-border bg-card overflow-hidden flex flex-col"
            >
              <div className="h-44 bg-[#130921] flex items-center justify-center p-4 relative">
                {item.cover_image_url ? (
                  <img
                    src={resolveWebsiteAsset(item.cover_image_url)}
                    alt={item.display_name}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <Package size={36} className="text-white/30" />
                )}
                <span
                  className={cn(
                    "absolute top-3 left-3 px-2 py-0.5 rounded-[10px] text-xs font-semibold border-[3px] bg-black/60",
                    item.is_published
                      ? "border-green-600/50 text-green-400"
                      : "border-border text-zinc-300",
                  )}
                >
                  {item.is_published ? "Live" : "Draft"}
                </span>
              </div>

              <div className="p-4 flex-1 flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-foreground">{item.display_name}</h3>
                    {item.subtitle && (
                      <p className="text-xs text-muted-foreground">{item.subtitle}</p>
                    )}
                  </div>
                  <p className="text-sm font-bold text-foreground whitespace-nowrap">
                    AED {Number(item.price_aed).toFixed(2)}
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5 text-xs">
                  <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-muted-foreground capitalize">
                    {item.product_type}
                  </span>
                  <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/50 bg-transparent text-primary">
                    {item.checkout_mode === "team_only" ? "Team Request" : "Stripe"}
                  </span>
                  {item.product_type !== "training" && (
                    <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-foreground">
                      Sellable: {item.total_stock}
                    </span>
                  )}
                  {(item.care_plus_enabled || item.care_plus_institutional_enabled) && (
                    <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-green-600/50 bg-transparent text-green-700 dark:text-green-400">
                      Care+
                    </span>
                  )}
                </div>

                <p className="text-xs text-muted-foreground font-mono">/shop/{item.slug}</p>

                <div className="flex items-center gap-2 pt-3 mt-auto border-t border-border">
                  <button
                    onClick={() => togglePublished.mutate(item)}
                    disabled={togglePublished.isPending}
                    className="flex-1 h-8 px-2.5 text-xs font-semibold rounded-[10px] border-[3px] border-border bg-transparent text-foreground hover:bg-muted cursor-pointer"
                  >
                    {item.is_published ? "Unpublish" : "Publish"}
                  </button>
                  <button
                    onClick={() => setModal({ open: true, item })}
                    className="h-8 px-2.5 text-xs rounded-[10px] border-[3px] border-border bg-transparent text-foreground hover:bg-muted inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Pencil size={12} /> Edit
                  </button>
                  {canManage && (
                    <button
                      onClick={() => {
                        if (window.confirm(`Delete "${item.display_name}"?`)) {
                          remove.mutate(item.id)
                        }
                      }}
                      className="h-8 px-2.5 text-xs rounded-[10px] border-[3px] border-rose-600/50 bg-transparent text-rose-700 dark:text-rose-400 hover:bg-rose-600/10 cursor-pointer"
                      aria-label={`Delete ${item.display_name}`}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
          </div>
          <PaginationBar
            page={safePage}
            pageSize={pageSize}
            total={items.length}
            totalPages={totalPages}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="products"
          />
        </>
      )}

      {modal.open && (
        <ShopProductModal
          key={modal.item?.id ?? "new"}
          item={modal.item}
          onClose={() => setModal({ open: false, item: null })}
        />
      )}
    </div>
  )
}

// ── Orders (3-Column Pipeline Board + Detail Drawer) ──────────────────────────

function OrdersSection({
  canManage,
  deliveryOptions,
}: {
  canManage: boolean
  deliveryOptions: DeliveryOptionConfig[]
}) {
  const [viewMode, setViewMode] = useState<"board" | "list">("board")
  const [search, setSearch] = useState("")
  const debouncedSearch = useDebouncedValue(search, 250)
  const [labelFilter, setLabelFilter] = useState<string>("all")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [selectedOrder, setSelectedOrder] = useState<ShopOrder | null>(null)
  const [manualOpen, setManualOpen] = useState(false)

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, labelFilter, viewMode])

  const {
    data: boardOrders = [],
    isLoading: loadingBoard,
    isError: errorBoard,
  } = useQuery({
    queryKey: ["shop-orders", "board", debouncedSearch],
    queryFn: () =>
      getShopOrders({
        q: debouncedSearch.trim() || undefined,
      }),
    enabled: viewMode === "board",
  })

  const {
    data: pagedData,
    isLoading: loadingPaged,
    isFetching: fetchingPaged,
    isError: errorPaged,
  } = useQuery({
    queryKey: ["shop-orders", "list", debouncedSearch, labelFilter, page, pageSize],
    queryFn: () =>
      getShopOrdersPagedApi({
        q: debouncedSearch.trim() || undefined,
        label: labelFilter === "all" ? undefined : labelFilter,
        page,
        page_size: pageSize,
      }),
    enabled: viewMode === "list",
    placeholderData: keepPreviousData,
  })

  const isLoading = viewMode === "board" ? loadingBoard : loadingPaged && !pagedData
  const isError = viewMode === "board" ? errorBoard : errorPaged
  const orders = viewMode === "board" ? boardOrders : (pagedData?.items ?? [])
  const pageOrders = pagedData?.items ?? []
  const totalOrders = pagedData?.total ?? 0
  const totalPages = pagedData?.total_pages ?? 1

  if (isLoading) return <Spinner />
  if (isError) {
    return (
      <p className="text-sm text-rose-700 dark:text-rose-400">Could not load orders.</p>
    )
  }

  const allLabels = Array.from(
    new Set(
      orders.flatMap((o) => o.labels ?? []).map((l) => l.trim()).filter(Boolean),
    ),
  ).sort((a, b) => a.localeCompare(b))

  const visibleOrders =
    labelFilter === "all"
      ? boardOrders
      : boardOrders.filter((o) =>
          (o.labels ?? []).some((l) => l.toLowerCase() === labelFilter.toLowerCase()),
        )

  return (
    <div className="flex flex-col gap-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order #, buyer, org"
              className="w-full h-9 pl-8 pr-3 bg-background border border-border rounded-[10px] text-xs text-foreground focus:outline-none focus:border-primary"
            />
          </div>

          <div className="relative inline-flex items-center">
            <Tag
              size={13}
              className="absolute left-2.5 text-muted-foreground pointer-events-none"
            />
            <select
              value={labelFilter}
              onChange={(e) => setLabelFilter(e.target.value)}
              aria-label="Filter orders by label"
              className="h-9 pl-7 pr-7 bg-background border border-border rounded-[10px] text-xs text-foreground focus:outline-none focus:border-primary"
            >
              <option value="all">All Labels</option>
              {allLabels.map((lbl) => (
                <option key={lbl} value={lbl}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded-[10px] border border-border bg-card p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("board")}
              className={cn(
                "h-8 px-2.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer",
                viewMode === "board"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Columns3 size={13} /> Board
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={cn(
                "h-8 px-2.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer",
                viewMode === "list"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <List size={13} /> List
            </button>
          </div>

          <button
            type="button"
            onClick={() => setManualOpen(true)}
            className="h-9 px-3.5 bg-primary text-primary-foreground rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus size={14} /> Log Manual Order
          </button>
        </div>
      </div>

      {/* 3-Column Pipeline Board */}
      {viewMode === "board" ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {ORDER_BOARD_COLUMNS.map((col) => {
            const colOrders = visibleOrders.filter((o) => col.statuses.has(o.status))
            return (
              <div
                key={col.id}
                className="rounded-[10px] border border-border bg-card/60 p-3 flex flex-col gap-3 min-h-[320px]"
              >
                <div className="flex items-center justify-between px-1 pb-2 border-b border-border">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                    {col.title}
                  </h3>
                  <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-[11px] font-bold text-muted-foreground">
                    {colOrders.length}
                  </span>
                </div>

                {colOrders.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center py-10 text-xs text-muted-foreground">
                    No orders in {col.title.toLowerCase()}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {colOrders.map((o) => {
                      const totalQty = o.items.reduce((s, ln) => s + ln.quantity, 0)
                      const noteCount = (o.internal_notes ?? []).length
                      const hasChips =
                        (o.labels ?? []).length > 0 || Boolean(o.delivery_provider_name)
                      return (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => setSelectedOrder(o)}
                          className="w-full text-left rounded-[10px] border border-border bg-background hover:border-primary p-3.5 flex flex-col gap-2.5 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-bold text-foreground">
                              {o.order_number}
                            </span>
                            <span className="font-bold text-xs text-foreground">
                              {o.currency} {Number(o.total_amount_aed).toFixed(2)}
                            </span>
                          </div>

                          <div className="space-y-0.5">
                            <div className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                              <UserIcon size={12} className="text-primary shrink-0" />
                              <span>{o.customer_name}</span>
                            </div>
                            {o.organization_name && (
                              <div className="text-xs text-muted-foreground">
                                {o.organization_name}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-between text-xs pt-1 border-t border-border text-muted-foreground">
                            <span>
                              {totalQty} {totalQty === 1 ? "item" : "items"}
                            </span>
                            {noteCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-primary font-semibold">
                                <MessageSquare size={11} /> {noteCount}
                              </span>
                            )}
                          </div>

                          {hasChips && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              {(o.labels ?? []).map((lbl) => (
                                <span
                                  key={lbl}
                                  className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/70 bg-transparent font-bold text-primary"
                                >
                                  {lbl}
                                </span>
                              ))}
                              {o.delivery_provider_name && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] border-[3px] border-green-600/50 bg-transparent font-semibold text-green-700 dark:text-green-400">
                                  <Truck size={10} /> {o.delivery_provider_name}
                                </span>
                              )}
                            </div>
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        /* Compact List View */
        <div className="flex flex-col gap-2.5">
          {pageOrders.map((o) => {
            const style = ORDER_STATUS_STYLES[o.status] ?? ORDER_STATUS_STYLES.expired
            const noteCount = (o.internal_notes ?? []).length
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => setSelectedOrder(o)}
                className="w-full text-left rounded-[10px] border border-border bg-card hover:border-primary p-4 flex flex-wrap items-center justify-between gap-3 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="font-mono font-bold text-sm text-foreground">
                    {o.order_number}
                  </span>
                  <span
                    className={cn(
                      "px-2.5 py-0.5 rounded-[10px] border-[3px] text-xs font-semibold",
                      style,
                    )}
                  >
                    {orderMainStateLabel(o.status)}
                  </span>
                  <span className="text-sm font-medium text-foreground">{o.customer_name}</span>
                  {(o.labels ?? []).map((lbl) => (
                    <span
                      key={lbl}
                      className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/70 bg-transparent text-xs font-bold text-primary"
                    >
                      {lbl}
                    </span>
                  ))}
                  {o.delivery_provider_name && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] border-[3px] border-green-600/50 bg-transparent text-xs font-semibold text-green-700 dark:text-green-400">
                      <Truck size={11} /> {o.delivery_provider_name}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-4 text-xs">
                  {noteCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-primary font-semibold">
                      <MessageSquare size={12} /> {noteCount}
                    </span>
                  )}
                  <span className="text-muted-foreground inline-flex items-center gap-1">
                    <Clock size={12} /> {new Date(o.created_at).toLocaleDateString()}
                  </span>
                  <span className="font-bold text-sm text-foreground">
                    {o.currency} {Number(o.total_amount_aed).toFixed(2)}
                  </span>
                </div>
              </button>
            )
          })}

          {pageOrders.length === 0 && (
            <div className="rounded-[10px] border border-dashed border-border p-10 text-center">
              <ShoppingCart size={20} className="mx-auto mb-2 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">No orders match this filter.</p>
            </div>
          )}

          <PaginationBar
            page={page}
            pageSize={pageSize}
            total={totalOrders}
            totalPages={totalPages}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="orders"
            isFetching={fetchingPaged}
          />
        </div>
      )}

      {selectedOrder && (
        <ShopOrderDetailDrawer
          order={selectedOrder}
          canManage={canManage}
          deliveryOptions={deliveryOptions}
          reusableLabels={allLabels}
          onClose={() => setSelectedOrder(null)}
          onOrderUpdated={(updated) => setSelectedOrder(updated)}
        />
      )}
      {manualOpen && (
        <ManualOrderModal reusableLabels={allLabels} onClose={() => setManualOpen(false)} />
      )}
    </div>
  )
}
