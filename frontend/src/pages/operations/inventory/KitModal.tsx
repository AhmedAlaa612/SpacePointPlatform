import { useState } from "react"
import { Link } from "@tanstack/react-router"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  ExternalLink,
  Pencil,
  ShieldCheck,
  ShoppingBag,
  UserPlus,
  X,
} from "lucide-react"
import type { KitStatus } from "@/types/inventory"
import {
  getCoverageTiersApi,
  getHoldersApi,
  getKitApi,
  getKitHistoryApi,
  getLocationsApi,
  getWarehousesApi,
  moveKitApi,
  sellKitApi,
  updateKitApi,
} from "@/api/inventory"
import { Field, Modal, ModalActions, Spinner } from "@/pages/admin/components/common"
import {
  ClientPickerField,
  type ClientPickerSelection,
} from "@/components/inventory/ClientPickerField"
import { KitQrCode } from "@/components/ui/KitQrCode"
import { LocationModal } from "@/pages/operations/inventory/LocationModal"
import { KitSessionsCalendar } from "@/pages/operations/inventory/KitSessionsCalendar"
import { useAuth } from "@/context/AuthContext"
import { useToast } from "@/components/ui/toast"


const STATUSES: KitStatus[] = ["working", "damaged", "retired", "lost", "sold"]

const REASON_LABEL: Record<string, string> = {
  issue: "Handed out",
  return: "Returned",
  transfer: "Moved",
  refill: "Restocked",
  receive: "Received",
  writeoff: "Written off",
  adjust: "Count corrected",
  sold: "Sold",
}

interface KitModalProps {
  kitId: string
  onClose: () => void
}

export function KitModal({ kitId, onClose }: KitModalProps) {
  const queryClient = useQueryClient()
  const { activeRole, isAdmin } = useAuth()
  const canManage = activeRole !== "storekeeper"
  const [moveAction, setMoveAction] = useState<"warehouse" | "person" | null>(null)
  const [sellOpen, setSellOpen] = useState(false)
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null)
  const [isEditingLabel, setIsEditingLabel] = useState(false)
  const [labelValue, setLabelValue] = useState("")
  const [labelError, setLabelError] = useState("")

  const renameMutation = useMutation({
    mutationFn: (newLabel: string) => updateKitApi({ id: kitId, label: newLabel }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inv-kit", kitId] })
      queryClient.invalidateQueries({ queryKey: ["inv-kits"] })
      setIsEditingLabel(false)
      setLabelError("")
    },
    onError: (err: any) => {
      setLabelError(err?.response?.data?.detail ?? "Could not rename kit")
    },
  })

  const { data: kit, isLoading } = useQuery({
    queryKey: ["inv-kit", kitId],
    queryFn: () => getKitApi(kitId),
  })
  const { data: history = [] } = useQuery({
    queryKey: ["inv-kit-history", kitId],
    queryFn: () => getKitHistoryApi(kitId),
  })
  const { data: locations = [] } = useQuery({
    queryKey: ["inv-locations"],
    queryFn: () => getLocationsApi(),
  })

  const statusMutation = useMutation({
    mutationFn: updateKitApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inv-kit", kitId] })
      queryClient.invalidateQueries({ queryKey: ["inv-kits"] })
    },
  })

  const locationName = (id: string | null) =>
    id ? locations.find((l) => l.id === id)?.name ?? "somewhere" : null

  return (
    <Modal title="" onClose={onClose} maxWidth="sm:max-w-4xl max-w-4xl">
      {isLoading || !kit ? (
        <div className="py-12 flex justify-center">
          <Spinner />
        </div>
      ) : (
        <div className="flex flex-col gap-6 -mt-3">
          {/* Header Bar */}
          <div className="flex items-center justify-between gap-3 border-b border-border pb-4">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                {isEditingLabel ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      const clean = labelValue.trim()
                      if (!clean) {
                        setLabelError("Kit name cannot be empty")
                        return
                      }
                      if (clean === kit.label) {
                        setIsEditingLabel(false)
                        return
                      }
                      renameMutation.mutate(clean)
                    }}
                    className="flex items-center gap-1.5 flex-wrap"
                  >
                    <input
                      autoFocus
                      value={labelValue}
                      onChange={(e) => {
                        setLabelValue(e.target.value)
                        setLabelError("")
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          setIsEditingLabel(false)
                          setLabelError("")
                        }
                      }}
                      maxLength={32}
                      className="h-8 px-2.5 font-mono text-base font-bold border border-primary bg-background text-foreground rounded-xl focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={renameMutation.isPending}
                      title="Save kit name"
                      className="inline-flex items-center justify-center h-8 px-2.5 bg-primary text-primary-foreground text-xs font-semibold rounded-xl hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      {renameMutation.isPending ? <Spinner className="w-3 h-3" /> : <Check size={14} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingLabel(false)
                        setLabelError("")
                      }}
                      disabled={renameMutation.isPending}
                      title="Cancel"
                      className="inline-flex items-center justify-center h-8 px-2.5 border border-border text-muted-foreground hover:text-foreground text-xs rounded-xl hover:bg-muted cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                    {labelError && (
                      <span className="text-xs text-red-600 dark:text-red-400 font-normal">{labelError}</span>
                    )}
                  </form>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-xl font-bold font-mono text-foreground">{kit.label}</h2>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditingLabel(true)
                          setLabelValue(kit.label)
                          setLabelError("")
                        }}
                        title="Change kit name"
                        className="text-muted-foreground/60 hover:text-foreground p-1 rounded-md hover:bg-muted transition-colors cursor-pointer"
                      >
                        <Pencil size={14} />
                      </button>
                    )}
                  </div>
                )}
                <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-md bg-secondary text-secondary-foreground">
                  {kit.template_code}
                </span>
                {kit.shortages.length > 0 ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400">
                    <AlertTriangle size={12} /> {kit.shortages.length} missing
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                    <CheckCircle2 size={12} /> Complete
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">{kit.template_name}</p>
            </div>

            <Link
              to="/operations/inventory/kits/$kitId"
              params={{ kitId: kit.id }}
              className="inline-flex items-center gap-1 text-xs text-primary hover:underline font-medium"
            >
              Full view <ExternalLink size={12} />
            </Link>
          </div>

          {/* Kit Identity, QR & Current Location/Holder */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 bg-card rounded-2xl border border-border p-5">
            {/* QR Code Section */}
            <div className="flex flex-col items-center justify-center border-b md:border-b-0 md:border-r border-border pb-4 md:pb-0 md:pr-4">
              <KitQrCode
                label={kit.label}
                tokenOrId={kit.public_token || kit.id}
                size={135}
                showDownload={true}
                showCopyLink={true}
              />
            </div>

            {/* Holder & Location Details */}
            <div className="md:col-span-2 flex flex-col justify-between gap-4">
              <div className="flex flex-col gap-3">
                <div>
                  <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider mb-1">Current Warehouse</p>
                  <button
                    type="button"
                    onClick={() => setSelectedLocationId(kit.current_location_id)}
                    title={`View ${kit.warehouse_name || kit.location_name} inventory`}
                    className="w-full text-left text-sm font-semibold text-foreground bg-muted/50 hover:bg-muted px-3 py-2 rounded-xl transition-colors cursor-pointer flex items-center justify-between group/loc"
                  >
                    <span>{kit.warehouse_name || `${kit.location_name} Warehouse`}</span>
                    <ExternalLink size={13} className="text-muted-foreground group-hover/loc:text-primary transition-colors" />
                  </button>
                </div>

                <div>
                  <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider mb-1">With Whom</p>
                  {kit.holder_name ? (
                    <div className="text-sm font-semibold text-primary bg-primary/10 px-3 py-2 rounded-xl">
                      <span>{kit.holder_name}</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSelectedLocationId(kit.current_location_id)}
                      title={`View ${kit.warehouse_name || kit.location_name} inventory`}
                      className="w-full text-left text-sm font-medium text-muted-foreground hover:text-foreground bg-muted/60 hover:bg-muted px-3 py-2 rounded-xl transition-colors cursor-pointer flex items-center justify-between group/loc"
                    >
                      <span>On shelf in {kit.warehouse_name || `${kit.location_name} Warehouse`}</span>
                      <ExternalLink size={13} className="group-hover/loc:text-primary transition-colors" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-1 w-fit">
                  <span className="text-xs text-muted-foreground uppercase font-semibold tracking-wider shrink-0">Status:</span>
                  {canManage ? (
                    <select
                      value={kit.status}
                      onChange={(e) => {
                        const next = e.target.value as KitStatus
                        if (next === "sold") {
                          setSellOpen(true)
                        } else {
                          statusMutation.mutate({ id: kitId, status: next })
                        }
                      }}
                      className="h-8 px-2.5 border border-border bg-background text-foreground rounded-lg text-xs font-medium cursor-pointer capitalize w-fit shrink-0"
                    >
                      {STATUSES.map((s) => (
                        <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>
                      ))}
                    </select>
                  ) : (
                    <span className="h-8 px-2.5 bg-muted text-foreground rounded-lg text-xs font-medium capitalize w-fit shrink-0 inline-flex items-center">
                      {kit.status}
                    </span>
                  )}
                </div>

                {(kit.status === "sold" || kit.sold_to_contact_name || kit.coverage_number) && (
                  <div className="rounded-[10px] border border-primary/40 bg-primary/5 p-3 flex flex-col gap-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold uppercase tracking-wider text-primary inline-flex items-center gap-1.5">
                        <ShoppingBag size={12} /> Sold Kit Ownership
                      </span>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => setSellOpen(true)}
                          className="text-primary hover:underline font-semibold cursor-pointer"
                        >
                          Update Client / Coverage
                        </button>
                      )}
                    </div>
                    {kit.sold_to_contact_name && (
                      <div className="text-foreground">
                        Client: <span className="font-semibold">{kit.sold_to_contact_name}</span>
                      </div>
                    )}
                    {kit.coverage_number && (
                      <div className="inline-flex items-center gap-1.5 text-foreground">
                        <ShieldCheck size={13} className="text-primary shrink-0" />
                        <span className="font-mono font-bold">{kit.coverage_number}</span>
                        <span className="capitalize text-muted-foreground">
                          ({(kit.coverage_plan_tier || "").replace(/_/g, " ")})
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Change Holder & Sell Buttons */}
              {canManage && (
                <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-border">
                  <button
                    type="button"
                    onClick={() => setMoveAction("warehouse")}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 border border-border text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Building2 size={14} /> Move to warehouse
                  </button>
                  <button
                    type="button"
                    onClick={() => setMoveAction("person")}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 bg-primary text-primary-foreground text-xs font-semibold rounded-[10px] hover:opacity-90 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <UserPlus size={14} /> Assign to a person
                  </button>
                  <button
                    type="button"
                    onClick={() => setSellOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 h-9 px-3 border-[3px] border-primary/60 bg-transparent text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/10 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <ShoppingBag size={14} /> {kit.status === "sold" ? "Edit Sale / Coverage" : "Mark Sold"}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Shortages Alert */}
          {kit.shortages.length > 0 ? (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
              <p className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-400">
                <AlertTriangle size={14} /> Missing {kit.shortages.length} item{kit.shortages.length === 1 ? "" : "s"}
              </p>
              <div className="mt-2.5 flex flex-col gap-1">
                {kit.shortages.map((s) => (
                  <div key={s.item_id} className="flex items-center justify-between text-xs">
                    <span className="text-foreground">{s.item_name}</span>
                    <span className="text-muted-foreground tabular-nums">
                      {s.actual} of {s.required} · <span className="text-amber-700 dark:text-amber-400 font-medium">short {s.short_by}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 size={14} /> Complete — everything on the parts list is accounted for
            </div>
          )}

          {/* Contents & History */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">What&apos;s in it</h3>
              <div className="rounded-xl border border-border bg-card divide-y divide-border max-h-48 overflow-y-auto">
                {kit.contents.map((c) => (
                  <div key={c.item_id} className="flex items-center justify-between px-3 py-2 text-xs">
                    <span className="text-foreground">{c.item_name}</span>
                    <span className="text-muted-foreground tabular-nums font-mono">{c.qty}</span>
                  </div>
                ))}
                {kit.contents.length === 0 && (
                  <p className="px-3 py-4 text-xs text-muted-foreground text-center">Nothing recorded in this kit.</p>
                )}
              </div>
            </section>

            <section className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">Recent History</h3>
              <div className="rounded-xl border border-border bg-card divide-y divide-border max-h-48 overflow-y-auto">
                {history.slice(0, 5).map((m) => (
                  <div key={m.id} className="px-3 py-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-foreground">{REASON_LABEL[m.reason] ?? m.reason}</span>
                      <span className="text-[10px] text-muted-foreground">{m.created_at ? new Date(m.created_at).toLocaleDateString() : ""}</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {locationName(m.from_location_id) && <>from {locationName(m.from_location_id)} </>}
                      {locationName(m.to_location_id) && <>to {locationName(m.to_location_id)}</>}
                    </p>
                  </div>
                ))}
                {history.length === 0 && (
                  <p className="px-3 py-4 text-xs text-muted-foreground text-center">No history yet.</p>
                )}
              </div>
            </section>
          </div>

          {/* Sessions calendar */}
          <section className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">Sessions</h3>
            <div className="rounded-xl border border-border bg-card p-3 max-w-xs">
              <KitSessionsCalendar kitId={kitId} compact />
            </div>
          </section>

          {moveAction && (
            <MoveModal
              kitId={kitId}
              action={moveAction}
              hasHolder={!!kit.holder_name}
              onClose={() => setMoveAction(null)}
            />
          )}

          {sellOpen && (
            <SellKitModal
              kitId={kitId}
              kitLabel={kit.label}
              initialContactId={kit.sold_to_contact_id ?? null}
              initialContactName={kit.sold_to_contact_name ?? null}
              initialPlanTier={kit.coverage_plan_tier ?? "warranty_only"}
              onClose={() => setSellOpen(false)}
            />
          )}

          {selectedLocationId && (
            <LocationModal
              locationId={selectedLocationId}
              onClose={() => setSelectedLocationId(null)}
            />
          )}
        </div>
      )}
    </Modal>
  )
}

function SellKitModal({
  kitId,
  kitLabel,
  initialContactId,
  initialContactName,
  initialPlanTier,
  onClose,
}: {
  kitId: string
  kitLabel: string
  initialContactId: string | null
  initialContactName: string | null
  initialPlanTier: string
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const { data: tiersCfg } = useQuery({
    queryKey: ["inv-coverage-tiers"],
    queryFn: getCoverageTiersApi,
  })
  const tiers = tiersCfg?.tiers ?? []

  const [selectedClient, setSelectedClient] = useState<ClientPickerSelection | null>(() =>
    initialContactId
      ? {
          kind: "individual",
          contact_id: initialContactId,
          organization_id: null,
          name: initialContactName || "Client",
          email: null,
          phone: null,
          organization_name: null,
          trn: null,
        }
      : null,
  )
  const [planTier, setPlanTier] = useState<string>(initialPlanTier || "warranty_only")
  const [notes, setNotes] = useState("")
  const [error, setError] = useState("")

  const mut = useMutation({
    mutationFn: () => {
      if (!selectedClient?.contact_id) throw new Error("Select or add a client")
      return sellKitApi({
        id: kitId,
        contact_id: selectedClient.contact_id,
        organization_id: selectedClient.organization_id ?? null,
        plan_tier: planTier === "none" ? null : planTier,
        notes: notes.trim() || null,
      })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-kit", kitId] })
      qc.invalidateQueries({ queryKey: ["inv-kits"] })
      qc.invalidateQueries({ queryKey: ["inv-coverages"] })
      qc.invalidateQueries({ queryKey: ["inv-kit-history", kitId] })
      toast.success(`Marked ${kitLabel} as sold`)
      onClose()
    },
    onError: (e: any) => {
      setError(e?.response?.data?.detail || e?.message || "Could not mark kit as sold")
    },
  })

  return (
    <Modal title={`Mark ${kitLabel} as Sold`} onClose={onClose} maxWidth="sm:max-w-lg max-w-lg">
      <div className="flex flex-col gap-4">
        <ClientPickerField
          label="Assign to Client *"
          selected={selectedClient}
          onSelect={setSelectedClient}
        />

        <Field label="Hardware Coverage / Care+">
          <select
            value={planTier}
            onChange={(e) => setPlanTier(e.target.value)}
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
          >
            <option value="none">No coverage</option>
            {tiers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Notes">
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Sale details, invoice reference, or notes"
            className="w-full px-3 py-2 border border-border bg-background text-foreground rounded-[10px] text-sm"
          />
        </Field>

        {error && <p className="text-xs text-rose-700 dark:text-rose-400">{error}</p>}

        <ModalActions
          onCancel={onClose}
          onConfirm={() => {
            setError("")
            mut.mutate()
          }}
          loading={mut.isPending}
          disabled={!selectedClient?.contact_id}
          label="Save Sale & Coverage"
        />
      </div>
    </Modal>
  )
}

function MoveModal({ kitId, action, hasHolder, onClose }: {
  kitId: string
  action: "warehouse" | "person"
  hasHolder: boolean
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const { data: locations = [] } = useQuery({
    queryKey: ["inv-locations"], queryFn: () => getLocationsApi(), enabled: action === "warehouse",
  })
  const { data: holders = [] } = useQuery({
    queryKey: ["inv-holders"], queryFn: getHoldersApi, enabled: action === "person",
  })

  const [locationId, setLocationId] = useState("")
  const [toWarehouseId, setToWarehouseId] = useState("")
  const [toUserId, setToUserId] = useState("")
  const [dueBack, setDueBack] = useState("")
  const [note, setNote] = useState("")
  const [error, setError] = useState("")

  const { data: warehouses = [] } = useQuery({
    queryKey: ["inv-warehouses", locationId],
    queryFn: () => getWarehousesApi(locationId || undefined),
    enabled: action === "warehouse" && !!locationId,
  })

  const mutation = useMutation({
    mutationFn: moveKitApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inv-kit", kitId] })
      queryClient.invalidateQueries({ queryKey: ["inv-kit-history", kitId] })
      queryClient.invalidateQueries({ queryKey: ["inv-kits"] })
      onClose()
    },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not move the kit"),
  })

  return (
    <Modal title={action === "warehouse" ? "Move to a warehouse" : "Assign to a person"} onClose={onClose}>
      {action === "warehouse" ? (
        <>
          <Field label="Location">
            <select
              value={locationId}
              onChange={(e) => { setLocationId(e.target.value); setToWarehouseId("") }}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
            >
              <option value="">Choose a location…</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </Field>
          <Field label="Warehouse">
            <select
              value={toWarehouseId}
              onChange={(e) => setToWarehouseId(e.target.value)}
              disabled={!locationId}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm disabled:opacity-50"
            >
              <option value="">Choose a warehouse…</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
        </>
      ) : (
        <>
          <Field label="To whom">
            <select
              value={toUserId}
              onChange={(e) => setToUserId(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
            >
              <option value="">Choose a person…</option>
              {holders.map((h) => <option key={h.id} value={h.id}>{h.full_name}</option>)}
            </select>
          </Field>
          <Field label="Due back (optional)">
            <input
              type="date" value={dueBack}
              onChange={(e) => setDueBack(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
            />
          </Field>
        </>
      )}

      <Field label="Note (optional)">
        <input
          value={note} onChange={(e) => setNote(e.target.value)}
          placeholder="Anything worth remembering"
          className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
        />
      </Field>

      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

      <ModalActions
        onCancel={onClose}
        onConfirm={() => {
          setError("")
          mutation.mutate({
            id: kitId,
            reason: action === "warehouse" ? (hasHolder ? "return" : "transfer") : "issue",
            ...(action === "warehouse" ? { to_warehouse_id: toWarehouseId } : { to_user_id: toUserId }),
            ...(action === "person" && dueBack ? { due_back_on: dueBack } : {}),
            ...(note ? { note } : {}),
          })
        }}
        loading={mutation.isPending}
        disabled={action === "warehouse" ? !toWarehouseId : !toUserId}
        label={action === "warehouse" ? "Move it" : "Assign it"}
      />
    </Modal>
  )
}
