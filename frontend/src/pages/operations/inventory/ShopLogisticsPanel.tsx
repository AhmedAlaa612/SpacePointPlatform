import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Calculator,
  CreditCard,
  Plus,
  Save,
  Store,
  Trash2,
  Truck,
  Warehouse as WarehouseIcon,
} from "lucide-react"
import {
  getLogisticsSettingsApi,
  simulateLogisticsApi,
  updateLogisticsSettingsApi,
  updateWarehouseApi,
} from "@/api/inventory"
import { Spinner } from "@/pages/admin/components/common"
import { LogoAvatar, LogoField } from "@/components/inventory/LogoField"
import { useToast } from "@/components/ui/toast"
import { useAuth } from "@/context/AuthContext"
import type {
  CheckoutPolicyConfig,
  CheckoutProductType,
  DeliveryOptionConfig,
  DeliveryOptionKind,
  DeliveryProviderConfig,
  LogisticsSimulationResult,
  PickupWarehouseSummary,
  ProviderScope,
  ShopLogisticsConfig,
  StripeMode,
} from "@/types/inventory"
import { cn } from "@/lib/utils"

function errMsg(err: unknown, fallback: string): string {
  const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail
  if (typeof detail === "string" && detail) return detail
  if (err instanceof Error && err.message) return err.message
  return fallback
}

function makeSlugId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 7)}`
}

const INPUT_CLS =
  "w-full h-9 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground focus:outline-none focus:border-primary"

export function ShopLogisticsPanel() {
  const qc = useQueryClient()
  const toast = useToast()
  const { activeRole } = useAuth()
  const canToggleStoreVisibility = activeRole !== "storekeeper"

  const { data, isLoading } = useQuery({
    queryKey: ["inv-logistics", "settings"],
    queryFn: getLogisticsSettingsApi,
  })

  const [storeVisible, setStoreVisible] = useState(true)
  const [config, setConfig] = useState<ShopLogisticsConfig | null>(null)
  const [seeded, setSeeded] = useState(false)

  // Rate comparator state
  const [simSubtotal, setSimSubtotal] = useState("250")
  const [simWeight, setSimWeight] = useState("2.5")
  const [simOptionId, setSimOptionId] = useState("standard")
  const [simRemote, setSimRemote] = useState(false)
  const [simResult, setSimResult] = useState<LogisticsSimulationResult | null>(null)

  useEffect(() => {
    if (data && !seeded) {
      setStoreVisible(data.store_visible)
      setConfig(data.config)
      if (data.config.delivery_options.length > 0) {
        setSimOptionId(data.config.delivery_options[0].id)
      }
      setSeeded(true)
    }
  }, [data, seeded])

  const saveMut = useMutation({
    mutationFn: () => {
      if (!config) throw new Error("Settings not loaded")
      return updateLogisticsSettingsApi(
        canToggleStoreVisibility ? { store_visible: storeVisible, config } : { config },
      )
    },
    onSuccess: (saved) => {
      setStoreVisible(saved.store_visible)
      setConfig(saved.config)
      qc.invalidateQueries({ queryKey: ["inv-logistics"] })
      qc.invalidateQueries({ queryKey: ["website-config"] })
      toast.success("Shop delivery, providers & checkout rules saved")
    },
    onError: (e) => toast.error(errMsg(e, "Could not save shop settings")),
  })

  const simMut = useMutation({
    mutationFn: () =>
      simulateLogisticsApi({
        order_subtotal_aed: Number(simSubtotal) || 0,
        weight_kg: Number(simWeight) || 0,
        delivery_option_id: simOptionId,
        is_remote: simRemote,
      }),
    onSuccess: (res) => setSimResult(res),
    onError: (e) => toast.error(errMsg(e, "Could not compare provider rates")),
  })

  if (isLoading || !config) {
    return (
      <div className="py-12 flex justify-center">
        <Spinner />
      </div>
    )
  }

  const updatePolicy = (patch: Partial<CheckoutPolicyConfig>) =>
    setConfig({ ...config, checkout_policy: { ...config.checkout_policy, ...patch } })

  const toggleAllowedProductType = (pt: CheckoutProductType) => {
    const cur = config.checkout_policy.allowed_product_types
    const next = cur.includes(pt) ? cur.filter((x) => x !== pt) : [...cur, pt]
    updatePolicy({ allowed_product_types: next })
  }

  const updateOption = (idx: number, patch: Partial<DeliveryOptionConfig>) => {
    const next = config.delivery_options.map((opt, i) => (i === idx ? { ...opt, ...patch } : opt))
    setConfig({ ...config, delivery_options: next })
  }

  const addOption = () => {
    const next: DeliveryOptionConfig = {
      id: makeSlugId("opt"),
      name: "New Delivery Option",
      description: "",
      kind: "delivery",
      is_active: true,
      customer_fee_aed: 20,
      free_above_aed: null,
      remote_surcharge_aed: 0,
      requires_team_quote: false,
      require_in_stock_single_warehouse: false,
      sort_order: config.delivery_options.length + 1,
    }
    setConfig({ ...config, delivery_options: [...config.delivery_options, next] })
  }

  const removeOption = (idx: number) => {
    setConfig({
      ...config,
      delivery_options: config.delivery_options.filter((_, i) => i !== idx),
    })
  }

  const updateProvider = (idx: number, patch: Partial<DeliveryProviderConfig>) => {
    const next = config.delivery_providers.map((p, i) => (i === idx ? { ...p, ...patch } : p))
    setConfig({ ...config, delivery_providers: next })
  }

  const addProvider = () => {
    const next: DeliveryProviderConfig = {
      id: makeSlugId("prv"),
      name: "New Delivery Provider",
      logo_url: null,
      is_active: true,
      scope: "domestic",
      base_fee_aed: 20,
      base_weight_kg: 5,
      extra_kg_fee_aed: 2,
      max_weight_kg: 20,
      remote_extra_aed: 0,
      eta_note: "",
    }
    setConfig({ ...config, delivery_providers: [...config.delivery_providers, next] })
  }

  const removeProvider = (idx: number) => {
    setConfig({
      ...config,
      delivery_providers: config.delivery_providers.filter((_, i) => i !== idx),
    })
  }

  const policy = config.checkout_policy

  return (
    <div className="flex flex-col gap-8">
      {/* Top Save Bar + Store Visibility */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-border">
        <div className="flex items-start gap-3">
          <Store size={20} className="text-primary mt-0.5 shrink-0" />
          <div>
            <h2 className="text-lg font-bold text-foreground">
              Storefront Visibility, Checkout & Delivery Settings
            </h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              Control what customers see at checkout, when Stripe is enabled, and which delivery
              providers Operations can assign.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {canToggleStoreVisibility && (
            <button
              type="button"
              onClick={() => setStoreVisible((v) => !v)}
              className={cn(
                "h-10 px-4 rounded-[10px] border-[3px] bg-transparent text-xs font-bold uppercase tracking-wider cursor-pointer",
                storeVisible
                  ? "border-green-500 text-green-600 dark:text-green-400"
                  : "border-rose-500 text-rose-600 dark:text-rose-400",
              )}
            >
              {storeVisible ? "Store Live" : "Store Frozen"}
            </button>
          )}

          <button
            type="button"
            disabled={saveMut.isPending}
            onClick={() => saveMut.mutate()}
            className="h-10 px-5 rounded-[10px] bg-primary text-primary-foreground text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Save size={15} />
            {saveMut.isPending ? "Saving..." : "Save All Settings"}
          </button>
        </div>
      </div>

      {/* SECTION 1 — Checkout & Stripe Policy */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <CreditCard size={18} className="text-primary" />
          <h3 className="text-base font-bold text-foreground">Checkout & Stripe Payment Policy</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {(
            [
              {
                id: "disabled",
                title: "Stripe Disabled",
                desc: "Every online checkout submits as an Order Request to the team (no card payments).",
              },
              {
                id: "all",
                title: "All Orders via Stripe",
                desc: "Every online checkout goes directly to Stripe card payment (unless customer asks for a quote).",
              },
              {
                id: "rules",
                title: "Rule-Based",
                desc: "Allow Stripe when the order passes the simple rules selected below.",
              },
            ] as Array<{ id: StripeMode; title: string; desc: string }>
          ).map((modeOpt) => {
            const active = policy.stripe_mode === modeOpt.id
            return (
              <button
                key={modeOpt.id}
                type="button"
                onClick={() => updatePolicy({ stripe_mode: modeOpt.id })}
                className={cn(
                  "text-left p-4 rounded-[10px] border-[3px] bg-transparent cursor-pointer transition-colors",
                  active
                    ? "border-primary text-foreground"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                <div className="text-sm font-bold text-foreground">{modeOpt.title}</div>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{modeOpt.desc}</p>
              </button>
            )
          })}
        </div>

        {policy.stripe_mode === "rules" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
            <div className="space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Product Types Allowed for Instant Stripe Checkout
              </div>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: "item", label: "Items & Gear" },
                    { id: "kit", label: "Satellite Kits" },
                    { id: "training", label: "Training Programs" },
                  ] as Array<{ id: CheckoutProductType; label: string }>
                ).map((pt) => {
                  const active = policy.allowed_product_types.includes(pt.id)
                  return (
                    <button
                      key={pt.id}
                      type="button"
                      onClick={() => toggleAllowedProductType(pt.id)}
                      className={cn(
                        "px-3.5 py-2 rounded-[10px] border-[3px] bg-transparent text-xs font-bold cursor-pointer",
                        active
                          ? "border-primary text-primary"
                          : "border-border text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {pt.label}
                    </button>
                  )
                })}
              </div>

              <div className="max-w-xs pt-1">
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Max Order Total for Stripe (AED)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={policy.max_stripe_total_aed ?? ""}
                  onChange={(e) =>
                    updatePolicy({
                      max_stripe_total_aed:
                        e.target.value.trim() === "" ? null : Math.max(0, Number(e.target.value)),
                    })
                  }
                  placeholder="Blank = no limit"
                  className={INPUT_CLS}
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Route to Team Request When
              </div>
              {(
                [
                  {
                    key: "require_team_for_international",
                    label: "International delivery option is selected",
                  },
                  {
                    key: "require_team_for_split_warehouse",
                    label: "Order requires splitting across multiple warehouses",
                  },
                  {
                    key: "require_team_for_preorders",
                    label: "Any item is currently out of stock (pre-order)",
                  },
                  {
                    key: "require_team_for_institutional_care_plus",
                    label: "Institutional Care+ plan is selected",
                  },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-center gap-2.5 text-sm text-foreground cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(policy[item.key])}
                    onChange={(e) => updatePolicy({ [item.key]: e.target.checked })}
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </div>
        )}

        <label className="flex items-center gap-2.5 text-sm text-foreground cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={policy.allow_quote_request_button}
            onChange={(e) => updatePolicy({ allow_quote_request_button: e.target.checked })}
          />
          <span>
            Allow customers to choose &ldquo;Request Formal Quote / PO&rdquo; instead of paying by card
          </span>
        </label>
      </section>

      {/* SECTION 2 — Customer-Facing Delivery Options */}
      <section className="space-y-4 pt-6 border-t border-border">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Truck size={18} className="text-primary" />
            <div>
              <h3 className="text-base font-bold text-foreground">
                Customer Delivery Options (Shown at Checkout)
              </h3>
              <p className="text-xs text-muted-foreground">
                Only active options appear on spacepoint.ae/shop. Toggle, rename, or price any option.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={addOption}
            className="h-9 px-3.5 rounded-[10px] border-[3px] border-primary bg-transparent text-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus size={14} /> Add Delivery Option
          </button>
        </div>

        <div className="space-y-3">
          {config.delivery_options.map((opt, idx) => (
            <div
              key={opt.id}
              className="rounded-[10px] border border-border bg-card p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 flex-wrap">
                  <button
                    type="button"
                    onClick={() => updateOption(idx, { is_active: !opt.is_active })}
                    className={cn(
                      "px-3 py-1 rounded-[10px] border-[3px] bg-transparent text-xs font-bold uppercase cursor-pointer",
                      opt.is_active
                        ? "border-green-500 text-green-600 dark:text-green-400"
                        : "border-border text-muted-foreground",
                    )}
                  >
                    {opt.is_active ? "Visible" : "Hidden"}
                  </button>
                  <span className="text-xs font-mono text-muted-foreground">ID: {opt.id}</span>
                </div>
                <button
                  type="button"
                  onClick={() => removeOption(idx)}
                  className="px-2.5 py-1 rounded-[10px] border-[3px] border-rose-500/50 bg-transparent text-rose-600 dark:text-rose-400 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 size={12} /> Remove
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Option Name *
                  </label>
                  <input
                    type="text"
                    value={opt.name}
                    onChange={(e) => updateOption(idx, { name: e.target.value })}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Type
                  </label>
                  <select
                    value={opt.kind}
                    onChange={(e) =>
                      updateOption(idx, { kind: e.target.value as DeliveryOptionKind })
                    }
                    className={INPUT_CLS}
                  >
                    <option value="delivery">Domestic Delivery</option>
                    <option value="pickup">Warehouse Pickup</option>
                    <option value="international">International</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Short Description / ETA
                  </label>
                  <input
                    type="text"
                    value={opt.description}
                    onChange={(e) => updateOption(idx, { description: e.target.value })}
                    placeholder="e.g. 1-2 business days across the UAE"
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Customer Price (AED)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    disabled={opt.kind === "pickup"}
                    value={opt.kind === "pickup" ? 0 : opt.customer_fee_aed}
                    onChange={(e) =>
                      updateOption(idx, { customer_fee_aed: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Free Above Subtotal (AED)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    disabled={opt.kind !== "delivery"}
                    value={opt.free_above_aed ?? ""}
                    onChange={(e) =>
                      updateOption(idx, {
                        free_above_aed:
                          e.target.value.trim() === ""
                            ? null
                            : Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    placeholder="Blank = never free"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Remote Area Extra (AED)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    disabled={opt.kind !== "delivery"}
                    value={opt.remote_surcharge_aed}
                    onChange={(e) =>
                      updateOption(idx, {
                        remote_surcharge_aed: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className={INPUT_CLS}
                  />
                </div>
                <div className="flex flex-col gap-1.5 pb-1">
                  <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={opt.requires_team_quote}
                      onChange={(e) => updateOption(idx, { requires_team_quote: e.target.checked })}
                    />
                    <span>Requires Team Quote</span>
                  </label>
                  {opt.kind !== "pickup" && (
                    <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(opt.require_in_stock_single_warehouse)}
                        onChange={(e) =>
                          updateOption(idx, {
                            require_in_stock_single_warehouse: e.target.checked,
                          })
                        }
                      />
                      <span>Require single-warehouse stock</span>
                    </label>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* SECTION 3 — Internal Delivery Providers */}
      <section className="space-y-4 pt-6 border-t border-border">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-foreground">
              Internal Delivery Providers (Couriers & Dispatch)
            </h3>
            <p className="text-xs text-muted-foreground">
              Add any courier or driver you use. Operations compares their rates per order and
              selects who dispatches each shipment.
            </p>
          </div>
          <button
            type="button"
            onClick={addProvider}
            className="h-9 px-3.5 rounded-[10px] border-[3px] border-primary bg-transparent text-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus size={14} /> Add Delivery Provider
          </button>
        </div>

        <div className="space-y-3">
          {config.delivery_providers.map((prv, idx) => (
            <div
              key={prv.id}
              className="rounded-[10px] border border-border bg-card p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <LogoAvatar url={prv.logo_url} name={prv.name} size="sm" />
                  <button
                    type="button"
                    onClick={() => updateProvider(idx, { is_active: !prv.is_active })}
                    className={cn(
                      "px-3 py-1 rounded-[10px] border-[3px] bg-transparent text-xs font-bold uppercase cursor-pointer",
                      prv.is_active
                        ? "border-green-500 text-green-600 dark:text-green-400"
                        : "border-border text-muted-foreground",
                    )}
                  >
                    {prv.is_active ? "Active" : "Inactive"}
                  </button>
                  <span className="text-sm font-bold text-foreground">{prv.name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => removeProvider(idx)}
                  className="px-2.5 py-1 rounded-[10px] border-[3px] border-rose-500/50 bg-transparent text-rose-600 dark:text-rose-400 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 size={12} /> Remove
                </button>
              </div>

              <LogoField
                label="Provider Logo"
                value={prv.logo_url ?? ""}
                onChange={(url) => updateProvider(idx, { logo_url: url.trim() || null })}
                compact
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Provider Name *
                  </label>
                  <input
                    type="text"
                    value={prv.name}
                    onChange={(e) => updateProvider(idx, { name: e.target.value })}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Scope
                  </label>
                  <select
                    value={prv.scope}
                    onChange={(e) =>
                      updateProvider(idx, { scope: e.target.value as ProviderScope })
                    }
                    className={INPUT_CLS}
                  >
                    <option value="domestic">Domestic (UAE)</option>
                    <option value="international">International</option>
                    <option value="both">Both</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    ETA / Service Note
                  </label>
                  <input
                    type="text"
                    value={prv.eta_note}
                    onChange={(e) => updateProvider(idx, { eta_note: e.target.value })}
                    placeholder="e.g. Next business day"
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Base Cost (AED)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={prv.base_fee_aed}
                    onChange={(e) =>
                      updateProvider(idx, { base_fee_aed: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Included Weight (kg)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={prv.base_weight_kg}
                    onChange={(e) =>
                      updateProvider(idx, {
                        base_weight_kg: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Extra Fee / kg (AED)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={prv.extra_kg_fee_aed}
                    onChange={(e) =>
                      updateProvider(idx, {
                        extra_kg_fee_aed: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Max Weight (kg)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={prv.max_weight_kg ?? ""}
                    onChange={(e) =>
                      updateProvider(idx, {
                        max_weight_kg:
                          e.target.value.trim() === ""
                            ? null
                            : Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    placeholder="No limit"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Remote Extra (AED)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={prv.remote_extra_aed}
                    onChange={(e) =>
                      updateProvider(idx, {
                        remote_extra_aed: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className={INPUT_CLS}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* SECTION 4 — Live Multi-Provider Rate Comparator */}
      <section className="space-y-4 pt-6 border-t border-border">
        <div className="flex items-center gap-2">
          <Calculator size={18} className="text-primary" />
          <h3 className="text-base font-bold text-foreground">Rate & Margin Comparator</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1">
              Delivery Option
            </label>
            <select
              value={simOptionId}
              onChange={(e) => setSimOptionId(e.target.value)}
              className={INPUT_CLS}
            >
              {config.delivery_options.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1">
              Subtotal (AED)
            </label>
            <input
              type="number"
              min={0}
              value={simSubtotal}
              onChange={(e) => setSimSubtotal(e.target.value)}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1">
              Parcel Weight (kg)
            </label>
            <input
              type="number"
              min={0}
              step="0.5"
              value={simWeight}
              onChange={(e) => setSimWeight(e.target.value)}
              className={INPUT_CLS}
            />
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-foreground pb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={simRemote}
              onChange={(e) => setSimRemote(e.target.checked)}
            />
            <span>Remote Area</span>
          </label>
          <button
            type="button"
            disabled={simMut.isPending}
            onClick={() => simMut.mutate()}
            className="h-9 px-4 rounded-[10px] border-[3px] border-primary bg-transparent text-primary text-xs font-bold cursor-pointer"
          >
            {simMut.isPending ? "Checking..." : "Compare Providers"}
          </button>
        </div>

        {simResult && (
          <div className="rounded-[10px] border border-border bg-card p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-6 text-sm">
              <div>
                <span className="text-xs text-muted-foreground block">Customer Pays</span>
                <span className="font-bold text-foreground">
                  AED {simResult.customer_fee_aed.toFixed(2)}
                </span>
              </div>
              <div>
                <span className="text-xs text-muted-foreground block">Lowest Provider Cost</span>
                <span className="font-bold text-foreground">
                  {simResult.lowest_provider_cost_aed !== null
                    ? `AED ${simResult.lowest_provider_cost_aed.toFixed(2)}`
                    : "None eligible"}
                </span>
              </div>
              <div>
                <span className="text-xs text-muted-foreground block">Routing</span>
                <span className="font-bold text-primary">
                  {simResult.routes_to_team ? "Team Request" : "Instant Eligible"}
                </span>
              </div>
            </div>

            {simResult.provider_quotes.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
                {simResult.provider_quotes.map((pq) => (
                  <div
                    key={pq.provider_id}
                    className={cn(
                      "rounded-[10px] border p-3 text-xs space-y-1",
                      pq.eligible ? "border-border bg-background" : "border-rose-500/40 opacity-75",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <LogoAvatar url={pq.logo_url} name={pq.provider_name} size="xs" />
                        <span className="font-bold text-foreground">{pq.provider_name}</span>
                      </div>
                      <span className="font-bold text-foreground shrink-0">
                        AED {pq.estimated_cost_aed.toFixed(2)}
                      </span>
                    </div>
                    {pq.eligible ? (
                      <div
                        className={cn(
                          "font-semibold",
                          pq.margin_aed >= 0
                            ? "text-green-600 dark:text-green-400"
                            : "text-rose-600 dark:text-rose-400",
                        )}
                      >
                        Margin: {pq.margin_aed >= 0 ? "+" : ""}AED {pq.margin_aed.toFixed(2)}
                      </div>
                    ) : (
                      <div className="text-rose-600 dark:text-rose-400 font-semibold">
                        {pq.ineligible_reason}
                      </div>
                    )}
                    {pq.eta_note && <div className="text-muted-foreground">{pq.eta_note}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* SECTION 5 — Warehouse Pickup Locations */}
      <section className="space-y-4 pt-6 border-t border-border">
        <div className="flex items-center gap-2">
          <WarehouseIcon size={18} className="text-primary" />
          <h3 className="text-base font-bold text-foreground">Warehouse Pickup Hubs</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(data?.pickup_warehouses ?? []).map((wh) => (
            <PickupWarehouseCard key={wh.id} warehouse={wh} />
          ))}
        </div>
      </section>
    </div>
  )
}

function PickupWarehouseCard({ warehouse }: { warehouse: PickupWarehouseSummary }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [enabled, setEnabled] = useState(warehouse.pickup_enabled)
  const [allowBackorder, setAllowBackorder] = useState(Boolean(warehouse.pickup_allow_backorder))
  const [hours, setHours] = useState(warehouse.pickup_hours ?? "")
  const [addr, setAddr] = useState(warehouse.pickup_address ?? warehouse.address ?? "")

  const saveWh = useMutation({
    mutationFn: () =>
      updateWarehouseApi({
        id: warehouse.id,
        pickup_enabled: enabled,
        pickup_allow_backorder: allowBackorder,
        pickup_hours: hours.trim() || null,
        pickup_address: addr.trim() || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-logistics"] })
      qc.invalidateQueries({ queryKey: ["inv-warehouses"] })
      toast.success(`Updated pickup settings for ${warehouse.name}`)
    },
    onError: (e) => toast.error(errMsg(e, "Could not update warehouse pickup")),
  })

  return (
    <div className="rounded-[10px] border border-border bg-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-sm font-bold text-foreground">{warehouse.name}</div>
          {warehouse.location_name && (
            <div className="text-xs text-muted-foreground">{warehouse.location_name}</div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setEnabled((v) => !v)}
          className={cn(
            "px-3 py-1 rounded-[10px] border-[3px] bg-transparent text-xs font-bold uppercase cursor-pointer",
            enabled
              ? "border-green-500 text-green-600 dark:text-green-400"
              : "border-border text-muted-foreground",
          )}
        >
          {enabled ? "Pickup On" : "Pickup Off"}
        </button>
      </div>

      {enabled && (
        <label className="flex items-center gap-2.5 text-xs font-semibold text-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={allowBackorder}
            onChange={(e) => setAllowBackorder(e.target.checked)}
            className="w-4 h-4 rounded border-border"
          />
          <span>Allow pickup here even when items are not in stock yet</span>
        </label>
      )}

      <div className="space-y-2">
        <input
          type="text"
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          placeholder="Pickup hours (e.g. Mon-Fri 09:00-17:00)"
          className={INPUT_CLS}
        />
        <input
          type="text"
          value={addr}
          onChange={(e) => setAddr(e.target.value)}
          placeholder="Pickup desk address"
          className={INPUT_CLS}
        />
      </div>

      <button
        type="button"
        disabled={saveWh.isPending}
        onClick={() => saveWh.mutate()}
        className="h-8 px-3 rounded-[10px] border-[3px] border-primary bg-transparent text-primary text-xs font-bold cursor-pointer"
      >
        {saveWh.isPending ? "Saving..." : "Save Warehouse Pickup"}
      </button>
    </div>
  )
}
