import { useMemo, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { isAxiosError } from "axios"
import { Plus, Trash2, Upload, X } from "lucide-react"
import { getItemsApi, getTemplatesApi, getWarehousesApi } from "@/api/inventory"
import { createShopItem, updateShopItem, updateShopItemAllocations } from "@/api/shop"
import { uploadWebsiteAsset } from "@/api/websiteConfig"
import { Modal, ModalActions } from "@/pages/admin/components/common"
import { AssetField } from "@/pages/operations/website/WebsiteManagement"
import { ItemPickerField } from "@/components/inventory/ItemPickerField"
import { useToast } from "@/components/ui/toast"
import type {
  ShopAllocationMode,
  ShopCheckoutMode,
  ShopItem,
  ShopProductType,
  ShopSpecItem,
} from "@/types/shop"

const WEBSITE_BASE_URL =
  (import.meta.env.VITE_WEBSITE_URL as string | undefined)?.replace(/\/$/, "") ||
  (typeof window !== "undefined" &&
  window.location.hostname !== "localhost" &&
  window.location.hostname !== "127.0.0.1"
    ? "https://spacepoint.ae"
    : "http://localhost:4321")

export function resolveWebsiteAsset(url: string | null | undefined): string {
  const raw = (url ?? "").trim()
  if (!raw) return ""
  if (/^(https?:|data:|blob:)/i.test(raw)) return raw
  const path = raw.startsWith("/") ? raw : `/${raw}`
  return `${WEBSITE_BASE_URL}${encodeURI(path)}`
}

export function shopErrorDetail(e: unknown, fallback: string): string {
  if (isAxiosError(e)) {
    const detail = (e.response?.data as { detail?: unknown } | undefined)?.detail
    if (typeof detail === "string") return detail
  } else if (e instanceof Error) {
    return e.message
  }
  return fallback
}

interface DraftAllocation {
  warehouse_id: string
  warehouse_name: string
  allocation_mode: ShopAllocationMode
  sellable_cap: string
  raw_available: number
}

export function ShopProductModal({
  item,
  onClose,
}: {
  item: ShopItem | null
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const { data: catalogItems = [] } = useQuery({
    queryKey: ["inv-items"],
    queryFn: () => getItemsApi(),
  })
  const { data: templates = [] } = useQuery({
    queryKey: ["inv-templates"],
    queryFn: getTemplatesApi,
  })
  const { data: warehouses = [] } = useQuery({
    queryKey: ["inv-warehouses"],
    queryFn: () => getWarehousesApi(),
  })

  const [productType, setProductType] = useState<ShopProductType>(item?.product_type ?? "item")
  const [checkoutMode, setCheckoutMode] = useState<ShopCheckoutMode>(
    item?.checkout_mode ?? "stripe_eligible",
  )
  const [slug, setSlug] = useState(item?.slug ?? "")
  const [name, setName] = useState(item?.display_name ?? "")
  const [subtitle, setSubtitle] = useState(item?.subtitle ?? "")
  const [description, setDescription] = useState(item?.description ?? "")
  const [price, setPrice] = useState(item != null ? String(item.price_aed) : "")
  const [compareAt, setCompareAt] = useState(
    item?.compare_at_price_aed != null ? String(item.compare_at_price_aed) : "",
  )
  const [weightKg, setWeightKg] = useState(item != null ? String(item.weight_kg) : "0.5")
  const [cover, setCover] = useState(item?.cover_image_url ?? "")
  const [gallery, setGallery] = useState((item?.gallery_images ?? []).join("\n"))
  const [catalogId, setCatalogId] = useState(item?.item_id ?? "")
  const [kitTemplateId, setKitTemplateId] = useState(item?.kit_template_id ?? "")
  const [published, setPublished] = useState(item?.is_published ?? false)
  const [preorder, setPreorder] = useState(item?.is_preorder_enabled ?? true)
  const [preorderMsg, setPreorderMsg] = useState(
    item?.preorder_message ?? "Pre-order available — Estimated dispatch within 2-3 weeks",
  )
  const [order, setOrder] = useState(String(item?.display_order ?? 0))
  const [careEnabled, setCareEnabled] = useState(item?.care_plus_enabled ?? false)
  const [carePrice, setCarePrice] = useState(
    item?.care_plus_price_aed != null ? String(item.care_plus_price_aed) : "",
  )
  const [instCareEnabled, setInstCareEnabled] = useState(
    item?.care_plus_institutional_enabled ?? false,
  )
  const [instCarePrice, setInstCarePrice] = useState(
    item?.care_plus_institutional_price_aed != null
      ? String(item.care_plus_institutional_price_aed)
      : "",
  )
  const [specs, setSpecs] = useState<ShopSpecItem[]>(item?.specs ?? [])

  const initialAllocMap = useMemo(() => {
    const map: Record<string, DraftAllocation> = {}
    for (const a of item?.allocations ?? []) {
      map[a.warehouse_id] = {
        warehouse_id: a.warehouse_id,
        warehouse_name: a.warehouse_name,
        allocation_mode: a.allocation_mode,
        sellable_cap: a.sellable_cap != null ? String(a.sellable_cap) : "",
        raw_available: a.raw_available,
      }
    }
    for (const w of warehouses) {
      if (!map[w.id]) {
        map[w.id] = {
          warehouse_id: w.id,
          warehouse_name: w.name,
          allocation_mode: "all_available",
          sellable_cap: "",
          raw_available: 0,
        }
      }
    }
    return map
  }, [item, warehouses])

  const [allocEdits, setAllocEdits] = useState<Record<string, Partial<DraftAllocation>>>({})

  const effectiveAllocs = useMemo(() => {
    return Object.values(initialAllocMap).map((base) => {
      const ov = allocEdits[base.warehouse_id]
      return { ...base, ...ov }
    })
  }, [initialAllocMap, allocEdits])

  const handleTypeChange = (next: ShopProductType) => {
    setProductType(next)
    if (next === "kit" || next === "training") {
      setCheckoutMode("team_only")
    }
  }

  const galleryFileRef = useRef<HTMLInputElement | null>(null)
  const [galleryUploading, setGalleryUploading] = useState(false)
  const galleryList = useMemo(
    () =>
      gallery
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
    [gallery],
  )

  const handleGalleryFilesUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setGalleryUploading(true)
    try {
      const uploadedUrls: string[] = []
      for (const file of Array.from(files)) {
        const res = await uploadWebsiteAsset(file)
        uploadedUrls.push(res.url)
      }
      setGallery((prev) => {
        const existing = prev
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean)
        return [...existing, ...uploadedUrls].join("\n")
      })
      toast.success(
        uploadedUrls.length === 1
          ? "Gallery image uploaded"
          : `${uploadedUrls.length} gallery images uploaded`,
      )
    } catch (e) {
      toast.error(shopErrorDetail(e, "Failed to upload gallery image"))
    } finally {
      setGalleryUploading(false)
      if (galleryFileRef.current) galleryFileRef.current.value = ""
    }
  }

  const removeGalleryImage = (idx: number) => {
    setGallery(galleryList.filter((_, i) => i !== idx).join("\n"))
  }

  const save = useMutation({
    mutationFn: async () => {
      if (!slug.trim()) throw new Error("Slug is required")
      if (!name.trim()) throw new Error("Display name is required")
      const priceNum = Number(price)
      if (!Number.isFinite(priceNum) || priceNum < 0) {
        throw new Error("Price must be a non-negative number")
      }
      const weightNum = Number(weightKg)
      if (!Number.isFinite(weightNum) || weightNum < 0) {
        throw new Error("Weight must be zero or positive")
      }
      const compareNum = compareAt.trim() ? Number(compareAt) : null
      if (compareNum !== null && (!Number.isFinite(compareNum) || compareNum < 0)) {
        throw new Error("Compare-at price must be non-negative")
      }
      const careNum = careEnabled && carePrice.trim() ? Number(carePrice) : null
      const instCareNum =
        instCareEnabled && instCarePrice.trim() ? Number(instCarePrice) : null

      const linkedCatalogItem =
        productType === "item"
          ? catalogItems.find((ci) => ci.id === catalogId.trim()) ?? null
          : null
      const inheritedCategory =
        productType === "item"
          ? linkedCatalogItem?.category ?? null
          : productType === "kit"
            ? "Kits"
            : item?.category ?? null

      const cleanSpecs = specs.filter((s) => s.label.trim() && s.value.trim())
      const payload = {
        slug: slug.trim().toLowerCase().replace(/\s+/g, "-"),
        display_name: name.trim(),
        subtitle: subtitle.trim() || null,
        description: description.trim() || null,
        product_type: productType,
        category: inheritedCategory,
        kit_template_id: productType === "kit" ? kitTemplateId.trim() || null : null,
        checkout_mode: checkoutMode,
        price_aed: Math.round(priceNum * 100) / 100,
        compare_at_price_aed:
          compareNum !== null ? Math.round(compareNum * 100) / 100 : null,
        weight_kg: Math.round(weightNum * 100) / 100,
        cover_image_url: cover.trim() || null,
        gallery_images: gallery
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        specs: cleanSpecs.map((s) => ({ label: s.label.trim(), value: s.value.trim() })),
        customization_options: item?.customization_options ?? [],
        care_plus_enabled: careEnabled,
        care_plus_price_aed: careNum,
        care_plus_institutional_enabled: instCareEnabled,
        care_plus_institutional_price_aed: instCareNum,
        item_id: productType === "item" ? catalogId.trim() || null : null,
        is_published: published,
        is_preorder_enabled: preorder,
        preorder_message: preorderMsg.trim() || "Coming Soon",
        display_order: Number(order) || 0,
      }

      const saved = item
        ? await updateShopItem(item.id, payload)
        : await createShopItem(payload)

      if (productType !== "training" && effectiveAllocs.length > 0) {
        await updateShopItemAllocations(
          saved.id,
          effectiveAllocs.map((a) => ({
            warehouse_id: a.warehouse_id,
            allocation_mode: a.allocation_mode,
            sellable_cap:
              a.allocation_mode === "capped" && a.sellable_cap.trim() !== ""
                ? Math.max(0, Number(a.sellable_cap) || 0)
                : null,
          })),
        )
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["shop-items"] })
      toast.success(item ? "Product updated" : "Product added to shop")
      onClose()
    },
    onError: (e) => toast.error(shopErrorDetail(e, "Could not save this product")),
  })

  return (
    <Modal
      title={item ? `Edit ${item.display_name}` : "New Shop Product"}
      onClose={onClose}
      maxWidth="sm:max-w-3xl max-w-3xl"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Product Type *
          </span>
          <select
            value={productType}
            onChange={(e) => handleTypeChange(e.target.value as ShopProductType)}
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
          >
            <option value="item">Hardware Item</option>
            <option value="kit">Serialized Kit</option>
            <option value="training">Training / Workshop</option>
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Checkout Mode *
          </span>
          <select
            value={checkoutMode}
            onChange={(e) => setCheckoutMode(e.target.value as ShopCheckoutMode)}
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
          >
            <option value="stripe_eligible">Stripe Eligible</option>
            <option value="team_only">Team Request Only</option>
          </select>
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Slug *
          </span>
          <input
            type="text"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="cubesat-trainer-kit"
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Display Name *
          </span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="CubeSat Ground Station Kit"
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
          />
        </label>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Price AED *
          </span>
          <input
            type="number"
            min="0"
            step="0.01"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Compare At AED
          </span>
          <input
            type="number"
            min="0"
            step="0.01"
            value={compareAt}
            onChange={(e) => setCompareAt(e.target.value)}
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Weight kg *
          </span>
          <input
            type="number"
            min="0"
            step="0.1"
            value={weightKg}
            onChange={(e) => setWeightKg(e.target.value)}
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Display Order
          </span>
          <input
            type="number"
            value={order}
            onChange={(e) => setOrder(e.target.value)}
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
          />
        </label>
      </div>

      {productType === "item" && (
        <ItemPickerField
          label="Linked Catalogue Item"
          value={catalogId}
          onChange={(id) => setCatalogId(id)}
          allowNone
          noneLabel="None (Pre-order / Merch without ledger tracking)"
        />
      )}

      {productType === "kit" && (
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Linked Kit Template *
          </span>
          <select
            value={kitTemplateId}
            onChange={(e) => setKitTemplateId(e.target.value)}
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
          >
            <option value="">Select kit template</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.code})
              </option>
            ))}
          </select>
        </label>
      )}

      {productType !== "training" && effectiveAllocs.length > 0 && (
        <div className="flex flex-col gap-2 pt-2 border-t border-border">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Warehouse Sellable Allocation
          </span>
          <div className="flex flex-col gap-2">
            {effectiveAllocs.map((a) => (
              <div
                key={a.warehouse_id}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5 border border-border rounded-[10px]"
              >
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-foreground">{a.warehouse_name}</span>
                  <span className="text-xs text-muted-foreground font-mono">
                    Live: {a.raw_available}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={a.allocation_mode}
                    onChange={(e) =>
                      setAllocEdits((prev) => ({
                        ...prev,
                        [a.warehouse_id]: {
                          ...prev[a.warehouse_id],
                          allocation_mode: e.target.value as ShopAllocationMode,
                        },
                      }))
                    }
                    className="h-9 px-2.5 bg-background border border-border rounded-[10px] text-xs text-foreground"
                  >
                    <option value="all_available">All Available</option>
                    <option value="capped">Cap Max Sellable</option>
                    <option value="disabled">Disabled</option>
                  </select>
                  {a.allocation_mode === "capped" && (
                    <input
                      type="number"
                      min="0"
                      placeholder="Cap"
                      value={a.sellable_cap}
                      onChange={(e) =>
                        setAllocEdits((prev) => ({
                          ...prev,
                          [a.warehouse_id]: {
                            ...prev[a.warehouse_id],
                            sellable_cap: e.target.value,
                          },
                        }))
                      }
                      className="h-9 w-24 px-2.5 bg-background border border-border rounded-[10px] text-xs text-foreground"
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2 pt-2 border-t border-border">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          SpacePoint Care+ Add-On Pricing
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex items-center justify-between gap-2 p-2.5 border border-border rounded-[10px]">
            <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={careEnabled}
                onChange={(e) => setCareEnabled(e.target.checked)}
                className="rounded border-border"
              />
              Standard Care+
            </label>
            {careEnabled && (
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="AED"
                value={carePrice}
                onChange={(e) => setCarePrice(e.target.value)}
                className="h-9 w-28 px-2.5 bg-background border border-border rounded-[10px] text-xs text-foreground"
              />
            )}
          </div>
          <div className="flex items-center justify-between gap-2 p-2.5 border border-border rounded-[10px]">
            <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={instCareEnabled}
                onChange={(e) => setInstCareEnabled(e.target.checked)}
                className="rounded border-border"
              />
              Institutional Care+
            </label>
            {instCareEnabled && (
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="AED"
                value={instCarePrice}
                onChange={(e) => setInstCarePrice(e.target.value)}
                className="h-9 w-28 px-2.5 bg-background border border-border rounded-[10px] text-xs text-foreground"
              />
            )}
          </div>
        </div>
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          Subtitle
        </span>
        <input
          type="text"
          value={subtitle}
          onChange={(e) => setSubtitle(e.target.value)}
          placeholder="Complete 1U educational satellite workstation"
          className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
        />
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          Description
        </span>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          className="w-full px-3 py-2 border border-border bg-background text-foreground rounded-[10px] text-sm resize-y"
        />
      </label>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Technical Specifications
          </span>
          <button
            type="button"
            onClick={() => setSpecs((prev) => [...prev, { label: "", value: "" }])}
            className="h-8 px-2.5 rounded-[10px] text-xs font-semibold border-[3px] border-primary/50 text-primary bg-transparent inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus size={12} /> Add Spec
          </button>
        </div>
        {specs.map((sp, idx) => (
          <div key={idx} className="flex items-center gap-2">
            <input
              type="text"
              placeholder="Label"
              value={sp.label}
              onChange={(e) =>
                setSpecs((prev) =>
                  prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row)),
                )
              }
              className="h-9 flex-1 px-2.5 bg-background border border-border rounded-[10px] text-xs text-foreground"
            />
            <input
              type="text"
              placeholder="Value"
              value={sp.value}
              onChange={(e) =>
                setSpecs((prev) =>
                  prev.map((row, i) => (i === idx ? { ...row, value: e.target.value } : row)),
                )
              }
              className="h-9 flex-1 px-2.5 bg-background border border-border rounded-[10px] text-xs text-foreground"
            />
            <button
              type="button"
              onClick={() => setSpecs((prev) => prev.filter((_, i) => i !== idx))}
              className="h-9 px-2.5 rounded-[10px] border-[3px] border-rose-600/50 text-rose-700 dark:text-rose-400 bg-transparent cursor-pointer"
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>

      <AssetField
        label="Cover Image"
        value={cover}
        onChange={setCover}
        accept="image/*"
        placeholder="https://… or upload product image"
        aspect={4 / 3}
        aspectHint="4:3 Card"
      />
      {cover.trim() && (
        <div className="w-28 h-28 rounded-[10px] overflow-hidden border border-border bg-[#130921] flex items-center justify-center p-2">
          <img
            src={resolveWebsiteAsset(cover.trim())}
            alt="Cover preview"
            className="w-full h-full object-contain"
            onError={(e) => {
              e.currentTarget.style.display = "none"
            }}
          />
        </div>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Gallery Images
          </span>
          <input
            ref={galleryFileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => handleGalleryFilesUpload(e.target.files)}
          />
          <button
            type="button"
            disabled={galleryUploading}
            onClick={() => galleryFileRef.current?.click()}
            className="h-8 px-3 rounded-[10px] border-[3px] border-primary/60 bg-transparent text-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Upload size={13} />
            {galleryUploading ? "Uploading..." : "Upload Images"}
          </button>
        </div>

        {galleryList.length === 0 ? (
          <div className="rounded-[10px] border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
            No extra gallery photos yet. Upload multiple images to enable hover gallery preview on
            the storefront.
          </div>
        ) : (
          <div className="flex flex-wrap gap-2.5">
            {galleryList.map((url, idx) => (
              <div
                key={`${url}-${idx}`}
                className="relative w-24 h-24 rounded-[10px] overflow-hidden border border-border bg-[#130921] flex items-center justify-center p-1.5"
              >
                <img
                  src={resolveWebsiteAsset(url)}
                  alt={`Gallery ${idx + 1}`}
                  className="w-full h-full object-contain"
                />
                <button
                  type="button"
                  onClick={() => removeGalleryImage(idx)}
                  aria-label={`Remove gallery image ${idx + 1}`}
                  className="absolute top-1 right-1 w-6 h-6 rounded-[10px] bg-black/80 border border-rose-500/70 text-rose-400 flex items-center justify-center hover:bg-rose-500 hover:text-white transition-colors cursor-pointer"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          Pre-order Note
        </span>
        <input
          type="text"
          value={preorderMsg}
          onChange={(e) => setPreorderMsg(e.target.value)}
          className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
        />
      </label>

      <div className="flex items-center gap-6 pt-1">
        <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={published}
            onChange={(e) => setPublished(e.target.checked)}
            className="rounded border-border"
          />
          Published on /shop
        </label>
        <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={preorder}
            onChange={(e) => setPreorder(e.target.checked)}
            className="rounded border-border"
          />
          Allow pre-orders
        </label>
      </div>

      <ModalActions
        onCancel={onClose}
        onConfirm={() => save.mutate()}
        loading={save.isPending}
        disabled={false}
        label={item ? "Save changes" : "Add product"}
      />
    </Modal>
  )
}
