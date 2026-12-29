import { useEffect, useMemo, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Check, ChevronDown, Plus, Search, X } from "lucide-react"
import { fetchPublicAffiliationsApi, listAdminAffiliationsApi, type AffiliationOption } from "@/api/affiliations"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { cn } from "@/lib/utils"

interface AffiliationSelectProps {
  /** Currently selected affiliation display name (used in form input mode). */
  value: string
  /** Called with the display name when the user picks an existing affiliation or adds a custom one. */
  onChange: (name: string, option?: AffiliationOption | null) => void
  /** Optional filter-mode ID selection (e.g. admin Users tab). */
  selectedId?: string
  /** Optional callback for ID-based selection in filter mode. */
  onSelectOption?: (option: AffiliationOption | null) => void
  /** Role scope for counts in the dropdown (e.g. `"intern"`). */
  roleScope?: string
  /** Optional kind hint (e.g. `"university"` or `"school"`). */
  kind?: string
  /** Allow the user to type a brand-new affiliation if it's not listed. */
  allowCreate?: boolean
  /** Show user counts beside each option (useful for admin filters). */
  showCounts?: boolean
  /** Placeholder text when empty. */
  placeholder?: string
  /** HTML required attribute (rendered via hidden input validation in forms). */
  required?: boolean
  className?: string
  buttonClassName?: string
  id?: string
}

/**
 * Searchable affiliation combobox backed by `GET /public/affiliations`.
 * Decoupled from partner `organizations` — lets applicants/students pick a
 * known university/school/company or choose "Can't find it? Add «...»" to type
 * a new one inline without polluting partner organization records.
 */
export function AffiliationSelect({
  value,
  onChange,
  selectedId,
  onSelectOption,
  roleScope,
  kind,
  allowCreate = true,
  showCounts = false,
  placeholder = "Select university / organization…",
  required = false,
  className,
  buttonClassName,
  id,
}: AffiliationSelectProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [customMode, setCustomMode] = useState(false)
  const debouncedQuery = useDebouncedValue(query, 180)
  const containerRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const useAdminEndpoint = showCounts || Boolean(roleScope)
  const { data: options = [], isFetching } = useQuery({
    queryKey: [
      useAdminEndpoint ? "admin-affiliations" : "public-affiliations",
      debouncedQuery,
      kind ?? "",
      roleScope ?? "",
    ],
    queryFn: () =>
      useAdminEndpoint
        ? listAdminAffiliationsApi({
            q: debouncedQuery.trim() || undefined,
            kind,
            role: roleScope,
            limit: 100,
          })
        : fetchPublicAffiliationsApi({
            q: debouncedQuery.trim() || undefined,
            kind,
            limit: 60,
          }),
    enabled: open,
    staleTime: 30_000,
  })

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 20)
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onOutside)
    document.addEventListener("keydown", onKey)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("mousedown", onOutside)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  const trimmedQuery = query.trim()
  const hasExactMatch = useMemo(() => {
    if (!trimmedQuery) return true
    const qNorm = trimmedQuery.toLowerCase()
    return options.some(
      (opt) =>
        opt.name.toLowerCase() === qNorm ||
        (opt.aliases ?? []).some((a) => a.toLowerCase() === qNorm),
    )
  }, [options, trimmedQuery])

  if (customMode) {
    return (
      <div className={cn("flex items-center gap-2", className)}>
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => {
            onChange(e.target.value, null)
            onSelectOption?.(null)
          }}
          placeholder="Type your university / organization name…"
          required={required}
          autoFocus
          className={cn("input w-full flex-1", buttonClassName)}
        />
        <button
          type="button"
          onClick={() => {
            setCustomMode(false)
            setQuery("")
            setOpen(true)
          }}
          className="h-9 px-2.5 shrink-0 rounded-lg border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition-colors whitespace-nowrap"
        >
          Search list
        </button>
      </div>
    )
  }

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      {/* Native validity hook when used inside forms with `required` */}
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
          value={value}
          onChange={() => {}}
          required
        />
      )}
      <button
        id={id}
        type="button"
        data-open={open ? "true" : "false"}
        title={value || undefined}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "sp-select-trigger w-full min-h-10 px-3 py-2 flex items-center justify-between gap-2 text-left text-sm leading-5 cursor-pointer transition-colors",
          !value && "text-muted-foreground",
          buttonClassName,
        )}
      >
        <span className="flex-1 min-w-0 whitespace-normal break-words leading-snug">{value || placeholder}</span>
        <span className="flex items-center gap-1 shrink-0">
          {value && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Clear affiliation"
              onClick={(e) => {
                e.stopPropagation()
                onChange("", null)
                onSelectOption?.(null)
                setQuery("")
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation()
                  onChange("", null)
                  onSelectOption?.(null)
                  setQuery("")
                }
              }}
              className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </span>
          )}
          <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
        </span>
      </button>

      {open && (
        <div className="absolute left-0 z-50 mt-1.5 rounded-xl border border-border bg-popover text-popover-foreground shadow-xl overflow-hidden min-w-full sm:w-[420px] max-w-[90vw]">
          <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border bg-background/40">
            <Search className="size-3.5 text-muted-foreground shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search university, school, or org…"
              className="sp-bare-input w-full text-xs text-foreground placeholder:text-muted-foreground"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div className="max-h-56 overflow-y-auto p-1">
            {!allowCreate && (
              <button
                type="button"
                onClick={() => {
                  onChange("", null)
                  onSelectOption?.(null)
                  setOpen(false)
                  setQuery("")
                }}
                className={cn(
                  "w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs text-left transition-colors hover:bg-muted",
                  !value && !selectedId && "bg-primary/10 text-primary font-medium",
                )}
              >
                <span>All affiliations</span>
                {!value && !selectedId && <Check className="size-3.5 shrink-0" />}
              </button>
            )}

            {isFetching && options.length === 0 ? (
              <p className="px-3 py-4 text-xs text-center text-muted-foreground">Searching…</p>
            ) : options.length === 0 ? (
              <p className="px-3 py-3 text-xs text-center text-muted-foreground">
                No matching affiliations found.
              </p>
            ) : (
              options.map((opt) => {
                const isSelected = selectedId
                  ? selectedId === opt.id
                  : value.trim().toLowerCase() === opt.name.toLowerCase()
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onChange(opt.name, opt)
                      onSelectOption?.(opt)
                      setOpen(false)
                      setQuery("")
                    }}
                    className={cn(
                      "w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs text-left transition-colors hover:bg-muted",
                      isSelected && "bg-primary/10 text-primary font-medium",
                    )}
                  >
                    <span className="flex-1 min-w-0 whitespace-normal break-words leading-snug">{opt.name}</span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {showCounts && (
                        <span className="text-[10px] tabular-nums px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">
                          {opt.user_count}
                        </span>
                      )}
                      {isSelected && <Check className="size-3.5 shrink-0" />}
                    </span>
                  </button>
                )
              })
            )}

            {allowCreate && (!hasExactMatch || options.length === 0) && (
              <button
                type="button"
                onClick={() => {
                  if (trimmedQuery) {
                    onChange(trimmedQuery, null)
                  }
                  onSelectOption?.(null)
                  setOpen(false)
                  setCustomMode(true)
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 mt-1 rounded-lg text-xs text-left text-primary bg-primary/5 hover:bg-primary/10 transition-colors border border-dashed border-primary/30"
              >
                <Plus className="size-3.5 shrink-0" />
                <span className="truncate">
                  {trimmedQuery
                    ? `Can't find it? Add "${trimmedQuery}"`
                    : "Can't find your organization? Add it"}
                </span>
              </button>
            )}

            {allowCreate && hasExactMatch && options.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  setCustomMode(true)
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 mt-1 rounded-lg text-[11px] text-left text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <Plus className="size-3 shrink-0" />
                <span>Can&apos;t find your organization? Add it</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
