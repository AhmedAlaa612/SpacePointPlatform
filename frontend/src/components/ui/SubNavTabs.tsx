/** Canonical Preply-style underline sub-page navigation bar.
 * Single horizontal scrollable row with a subtle bottom track and a crisp
 * primary underline under the active tab. */
export interface SubNavTabItem<T extends string = string> {
  key: T
  label: string
}

export function SubNavTabs<T extends string>({
  tabs,
  active,
  onChange,
  className = "",
}: {
  tabs: readonly SubNavTabItem<T>[]
  active: T
  onChange: (key: T) => void
  className?: string
}) {
  return (
    <div
      className={`flex items-center gap-6 border-b border-border overflow-x-auto shrink-0 ${className}`.trim()}
      role="tablist"
    >
      {tabs.map((st) => {
        const isActive = active === st.key
        return (
          <button
            key={st.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(st.key)}
            className={`pb-3 pt-1 text-sm font-medium border-b-2 -mb-px transition-colors shrink-0 whitespace-nowrap cursor-pointer bg-transparent ${
              isActive
                ? "border-primary text-foreground font-semibold"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {st.label}
          </button>
        )
      })}
    </div>
  )
}
