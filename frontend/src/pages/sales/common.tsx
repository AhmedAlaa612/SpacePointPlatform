import { useState, type ReactNode } from "react";
import { Search, X } from "lucide-react";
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
  selectedOfferingIds,
  selectedProductIds,
  onChangeOfferings,
  onChangeProducts,
}: {
  offerings: Array<{ id: string; title: string }>;
  products: Array<{ id: string; title: string }>;
  selectedOfferingIds: string[];
  selectedProductIds: string[];
  onChangeOfferings: (ids: string[]) => void;
  onChangeProducts: (ids: string[]) => void;
}) {
  const [programsOpen, setProgramsOpen] = useState(selectedOfferingIds.length > 0);
  const [productsOpen, setProductsOpen] = useState(selectedProductIds.length > 0);

  const showPrograms = programsOpen || selectedOfferingIds.length > 0;
  const showProducts = productsOpen || selectedProductIds.length > 0;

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
            }}
            className="accent-primary"
          />
          <span>Products</span>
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
