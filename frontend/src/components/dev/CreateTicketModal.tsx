import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Paperclip, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ui/toast";
import {
  createDevTicketApi,
  getDevDevelopersApi,
  uploadDevTicketAttachmentApi,
} from "@/api/devTickets";
import {
  TICKET_PRIORITY_LABEL,
  TICKET_PRIORITY_ORDER,
  TICKET_TYPE_LABEL,
  type DevTicketDetail,
  type TicketPriority,
  type TicketType,
  type TicketVisibility,
} from "@/types/devTickets";
import { formatBytes, ticketErrorDetail } from "@/components/dev/ticketUtils";

const MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024;

function captureContext(activeRole: string | null): Record<string, unknown> {
  return {
    page_url: typeof window !== "undefined" ? window.location.href : null,
    active_role: activeRole,
    user_agent: typeof navigator !== "undefined" ? navigator.userAgent : null,
    viewport:
      typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}` : null,
    platform: typeof navigator !== "undefined" ? navigator.platform : null,
    captured_at: new Date().toISOString(),
  };
}

const INPUT_CLASS =
  "h-10 w-full rounded-[10px] border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary";
const LABEL_CLASS =
  "text-xs font-medium uppercase tracking-wider text-muted-foreground";

export function CreateTicketModal({
  open,
  onClose,
  defaultType = "problem",
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  defaultType?: TicketType;
  onCreated?: (ticket: DevTicketDetail) => void;
}) {
  const { user, roles, activeRole } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [type, setType] = useState<TicketType>(defaultType);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<TicketVisibility>("general");
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [neededBy, setNeededBy] = useState("");
  const [priority, setPriority] = useState<TicketPriority>("medium");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const allowedTypes = useMemo<TicketType[]>(() => {
    const list: TicketType[] = ["problem"];
    const set = new Set(roles);
    if (set.has("operations") || set.has("admin") || set.has("developer")) list.push("feature");
    if (set.has("admin") || set.has("developer")) list.push("task");
    return list;
  }, [roles]);

  const isInternal = roles.some((r) => r === "developer" || r === "admin");

  const { data: developers = [] } = useQuery({
    queryKey: ["dev-tickets", "developers"],
    queryFn: getDevDevelopersApi,
    enabled: open && isInternal,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!open) return;
    setType(allowedTypes.includes(defaultType) ? defaultType : "problem");
    setTitle("");
    setDescription("");
    setVisibility("general");
    setAssigneeIds([]);
    setNeededBy("");
    setPriority("medium");
    setFiles([]);
    setError(null);
  }, [open, defaultType, allowedTypes]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const mutation = useMutation({
    mutationFn: async () => {
      const reporterRole =
        activeRole && roles.includes(activeRole) ? activeRole : (roles[0] ?? undefined);
      const ticket = await createDevTicketApi({
        type,
        priority,
        title: title.trim(),
        description: description.trim(),
        visibility: isInternal ? visibility : "general",
        assignee_ids: isInternal && assigneeIds.length > 0 ? assigneeIds : undefined,
        reporter_role: reporterRole,
        needed_by_date: neededBy || null,
        context_meta: captureContext(activeRole),
      });
      const failedFiles: string[] = [];
      for (const file of files) {
        try {
          await uploadDevTicketAttachmentApi(ticket.id, file);
        } catch {
          failedFiles.push(file.name);
        }
      }
      return { ticket, failedFiles };
    },
    onSuccess: ({ ticket, failedFiles }) => {
      void qc.invalidateQueries({ queryKey: ["dev-tickets"] });
      if (failedFiles.length > 0) {
        toast.error(`Ticket created, but these attachments failed: ${failedFiles.join(", ")}`);
      } else {
        toast.success(`Ticket ${ticket.ticket_number} created`);
      }
      onClose();
      onCreated?.(ticket);
    },
    onError: (err) => {
      setError(ticketErrorDetail(err, "Could not create the ticket"));
    },
  });

  if (!open) return null;

  const handleFiles = (picked: FileList | null) => {
    if (!picked || picked.length === 0) return;
    const next = [...files];
    let total = files.reduce((sum, file) => sum + file.size, 0);
    for (const f of Array.from(picked)) {
      if (total + f.size > MAX_ATTACHMENT_BYTES) {
        setError(`Attachments exceed the 100 MB per-ticket limit (${formatBytes(total)} already selected).`);
        break;
      }
      total += f.size;
      next.push(f);
    }
    setFiles(next);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const submit = () => {
    setError(null);
    if (title.trim().length < 3) {
      setError("Title must be at least 3 characters.");
      return;
    }
    if (!description.trim()) {
      setError("Please describe the problem or request.");
      return;
    }
    if (isInternal && visibility === "private" && assigneeIds.length === 0) {
      setError("Select at least one developer for a private ticket.");
      return;
    }
    if (!user) {
      setError("You need to be signed in.");
      return;
    }
    mutation.mutate();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="New ticket"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-[10px] border border-border bg-[var(--sp-card-bg)] p-5 text-foreground shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold">
            {type === "feature" ? "Request a Feature" : type === "task" ? "New Task" : "Report a Problem"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[10px] p-1.5 text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {allowedTypes.length > 1 && (
          <div>
            <label className={LABEL_CLASS} htmlFor="dev-ticket-type">
              Type
            </label>
            <select
              id="dev-ticket-type"
              value={type}
              onChange={(e) => setType(e.target.value as TicketType)}
              className={cn(INPUT_CLASS, "mt-1")}
            >
              {allowedTypes.map((t) => (
                <option key={t} value={t}>
                  {TICKET_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className={LABEL_CLASS} htmlFor="dev-ticket-title">
            Title
          </label>
          <input
            id="dev-ticket-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            placeholder="Short summary"
            className={cn(INPUT_CLASS, "mt-1")}
          />
        </div>

        <div>
          <label className={LABEL_CLASS} htmlFor="dev-ticket-description">
            Description
          </label>
          <textarea
            id="dev-ticket-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={5}
            placeholder="What happened, what you expected, and any steps to reproduce."
            className="mt-1 w-full rounded-[10px] border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={LABEL_CLASS} htmlFor="dev-ticket-needed-by">
              Needed by (optional)
            </label>
            <input
              id="dev-ticket-needed-by"
              type="date"
              value={neededBy}
              onChange={(e) => setNeededBy(e.target.value)}
              className={cn(INPUT_CLASS, "mt-1")}
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="dev-ticket-priority">
              Priority
            </label>
            <select
              id="dev-ticket-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as TicketPriority)}
              className={cn(INPUT_CLASS, "mt-1")}
            >
              {TICKET_PRIORITY_ORDER.map((value) => (
                <option key={value} value={value}>
                  {TICKET_PRIORITY_LABEL[value]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {isInternal && (
          <div>
            <label className={LABEL_CLASS}>
              Assignees
            </label>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {developers.length === 0 && (
                <span className="text-xs text-muted-foreground">No developers found.</span>
              )}
              {developers.map((dev) => {
                const selected = assigneeIds.includes(dev.id);
                return (
                  <button
                    key={dev.id}
                    type="button"
                    onClick={() =>
                      setAssigneeIds((prev) =>
                        prev.includes(dev.id)
                          ? prev.filter((id) => id !== dev.id)
                          : [...prev, dev.id],
                      )
                    }
                    className={cn(
                      "rounded-[10px] border px-2.5 py-1 text-xs font-medium transition-colors",
                      selected
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border text-muted-foreground hover:border-primary hover:text-foreground",
                    )}
                  >
                    {dev.full_name}
                  </button>
                );
              })}
            </div>

            <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={visibility === "private"}
                onChange={(e) =>
                  setVisibility(e.target.checked ? "private" : "general")
                }
                className="accent-[hsl(var(--primary))]"
              />
              Private
            </label>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {visibility === "private"
                ? "Only assigned developers can see this ticket."
                : "All developers can see this ticket; assignees own the work."}
            </p>
          </div>
        )}

        <div>
          <label className={LABEL_CLASS}>Attachments</label>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border px-3 text-xs font-medium text-foreground transition-colors hover:border-primary"
            >
              <Paperclip size={14} />
              Add files
            </button>
            <span className="text-xs text-muted-foreground tabular-nums">
              {files.length > 0
                ? `${files.length} file${files.length === 1 ? "" : "s"} (${formatBytes(
                    files.reduce((sum, file) => sum + file.size, 0),
                  )} of 100 MB)`
                : "Up to 100 MB per ticket"}
            </span>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => handleFiles(e.target.files)}
            />
          </div>
          {files.length > 0 && (
            <ul className="mt-2 space-y-1">
              {files.map((file, idx) => (
                <li
                  key={`${file.name}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-[10px] border border-border px-2.5 py-1.5 text-xs"
                >
                  <span className="text-foreground">
                    {file.name} <span className="text-muted-foreground tabular-nums">({formatBytes(file.size)})</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-muted-foreground transition-colors hover:text-destructive"
                    aria-label={`Remove ${file.name}`}
                  >
                    <X size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {error && (
          <p className="rounded-[10px] border border-rose-500/50 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={mutation.isPending}
            className="h-10 rounded-[10px] border border-border px-4 text-sm font-medium text-foreground transition-colors hover:bg-foreground/5 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={mutation.isPending}
            className="h-10 rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {mutation.isPending ? "Submitting..." : "Submit Ticket"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
