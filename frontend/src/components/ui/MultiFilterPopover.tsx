import { useEffect, useRef, useState } from "react"
import { Check, Search, SlidersHorizontal, X } from "lucide-react"
import { cn } from "@/lib/utils"

export interface FilterOption {
  value: string
  label: string
  sublabel?: string
  count?: number
  /** Count shown on the row when this option is negated (excluded). */
  excludedCount?: number
}

export interface MultiFilterCheckboxGroup {
  type?: "checkbox"
  key: string
  label: string
  options: FilterOption[]
  selected: string[]
  onChange: (next: string[]) => void
  /** Optional excluded (negated) values. Passing `onExcludedChange` enables
   *  an explicit `[ ✓ | ✕ ]` include/exclude toggle per option row. */
  excluded?: string[]
  onExcludedChange?: (next: string[]) => void
  /** When true, only one option may be selected at a time. */
  single?: boolean
  searchPlaceholder?: string
  emptyText?: string
  searchable?: boolean
}

export interface MultiFilterDateRangeGroup {
  type: "date-range"
  key: string
  label: string
  from: string
  to: string
  onChange: (next: { from: string; to: string }) => void
  fromLabel?: string
  toLabel?: string
  description?: string
}

export type MultiFilterGroup = MultiFilterCheckboxGroup | MultiFilterDateRangeGroup

function getGroupCount(group: MultiFilterGroup): number {
  if (group.type === "date-range") {
    return group.from || group.to ? 1 : 0
  }
  return group.selected.length + (group.excluded?.length ?? 0)
}

/** Two-pane split filter popover on desktop, bottom sheet modal on mobile.
 *  Supports conditional groups (simply pass only visible groups), multi-select
 *  with Select all / Clear, single-select groups, and date-range groups. */
export function MultiFilterPopover({
  groups,
  onClearAll,
  matchMode = "all",
  onMatchModeChange,
  label = "Filters",
  align = "left",
  className,
  panelClassName,
  footerHint = "Select any combination",
}: {
  groups: MultiFilterGroup[]
  onClearAll: () => void
  /** Optional global AND/OR match mode toggle shown in the popover footer (default "all"). */
  matchMode?: "all" | "any"
  onMatchModeChange?: (mode: "all" | "any") => void
  label?: string
  align?: "left" | "right"
  className?: string
  panelClassName?: string
  footerHint?: string
}) {
  const [open, setOpen] = useState(false)
  const [activeKey, setActiveKey] = useState(groups[0]?.key ?? "")
  const [query, setQuery] = useState("")
  const rootRef = useRef<HTMLDivElement>(null)

  const activeGroup = groups.find((g) => g.key === activeKey) ?? groups[0]

  useEffect(() => {
    if (activeGroup && activeGroup.key !== activeKey) {
      setActiveKey(activeGroup.key)
      setQuery("")
    }
  }, [activeGroup, activeKey])

  useEffect(() => {
    if (!open) return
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
      document.removeEventListener("mousedown", onDocClick)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  const totalCount = groups.reduce((acc, g) => acc + getGroupCount(g), 0)

  const isCheckbox = activeGroup && activeGroup.type !== "date-range"
  const q = query.trim().toLowerCase()
  const filteredOpts = isCheckbox
    ? q
      ? activeGroup.options.filter(
          (o) =>
            o.label.toLowerCase().includes(q) ||
            (o.sublabel?.toLowerCase().includes(q) ?? false),
        )
      : activeGroup.options
    : []

  const toggleOption = (group: MultiFilterCheckboxGroup, value: string) => {
    if (group.single) {
      group.onChange(group.selected.includes(value) ? [] : [value])
      return
    }
    const exists = group.selected.includes(value)
    if (!exists && group.excluded?.includes(value)) {
      group.onExcludedChange?.(group.excluded.filter((x) => x !== value))
    }
    group.onChange(
      exists ? group.selected.filter((x) => x !== value) : [...group.selected, value],
    )
  }

  const toggleExcludedOption = (group: MultiFilterCheckboxGroup, value: string) => {
    if (group.single || !group.onExcludedChange) return
    const excluded = group.excluded ?? []
    const exists = excluded.includes(value)
    if (!exists && group.selected.includes(value)) {
      group.onChange(group.selected.filter((x) => x !== value))
    }
    group.onExcludedChange(
      exists ? excluded.filter((x) => x !== value) : [...excluded, value],
    )
  }

  const handleSelectAllVisible = (group: MultiFilterCheckboxGroup) => {
    if (group.single) return
    const visibleValues = filteredOpts.map((o) => o.value)
    if (group.excluded?.length && group.onExcludedChange) {
      const visibleSet = new Set(visibleValues)
      group.onExcludedChange(group.excluded.filter((x) => !visibleSet.has(x)))
    }
    const next = Array.from(new Set([...group.selected, ...visibleValues]))
    group.onChange(next)
  }

  const handleClearGroup = (group: MultiFilterGroup) => {
    if (group.type === "date-range") {
      group.onChange({ from: "", to: "" })
    } else {
      group.onChange([])
      if (group.excluded?.length) {
        group.onExcludedChange?.([])
      }
    }
  }

  const allVisibleSelected =
    isCheckbox &&
    !activeGroup.single &&
    filteredOpts.length > 0 &&
    filteredOpts.every((o) => activeGroup.selected.includes(o.value))

  const showSearch = isCheckbox && activeGroup.searchable !== false

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "h-9 px-3 rounded-[10px] border bg-card text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors",
          open || totalCount > 0
            ? "border-primary text-primary"
            : "border-border text-foreground hover:border-primary/70",
        )}
      >
        <SlidersHorizontal size={13} />
        <span>{label}</span>
        {totalCount > 0 && <span className="tabular-nums">({totalCount})</span>}
      </button>

      {open && activeGroup && (
        <>
          {/* Mobile backdrop */}
          <div
            className="fixed inset-0 z-40 bg-black/60 sm:hidden"
            onClick={() => {
              setOpen(false)
              setQuery("")
            }}
          />

          {/* Popover (desktop) / Bottom Sheet (mobile) */}
          <div
            className={cn(
              "fixed inset-x-3 bottom-3 max-h-[80dvh] z-50 sm:absolute sm:inset-auto sm:top-full sm:mt-1.5 sm:w-[500px] sm:max-h-none rounded-[10px] border border-border bg-card shadow-xl flex flex-col sm:flex-row overflow-hidden",
              align === "right" ? "sm:right-0" : "sm:left-0",
              panelClassName,
            )}
          >
            {/* Mobile header + horizontal category tabs */}
            <div className="flex sm:hidden flex-col border-b border-border shrink-0">
              <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-border">
                <span className="text-sm font-bold text-foreground">{label}</span>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false)
                    setQuery("")
                  }}
                  aria-label="Close filters"
                  className="h-7 w-7 inline-flex items-center justify-center rounded-[10px] border border-border text-muted-foreground cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
              <div className="flex items-center gap-1 px-2.5 py-2 overflow-x-auto no-scrollbar">
                {groups.map((g) => {
                  const count = getGroupCount(g)
                  return (
                    <button
                      key={g.key}
                      type="button"
                      onClick={() => {
                        setActiveKey(g.key)
                        setQuery("")
                      }}
                      className={cn(
                        "h-8 px-3 rounded-[10px] text-xs font-semibold shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer",
                        g.key === activeGroup.key
                          ? "bg-secondary text-primary"
                          : "text-muted-foreground",
                      )}
                    >
                      <span>{g.label}</span>
                      {count > 0 && (
                        <span className="tabular-nums">({count})</span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Desktop left category pane */}
            <div className="hidden sm:flex flex-col w-40 shrink-0 border-r border-border p-1.5 gap-0.5 max-h-[340px] overflow-y-auto">
              {groups.map((g) => {
                const incCount = g.type === "date-range" ? getGroupCount(g) : g.selected.length
                const excCount = g.type === "date-range" ? 0 : (g.excluded?.length ?? 0)
                return (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => {
                      setActiveKey(g.key)
                      setQuery("")
                    }}
                    className={cn(
                      "w-full text-left px-2.5 py-2 rounded-[8px] text-xs font-medium flex items-center justify-between gap-2 cursor-pointer transition-colors",
                      g.key === activeGroup.key
                        ? "bg-secondary text-primary font-semibold"
                        : "text-foreground hover:bg-secondary/60",
                    )}
                  >
                    <span className="truncate">{g.label}</span>
                    {(incCount > 0 || excCount > 0) && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold tabular-nums shrink-0">
                        {incCount > 0 && (
                          <span className="text-primary">{excCount > 0 ? `+${incCount}` : incCount}</span>
                        )}
                        {excCount > 0 && (
                          <span className="text-rose-500">-{excCount}</span>
                        )}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>

            {/* Right pane */}
            <div className="flex-1 flex flex-col min-w-0 min-h-0">
              {isCheckbox ? (
                <>
                  {showSearch && (
                    <div className="p-2 border-b border-border shrink-0">
                      <div className="flex items-center gap-2 h-8 px-2.5 rounded-[10px] border border-border bg-background focus-within:border-primary transition-colors">
                        <Search size={13} className="text-muted-foreground shrink-0" />
                        <input
                          type="text"
                          autoFocus
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                          placeholder={
                            activeGroup.searchPlaceholder ??
                            `Search ${activeGroup.label.toLowerCase()}...`
                          }
                          className="sp-bare-input flex-1 min-w-0 text-xs text-foreground placeholder:text-muted-foreground"
                        />
                        {query && (
                          <button
                            type="button"
                            onClick={() => setQuery("")}
                            aria-label="Clear search"
                            className="text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                          >
                            <X size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Per-group Select all / Clear bar */}
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-border/60 text-[11px] shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                      {!activeGroup.single ? (
                        <button
                          type="button"
                          onClick={() => handleSelectAllVisible(activeGroup)}
                          disabled={filteredOpts.length === 0 || allVisibleSelected}
                          className="font-semibold text-primary hover:underline disabled:opacity-40 disabled:no-underline disabled:cursor-default cursor-pointer"
                        >
                          {q ? `Select matching (${filteredOpts.length})` : "Select all"}
                        </button>
                      ) : (
                        <span className="text-muted-foreground">Choose one</span>
                      )}
                    </div>
                    {(activeGroup.selected.length > 0 || (activeGroup.excluded?.length ?? 0) > 0) && (
                      <button
                        type="button"
                        onClick={() => handleClearGroup(activeGroup)}
                        className="font-semibold text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                      >
                        Clear selection
                      </button>
                    )}
                  </div>

                  <div className="flex-1 overflow-y-auto p-1.5 flex flex-col gap-0.5 max-h-60 sm:max-h-56">
                    {filteredOpts.length === 0 ? (
                      <div className="px-2.5 py-5 text-xs text-muted-foreground text-center">
                        {activeGroup.emptyText ?? "No matches"}
                      </div>
                    ) : (
                      filteredOpts.map((opt) => {
                        const checked = activeGroup.selected.includes(opt.value)
                        const excluded = activeGroup.excluded?.includes(opt.value) ?? false
                        const negatable = !activeGroup.single && Boolean(activeGroup.onExcludedChange)

                        if (negatable) {
                          return (
                            <div
                              key={opt.value}
                              className="flex items-start justify-between gap-2 px-2 py-1.5 rounded-[8px] text-xs hover:bg-secondary/60 transition-colors"
                            >
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                <div className="inline-flex rounded-md border border-border overflow-hidden shrink-0 mt-0.5">
                                  <button
                                    type="button"
                                    title="Include"
                                    aria-label={`Include ${opt.label}`}
                                    aria-pressed={checked}
                                    onClick={() => toggleOption(activeGroup, opt.value)}
                                    className={cn(
                                      "w-6 h-5 px-0 inline-flex items-center justify-center cursor-pointer transition-colors focus:outline-none",
                                      checked
                                        ? "bg-primary text-primary-foreground"
                                        : "text-muted-foreground hover:text-foreground hover:bg-secondary",
                                    )}
                                  >
                                    <Check size={11} strokeWidth={3} />
                                  </button>
                                  <span className="w-px bg-border" />
                                  <button
                                    type="button"
                                    title="Exclude (NOT)"
                                    aria-label={`Exclude ${opt.label}`}
                                    aria-pressed={excluded}
                                    onClick={() => toggleExcludedOption(activeGroup, opt.value)}
                                    className={cn(
                                      "w-6 h-5 px-0 inline-flex items-center justify-center cursor-pointer transition-colors focus:outline-none",
                                      excluded
                                        ? "bg-rose-600 text-white"
                                        : "text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 hover:bg-secondary",
                                    )}
                                  >
                                    <X size={11} strokeWidth={3} />
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => toggleOption(activeGroup, opt.value)}
                                  className="flex flex-col min-w-0 text-left cursor-pointer"
                                >
                                  <span
                                    className={cn(
                                      "whitespace-normal break-words leading-snug",
                                      checked
                                        ? "font-semibold text-foreground"
                                        : excluded
                                          ? "font-semibold text-rose-600 dark:text-rose-400"
                                          : "text-foreground",
                                    )}
                                  >
                                    {excluded ? `NOT ${opt.label}` : opt.label}
                                  </span>
                                  {opt.sublabel && (
                                    <span className="text-[11px] text-muted-foreground font-normal leading-snug">
                                      {opt.sublabel}
                                    </span>
                                  )}
                                </button>
                              </div>
                              {(() => {
                                const displayCount =
                                  excluded && typeof opt.excludedCount === "number"
                                    ? opt.excludedCount
                                    : opt.count
                                if (typeof displayCount !== "number") return null
                                return (
                                  <span
                                    className={cn(
                                      "text-[11px] tabular-nums shrink-0 mt-0.5",
                                      excluded
                                        ? "text-rose-600 dark:text-rose-400 font-semibold"
                                        : "text-muted-foreground",
                                    )}
                                  >
                                    {displayCount}
                                  </span>
                                )
                              })()}
                            </div>
                          )
                        }

                        return (
                          <label
                            key={opt.value}
                            onClick={
                              activeGroup.single
                                ? (e) => {
                                    e.preventDefault()
                                    toggleOption(activeGroup, opt.value)
                                  }
                                : undefined
                            }
                            className={cn(
                              "flex items-start justify-between gap-2 px-2.5 py-2 rounded-[8px] text-xs hover:bg-secondary cursor-pointer transition-colors",
                              activeGroup.single && checked && "bg-secondary/70",
                            )}
                          >
                            <span className="flex items-start gap-2.5 min-w-0 flex-1">
                              {activeGroup.single ? (
                                <span
                                  className={cn(
                                    "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                                    checked
                                      ? "border-primary bg-primary text-primary-foreground"
                                      : "border-border",
                                  )}
                                >
                                  {checked && <Check size={10} strokeWidth={3} />}
                                </span>
                              ) : (
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleOption(activeGroup, opt.value)}
                                  className="accent-primary shrink-0 mt-0.5"
                                />
                              )}
                              <span className="flex flex-col min-w-0">
                                <span
                                  className={cn(
                                    "whitespace-normal break-words leading-snug",
                                    checked
                                      ? "font-semibold text-foreground"
                                      : "text-foreground",
                                  )}
                                >
                                  {opt.label}
                                </span>
                                {opt.sublabel && (
                                  <span className="text-[11px] text-muted-foreground font-normal leading-snug">
                                    {opt.sublabel}
                                  </span>
                                )}
                              </span>
                            </span>
                            {typeof opt.count === "number" && (
                              <span className="text-[11px] text-muted-foreground tabular-nums shrink-0 mt-0.5">
                                {opt.count}
                              </span>
                            )}
                          </label>
                        )
                      })
                    )}
                  </div>
                </>
              ) : (
                <div className="flex-1 flex flex-col p-3.5 gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      {activeGroup.label}
                    </span>
                    {(activeGroup.from || activeGroup.to) && (
                      <button
                        type="button"
                        onClick={() => handleClearGroup(activeGroup)}
                        className="text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        Clear selection
                      </button>
                    )}
                  </div>
                  {activeGroup.description && (
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      {activeGroup.description}
                    </p>
                  )}
                  <div className="flex flex-col gap-2.5">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        {activeGroup.fromLabel ?? "From"}
                      </span>
                      <input
                        type="date"
                        value={activeGroup.from}
                        max={activeGroup.to || undefined}
                        onChange={(e) =>
                          activeGroup.onChange({
                            from: e.target.value,
                            to: activeGroup.to,
                          })
                        }
                        className="h-9 px-2.5 rounded-[10px] border border-border bg-background text-xs text-foreground focus:outline-none focus:border-primary"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        {activeGroup.toLabel ?? "To"}
                      </span>
                      <input
                        type="date"
                        value={activeGroup.to}
                        min={activeGroup.from || undefined}
                        onChange={(e) =>
                          activeGroup.onChange({
                            from: activeGroup.from,
                            to: e.target.value,
                          })
                        }
                        className="h-9 px-2.5 rounded-[10px] border border-border bg-background text-xs text-foreground focus:outline-none focus:border-primary"
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-t border-border text-xs shrink-0">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="text-muted-foreground tabular-nums">
                    {totalCount > 0 ? `${totalCount} selected` : footerHint}
                  </span>
                  {onMatchModeChange && (
                    <div className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                      <span>Match:</span>
                      <div className="inline-flex rounded-md border border-border overflow-hidden">
                        {(["all", "any"] as const).map((mode) => {
                          const active = matchMode === mode
                          return (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => onMatchModeChange(mode)}
                              className={cn(
                                "px-1.5 py-0.5 font-semibold cursor-pointer transition-colors",
                                active
                                  ? "bg-primary text-primary-foreground"
                                  : "text-muted-foreground hover:text-foreground hover:bg-secondary",
                              )}
                            >
                              {mode === "all" ? "All" : "Any"}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2.5">
                  {totalCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onClearAll()
                        setQuery("")
                      }}
                      className="text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      Clear all
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false)
                      setQuery("")
                    }}
                    className="sm:hidden h-7 px-3 rounded-[8px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
