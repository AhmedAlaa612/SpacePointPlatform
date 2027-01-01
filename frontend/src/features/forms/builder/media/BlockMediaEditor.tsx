import type { BlockMedia, FormLang, MediaLayout } from "../../schema/types";
import { AssetUploadDropzone } from "../shared/AssetUploadDropzone";

export interface BlockMediaEditorProps {
  formId: string;
  media: BlockMedia | null | undefined;
  previewLang?: FormLang;
  onChange: (media: BlockMedia | null) => void;
}

const LAYOUT_OPTIONS: { value: MediaLayout; label: string }[] = [
  { value: "between", label: "Between" },
  { value: "left-split", label: "Split L" },
  { value: "right-split", label: "Split R" },
  { value: "background", label: "Backdrop" },
];

function LayoutWireframe({ layout }: { layout: MediaLayout }) {
  switch (layout) {
    case "between":
      return (
        <svg viewBox="0 0 48 32" className="h-7 w-11" aria-hidden="true">
          <rect x="8" y="3" width="24" height="2.5" rx="1" fill="currentColor" opacity="0.6" />
          <rect x="6" y="8.5" width="36" height="14" rx="2" fill="currentColor" opacity="0.28" />
          <rect x="6" y="8.5" width="36" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.7" />
          <rect x="8" y="25.5" width="32" height="3.5" rx="1.2" fill="currentColor" opacity="0.35" />
        </svg>
      );
    case "left-small":
      return (
        <svg viewBox="0 0 48 32" className="h-7 w-11" aria-hidden="true">
          <rect x="4" y="7" width="14" height="18" rx="2" fill="currentColor" opacity="0.28" />
          <rect x="4" y="7" width="14" height="18" rx="2" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.7" />
          <rect x="22" y="9" width="20" height="2.5" rx="1" fill="currentColor" opacity="0.6" />
          <rect x="22" y="14" width="14" height="2" rx="1" fill="currentColor" opacity="0.4" />
          <rect x="22" y="20" width="22" height="4" rx="1.2" fill="currentColor" opacity="0.35" />
        </svg>
      );
    case "right-small":
      return (
        <svg viewBox="0 0 48 32" className="h-7 w-11" aria-hidden="true">
          <rect x="4" y="9" width="20" height="2.5" rx="1" fill="currentColor" opacity="0.6" />
          <rect x="4" y="14" width="14" height="2" rx="1" fill="currentColor" opacity="0.4" />
          <rect x="4" y="20" width="22" height="4" rx="1.2" fill="currentColor" opacity="0.35" />
          <rect x="30" y="7" width="14" height="18" rx="2" fill="currentColor" opacity="0.28" />
          <rect x="30" y="7" width="14" height="18" rx="2" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.7" />
        </svg>
      );
    case "left-split":
      return (
        <svg viewBox="0 0 48 32" className="h-7 w-11" aria-hidden="true">
          <rect x="2" y="2" width="21" height="28" rx="2" fill="currentColor" opacity="0.28" />
          <rect x="2" y="2" width="21" height="28" rx="2" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.7" />
          <rect x="27" y="9" width="16" height="2.5" rx="1" fill="currentColor" opacity="0.6" />
          <rect x="27" y="14" width="12" height="2" rx="1" fill="currentColor" opacity="0.4" />
          <rect x="27" y="20" width="18" height="4" rx="1.2" fill="currentColor" opacity="0.35" />
        </svg>
      );
    case "right-split":
      return (
        <svg viewBox="0 0 48 32" className="h-7 w-11" aria-hidden="true">
          <rect x="3" y="9" width="16" height="2.5" rx="1" fill="currentColor" opacity="0.6" />
          <rect x="3" y="14" width="12" height="2" rx="1" fill="currentColor" opacity="0.4" />
          <rect x="3" y="20" width="18" height="4" rx="1.2" fill="currentColor" opacity="0.35" />
          <rect x="25" y="2" width="21" height="28" rx="2" fill="currentColor" opacity="0.28" />
          <rect x="25" y="2" width="21" height="28" rx="2" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.7" />
        </svg>
      );
    case "background":
      return (
        <svg viewBox="0 0 48 32" className="h-7 w-11" aria-hidden="true">
          <rect x="2" y="2" width="44" height="28" rx="2" fill="currentColor" opacity="0.18" />
          <rect x="2" y="2" width="44" height="28" rx="2" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.7" />
          <rect x="11" y="10" width="26" height="2.5" rx="1" fill="currentColor" opacity="0.8" />
          <rect x="15" y="15" width="18" height="2" rx="1" fill="currentColor" opacity="0.55" />
          <rect x="11" y="20.5" width="26" height="4" rx="1.2" fill="currentColor" opacity="0.45" />
        </svg>
      );
  }
}

export function BlockMediaEditor({
  formId,
  media,
  onChange,
}: BlockMediaEditorProps) {
  const hasUrl = Boolean(media?.url && media.url.trim());
  const focalX = typeof media?.focal_x === "number" ? media.focal_x : 50;
  const focalY = typeof media?.focal_y === "number" ? media.focal_y : 50;
  const currentLayout: MediaLayout = media?.layout ?? "between";
  const currentFit: "cover" | "contain" = media?.fit ?? "cover";

  const updateMedia = (patch: Partial<BlockMedia>) => {
    if (!media) return;
    onChange({ ...media, ...patch });
  };

  return (
    <div className="space-y-4">
      <AssetUploadDropzone
        formId={formId}
        kind="image"
        accept="image/*"
        label="Media"
        value={media?.url ?? null}
        focalPoint={hasUrl ? { x: focalX, y: focalY } : undefined}
        onFocalPointChange={
          hasUrl
            ? (x, y) => updateMedia({ focal_x: x, focal_y: y })
            : undefined
        }
        onChange={(nextUrl) => {
          if (!nextUrl) {
            onChange(null);
            return;
          }
          onChange({
            url: nextUrl,
            layout: currentLayout,
            fit: currentFit,
            focal_x: focalX,
            focal_y: focalY,
            brightness: 100,
            alt: null,
          });
        }}
      />

      {hasUrl && media && (
        <>
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-muted-foreground">
              Layout
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {LAYOUT_OPTIONS.map((opt) => {
                const active = currentLayout === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateMedia({ layout: opt.value })}
                    style={{ borderWidth: "1px", borderStyle: "solid" }}
                    className={`flex flex-col items-center justify-center gap-1 rounded-[10px] px-1.5 py-2 text-center transition-colors ${
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-transparent text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                    }`}
                  >
                    <LayoutWireframe layout={opt.value} />
                    <span className="text-[11px] font-medium leading-tight">
                      {opt.label}
                    </span>
                  </button>
                );
              })}
            </div>
            {currentLayout === "background" && (
              <p className="text-[11px] font-medium text-muted-foreground">
                Focused mode only
              </p>
            )}
          </div>

          {currentLayout !== "background" && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-muted-foreground">
                Framing
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { value: "contain", label: "Fit" },
                    { value: "cover", label: "Fill" },
                  ] as const
                ).map((opt) => {
                  const active = currentFit === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => updateMedia({ fit: opt.value })}
                      style={{
                        borderWidth: "1px",
                        borderStyle: "solid",
                        borderColor: active ? "hsl(var(--primary))" : "hsl(var(--border))",
                        backgroundColor: active ? "hsl(var(--primary) / 0.12)" : "transparent",
                      }}
                      className={`h-8 rounded-[10px] text-xs font-semibold transition-colors ${
                        active ? "text-primary" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
