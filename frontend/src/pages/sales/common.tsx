import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type SalesBadgeTone = "neutral" | "purple" | "solid" | "green" | "rose";

export function SalesBadge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: SalesBadgeTone;
  className?: string;
}) {
  const styles: Record<SalesBadgeTone, string> = {
    neutral: "border-border bg-transparent text-foreground",
    purple: "border-primary/70 bg-transparent text-primary",
    solid: "border-primary bg-primary text-primary-foreground",
    green: "border-green-600/50 bg-transparent text-green-700 dark:text-green-400",
    rose: "border-rose-600/50 bg-transparent text-rose-700 dark:text-rose-400",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[10px] border-[3px] text-xs font-bold tabular-nums whitespace-nowrap",
        styles[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function outcomeTone(outcome?: string | null): SalesBadgeTone {
  if (outcome === "won") return "green";
  if (outcome === "lost" || outcome === "rejected" || outcome === "expired") return "rose";
  if (outcome === "handed_off") return "purple";
  return "neutral";
}

export function poolStatusTone(status: string): SalesBadgeTone {
  if (status === "closed_won") return "green";
  if (status === "closed_lost" || status === "rejected") return "rose";
  if (status === "assigned" || status === "pending_approval") return "purple";
  return "neutral";
}

export function formatAed(value: number): string {
  return `AED ${Math.round(value || 0).toLocaleString("en-US")}`;
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso.slice(0, 10);
  }
}


function SearchableChecklist({
  title,
  placeholder,
  emptyLabel,
  items,
  selectedIds,
  onChange,
}: {
  title: string;
  placeholder: string;
  emptyLabel: string;
  items: Array<{ id: string; title: string }>;
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const filtered = q ? items.filter((i) => i.title.toLowerCase().includes(q)) : items;
  const selectedItems = items.filter((i) => selectedIds.includes(i.id));

  return (
    <div className="flex flex-col gap-2 rounded-[10px] border border-border bg-background/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </span>
        <span className="text-[11px] text-muted-foreground tabular-nums">
          {selectedIds.length} selected
        </span>
      </div>

      {selectedItems.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selectedItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange(selectedIds.filter((id) => id !== item.id))}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] border border-snuff dark:border-affair bg-transparent text-xs font-semibold text-affair dark:text-primary cursor-pointer hover:opacity-80"
            >
              <span>{item.title}</span>
              <X size={11} />
            </button>
          ))}
        </div>
      )}

      <div className="relative">
        <Search
          size={13}
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          className="h-8 w-full pl-8 pr-3 rounded-[10px] border border-border bg-card text-xs text-foreground placeholder:text-muted-foreground"
        />
      </div>

      {items.length === 0 ? (
        <span className="text-xs text-muted-foreground py-1">{emptyLabel}</span>
      ) : filtered.length === 0 ? (
        <span className="text-xs text-muted-foreground py-1">No matches for &ldquo;{query}&rdquo;</span>
      ) : (
        <div className="max-h-44 overflow-y-auto rounded-[10px] border border-border bg-card divide-y divide-border/50">
          {filtered.map((item) => {
            const checked = selectedIds.includes(item.id);
            return (
              <label
                key={item.id}
                className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-secondary/50 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) =>
                    onChange(
                      e.target.checked
                        ? [...selectedIds, item.id]
                        : selectedIds.filter((id) => id !== item.id),
                    )
                  }
                  className="accent-primary shrink-0"
                />
                <span className={checked ? "font-semibold text-foreground" : "text-foreground/90"}>
                  {item.title}
                </span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function LeadOfferingsPicker({
  offerings,
  products,
  selectedLeadTypes,
  selectedOfferingIds,
  selectedProductIds,
  onChangeLeadTypes,
  onChangeOfferings,
  onChangeProducts,
}: {
  offerings: Array<{ id: string; title: string }>;
  products: Array<{ id: string; title: string }>;
  selectedLeadTypes?: Array<"programs" | "products" | "partnerships">;
  selectedOfferingIds: string[];
  selectedProductIds: string[];
  onChangeLeadTypes?: (types: Array<"programs" | "products" | "partnerships">) => void;
  onChangeOfferings: (ids: string[]) => void;
  onChangeProducts: (ids: string[]) => void;
}) {
  const [programsOpen, setProgramsOpen] = useState(selectedOfferingIds.length > 0);
  const [productsOpen, setProductsOpen] = useState(selectedProductIds.length > 0);
  const [localPartnerships, setLocalPartnerships] = useState(false);

  const hasProgramsType = selectedLeadTypes?.includes("programs") ?? false;
  const hasProductsType = selectedLeadTypes?.includes("products") ?? false;
  const hasPartnershipsType = selectedLeadTypes
    ? selectedLeadTypes.includes("partnerships")
    : localPartnerships;

  const showPrograms = programsOpen || hasProgramsType || selectedOfferingIds.length > 0;
  const showProducts = productsOpen || hasProductsType || selectedProductIds.length > 0;

  const toggleType = (
    key: "programs" | "products" | "partnerships",
    checked: boolean,
  ) => {
    if (!onChangeLeadTypes) return;
    const next = new Set(selectedLeadTypes ?? []);
    if (checked) next.add(key);
    else next.delete(key);
    if (selectedOfferingIds.length > 0 && key !== "programs") next.add("programs");
    if (selectedProductIds.length > 0 && key !== "products") next.add("products");
    onChangeLeadTypes(
      (["programs", "products", "partnerships"] as const).filter((k) => next.has(k)),
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-5 flex-wrap">
        <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
          <input
            type="checkbox"
            checked={showPrograms}
            onChange={(e) => {
              setProgramsOpen(e.target.checked);
              if (!e.target.checked) onChangeOfferings([]);
              toggleType("programs", e.target.checked);
            }}
            className="accent-primary"
          />
          <span>Programs</span>
        </label>

        <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
          <input
            type="checkbox"
            checked={showProducts}
            onChange={(e) => {
              setProductsOpen(e.target.checked);
              if (!e.target.checked) onChangeProducts([]);
              toggleType("products", e.target.checked);
            }}
            className="accent-primary"
          />
          <span>Products</span>
        </label>

        <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
          <input
            type="checkbox"
            checked={hasPartnershipsType}
            onChange={(e) => {
              if (onChangeLeadTypes) {
                toggleType("partnerships", e.target.checked);
              } else {
                setLocalPartnerships(e.target.checked);
              }
            }}
            className="accent-primary"
          />
          <span>Partnerships</span>
        </label>
      </div>

      {showPrograms && (
        <SearchableChecklist
          title="Select Programs"
          placeholder="Search programs..."
          emptyLabel="No sales programs enabled."
          items={offerings}
          selectedIds={selectedOfferingIds}
          onChange={onChangeOfferings}
        />
      )}

      {showProducts && (
        <SearchableChecklist
          title="Select Products"
          placeholder="Search products..."
          emptyLabel="No shop products enabled for sales."
          items={products}
          selectedIds={selectedProductIds}
          onChange={onChangeProducts}
        />
      )}
    </div>
  );
}

export function LeadCategoryBadges({
  offeringIds,
  productIds,
  offMap,
  prodMap,
}: {
  offeringIds: string[];
  productIds?: string[];
  offMap: Map<string, { title: string }>;
  prodMap: Map<string, { title: string }>;
}) {
  const programTitles = offeringIds
    .map((oid) => offMap.get(oid)?.title)
    .filter((t): t is string => Boolean(t));
  const productTitles = (productIds ?? [])
    .map((pid) => prodMap.get(pid)?.title)
    .filter((t): t is string => Boolean(t));

  if (programTitles.length === 0 && productTitles.length === 0) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }

  return (
    <div className="flex flex-col gap-1.5">
      {programTitles.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <SalesBadge tone="purple">Programs</SalesBadge>
          <span className="text-xs font-medium text-foreground">
            {programTitles.join(", ")}
          </span>
        </div>
      )}
      {productTitles.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <SalesBadge tone="green">Products</SalesBadge>
          <span className="text-xs font-medium text-foreground">
            {productTitles.join(", ")}
          </span>
        </div>
      )}
    </div>
  );
}

export interface SearchableOption {
  value: string;
  label: string;
  sublabel?: string;
}

export function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = "Select...",
  searchPlaceholder = "Search...",
  emptyText = "No matches",
  allowClear = false,
  disabled = false,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SearchableOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  allowClear?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  const selected = options.find((o) => o.value === value);
  const q = query.trim().toLowerCase();
  const filtered = q
    ? options.filter(
        (o) =>
          o.label.toLowerCase().includes(q) ||
          (o.sublabel?.toLowerCase().includes(q) ?? false),
      )
    : options;

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className="h-9 w-full px-3 rounded-[10px] border border-border bg-card text-foreground text-xs font-medium inline-flex items-center justify-between gap-2 hover:border-primary/70 cursor-pointer disabled:opacity-50"
      >
        <span className={selected ? "text-foreground text-left" : "text-muted-foreground text-left"}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown size={13} className="text-muted-foreground shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-1 z-50 w-full min-w-[200px] rounded-[10px] border border-border bg-card p-1.5 flex flex-col gap-1.5">
          <div className="relative">
            <Search
              size={12}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="h-8 w-full pl-7 pr-2.5 rounded-[10px] border border-border bg-background text-xs text-foreground placeholder:text-muted-foreground"
            />
          </div>
          <div className="max-h-52 overflow-y-auto flex flex-col gap-0.5">
            {allowClear && (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                  setQuery("");
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-[10px] text-xs text-muted-foreground hover:bg-secondary cursor-pointer"
              >
                {placeholder}
              </button>
            )}
            {filtered.length === 0 ? (
              <div className="px-2.5 py-2 text-xs text-muted-foreground">{emptyText}</div>
            ) : (
              filtered.map((opt) => {
                const isSel = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                      setQuery("");
                    }}
                    className={cn(
                      "w-full text-left px-2.5 py-1.5 rounded-[10px] text-xs flex items-center justify-between gap-2 hover:bg-secondary cursor-pointer",
                      isSel ? "text-primary font-semibold" : "text-foreground",
                    )}
                  >
                    <span className="flex flex-col">
                      <span>{opt.label}</span>
                      {opt.sublabel && (
                        <span className="text-[11px] text-muted-foreground font-normal">
                          {opt.sublabel}
                        </span>
                      )}
                    </span>
                    {isSel && <Check size={12} className="shrink-0 text-primary" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** The only chip component used on lead cards/rows — strictly unfilled rounded-[10px]. */
export function LeadLabelChips({
  labels,
  onRemove,
}: {
  labels?: string[];
  onRemove?: (label: string) => void;
}) {
  if (!labels || labels.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {labels.map((lbl) => (
        <span
          key={lbl}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] border border-primary/50 bg-transparent text-[11px] font-semibold text-foreground"
        >
          <span>{lbl}</span>
          {onRemove && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemove(lbl);
              }}
              aria-label={`Remove ${lbl}`}
              className="text-muted-foreground hover:text-rose-500 cursor-pointer"
            >
              <X size={10} />
            </button>
          )}
        </span>
      ))}
    </div>
  );
}

export function LeadLabelsPicker({
  value,
  presets = [],
  onChange,
}: {
  value: string[];
  presets?: string[];
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const lowerSet = new Set(value.map((v) => v.toLowerCase()));

  const addLabel = (raw: string) => {
    const clean = raw.trim().slice(0, 48);
    if (!clean || lowerSet.has(clean.toLowerCase())) return;
    onChange([...value, clean]);
    setDraft("");
  };

  const remainingPresets = presets.filter((p) => !lowerSet.has(p.toLowerCase()));

  return (
    <div className="flex flex-col gap-2">
      <LeadLabelChips
        labels={value}
        onRemove={(lbl) => onChange(value.filter((x) => x !== lbl))}
      />
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addLabel(draft);
            }
          }}
          placeholder="Add custom label..."
          className="h-9 flex-1 px-3 rounded-[10px] border border-border bg-background text-xs text-foreground placeholder:text-muted-foreground"
        />
        <button
          type="button"
          onClick={() => addLabel(draft)}
          className="h-9 px-3 rounded-[10px] border border-border bg-card hover:border-primary text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
        >
          <Plus size={12} />
          <span>Add</span>
        </button>
      </div>
      {remainingPresets.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {remainingPresets.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => addLabel(p)}
              className="px-2 py-0.5 rounded-[10px] border border-border bg-transparent hover:border-primary text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
            >
              + {p}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export interface MultiFilterGroup {
  key: string;
  label: string;
  options: SearchableOption[];
  selected: string[];
  onChange: (next: string[]) => void;
}

/** Two-pane split multi-filter popover on desktop, bottom sheet modal on mobile. */
export function MultiFilterPopover({
  groups,
  onClearAll,
}: {
  groups: MultiFilterGroup[];
  onClearAll: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [activeKey, setActiveKey] = useState(groups[0]?.key ?? "");
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const totalCount = groups.reduce((acc, g) => acc + g.selected.length, 0);
  const activeGroup = groups.find((g) => g.key === activeKey) ?? groups[0];
  const q = query.trim().toLowerCase();
  const filteredOpts = activeGroup
    ? q
      ? activeGroup.options.filter(
          (o) =>
            o.label.toLowerCase().includes(q) ||
            (o.sublabel?.toLowerCase().includes(q) ?? false),
        )
      : activeGroup.options
    : [];

  const toggleOption = (group: MultiFilterGroup, value: string) => {
    const exists = group.selected.includes(value);
    group.onChange(
      exists ? group.selected.filter((x) => x !== value) : [...group.selected, value],
    );
  };

  return (
    <div ref={rootRef} className="relative">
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
        <span>Filters</span>
        {totalCount > 0 && <span className="tabular-nums">({totalCount})</span>}
      </button>

      {open && activeGroup && (
        <>
          {/* Mobile backdrop */}
          <div
            className="fixed inset-0 z-40 bg-black/60 sm:hidden"
            onClick={() => {
              setOpen(false);
              setQuery("");
            }}
          />

          {/* Popover (desktop) / Bottom Sheet (mobile) */}
          <div className="fixed inset-x-3 bottom-3 max-h-[80dvh] z-50 sm:absolute sm:inset-auto sm:left-0 sm:top-full sm:mt-1.5 sm:w-[460px] sm:max-h-none rounded-[10px] border border-border bg-card flex flex-col sm:flex-row overflow-hidden">
            {/* Mobile header + horizontal category tabs */}
            <div className="flex sm:hidden flex-col border-b border-border shrink-0">
              <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-border">
                <span className="text-sm font-bold text-foreground">Filters</span>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setQuery("");
                  }}
                  aria-label="Close filters"
                  className="h-7 w-7 inline-flex items-center justify-center rounded-[10px] border border-border text-muted-foreground cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
              <div className="flex items-center gap-1 px-2.5 py-2 overflow-x-auto no-scrollbar">
                {groups.map((g) => (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => {
                      setActiveKey(g.key);
                      setQuery("");
                    }}
                    className={cn(
                      "h-8 px-3 rounded-[10px] text-xs font-semibold shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer",
                      g.key === activeGroup.key
                        ? "bg-secondary text-primary"
                        : "text-muted-foreground",
                    )}
                  >
                    <span>{g.label}</span>
                    {g.selected.length > 0 && (
                      <span className="tabular-nums">({g.selected.length})</span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Desktop left category pane */}
            <div className="hidden sm:flex flex-col w-40 shrink-0 border-r border-border p-1.5 gap-0.5">
              {groups.map((g) => (
                <button
                  key={g.key}
                  type="button"
                  onClick={() => {
                    setActiveKey(g.key);
                    setQuery("");
                  }}
                  className={cn(
                    "w-full text-left px-2.5 py-2 rounded-[8px] text-xs font-medium flex items-center justify-between gap-2 cursor-pointer transition-colors",
                    g.key === activeGroup.key
                      ? "bg-secondary text-primary font-semibold"
                      : "text-foreground hover:bg-secondary/60",
                  )}
                >
                  <span>{g.label}</span>
                  {g.selected.length > 0 && (
                    <span className="text-[11px] font-bold text-primary tabular-nums">
                      {g.selected.length}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* Right pane: search + checklist + footer */}
            <div className="flex-1 flex flex-col min-w-0 min-h-0">
              <div className="p-2 border-b border-border shrink-0">
                <div className="relative">
                  <Search
                    size={12}
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                  <input
                    type="text"
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={`Search ${activeGroup.label.toLowerCase()}...`}
                    className="h-8 w-full pl-7 pr-2.5 rounded-[10px] border border-border bg-background text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-1.5 flex flex-col gap-0.5 max-h-60 sm:max-h-56">
                {filteredOpts.length === 0 ? (
                  <div className="px-2.5 py-4 text-xs text-muted-foreground text-center">
                    No matches
                  </div>
                ) : (
                  filteredOpts.map((opt) => {
                    const checked = activeGroup.selected.includes(opt.value);
                    return (
                      <label
                        key={opt.value}
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-[8px] text-xs hover:bg-secondary cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleOption(activeGroup, opt.value)}
                          className="accent-primary shrink-0"
                        />
                        <span className="flex flex-col min-w-0">
                          <span className={checked ? "font-semibold text-foreground" : "text-foreground"}>
                            {opt.label}
                          </span>
                          {opt.sublabel && (
                            <span className="text-[11px] text-muted-foreground font-normal">
                              {opt.sublabel}
                            </span>
                          )}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>

              <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-border text-xs shrink-0">
                <span className="text-muted-foreground tabular-nums">
                  {totalCount > 0 ? `${totalCount} selected` : "Select any combination"}
                </span>
                <div className="flex items-center gap-2">
                  {totalCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onClearAll();
                        setQuery("");
                      }}
                      className="text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      Clear all
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      setQuery("");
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
  );
}
