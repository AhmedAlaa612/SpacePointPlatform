import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image as ImageIcon, Palette, Pencil, Shapes, Trash2, Upload, X } from "lucide-react";
import {
  clearNebulaThemeBgApi,
  createNebulaBrandKitApi,
  createNebulaThemeApi,
  deleteNebulaBrandKitApi,
  deleteNebulaIconApi,
  deleteNebulaThemeApi,
  getNebulaBrandKitContextApi,
  listNebulaBrandKitsApi,
  listNebulaIconsApi,
  listNebulaThemesApi,
  updateNebulaBrandKitApi,
  updateNebulaThemeApi,
  uploadNebulaBrandKitLogoApi,
  uploadNebulaIconApi,
  uploadNebulaThemeBgApi,
} from "@/api/nebula";
import { buildIconDataUrl } from "@/features/nebula/iconUtils";
import { useToast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/utils";
import type { NebulaBrandKit, NebulaIcon, NebulaTheme } from "@/types/nebula";

interface BrandKitModalProps {
  open: boolean;
  onClose: () => void;
  scopeLabel?: string;
  initialTab?: "brands" | "themes" | "icons";
}

function ScopePill({ scope }: { scope?: "spacepoint" | "organization" }) {
  if (scope === "organization") {
    return (
      <span className="px-2 py-0.5 text-[11px] font-medium rounded-[10px] border border-primary/40 bg-primary/15 text-primary">
        Organization
      </span>
    );
  }
  return (
    <span className="px-2 py-0.5 text-[11px] font-medium rounded-[10px] border border-border bg-secondary text-muted-foreground">
      SpacePoint
    </span>
  );
}

export function BrandKitModal({
  open,
  onClose,
  scopeLabel,
  initialTab = "brands",
}: BrandKitModalProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState<"brands" | "themes" | "icons">(initialTab);

  const ctxQuery = useQuery({
    queryKey: ["nebula-brand-kit-context"],
    queryFn: getNebulaBrandKitContextApi,
    enabled: open,
  });

  // Brand Logo form
  const resolvedScopeLabel = ctxQuery.data?.organization_name || scopeLabel || "SpacePoint";
  const [editingKitId, setEditingKitId] = useState<string | null>(null);
  const [editingKitLogoUrl, setEditingKitLogoUrl] = useState<string | null>(null);
  const [editingKitTokens, setEditingKitTokens] = useState<Record<string, string | number | boolean>>({});
  const [kitName, setKitName] = useState("");
  const [kitDefault, setKitDefault] = useState(false);
  const [kitLogoFile, setKitLogoFile] = useState<File | null>(null);
  const [kitLogoSize, setKitLogoSize] = useState(42);
  const [kitLogoColor, setKitLogoColor] = useState<"original" | "white" | "black">("original");
  const [kitFilePreviewUrl, setKitFilePreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!kitLogoFile) {
      setKitFilePreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(kitLogoFile);
    setKitFilePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [kitLogoFile]);

  // Theme form
  const [editingThemeId, setEditingThemeId] = useState<string | null>(null);
  const [editingThemeBgUrl, setEditingThemeBgUrl] = useState<string | null>(null);
  const [themeName, setThemeName] = useState("");
  const [themeBg, setThemeBg] = useState("#231134");
  const [themePanel, setThemePanel] = useState("#2D203C");
  const [themeInk, setThemeInk] = useState("#FFFFFF");
  const [themeMuted, setThemeMuted] = useState("#D6C7E1");
  const [themeAccent, setThemeAccent] = useState("#A880FF");
  const [themeCta, setThemeCta] = useState("#653F84");
  const [themeBorder, setThemeBorder] = useState("#653F84");
  const [themeBgFile, setThemeBgFile] = useState<File | null>(null);
  const [themeDefault, setThemeDefault] = useState(false);

  // Icon upload form
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [iconName, setIconName] = useState("");
  const [iconTags, setIconTags] = useState("");
  const [iconColorable, setIconColorable] = useState(true);

  const brandsQuery = useQuery({
    queryKey: ["nebula-brand-kits"],
    queryFn: listNebulaBrandKitsApi,
    enabled: open,
  });
  const themesQuery = useQuery({
    queryKey: ["nebula-themes"],
    queryFn: listNebulaThemesApi,
    enabled: open,
  });
  const iconsQuery = useQuery({
    queryKey: ["nebula-icons"],
    queryFn: listNebulaIconsApi,
    enabled: open,
  });

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ["nebula-brand-kits"] });
    qc.invalidateQueries({ queryKey: ["nebula-themes"] });
    qc.invalidateQueries({ queryKey: ["nebula-icons"] });
  };

  const resetKitForm = () => {
    setEditingKitId(null);
    setEditingKitLogoUrl(null);
    setEditingKitTokens({});
    setKitName("");
    setKitDefault(false);
    setKitLogoFile(null);
    setKitLogoSize(42);
    setKitLogoColor("original");
  };

  const createKitMut = useMutation({
    mutationFn: async () => {
      const name =
        kitName.trim() ||
        (kitLogoFile ? kitLogoFile.name.replace(/\.[^.]+$/, "") : "");
      if (!name) throw new Error("Enter a logo name or choose a file.");
      const tokens: Record<string, string | number> = {
        ...(editingKitId ? (editingKitTokens as Record<string, string | number>) : {}),
        logo_size: kitLogoSize,
        logo_color: kitLogoColor,
      };
      const saved = editingKitId
        ? await updateNebulaBrandKitApi(editingKitId, {
            name,
            is_default: kitDefault,
            tokens_json: tokens,
          })
        : await createNebulaBrandKitApi({
            name,
            is_default: kitDefault,
            tokens_json: tokens,
          });
      if (kitLogoFile) {
        await uploadNebulaBrandKitLogoApi(saved.id, kitLogoFile);
      }
      return saved;
    },
    onSuccess: () => {
      const wasEdit = Boolean(editingKitId);
      resetKitForm();
      invalidateAll();
      toast.success(wasEdit ? "Brand logo updated" : "Brand logo saved");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const resetThemeForm = () => {
    setEditingThemeId(null);
    setEditingThemeBgUrl(null);
    setThemeName("");
    setThemeBg("#231134");
    setThemePanel("#2D203C");
    setThemeInk("#FFFFFF");
    setThemeMuted("#D6C7E1");
    setThemeAccent("#A880FF");
    setThemeCta("#653F84");
    setThemeBorder("#653F84");
    setThemeBgFile(null);
    setThemeDefault(false);
  };

  const createThemeMut = useMutation({
    mutationFn: async () => {
      const tokens = {
        bg: themeBg,
        panel: themePanel,
        deep: themePanel,
        ink: themeInk,
        muted: themeMuted,
        accent: themeAccent,
        cta: themeCta,
        border: themeBorder,
      };
      const saved = editingThemeId
        ? await updateNebulaThemeApi(editingThemeId, {
            name: themeName.trim(),
            is_default: themeDefault,
            tokens_json: tokens,
          })
        : await createNebulaThemeApi({
            name: themeName.trim(),
            category: "Custom",
            is_default: themeDefault,
            tokens_json: tokens,
          });
      if (themeBgFile) {
        await uploadNebulaThemeBgApi(saved.id, themeBgFile);
      }
      return saved;
    },
    onSuccess: () => {
      const wasEdit = Boolean(editingThemeId);
      resetThemeForm();
      invalidateAll();
      toast.success(wasEdit ? "Slide theme updated" : "Slide theme saved");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const uploadIconMut = useMutation({
    mutationFn: async () => {
      if (!iconFile) throw new Error("Choose an SVG or PNG file first.");
      return uploadNebulaIconApi({
        file: iconFile,
        name: iconName.trim() || iconFile.name.replace(/\.[^.]+$/, ""),
        category: "Custom",
        tags: iconTags,
        colorable: iconFile.name.toLowerCase().endsWith(".svg") ? iconColorable : false,
      });
    },
    onSuccess: () => {
      setIconFile(null);
      setIconName("");
      setIconTags("");
      invalidateAll();
      toast.success("Icon uploaded");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (!open) return null;

  const kits = (brandsQuery.data ?? []).filter((k) => !Boolean(k.tokens_json?.builtin_sp));
  const themes = themesQuery.data ?? [];
  const icons = iconsQuery.data ?? [];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-[10px] bg-card border border-border overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <Palette className="w-4 h-4 text-primary" />
            <h2 className="text-base font-semibold">Brand Kit</h2>
            <span className="px-2 py-0.5 text-[11px] font-medium rounded-[10px] border border-border bg-secondary text-muted-foreground">
              {resolvedScopeLabel}
            </span>
          </div>
          <button type="button" onClick={onClose} aria-label="Close Brand Kit">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 border-b border-border flex items-center gap-1 shrink-0">
          {(
            [
              ["brands", "Brands & Logos", Palette],
              ["themes", "Slide Themes", ImageIcon],
              ["icons", "Icons", Shapes],
            ] as const
          ).map(([k, label, Icon]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-t-[10px] border-b-2 transition-colors ${
                tab === k
                  ? "border-primary text-foreground bg-secondary/40"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {/* ── Brands & Logos Tab ── */}
          {tab === "brands" && (
            <>
              <div className="space-y-2.5">
                {kits.length === 0 ? (
                  <p className="text-muted-foreground py-4 text-center">
                    No custom brand logos yet. Add one below to use across your slides.
                  </p>
                ) : (
                  kits.map((kit: NebulaBrandKit) => {
                    const logoSize = Math.max(16, Math.min(160, Number(kit.tokens_json?.logo_size) || 42));
                    const logoColor = String(kit.tokens_json?.logo_color || "original");
                    const isBuiltinSp = Boolean(kit.tokens_json?.builtin_sp);
                    const logoFilter =
                      logoColor === "white"
                        ? "brightness(0) invert(1)"
                        : logoColor === "black"
                          ? "brightness(0)"
                          : undefined;
                    return (
                      <div
                        key={kit.id}
                        className="p-3.5 rounded-[10px] border border-border bg-background space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            {kit.logo_url ? (
                              <div
                                className="min-w-[84px] min-h-[56px] px-3 py-2 rounded-[8px] border border-border flex items-center justify-center"
                                style={{ backgroundColor: logoColor === "black" ? "#F5F5F7" : "#231134" }}
                              >
                                <img
                                  src={kit.logo_url}
                                  alt={kit.name}
                                  className="w-auto max-w-[220px] object-contain"
                                  style={{
                                    height: `${Math.max(16, Math.min(96, Math.round(logoSize * 0.65)))}px`,
                                    filter: logoFilter,
                                  }}
                                />
                              </div>
                            ) : (
                              <div
                                className="w-10 h-10 rounded-[10px] border border-border"
                                style={{ backgroundColor: String(kit.tokens_json?.bg || "#231134") }}
                              />
                            )}
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-foreground">{kit.name}</span>
                                <ScopePill scope={kit.scope} />
                                {isBuiltinSp && (
                                  <span className="px-1.5 py-0.5 text-[10px] font-medium rounded-[6px] border border-border bg-secondary text-muted-foreground">
                                    Built-in
                                  </span>
                                )}
                                {kit.is_default && (
                                  <span className="text-[11px] text-green-600 font-medium">Default</span>
                                )}
                              </div>
                              <div className="text-[11px] text-muted-foreground">
                                {logoSize}px · {logoColor === "white" ? "White" : logoColor === "black" ? "Black" : "Original"}
                              </div>
                            </div>
                          </div>
                          {kit.can_manage !== false && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingKitId(kit.id);
                                  setEditingKitLogoUrl(kit.logo_url || null);
                                  setEditingKitTokens(kit.tokens_json || {});
                                  setKitName(kit.name);
                                  setKitDefault(Boolean(kit.is_default));
                                  setKitLogoFile(null);
                                  setKitLogoSize(logoSize);
                                  setKitLogoColor(
                                    logoColor === "white" || logoColor === "black"
                                      ? logoColor
                                      : "original",
                                  );
                                }}
                                className="h-8 px-2.5 inline-flex items-center gap-1 rounded-[10px] border border-border bg-card text-foreground hover:border-foreground/50"
                                aria-label={`Edit ${kit.name}`}
                              >
                                <Pencil className="w-3.5 h-3.5" /> Edit
                              </button>
                              {!isBuiltinSp && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await deleteNebulaBrandKitApi(kit.id);
                                      if (editingKitId === kit.id) resetKitForm();
                                      invalidateAll();
                                      toast.success("Brand logo deleted");
                                    } catch (err) {
                                      toast.error(getErrorMessage(err));
                                    }
                                  }}
                                  className="h-8 px-2 rounded-[10px] border border-border text-rose-500 hover:border-rose-500"
                                  aria-label={`Delete ${kit.name}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="pt-4 border-t border-border space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold uppercase tracking-wider text-muted-foreground">
                    {editingKitId ? "Edit Brand Logo" : "Add Brand Logo"}
                  </h3>
                  {editingKitId && (
                    <button
                      type="button"
                      onClick={resetKitForm}
                      className="text-xs text-muted-foreground hover:text-foreground"
                    >
                      Cancel edit
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={kitName}
                    onChange={(e) => setKitName(e.target.value)}
                    placeholder="Logo name"
                    className="h-10 px-3 rounded-[10px] border border-border bg-background"
                  />
                  <label className="h-10 px-3 inline-flex items-center justify-center gap-2 rounded-[10px] border border-border bg-background cursor-pointer hover:border-foreground/50">
                    <Upload className="w-3.5 h-3.5 shrink-0" />
                    <span className="break-words">
                      {kitLogoFile
                        ? kitLogoFile.name
                        : editingKitId
                          ? "Replace logo (optional)"
                          : "Upload logo (transparent PNG or SVG)"}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        setKitLogoFile(f);
                        if (f && !kitName.trim()) {
                          setKitName(f.name.replace(/\.[^.]+$/, ""));
                        }
                      }}
                    />
                  </label>
                </div>

                {(kitFilePreviewUrl || editingKitLogoUrl) && (
                  <div
                    className="min-h-[84px] p-4 rounded-[10px] border border-border flex items-center justify-center"
                    style={{ backgroundColor: kitLogoColor === "black" ? "#F5F5F7" : "#231134" }}
                  >
                    <img
                      src={kitFilePreviewUrl || editingKitLogoUrl || ""}
                      alt={kitName || "Logo preview"}
                      className="w-auto max-w-[320px] object-contain"
                      style={{
                        height: `${Math.max(16, Math.min(120, Math.round(kitLogoSize * 0.7)))}px`,
                        filter:
                          kitLogoColor === "white"
                            ? "brightness(0) invert(1)"
                            : kitLogoColor === "black"
                              ? "brightness(0)"
                              : undefined,
                      }}
                    />
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-2">
                      <span className="text-muted-foreground">Logo size</span>
                      <input
                        type="range"
                        min={20}
                        max={140}
                        step={2}
                        value={kitLogoSize}
                        onChange={(e) => setKitLogoSize(Number(e.target.value))}
                        className="w-28 accent-primary"
                      />
                      <span className="font-mono tabular-nums text-muted-foreground w-10">
                        {kitLogoSize}px
                      </span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <span className="text-muted-foreground">Logo color</span>
                      {(
                        [
                          ["original", "Original"],
                          ["white", "White"],
                          ["black", "Black"],
                        ] as const
                      ).map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setKitLogoColor(val)}
                          className={`h-7 px-2.5 rounded-[8px] border text-[11px] font-medium ${
                            kitLogoColor === val
                              ? "bg-affair text-white border-affair"
                              : "bg-card text-muted-foreground border-border hover:text-foreground"
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    White/Black tinting requires a transparent PNG or SVG logo. Solid-background images are tinted as a full box.
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={kitDefault} onChange={(e) => setKitDefault(e.target.checked)} className="accent-primary" />
                    <span>Set as default logo</span>
                  </label>
                  <button
                    type="button"
                    disabled={(!kitName.trim() && !kitLogoFile) || createKitMut.isPending}
                    onClick={() => createKitMut.mutate()}
                    className="h-9 px-4 rounded-[10px] bg-affair text-white font-semibold disabled:opacity-40"
                  >
                    {createKitMut.isPending
                      ? "Saving..."
                      : editingKitId
                        ? "Update Logo"
                        : "Save Logo"}
                  </button>
                </div>
              </div>
            </>
          )}

          {/* ── Slide Themes Tab ── */}
          {tab === "themes" && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {themes.length === 0 ? (
                  <p className="sm:col-span-2 text-muted-foreground py-4 text-center">
                    No custom slide themes yet. Built-in themes are always available inside the editor.
                  </p>
                ) : (
                  themes.map((th: NebulaTheme) => {
                    const bg = th.tokens_json?.bg || "#231134";
                    const ink = th.tokens_json?.ink || "#FFFFFF";
                    const accent = th.tokens_json?.accent || "#A880FF";
                    const panel = th.tokens_json?.panel || "#2D203C";
                    return (
                      <div key={th.id} className="rounded-[10px] border border-border bg-background overflow-hidden">
                        <div
                          className="h-24 p-3 flex flex-col justify-between relative"
                          style={{
                            backgroundColor: bg,
                            backgroundImage: th.bg_image_url ? `url(${th.bg_image_url})` : undefined,
                            backgroundSize: "cover",
                            backgroundPosition: "center",
                          }}
                        >
                          <span
                            className="self-start px-2 py-0.5 text-[10px] font-bold rounded-[6px]"
                            style={{ backgroundColor: th.tokens_json?.cta || accent, color: "#FFFFFF" }}
                          >
                            BADGE
                          </span>
                          <div className="flex items-end justify-between gap-2">
                            <span className="text-sm font-bold" style={{ color: ink }}>
                              Slide Title
                            </span>
                            <span className="w-10 h-6 rounded-[6px]" style={{ backgroundColor: panel, border: `1px solid ${th.tokens_json?.border || accent}` }} />
                          </div>
                        </div>
                        <div className="p-2.5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-semibold text-foreground">{th.name}</span>
                            <ScopePill scope={th.scope} />
                          </div>
                          {th.can_manage && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingThemeId(th.id);
                                  setEditingThemeBgUrl(th.bg_image_url || null);
                                  setThemeName(th.name);
                                  setThemeBg(th.tokens_json?.bg || "#231134");
                                  setThemePanel(th.tokens_json?.panel || "#2D203C");
                                  setThemeInk(th.tokens_json?.ink || "#FFFFFF");
                                  setThemeMuted(th.tokens_json?.muted || "#D6C7E1");
                                  setThemeAccent(th.tokens_json?.accent || "#A880FF");
                                  setThemeCta(th.tokens_json?.cta || "#653F84");
                                  setThemeBorder(th.tokens_json?.border || "#653F84");
                                  setThemeDefault(Boolean(th.is_default));
                                  setThemeBgFile(null);
                                }}
                                className="h-7 px-2 inline-flex items-center gap-1 rounded-[8px] border border-border bg-card text-foreground hover:border-foreground/50"
                                aria-label={`Edit ${th.name}`}
                              >
                                <Pencil className="w-3 h-3" /> Edit
                              </button>
                              <label className="h-7 px-2 inline-flex items-center rounded-[8px] border border-border bg-card cursor-pointer hover:border-foreground/50">
                                BG
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  className="hidden"
                                  onChange={async (e) => {
                                    const f = e.target.files?.[0];
                                    if (!f) return;
                                    try {
                                      await uploadNebulaThemeBgApi(th.id, f);
                                      invalidateAll();
                                      toast.success("Theme background updated");
                                    } catch (err) {
                                      toast.error(getErrorMessage(err));
                                    }
                                  }}
                                />
                              </label>
                              {th.bg_image_url && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await clearNebulaThemeBgApi(th.id);
                                      invalidateAll();
                                      toast.success("Background cleared");
                                    } catch (err) {
                                      toast.error(getErrorMessage(err));
                                    }
                                  }}
                                  className="h-7 px-2 rounded-[8px] border border-border bg-card text-muted-foreground hover:text-foreground"
                                >
                                  Clear
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await deleteNebulaThemeApi(th.id);
                                    invalidateAll();
                                    toast.success("Theme deleted");
                                  } catch (err) {
                                    toast.error(getErrorMessage(err));
                                  }
                                }}
                                className="h-7 px-1.5 rounded-[8px] border border-border text-rose-500 hover:border-rose-500"
                                aria-label={`Delete ${th.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="pt-4 border-t border-border space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold uppercase tracking-wider text-muted-foreground">
                    {editingThemeId ? "Edit Slide Theme" : "Add Slide Theme"}
                  </h3>
                  {editingThemeId && (
                    <button
                      type="button"
                      onClick={resetThemeForm}
                      className="text-xs text-muted-foreground hover:text-foreground"
                    >
                      Cancel edit
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-2.5">
                    <input
                      type="text"
                      value={themeName}
                      onChange={(e) => setThemeName(e.target.value)}
                      placeholder="Theme name (e.g. SpacePoint Dark 2027)"
                      className="w-full h-9 px-3 rounded-[10px] border border-border bg-background"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          ["Background", themeBg, setThemeBg],
                          ["Card", themePanel, setThemePanel],
                          ["Text", themeInk, setThemeInk],
                          ["Muted", themeMuted, setThemeMuted],
                          ["Accent", themeAccent, setThemeAccent],
                          ["Primary", themeCta, setThemeCta],
                          ["Border", themeBorder, setThemeBorder],
                        ] as const
                      ).map(([lbl, val, setter]) => (
                        <label key={lbl} className="flex items-center justify-between gap-2 px-2.5 h-8 rounded-[10px] border border-border bg-background">
                          <span className="text-muted-foreground">{lbl}</span>
                          <input type="color" value={val} onChange={(e) => setter(e.target.value)} className="w-7 h-5 bg-transparent cursor-pointer" />
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    <div
                      className="h-36 p-4 rounded-[10px] border border-border flex flex-col justify-between"
                      style={{
                        backgroundColor: themeBg,
                        backgroundImage: editingThemeBgUrl && !themeBgFile ? `url(${editingThemeBgUrl})` : undefined,
                        backgroundSize: "cover",
                        backgroundPosition: "center",
                        borderColor: themeBorder,
                      }}
                    >
                      <span
                        className="self-start px-2.5 py-0.5 text-[11px] font-bold rounded-[6px]"
                        style={{ backgroundColor: themeCta, color: "#FFFFFF" }}
                      >
                        PREVIEW
                      </span>
                      <div className="space-y-1">
                        <div className="text-base font-bold" style={{ color: themeInk }}>
                          Heading text
                        </div>
                        <div className="text-xs" style={{ color: themeMuted }}>
                          Body copy in muted tone
                        </div>
                      </div>
                      <div
                        className="px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold"
                        style={{ backgroundColor: themePanel, border: `1px solid ${themeBorder}`, color: themeAccent }}
                      >
                        Card / Accent preview
                      </div>
                    </div>
                    <label className="w-full h-9 px-3 inline-flex items-center justify-center gap-2 rounded-[10px] border border-border bg-background cursor-pointer hover:border-foreground/50">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{themeBgFile ? themeBgFile.name : "Optional background image (PNG/JPG/WebP)"}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => setThemeBgFile(e.target.files?.[0] || null)}
                      />
                    </label>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={themeDefault} onChange={(e) => setThemeDefault(e.target.checked)} className="accent-primary" />
                    <span>Default theme</span>
                  </label>
                  <button
                    type="button"
                    disabled={!themeName.trim() || createThemeMut.isPending}
                    onClick={() => createThemeMut.mutate()}
                    className="h-9 px-4 rounded-[10px] bg-affair text-white font-semibold disabled:opacity-40"
                  >
                    {createThemeMut.isPending
                      ? "Saving..."
                      : editingThemeId
                        ? "Update Theme"
                        : "Save Theme"}
                  </button>
                </div>
              </div>
            </>
          )}

          {/* ── Icons Tab ── */}
          {tab === "icons" && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {icons.length === 0 ? (
                  <p className="sm:col-span-4 text-muted-foreground py-4 text-center">
                    No custom uploaded icons yet. The built-in SpacePoint and STEM icon packs are already available in the editor.
                  </p>
                ) : (
                  icons.map((ic: NebulaIcon) => {
                    const src = ic.svg_content ? buildIconDataUrl(ic.svg_content, "#FFFFFF", ic.colorable) : ic.url || "";
                    return (
                      <div
                        key={ic.id}
                        className="p-2.5 rounded-[10px] border border-border bg-background flex flex-col gap-2"
                      >
                        <div className="h-16 rounded-[8px] bg-[#1A0F26] flex items-center justify-center p-2">
                          {src && <img src={src} alt={ic.name} className="w-full h-full object-contain" />}
                        </div>
                        <div className="space-y-1">
                          <div className="font-semibold text-foreground break-words">{ic.name}</div>
                          <div className="flex items-center justify-between gap-1">
                            <ScopePill scope={ic.scope} />
                            {ic.can_manage && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await deleteNebulaIconApi(ic.id);
                                    invalidateAll();
                                    toast.success("Icon deleted");
                                  } catch (err) {
                                    toast.error(getErrorMessage(err));
                                  }
                                }}
                                className="p-1 rounded-[6px] text-rose-500 hover:bg-rose-500/10"
                                aria-label={`Delete ${ic.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="pt-4 border-t border-border space-y-3">
                <h3 className="font-semibold uppercase tracking-wider text-muted-foreground">
                  Upload Icon (SVG or PNG)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="sm:col-span-2 h-10 px-3 inline-flex items-center justify-center gap-2 rounded-[10px] border border-border bg-background cursor-pointer hover:border-foreground/50">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{iconFile ? iconFile.name : "Choose .svg or .png icon file (max 5 MB)"}</span>
                    <input
                      type="file"
                      accept=".svg,.png,image/svg+xml,image/png"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        setIconFile(f);
                        if (f && !iconName.trim()) {
                          setIconName(f.name.replace(/\.[^.]+$/, ""));
                        }
                        if (f && f.name.toLowerCase().endsWith(".png")) {
                          setIconColorable(false);
                        }
                      }}
                    />
                  </label>
                  <input
                    type="text"
                    value={iconName}
                    onChange={(e) => setIconName(e.target.value)}
                    placeholder="Icon name"
                    className="sm:col-span-2 h-9 px-3 rounded-[10px] border border-border bg-background"
                  />
                  <input
                    type="text"
                    value={iconTags}
                    onChange={(e) => setIconTags(e.target.value)}
                    placeholder="Tags (comma separated)"
                    className="sm:col-span-2 h-9 px-3 rounded-[10px] border border-border bg-background"
                  />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={Boolean(iconFile && iconFile.name.toLowerCase().endsWith(".png"))}
                      checked={iconColorable}
                      onChange={(e) => setIconColorable(e.target.checked)}
                      className="accent-primary"
                    />
                    <span>Recolorable monochrome SVG</span>
                  </label>
                  <button
                    type="button"
                    disabled={!iconFile || uploadIconMut.isPending}
                    onClick={() => uploadIconMut.mutate()}
                    className="h-9 px-4 rounded-[10px] bg-affair text-white font-semibold disabled:opacity-40"
                  >
                    {uploadIconMut.isPending ? "Uploading..." : "Upload Icon"}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
