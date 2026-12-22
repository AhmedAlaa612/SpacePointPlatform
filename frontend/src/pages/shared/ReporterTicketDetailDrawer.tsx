import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  FileText,
  MessageSquare,
  Paperclip,
  Pencil,
  Reply,
  RotateCcw,
  Trash2,
  User as UserIcon,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/context/AuthContext";
import {
  addDevTicketCommentApi,
  deleteDevTicketApi,
  deleteDevTicketAttachmentApi,
  downloadDevAttachmentApi,
  getDevTicketApi,
  markDevTicketReadApi,
  reviewDevTicketApi,
  updateDevTicketApi,
  updateDevTicketAttachmentLabelApi,
  uploadDevTicketAttachmentApi,
} from "@/api/devTickets";
import type {
  DevAttachment,
  DevTicketUpdatePayload,
  ReviewDecision,
} from "@/types/devTickets";
import {
  TICKET_PRIORITY_LABEL,
  TICKET_STATUS_LABEL,
  TICKET_TYPE_LABEL,
} from "@/types/devTickets";
import {
  formatBytes,
  formatTicketDate,
  formatTicketDateTime,
  LABEL_PILL_CLASS,
  PRIORITY_PILL_CLASS,
  roleLabel,
  STATUS_PILL_CLASS,
  ticketErrorDetail,
} from "@/components/dev/ticketUtils";
import { TicketEditForm } from "@/components/dev/TicketEditForm";
import { TicketAttachmentItem } from "@/components/dev/TicketAttachmentItem";
import {
  extractClipboardFiles,
  extractDroppedFiles,
  isUploadAborted,
} from "@/components/dev/fileInputUtils";
import {
  PendingFilesList,
  UploadingFilesList,
  type ActiveUploadItem,
} from "@/components/dev/PendingFilesList";
import { TicketLinksEditor } from "@/components/dev/TicketLinksEditor";

const SECTION_LABEL_CLASS =
  "text-xs font-bold uppercase tracking-wider text-muted-foreground";

/**
 * Stakeholder two-column Ticket Sheet for /my-tickets: same clean reading
 * layout as the developer sheet with read-only metadata, prominent Expected by,
 * linked Portal Docs, inline review actions, and public discussion.
 */
export function ReporterTicketDetailDrawer({
  ticketId,
  onClose,
  onDeleted,
}: {
  ticketId: string | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { user, isAdmin, roles } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [reply, setReply] = useState("");
  const [replyFiles, setReplyFiles] = useState<File[]>([]);
  const [replyToComment, setReplyToComment] = useState<{
    id: string;
    author_name: string;
    preview: string;
  } | null>(null);
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);
  const [replyUploadProgress, setReplyUploadProgress] = useState<Record<number, number>>({});
  const [replyCanceledIndices, setReplyCanceledIndices] = useState<Record<number, boolean>>({});
  const [activeRequestUploads, setActiveRequestUploads] = useState<ActiveUploadItem[]>([]);
  const [requestDragging, setRequestDragging] = useState(false);
  const [replyDragging, setReplyDragging] = useState(false);
  const [reviewNote, setReviewNote] = useState("");
  const [editing, setEditing] = useState(false);
  const replyFileRef = useRef<HTMLInputElement>(null);
  const replyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const uploadControllersRef = useRef<Map<string, AbortController>>(new Map());
  const replyControllersRef = useRef<Map<number, AbortController>>(new Map());

  const cancelActiveUpload = (id: string) => {
    uploadControllersRef.current.get(id)?.abort();
    uploadControllersRef.current.delete(id);
    setActiveRequestUploads((prev) =>
      prev.map((row) => (row.id === id ? { ...row, status: "canceled" } : row)),
    );
    window.setTimeout(() => {
      setActiveRequestUploads((prev) => prev.filter((row) => row.id !== id));
    }, 1500);
  };

  useEffect(() => {
    const reqCtrls = uploadControllersRef.current;
    const repCtrls = replyControllersRef.current;
    return () => {
      reqCtrls.forEach((ctrl) => ctrl.abort());
      reqCtrls.clear();
      repCtrls.forEach((ctrl) => ctrl.abort());
      repCtrls.clear();
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    };
  }, [ticketId]);

  const isOps = roles.includes("operations");

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["dev-tickets"] });
  };

  const { data: ticket, isLoading, isError } = useQuery({
    queryKey: ["dev-tickets", "detail", ticketId ?? "none"],
    queryFn: () => getDevTicketApi(ticketId!),
    enabled: !!ticketId,
  });

  useEffect(() => {
    if (!ticketId) return;
    markDevTicketReadApi(ticketId)
      .then(() => {
        void qc.invalidateQueries({ queryKey: ["dev-tickets", "unread-summary"] });
        void qc.invalidateQueries({ queryKey: ["dev-tickets", "mine"] });
        void qc.invalidateQueries({ queryKey: ["dev-tickets", "detail", ticketId] });
      })
      .catch(() => {});
  }, [ticketId, qc]);

  useEffect(() => {
    setReply("");
    setReplyFiles([]);
    setReplyToComment(null);
    setHighlightedCommentId(null);
    setReviewNote("");
    setEditing(false);
  }, [ticketId]);

  useEffect(() => {
    if (!ticketId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", onKey);
    };
  }, [ticketId, onClose]);

  const editMut = useMutation({
    mutationFn: (payload: DevTicketUpdatePayload) => updateDevTicketApi(ticketId!, payload),
    onSuccess: () => {
      invalidate();
      setEditing(false);
      toast.success("Ticket updated");
    },
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not update the ticket")),
  });

  const deleteMut = useMutation({
    mutationFn: () => deleteDevTicketApi(ticketId!),
    onSuccess: () => {
      invalidate();
      toast.success("Ticket deleted");
      onDeleted();
    },
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not delete the ticket")),
  });

  const commentMut = useMutation({
    mutationFn: async () => {
      const filesToUpload = [...replyFiles];
      if (filesToUpload.length > 0) {
        const init: Record<number, number> = {};
        filesToUpload.forEach((_, idx) => {
          init[idx] = 0;
        });
        setReplyUploadProgress(init);
        setReplyCanceledIndices({});
      }
      const created = await addDevTicketCommentApi(ticketId!, {
        body: reply.trim() || "Attached files",
        is_internal: false,
        parent_comment_id: replyToComment?.id ?? null,
      });
      const failed: string[] = [];
      let canceledCount = 0;
      await Promise.all(
        filesToUpload.map(async (file, idx) => {
          const ctrl = new AbortController();
          replyControllersRef.current.set(idx, ctrl);
          try {
            await uploadDevTicketAttachmentApi(
              ticketId!,
              file,
              created.id,
              undefined,
              false,
              (pct) => setReplyUploadProgress((prev) => ({ ...prev, [idx]: pct })),
              ctrl.signal,
            );
          } catch (err) {
            if (isUploadAborted(err)) {
              canceledCount += 1;
            } else {
              failed.push(file.name);
            }
          } finally {
            replyControllersRef.current.delete(idx);
          }
        }),
      );
      return { failed, canceledCount };
    },
    onSuccess: ({ failed, canceledCount }) => {
      setReply("");
      setReplyFiles([]);
      setReplyToComment(null);
      setReplyUploadProgress({});
      setReplyCanceledIndices({});
      if (replyFileRef.current) replyFileRef.current.value = "";
      invalidate();
      if (failed.length > 0) {
        toast.error(`Reply posted, failed uploads: ${failed.join(", ")}`);
      } else if (canceledCount > 0) {
        toast.success(`Reply posted (${canceledCount} upload canceled)`);
      }
    },
    onError: (e) => {
      setReplyUploadProgress({});
      setReplyCanceledIndices({});
      toast.error(ticketErrorDetail(e, "Could not post the reply"));
    },
  });

  const uploadMut = useMutation({
    mutationFn: async (files: File[]) => {
      const batch = files.map((file, idx) => ({
        file,
        item: {
          id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          size: file.size,
          percent: 0,
          status: "uploading" as const,
        },
      }));
      setActiveRequestUploads((prev) => [...prev, ...batch.map((b) => b.item)]);

      const failed: string[] = [];
      let canceledCount = 0;
      await Promise.all(
        batch.map(async ({ file, item }) => {
          const ctrl = new AbortController();
          uploadControllersRef.current.set(item.id, ctrl);
          try {
            await uploadDevTicketAttachmentApi(
              ticketId!,
              file,
              undefined,
              undefined,
              false,
              (pct) => {
                setActiveRequestUploads((prev) =>
                  prev.map((row) =>
                    row.id === item.id
                      ? { ...row, percent: pct, status: pct >= 100 ? "saving" : "uploading" }
                      : row,
                  ),
                );
              },
              ctrl.signal,
            );
            setActiveRequestUploads((prev) => prev.filter((row) => row.id !== item.id));
          } catch (err) {
            if (isUploadAborted(err)) {
              canceledCount += 1;
            } else {
              failed.push(file.name);
              setActiveRequestUploads((prev) =>
                prev.map((row) => (row.id === item.id ? { ...row, status: "error" } : row)),
              );
              window.setTimeout(() => {
                setActiveRequestUploads((prev) => prev.filter((row) => row.id !== item.id));
              }, 2500);
            }
          } finally {
            uploadControllersRef.current.delete(item.id);
          }
        }),
      );
      return { failed, canceledCount };
    },
    onSuccess: ({ failed, canceledCount }) => {
      if (uploadRef.current) uploadRef.current.value = "";
      invalidate();
      if (failed.length > 0) {
        toast.error(`Failed uploads: ${failed.join(", ")}`);
      } else if (canceledCount > 0) {
        toast.success(`Upload canceled`);
      } else {
        toast.success("Uploaded");
      }
    },
    onError: (e) => toast.error(ticketErrorDetail(e, "Upload failed")),
  });

  const deleteAttachmentMut = useMutation({
    mutationFn: (attachmentId: string) =>
      deleteDevTicketAttachmentApi(ticketId!, attachmentId),
    onSuccess: () => {
      invalidate();
      toast.success("Attachment removed");
    },
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not remove attachment")),
  });

  const attachmentLabelMut = useMutation({
    mutationFn: (vars: { attachmentId: string; label: string | null }) =>
      updateDevTicketAttachmentLabelApi(ticketId!, vars.attachmentId, vars.label),
    onSuccess: () => invalidate(),
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not update attachment label")),
  });

  const reviewMut = useMutation({
    mutationFn: (vars: { decision: ReviewDecision; feedback_note: string }) =>
      reviewDevTicketApi(ticketId!, vars),
    onSuccess: (_data, vars) => {
      setReviewNote("");
      invalidate();
      toast.success(vars.decision === "approved" ? "Approved" : "Changes requested");
    },
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not save review decision")),
  });

  const publicComments = useMemo(
    () => (ticket?.comments ?? []).filter((c) => !c.is_internal),
    [ticket?.comments],
  );
  const requestAttachments = useMemo(
    () => (ticket?.attachments ?? []).filter((a) => !a.comment_id && !a.is_resolution),
    [ticket?.attachments],
  );
  const resolutionAttachments = useMemo(
    () => (ticket?.attachments ?? []).filter((a) => a.is_resolution),
    [ticket?.attachments],
  );
  const contextLinks = useMemo(
    () => (ticket?.links ?? []).filter((l) => !l.is_review),
    [ticket?.links],
  );
  const reviewLinks = useMemo(
    () => (ticket?.links ?? []).filter((l) => l.is_review),
    [ticket?.links],
  );
  const reviewFeedbackComment = useMemo(() => {
    const feedback = ticket?.review_feedback?.trim();
    if (!feedback) return null;
    const matches = publicComments.filter(
      (c) =>
        c.body.trim() === feedback &&
        (!ticket?.reviewed_by_user_id || c.author_user_id === ticket.reviewed_by_user_id),
    );
    return matches.length > 0 ? matches[matches.length - 1] : null;
  }, [publicComments, ticket?.review_feedback, ticket?.reviewed_by_user_id]);

  if (!ticketId) return null;

  const previewText = (text: string, max = 110) => {
    const clean = text.replace(/\s+/g, " ").trim();
    return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}...` : clean;
  };

  const startReply = (target: { id: string; author_name: string; body: string }) => {
    setReplyToComment({
      id: target.id,
      author_name: target.author_name,
      preview: previewText(target.body),
    });
    window.setTimeout(() => {
      replyTextareaRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      replyTextareaRef.current?.focus();
    }, 50);
  };

  const jumpToComment = (id: string) => {
    const el = document.querySelector(`[data-comment-id="${id}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedCommentId(id);
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedCommentId((cur) => (cur === id ? null : cur));
    }, 2000);
  };

  const handleDownload = async (att: DevAttachment) => {
    try {
      await downloadDevAttachmentApi(ticketId, att.id, att.file_name);
    } catch (e) {
      toast.error(ticketErrorDetail(e, "Download failed"));
    }
  };

  const canRemoveAttachment = (att: DevAttachment) =>
    isAdmin || att.uploaded_by_user_id === user?.id;

  const canComment =
    ticket &&
    (ticket.reporter_user_id === user?.id ||
      isAdmin ||
      ticket.can_manage ||
      (isOps && ticket.visibility === "general"));

  const drawer = (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={ticket ? `${ticket.ticket_number} details` : "Ticket details"}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-5xl flex-col overflow-hidden border-l border-border bg-background">
        {isLoading && <Spinner className="py-20" />}
        {isError && (
          <div className="p-6">
            <p className="rounded-[10px] border border-rose-500/50 px-3 py-2 text-sm text-rose-600 dark:text-rose-400">
              Could not load this ticket.
            </p>
          </div>
        )}
        {ticket && (
          <>
            <div className="flex flex-col gap-3 border-b border-border bg-[var(--sp-card-bg)] px-4 py-4 sm:px-6">
              {/* Row 1: Meta pills + pinned close button */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 pt-1">
                  <span className="font-mono text-xs font-bold tabular-nums text-muted-foreground">
                    {ticket.ticket_number}
                  </span>
                  <span className="rounded-[10px] border border-border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {TICKET_TYPE_LABEL[ticket.type]}
                  </span>
                  <span
                    className={cn(
                      "rounded-[10px] border px-2 py-0.5 text-xs font-semibold",
                      STATUS_PILL_CLASS[ticket.status],
                    )}
                  >
                    {TICKET_STATUS_LABEL[ticket.status]}
                  </span>
                  <span
                    className={cn(
                      "rounded-[10px] border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide",
                      PRIORITY_PILL_CLASS[ticket.priority],
                    )}
                  >
                    {TICKET_PRIORITY_LABEL[ticket.priority]}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close ticket details"
                    className="rounded-[10px] p-1.5 text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* Row 2: Title + reporter metadata + primary actions */}
              <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <h2 className="font-display text-lg font-bold tracking-tight text-foreground break-words sm:text-xl">
                    {ticket.title}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <UserIcon size={13} />
                      {ticket.reporter_name} ({roleLabel(ticket.reporter_role)})
                    </span>
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Calendar size={13} />
                      Submitted {formatTicketDateTime(ticket.created_at)}
                    </span>
                  </div>
                </div>
                {((ticket.can_edit && !editing) || ticket.can_delete) && (
                  <div className="flex flex-wrap items-center gap-2 md:shrink-0">
                    {ticket.can_edit && !editing && (
                      <button
                        type="button"
                        onClick={() => setEditing(true)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border px-3 text-xs font-semibold text-foreground hover:border-primary"
                      >
                        <Pencil size={13} /> Edit
                      </button>
                    )}
                    {ticket.can_delete && (
                      <button
                        type="button"
                        disabled={deleteMut.isPending}
                        onClick={() => {
                          if (
                            window.confirm(
                              "Delete this ticket and its comments and attachments? This cannot be undone.",
                            )
                          ) {
                            deleteMut.mutate();
                          }
                        }}
                        className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-rose-500/60 px-3 text-xs font-semibold text-rose-600 hover:bg-rose-500/10 disabled:opacity-50 dark:text-rose-400"
                      >
                        <Trash2 size={13} /> Delete
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[1fr_320px]">
              {/* Left Story + Discussion */}
              <div className="flex flex-col gap-6 p-4 sm:p-6 lg:border-r lg:border-border">
                {/* Linked Documentation References */}
                {ticket.linked_articles.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <span className={SECTION_LABEL_CLASS}>Documentation</span>
                    <div className="flex flex-col gap-2">
                      {ticket.linked_articles.map((doc) => (
                        <Link
                          key={doc.id}
                          to="/docs"
                          search={{ slug: doc.slug } as never}
                          onClick={onClose}
                          className="flex items-center justify-between gap-3 rounded-[10px] border border-border bg-[var(--sp-card-bg)] px-3.5 py-2.5 text-xs font-semibold text-foreground transition-colors hover:border-primary"
                        >
                          <span className="inline-flex min-w-0 items-center gap-2">
                            <FileText size={14} className="shrink-0 text-affair dark:text-primary" />
                            <span className="break-words">{doc.title}</span>
                          </span>
                          <span className="shrink-0 text-affair dark:text-primary">Open Doc</span>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}

                {ticket.needs_clarification && ticket.status !== "resolved" && (
                  <div className="flex items-start gap-2.5 rounded-[10px] border-2 border-affair bg-affair/10 p-4 text-sm text-foreground">
                    <AlertCircle size={16} className="mt-0.5 shrink-0 text-affair dark:text-primary" />
                    <div className="flex flex-col gap-1">
                      <span className="text-xs font-bold uppercase tracking-wider text-affair dark:text-primary">
                        Clarification Needed
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Reply below to answer and clear this request.
                      </span>
                    </div>
                  </div>
                )}

                {ticket.status === "under_review" && (
                  <div
                    className={cn(
                      "flex flex-col gap-3 rounded-[10px] border-2 p-4",
                      ticket.review_state === "changes_required"
                        ? "border-rose-500 bg-rose-500/10"
                        : ticket.review_state === "approved"
                          ? "border-green-600 bg-green-600/10"
                          : "border-affair bg-affair/10",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={cn(
                          "text-xs font-bold uppercase tracking-wider",
                          ticket.review_state === "changes_required"
                            ? "text-rose-600 dark:text-rose-400"
                            : ticket.review_state === "approved"
                              ? "text-green-700 dark:text-green-400"
                              : "text-affair dark:text-primary",
                        )}
                      >
                        {ticket.review_state === "changes_required"
                          ? "Changes Required"
                          : ticket.review_state === "approved"
                            ? "Approved"
                            : "Ready for Review"}
                      </span>
                      {ticket.reviewer_name && (
                        <span className="text-xs text-muted-foreground">
                          Reviewer: <strong className="text-foreground">{ticket.reviewer_name}</strong>
                        </span>
                      )}
                    </div>
                    {ticket.review_request_note && (
                      <p className="whitespace-pre-wrap text-sm text-foreground">
                        {ticket.review_request_note}
                      </p>
                    )}
                    {ticket.review_feedback && (
                      <div className="flex flex-col gap-2 rounded-[10px] border border-border bg-background/70 px-3 py-2">
                        <p className="whitespace-pre-wrap text-sm text-foreground">
                          {ticket.review_feedback}
                        </p>
                        {reviewFeedbackComment && (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => jumpToComment(reviewFeedbackComment.id)}
                              className="text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
                            >
                              Jump to comment
                            </button>
                            {canComment && (
                              <button
                                type="button"
                                onClick={() => startReply(reviewFeedbackComment)}
                                className="inline-flex items-center gap-1 rounded-[10px] border border-border bg-background px-2.5 py-1 text-xs font-semibold text-foreground hover:border-primary"
                              >
                                <Reply size={12} />
                                Reply
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    {reviewLinks.length > 0 && (
                      <TicketLinksEditor links={reviewLinks} />
                    )}
                    {resolutionAttachments.length > 0 && (
                      <div className="flex flex-col gap-2">
                        {resolutionAttachments.map((att) => (
                          <TicketAttachmentItem
                            key={att.id}
                            attachment={att}
                            onDownload={(a) => void handleDownload(a)}
                          />
                        ))}
                      </div>
                    )}
                    {ticket.can_review && (
                      <div className="flex flex-col gap-2 pt-1">
                        <textarea
                          rows={2}
                          value={reviewNote}
                          onChange={(e) => setReviewNote(e.target.value)}
                          placeholder="Feedback for developer (optional)"
                          className="w-full rounded-[10px] border-2 border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-affair dark:focus:border-primary"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={reviewMut.isPending}
                            onClick={() =>
                              reviewMut.mutate({
                                decision: "approved",
                                feedback_note: reviewNote.trim(),
                              })
                            }
                            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border-2 border-green-600 px-3.5 text-xs font-bold text-green-700 hover:bg-green-600/10 disabled:opacity-50 dark:text-green-400"
                          >
                            <CheckCircle2 size={14} /> Approve
                          </button>
                          <button
                            type="button"
                            disabled={reviewMut.isPending}
                            onClick={() =>
                              reviewMut.mutate({
                                decision: "changes_required",
                                feedback_note: reviewNote.trim(),
                              })
                            }
                            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border-2 border-rose-500 px-3.5 text-xs font-bold text-rose-600 hover:bg-rose-500/10 disabled:opacity-50 dark:text-rose-400"
                          >
                            <RotateCcw size={14} /> Request Changes
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {ticket.status === "resolved" && (
                  <div className="flex flex-col gap-3 rounded-[10px] border-2 border-green-600 bg-green-600/10 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-green-700 dark:text-green-400">
                        <CheckCircle2 size={14} /> What Changed
                      </span>
                      {ticket.resolved_at && (
                        <span className="text-xs tabular-nums text-muted-foreground">
                          Resolved {formatTicketDateTime(ticket.resolved_at)}
                        </span>
                      )}
                    </div>
                    <p className="whitespace-pre-wrap text-sm text-foreground">
                      {ticket.resolution_message || "Resolved."}
                    </p>
                    {reviewLinks.length > 0 && (
                      <TicketLinksEditor links={reviewLinks} />
                    )}
                    {resolutionAttachments.length > 0 && (
                      <div className="flex flex-col gap-2">
                        {resolutionAttachments.map((att) => (
                          <TicketAttachmentItem
                            key={att.id}
                            attachment={att}
                            onDownload={(a) => void handleDownload(a)}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <section className="flex flex-col gap-3">
                  <h3 className={SECTION_LABEL_CLASS}>Request</h3>
                  {editing && ticket.can_edit ? (
                    <TicketEditForm
                      key={ticket.id}
                      ticket={ticket}
                      pending={editMut.isPending}
                      onSave={(payload) => editMut.mutate(payload)}
                      onCancel={() => setEditing(false)}
                    />
                  ) : (
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                      {ticket.description}
                    </p>
                  )}

                  {(contextLinks.length > 0 || ticket.can_edit) && (
                    <div className="flex flex-col gap-1.5 pt-1">
                      <span className={SECTION_LABEL_CLASS}>Links</span>
                      <TicketLinksEditor
                        links={contextLinks}
                        editable={ticket.can_edit}
                        disabled={editMut.isPending}
                        placeholderUrl="https://figma.com/... or https://..."
                        onAdd={(link) =>
                          editMut.mutate({
                            links: [
                              ...ticket.links
                                .filter((l) => !l.is_review)
                                .map((l) => ({
                                  id: l.id,
                                  url: l.url,
                                  label: l.label,
                                  is_review: false,
                                })),
                              { ...link, is_review: false },
                            ],
                          })
                        }
                        onRemove={(_idx, removed) =>
                          editMut.mutate({
                            links: ticket.links
                              .filter((l) => !l.is_review && l.id !== removed.id)
                              .map((l) => ({
                                id: l.id,
                                url: l.url,
                                label: l.label,
                                is_review: false,
                              })),
                          })
                        }
                      />
                    </div>
                  )}

                  {canComment && (
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setRequestDragging(true);
                      }}
                      onDragLeave={(e) => {
                        if (e.currentTarget === e.target) setRequestDragging(false);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setRequestDragging(false);
                        const dropped = extractDroppedFiles(e);
                        if (dropped.length > 0) uploadMut.mutate(dropped);
                      }}
                      onPaste={(e) => {
                        const pasted = extractClipboardFiles(e);
                        if (pasted.length > 0) {
                          e.preventDefault();
                          uploadMut.mutate(pasted);
                        }
                      }}
                      tabIndex={0}
                      className={cn(
                        "flex flex-wrap items-center gap-3 rounded-[10px] border-2 border-dashed p-2.5 outline-none transition-colors focus:border-primary",
                        requestDragging ? "border-primary bg-primary/5" : "border-border",
                      )}
                    >
                      <button
                        type="button"
                        disabled={uploadMut.isPending}
                        onClick={() => uploadRef.current?.click()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:border-primary disabled:opacity-50"
                      >
                        <Paperclip size={13} />
                        {uploadMut.isPending ? "Uploading..." : "Attach files"}
                      </button>
                      <input
                        ref={uploadRef}
                        type="file"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          const files = Array.from(e.target.files ?? []);
                          e.target.value = "";
                          if (files.length > 0) uploadMut.mutate(files);
                        }}
                      />
                      <span className="text-xs tabular-nums text-muted-foreground">
                        Drop, paste, or upload · {formatBytes(ticket.attachment_used_bytes)} of{" "}
                        {formatBytes(ticket.attachment_limit_bytes)}
                      </span>
                    </div>
                  )}

                  {activeRequestUploads.length > 0 && (
                    <UploadingFilesList items={activeRequestUploads} onCancel={cancelActiveUpload} />
                  )}

                  {requestAttachments.length > 0 && (
                    <div className="flex flex-col gap-2">
                      {requestAttachments.map((att) => (
                        <TicketAttachmentItem
                          key={att.id}
                          attachment={att}
                          onDownload={(a) => void handleDownload(a)}
                          onRemove={
                            canRemoveAttachment(att)
                              ? (a) => {
                                  if (window.confirm(`Remove "${a.file_name}"?`)) {
                                    deleteAttachmentMut.mutate(a.id);
                                  }
                                }
                              : undefined
                          }
                          removePending={deleteAttachmentMut.isPending}
                          onLabelSave={
                            canRemoveAttachment(att)
                              ? (a, label) =>
                                  attachmentLabelMut.mutate({
                                    attachmentId: a.id,
                                    label,
                                  })
                              : undefined
                          }
                          labelPending={attachmentLabelMut.isPending}
                        />
                      ))}
                    </div>
                  )}
                </section>

                <section className="flex flex-col gap-4 border-t border-border pt-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className={SECTION_LABEL_CLASS}>Discussion</h3>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {publicComments.length} update{publicComments.length === 1 ? "" : "s"}
                    </span>
                  </div>

                  <div className="flex flex-col gap-2.5">
                    {publicComments.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No updates yet.</p>
                    ) : (
                      publicComments.map((c) => (
                        <div
                          key={c.id}
                          data-comment-id={c.id}
                          className={cn(
                            "flex flex-col gap-2 rounded-[10px] border border-border bg-[var(--sp-card-bg)] p-3.5 transition-shadow",
                            highlightedCommentId === c.id && "ring-2 ring-primary",
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-foreground">{c.author_name}</span>
                              <span className="rounded-[10px] border border-border px-2 py-0.5 text-xs font-medium text-muted-foreground">
                                {roleLabel(c.author_role)}
                              </span>
                              {reviewFeedbackComment?.id === c.id && (
                                <span className="rounded-[10px] border border-affair/50 px-2 py-0.5 text-xs font-semibold text-affair dark:border-primary/50 dark:text-primary">
                                  Review
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="tabular-nums text-muted-foreground">
                                {formatTicketDateTime(c.created_at)}
                              </span>
                              {canComment && (
                                <button
                                  type="button"
                                  onClick={() => startReply(c)}
                                  className="inline-flex items-center gap-1 rounded-[10px] px-2 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                >
                                  <Reply size={12} />
                                  Reply
                                </button>
                              )}
                            </div>
                          </div>
                          {c.parent_comment_id && (
                            <button
                              type="button"
                              onClick={() => jumpToComment(c.parent_comment_id!)}
                              className="flex flex-col items-start gap-0.5 rounded-[10px] border-l-2 border-primary bg-background/70 px-3 py-1.5 text-left text-xs transition-colors hover:bg-background"
                            >
                              <span className="font-semibold text-foreground">
                                Replying to {c.parent_author_name || "earlier comment"}
                              </span>
                              {c.parent_body_preview && (
                                <span className="break-words text-muted-foreground">
                                  {c.parent_body_preview}
                                </span>
                              )}
                            </button>
                          )}
                          <p className="whitespace-pre-wrap text-sm text-foreground">{c.body}</p>
                          {c.attachments.length > 0 && (
                            <div className="flex flex-col gap-2">
                              {c.attachments.map((att) => (
                                <TicketAttachmentItem
                                  key={att.id}
                                  attachment={att}
                                  onDownload={(a) => void handleDownload(a)}
                                  onRemove={
                                    canRemoveAttachment(att)
                                      ? (a) => {
                                          if (window.confirm(`Remove "${a.file_name}"?`)) {
                                            deleteAttachmentMut.mutate(a.id);
                                          }
                                        }
                                      : undefined
                                  }
                                  removePending={deleteAttachmentMut.isPending}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  {canComment && (
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setReplyDragging(true);
                      }}
                      onDragLeave={(e) => {
                        if (e.currentTarget === e.target) setReplyDragging(false);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setReplyDragging(false);
                        const dropped = extractDroppedFiles(e);
                        if (dropped.length > 0) {
                          setReplyFiles((prev) => [...prev, ...dropped]);
                        }
                      }}
                      className={cn(
                        "flex flex-col gap-2.5 rounded-[10px] border-2 bg-[var(--sp-card-bg)] p-3 transition-colors",
                        replyDragging ? "border-primary bg-primary/5" : "border-border",
                      )}
                    >
                      {replyToComment && (
                        <div className="flex items-start justify-between gap-2 rounded-[10px] border border-primary/40 bg-primary/5 px-3 py-2 text-xs">
                          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="font-semibold text-foreground">
                              Replying to {replyToComment.author_name}
                            </span>
                            <span className="break-words text-muted-foreground">
                              {replyToComment.preview}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setReplyToComment(null)}
                            aria-label="Cancel reply"
                            className="shrink-0 rounded-[10px] p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      )}
                      <textarea
                        ref={replyTextareaRef}
                        rows={3}
                        value={reply}
                        onChange={(e) => setReply(e.target.value)}
                        onPaste={(e) => {
                          const pasted = extractClipboardFiles(e);
                          if (pasted.length > 0) {
                            e.preventDefault();
                            setReplyFiles((prev) => [...prev, ...pasted]);
                            toast.success(`Pasted ${pasted.length} file${pasted.length === 1 ? "" : "s"}`);
                          }
                        }}
                        placeholder={
                          replyToComment
                            ? `Reply to ${replyToComment.author_name}`
                            : "Write a reply or paste/drop files"
                        }
                        className="w-full resize-none bg-transparent text-sm text-foreground outline-none"
                      />
                      <PendingFilesList
                        files={replyFiles}
                        disabled={commentMut.isPending}
                        progressByIndex={
                          commentMut.isPending || Object.keys(replyUploadProgress).length > 0
                            ? replyUploadProgress
                            : undefined
                        }
                        canceledIndices={replyCanceledIndices}
                        onCancel={(idx) => {
                          replyControllersRef.current.get(idx)?.abort();
                          setReplyCanceledIndices((prev) => ({ ...prev, [idx]: true }));
                        }}
                        onRemove={(idx) =>
                          setReplyFiles((prev) => prev.filter((_, i) => i !== idx))
                        }
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => replyFileRef.current?.click()}
                            className={cn(
                              "inline-flex h-8 items-center gap-1 rounded-[10px] border px-2.5 text-xs font-medium transition-colors",
                              replyFiles.length > 0
                                ? "border-primary bg-primary/10 text-primary"
                                : "border-border text-muted-foreground hover:border-primary hover:text-foreground",
                            )}
                          >
                            <Paperclip size={13} />
                            Attach{replyFiles.length > 0 ? ` (${replyFiles.length})` : ""}
                          </button>
                          <input
                            ref={replyFileRef}
                            type="file"
                            multiple
                            className="hidden"
                            onChange={(e) => {
                              const picked = Array.from(e.target.files ?? []);
                              e.target.value = "";
                              if (picked.length > 0) {
                                setReplyFiles((prev) => [...prev, ...picked]);
                              }
                            }}
                          />
                        </div>
                        <button
                          type="button"
                          disabled={
                            commentMut.isPending ||
                            (!reply.trim() && replyFiles.length === 0)
                          }
                          onClick={() => commentMut.mutate()}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[10px] bg-primary px-3.5 text-xs font-bold text-primary-foreground hover:opacity-90 disabled:opacity-50"
                        >
                          <MessageSquare size={13} />
                          {commentMut.isPending
                            ? replyFiles.length > 0
                              ? "Uploading..."
                              : "Sending..."
                            : "Send"}
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              </div>

              {/* Right Read-Only Details Rail */}
              <aside className="flex flex-col gap-5 bg-[var(--sp-card-bg)] p-6">
                <div className="flex flex-col gap-3">
                  <h3 className={SECTION_LABEL_CLASS}>Details</h3>
                  <dl className="flex flex-col gap-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Status</dt>
                      <dd>
                        <span
                          className={cn(
                            "rounded-[10px] border px-2 py-0.5 text-xs font-semibold",
                            STATUS_PILL_CLASS[ticket.status],
                          )}
                        >
                          {TICKET_STATUS_LABEL[ticket.status]}
                        </span>
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Priority</dt>
                      <dd>
                        <span
                          className={cn(
                            "rounded-[10px] border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide",
                            PRIORITY_PILL_CLASS[ticket.priority],
                          )}
                        >
                          {TICKET_PRIORITY_LABEL[ticket.priority]}
                        </span>
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Expected by</dt>
                      <dd
                        className={cn(
                          "font-bold tabular-nums",
                          ticket.expected_date
                            ? "text-affair dark:text-primary"
                            : "text-muted-foreground",
                        )}
                      >
                        {ticket.expected_date
                          ? formatTicketDate(ticket.expected_date)
                          : "Not set"}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Needed by</dt>
                      <dd className="tabular-nums text-foreground">
                        {ticket.needed_by_date
                          ? formatTicketDate(ticket.needed_by_date)
                          : "Not set"}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Reviewer</dt>
                      <dd className="font-semibold text-foreground">
                        {ticket.reviewer_name ?? "None"}
                      </dd>
                    </div>
                  </dl>
                </div>

                {ticket.labels.length > 0 && (
                  <div className="flex flex-col gap-2 border-t border-border pt-4">
                    <h3 className={SECTION_LABEL_CLASS}>Labels</h3>
                    <div className="flex flex-wrap gap-1.5">
                      {ticket.labels.map((lbl) => (
                        <span
                          key={lbl}
                          className={LABEL_PILL_CLASS}
                        >
                          {lbl}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-2.5 border-t border-border pt-4">
                  <h3 className={SECTION_LABEL_CLASS}>Linked Docs</h3>
                  {ticket.linked_articles.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No docs linked yet.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {ticket.linked_articles.map((doc) => (
                        <Link
                          key={doc.id}
                          to="/docs"
                          search={{ slug: doc.slug } as never}
                          onClick={onClose}
                          className="flex items-center gap-2 rounded-[10px] border border-border bg-background p-2.5 text-xs font-bold text-foreground transition-colors hover:border-primary"
                        >
                          <FileText size={13} className="shrink-0 text-affair dark:text-primary" />
                          <span>{doc.title}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </aside>
            </div>
          </>
        )}
      </div>
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(drawer, document.body);
}
