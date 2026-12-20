import { useState } from "react";
import { ExternalLink, Link2, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DevTicketLinkInput } from "@/types/devTickets";
import { formatLinkHost, normalizeClientUrl } from "@/components/dev/fileInputUtils";

const INPUT_CLASS =
  "h-8 min-w-0 rounded-[10px] border border-border bg-background px-2.5 text-xs text-foreground outline-none focus:border-primary";

/** Compact list + inline add form for ticket context/review links. */
export function TicketLinksEditor({
  links,
  onAdd,
  onRemove,
  editable = false,
  disabled = false,
  emptyText,
  defaultExpanded = false,
  placeholderUrl = "https://loom.com/share/...",
  placeholderLabel = "Label (optional)",
}: {
  links: { id?: string; url: string; label?: string | null }[];
  onAdd?: (link: DevTicketLinkInput) => void;
  onRemove?: (index: number, link: { id?: string; url: string; label?: string | null }) => void;
  editable?: boolean;
  disabled?: boolean;
  emptyText?: string;
  defaultExpanded?: boolean;
  placeholderUrl?: string;
  placeholderLabel?: string;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [urlDraft, setUrlDraft] = useState("");
  const [labelDraft, setLabelDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    setError(null);
    const normalized = normalizeClientUrl(urlDraft);
    if (!normalized) {
      setError("Enter a valid http:// or https:// URL.");
      return;
    }
    onAdd?.({
      url: normalized,
      label: labelDraft.trim().slice(0, 120) || null,
    });
    setUrlDraft("");
    setLabelDraft("");
    if (!defaultExpanded) setExpanded(false);
  };

  return (
    <div className="flex flex-col gap-2">
      {links.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          {links.map((link, idx) => (
            <div
              key={link.id ?? `${link.url}-${idx}`}
              className="flex items-start justify-between gap-2 rounded-[10px] border border-border bg-background px-3 py-2 text-xs"
            >
              <a
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex min-w-0 flex-1 items-start gap-2 text-foreground hover:text-primary"
              >
                <Link2 size={13} className="mt-0.5 shrink-0 text-affair dark:text-primary" />
                <div className="min-w-0 flex-1">
                  <p className="break-words font-semibold leading-snug group-hover:underline">
                    {link.label || formatLinkHost(link.url)}
                  </p>
                  <p className="break-all text-[11px] text-muted-foreground">
                    {link.url}
                  </p>
                </div>
                <ExternalLink size={12} className="mt-0.5 shrink-0 text-muted-foreground" />
              </a>
              {editable && onRemove && (
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`Remove ${link.label || link.url}`}
                  onClick={() => onRemove(idx, link)}
                  className="shrink-0 rounded-[10px] p-1 text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-rose-500 disabled:opacity-40"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        emptyText && <p className="text-xs text-muted-foreground">{emptyText}</p>
      )}

      {editable && onAdd && (
        expanded ? (
          <div className="flex flex-col gap-1.5">
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[1.4fr_1fr_auto]">
              <input
                type="text"
                value={urlDraft}
                disabled={disabled}
                onChange={(e) => {
                  setUrlDraft(e.target.value);
                  if (error) setError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    submit();
                  }
                }}
                placeholder={placeholderUrl}
                aria-label="Link URL"
                className={INPUT_CLASS}
              />
              <input
                type="text"
                value={labelDraft}
                maxLength={120}
                disabled={disabled}
                onChange={(e) => setLabelDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    submit();
                  }
                }}
                placeholder={placeholderLabel}
                aria-label="Link label"
                className={INPUT_CLASS}
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={disabled || !urlDraft.trim()}
                  onClick={submit}
                  className="h-8 rounded-[10px] bg-primary px-3 text-xs font-bold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  Add
                </button>
                {!defaultExpanded && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setExpanded(false);
                      setError(null);
                    }}
                    className="h-8 rounded-[10px] border border-border px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
            {error && (
              <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
            )}
          </div>
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setExpanded(true)}
            className={cn(
              "inline-flex h-8 items-center gap-1 self-start rounded-[10px] border border-border px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary disabled:opacity-50",
            )}
          >
            <Plus size={13} /> Add link
          </button>
        )
      )}
    </div>
  );
}
