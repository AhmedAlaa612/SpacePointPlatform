import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { listNebulaIconsApi } from "@/api/nebula";
import {
  buildIconDataUrl,
  loadBuiltinIconPacks,
  type BuiltinIconItem,
} from "@/features/nebula/iconUtils";
import type { NebulaIcon } from "@/types/nebula";

export interface PickedIconPayload {
  name: string;
  svg?: string;
  src?: string;
  colorable: boolean;
  width?: number;
  height?: number;
  iconId?: string;
  iconName?: string;
}

interface IconPickerModalProps {
  open: boolean;
  onClose: () => void;
  onPick: (icon: PickedIconPayload) => void;
  isOrgUser?: boolean;
}

type UnifiedIcon = {
  key: string;
  name: string;
  category: string;
  tags: string;
  group: "sp_db" | "org_db" | "sp_pack" | "lib_pack";
  svg?: string;
  url?: string;
  colorable: boolean;
  width: number;
  height: number;
  iconId?: string;
};

export function IconPickerModal({
  open,
  onClose,
  onPick,
  isOrgUser = false,
}: IconPickerModalProps) {
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<"all" | "spacepoint" | "org" | "library">("all");
  const [category, setCategory] = useState<string>("all");
  const [packs, setPacks] = useState<BuiltinIconItem[]>([]);
  const [loadingPacks, setLoadingPacks] = useState(false);

  const dbIconsQuery = useQuery({
    queryKey: ["nebula-icons"],
    queryFn: listNebulaIconsApi,
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoadingPacks(true);
    loadBuiltinIconPacks()
      .then((res) => {
        if (active) setPacks(res);
      })
      .finally(() => {
        if (active) setLoadingPacks(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  const allIcons = useMemo<UnifiedIcon[]>(() => {
    const out: UnifiedIcon[] = [];
    for (const ic of (dbIconsQuery.data ?? []) as NebulaIcon[]) {
      out.push({
        key: `db:${ic.id}`,
        name: ic.name,
        category: ic.category || "Custom",
        tags: (ic.tags ?? []).join(" ").toLowerCase(),
        group: ic.scope === "organization" ? "org_db" : "sp_db",
        svg: ic.svg_content || undefined,
        url: ic.url || undefined,
        colorable: ic.colorable,
        width: 160,
        height: 160,
        iconId: ic.id,
      });
    }
    for (const p of packs) {
      out.push({
        key: p.id,
        name: p.name,
        category: p.category,
        tags: p.tags,
        group: p.source === "spacepoint_pack" ? "sp_pack" : "lib_pack",
        svg: p.svg,
        colorable: p.colorable,
        width: p.width,
        height: p.height,
      });
    }
    return out;
  }, [dbIconsQuery.data, packs]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const ic of allIcons) {
      if (tab === "spacepoint" && ic.group !== "sp_db" && ic.group !== "sp_pack") continue;
      if (tab === "org" && ic.group !== "org_db") continue;
      if (tab === "library" && ic.group !== "lib_pack") continue;
      set.add(ic.category);
    }
    return Array.from(set).sort();
  }, [allIcons, tab]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allIcons.filter((ic) => {
      if (tab === "spacepoint" && ic.group !== "sp_db" && ic.group !== "sp_pack") return false;
      if (tab === "org" && ic.group !== "org_db") return false;
      if (tab === "library" && ic.group !== "lib_pack") return false;
      if (category !== "all" && ic.category !== category) return false;
      if (!q) return true;
      return (
        ic.name.toLowerCase().includes(q) ||
        ic.category.toLowerCase().includes(q) ||
        ic.tags.includes(q)
      );
    });
  }, [allIcons, tab, category, search]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[85vh] flex flex-col rounded-[10px] bg-card border border-border overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-border flex items-center justify-between gap-3 shrink-0">
          <h2 className="text-base font-semibold">Add Icon</h2>
          <button type="button" onClick={onClose} aria-label="Close icon picker">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-border space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-muted-foreground pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search rover, satellite, rocket, atom, math..."
                className="w-full h-9 pl-9 pr-3 text-xs rounded-[10px] border border-border bg-background"
                autoFocus
              />
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ["all", "All"],
                  ["spacepoint", "SpacePoint"],
                  ...(isOrgUser ? ([["org", "Brand Kit"]] as const) : []),
                  ["library", "Library"],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setTab(k);
                    setCategory("all");
                  }}
                  className={`h-8 px-2.5 rounded-[10px] text-xs font-medium border ${
                    tab === k
                      ? "bg-affair text-white border-affair"
                      : "bg-background text-muted-foreground border-border hover:text-foreground"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {categories.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setCategory("all")}
                className={`px-2.5 py-1 rounded-[10px] text-[11px] font-medium shrink-0 border ${
                  category === "all"
                    ? "bg-secondary text-foreground border-foreground/40"
                    : "bg-background text-muted-foreground border-border"
                }`}
              >
                All categories
              </button>
              {categories.slice(0, 14).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-2.5 py-1 rounded-[10px] text-[11px] font-medium shrink-0 border ${
                    category === cat
                      ? "bg-secondary text-foreground border-foreground/40"
                      : "bg-background text-muted-foreground border-border"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {loadingPacks && filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-muted-foreground">Loading icons...</div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-muted-foreground">
              No icons match your search. Upload custom SVG or PNG icons in Brand Kit.
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2.5">
              {filtered.slice(0, 240).map((ic) => {
                const preview = ic.svg
                  ? buildIconDataUrl(ic.svg, "#FFFFFF", ic.colorable)
                  : ic.url || "";
                return (
                  <button
                    key={ic.key}
                    type="button"
                    onClick={() => {
                      onPick({
                        name: ic.name,
                        svg: ic.svg,
                        src: ic.url,
                        colorable: ic.colorable,
                        width: ic.width,
                        height: ic.height,
                        iconId: ic.iconId,
                        iconName: ic.name,
                      });
                      onClose();
                    }}
                    className="p-2.5 rounded-[10px] border border-border bg-secondary/50 hover:border-foreground/60 flex flex-col items-center gap-1.5 text-center transition-colors"
                    title={`${ic.name} (${ic.category})`}
                  >
                    <div className="w-12 h-12 rounded-[8px] bg-[#1A0F26] flex items-center justify-center p-1.5">
                      {preview && (
                        <img
                          src={preview}
                          alt={ic.name}
                          className="w-full h-full object-contain"
                          loading="lazy"
                        />
                      )}
                    </div>
                    <span className="text-[10px] leading-tight text-foreground break-words w-full">
                      {ic.name}
                    </span>
                    {ic.group === "org_db" && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-primary/15 text-primary border border-primary/30 font-medium">
                        Org
                      </span>
                    )}
                    {ic.group === "sp_db" && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-background text-foreground border border-border font-medium">
                        SpacePoint
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          {filtered.length > 240 && (
            <p className="mt-4 text-center text-xs text-muted-foreground">
              Showing first 240 of {filtered.length} icons. Narrow your search to see more.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
