import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Paperclip, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ui/toast";
import {
  createDevTicketApi,
  uploadDevTicketAttachmentApi,
} from "@/api/devTickets";
import {
  TICKET_PRIORITY_LABEL,
  TICKET_PRIORITY_ORDER,
  TICKET_TYPE_LABEL,
  type DevTicketDetail,
  type DevTicketLinkInput,
  type TicketPriority,
  type TicketType,
} from "@/types/devTickets";
import { formatBytes, ticketErrorDetail } from "@/components/dev/ticketUtils";
import {
  extractClipboardFiles,
  extractDroppedFiles,
  isUploadAborted,
} from "@/components/dev/fileInputUtils";
import { PendingFilesList } from "@/components/dev/PendingFilesList";
import { TicketLinksEditor } from "@/components/dev/TicketLinksEditor";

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
  const [neededBy, setNeededBy] = useState("");
  const [priority, setPriority] = useState<TicketPriority>("medium");
  const [files, setFiles] = useState<File[]>([]);
  const [uploadProgress, setUploadProgress] = useState<Record<number, number>>({});
  const [canceledIndices, setCanceledIndices] = useState<Record<number, boolean>>({});
  const canceledRef = useRef<Set<number>>(new Set());
  const uploadControllersRef = useRef<Map<number, AbortController>>(new Map());
  const [links, setLinks] = useState<DevTicketLinkInput[]>([]);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const allowedTypes = useMemo<TicketType[]>(() => {
    const list: TicketType[] = ["problem"];
    const set = new Set(roles);
    if (set.has("operations") || set.has("admin") || set.has("developer")) list.push("feature");
    if (set.has("admin") || set.has("developer")) list.push("task");
    return list;
  }, [roles]);

  useEffect(() => {
    if (!open) return;
    setType(allowedTypes.includes(defaultType) ? defaultType : "problem");
    setTitle("");
    setDescription("");
    setNeededBy("");
    setPriority("medium");
    setFiles([]);
    setUploadProgress({});
    setCanceledIndices({});
    canceledRef.current.clear();
    uploadControllersRef.current.clear();
    setLinks([]);
    setDragging(false);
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
      const filesToUpload = [...files];
      if (filesToUpload.length > 0) {
        const initial: Record<number, number> = {};
        filesToUpload.forEach((_, idx) => {
          initial[idx] = 0;
        });
        setUploadProgress(initial);
        setCanceledIndices({});
        canceledRef.current.clear();
      }
      const reporterRole =
        activeRole && roles.includes(activeRole) ? activeRole : (roles[0] ?? undefined);
      const ticket = await createDevTicketApi({
        type,
        priority,
        title: title.trim(),
        description: description.trim(),
        visibility: "general",
        reporter_role: reporterRole,
        needed_by_date: neededBy || null,
        links: links.length > 0 ? links : undefined,
        context_meta: captureContext(activeRole),
      });
      const failedFiles: string[] = [];
      let canceledCount = 0;
      for (let idx = 0; idx < filesToUpload.length; idx += 1) {
        if (canceledRef.current.has(idx)) {
          canceledCount += 1;
          continue;
        }
        const file = filesToUpload[idx];
        const ctrl = new AbortController();
        uploadControllersRef.current.set(idx, ctrl);
        try {
          await uploadDevTicketAttachmentApi(
            ticket.id,
            file,
            undefined,
            undefined,
            false,
            (pct) => setUploadProgress((prev) => ({ ...prev, [idx]: pct })),
            ctrl.signal,
          );
        } catch (err) {
          if (isUploadAborted(err)) {
            canceledCount += 1;
          } else {
            failedFiles.push(file.name);
          }
        } finally {
          uploadControllersRef.current.delete(idx);
        }
      }
      return { ticket, failedFiles, canceledCount };
    },
    onSuccess: ({ ticket, failedFiles, canceledCount }) => {
      setUploadProgress({});
      setCanceledIndices({});
      void qc.invalidateQueries({ queryKey: ["dev-tickets"] });
      if (failedFiles.length > 0) {
        toast.error(`Ticket created, but these attachments failed: ${failedFiles.join(", ")}`);
      } else if (canceledCount > 0) {
        toast.success(`Ticket ${ticket.ticket_number} created (${canceledCount} upload canceled)`);
      } else {
        toast.success(`Ticket ${ticket.ticket_number} created`);
      }
      onClose();
      onCreated?.(ticket);
    },
    onError: (err) => {
      setUploadProgress({});
      setCanceledIndices({});
      setError(ticketErrorDetail(err, "Could not create the ticket"));
    },
  });

  if (!open) return null;

  const appendFiles = (incoming: File[], notifyPaste = false) => {
    if (incoming.length === 0) return;
    setError(null);
    setFiles((prev) => {
      const next = [...prev];
      let total = prev.reduce((sum, file) => sum + file.size, 0);
      let added = 0;
      for (const f of incoming) {
        if (total + f.size > MAX_ATTACHMENT_BYTES) {
          setError(
            `Attachments exceed the 100 MB per-ticket limit (${formatBytes(total)} already selected).`,
          );
          break;
        }
        total += f.size;
        next.push(f);
        added += 1;
      }
      if (notifyPaste && added > 0) {
        toast.success(`Pasted ${added} file${added === 1 ? "" : "s"}`);
      }
      return next;
    });
  };

  const handleFiles = (picked: FileList | null) => {
    if (!picked || picked.length === 0) return;
    const list = Array.from(picked);
    if (fileInputRef.current) fileInputRef.current.value = "";
    appendFiles(list);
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
      <div
        onPaste={(e) => {
          const pasted = extractClipboardFiles(e);
          if (pasted.length > 0) {
            e.preventDefault();
            appendFiles(pasted, true);
          }
        }}
        className="flex max-h-[90dvh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-[10px] border border-border bg-[var(--sp-card-bg)] p-5 text-foreground shadow-2xl"
      >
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

        <div>
          <label className={LABEL_CLASS}>Context links</label>
          <div className="mt-1">
            <TicketLinksEditor
              links={links}
              editable
              placeholderUrl="https://figma.com/... or https://..."
              onAdd={(link) => setLinks((prev) => [...prev, link])}
              onRemove={(idx) => setLinks((prev) => prev.filter((_, i) => i !== idx))}
            />
          </div>
        </div>

        <div>
          <label className={LABEL_CLASS}>Attachments</label>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={(e) => {
              if (e.currentTarget === e.target) setDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              appendFiles(extractDroppedFiles(e));
            }}
            className={cn(
              "mt-1 flex flex-col gap-2 rounded-[10px] border-2 border-dashed p-3 transition-colors",
              dragging
                ? "border-primary bg-primary/5"
                : "border-border bg-background/50",
            )}
          >
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:border-primary"
              >
                <Paperclip size={14} />
                Add files
              </button>
              <span className="text-xs text-muted-foreground tabular-nums">
                {files.length > 0
                  ? `${files.length} file${files.length === 1 ? "" : "s"} (${formatBytes(
                      files.reduce((sum, file) => sum + file.size, 0),
                    )} of 100 MB)`
                  : "Drop, paste, or upload (up to 100 MB)"}
              </span>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
            </div>
            <PendingFilesList
              files={files}
              disabled={mutation.isPending}
              progressByIndex={mutation.isPending ? uploadProgress : undefined}
              canceledIndices={canceledIndices}
              onCancel={(idx) => {
                canceledRef.current.add(idx);
                uploadControllersRef.current.get(idx)?.abort();
                setCanceledIndices((prev) => ({ ...prev, [idx]: true }));
              }}
              onRemove={(idx) => setFiles((prev) => prev.filter((_, i) => i !== idx))}
            />
          </div>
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
            {mutation.isPending
              ? files.length > 0
                ? "Uploading..."
                : "Submitting..."
              : "Submit Ticket"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
