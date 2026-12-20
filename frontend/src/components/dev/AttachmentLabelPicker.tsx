import { cn } from "@/lib/utils";

const SUGGESTED_LABELS = [
  "Screenshot",
  "Screen Recording",
  "Log File",
  "Document",
] as const;

export function AttachmentLabelPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {SUGGESTED_LABELS.map((label) => (
          <button
            key={label}
            type="button"
            disabled={disabled}
            onClick={() => onChange(value === label ? "" : label)}
            className={cn(
              "rounded-[10px] border-[3px] bg-transparent px-2 py-0.5 text-[11px] font-semibold disabled:opacity-50",
              value === label
                ? "border-primary text-primary"
                : "border-border text-muted-foreground hover:border-primary hover:text-primary",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <input
        value={value}
        maxLength={100}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        placeholder="File label (e.g. Screenshot)"
        aria-label="File label"
        className="h-9 w-full rounded-[10px] border border-border bg-background px-3 text-xs text-foreground outline-none focus:border-primary disabled:opacity-50"
      />
    </div>
  );
}
