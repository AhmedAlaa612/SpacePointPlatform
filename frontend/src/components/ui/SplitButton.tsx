import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SplitButtonAction {
  key: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  destructive?: boolean;
  onSelect: () => void;
}

/**
 * Reusable SpacePoint split action button: primary action on the left,
 * vertical divider, chevron dropdown on the right for secondary actions.
 */
export function SplitButton({
  label,
  onClick,
  actions,
  variant = "outline",
  size = "md",
  disabled = false,
  className,
}: {
  label: ReactNode;
  onClick: () => void;
  actions: readonly SplitButtonAction[];
  variant?: "primary" | "outline";
  size?: "sm" | "md";
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const isPrimary = variant === "primary";
  const heightClass = size === "sm" ? "h-9" : "h-10";

  return (
    <div ref={ref} className={cn("relative inline-flex shrink-0", className)}>
      <div
        className={cn(
          "inline-flex overflow-hidden rounded-[10px] transition-colors",
          heightClass,
          isPrimary
            ? "bg-affair text-white"
            : "border-2 border-[var(--sp-control-border-color)] bg-transparent text-foreground focus-within:border-affair dark:focus-within:border-primary",
          disabled && "opacity-50",
        )}
      >
        <button
          type="button"
          disabled={disabled}
          onClick={onClick}
          className={cn(
            "inline-flex h-full items-center gap-1.5 px-3.5 text-xs font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed",
            isPrimary ? "text-white" : "text-foreground hover:bg-muted/50",
          )}
        >
          {label}
        </button>
        <span
          aria-hidden="true"
          className={cn(
            "h-full shrink-0",
            isPrimary
              ? "w-px bg-white/25"
              : "w-[2px] bg-[var(--sp-control-border-color)]",
          )}
        />
        <button
          type="button"
          disabled={disabled || actions.length === 0}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="More actions"
          onClick={() => setOpen((v) => !v)}
          className={cn(
            "inline-flex h-full w-9 shrink-0 items-center justify-center transition-colors disabled:cursor-not-allowed",
            isPrimary
              ? "text-white hover:bg-white/10"
              : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
          )}
        >
          <ChevronDown
            size={14}
            className={cn("transition-transform", open && "rotate-180")}
          />
        </button>
      </div>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-1.5 min-w-[190px] overflow-hidden rounded-[10px] border border-border bg-popover p-1.5 text-popover-foreground shadow-xl"
        >
          {actions.map((action) => (
            <button
              key={action.key}
              type="button"
              role="menuitem"
              disabled={action.disabled}
              onClick={() => {
                setOpen(false);
                action.onSelect();
              }}
              className={cn(
                "flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left text-xs font-medium transition-colors disabled:opacity-50",
                action.destructive
                  ? "text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                  : "text-foreground hover:bg-muted",
              )}
            >
              {action.icon && <span className="shrink-0">{action.icon}</span>}
              <span>{action.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export interface SplitSelectOption {
  value: string;
  label: string;
  meta?: string | number;
}

/**
 * Unified split select control: searchable-free option dropdown on the left,
 * vertical divider, joined action button (e.g. "+ New") on the right — shares
 * one outer 10px border so CSS overrides never produce double borders.
 */
export function SplitSelectButton({
  id,
  value,
  options,
  onChange,
  actionLabel,
  onAction,
  placeholder = "Select...",
  ariaLabel,
  disabled = false,
  className,
}: {
  id?: string;
  value: string;
  options: readonly SplitSelectOption[];
  onChange: (value: string) => void;
  actionLabel: ReactNode;
  onAction: () => void;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const selected = options.find((opt) => opt.value === value);

  return (
    <div ref={ref} className={cn("relative w-full", className)}>
      <div
        className={cn(
          "flex h-10 w-full overflow-hidden rounded-[10px] border-2 border-[var(--sp-control-border-color)] bg-transparent transition-colors focus-within:border-affair dark:focus-within:border-primary",
          disabled && "opacity-50",
        )}
      >
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={ariaLabel}
          onClick={() => setOpen((v) => !v)}
          className="flex h-full min-w-0 flex-1 items-center justify-between gap-2 px-3 text-left text-sm text-foreground transition-colors hover:bg-muted/40 disabled:cursor-not-allowed"
        >
          <span className={cn("break-words", !selected && "text-muted-foreground")}>
            {selected ? selected.label : placeholder}
          </span>
          <ChevronDown
            size={15}
            className={cn(
              "shrink-0 text-muted-foreground transition-transform",
              open && "rotate-180",
            )}
          />
        </button>

        <span
          aria-hidden="true"
          className="h-full w-[2px] shrink-0 bg-[var(--sp-control-border-color)]"
        />

        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setOpen(false);
            onAction();
          }}
          className="inline-flex h-full shrink-0 items-center gap-1.5 px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted/50 hover:text-affair disabled:cursor-not-allowed dark:hover:text-primary"
        >
          {actionLabel}
        </button>
      </div>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-60 overflow-y-auto rounded-[10px] border border-border bg-popover p-1.5 text-popover-foreground shadow-xl"
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value || "__empty__"}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-[10px] px-3 py-2 text-left text-sm transition-colors",
                  active
                    ? "bg-affair text-white font-semibold"
                    : "text-foreground hover:bg-muted",
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {active && <Check size={14} className="shrink-0" />}
                  <span className="break-words">{opt.label}</span>
                </span>
                {opt.meta !== undefined && (
                  <span
                    className={cn(
                      "shrink-0 text-xs tabular-nums",
                      active ? "text-white/85" : "text-muted-foreground",
                    )}
                  >
                    {opt.meta}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
