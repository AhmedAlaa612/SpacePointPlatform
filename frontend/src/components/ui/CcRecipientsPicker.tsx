import { useEffect, useMemo, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Check, ChevronDown, Mail, Search, X } from "lucide-react"
import { listCohortCcRecipientsApi } from "@/api/sessions/cohorts"
import type { CcMode, CcRecipient } from "@/types/sessions"
import { ROLE_LABEL, type Role } from "@/types/shared"
import { cn } from "@/lib/utils"

const MAX_CC_RECIPIENTS = 10

function formatRoleLabel(role: string): string {
  const known = ROLE_LABEL[role as Role]
  if (known) return known
  return role
    .split("_")
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ""))
    .join(" ")
}

function recipientRoleBadges(r: CcRecipient): string[] {
  const platformRoles = r.roles.filter((role) => role !== "organization")
  const source = platformRoles.length > 0
    ? platformRoles
    : r.org_roles.length > 0
      ? r.org_roles
      : r.roles
  return source.map(formatRoleLabel)
}

export function CcRecipientsPicker({
  cohortId,
  recipientsQueryKey,
  fetchRecipients,
  selectedIds,
  onChangeIds,
  ccMode,
  onChangeMode,
  allowPerEmail = true,
  disabled = false,
  compact = false,
  align = "left",
  dropdownPlacement = "down",
  className,
}: {
  cohortId?: string
  recipientsQueryKey?: readonly unknown[]
  fetchRecipients?: () => Promise<CcRecipient[]>
  selectedIds: string[]
  onChangeIds: (next: string[]) => void
  ccMode: CcMode
  onChangeMode: (next: CcMode) => void
  /** False when only password-setup onboarding mail is enabled (CC is restricted to summary mode). */
  allowPerEmail?: boolean
  disabled?: boolean
  compact?: boolean
  align?: "left" | "right"
  dropdownPlacement?: "down" | "up"
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const { data: recipients = [], isLoading } = useQuery<CcRecipient[]>({
    queryKey: recipientsQueryKey ?? ["cohort-cc-recipients", cohortId],
    queryFn: () => (fetchRecipients ? fetchRecipients() : listCohortCcRecipientsApi(cohortId!)),
    enabled: Boolean(fetchRecipients || cohortId),
    staleTime: 60_000,
  })

  useEffect(() => {
    if (!allowPerEmail && ccMode === "each") {
      onChangeMode("summary")
    }
  }, [allowPerEmail, ccMode, onChangeMode])

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => searchRef.current?.focus(), 0)
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
        setQuery("")
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false)
        setQuery("")
      }
    }
    document.addEventListener("mousedown", onDocClick)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("mousedown", onDocClick)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  const byId = useMemo(
    () => new Map(recipients.map((r) => [r.id, r])),
    [recipients],
  )

  const selectedRecipients = useMemo(
    () => selectedIds.map((id) => byId.get(id)).filter((r): r is CcRecipient => Boolean(r)),
    [selectedIds, byId],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return recipients
    return recipients.filter((r) => {
      const rolesText = [...r.roles, ...r.org_roles].join(" ").toLowerCase()
      return (
        r.full_name.toLowerCase().includes(q)
        || r.email.toLowerCase().includes(q)
        || rolesText.includes(q)
      )
    })
  }, [recipients, query])

  const toggle = (id: string) => {
    if (selectedIds.includes(id)) {
      onChangeIds(selectedIds.filter((x) => x !== id))
      return
    }
    if (selectedIds.length >= MAX_CC_RECIPIENTS) return
    onChangeIds([...selectedIds, id])
  }

  const effectiveMode: CcMode = allowPerEmail ? ccMode : "summary"
  const atCap = selectedIds.length >= MAX_CC_RECIPIENTS

  return (
    <div ref={rootRef} className={cn("relative flex flex-col gap-2", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && setOpen((prev) => !prev)}
          aria-expanded={open}
          className={cn(
            "inline-flex items-center gap-2 rounded-[10px] border bg-card text-foreground transition-colors",
            compact ? "h-9 px-3 text-xs font-medium" : "h-10 px-3 text-sm font-medium",
            open || selectedIds.length > 0
              ? "border-primary"
              : "border-border hover:border-primary",
            disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
          )}
        >
          <Mail size={compact ? 14 : 15} className="text-muted-foreground shrink-0" />
          <span>CC team members (optional)</span>
          {selectedIds.length > 0 && (
            <span className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold tabular-nums">
              {selectedIds.length}
            </span>
          )}
          <ChevronDown
            size={14}
            className={cn(
              "text-muted-foreground shrink-0 transition-transform",
              open && "rotate-180",
            )}
          />
        </button>

        {selectedIds.length > 0 && (
          <div className="inline-flex items-center rounded-[10px] border border-border bg-secondary p-0.5">
            {allowPerEmail && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => !disabled && onChangeMode("each")}
                className={cn(
                  "rounded-[10px] px-2.5 font-medium transition-colors",
                  compact ? "h-7 text-xs" : "h-8 text-xs",
                  effectiveMode === "each"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                  disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
                )}
              >
                Each email
              </button>
            )}
            <button
              type="button"
              disabled={disabled}
              onClick={() => !disabled && onChangeMode("summary")}
              className={cn(
                "rounded-[10px] px-2.5 font-medium transition-colors",
                compact ? "h-7 text-xs" : "h-8 text-xs",
                effectiveMode === "summary"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
                disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
              )}
            >
              Single summary
            </button>
          </div>
        )}
      </div>

      {selectedRecipients.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selectedRecipients.map((r) => (
            <span
              key={r.id}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-secondary px-2.5 py-1 text-xs text-foreground"
            >
              <span className="font-medium break-words">{r.full_name}</span>
              {!disabled && (
                <button
                  type="button"
                  onClick={() => toggle(r.id)}
                  aria-label={`Remove ${r.full_name}`}
                  className="text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                >
                  <X size={12} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {open && (
        <div
          className={cn(
            "absolute z-50 w-80 max-w-[calc(100vw-2rem)] rounded-[10px] border border-border bg-card shadow-lg flex flex-col overflow-hidden",
            dropdownPlacement === "up" ? "bottom-full mb-1.5" : "top-full mt-1.5",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          <div className="p-2 border-b border-border flex items-center gap-2">
            <Search size={14} className="text-muted-foreground shrink-0" />
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search team members..."
              className="sp-bare-input w-full h-8 bg-transparent border-0 ring-0 shadow-none text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-0"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="max-h-60 overflow-y-auto p-1.5 flex flex-col gap-1">
            {isLoading ? (
              <p className="px-2.5 py-3 text-xs text-muted-foreground">Loading...</p>
            ) : filtered.length === 0 ? (
              <p className="px-2.5 py-3 text-xs text-muted-foreground">No matching team members</p>
            ) : (
              filtered.map((r) => {
                const checked = selectedIds.includes(r.id)
                const disabled = !checked && atCap
                const badges = recipientRoleBadges(r)
                return (
                  <button
                    key={r.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => toggle(r.id)}
                    className={cn(
                      "w-full text-left rounded-[10px] px-2.5 py-2 flex items-start gap-2.5 transition-colors",
                      checked
                        ? "bg-secondary text-foreground"
                        : "hover:bg-secondary/70 text-foreground",
                      disabled ? "opacity-40 cursor-not-allowed" : "cursor-pointer",
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border",
                        checked
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card",
                      )}
                    >
                      {checked && <Check size={11} strokeWidth={3} />}
                    </span>
                    <span className="flex flex-col gap-0.5 min-w-0 flex-1">
                      <span className="text-sm font-medium text-foreground break-words">
                        {r.full_name}
                      </span>
                      <span className="text-xs text-muted-foreground break-all">
                        {r.email}
                      </span>
                      {badges.length > 0 && (
                        <span className="flex flex-wrap gap-1 pt-0.5">
                          {badges.map((b) => (
                            <span
                              key={b}
                              className="rounded-[10px] border border-border bg-background px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground"
                            >
                              {b}
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                  </button>
                )
              })
            )}
          </div>

          <div className="px-3 py-2 border-t border-border bg-secondary/40 flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="tabular-nums">
              {selectedIds.length} / {MAX_CC_RECIPIENTS} selected
            </span>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => onChangeIds([])}
                className="font-medium text-foreground hover:text-primary transition-colors cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
