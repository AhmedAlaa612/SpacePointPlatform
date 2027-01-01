import { useEffect, useMemo, useRef, useState } from "react"
import { Popover as PopoverPrimitive } from "radix-ui"
import { Check, ChevronDown, Search, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { usePortalContainer } from "@/lib/portalContainer"

export interface SearchableSelectOption {
  value: string
  label: string
  sublabel?: string
  keywords?: string
  disabled?: boolean
}

export function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = "Select...",
  searchPlaceholder = "Search...",
  emptyText = "No matching options",
  disabled = false,
  className,
  popoverClassName,
  ariaLabel,
  title,
  id,
  size = "md",
  align = "start",
}: {
  value: string
  onChange: (value: string) => void
  options: readonly SearchableSelectOption[]
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  disabled?: boolean
  className?: string
  popoverClassName?: string
  ariaLabel?: string
  title?: string
  id?: string
  size?: "xs" | "sm" | "md"
  align?: "start" | "center" | "end"
}) {
  const portalContainer = usePortalContainer()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [activeIndex, setActiveIndex] = useState(0)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const selected = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter((opt) => {
      return (
        opt.label.toLowerCase().includes(q)
        || (opt.sublabel && opt.sublabel.toLowerCase().includes(q))
        || (opt.keywords && opt.keywords.toLowerCase().includes(q))
      )
    })
  }, [options, query])

  useEffect(() => {
    if (!open) {
      setQuery("")
      return
    }
    const selIdx = filtered.findIndex((o) => o.value === value && !o.disabled)
    setActiveIndex(selIdx >= 0 ? selIdx : 0)
    const timer = window.setTimeout(() => searchRef.current?.focus(), 0)
    return () => window.clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return
    const firstEnabled = filtered.findIndex((o) => !o.disabled)
    setActiveIndex(firstEnabled >= 0 ? firstEnabled : 0)
  }, [query, filtered.length, open])

  const selectOption = (opt: SearchableSelectOption) => {
    if (opt.disabled) return
    onChange(opt.value)
    setOpen(false)
    setQuery("")
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault()
      if (filtered.length === 0) return
      let next = activeIndex
      for (let step = 0; step < filtered.length; step++) {
        next = (next + 1) % filtered.length
        if (!filtered[next].disabled) {
          setActiveIndex(next)
          break
        }
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      if (filtered.length === 0) return
      let prev = activeIndex
      for (let step = 0; step < filtered.length; step++) {
        prev = (prev - 1 + filtered.length) % filtered.length
        if (!filtered[prev].disabled) {
          setActiveIndex(prev)
          break
        }
      }
    } else if (e.key === "Enter") {
      e.preventDefault()
      const candidate = filtered[activeIndex]
      if (candidate && !candidate.disabled) {
        selectOption(candidate)
      }
    }
  }

  const sizeCls =
    size === "xs"
      ? "min-h-7 px-2 py-1 text-xs"
      : size === "sm"
        ? "min-h-9 px-3 py-1.5 text-sm"
        : "min-h-10 px-3 py-2 text-sm"

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={(next) => !disabled && setOpen(next)}>
      <PopoverPrimitive.Trigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={ariaLabel}
          title={title}
          className={cn(
            "inline-flex items-center justify-between gap-2 rounded-[10px] border border-border bg-card text-left text-foreground transition-colors focus:outline-none focus:border-primary",
            sizeCls,
            open && "border-primary",
            disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer hover:border-primary/70",
            className,
          )}
        >
          <span
            className={cn(
              "break-words leading-snug",
              !selected && "text-muted-foreground",
            )}
          >
            {selected ? selected.label : placeholder}
          </span>
          <ChevronDown
            size={size === "xs" ? 12 : 14}
            className={cn(
              "shrink-0 text-muted-foreground transition-transform",
              open && "rotate-180",
            )}
          />
        </button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal container={portalContainer ?? undefined}>
        <PopoverPrimitive.Content
          align={align}
          sideOffset={4}
          collisionPadding={12}
          onOpenAutoFocus={(e) => e.preventDefault()}
          className={cn(
            "z-[100] min-w-[max(14rem,var(--radix-popover-trigger-width))] max-w-[min(24rem,calc(100vw-2rem))] rounded-[10px] border border-border bg-card text-card-foreground shadow-xl outline-none flex flex-col overflow-hidden",
            popoverClassName,
          )}
        >
          <div className="p-2 border-b border-border flex items-center gap-2">
            <Search size={14} className="text-muted-foreground shrink-0" />
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={searchPlaceholder}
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

          <div
            ref={listRef}
            role="listbox"
            aria-label={ariaLabel}
            className="max-h-60 overflow-y-auto p-1.5 flex flex-col gap-0.5"
          >
            {filtered.length === 0 ? (
              <p className="px-2.5 py-3 text-xs text-muted-foreground">{emptyText}</p>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = opt.value === value
                const isActive = idx === activeIndex
                return (
                  <button
                    key={opt.value || "__empty__"}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => selectOption(opt)}
                    className={cn(
                      "w-full text-left rounded-[10px] px-2.5 py-2 flex items-start justify-between gap-2 transition-colors",
                      isSelected
                        ? "bg-primary/15 text-foreground font-medium"
                        : isActive
                          ? "bg-secondary text-foreground"
                          : "hover:bg-secondary/70 text-foreground",
                      opt.disabled ? "opacity-40 cursor-not-allowed" : "cursor-pointer",
                    )}
                  >
                    <span className="flex flex-col gap-0.5 min-w-0 flex-1">
                      <span className="text-sm break-words leading-snug">{opt.label}</span>
                      {opt.sublabel && (
                        <span className="text-xs text-muted-foreground break-words">
                          {opt.sublabel}
                        </span>
                      )}
                    </span>
                    {isSelected && (
                      <Check size={14} className="shrink-0 text-primary mt-0.5" />
                    )}
                  </button>
                )
              })
            )}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}
