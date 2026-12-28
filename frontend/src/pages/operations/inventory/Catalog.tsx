import { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Boxes, Building2, CornerDownRight, ExternalLink, FileText, Globe, ImagePlus, Layers, MapPin, Package, Pencil, Plus, Search, Star, Tag, Trash2, Truck, Upload, X } from "lucide-react"
import type { City, Item, ItemCategory, ItemCategoryDef, ItemSubcategoryDef, KitTemplate, Location, StockLevel, Warehouse } from "@/types/inventory"
import { ImageCropModal } from "@/components/ui/ImageCropModal"
import {
  attachVendorItemApi,
  createCityApi,
  createItemApi,
  createItemCategoryApi,
  createItemSubcategoryApi,
  createLocationApi,
  createTemplateApi,
  createWarehouseApi,
  deleteItemApi,
  deleteItemCategoryApi,
  deleteItemSubcategoryApi,
  deleteTemplateApi,
  deleteTemplatePhotoApi,
  getCitiesApi,
  getItemCategoriesApi,
  getItemsApi,
  getItemVendorsApi,
  getLocationsApi,
  getVendorsApi,
  getWarehousesApi,
  getStockApi,
  getTemplateApi,
  getTemplatesApi,
  removeItemDatasheetApi,
  removeItemImageApi,
  setItemDatasheetApi,
  setItemImageApi,
  setTemplateItemsApi,
  updateCityApi,
  updateItemApi,
  updateItemCategoryApi,
  updateItemSubcategoryApi,
  updateLocationApi,
  updateTemplateApi,
  updateWarehouseApi,
  uploadTemplatePhotoApi,
} from "@/api/inventory"
import { resizeImageForUpload } from "@/lib/imageResize"
import { ConfirmDialog, Field, Modal, ModalActions, Spinner } from "@/pages/admin/components/common"
import { LogoAvatar } from "@/components/inventory/LogoField"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PdfViewer } from "@/components/documents/PdfViewer"
import { StockCountModal } from "@/pages/operations/inventory/StockCountModal"
import { VariantsModal } from "@/pages/operations/inventory/VariantsModal"
import { WarehouseCabinsModal } from "@/pages/operations/inventory/WarehouseCabinsModal"
import VendorsPage from "@/pages/operations/inventory/Vendors"
import { CountrySelect } from "@/components/ui/CountrySelect"
import { cn, ensureAbsoluteUrl } from "@/lib/utils"
import { getCountries } from "@/lib/countries"
import { PaginationBar } from "@/components/ui/PaginationBar"
import { DEFAULT_PAGE_SIZE } from "@/types/pagination"
import { useAuth } from "@/context/AuthContext"
import { useToast } from "@/components/ui/toast"

type Tab = "items" | "vendors" | "warehouses" | "locations" | "categories" | "cities" | "templates"

export default function Catalog({ initialTab = "items" }: { initialTab?: Tab } = {}) {
  const [tab, setTab] = useState<Tab>(initialTab)

  useEffect(() => {
    setTab(initialTab)
  }, [initialTab])

  return (
    <div className="flex flex-col gap-6">
      <div className="sp-wireframe-header relative overflow-hidden -mx-4 -mt-4 sm:-mx-6 sm:-mt-6 lg:-mx-10 lg:-mt-10 px-4 sm:px-6 lg:px-10 pt-6 bg-[#231134] text-white">
        <img
          src="/space-logo-white.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none absolute bottom-0 right-6 w-48 sm:w-64 opacity-10"
        />

        <div className="relative z-10 flex flex-col gap-5">
          <h1 className="text-2xl font-bold tracking-tight text-white">Catalogue</h1>

          <div className="flex items-center gap-1 border-b border-white/15 overflow-x-auto scrollbar-none no-scrollbar" role="tablist">
            {(["items", "vendors", "warehouses", "locations", "categories", "cities", "templates"] as Tab[]).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cn(
                  "h-9 px-3 -mb-px border-b-2 text-sm font-medium transition-colors capitalize shrink-0 whitespace-nowrap cursor-pointer",
                  tab === t
                    ? "border-[#D7D2CB] text-white"
                    : "border-transparent text-white/70 hover:text-white",
                )}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </div>

      {tab === "items" && <Items />}
      {tab === "vendors" && <VendorsPage embedded />}
      {tab === "warehouses" && <Warehouses />}
      {tab === "locations" && <Locations />}
      {tab === "categories" && <Categories />}
      {tab === "cities" && <Cities />}
      {tab === "templates" && <Templates />}
    </div>
  )
}

/* ── kit types + their parts list ──────────────────────────────────────── */

function Templates() {
  const queryClient = useQueryClient()
  const { activeRole } = useAuth()
  const canManage = activeRole !== "storekeeper"
  const { data: templates = [], isLoading } = useQuery({ queryKey: ["inv-templates"], queryFn: getTemplatesApi })
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<KitTemplate | null>(null)
  const [error, setError] = useState("")

  const remove = useMutation({
    mutationFn: deleteTemplateApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inv-templates"] })
      setError("")
    },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not delete that kit type"),
  })

  if (isLoading) return <Spinner />

  return (
    <div className="flex flex-col gap-4">
      {canManage && (
        <button
          onClick={() => setCreating(true)}
          className="flex items-center gap-1.5 h-9 px-4 bg-primary text-primary-foreground text-sm font-medium rounded-xl hover:opacity-90 w-fit"
        >
          <Plus size={14} /> New kit type
        </button>
      )}

      <div className="flex flex-col gap-2">
        {templates.map((t) => (
          <div key={t.id} className="rounded-2xl border border-border bg-card">
            <div className="w-full flex items-center justify-between p-4 text-left gap-3">
              <button
                onClick={() => setOpenId(openId === t.id ? null : t.id)}
                className="flex-1 min-w-0 text-left"
              >
                <p className="text-sm font-medium text-foreground">{t.name}</p>
                <p className="text-xs text-muted-foreground font-mono">SP-{t.code}-0001</p>
              </button>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => setOpenId(openId === t.id ? null : t.id)}
                  className="text-xs text-muted-foreground px-2 py-1"
                >
                  {openId === t.id ? "Hide" : "Parts list"}
                </button>
                {canManage && (
                  <>
                    <button
                      onClick={() => setEditing(t)}
                      title="Edit"
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      onClick={() => {
                        if (confirm(`Delete the kit type "${t.name}"? This only works if no kit was built from it.`)) {
                          remove.mutate(t.id)
                        }
                      }}
                      disabled={remove.isPending}
                      title="Delete"
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-red-600 hover:bg-red-500/10 transition-colors disabled:opacity-50"
                    >
                      <Trash2 size={14} />
                    </button>
                  </>
                )}
              </div>
            </div>
            {openId === t.id && <TemplateLines templateId={t.id} canManage={canManage} />}
          </div>
        ))}
        {templates.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-10 border border-dashed border-border rounded-2xl">
            No kit types yet.
          </p>
        )}
      </div>

      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

      {(creating || editing) && (
        <TemplateModal
          existing={editing}
          onClose={() => { setCreating(false); setEditing(null) }}
        />
      )}
    </div>
  )
}

function TemplateModal({ existing, onClose }: { existing?: KitTemplate | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const isEdit = !!existing
  const [name, setName] = useState(existing?.name ?? "")
  const [code, setCode] = useState(existing?.code ?? "")
  const [caption, setCaption] = useState("")
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [error, setError] = useState("")
  const photoInputRef = useRef<HTMLInputElement>(null)

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["inv-templates"] })
    if (existing?.id) queryClient.invalidateQueries({ queryKey: ["inv-template", existing.id] })
  }

  const { data: detail } = useQuery({
    queryKey: ["inv-template", existing?.id],
    queryFn: () => getTemplateApi(existing!.id),
    enabled: isEdit && !!existing?.id,
  })
  const photos = detail?.reference_photos ?? []

  const deletePhoto = useMutation({
    mutationFn: (photoId: string) => deleteTemplatePhotoApi({ templateId: existing!.id, photoId }),
    onSuccess: invalidate,
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not delete photo"),
  })

  const handlePhotoSelect = async (file: File | undefined) => {
    if (!file || !existing?.id) return
    setUploadingPhoto(true)
    setError("")
    try {
      const resized = await resizeImageForUpload(file)
      await uploadTemplatePhotoApi({ id: existing.id, file: resized, caption: caption.trim() || undefined })
      setCaption("")
      invalidate()
    } catch (e: any) {
      setError(e?.response?.data?.detail ?? "Could not upload photo")
    } finally {
      setUploadingPhoto(false)
      if (photoInputRef.current) photoInputRef.current.value = ""
    }
  }

  const mutation = useMutation({
    mutationFn: () => isEdit
      ? updateTemplateApi({ id: existing!.id, name: name.trim(), code: code.trim() })
      : createTemplateApi({ name: name.trim(), code: code.trim() }),
    onSuccess: () => { invalidate(); onClose() },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not save the kit type"),
  })

  return (
    <Modal title={isEdit ? `Edit ${existing!.name}` : "New kit type"} onClose={onClose} maxWidth="sm:max-w-xl max-w-xl">
      <Field label="Name">
        <input
          value={name} onChange={(e) => setName(e.target.value)}
          placeholder="SatKit v1, Mission Payload Kit…"
          className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
        />
      </Field>
      <Field label="Code">
        <input
          value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="SATKIT"
          className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm font-mono uppercase"
        />
        <p className="text-xs text-muted-foreground mt-1">
          SP-{code || "…"}-0001
        </p>
      </Field>

      {isEdit && (
        <div className="flex flex-col gap-3 pt-2 border-t border-border">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-foreground">Reference Photos</span>
            <span className="text-xs text-muted-foreground tabular-nums">{photos.length}</span>
          </div>

          {photos.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {photos.map((p) => (
                <div key={p.id} className="relative rounded-[10px] border border-border bg-background overflow-hidden flex flex-col">
                  {p.url && (
                    <img src={p.url} alt={p.caption || "Reference"} className="w-full h-24 object-cover" />
                  )}
                  <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                    <span className="text-xs text-foreground break-words">
                      {p.caption || "Reference"}
                    </span>
                    <button
                      type="button"
                      onClick={() => deletePhoto.mutate(p.id)}
                      className="text-muted-foreground hover:text-rose-500 shrink-0 cursor-pointer"
                      aria-label="Delete photo"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Caption (e.g. CDHS bag)"
              className="flex-1 h-9 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
            />
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handlePhotoSelect(e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={uploadingPhoto}
              onClick={() => photoInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-[10px] border border-border bg-transparent hover:bg-secondary text-sm font-medium text-foreground disabled:opacity-50 cursor-pointer shrink-0"
            >
              <ImagePlus size={14} />
              <span>{uploadingPhoto ? "Uploading..." : "Add photo"}</span>
            </button>
          </div>
        </div>
      )}

      {error && <p className="text-xs text-rose-500">{error}</p>}

      <ModalActions
        onCancel={onClose}
        onConfirm={() => { setError(""); mutation.mutate() }}
        loading={mutation.isPending}
        disabled={!name.trim() || !code.trim()}
        label={isEdit ? "Save" : "Create"}
      />
    </Modal>
  )
}

function SearchableItemPicker({
  items,
  value,
  onChange,
}: {
  items: Item[]
  value: string
  onChange: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener("mousedown", onDocClick)
    return () => document.removeEventListener("mousedown", onDocClick)
  }, [])

  const selected = items.find((i) => i.id === value) ?? null
  const q = query.trim().toLowerCase()
  const filtered = q
    ? items.filter((i) =>
        i.name.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q) ||
        (i.subcategory ?? "").toLowerCase().includes(q)
      )
    : items

  return (
    <div ref={containerRef} className="relative flex-1 min-w-[200px]">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v)
          setTimeout(() => inputRef.current?.focus(), 0)
        }}
        className="w-full h-9 px-3 rounded-[10px] border border-border bg-background text-sm text-left flex items-center justify-between gap-2 cursor-pointer hover:border-primary/60 transition-colors"
      >
        <span className={cn("flex items-center gap-2 min-w-0", selected ? "text-foreground" : "text-muted-foreground")}>
          {selected ? (
            <>
              {selected.image_url ? (
                <img src={selected.image_url} alt={selected.name} className="w-5 h-5 rounded-[6px] object-cover border border-border shrink-0" />
              ) : (
                <Package size={14} className="text-muted-foreground shrink-0" />
              )}
              <span className="truncate">{selected.name}</span>
            </>
          ) : (
            <span>Choose an item…</span>
          )}
        </span>
        <Search size={13} className="text-muted-foreground shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 right-0 bottom-full mb-1.5 z-50 rounded-[10px] border border-border bg-card shadow-lg overflow-hidden flex flex-col">
          <div className="p-2 border-b border-border flex items-center gap-2">
            <Search size={14} className="text-muted-foreground shrink-0" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search items…"
              className="flex-1 h-8 px-2 rounded-[10px] border border-border bg-background text-sm text-foreground focus:outline-none focus:border-primary"
            />
          </div>
          <div className="max-h-60 overflow-y-auto divide-y divide-border">
            {filtered.length === 0 ? (
              <p className="px-3 py-4 text-xs text-muted-foreground text-center">No matching items</p>
            ) : (
              filtered.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  onClick={() => {
                    onChange(i.id)
                    setQuery("")
                    setOpen(false)
                  }}
                  className={cn(
                    "w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-secondary transition-colors cursor-pointer",
                    value === i.id && "bg-primary/10",
                  )}
                >
                  {i.image_url ? (
                    <img src={i.image_url} alt={i.name} className="w-8 h-8 rounded-[8px] object-cover border border-border shrink-0" />
                  ) : (
                    <Package size={16} className="text-muted-foreground shrink-0" />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground break-words">{i.name}</p>
                    <p className="text-xs text-muted-foreground capitalize">
                      {i.category}{i.subcategory ? ` — ${i.subcategory}` : ""}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function TemplateLines({ templateId, canManage }: { templateId: string; canManage: boolean }) {
  const queryClient = useQueryClient()
  const { data: detail, isLoading } = useQuery({
    queryKey: ["inv-template", templateId],
    queryFn: () => getTemplateApi(templateId),
  })
  const { data: items = [] } = useQuery({ queryKey: ["inv-items"], queryFn: () => getItemsApi() })
  const [adding, setAdding] = useState(false)
  const [newItemId, setNewItemId] = useState("")
  const [newQty, setNewQty] = useState(1)
  const [removingLine, setRemovingLine] = useState<{ item_id: string; item_name: string } | null>(null)
  const [lightbox, setLightbox] = useState<{ url: string; caption?: string | null } | null>(null)

  // The API replaces the whole list, so every edit sends the full set — no
  // diffing on the client, and a half-applied edit is impossible.
  const save = useMutation({
    mutationFn: setTemplateItemsApi,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["inv-template", templateId] }),
  })

  if (isLoading || !detail) return <div className="px-4 pb-4"><Spinner /></div>

  const lines = detail.items.map((l) => ({ item_id: l.item_id, required_qty: l.required_qty }))
  const photos = detail.reference_photos ?? []
  const itemById = new Map(items.map((i) => [i.id, i]))
  const availableItems = items.filter((i) => !detail.items.some((l) => l.item_id === i.id))

  return (
    <div className="border-t border-border px-4 py-4 flex flex-col gap-5">
      {photos.length > 0 && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">{detail.name} Reference</h3>
            <span className="text-xs text-muted-foreground tabular-nums">{photos.length} photos</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {photos.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => p.url && setLightbox({ url: p.url, caption: p.caption })}
                className="text-left rounded-[10px] border border-border bg-background overflow-hidden hover:border-primary transition-colors cursor-pointer"
              >
                {p.url && (
                  <img
                    src={p.url}
                    alt={p.caption || "Reference"}
                    className="w-full h-32 object-cover block"
                  />
                )}
                {p.caption && (
                  <div className="px-2.5 py-1.5 text-xs font-medium text-foreground break-words">
                    {p.caption}
                  </div>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">Items Included</h3>
          <span className="text-xs text-muted-foreground tabular-nums">{detail.items.length}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {detail.items.map((line) => {
            const meta = itemById.get(line.item_id)
            return (
              <div key={line.item_id} className="flex items-center gap-3 p-2.5 rounded-[10px] border border-border bg-background">
                {meta?.image_url ? (
                  <img
                    src={meta.image_url}
                    alt={line.item_name}
                    className="w-12 h-12 rounded-[10px] object-cover shrink-0 border border-border"
                  />
                ) : (
                  <Package className="size-5 text-muted-foreground shrink-0 ml-1" />
                )}
                <div className="flex-1 min-w-0">
                  <span className="text-sm font-medium text-foreground break-words leading-snug block">{line.item_name}</span>
                </div>
                {canManage ? (
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="number" min={1} defaultValue={line.required_qty}
                      onBlur={(e) => {
                        const qty = Math.max(1, Number(e.target.value) || 1)
                        if (qty === line.required_qty) return
                        save.mutate({
                          id: templateId,
                          lines: lines.map((l) => l.item_id === line.item_id ? { ...l, required_qty: qty } : l),
                        })
                      }}
                      className="w-16 h-8 px-2 border border-border bg-card text-foreground rounded-[10px] text-sm text-right tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => setRemovingLine({ item_id: line.item_id, item_name: line.item_name })}
                      title="Remove part"
                      aria-label={`Remove ${line.item_name}`}
                      className="p-1.5 rounded-[10px] text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ) : (
                  <span className="text-sm font-semibold text-muted-foreground tabular-nums shrink-0">x{line.required_qty}</span>
                )}
              </div>
            )
          })}
        </div>

        {detail.items.length === 0 && (
          <p className="text-sm text-muted-foreground py-2">
            No parts list yet — nothing will be reported missing until there is one.
          </p>
        )}

        {canManage && (adding ? (
          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-border">
            <SearchableItemPicker
              items={availableItems}
              value={newItemId}
              onChange={setNewItemId}
            />
            <input
              type="number" min={1} value={newQty}
              onChange={(e) => setNewQty(Math.max(1, Number(e.target.value) || 1))}
              className="w-16 h-9 px-2 border border-border bg-background text-foreground rounded-[10px] text-sm text-right tabular-nums"
            />
            <button
              disabled={!newItemId}
              onClick={() => {
                save.mutate({ id: templateId, lines: [...lines, { item_id: newItemId, required_qty: newQty }] })
                setNewItemId(""); setNewQty(1); setAdding(false)
              }}
              className="h-9 px-4 bg-affair text-white rounded-[10px] text-sm font-semibold disabled:opacity-50 cursor-pointer"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => { setAdding(false); setNewItemId(""); setNewQty(1) }}
              className="h-9 px-3 border border-border text-muted-foreground hover:text-foreground rounded-[10px] text-sm cursor-pointer"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            onClick={() => setAdding(true)}
            className="flex items-center gap-1.5 text-sm font-medium text-primary hover:underline w-fit pt-1 cursor-pointer"
          >
            <Plus size={13} /> Add a part
          </button>
        ))}
      </div>

      {removingLine && (
        <ConfirmDialog
          title="Remove part"
          description={`Remove "${removingLine.item_name}" from this kit template?`}
          confirmLabel="Remove"
          destructive
          pending={save.isPending}
          onCancel={() => setRemovingLine(null)}
          onConfirm={() => {
            save.mutate(
              { id: templateId, lines: lines.filter((l) => l.item_id !== removingLine.item_id) },
              { onSuccess: () => setRemovingLine(null) },
            )
          }}
        />
      )}

      {lightbox && (
        <Dialog open onOpenChange={(o) => !o && setLightbox(null)}>
          <DialogContent className="sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>{lightbox.caption || "Reference Photo"}</DialogTitle>
            </DialogHeader>
            <img src={lightbox.url} alt={lightbox.caption || "Reference"} className="w-full max-h-[75vh] object-contain rounded-[10px]" />
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

/* ── items — a searchable, filterable image grid ─────────────────────────
 *
 * Matches the reference layout the operator wants: search + category filter
 * up top, an "Add Component" button, and a card per item with its photo,
 * category tag, total quantity (summed across every location, not just one),
 * and Adjust/Edit actions. The category-grouped read-only list this replaces
 * is gone — the filter dropdown does that job on demand instead.
 */

function Items() {
  const queryClient = useQueryClient()
  const { activeRole } = useAuth()
  const canEditItems = true
  const canDelete = activeRole === "admin"
  const { data: items = [], isLoading } = useQuery({ queryKey: ["inv-items"], queryFn: () => getItemsApi() })
  const { data: categories = [] } = useQuery({ queryKey: ["inv-categories"], queryFn: () => getItemCategoriesApi() })
  const { data: stock = [] } = useQuery<StockLevel[]>({ queryKey: ["inv-stock", ""], queryFn: () => getStockApi() })

  const [search, setSearch] = useState("")
  const [category, setCategory] = useState("")
  const [subcategory, setSubcategory] = useState("")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Item | null>(null)
  const [counting, setCounting] = useState<Item | null>(null)
  const [inspectingItem, setInspectingItem] = useState<Item | null>(null)
  const [viewingGroup, setViewingGroup] = useState<string | null>(null)
  const [deletingItem, setDeletingItem] = useState<Item | null>(null)
  const [deleteError, setDeleteError] = useState("")
  const [viewingPdf, setViewingPdf] = useState<{ url: string; title: string } | null>(null)

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteItemApi(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inv-items"] })
      setDeletingItem(null)
      setDeleteError("")
    },
    onError: (e: any) => setDeleteError(e?.response?.data?.detail ?? "Could not delete component"),
  })

  const selectedCategoryDef = useMemo(
    () => categories.find((c) => c.name === category),
    [categories, category],
  )
  const availableSubcategories = selectedCategoryDef?.subcategories ?? []

  const totalByItem = useMemo(() => {
    const totals: Record<string, number> = {}
    for (const level of stock) totals[level.item_id] = (totals[level.item_id] ?? 0) + level.qty
    return totals
  }, [stock])

  const filtered = items.filter((i) =>
    (!category || i.category === category) &&
    (!subcategory || i.subcategory === subcategory) &&
    (!search.trim() || i.name.toLowerCase().includes(search.trim().toLowerCase())),
  )

  // Sized/variant merchandise (T-Shirt S/M/L…) browses as one card — the
  // representative is just whichever variant sorts first, only used for the
  // photo/category/returnable badge; the real per-variant detail lives in
  // VariantsModal. Ungrouped items render exactly as before.
  const cards = useMemo(() => {
    const byGroup = new Map<string, Item[]>()
    const singles: Item[] = []
    for (const item of filtered) {
      if (item.variant_group) {
        const members = byGroup.get(item.variant_group)
        if (members) members.push(item)
        else byGroup.set(item.variant_group, [item])
      } else {
        singles.push(item)
      }
    }
    const groupCards = Array.from(byGroup.entries()).map(([groupName, members]) => {
      const sorted = [...members].sort((a, b) => a.name.localeCompare(b.name))
      const total = sorted.reduce((sum, m) => sum + (totalByItem[m.id] ?? 0), 0)
      return { kind: "group" as const, groupName, representative: sorted[0], memberCount: sorted.length, total }
    })
    const singleCards = singles.map((item) => ({ kind: "single" as const, item }))
    return [...groupCards, ...singleCards].sort((a, b) => {
      const nameA = a.kind === "group" ? a.groupName : a.item.name
      const nameB = b.kind === "group" ? b.groupName : b.item.name
      return nameA.localeCompare(nameB)
    })
  }, [filtered, totalByItem])

  useEffect(() => {
    setPage(1)
  }, [search, category, subcategory])

  const totalPages = Math.max(1, Math.ceil(cards.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedCards = cards.slice((safePage - 1) * pageSize, safePage * pageSize)

  if (isLoading) return <Spinner />

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div className="flex items-end gap-3 flex-wrap">
          <Field label="Search components">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name…"
                className="h-9 w-56 pl-8 pr-3 border border-border bg-background text-foreground rounded-xl text-sm"
              />
            </div>
          </Field>
          <Field label="Filter by category">
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value)
                setSubcategory("")
              }}
              className="h-9 px-3 border border-border bg-background text-foreground rounded-xl text-sm capitalize min-w-40"
            >
              <option value="">All categories</option>
              {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Filter by subcategory">
            <select
              value={subcategory}
              onChange={(e) => setSubcategory(e.target.value)}
              disabled={!category || availableSubcategories.length === 0}
              className="h-9 px-3 border border-border bg-background text-foreground rounded-xl text-sm capitalize min-w-40 disabled:opacity-50"
            >
              <option value="">All subcategories</option>
              {availableSubcategories.map((s) => (
                <option key={s.id} value={s.name}>{s.name}</option>
              ))}
            </select>
          </Field>
        </div>
        {canEditItems && (
          <button
            onClick={() => setOpen(true)}
            className="flex items-center gap-1.5 h-9 px-4 bg-primary text-primary-foreground text-sm font-medium rounded-xl hover:opacity-90"
          >
            <Plus size={14} /> Add Component
          </button>
        )}
      </div>

      {/* Below `sm`: a horizontal swipe slider (CSS scroll-snap, no JS
       *  library) — a 2-up grid squeezed every card's photo/badges/buttons
       *  too narrow to use on a phone. `sm:` and up reverts to the original
       *  grid untouched. */}
      <div className="flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory sm:grid sm:grid-cols-3 lg:grid-cols-4 sm:overflow-visible sm:pb-0">
        {pagedCards.map((card) => {
          const item = card.kind === "group" ? card.representative : card.item
          const total = card.kind === "group" ? card.total : (totalByItem[item.id] ?? 0)
          const displayName = card.kind === "group" ? card.groupName : item.name
          return (
            <div
              key={card.kind === "group" ? card.groupName : item.id}
              onClick={() => {
                if (card.kind === "group") setViewingGroup(card.groupName)
                else setInspectingItem(item)
              }}
              className="w-60 shrink-0 snap-start sm:w-auto sm:shrink rounded-[10px] border border-border bg-card hover:border-primary/60 overflow-hidden flex flex-col cursor-pointer transition-colors"
            >
              <div onClick={(e) => e.stopPropagation()}>
                <ItemPhoto item={item} canManage={canEditItems} />
              </div>
              <div className="p-3 flex flex-col gap-2 flex-1">
                <div>
                  <p className="text-sm font-semibold text-foreground" title={displayName}>{displayName}</p>
                  <div className="flex items-center gap-1.5 flex-wrap mt-1">
                    <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground capitalize">
                      <Tag size={11} /> {item.category}
                    </span>
                    {item.subcategory && (
                      <span className="inline-flex items-center text-xs px-2 py-0.5 rounded-full bg-muted/60 text-muted-foreground capitalize">
                        {item.subcategory}
                      </span>
                    )}
                    {card.kind === "group" && (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">
                        {card.memberCount} sizes
                      </span>
                    )}
                  </div>
                </div>
                {item.returnable_default && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400">
                      comes back
                    </span>
                  </div>
                )}
                <div className="mt-auto pt-1">
                  <p className="text-xs text-muted-foreground">Total Quantity</p>
                  <p className="text-lg font-bold text-foreground tabular-nums">{total}</p>
                </div>
                <div className="flex flex-col gap-1.5 pt-1" onClick={(e) => e.stopPropagation()}>
                  {card.kind === "group" ? (
                    <button
                      onClick={() => setViewingGroup(card.groupName)}
                      className="flex items-center justify-center gap-1.5 h-8 px-3 bg-primary text-primary-foreground text-xs font-medium rounded-lg hover:opacity-90 cursor-pointer"
                    >
                      <Boxes size={13} /> View sizes
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => setInspectingItem(item)}
                        className="flex-1 flex items-center justify-center gap-1.5 h-8 px-2.5 border border-primary/50 bg-transparent text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/10 cursor-pointer"
                      >
                        <Truck size={12} /> Vendors
                      </button>
                      <button
                        onClick={() => setCounting(item)}
                        className="flex-1 flex items-center justify-center gap-1.5 h-8 px-2.5 bg-primary text-primary-foreground text-xs font-semibold rounded-[10px] hover:opacity-90 cursor-pointer"
                      >
                        <Boxes size={12} /> Adjust
                      </button>
                    </div>
                  )}
                  {item.datasheet_url && (
                    <button
                      type="button"
                      onClick={() => setViewingPdf({ url: item.datasheet_url!, title: `${displayName} Datasheet` })}
                      className="flex items-center justify-center gap-1.5 h-8 px-3 border border-primary/25 bg-primary/5 text-primary text-xs font-medium rounded-lg hover:bg-primary/10 transition-colors cursor-pointer"
                    >
                      <FileText size={12} /> View datasheet
                    </button>
                  )}
                  {canEditItems && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => setEditing(item)}
                        className="flex-1 flex items-center justify-center gap-1.5 h-8 px-3 border border-border bg-background text-foreground text-xs font-medium rounded-lg hover:bg-muted/60 transition-colors"
                      >
                        <Pencil size={12} /> Edit{card.kind === "group" ? ` ${item.variant_label || item.name}` : ""}
                      </button>
                      {canDelete && (
                        <button
                          onClick={() => {
                            setDeleteError("")
                            setDeletingItem(item)
                          }}
                          title="Delete component"
                          className="flex items-center justify-center h-8 w-8 shrink-0 border border-border bg-background text-muted-foreground hover:text-red-600 hover:border-red-300 dark:hover:border-red-800 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-10 border border-dashed border-border rounded-2xl">
          {items.length === 0 ? "No components yet." : "Nothing matches that search."}
        </p>
      ) : (
        <PaginationBar
          page={safePage}
          pageSize={pageSize}
          total={cards.length}
          totalPages={totalPages}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="components"
        />
      )}

      {open && <ItemModal onClose={() => setOpen(false)} />}
      {editing && <ItemModal existing={editing} onClose={() => setEditing(null)} />}
      {counting && <StockCountModal itemId={counting.id} itemName={counting.name} onClose={() => setCounting(null)} />}
      {viewingGroup && <VariantsModal groupName={viewingGroup} onClose={() => setViewingGroup(null)} />}
      {inspectingItem && (
        <ItemDetailDrawer
          item={inspectingItem}
          stockLevels={stock.filter((s) => s.item_id === inspectingItem.id)}
          canManage={canEditItems}
          hasNestedModal={Boolean(editing || counting || viewingPdf || deletingItem)}
          onEdit={() => setEditing(inspectingItem)}
          onAdjust={() => setCounting(inspectingItem)}
          onViewPdf={(url, title) => setViewingPdf({ url, title })}
          onClose={() => setInspectingItem(null)}
        />
      )}

      {deletingItem && (
        <ConfirmDialog
          title="Delete component?"
          description={`Are you sure you want to delete "${deletingItem.name}"? This will permanently delete this component along with its stock counts and all movement history.`}
          confirmLabel="Delete"
          cancelLabel="Cancel"
          destructive
          pending={deleteMutation.isPending}
          error={deleteError}
          onCancel={() => {
            setDeletingItem(null)
            setDeleteError("")
          }}
          onConfirm={() => deleteMutation.mutate(deletingItem.id)}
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

/** Optional photo shown to instructors picking this off the shelf (B3).
 *  Click the thumbnail (or the placeholder) → file picker → crop modal → upload.
 *  No separate "crop" button — cropping is always part of the upload flow. */
function ItemPhoto({ item, canManage }: { item: Item; canManage: boolean }) {
  const queryClient = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const [cropSrc, setCropSrc] = useState<string | null>(null)
  const [cropOpen, setCropOpen] = useState(false)

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["inv-items"] })
  const upload = useMutation({
    mutationFn: setItemImageApi,
    onSuccess: () => {
      invalidate()
      setCropOpen(false)
      setCropSrc(null)
    },
  })
  const remove = useMutation({ mutationFn: removeItemImageApi, onSuccess: invalidate })

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCropSrc(reader.result)
        setCropOpen(true)
      }
    }
    reader.readAsDataURL(file)
    e.target.value = ""
  }

  if (!canManage) {
    return (
      <div className="relative w-full aspect-square bg-muted/40 border-b border-border flex items-center justify-center overflow-hidden">
        {item.image_url ? (
          <img src={item.image_url} alt="" className="w-full h-full object-cover" />
        ) : (
          <ImagePlus size={28} className="text-muted-foreground" />
        )}
      </div>
    )
  }

  return (
    <div className="relative group w-full aspect-square bg-muted/40 border-b border-border">
      <input
        ref={fileInput} type="file" accept="image/*" className="hidden"
        onChange={handleFilePicked}
      />
      <button
        type="button"
        onClick={() => fileInput.current?.click()}
        title={item.image_url ? "Replace photo" : "Add a photo"}
        className="w-full h-full flex items-center justify-center overflow-hidden hover:opacity-80 transition-opacity"
      >
        {item.image_url ? (
          <img src={item.image_url} alt="" className="w-full h-full object-cover" />
        ) : (
          <ImagePlus size={28} className="text-muted-foreground" />
        )}
      </button>
      {item.image_url && (
        <button
          type="button"
          onClick={() => remove.mutate(item.id)}
          title="Remove photo"
          className="absolute top-2 right-2 w-6 h-6 rounded-full bg-red-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
        >
          <X size={13} />
        </button>
      )}

      <ImageCropModal
        isOpen={cropOpen}
        onClose={() => {
          if (!upload.isPending) {
            setCropOpen(false)
            setCropSrc(null)
          }
        }}
        imageSrc={cropSrc}
        title="Crop Photo"
        aspect={1}
        showPreview={false}
        onCropComplete={(croppedFile) => upload.mutate({ id: item.id, file: croppedFile })}
        isUploading={upload.isPending}
      />
    </div>
  )
}

export function ItemModal({
  existing,
  onClose,
  onCreated,
}: {
  existing?: Item
  onClose: () => void
  onCreated?: (item: Item) => void
}) {
  const queryClient = useQueryClient()
  const { activeRole } = useAuth()
  const canDelete = activeRole === "admin"
  const isEdit = !!existing
  const { data: categories = [] } = useQuery({ queryKey: ["inv-categories"], queryFn: () => getItemCategoriesApi() })
  const [name, setName] = useState(existing?.name ?? "")
  const [category, setCategory] = useState<ItemCategory>(existing?.category ?? "")
  const [subcategory, setSubcategory] = useState(existing?.subcategory ?? "")
  const [returnable, setReturnable] = useState(existing?.returnable_default ?? false)
  const [description, setDescription] = useState(existing?.description ?? "")
  const [error, setError] = useState("")
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteError, setDeleteError] = useState("")
  const datasheetInputRef = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const [datasheetUrl, setDatasheetUrl] = useState<string | null>(existing?.datasheet_url ?? null)
  const [selectedPdfFile, setSelectedPdfFile] = useState<File | null>(null)
  const [imageUrl, setImageUrl] = useState<string | null>(existing?.image_url ?? null)
  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null)
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null)
  const [viewingPdf, setViewingPdf] = useState<{ url: string; title: string } | null>(null)

  const selectedCat = useMemo(
    () => categories.find((c) => c.name === category),
    [categories, category],
  )
  const availableSubcategories = selectedCat?.subcategories ?? []

  // Defensive: an item whose category name doesn't match any current row
  // (shouldn't happen — delete is refused while items use a category, and
  // rename relabels them) still needs its own value selectable so saving
  // the form doesn't silently change it to something else.
  const categoryOptions = existing && !categories.some((c) => c.name === existing.category)
    ? [{ id: "current", name: existing.category, sort_order: -1 }, ...categories]
    : categories

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["inv-items"] })

  const uploadImageMutation = useMutation({
    mutationFn: (file: File) => setItemImageApi({ id: existing!.id, file }),
    onSuccess: (updated) => {
      invalidate()
      setImageUrl(updated.image_url ?? null)
    },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not upload image"),
  })

  const removeImageMutation = useMutation({
    mutationFn: () => removeItemImageApi(existing!.id),
    onSuccess: () => {
      invalidate()
      setImageUrl(null)
    },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not remove image"),
  })

  const uploadDatasheetMutation = useMutation({
    mutationFn: (file: File) => setItemDatasheetApi({ id: existing!.id, file }),
    onSuccess: (updated) => {
      invalidate()
      setDatasheetUrl(updated.datasheet_url ?? null)
    },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not upload datasheet"),
  })

  const removeDatasheetMutation = useMutation({
    mutationFn: () => removeItemDatasheetApi(existing!.id),
    onSuccess: () => {
      invalidate()
      setDatasheetUrl(null)
    },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not remove datasheet"),
  })

  const mutation = useMutation({
    mutationFn: async () => {
      let item: Item
      if (isEdit) {
        item = await updateItemApi({
          id: existing!.id, name, category,
          subcategory: subcategory.trim() || null,
          returnable_default: returnable, description: description.trim() || null,
          variant_group: existing?.variant_group ?? null, variant_label: existing?.variant_label ?? null,
        })
      } else {
        item = await createItemApi({
          name, category,
          subcategory: subcategory.trim() || null,
          returnable_default: returnable,
          description: description.trim() || null,
          variant_group: null, variant_label: null,
        })
        if (selectedImageFile) {
          item = await setItemImageApi({ id: item.id, file: selectedImageFile })
        }
        if (selectedPdfFile) {
          item = await setItemDatasheetApi({ id: item.id, file: selectedPdfFile })
        }
      }
      return item
    },
    onSuccess: (item) => {
      invalidate()
      if (!isEdit) onCreated?.(item)
      onClose()
    },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not save the item"),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteItemApi(id),
    onSuccess: () => {
      invalidate()
      setConfirmDelete(false)
      onClose()
    },
    onError: (e: any) => setDeleteError(e?.response?.data?.detail ?? "Could not delete component"),
  })

  return (
    <Modal title={isEdit ? `Edit ${existing!.name}` : "New component"} onClose={onClose} maxWidth="sm:max-w-xl max-w-xl">
      <Field label="Name *">
        <input
          value={name} onChange={(e) => setName(e.target.value)}
          className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Category *">
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value)
              setSubcategory("")
            }}
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm capitalize"
          >
            {!category && <option value="">Choose…</option>}
            {categoryOptions.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Subcategory">
          <select
            value={subcategory}
            onChange={(e) => setSubcategory(e.target.value)}
            disabled={!category || availableSubcategories.length === 0}
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm capitalize disabled:opacity-50"
          >
            <option value="">None</option>
            {availableSubcategories.map((s) => (
              <option key={s.id} value={s.name}>{s.name}</option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Description">
        <textarea
          value={description ?? ""} onChange={(e) => setDescription(e.target.value)}
          rows={2}
          placeholder="Shown to instructors picking this up for a session."
          className="w-full px-3 py-2 border border-border bg-background text-foreground rounded-xl text-sm resize-y"
        />
      </Field>

      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (!file) return
          if (isEdit) {
            uploadImageMutation.mutate(file)
          } else {
            if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl)
            setSelectedImageFile(file)
            setImagePreviewUrl(URL.createObjectURL(file))
          }
          e.target.value = ""
        }}
      />

      <Field label="Item Photo">
        {isEdit ? (
          imageUrl ? (
            <div className="flex items-center justify-between gap-3 p-2.5 rounded-[10px] border border-border bg-muted/20">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={imageUrl}
                  alt={name || existing!.name}
                  className="w-12 h-12 rounded-[10px] object-cover border border-border shrink-0"
                />
                <span className="text-xs font-medium text-foreground">Photo uploaded</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  disabled={uploadImageMutation.isPending}
                  className="px-2.5 py-1 text-xs font-medium border border-border rounded-[10px] hover:bg-muted transition-colors cursor-pointer disabled:opacity-50"
                >
                  {uploadImageMutation.isPending ? "Uploading…" : "Replace"}
                </button>
                <button
                  type="button"
                  onClick={() => removeImageMutation.mutate()}
                  disabled={removeImageMutation.isPending}
                  className="px-2.5 py-1 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 rounded-[10px] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {removeImageMutation.isPending ? "…" : "Remove"}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between p-2.5 rounded-[10px] border border-dashed border-border">
              <div className="flex items-center gap-2 text-muted-foreground text-xs">
                <ImagePlus size={16} />
                <span>No photo uploaded</span>
              </div>
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                disabled={uploadImageMutation.isPending}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium border border-border rounded-[10px] hover:bg-muted transition-colors cursor-pointer disabled:opacity-50"
              >
                <Upload size={12} /> {uploadImageMutation.isPending ? "Uploading…" : "Upload Photo"}
              </button>
            </div>
          )
        ) : selectedImageFile ? (
          <div className="flex items-center justify-between gap-3 p-2.5 rounded-[10px] border border-border bg-muted/20">
            <div className="flex items-center gap-3 min-w-0">
              {imagePreviewUrl && (
                <img
                  src={imagePreviewUrl}
                  alt="Preview"
                  className="w-12 h-12 rounded-[10px] object-cover border border-border shrink-0"
                />
              )}
              <span className="text-xs font-medium text-foreground">{selectedImageFile.name}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl)
                setSelectedImageFile(null)
                setImagePreviewUrl(null)
              }}
              className="px-2.5 py-1 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 rounded-[10px] transition-colors cursor-pointer shrink-0"
            >
              Remove
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between p-2.5 rounded-[10px] border border-dashed border-border">
            <div className="flex items-center gap-2 text-muted-foreground text-xs">
              <ImagePlus size={16} />
              <span>Optional PNG, JPG, or WEBP photo</span>
            </div>
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium border border-border rounded-[10px] hover:bg-muted transition-colors cursor-pointer"
            >
              <Upload size={12} /> Choose Photo
            </button>
          </div>
        )}
      </Field>

      <input
        ref={datasheetInputRef}
        type="file"
        accept="application/pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (!file) return
          if (isEdit) {
            uploadDatasheetMutation.mutate(file)
          } else {
            setSelectedPdfFile(file)
          }
          e.target.value = ""
        }}
      />

      <Field label="Datasheet (PDF)">
        {isEdit ? (
          datasheetUrl ? (
            <div className="flex items-center justify-between p-2.5 rounded-xl border border-border bg-muted/20">
              <div className="flex items-center gap-2 min-w-0">
                <FileText size={16} className="text-primary shrink-0" />
                <span className="text-xs font-medium text-foreground truncate">Datasheet uploaded</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setViewingPdf({ url: datasheetUrl, title: `${name || existing!.name} Datasheet` })}
                  className="px-2.5 py-1 text-xs font-medium border border-border rounded-lg hover:bg-muted transition-colors cursor-pointer"
                >
                  View
                </button>
                <button
                  type="button"
                  onClick={() => datasheetInputRef.current?.click()}
                  disabled={uploadDatasheetMutation.isPending}
                  className="px-2.5 py-1 text-xs font-medium border border-border rounded-lg hover:bg-muted transition-colors cursor-pointer disabled:opacity-50"
                >
                  {uploadDatasheetMutation.isPending ? "Uploading…" : "Replace"}
                </button>
                <button
                  type="button"
                  onClick={() => removeDatasheetMutation.mutate()}
                  disabled={removeDatasheetMutation.isPending}
                  className="px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  {removeDatasheetMutation.isPending ? "…" : "Remove"}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between p-2.5 rounded-xl border border-dashed border-border">
              <div className="flex items-center gap-2 text-muted-foreground text-xs">
                <FileText size={16} />
                <span>No datasheet uploaded</span>
              </div>
              <button
                type="button"
                onClick={() => datasheetInputRef.current?.click()}
                disabled={uploadDatasheetMutation.isPending}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium border border-border rounded-lg hover:bg-muted transition-colors cursor-pointer disabled:opacity-50"
              >
                <Upload size={12} />
                <span>{uploadDatasheetMutation.isPending ? "Uploading…" : "Upload PDF"}</span>
              </button>
            </div>
          )
        ) : (
          selectedPdfFile ? (
            <div className="flex items-center justify-between p-2.5 rounded-xl border border-border bg-muted/20">
              <div className="flex items-center gap-2 min-w-0">
                <FileText size={16} className="text-primary shrink-0" />
                <span className="text-xs font-medium text-foreground truncate">{selectedPdfFile.name}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => datasheetInputRef.current?.click()}
                  className="px-2.5 py-1 text-xs font-medium border border-border rounded-lg hover:bg-muted transition-colors cursor-pointer"
                >
                  Change
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedPdfFile(null)}
                  className="px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition-colors cursor-pointer"
                >
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between p-2.5 rounded-xl border border-dashed border-border">
              <div className="flex items-center gap-2 text-muted-foreground text-xs">
                <FileText size={16} />
                <span>No PDF selected</span>
              </div>
              <button
                type="button"
                onClick={() => datasheetInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium border border-border rounded-lg hover:bg-muted transition-colors cursor-pointer"
              >
                <Upload size={12} />
                <span>Choose PDF</span>
              </button>
            </div>
          )
        )}
      </Field>

      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" checked={returnable} onChange={(e) => setReturnable(e.target.checked)} />
        <span className="text-sm text-foreground">Expected back</span>
      </label>

      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

      {isEdit && canDelete ? (
        <div className="flex items-center justify-between gap-2 mt-1">
          <button
            type="button"
            onClick={() => { setDeleteError(""); setConfirmDelete(true) }}
            className="inline-flex items-center gap-1.5 h-10 px-3 text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl transition-colors cursor-pointer"
          >
            <Trash2 size={13} /> Delete component
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 border border-border rounded-xl text-sm font-medium text-muted-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => { setError(""); mutation.mutate() }}
              disabled={!name.trim() || !category || mutation.isPending}
              className="h-10 px-5 bg-primary text-primary-foreground rounded-xl text-sm font-medium hover:opacity-90 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {mutation.isPending ? "…" : "Save"}
            </button>
          </div>
        </div>
      ) : (
        <ModalActions
          onCancel={onClose}
          onConfirm={() => { setError(""); mutation.mutate() }}
          loading={mutation.isPending}
          disabled={!name.trim() || !category}
          label={isEdit ? "Save" : "Create"}
        />
      )}

      {confirmDelete && existing && (
        <ConfirmDialog
          title="Delete component?"
          description={`Are you sure you want to delete "${existing.name}"? This will permanently delete this component along with its stock counts and all movement history.`}
          confirmLabel="Delete"
          cancelLabel="Cancel"
          destructive
          pending={deleteMutation.isPending}
          error={deleteError}
          onCancel={() => { setConfirmDelete(false); setDeleteError("") }}
          onConfirm={() => deleteMutation.mutate(existing.id)}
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
    </Modal>
  )
}

/* ── categories ────────────────────────────────────────────────────────── */

function Categories() {
  const queryClient = useQueryClient()
  const { activeRole } = useAuth()
  const canManage = activeRole !== "storekeeper"
  const { data: categories = [], isLoading } = useQuery({
    queryKey: ["inv-categories"],
    queryFn: () => getItemCategoriesApi(),
  })
  // Item counts per category and subcategory, so the delete button can be disabled up front
  const { data: items = [] } = useQuery({ queryKey: ["inv-items"], queryFn: () => getItemsApi() })
  const countByCategory = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const i of items) counts[i.category] = (counts[i.category] ?? 0) + 1
    return counts
  }, [items])

  const countBySubcategory = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const i of items) {
      if (i.subcategory) {
        counts[`${i.category}::${i.subcategory}`] = (counts[`${i.category}::${i.subcategory}`] ?? 0) + 1
      }
    }
    return counts
  }, [items])

  const [name, setName] = useState("")
  const [error, setError] = useState("")

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["inv-categories"] })
    queryClient.invalidateQueries({ queryKey: ["inv-items"] })
  }

  const create = useMutation({
    mutationFn: createItemCategoryApi,
    onSuccess: () => { invalidate(); setName("") },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not add that category"),
  })
  const remove = useMutation({
    mutationFn: deleteItemCategoryApi,
    onSuccess: () => { invalidate(); setError("") },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not delete that category"),
  })

  const removeSub = useMutation({
    mutationFn: deleteItemSubcategoryApi,
    onSuccess: () => { invalidate(); setError("") },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not delete that subcategory"),
  })

  if (isLoading) return <Spinner />

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-3">
        {canManage && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (name.trim() && !create.isPending) create.mutate(name.trim())
            }}
            className="flex items-center gap-2 shrink-0 w-full sm:w-80"
          >
            <input
              value={name}
              onChange={(e) => { setName(e.target.value); setError("") }}
              placeholder="New category name…"
              className="flex-1 min-w-0 h-9 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
            />
            <button
              type="submit"
              disabled={!name.trim() || create.isPending}
              className="flex items-center gap-1.5 h-9 px-4 bg-primary text-primary-foreground text-sm font-medium rounded-xl hover:opacity-90 disabled:opacity-50 shrink-0 cursor-pointer"
            >
              <Plus size={14} /> Add Category
            </button>
          </form>
        )}
      </div>

      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
        {categories.map((c) => {
          const inUse = countByCategory[c.name] ?? 0
          return (
            <div
              key={c.id}
              className="rounded-2xl border border-border bg-card overflow-hidden flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between px-4 py-3 gap-2 bg-card border-b border-border/40">
                  <RenamableCategory category={c} onSaved={invalidate} canManage={canManage} />
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {inUse} component{inUse === 1 ? "" : "s"}
                    </span>
                    {canManage && (
                      <button
                        onClick={() => remove.mutate(c.id)}
                        disabled={inUse > 0 || remove.isPending}
                        title={inUse > 0 ? "Still in use — move its components first" : "Delete category"}
                        className="text-xs text-red-600 dark:text-red-400 hover:underline disabled:text-muted-foreground disabled:no-underline disabled:cursor-not-allowed cursor-pointer"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>

                {/* Subcategories */}
                <div className="px-4 py-2.5 bg-muted/20 flex flex-col gap-2">
                  {c.subcategories && c.subcategories.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      {c.subcategories.map((s) => {
                        const inUseSub = countBySubcategory[`${c.name}::${s.name}`] ?? 0
                        return (
                          <div key={s.id} className="flex items-center justify-between pl-1 pr-0.5 gap-2">
                            <RenamableSubcategory
                              categoryId={c.id}
                              subcategory={s}
                              onSaved={invalidate}
                              canManage={canManage}
                            />
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[11px] text-muted-foreground tabular-nums">
                                {inUseSub} component{inUseSub === 1 ? "" : "s"}
                              </span>
                              {canManage && (
                                <button
                                  onClick={() => removeSub.mutate({ categoryId: c.id, id: s.id })}
                                  disabled={inUseSub > 0 || removeSub.isPending}
                                  title={inUseSub > 0 ? "Still in use — move its components first" : "Delete subcategory"}
                                  className="text-[11px] text-red-600 dark:text-red-400 hover:underline disabled:text-muted-foreground disabled:no-underline disabled:cursor-not-allowed cursor-pointer"
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground italic pl-1">No subcategories yet</span>
                  )}
                </div>
              </div>

              {canManage && (
                <div className="px-4 py-2.5 bg-muted/20 border-t border-border/40">
                  <AddSubcategoryInput
                    categoryId={c.id}
                    onAdded={invalidate}
                    onError={setError}
                  />
                </div>
              )}
            </div>
          )
        })}
        {categories.length === 0 && (
          <div className="col-span-full rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            No categories yet.
          </div>
        )}
      </div>
    </div>
  )
}

/** Click the name to rename in place — renaming re-labels every item already
 *  using the old name (handled server-side), so it never strands them. */
function RenamableCategory({ category, onSaved, canManage }: {
  category: ItemCategoryDef
  onSaved: () => void
  canManage: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(category.name)

  const mutation = useMutation({
    mutationFn: updateItemCategoryApi,
    onSuccess: () => { onSaved(); setEditing(false) },
  })

  if (!canManage) {
    return (
      <span className="flex items-center gap-1.5 text-sm font-medium text-foreground capitalize min-w-0 truncate" title={category.name}>
        <Tag size={13} className="shrink-0 text-muted-foreground" /> {category.name}
      </span>
    )
  }

  if (!editing) {
    return (
      <button
        onClick={() => { setValue(category.name); setEditing(true) }}
        className="flex items-center gap-1.5 text-sm font-medium text-foreground capitalize hover:text-primary min-w-0 truncate cursor-pointer text-left"
        title={canManage ? `Click to rename "${category.name}"` : category.name}
      >
        <Tag size={13} className="shrink-0 text-muted-foreground" />
        <span className="truncate">{category.name}</span>
      </button>
    )
  }

  return (
    <input
      autoFocus
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => {
        const trimmed = value.trim()
        if (trimmed && trimmed.toLowerCase() !== category.name.toLowerCase()) {
          mutation.mutate({ id: category.id, name: trimmed })
        } else {
          setEditing(false)
        }
      }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur() }}
      className="h-8 px-2 border border-border bg-background text-foreground rounded-lg text-sm flex-1 min-w-0"
    />
  )
}

function RenamableSubcategory({ categoryId, subcategory, onSaved, canManage }: {
  categoryId: string
  subcategory: ItemSubcategoryDef
  onSaved: () => void
  canManage: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(subcategory.name)

  const mutation = useMutation({
    mutationFn: (name: string) => updateItemSubcategoryApi({ categoryId, id: subcategory.id, name }),
    onSuccess: () => { onSaved(); setEditing(false) },
  })

  if (!canManage) {
    return (
      <span className="flex items-center gap-1.5 text-xs text-foreground capitalize min-w-0 truncate" title={subcategory.name}>
        <CornerDownRight size={12} className="shrink-0 text-muted-foreground" />
        <span className="truncate">{subcategory.name}</span>
      </span>
    )
  }

  if (!editing) {
    return (
      <button
        onClick={() => { setValue(subcategory.name); setEditing(true) }}
        className="flex items-center gap-1.5 text-xs text-foreground capitalize hover:text-primary min-w-0 truncate cursor-pointer text-left"
        title="Click to rename"
      >
        <CornerDownRight size={12} className="shrink-0 text-muted-foreground" />
        <span className="truncate">{subcategory.name}</span>
      </button>
    )
  }

  return (
    <input
      autoFocus
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => {
        const trimmed = value.trim()
        if (trimmed && trimmed.toLowerCase() !== subcategory.name.toLowerCase()) {
          mutation.mutate(trimmed)
        } else {
          setEditing(false)
        }
      }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur() }}
      className="h-7 px-2 border border-border bg-background text-foreground rounded-lg text-xs flex-1 min-w-0"
    />
  )
}

function AddSubcategoryInput({ categoryId, onAdded, onError }: {
  categoryId: string
  onAdded: () => void
  onError: (msg: string) => void
}) {
  const [name, setName] = useState("")
  const mutation = useMutation({
    mutationFn: () => createItemSubcategoryApi({ categoryId, name: name.trim() }),
    onSuccess: () => { setName(""); onAdded() },
    onError: (e: any) => onError(e?.response?.data?.detail ?? "Could not add subcategory"),
  })

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim() && !mutation.isPending) mutation.mutate()
      }}
      className="flex items-center gap-1.5 w-full"
    >
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="New subcategory…"
        className="h-7 flex-1 min-w-0 px-2 border border-border bg-background text-foreground rounded-lg text-xs"
      />
      <button
        type="submit"
        disabled={!name.trim() || mutation.isPending}
        className="flex items-center gap-1 h-7 px-2.5 bg-muted hover:bg-muted/80 text-foreground text-xs font-medium rounded-lg disabled:opacity-50 shrink-0 cursor-pointer"
      >
        <Plus size={11} /> Add
      </button>
    </form>
  )
}

/* ── locations ─────────────────────────────────────────────────────────── */

function Locations() {
  const { activeRole } = useAuth()
  const canManage = activeRole !== "storekeeper"
  const { data: locations = [], isLoading } = useQuery({
    queryKey: ["inv-locations-all"],
    queryFn: () => getLocationsApi(true),
  })
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Location | null>(null)

  if (isLoading) return <Spinner />

  const rowContent = (l: Location) => (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm font-semibold text-foreground">{l.name}</p>
            {!l.is_active && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">inactive</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground mt-1.5">
            <span className="inline-flex items-center gap-1">
              <Globe size={12} className="shrink-0" />
              {l.city_name ? `${l.city_name}${l.country ? `, ${l.country}` : ""}` : (l.country ?? "No city yet")}
            </span>
            {l.address && (
              <span className="inline-flex items-center gap-1 truncate max-w-xs">
                <Building2 size={12} className="shrink-0" />
                {l.address}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {l.maps_url && (
            <a
              href={l.maps_url} target="_blank" rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-muted transition-colors"
              title="Open in maps"
            >
              <MapPin size={14} />
            </a>
          )}
          {canManage && (
            <span className="p-1.5 rounded-lg text-muted-foreground">
              <Pencil size={13} />
            </span>
          )}
        </div>
      </div>
    </>
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          A location is a site — a workshop space, an office. Add a warehouse once you actually need to hold stock here.
        </p>
        {canManage && (
          <button
            onClick={() => setOpen(true)}
            className="flex items-center gap-1.5 h-9 px-4 bg-primary text-primary-foreground text-sm font-medium rounded-xl hover:opacity-90 shrink-0 cursor-pointer w-fit"
          >
            <Plus size={14} /> New location
          </button>
        )}
      </div>

      {locations.length === 0 ? (
        <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          No locations yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {locations.map((l) => canManage ? (
            <button
              key={l.id}
              onClick={() => setEditing(l)}
              className="rounded-[10px] border border-border bg-card p-4 text-left hover:border-primary/40 transition-colors cursor-pointer"
            >
              {rowContent(l)}
            </button>
          ) : (
            <div key={l.id} className="rounded-[10px] border border-border bg-card p-4">
              {rowContent(l)}
            </div>
          ))}
        </div>
      )}

      {canManage && (open || editing) && (
        <LocationModal
          location={editing}
          onClose={() => { setOpen(false); setEditing(null) }}
        />
      )}
    </div>
  )
}

function LocationModal({ location, onClose }: { location: Location | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const isEdit = !!location
  const [name, setName] = useState(location?.name ?? "")
  const [cityId, setCityId] = useState(location?.city_id ?? "")
  const [address, setAddress] = useState(location?.address ?? "")
  const [mapsUrl, setMapsUrl] = useState(location?.maps_url ?? "")
  const [error, setError] = useState("")

  const { data: cities = [] } = useQuery({ queryKey: ["inv-cities"], queryFn: () => getCitiesApi() })

  // A location is in a city, a city is in a country — the country shown is
  // always the picked city's, never entered by hand.
  const pickedCity = cities.find((c) => c.id === cityId)
  const countryName = pickedCity
    ? (getCountries().find((c) => c.code === pickedCity.country)?.name ?? pickedCity.country)
    : null

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["inv-locations-all"] })
    queryClient.invalidateQueries({ queryKey: ["inv-locations"] })
  }

  const mutation = useMutation({
    mutationFn: () => isEdit
      ? updateLocationApi({
          id: location!.id, name, city_id: cityId,
          address: address.trim() || null, maps_url: mapsUrl.trim() || null,
        })
      : createLocationApi({
          name, city_id: cityId,
          address: address.trim() || null, maps_url: mapsUrl.trim() || null,
        }),
    onSuccess: () => { invalidate(); onClose() },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not save the location"),
  })

  return (
    <Modal title={isEdit ? `Edit ${location!.name}` : "New location"} onClose={onClose}>
      <Field label="Name">
        <input
          value={name} onChange={(e) => setName(e.target.value)}
          placeholder="SpacePoint HQ, Al Ain Depot…"
          className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
        />
      </Field>
      <Field label="City">
        <select
          value={cityId} onChange={(e) => setCityId(e.target.value)}
          className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm cursor-pointer"
        >
          <option value="" disabled>— Pick a city —</option>
          {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <p className="text-xs text-muted-foreground mt-1">
          {countryName
            ? `Country: ${countryName} — derived from the city, always.`
            : "Every location sits in a city; the country follows from it."}
          {" "}Manage the city list in the Cities tab.
        </p>
      </Field>
      <Field label="Address (optional)">
        <input
          value={address} onChange={(e) => setAddress(e.target.value)}
          placeholder="Building, street, city"
          className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
        />
      </Field>
      <Field label="Maps link (optional)">
        <input
          value={mapsUrl} onChange={(e) => setMapsUrl(e.target.value)}
          placeholder="https://maps.google.com/…"
          className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
        />
        <p className="text-xs text-muted-foreground mt-1">
          Instructors sent here won't have to find the place themselves.
        </p>
      </Field>
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      <ModalActions
        onCancel={onClose}
        onConfirm={() => { setError(""); mutation.mutate() }}
        loading={mutation.isPending}
        disabled={!name.trim() || !cityId}
        label={isEdit ? "Save" : "Create"}
      />
    </Modal>
  )
}

/* ── cities ────────────────────────────────────────────────────────────── */

function Cities() {
  const { activeRole } = useAuth()
  const canManage = activeRole !== "storekeeper"
  const { data: cities = [], isLoading } = useQuery({
    queryKey: ["inv-cities-all"],
    queryFn: () => getCitiesApi(true),
  })
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<City | null>(null)

  const countriesByCode = useMemo(
    () => new Map(getCountries().map((item) => [item.code, item.name])),
    [],
  )

  if (isLoading) return <Spinner />

  const rowContent = (c: City) => (
    <>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <p className="text-sm font-semibold text-foreground truncate">{c.name}</p>
          {!c.is_active && (
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground shrink-0">inactive</span>
          )}
        </div>
        <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground mt-1">
          <Globe size={12} className="shrink-0" />
          <span>{countriesByCode.get(c.country) ?? c.country}</span>
        </p>
      </div>
      {canManage && (
        <span className="p-1.5 rounded-lg text-muted-foreground shrink-0">
          <Pencil size={13} />
        </span>
      )}
    </>
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Cities instructors can mark as open to work in, and where locations sit.
        </p>
        {canManage && (
          <button
            onClick={() => setOpen(true)}
            className="flex items-center gap-1.5 h-9 px-4 bg-primary text-primary-foreground text-sm font-medium rounded-xl hover:opacity-90 shrink-0 cursor-pointer w-fit"
          >
            <Plus size={14} /> New city
          </button>
        )}
      </div>

      {cities.length === 0 ? (
        <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          No cities yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {cities.map((c) => canManage ? (
            <button
              key={c.id}
              onClick={() => setEditing(c)}
              className="rounded-[10px] border border-border bg-card px-4 py-3 flex items-center justify-between gap-3 text-left hover:border-primary/40 transition-colors cursor-pointer"
            >
              {rowContent(c)}
            </button>
          ) : (
            <div key={c.id} className="rounded-[10px] border border-border bg-card px-4 py-3 flex items-center justify-between gap-3">
              {rowContent(c)}
            </div>
          ))}
        </div>
      )}

      {canManage && (open || editing) && (
        <CityModal city={editing} onClose={() => { setOpen(false); setEditing(null) }} />
      )}
    </div>
  )
}

function CityModal({ city, onClose }: { city: City | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const isEdit = !!city
  const [name, setName] = useState(city?.name ?? "")
  const [country, setCountry] = useState(city?.country ?? "AE")
  const [error, setError] = useState("")

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["inv-cities-all"] })
    queryClient.invalidateQueries({ queryKey: ["inv-cities"] })
  }

  const mutation = useMutation({
    mutationFn: () => isEdit
      ? updateCityApi({ id: city!.id, name, country })
      : createCityApi({ name, country }),
    onSuccess: () => { invalidate(); onClose() },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not save the city"),
  })

  return (
    <Modal title={isEdit ? `Edit ${city!.name}` : "New city"} onClose={onClose}>
      <Field label="Name">
        <input
          value={name} onChange={(e) => setName(e.target.value)}
          placeholder="Dubai, Abu Dhabi, Cairo…"
          className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
        />
      </Field>
      <Field label="Country">
        <CountrySelect
          value={country} onChange={setCountry} valueType="code"
          className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm cursor-pointer"
        />
      </Field>
      {isEdit && (
        <Field label="Status">
          <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer w-fit">
            <input
              type="checkbox" checked={city!.is_active}
              onChange={() => updateCityApi({ id: city!.id, is_active: !city!.is_active }).then(invalidate)}
            />
            Active
          </label>
        </Field>
      )}
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      <ModalActions
        onCancel={onClose}
        onConfirm={() => { setError(""); mutation.mutate() }}
        loading={mutation.isPending}
        disabled={!name.trim() || country.length !== 2}
        label={isEdit ? "Save" : "Create"}
      />
    </Modal>
  )
}

/* ── warehouses ────────────────────────────────────────────────────────── */

function Warehouses() {
  const { activeRole } = useAuth()
  const canManage = activeRole !== "storekeeper"
  const { data: warehouses = [], isLoading } = useQuery({
    queryKey: ["inv-warehouses-all"],
    queryFn: () => getWarehousesApi(undefined, true),
  })
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Warehouse | null>(null)
  const [managingCabins, setManagingCabins] = useState<Warehouse | null>(null)

  if (isLoading) return <Spinner />

  const rowContent = (w: Warehouse) => (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm font-semibold text-foreground">{w.name}</p>
            {w.code && (
              <span className="text-[11px] font-mono font-medium px-2 py-0.5 rounded-md bg-secondary text-secondary-foreground">
                {w.code}
              </span>
            )}
            {!w.is_active && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">inactive</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground mt-1.5">
            <span className="inline-flex items-center gap-1">
              <Building2 size={12} className="shrink-0" />
              {w.location_name}
            </span>
            {w.address && (
              <span className="inline-flex items-center gap-1 truncate max-w-xs">
                <MapPin size={12} className="shrink-0" />
                {w.address}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <Layers size={12} className="shrink-0" />
              {w.cabins?.length ?? 0} cabin{(w.cabins?.length ?? 0) === 1 ? "" : "s"}
            </span>
          </div>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setEditing(w)}
            className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors cursor-pointer shrink-0"
            title="Edit warehouse"
          >
            <Pencil size={13} />
          </button>
        )}
      </div>
      <div className="border-t border-border/60 pt-3 flex items-center justify-end">
        <button
          type="button"
          onClick={() => setManagingCabins(w)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-border rounded-xl bg-background hover:bg-muted text-foreground transition-colors cursor-pointer"
        >
          <MapPin size={13} className="text-primary" /> Cabins & Layout
        </button>
      </div>
    </>
  )

  return (
    <div className="flex flex-col gap-4">
      {canManage && (
        <div className="flex justify-end">
          <button
            onClick={() => setOpen(true)}
            className="flex items-center gap-1.5 h-9 px-4 bg-primary text-primary-foreground text-sm font-medium rounded-xl hover:opacity-90 shrink-0 cursor-pointer w-fit"
          >
            <Plus size={14} /> New warehouse
          </button>
        </div>
      )}

      {warehouses.length === 0 ? (
        <div className="rounded-[10px] border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          {canManage ? "No warehouses created yet. Click \"New warehouse\" above to add one." : "No warehouses created yet."}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {warehouses.map((w) => (
            <div key={w.id} className="rounded-[10px] border border-border bg-card p-4 flex flex-col justify-between gap-3">
              {rowContent(w)}
            </div>
          ))}
        </div>
      )}

      {canManage && (open || editing) && (
        <WarehouseEditModal
          warehouse={editing}
          onClose={() => { setOpen(false); setEditing(null) }}
        />
      )}

      {managingCabins && (
        <WarehouseCabinsModal
          warehouse={managingCabins}
          onClose={() => setManagingCabins(null)}
        />
      )}
    </div>
  )
}

function WarehouseEditModal({ warehouse, onClose }: { warehouse: Warehouse | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const isEdit = !!warehouse
  const { data: locations = [] } = useQuery({
    queryKey: ["inv-locations"],
    queryFn: () => getLocationsApi(),
  })

  const [name, setName] = useState(warehouse?.name ?? "")
  const [code, setCode] = useState(warehouse?.code ?? "")
  const [locationId, setLocationId] = useState(warehouse?.location_id ?? (locations[0]?.id ?? ""))
  const [address, setAddress] = useState(warehouse?.address ?? "")
  const [notes, setNotes] = useState(warehouse?.notes ?? "")
  const [pickupEnabled, setPickupEnabled] = useState(warehouse?.pickup_enabled ?? false)
  const [pickupHours, setPickupHours] = useState(warehouse?.pickup_hours ?? "")
  const [pickupAddress, setPickupAddress] = useState(warehouse?.pickup_address ?? "")
  const [error, setError] = useState("")

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["inv-warehouses-all"] })
    queryClient.invalidateQueries({ queryKey: ["inv-warehouses"] })
    queryClient.invalidateQueries({ queryKey: ["inv-logistics"] })
  }

  const mutation = useMutation({
    mutationFn: () =>
      isEdit
        ? updateWarehouseApi({
            id: warehouse!.id,
            name: name.trim(),
            code: code.trim() || undefined,
            location_id: locationId,
            address: address.trim() || undefined,
            notes: notes.trim() || undefined,
            pickup_enabled: pickupEnabled,
            pickup_hours: pickupHours.trim() || null,
            pickup_address: pickupAddress.trim() || null,
          })
        : createWarehouseApi({
            location_id: locationId,
            name: name.trim(),
            code: code.trim() || undefined,
            address: address.trim() || undefined,
            notes: notes.trim() || undefined,
            pickup_enabled: pickupEnabled,
            pickup_hours: pickupHours.trim() || null,
            pickup_address: pickupAddress.trim() || null,
          }),
    onSuccess: () => {
      invalidate()
      onClose()
    },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not save warehouse"),
  })

  return (
    <Modal title={isEdit ? `Edit ${warehouse!.name}` : "New warehouse"} onClose={onClose}>
      <Field label="Warehouse Name *">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Dubai Central Warehouse, Al Quoz Depot"
          className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
        />
      </Field>

      <Field label="Parent Location *">
        <select
          value={locationId}
          onChange={(e) => setLocationId(e.target.value)}
          className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
        >
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name} ({l.country})
            </option>
          ))}
        </select>
      </Field>

      <Field label="Code">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="e.g. WH-DXB-01"
          className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm font-mono"
        />
      </Field>

      <Field label="Address">
        <input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Depot or storage address"
          className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
        />
      </Field>

      <label className="inline-flex items-center gap-2 text-sm text-foreground cursor-pointer select-none">
        <input
          type="checkbox"
          checked={pickupEnabled}
          onChange={(e) => setPickupEnabled(e.target.checked)}
          className="w-4 h-4 accent-primary"
        />
        <span>Client Pickup Enabled</span>
      </label>

      {pickupEnabled && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Pickup Hours">
            <input
              value={pickupHours}
              onChange={(e) => setPickupHours(e.target.value)}
              placeholder="Mon - Fri, 10 AM - 6 PM"
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
            />
          </Field>
          <Field label="Pickup Address">
            <input
              value={pickupAddress}
              onChange={(e) => setPickupAddress(e.target.value)}
              placeholder="Reception desk / warehouse gate"
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
            />
          </Field>
        </div>
      )}

      <Field label="Notes">
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className="w-full px-3 py-2 border border-border bg-background text-foreground rounded-[10px] text-sm resize-y"
        />
      </Field>

      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

      <ModalActions
        onCancel={onClose}
        onConfirm={() => {
          setError("")
          mutation.mutate()
        }}
        loading={mutation.isPending}
        disabled={!name.trim() || !locationId}
        label={isEdit ? "Save" : "Create"}
      />
    </Modal>
  )
}

function ItemDetailDrawer({
  item,
  stockLevels,
  canManage,
  hasNestedModal,
  onEdit,
  onAdjust,
  onViewPdf,
  onClose,
}: {
  item: Item
  stockLevels: StockLevel[]
  canManage: boolean
  hasNestedModal: boolean
  onEdit: () => void
  onAdjust: () => void
  onViewPdf: (url: string, title: string) => void
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const [attachOpen, setAttachOpen] = useState(false)
  const [vendorId, setVendorId] = useState("")
  const [unitPrice, setUnitPrice] = useState("")
  const [vendorSku, setVendorSku] = useState("")
  const [leadTime, setLeadTime] = useState("")
  const [productUrl, setProductUrl] = useState("")
  const [isPreferred, setIsPreferred] = useState(false)

  const { data: itemVendors = [], isLoading: loadingVendors } = useQuery({
    queryKey: ["inv-item-vendors", item.id],
    queryFn: () => getItemVendorsApi(item.id),
  })

  const { data: allVendors = [] } = useQuery({
    queryKey: ["inv-vendors-picker"],
    queryFn: () => getVendorsApi({ active_only: true }),
    enabled: attachOpen,
  })

  useEffect(() => {
    if (hasNestedModal) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [hasNestedModal, onClose])

  const attachMut = useMutation({
    mutationFn: () => {
      if (!vendorId) throw new Error("Select a vendor")
      const priceNum = Number(unitPrice)
      if (!Number.isFinite(priceNum) || priceNum < 0) throw new Error("Enter a valid price (AED)")
      return attachVendorItemApi({
        vendorId,
        item_id: item.id,
        unit_price_aed: priceNum,
        vendor_sku: vendorSku.trim() || null,
        lead_time_days: leadTime.trim() ? Number(leadTime) : null,
        product_url: productUrl.trim() || null,
        is_preferred: isPreferred,
      })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-item-vendors", item.id] })
      qc.invalidateQueries({ queryKey: ["inv-vendors"] })
      setAttachOpen(false)
      setVendorId("")
      setUnitPrice("")
      setVendorSku("")
      setLeadTime("")
      setProductUrl("")
      setIsPreferred(false)
      toast.success("Vendor linked to item")
    },
    onError: (e: any) => {
      toast.error(e?.response?.data?.detail || e?.message || "Could not link vendor")
    },
  })

  const totalQty = stockLevels.reduce((s, l) => s + l.qty, 0)

  return createPortal(
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl h-full bg-background border-l border-border overflow-y-auto p-5 sm:p-6 flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
          <div className="flex items-start gap-3.5 min-w-0">
            {item.image_url ? (
              <img
                src={item.image_url}
                alt={item.name}
                className="w-16 h-16 rounded-[10px] object-cover border border-border shrink-0 bg-muted"
              />
            ) : (
              <div className="w-16 h-16 rounded-[10px] border border-border bg-muted flex items-center justify-center shrink-0">
                <Boxes size={22} className="text-muted-foreground" />
              </div>
            )}
            <div className="flex flex-col gap-1.5 min-w-0">
              <h2 className="text-xl font-bold text-foreground">{item.name}</h2>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[10px] text-xs font-medium bg-muted text-muted-foreground capitalize">
                  <Tag size={11} /> {item.category}
                </span>
                {item.subcategory && (
                  <span className="inline-flex px-2.5 py-0.5 rounded-[10px] text-xs font-medium bg-muted/60 text-muted-foreground capitalize">
                    {item.subcategory}
                  </span>
                )}
                <span className="inline-flex px-2.5 py-0.5 rounded-[10px] border-[3px] border-primary/50 bg-transparent text-xs font-bold text-primary tabular-nums">
                  Total Stock: {totalQty}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-[10px] border border-border bg-card text-foreground hover:bg-muted cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={onAdjust}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-primary text-primary-foreground text-xs font-semibold rounded-[10px] hover:opacity-90 cursor-pointer"
          >
            <Boxes size={13} /> Adjust Stock
          </button>
          {canManage && (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-border bg-transparent text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted cursor-pointer"
            >
              <Pencil size={13} /> Edit Item
            </button>
          )}
          {item.datasheet_url && (
            <button
              type="button"
              onClick={() => onViewPdf(item.datasheet_url!, `${item.name} Datasheet`)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-primary/50 bg-transparent text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/10 cursor-pointer"
            >
              <FileText size={13} /> Datasheet
            </button>
          )}
        </div>

        {/* Vendors & Prices Section */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-sm font-bold text-foreground uppercase tracking-wider inline-flex items-center gap-1.5">
              <Truck size={15} className="text-primary" /> Vendors & Prices ({itemVendors.length})
            </h3>
            <button
              type="button"
              onClick={() => setAttachOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 h-8 px-3 border-[3px] border-primary/60 bg-transparent text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/10 cursor-pointer"
            >
              <Plus size={13} /> Link Vendor
            </button>
          </div>

          {attachOpen && (
            <div className="rounded-[10px] border border-primary/40 bg-card p-4 flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-muted-foreground uppercase">
                    Vendor *
                  </span>
                  <select
                    value={vendorId}
                    onChange={(e) => setVendorId(e.target.value)}
                    className="h-9 px-3 bg-background border border-border rounded-[10px] text-xs text-foreground"
                  >
                    <option value="">Select vendor...</option>
                    {allVendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-muted-foreground uppercase">
                    Unit Price (AED) *
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={unitPrice}
                    onChange={(e) => setUnitPrice(e.target.value)}
                    placeholder="0.00"
                    className="h-9 px-3 bg-background border border-border rounded-[10px] text-xs tabular-nums text-foreground"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-muted-foreground uppercase">
                    Vendor SKU
                  </span>
                  <input
                    type="text"
                    value={vendorSku}
                    onChange={(e) => setVendorSku(e.target.value)}
                    className="h-9 px-3 bg-background border border-border rounded-[10px] text-xs font-mono text-foreground"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-muted-foreground uppercase">
                    Delivery Time (Days)
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={leadTime}
                    onChange={(e) => setLeadTime(e.target.value)}
                    className="h-9 px-3 bg-background border border-border rounded-[10px] text-xs tabular-nums text-foreground"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-muted-foreground uppercase">
                  Product URL
                </span>
                <input
                  type="url"
                  value={productUrl}
                  onChange={(e) => setProductUrl(e.target.value)}
                  placeholder="https://..."
                  className="h-9 px-3 bg-background border border-border rounded-[10px] text-xs text-foreground"
                />
              </label>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPreferred}
                    onChange={(e) => setIsPreferred(e.target.checked)}
                    className="w-4 h-4 accent-primary"
                  />
                  Preferred vendor
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAttachOpen(false)}
                    className="h-8 px-3 rounded-[10px] border border-border bg-background text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={attachMut.isPending}
                    onClick={() => attachMut.mutate()}
                    className="h-8 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  >
                    {attachMut.isPending ? "Saving..." : "Save Vendor Price"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {loadingVendors ? (
            <Spinner />
          ) : itemVendors.length === 0 ? (
            <div className="rounded-[10px] border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
              No vendors linked to this item yet.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {itemVendors.map((vi) => (
                <div
                  key={vi.id}
                  className="rounded-[10px] border border-border bg-card p-3.5 flex items-center justify-between gap-3 flex-wrap"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <LogoAvatar
                      url={vi.vendor_logo_url}
                      name={vi.vendor_name || "Vendor"}
                      size="sm"
                      className="mt-0.5"
                    />
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-foreground">
                          {vi.vendor_name || "Vendor"}
                        </span>
                        {vi.is_preferred && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] border-[3px] border-green-600/40 bg-transparent text-[11px] font-semibold text-green-700 dark:text-green-400">
                            <Star size={10} /> Preferred
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 flex-wrap text-xs text-muted-foreground">
                        {vi.vendor_sku && <span className="font-mono">{vi.vendor_sku}</span>}
                        {vi.lead_time_days != null && (
                          <span className="tabular-nums">Delivery: {vi.lead_time_days}d</span>
                        )}
                        {vi.product_url && (
                          <a
                            href={ensureAbsoluteUrl(vi.product_url)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-primary hover:underline"
                          >
                            Product link <ExternalLink size={11} />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-base font-bold text-foreground tabular-nums">
                      {vi.unit_price_aed.toFixed(2)} {vi.currency}
                    </div>
                    {vi.last_price_at && (
                      <div className="text-[11px] text-muted-foreground tabular-nums">
                        Updated {new Date(vi.last_price_at).toLocaleDateString()}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Warehouse Stock Breakdown */}
        <div className="flex flex-col gap-2 pt-3 border-t border-border">
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Stock by Warehouse
          </h3>
          {stockLevels.length === 0 ? (
            <p className="text-xs text-muted-foreground">No warehouse stock recorded.</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {stockLevels.map((lvl) => (
                <div
                  key={`${lvl.warehouse_id}-${lvl.item_id}`}
                  className="rounded-[10px] border border-border bg-card px-3.5 py-2.5 flex items-center justify-between text-xs"
                >
                  <div>
                    <span className="font-semibold text-foreground">{lvl.warehouse_name}</span>
                    {lvl.location_name && (
                      <span className="text-muted-foreground ml-2">{lvl.location_name}</span>
                    )}
                  </div>
                  <span className="font-bold text-foreground tabular-nums">{lvl.qty}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
