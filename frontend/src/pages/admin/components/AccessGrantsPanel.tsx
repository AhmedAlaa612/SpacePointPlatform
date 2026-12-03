import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { BookOpen, Plus, Search, Shield, Trash2 } from "lucide-react"
import {
  deleteAdminAccessGrantApi,
  getAdminAccessGrantsApi,
  upsertAdminAccessGrantApi,
  type ScopedAccessMode,
} from "@/api/scoped_access"
import { useToast } from "@/components/ui/toast"
import { Spinner } from "@/pages/admin/components/common"
import { getErrorMessage } from "@/lib/utils"

export function AccessGrantsPanel() {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState("")
  const [modeFilter, setModeFilter] = useState<"all" | ScopedAccessMode>("all")
  const [scopeFilter, setScopeFilter] = useState<"all" | "program" | "cohort">("all")

  // Quick-assign builder state
  const [userId, setUserId] = useState("")
  const [scopeType, setScopeType] = useState<"program" | "cohort">("program")
  const [targetId, setTargetId] = useState("")
  const [mode, setMode] = useState<ScopedAccessMode>("lms")

  const { data, isLoading } = useQuery({
    queryKey: ["admin-access-grants"],
    queryFn: getAdminAccessGrantsApi,
  })

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-access-grants"] })
    void queryClient.invalidateQueries({ queryKey: ["program-access-grants"] })
    void queryClient.invalidateQueries({ queryKey: ["cohort-access-grants"] })
    void queryClient.invalidateQueries({ queryKey: ["my-access-grants"] })
  }

  const upsertMut = useMutation({
    mutationFn: upsertAdminAccessGrantApi,
    onSuccess: (updated) => {
      queryClient.setQueryData(["admin-access-grants"], updated)
      toast.success("Access grant saved")
      invalidateAll()
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, "Failed to save grant")),
  })

  const deleteMut = useMutation({
    mutationFn: deleteAdminAccessGrantApi,
    onSuccess: () => {
      toast.success("Access grant removed")
      invalidateAll()
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, "Failed to remove grant")),
  })

  const grants = data?.grants ?? []
  const instructors = data?.eligible_instructors ?? []
  const programs = data?.programs ?? []
  const cohorts = data?.cohorts ?? []

  const filteredGrants = useMemo(() => {
    const q = search.trim().toLowerCase()
    return grants.filter((g) => {
      if (modeFilter !== "all" && g.mode !== modeFilter) return false
      if (scopeFilter !== "all" && g.scope_type !== scopeFilter) return false
      if (!q) return true
      return (
        g.full_name.toLowerCase().includes(q) ||
        g.email.toLowerCase().includes(q) ||
        (g.program_name ?? "").toLowerCase().includes(q) ||
        (g.cohort_name ?? "").toLowerCase().includes(q)
      )
    })
  }, [grants, modeFilter, scopeFilter, search])

  if (isLoading) return <Spinner />

  const targets = scopeType === "program" ? programs : cohorts
  const effectiveTargetId = targets.some((t) => t.id === targetId) ? targetId : (targets[0]?.id ?? "")
  const effectiveUserId = instructors.some((i) => i.id === userId) ? userId : (instructors[0]?.id ?? "")

  return (
    <div className="flex flex-col gap-5">
      {/* Add / Update Grant Card */}
      <div className="p-4 sm:p-5 bg-card border border-border rounded-2xl flex flex-col gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Assign Program or Cohort Access</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Grant an instructor scoped <strong>LMS Access</strong> (full curriculum authoring + platform-wide imports) or{" "}
            <strong>Operations Access</strong> (full Ops parity inside that Program or Cohort). Program grants inherit automatically to all Cohorts.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Instructor</label>
            <select
              value={effectiveUserId}
              onChange={(e) => setUserId(e.target.value)}
              className="h-9 px-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
            >
              {instructors.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.full_name} ({inst.email})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Scope</label>
            <select
              value={scopeType}
              onChange={(e) => {
                setScopeType(e.target.value as "program" | "cohort")
                setTargetId("")
              }}
              className="h-9 px-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
            >
              <option value="program">Program (cascades to all cohorts)</option>
              <option value="cohort">Single Cohort</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {scopeType === "program" ? "Program" : "Cohort"}
            </label>
            <select
              value={effectiveTargetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="h-9 px-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
            >
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {"program_name" in t && t.program_name ? `${t.program_name} — ${t.name}` : t.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Access Mode</label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as ScopedAccessMode)}
              className="h-9 px-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
            >
              <option value="lms">LMS Access</option>
              <option value="operations">Operations (Full) Access</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
          <button
            type="button"
            disabled={!effectiveUserId || !effectiveTargetId || upsertMut.isPending}
            onClick={() =>
              upsertMut.mutate({
                user_id: effectiveUserId,
                scope_type: scopeType,
                target_id: effectiveTargetId,
                mode,
                can_author_courses: false,
              })
            }
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition cursor-pointer disabled:opacity-50"
          >
            <Plus size={14} /> {upsertMut.isPending ? "Saving..." : "Assign Access"}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
          <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by instructor, program, cohort..."
            className="h-9 w-full pl-8 pr-3 rounded-xl border border-border bg-card text-sm focus:outline-none focus:border-primary"
          />
        </div>
        <select
          value={scopeFilter}
          onChange={(e) => setScopeFilter(e.target.value as "all" | "program" | "cohort")}
          className="h-9 px-3 rounded-xl border border-border bg-card text-sm cursor-pointer"
        >
          <option value="all">All scopes</option>
          <option value="program">Programs</option>
          <option value="cohort">Cohorts</option>
        </select>
        <select
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value as "all" | ScopedAccessMode)}
          className="h-9 px-3 rounded-xl border border-border bg-card text-sm cursor-pointer"
        >
          <option value="all">All modes</option>
          <option value="lms">LMS Access</option>
          <option value="operations">Operations Access</option>
        </select>
      </div>

      {/* Existing Grants List */}
      {filteredGrants.length === 0 ? (
        <div className="p-8 text-center bg-card border border-border rounded-2xl text-sm text-muted-foreground">
          No scoped instructor access grants match the current filters.
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {filteredGrants.map((g) => (
            <div
              key={g.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-card border border-border rounded-2xl"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium text-foreground">{g.full_name}</p>
                  <span className="text-xs text-muted-foreground">{g.email}</span>
                  <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                    {g.scope_type}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {g.scope_type === "program"
                    ? `Program: ${g.program_name ?? g.program_id}`
                    : `Cohort: ${g.program_name ? `${g.program_name} — ` : ""}${g.cohort_name ?? g.cohort_id}`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="inline-flex rounded-lg border border-border bg-background p-0.5 text-xs">
                  <button
                    type="button"
                    disabled={upsertMut.isPending}
                    onClick={() =>
                      upsertMut.mutate({
                        user_id: g.user_id,
                        scope_type: g.scope_type,
                        target_id: (g.scope_type === "program" ? g.program_id : g.cohort_id)!,
                        mode: "lms",
                        can_author_courses: false,
                      })
                    }
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                      g.mode === "lms"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <BookOpen size={12} /> LMS
                  </button>
                  <button
                    type="button"
                    disabled={upsertMut.isPending}
                    onClick={() =>
                      upsertMut.mutate({
                        user_id: g.user_id,
                        scope_type: g.scope_type,
                        target_id: (g.scope_type === "program" ? g.program_id : g.cohort_id)!,
                        mode: "operations",
                        can_author_courses: false,
                      })
                    }
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                      g.mode === "operations"
                        ? "bg-amber-600 text-white"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Shield size={12} /> Operations
                  </button>
                </div>

                <button
                  type="button"
                  disabled={deleteMut.isPending}
                  onClick={() => deleteMut.mutate(g.id)}
                  className="p-1.5 text-destructive hover:bg-destructive/10 rounded-lg transition cursor-pointer disabled:opacity-50"
                  title="Revoke access"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
