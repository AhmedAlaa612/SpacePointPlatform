import { useState, useMemo } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { BookOpen, Check, Loader2, Search, Shield, Trash2, UserPlus, Users } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useToast } from "@/components/ui/toast"
import {
  deleteCohortAccessGrantApi,
  deleteProgramAccessGrantApi,
  getCohortAccessGrantsApi,
  getProgramAccessGrantsApi,
  upsertCohortAccessGrantApi,
  upsertProgramAccessGrantApi,
  type CohortGrantsResponse,
  type EligibleInstructor,
  type ProgramGrantsResponse,
  type ScopedAccessMode,
  type ScopedGrant,
} from "@/api/scoped_access"
import { getErrorMessage } from "@/lib/utils"

interface ScopedAccessModalProps {
  open: boolean
  onClose: () => void
  targetType: "program" | "cohort"
  targetId: string
  targetName: string
}

export function ScopedAccessModal({
  open,
  onClose,
  targetType,
  targetId,
  targetName,
}: ScopedAccessModalProps) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState("")
  const [selectedMode, setSelectedMode] = useState<ScopedAccessMode>("lms")

  const programQuery = useQuery({
    queryKey: ["program-access-grants", targetId],
    queryFn: () => getProgramAccessGrantsApi(targetId),
    enabled: open && targetType === "program" && !!targetId,
  })

  const cohortQuery = useQuery({
    queryKey: ["cohort-access-grants", targetId],
    queryFn: () => getCohortAccessGrantsApi(targetId),
    enabled: open && targetType === "cohort" && !!targetId,
  })

  const isLoading = targetType === "program" ? programQuery.isLoading : cohortQuery.isLoading
  const directGrants: ScopedGrant[] =
    targetType === "program"
      ? (programQuery.data?.grants ?? [])
      : (cohortQuery.data?.direct_grants ?? [])
  const inheritedGrants: ScopedGrant[] =
    targetType === "cohort" ? (cohortQuery.data?.inherited_program_grants ?? []) : []
  const eligible: EligibleInstructor[] =
    targetType === "program"
      ? (programQuery.data?.eligible_instructors ?? [])
      : (cohortQuery.data?.eligible_instructors ?? [])

  const directByUser = useMemo(() => {
    const map = new Map<string, ScopedGrant>()
    for (const g of directGrants) map.set(g.user_id, g)
    return map
  }, [directGrants])

  const filteredEligible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return eligible.filter((inst) => {
      if (directByUser.has(inst.id)) return false
      if (!q) return true
      return inst.full_name.toLowerCase().includes(q) || inst.email.toLowerCase().includes(q)
    })
  }, [eligible, directByUser, search])

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["program-access-grants", targetId] })
    void queryClient.invalidateQueries({ queryKey: ["cohort-access-grants", targetId] })
    void queryClient.invalidateQueries({ queryKey: ["cohort-lms-editors", targetId] })
    void queryClient.invalidateQueries({ queryKey: ["admin-access-grants"] })
    void queryClient.invalidateQueries({ queryKey: ["my-access-grants"] })
  }

  const upsertMut = useMutation({
    mutationFn: async (payload: {
      user_id: string
      mode: ScopedAccessMode
      can_author_courses: boolean
    }): Promise<ProgramGrantsResponse | CohortGrantsResponse> =>
      targetType === "program"
        ? upsertProgramAccessGrantApi(targetId, payload)
        : upsertCohortAccessGrantApi(targetId, payload),
    onSuccess: () => {
      toast.success("Access updated")
      invalidateAll()
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, "Failed to update access")),
  })

  const revokeMut = useMutation({
    mutationFn: (userId: string) =>
      targetType === "program"
        ? deleteProgramAccessGrantApi(targetId, userId)
        : deleteCohortAccessGrantApi(targetId, userId),
    onSuccess: () => {
      toast.success("Access revoked")
      invalidateAll()
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, "Failed to revoke access")),
  })

  const busy = upsertMut.isPending || revokeMut.isPending

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Users className="w-4 h-4 text-primary" />
            Instructor Access — {targetName}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Assign instructors {targetType === "program" ? "Program-wide (automatically applies to all cohorts in this program)" : "for this Cohort"}. Choose{" "}
            <strong>LMS Access</strong> for curriculum/checklist & import permissions, or{" "}
            <strong>Operations Access</strong> for full Ops parity inside this {targetType}.
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex items-center justify-center py-12 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading access rules...
          </div>
        ) : (
          <div className="flex flex-col gap-5 overflow-y-auto pr-1">
            {inheritedGrants.length > 0 && (
              <div className="rounded-xl border border-primary/20 bg-primary/5 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-primary mb-2">
                  Inherited from Parent Program ({inheritedGrants.length})
                </p>
                <div className="flex flex-col gap-1.5">
                  {inheritedGrants.map((g) => (
                    <div
                      key={g.id}
                      className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-card/80 border border-border"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-foreground">{g.full_name}</span>
                        <span className="text-muted-foreground ml-1.5">({g.email})</span>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          g.mode === "operations"
                            ? "bg-amber-500/15 text-amber-500"
                            : "bg-primary/15 text-primary"
                        }`}
                      >
                        {g.mode === "operations" ? (
                          <><Shield className="w-3 h-3" /> Operations</>
                        ) : (
                          <><BookOpen className="w-3 h-3" /> LMS</>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Currently granted */}
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                Assigned {targetType === "program" ? "on this Program" : "directly on this Cohort"} ({directGrants.length})
              </h4>
              {directGrants.length === 0 ? (
                <p className="text-xs text-muted-foreground italic bg-muted/30 rounded-lg p-3 border border-border/50">
                  No direct instructor management grants assigned yet.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {directGrants.map((g) => (
                    <div
                      key={g.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-muted/30 border border-border"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{g.full_name}</p>
                        <p className="text-xs text-muted-foreground truncate">{g.email}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className="inline-flex rounded-lg border border-border bg-background p-0.5 text-xs">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              upsertMut.mutate({
                                user_id: g.user_id,
                                mode: "lms",
                                can_author_courses: false,
                              })
                            }
                            className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                              g.mode === "lms"
                                ? "bg-primary text-primary-foreground"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            LMS
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              upsertMut.mutate({
                                user_id: g.user_id,
                                mode: "operations",
                                can_author_courses: false,
                              })
                            }
                            className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                              g.mode === "operations"
                                ? "bg-amber-600 text-white"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            Operations
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => revokeMut.mutate(g.user_id)}
                          className="p-1.5 text-destructive hover:bg-destructive/10 rounded-lg transition cursor-pointer disabled:opacity-50"
                          title="Revoke access"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Grant access configuration + picker */}
            <div className="border-t border-border pt-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Add Instructor Access
                </h4>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setSelectedMode("lms")}
                      className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                        selectedMode === "lms"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      LMS Access
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedMode("operations")}
                      className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                        selectedMode === "operations"
                          ? "bg-amber-600 text-white"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Operations Access
                    </button>
                  </div>
                </div>
              </div>

              <div className="relative mb-2.5">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search instructor by name or email..."
                  className="w-full h-9 pl-8 pr-3 rounded-lg border border-border bg-background text-sm focus:outline-none focus:border-primary"
                />
              </div>

              {filteredEligible.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">
                  {eligible.length === 0
                    ? "No active instructors found."
                    : "No matching instructors remaining to add."}
                </p>
              ) : (
                <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto pr-1">
                  {filteredEligible.map((inst) => (
                    <div
                      key={inst.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border/60 hover:border-border bg-card transition"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{inst.full_name}</p>
                        <p className="text-xs text-muted-foreground truncate">{inst.email}</p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          upsertMut.mutate({
                            user_id: inst.id,
                            mode: selectedMode,
                            can_author_courses: false,
                          })
                        }
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 transition cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Assign {selectedMode === "operations" ? "Ops" : "LMS"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex justify-end pt-3 border-t border-border mt-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-border text-sm font-medium hover:bg-muted transition cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            Done
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
