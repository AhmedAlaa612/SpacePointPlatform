import { useMemo, useState } from "react"
import { Link } from "@tanstack/react-router"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { AlertTriangle, Check, ExternalLink, Search, Wrench, X } from "lucide-react"
import {
  getCohortKitsHandoverApi,
  opsAssignCohortKitApi,
  opsConfirmKitHandoverStepApi,
  opsMarkCohortKitDamagedApi,
  opsResolveKitHandoverLogApi,
  type CohortKitHandoverRow,
} from "@/api/kitHandover"
import { countKitApi, getKitApi } from "@/api/inventory"
import { useAuth } from "@/context/AuthContext"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { useToast } from "@/components/ui/toast"
import { Modal, Spinner } from "@/pages/admin/components/common"
import { SearchableSelect } from "@/components/ui/SearchableSelect"
import { cn } from "@/lib/utils"
import type { Cohort } from "@/types/sessions"

type FilterKey = "all" | "issues" | "conflicts" | "unassigned"

export function CohortKitHandoversPanel({
  cohort,
  canEdit,
}: {
  cohort: Cohort
  canEdit: boolean
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const { currentUser, activeRole } = useAuth()
  const [search, setSearch] = useState("")
  const debouncedSearch = useDebouncedValue(search, 250)
  const [filter, setFilter] = useState<FilterKey>("all")
  const [inspectKey, setInspectKey] = useState<string | null>(null)
  const [countKitId, setCountKitId] = useState<string | null>(null)
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)

  const canAdjustInventory = useMemo(() => {
    const roles = currentUser?.roles ?? []
    return (
      ["admin", "operations", "storekeeper", "coo"].includes(activeRole ?? "") ||
      roles.some((r) => ["admin", "operations", "storekeeper", "coo"].includes(r))
    )
  }, [currentUser, activeRole])

  const { data, isLoading } = useQuery({
    queryKey: ["cohort-kits-handover", cohort.id],
    queryFn: () => getCohortKitsHandoverApi(cohort.id),
  })

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["cohort-kits-handover", cohort.id] })
    qc.invalidateQueries({ queryKey: ["inv-kits"] })
  }

  const assignMutation = useMutation({
    mutationFn: (payload: { team_id?: string | null; user_id?: string | null; kit_id: string | null }) =>
      opsAssignCohortKitApi(cohort.id, payload),
    onSuccess: () => {
      toast.success("Kit assignment updated")
      invalidate()
    },
    onError: (e: unknown) => {
      const detail = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail
      toast.error(detail ?? "Could not assign kit")
    },
  })

  const confirmStepMutation = useMutation({
    mutationFn: (payload: {
      program_item_id: string
      team_id?: string | null
      user_id?: string | null
      kit_id?: string | null
    }) => opsConfirmKitHandoverStepApi(cohort.id, payload),
    onSuccess: () => {
      toast.success("Handover step confirmed")
      invalidate()
    },
    onError: (e: unknown) => {
      const detail = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail
      toast.error(detail ?? "Could not confirm step")
    },
  })

  const rows = data?.rows ?? []
  const steps = data?.handover_steps ?? []
  const conflicts = data?.conflicts ?? []
  const availableKits = data?.available_kits ?? []
  const summary = data?.summary

  const filteredRows = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase()
    return rows.filter((r) => {
      if (filter === "issues" && r.open_issue_count === 0) return false
      if (filter === "conflicts" && r.duplicate_holders.length === 0) return false
      if (filter === "unassigned" && r.kit_id) return false
      if (!q) return true
      return (
        r.name.toLowerCase().includes(q) ||
        (r.email ?? "").toLowerCase().includes(q) ||
        (r.kit_label ?? "").toLowerCase().includes(q)
      )
    })
  }, [rows, filter, debouncedSearch])

  const inspectRow = rows.find((r) => r.row_key === inspectKey) ?? null

  if (isLoading) return <Spinner />
  if (!data) return null

  return (
    <div className="flex flex-col gap-5">
      {/* KPI summary strip */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-[10px] border border-border bg-card flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">Assigned Kits</span>
            <span className="font-display text-2xl font-bold text-foreground tabular-nums">
              {summary.assigned_count}/{summary.total_rows}
            </span>
          </div>
          <div className="p-4 rounded-[10px] border border-border bg-card flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">Handovers</span>
            <span className="font-display text-2xl font-bold text-foreground tabular-nums">
              {summary.completed_handovers}/{summary.total_handovers}
            </span>
          </div>
          <div
            className={cn(
              "p-4 rounded-[10px] border bg-card flex flex-col gap-1",
              summary.open_issues_count > 0 ? "border-rose-500" : "border-border",
            )}
          >
            <span className="text-xs font-medium text-muted-foreground">Open Issues</span>
            <span
              className={cn(
                "font-display text-2xl font-bold tabular-nums",
                summary.open_issues_count > 0 ? "text-rose-500" : "text-foreground",
              )}
            >
              {summary.open_issues_count}
            </span>
          </div>
          <div
            className={cn(
              "p-4 rounded-[10px] border bg-card flex flex-col gap-1",
              summary.conflict_count > 0 ? "border-rose-500" : "border-border",
            )}
          >
            <span className="text-xs font-medium text-muted-foreground">Conflicts</span>
            <span
              className={cn(
                "font-display text-2xl font-bold tabular-nums",
                summary.conflict_count > 0 ? "text-rose-500" : "text-foreground",
              )}
            >
              {summary.conflict_count}
            </span>
          </div>
        </div>
      )}

      {/* Duplicate kit conflicts banner */}
      {conflicts.length > 0 && (
        <div className="flex flex-col gap-1.5 p-3.5 rounded-[10px] border border-rose-500 bg-rose-500/10">
          <div className="flex items-center gap-2 text-sm font-semibold text-rose-500">
            <AlertTriangle className="size-4 shrink-0" />
            <span>Duplicate Kit Claims</span>
          </div>
          <div className="flex flex-col gap-1">
            {conflicts.map((c) => (
              <div key={c.kit_id} className="text-sm text-foreground flex items-center gap-2 flex-wrap">
                <span className="font-mono font-semibold">{c.kit_label}</span>
                <span className="text-muted-foreground">{c.holders.join(", ")}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search & filter bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={data.scope === "team" ? "Search teams or kits" : "Search students or kits"}
            className="w-full h-9 pl-9 pr-3 rounded-[10px] border border-border bg-card text-foreground text-sm focus:outline-none focus:border-primary"
          />
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {([
            ["all", "All"],
            ["issues", "Open issues"],
            ["conflicts", "Conflicts"],
            ["unassigned", "Unassigned"],
          ] as [FilterKey, string][]).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={cn(
                "h-8 px-3 rounded-[10px] border text-xs font-semibold cursor-pointer transition-colors",
                filter === key
                  ? "border-affair bg-affair text-white"
                  : "border-border bg-transparent text-foreground hover:bg-secondary",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Rows */}
      {filteredRows.length === 0 ? (
        <div className="p-8 rounded-[10px] border border-border bg-card text-center text-sm text-muted-foreground">
          {rows.length === 0
            ? data.scope === "team"
              ? "No teams in this cohort yet."
              : "No registered students with LMS accounts yet."
            : "No matching rows."}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[10px] border border-border bg-card">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-border text-xs font-semibold text-muted-foreground">
                <th className="py-3 px-4">{data.scope === "team" ? "Team" : "Student"}</th>
                <th className="py-3 px-4">Kit</th>
                {steps.map((s) => (
                  <th key={s.id} className="py-3 px-4">{s.title}</th>
                ))}
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredRows.map((row) => (
                <tr key={row.row_key} className="align-top">
                  <td className="py-3 px-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-semibold text-foreground break-words">{row.name}</span>
                      {row.member_count !== null && (
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {row.member_count} members
                        </span>
                      )}
                      {row.email && (
                        <span className="text-xs text-muted-foreground break-all">{row.email}</span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-4 min-w-[200px]">
                    <div className="flex flex-col gap-1.5">
                      {canEdit ? (
                        <SearchableSelect
                          value={row.kit_id ?? ""}
                          onChange={(val) =>
                            assignMutation.mutate({
                              team_id: row.team_id,
                              user_id: row.user_id,
                              kit_id: val || null,
                            })
                          }
                          searchPlaceholder="Search kit..."
                          size="sm"
                          className="bg-background text-xs font-mono min-w-[180px]"
                          options={[
                            { value: "", label: "Unassigned" },
                            ...availableKits.map((k) => {
                              const tags = [
                                k.template_name || "",
                                k.is_cohort_default ? "Default" : "",
                                k.status === "damaged" ? "Damaged" : "",
                              ].filter(Boolean).join(" / ")
                              return {
                                value: k.id,
                                label: k.label,
                                sublabel: tags || undefined,
                              }
                            }),
                          ]}
                        />
                      ) : (
                        <span className="font-mono text-xs font-semibold text-foreground">
                          {row.kit_label || "Unassigned"}
                        </span>
                      )}
                      {row.kit_status === "damaged" && (
                        <span className="w-fit px-2 py-0.5 rounded-[10px] border border-rose-500 text-rose-500 text-[11px] font-semibold">
                          Damaged in inventory
                        </span>
                      )}
                      {row.duplicate_holders.length > 0 && (
                        <span className="w-fit px-2 py-0.5 rounded-[10px] border border-rose-500 bg-rose-500/10 text-rose-500 text-[11px] font-semibold">
                          Duplicate ({row.duplicate_holders.join(", ")})
                        </span>
                      )}
                    </div>
                  </td>
                  {row.step_states.map((st) => {
                    const photoUrl = st.latest_log?.photo_urls?.[0] ?? null
                    return (
                      <td key={st.item_id} className="py-3 px-4 min-w-[150px]">
                        {st.done ? (
                          <div className="flex items-start gap-2">
                            {photoUrl && (
                              <button
                                type="button"
                                onClick={() => setLightboxUrl(photoUrl)}
                                className="shrink-0 cursor-pointer"
                              >
                                <img
                                  src={photoUrl}
                                  alt={st.title}
                                  className="w-11 h-11 rounded-[10px] object-cover border border-border"
                                />
                              </button>
                            )}
                            <div className="flex flex-col gap-0.5">
                              <span
                                className={cn(
                                  "w-fit px-1.5 py-0.5 rounded-[10px] border text-[11px] font-semibold",
                                  st.latest_log?.status === "issue"
                                    ? "border-rose-500 text-rose-500"
                                    : "border-green-600 text-green-600",
                                )}
                              >
                                {st.latest_log?.status === "issue" ? "Issue" : "Done"}
                              </span>
                              {st.latest_log?.logged_by_name && (
                                <span className="text-[11px] text-muted-foreground break-words">
                                  {st.latest_log.logged_by_name}
                                </span>
                              )}
                              {st.completed_at && (
                                <span className="text-[11px] text-muted-foreground tabular-nums">
                                  {new Date(st.completed_at).toLocaleDateString()}
                                </span>
                              )}
                            </div>
                          </div>
                        ) : canEdit ? (
                          <button
                            type="button"
                            disabled={confirmStepMutation.isPending}
                            onClick={() =>
                              confirmStepMutation.mutate({
                                program_item_id: st.item_id,
                                team_id: row.team_id,
                                user_id: row.user_id,
                                kit_id: row.kit_id,
                              })
                            }
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[10px] border border-sp-control bg-transparent hover:bg-secondary text-xs font-semibold text-foreground cursor-pointer disabled:opacity-50"
                          >
                            <Check className="size-3.5" />
                            <span>Confirm</span>
                          </button>
                        ) : (
                          <span className="text-xs text-muted-foreground">Pending</span>
                        )}
                      </td>
                    )
                  })}
                  <td className="py-3 px-4">
                    {row.open_issue_count > 0 ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] border border-rose-500 text-rose-500 text-xs font-semibold tabular-nums">
                        {row.open_issue_count} Issue{row.open_issue_count > 1 ? "s" : ""}
                      </span>
                    ) : row.kit_id ? (
                      <span className="inline-flex px-2 py-0.5 rounded-[10px] border border-green-600 text-green-600 text-xs font-semibold">
                        OK
                      </span>
                    ) : (
                      <span className="inline-flex px-2 py-0.5 rounded-[10px] border border-border text-muted-foreground text-xs font-semibold">
                        Unassigned
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => setInspectKey(row.row_key)}
                      className="h-8 px-3 rounded-[10px] border border-border bg-transparent hover:bg-secondary text-xs font-semibold text-foreground cursor-pointer"
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {inspectRow && (
        <InspectKitRowModal
          cohortId={cohort.id}
          row={inspectRow}
          steps={steps}
          canEdit={canEdit}
          canAdjustInventory={canAdjustInventory}
          onClose={() => setInspectKey(null)}
          onChanged={invalidate}
          onOpenCount={(kitId) => setCountKitId(kitId)}
          onOpenPhoto={(url) => setLightboxUrl(url)}
        />
      )}

      {countKitId && (
        <QuickKitCountModal
          kitId={countKitId}
          onClose={() => setCountKitId(null)}
          onSaved={() => {
            setCountKitId(null)
            invalidate()
          }}
        />
      )}

      {lightboxUrl && (
        <Modal title="Photo" onClose={() => setLightboxUrl(null)} maxWidth="sm:max-w-3xl max-w-3xl">
          <img
            src={lightboxUrl}
            alt="Kit handover"
            className="w-full max-h-[75vh] object-contain rounded-[10px]"
          />
        </Modal>
      )}
    </div>
  )
}

function InspectKitRowModal({
  cohortId,
  row,
  steps,
  canEdit,
  canAdjustInventory,
  onClose,
  onChanged,
  onOpenCount,
  onOpenPhoto,
}: {
  cohortId: string
  row: CohortKitHandoverRow
  steps: { id: string; title: string; scope: string }[]
  canEdit: boolean
  canAdjustInventory: boolean
  onClose: () => void
  onChanged: () => void
  onOpenCount: (kitId: string) => void
  onOpenPhoto: (url: string) => void
}) {
  const toast = useToast()
  const [resolutionNote, setResolutionNote] = useState("")
  const [damageNote, setDamageNote] = useState("")
  const [markingDamaged, setMarkingDamaged] = useState(false)

  const resolveMutation = useMutation({
    mutationFn: ({ logId, resolution }: { logId: string; resolution: "resolved" | "ignored" }) =>
      opsResolveKitHandoverLogApi(cohortId, logId, {
        resolution,
        note: resolutionNote.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success("Issue updated")
      setResolutionNote("")
      onChanged()
    },
    onError: () => toast.error("Could not update issue"),
  })

  const openIssueLog = row.logs.find((l) => l.status === "issue" && !l.ops_resolution) ?? null

  const damageMutation = useMutation({
    mutationFn: () =>
      opsMarkCohortKitDamagedApi(cohortId, row.kit_id!, {
        note: damageNote.trim() || openIssueLog?.comment || undefined,
        log_id: openIssueLog?.id ?? null,
      }),
    onSuccess: () => {
      toast.success("Kit flagged damaged in inventory")
      setMarkingDamaged(false)
      setDamageNote("")
      onChanged()
    },
    onError: () => toast.error("Could not flag kit damaged"),
  })

  return (
    <Modal title={row.name} onClose={onClose} maxWidth="sm:max-w-3xl max-w-3xl">
      <div className="flex flex-col gap-5 max-h-[75vh] overflow-y-auto pr-1">
        {/* Kit & warehouse shortcuts */}
        <div className="flex items-center justify-between gap-3 flex-wrap pb-3 border-b border-border">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-sm font-bold text-foreground">
              {row.kit_label || "Unassigned"}
            </span>
            {row.kit_template_name && (
              <span className="px-2 py-0.5 rounded-[10px] border border-border text-xs text-muted-foreground">
                {row.kit_template_name}
              </span>
            )}
            {row.kit_status === "damaged" && (
              <span className="px-2 py-0.5 rounded-[10px] border border-rose-500 text-rose-500 text-xs font-semibold">
                Damaged
              </span>
            )}
          </div>
          {row.kit_id && (
            <div className="flex items-center gap-2 flex-wrap">
              {canAdjustInventory && (
                <button
                  type="button"
                  onClick={() => onOpenCount(row.kit_id!)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] border border-sp-control bg-transparent hover:bg-secondary text-xs font-semibold text-foreground cursor-pointer"
                >
                  <Wrench className="size-3.5" />
                  <span>Adjust kit counts</span>
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setMarkingDamaged((v) => !v)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] border border-rose-500 bg-transparent hover:bg-rose-500/10 text-xs font-semibold text-rose-500 cursor-pointer"
                >
                  <AlertTriangle className="size-3.5" />
                  <span>Flag damaged</span>
                </button>
              )}
              {canAdjustInventory && (
                <Link
                  to="/operations/inventory/kits/$kitId"
                  params={{ kitId: row.kit_id }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] border border-border bg-transparent hover:bg-secondary text-xs font-semibold text-foreground"
                >
                  <span>Inventory</span>
                  <ExternalLink className="size-3" />
                </Link>
              )}
            </div>
          )}
        </div>

        {markingDamaged && row.kit_id && (
          <div className="flex flex-col gap-2.5 p-3 rounded-[10px] border border-rose-500 bg-rose-500/10">
            <input
              value={damageNote}
              onChange={(e) => setDamageNote(e.target.value)}
              placeholder="Damage note"
              className="w-full h-9 px-3 rounded-[10px] border border-border bg-background text-foreground text-sm"
            />
            <div className="flex items-center gap-2 justify-end">
              <button
                type="button"
                onClick={() => setMarkingDamaged(false)}
                className="h-8 px-3 rounded-[10px] border border-border text-xs font-semibold text-foreground cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={damageMutation.isPending}
                onClick={() => damageMutation.mutate()}
                className="h-8 px-3 rounded-[10px] bg-rose-500 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {damageMutation.isPending ? "Saving..." : "Confirm Damaged"}
              </button>
            </div>
          </div>
        )}

        {/* Side-by-side handover photo comparison */}
        {steps.length > 0 && (
          <div className="flex flex-col gap-2.5">
            <span className="text-sm font-semibold text-foreground">Handover Comparison</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {row.step_states.map((st) => {
                const photos = st.latest_log?.photo_urls ?? []
                return (
                  <div
                    key={st.item_id}
                    className="p-3 rounded-[10px] border border-border bg-card flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">{st.title}</span>
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded-[10px] border text-[11px] font-semibold",
                          !st.done
                            ? "border-border text-muted-foreground"
                            : st.latest_log?.status === "issue"
                              ? "border-rose-500 text-rose-500"
                              : "border-green-600 text-green-600",
                        )}
                      >
                        {!st.done ? "Pending" : st.latest_log?.status === "issue" ? "Issue" : "OK"}
                      </span>
                    </div>
                    {photos.length > 0 ? (
                      <div className="grid grid-cols-2 gap-2">
                        {photos.map((u, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => onOpenPhoto(u)}
                            className="cursor-pointer"
                          >
                            <img
                              src={u}
                              alt={st.title}
                              className="w-full h-32 object-cover rounded-[10px] border border-border"
                            />
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="h-24 rounded-[10px] border border-dashed border-border flex items-center justify-center text-xs text-muted-foreground">
                        No photo
                      </div>
                    )}
                    {st.latest_log?.comment && (
                      <p className="text-xs text-foreground break-words">{st.latest_log.comment}</p>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Log timeline */}
        <div className="flex flex-col gap-2.5">
          <span className="text-sm font-semibold text-foreground">Log Timeline</span>
          {row.logs.length === 0 ? (
            <p className="text-xs text-muted-foreground">No handover logs yet.</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {row.logs.map((lg) => (
                <div
                  key={lg.id}
                  className={cn(
                    "p-3 rounded-[10px] border bg-card flex flex-col gap-2",
                    lg.status === "issue" && !lg.ops_resolution ? "border-rose-500" : "border-border",
                  )}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded-[10px] border text-[11px] font-semibold",
                          lg.status === "issue"
                            ? "border-rose-500 text-rose-500"
                            : "border-green-600 text-green-600",
                        )}
                      >
                        {lg.status === "issue" ? "Issue" : "OK"}
                      </span>
                      <span className="text-xs font-semibold text-foreground">
                        {lg.program_item_title || (lg.event_type === "ops_confirm" ? "Ops confirm" : "Update")}
                      </span>
                      {lg.ops_resolution && (
                        <span className="px-2 py-0.5 rounded-[10px] border border-border text-[11px] text-muted-foreground">
                          {lg.ops_resolution.replace("_", " ")}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {lg.created_at ? new Date(lg.created_at).toLocaleString() : ""}
                    </span>
                  </div>
                  {lg.logged_by_name && (
                    <span className="text-xs text-muted-foreground">{lg.logged_by_name}</span>
                  )}
                  {lg.comment && <p className="text-sm text-foreground break-words">{lg.comment}</p>}
                  {lg.ops_note && (
                    <p className="text-xs text-muted-foreground break-words">Ops: {lg.ops_note}</p>
                  )}
                  {lg.photo_urls.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {lg.photo_urls.map((u, idx) => (
                        <button key={idx} type="button" onClick={() => onOpenPhoto(u)} className="cursor-pointer">
                          <img
                            src={u}
                            alt="Log"
                            className="w-20 h-20 rounded-[10px] object-cover border border-border"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                  {canEdit && lg.status === "issue" && !lg.ops_resolution && (
                    <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-border">
                      <input
                        value={resolutionNote}
                        onChange={(e) => setResolutionNote(e.target.value)}
                        placeholder="Resolution note"
                        className="flex-1 h-8 px-2.5 rounded-[10px] border border-border bg-background text-foreground text-xs"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={resolveMutation.isPending}
                          onClick={() => resolveMutation.mutate({ logId: lg.id, resolution: "resolved" })}
                          className="h-8 px-3 rounded-[10px] border border-green-600 text-green-600 text-xs font-semibold hover:bg-green-500/15 cursor-pointer"
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          disabled={resolveMutation.isPending}
                          onClick={() => resolveMutation.mutate({ logId: lg.id, resolution: "ignored" })}
                          className="h-8 px-3 rounded-[10px] border border-border text-muted-foreground text-xs font-semibold hover:bg-secondary cursor-pointer"
                        >
                          Ignore
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}

function QuickKitCountModal({
  kitId,
  onClose,
  onSaved,
}: {
  kitId: string
  onClose: () => void
  onSaved: () => void
}) {
  const toast = useToast()
  const { data: kit, isLoading } = useQuery({
    queryKey: ["inv-kit", kitId],
    queryFn: () => getKitApi(kitId),
  })
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [reason, setReason] = useState("Cohort handover adjustment")

  const save = useMutation({
    mutationFn: () => {
      if (!kit) throw new Error("Kit not loaded")
      const lines = kit.contents.map((c) => ({
        item_id: c.item_id,
        new_qty: counts[c.item_id] ?? c.qty,
      }))
      return countKitApi({ kitId, reason: reason.trim() || "Cohort handover adjustment", fromShelf: false, lines })
    },
    onSuccess: () => {
      toast.success("Kit counts updated")
      onSaved()
    },
    onError: () => toast.error("Could not update kit counts"),
  })

  return (
    <Modal title={kit ? `Adjust ${kit.label}` : "Adjust Kit Counts"} onClose={onClose} maxWidth="sm:max-w-xl max-w-xl">
      {isLoading || !kit ? (
        <Spinner />
      ) : (
        <div className="flex flex-col gap-4">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason"
            className="w-full h-9 px-3 rounded-[10px] border border-border bg-background text-foreground text-sm"
          />
          <div className="flex flex-col gap-2 max-h-[50vh] overflow-y-auto pr-1">
            {kit.contents.map((c) => {
              const currentVal = counts[c.item_id] ?? c.qty
              const shortage = kit.shortages.find((s) => s.item_id === c.item_id)
              const required = shortage?.required
              const isShort = required !== undefined ? currentVal < required : false
              return (
                <div
                  key={c.item_id}
                  className="flex items-center justify-between gap-3 py-2 border-b border-border last:border-b-0"
                >
                  <div className="flex flex-col min-w-0">
                    <span className="text-sm font-medium text-foreground break-words">{c.item_name}</span>
                    {required !== undefined && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        Required {required}
                      </span>
                    )}
                  </div>
                  <input
                    type="number"
                    min={0}
                    value={currentVal}
                    onChange={(e) =>
                      setCounts((prev) => ({ ...prev, [c.item_id]: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    className={cn(
                      "w-20 h-9 px-2 rounded-[10px] border bg-background text-sm text-center tabular-nums",
                      isShort ? "border-rose-500 text-rose-500" : "border-border text-foreground",
                    )}
                  />
                </div>
              )
            })}
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 h-9 px-3.5 rounded-[10px] border border-border text-sm font-semibold text-foreground cursor-pointer"
            >
              <X className="size-3.5" />
              <span>Cancel</span>
            </button>
            <button
              type="button"
              disabled={save.isPending}
              onClick={() => save.mutate()}
              className="h-9 px-4 rounded-[10px] bg-affair text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
            >
              {save.isPending ? "Saving..." : "Save counts"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
