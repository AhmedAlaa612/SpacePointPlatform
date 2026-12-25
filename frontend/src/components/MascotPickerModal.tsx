import { useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { Mascot } from "@/components/Mascot";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MASCOT_CATALOG, type MascotGender } from "@/lib/mascots";
import { cn } from "@/lib/utils";

export function MascotPickerModal({
  open,
  onOpenChange,
  selectedId,
  onSelect,
  saving = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedId?: string | null;
  onSelect: (mascotId: string) => void;
  saving?: boolean;
}) {
  const [gender, setGender] = useState<MascotGender>("male");
  const [draftId, setDraftId] = useState<string | null>(selectedId ?? null);

  useEffect(() => {
    if (open) {
      const current = MASCOT_CATALOG.find((m) => m.id === selectedId);
      setDraftId(selectedId ?? null);
      if (current) {
        setGender(current.gender);
      }
    }
  }, [open, selectedId]);

  const activeId = draftId ?? null;

  const filtered = useMemo(() => {
    return MASCOT_CATALOG.filter((m) => m.hasBust && m.gender === gender);
  }, [gender]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[740px] max-h-[88vh] flex flex-col rounded-[10px]">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-bold">Choose your mascot</DialogTitle>
          <DialogDescription className="sr-only">
            Choose a half-body mascot by gender.
          </DialogDescription>
        </DialogHeader>

        {/* Gender filters */}
        <div className="flex flex-wrap items-center gap-2 py-1">
          {(
            [
              { key: "male", label: "Male" },
              { key: "female", label: "Female" },
            ] as const
          ).map((g) => (
            <button
              key={g.key}
              type="button"
              onClick={() => setGender(g.key)}
              className={cn(
                "h-9 px-3.5 rounded-[10px] text-xs font-bold transition-colors cursor-pointer",
                gender === g.key
                  ? "bg-sp-cta text-white"
                  : "border-2 border-sp-control text-muted-foreground hover:text-foreground",
              )}
            >
              {g.label}
            </button>
          ))}
        </div>

        {/* Grid */}
        <div
          role="radiogroup"
          aria-label="Choose your mascot"
          className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 overflow-y-auto pr-1 py-2"
        >
          {filtered.map((m) => {
            const isSelected = activeId === m.id;
            const directions = m.bustDirections;
            const reactions = m.bustReactions;
            return (
              <div
                key={m.id}
                role="radio"
                aria-checked={isSelected}
                tabIndex={0}
                onClick={() => setDraftId(m.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setDraftId(m.id);
                  }
                }}
                className={cn(
                  "relative flex flex-col items-center gap-2 p-3 rounded-[10px] border-2 transition-colors cursor-pointer text-center",
                  isSelected
                    ? "border-sp-accent bg-sp-cta/10"
                    : "border-sp-control bg-card hover:border-sp-accent/60",
                )}
              >
                {isSelected && (
                  <span className="absolute top-2 right-2 text-sp-cta dark:text-sp-accent">
                    <Check className="size-4" />
                  </span>
                )}
                <Mascot
                  directions={directions}
                  reactions={reactions}
                  size={104}
                  label={m.label}
                />
                <span className="text-xs font-semibold text-foreground">{m.label}</span>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
          <div>
            {selectedId && (
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => onSelect("")}
                className="rounded-[10px]"
              >
                Use profile photo
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="rounded-[10px]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!activeId || saving}
              onClick={() => activeId && onSelect(activeId)}
              className="rounded-[10px]"
            >
              {saving ? "Saving..." : "Save mascot"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
