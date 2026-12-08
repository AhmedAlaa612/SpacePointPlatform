import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ChevronDown, ChevronUp, Plus, ShieldCheck, Trash2 } from "lucide-react"
import { updateCoverageTiersApi } from "@/api/inventory"
import { useToast } from "@/components/ui/toast"
import { getErrorMessage } from "@/lib/utils"
import { Modal, ModalActions } from "@/pages/admin/components/common"
import type { CoverageProductPrice, CoverageTierConfig } from "@/types/inventory"

function parseOptionalNumber(raw: string): number | null {
  const cleaned = raw.trim()
  if (!cleaned) return null
  const num = Number(cleaned)
  return Number.isFinite(num) && num >= 0 ? num : null
}

export function CoverageTiersModal({
  initialTiers,
  canManage,
  onClose,
}: {
  initialTiers: CoverageTierConfig[]
  canManage: boolean
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const [tiers, setTiers] = useState<CoverageTierConfig[]>(() =>
    initialTiers.map((t) => ({
      ...t,
      benefits: [...(t.benefits ?? [])],
      product_prices: (t.product_prices ?? []).map((p) => ({ ...p })),
    })),
  )
  const [expandedIdx, setExpandedIdx] = useState<number>(0)

  const saveMut = useMutation({
    mutationFn: () => updateCoverageTiersApi(tiers),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-coverage-tiers"] })
      toast.success("Coverage tiers & pricing saved")
      onClose()
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not save coverage tiers")),
  })

  const updateTier = (idx: number, patch: Partial<CoverageTierConfig>) => {
    setTiers((prev) => prev.map((t, i) => (i === idx ? { ...t, ...patch } : t)))
  }

  const addNewTier = () => {
    const nextIdx = tiers.length
    const slug = `custom_tier_${Date.now().toString().slice(-4)}`
    setTiers((prev) => [
      ...prev,
      {
        id: slug,
        name: "New Protection Tier",
        tagline: "",
        description: "",
        duration_months: 12,
        verification_days: 30,
        max_incidents: 2,
        default_annual_price_aed: 500,
        default_service_fee_aed: 100,
        annual_inspection_included: false,
        is_paid_addon: true,
        is_active: true,
        is_system: false,
        benefits: [],
        product_prices: [],
      },
    ])
    setExpandedIdx(nextIdx)
  }

  const removeTier = (idx: number) => {
    setTiers((prev) => prev.filter((_, i) => i !== idx))
    setExpandedIdx((cur) => (cur === idx ? -1 : cur > idx ? cur - 1 : cur))
  }

  const updateProductPrice = (
    tierIdx: number,
    rowIdx: number,
    patch: Partial<CoverageProductPrice>,
  ) => {
    setTiers((prev) =>
      prev.map((t, i) => {
        if (i !== tierIdx) return t
        return {
          ...t,
          product_prices: t.product_prices.map((row, j) =>
            j === rowIdx ? { ...row, ...patch } : row,
          ),
        }
      }),
    )
  }

  const addProductPriceRow = (tierIdx: number) => {
    setTiers((prev) =>
      prev.map((t, i) =>
        i === tierIdx
          ? {
              ...t,
              product_prices: [
                ...t.product_prices,
                {
                  product_name: "",
                  hardware_price_aed: null,
                  annual_price_aed: null,
                  service_fee_aed: null,
                  notes: "",
                },
              ],
            }
          : t,
      ),
    )
  }

  const removeProductPriceRow = (tierIdx: number, rowIdx: number) => {
    setTiers((prev) =>
      prev.map((t, i) =>
        i === tierIdx
          ? {
              ...t,
              product_prices: t.product_prices.filter((_, j) => j !== rowIdx),
            }
          : t,
      ),
    )
  }

  return (
    <Modal
      title="Coverage Tiers & Pricing"
      onClose={onClose}
      maxWidth="sm:max-w-4xl max-w-4xl"
    >
      <div className="flex flex-col gap-4 max-h-[70vh] overflow-y-auto pr-1">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <p className="text-xs text-muted-foreground">
            Define warranty, maintenance, and Care+ tiers, incident allowances, and per-product
            pricing in AED.
          </p>
          {canManage && (
            <button
              type="button"
              onClick={addNewTier}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-primary text-primary-foreground text-xs font-semibold rounded-[10px] hover:opacity-90 cursor-pointer"
            >
              <Plus size={14} /> Add Tier
            </button>
          )}
        </div>

        <div className="flex flex-col gap-3">
          {tiers.map((tier, idx) => {
            const expanded = expandedIdx === idx
            return (
              <div
                key={tier.id + "-" + idx}
                className="rounded-[10px] border border-border bg-card overflow-hidden"
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setExpandedIdx(expanded ? -1 : idx)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      setExpandedIdx(expanded ? -1 : idx)
                    }
                  }}
                  className="p-4 flex items-center justify-between gap-3 cursor-pointer hover:bg-muted/30 transition-colors"
                >
                  <div className="flex items-center gap-3 flex-wrap">
                    <ShieldCheck size={16} className="text-primary shrink-0" />
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-foreground">{tier.name}</span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {tier.id}
                        </span>
                        {!tier.is_active && (
                          <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-rose-600/40 text-rose-700 dark:text-rose-400 text-[11px] font-semibold">
                            Inactive
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 flex-wrap text-xs text-muted-foreground mt-0.5 tabular-nums">
                        <span>{tier.duration_months}m term</span>
                        <span>
                          {tier.max_incidents > 0
                            ? `${tier.max_incidents} accidental incidents`
                            : "No accidental allowance"}
                        </span>
                        <span>
                          {tier.default_annual_price_aed != null
                            ? tier.default_annual_price_aed === 0
                              ? "Included free"
                              : `Default AED ${tier.default_annual_price_aed.toLocaleString()}/yr`
                            : "Custom pricing"}
                        </span>
                        {tier.default_service_fee_aed > 0 && (
                          <span>Service fee AED {tier.default_service_fee_aed}</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {canManage && !tier.is_system && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          removeTier(idx)
                        }}
                        title="Delete tier"
                        className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] text-muted-foreground hover:text-rose-700 dark:hover:text-rose-400 hover:bg-muted cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                    {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </div>
                </div>

                {expanded && (
                  <div className="p-4 pt-0 border-t border-border flex flex-col gap-4 mt-0">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4">
                      <label className="flex flex-col gap-1">
                        <span className="text-xs font-semibold text-muted-foreground uppercase">
                          Tier Name *
                        </span>
                        <input
                          type="text"
                          disabled={!canManage}
                          value={tier.name}
                          onChange={(e) => updateTier(idx, { name: e.target.value })}
                          className="h-9 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-xs font-semibold text-muted-foreground uppercase">
                          Tier Key / Slug
                        </span>
                        <input
                          type="text"
                          disabled={!canManage || tier.is_system}
                          value={tier.id}
                          onChange={(e) => updateTier(idx, { id: e.target.value })}
                          className="h-9 px-3 bg-background border border-border rounded-[10px] text-sm font-mono text-foreground disabled:opacity-60"
                        />
                      </label>
                    </div>

                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-semibold text-muted-foreground uppercase">
                        Tagline
                      </span>
                      <input
                        type="text"
                        disabled={!canManage}
                        value={tier.tagline}
                        onChange={(e) => updateTier(idx, { tagline: e.target.value })}
                        className="h-9 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
                      />
                    </label>

                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-semibold text-muted-foreground uppercase">
                        Description
                      </span>
                      <textarea
                        rows={2}
                        disabled={!canManage}
                        value={tier.description}
                        onChange={(e) => updateTier(idx, { description: e.target.value })}
                        className="w-full px-3 py-2 bg-background border border-border rounded-[10px] text-sm text-foreground"
                      />
                    </label>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      <label className="flex flex-col gap-1">
                        <span className="text-xs font-semibold text-muted-foreground uppercase">
                          Term (Months)
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          disabled={!canManage}
                          value={tier.duration_months}
                          onChange={(e) =>
                            updateTier(idx, {
                              duration_months: Math.max(1, Number(e.target.value) || 12),
                            })
                          }
                          className="h-9 px-3 bg-background border border-border rounded-[10px] text-sm tabular-nums text-foreground"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-xs font-semibold text-muted-foreground uppercase">
                          Verify Days
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={365}
                          disabled={!canManage}
                          value={tier.verification_days}
                          onChange={(e) =>
                            updateTier(idx, {
                              verification_days: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="h-9 px-3 bg-background border border-border rounded-[10px] text-sm tabular-nums text-foreground"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-xs font-semibold text-muted-foreground uppercase">
                          Max Incidents
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={50}
                          disabled={!canManage}
                          value={tier.max_incidents}
                          onChange={(e) =>
                            updateTier(idx, {
                              max_incidents: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="h-9 px-3 bg-background border border-border rounded-[10px] text-sm tabular-nums text-foreground"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-xs font-semibold text-muted-foreground uppercase">
                          Default Plan (AED)
                        </span>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          disabled={!canManage}
                          value={tier.default_annual_price_aed ?? ""}
                          placeholder="TBD"
                          onChange={(e) =>
                            updateTier(idx, {
                              default_annual_price_aed: parseOptionalNumber(e.target.value),
                            })
                          }
                          className="h-9 px-3 bg-background border border-border rounded-[10px] text-sm tabular-nums text-foreground"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-xs font-semibold text-muted-foreground uppercase">
                          Service Fee (AED)
                        </span>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          disabled={!canManage}
                          value={tier.default_service_fee_aed}
                          onChange={(e) =>
                            updateTier(idx, {
                              default_service_fee_aed: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="h-9 px-3 bg-background border border-border rounded-[10px] text-sm tabular-nums text-foreground"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-5 text-xs text-foreground">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canManage}
                          checked={tier.annual_inspection_included}
                          onChange={(e) =>
                            updateTier(idx, { annual_inspection_included: e.target.checked })
                          }
                          className="w-4 h-4 accent-primary"
                        />
                        Annual preventive inspection included
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canManage}
                          checked={tier.is_paid_addon}
                          onChange={(e) => updateTier(idx, { is_paid_addon: e.target.checked })}
                          className="w-4 h-4 accent-primary"
                        />
                        Paid add-on / renewable tier
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canManage}
                          checked={tier.is_active}
                          onChange={(e) => updateTier(idx, { is_active: e.target.checked })}
                          className="w-4 h-4 accent-primary"
                        />
                        Active
                      </label>
                    </div>

                    {/* Benefits */}
                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs font-semibold text-muted-foreground uppercase">
                        Included Benefits (one per line)
                      </span>
                      <textarea
                        rows={3}
                        disabled={!canManage}
                        value={tier.benefits.join("\n")}
                        onChange={(e) =>
                          updateTier(idx, {
                            benefits: e.target.value
                              .split("\n")
                              .map((s) => s.trim())
                              .filter((s, i, arr) => s.length > 0 || i === arr.length - 1),
                          })
                        }
                        placeholder="List what this tier covers..."
                        className="w-full px-3 py-2 bg-background border border-border rounded-[10px] text-xs text-foreground"
                      />
                    </div>

                    {/* Per-Product Pricing Table */}
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-muted-foreground uppercase">
                          Per-Product Pricing Overrides (AED)
                        </span>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => addProductPriceRow(idx)}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[10px] border border-border bg-background text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                          >
                            <Plus size={12} /> Add Product Row
                          </button>
                        )}
                      </div>

                      {tier.product_prices.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          Uses default plan price and service fee for all products.
                        </p>
                      ) : (
                        <div className="overflow-x-auto border border-border rounded-[10px]">
                          <table className="w-full text-xs text-left">
                            <thead className="bg-muted/50 border-b border-border text-muted-foreground uppercase">
                              <tr>
                                <th className="px-2.5 py-2 font-semibold">Product</th>
                                <th className="px-2.5 py-2 font-semibold">Hardware (AED)</th>
                                <th className="px-2.5 py-2 font-semibold">Plan / Yr (AED)</th>
                                <th className="px-2.5 py-2 font-semibold">Service Fee (AED)</th>
                                <th className="px-2.5 py-2 font-semibold">Notes</th>
                                {canManage && <th className="px-2.5 py-2 w-8" />}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                              {tier.product_prices.map((pp, rowIdx) => (
                                <tr key={rowIdx}>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="text"
                                      disabled={!canManage}
                                      value={pp.product_name}
                                      placeholder="e.g. SatKit"
                                      onChange={(e) =>
                                        updateProductPrice(idx, rowIdx, {
                                          product_name: e.target.value,
                                        })
                                      }
                                      className="h-8 w-full min-w-[110px] px-2 bg-background border border-border rounded-[10px] text-xs text-foreground"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="number"
                                      min={0}
                                      disabled={!canManage}
                                      value={pp.hardware_price_aed ?? ""}
                                      placeholder="TBD"
                                      onChange={(e) =>
                                        updateProductPrice(idx, rowIdx, {
                                          hardware_price_aed: parseOptionalNumber(e.target.value),
                                        })
                                      }
                                      className="h-8 w-24 px-2 bg-background border border-border rounded-[10px] text-xs tabular-nums text-foreground"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="number"
                                      min={0}
                                      disabled={!canManage}
                                      value={pp.annual_price_aed ?? ""}
                                      placeholder="TBD"
                                      onChange={(e) =>
                                        updateProductPrice(idx, rowIdx, {
                                          annual_price_aed: parseOptionalNumber(e.target.value),
                                        })
                                      }
                                      className="h-8 w-24 px-2 bg-background border border-border rounded-[10px] text-xs tabular-nums text-foreground"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="number"
                                      min={0}
                                      disabled={!canManage}
                                      value={pp.service_fee_aed ?? ""}
                                      placeholder="TBD"
                                      onChange={(e) =>
                                        updateProductPrice(idx, rowIdx, {
                                          service_fee_aed: parseOptionalNumber(e.target.value),
                                        })
                                      }
                                      className="h-8 w-24 px-2 bg-background border border-border rounded-[10px] text-xs tabular-nums text-foreground"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="text"
                                      disabled={!canManage}
                                      value={pp.notes ?? ""}
                                      placeholder="TBD"
                                      onChange={(e) =>
                                        updateProductPrice(idx, rowIdx, { notes: e.target.value })
                                      }
                                      className="h-8 w-full min-w-[90px] px-2 bg-background border border-border rounded-[10px] text-xs text-foreground"
                                    />
                                  </td>
                                  {canManage && (
                                    <td className="px-2 py-1.5 text-right">
                                      <button
                                        type="button"
                                        onClick={() => removeProductPriceRow(idx, rowIdx)}
                                        className="h-7 w-7 inline-flex items-center justify-center rounded-[10px] text-muted-foreground hover:text-rose-700 dark:hover:text-rose-400 hover:bg-muted cursor-pointer"
                                      >
                                        <Trash2 size={12} />
                                      </button>
                                    </td>
                                  )}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {canManage ? (
        <ModalActions
          onCancel={onClose}
          onConfirm={() => {
            const sanitized = tiers.map((t) => ({
              ...t,
              benefits: t.benefits.map((b) => b.trim()).filter(Boolean),
              product_prices: t.product_prices.filter((p) => p.product_name.trim().length > 0),
            }))
            setTiers(sanitized)
            saveMut.mutate()
          }}
          loading={saveMut.isPending}
          disabled={tiers.length === 0}
          label="Save Tiers & Pricing"
        />
      ) : (
        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-[10px] border border-border bg-card text-sm font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            Close
          </button>
        </div>
      )}
    </Modal>
  )
}
