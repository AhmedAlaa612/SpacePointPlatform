import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  FileText,
  MessageSquare,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Plus,
  Reply,
  RotateCcw,
  Send,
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
  applyDevTicketWorkflowActionApi,
  deleteDevTicketApi,
  deleteDevTicketAttachmentApi,
  downloadDevAttachmentApi,
  getDevReviewersApi,
  getDevTicketApi,
  getDevTicketLabelsApi,
  getDevTimeCategoriesApi,
  markDevTicketReadApi,
  replaceDevTicketTimeEntriesApi,
  requestDevTicketClarificationApi,
  reviewDevTicketApi,
  updateDevTicketApi,
  updateDevTicketAttachmentLabelApi,
  uploadDevTicketAttachmentApi,
} from "@/api/devTickets";
import { getPortalDocsArticlesApi } from "@/api/portalDocs";
import type {
  DevAttachment,
  DevTicketLinkInput,
  DevTicketUpdatePayload,
  DevTicketWorkflowPayload,
  ReviewDecision,
  TicketPriority,
  TicketStatus,
} from "@/types/devTickets";
import {
  TICKET_PRIORITY_LABEL,
  TICKET_PRIORITY_ORDER,
  TICKET_STATUS_LABEL,
  TICKET_STATUS_ORDER,
  TICKET_TYPE_LABEL,
} from "@/types/devTickets";
import {
  formatBytes,
  formatDurationMinutes,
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
const INPUT_CLASS =
  "h-9 w-full rounded-[10px] border-2 border-border bg-transparent px-3 text-xs text-foreground outline-none focus:border-affair dark:focus:border-primary";

const NEXT_STAGE_CTA: Partial<
  Record<TicketStatus, { label: string; target: TicketStatus }>
> = {
  submitted: { label: "Add to Queue", target: "queue" },
  queue: { label: "Start Work", target: "under_dev" },
  under_dev: { label: "Send to Review", target: "under_review" },
  under_review: { label: "Mark Resolved", target: "resolved" },
  resolved: { label: "Reopen", target: "under_dev" },
};

export function TicketDetailDrawer({
  ticketId,
  onClose,
  onDeleted,
}: {
  ticketId: string | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { user, isAdmin } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();

  const [editing, setEditing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showContext, setShowContext] = useState(false);
  const [showReads, setShowReads] = useState(true);

  // Inline stage action bar (below header)
  const [stageAction, setStageAction] = useState<TicketStatus | null>(null);
  const [stagePriority, setStagePriority] = useState<TicketPriority>("medium");
  const [stageReviewerId, setStageReviewerId] = useState("");
  const [stageNote, setStageNote] = useState("");
  const [stageDocIds, setStageDocIds] = useState<string[]>([]);
  const [stageDocSearch, setStageDocSearch] = useState("");
  const [stageLinks, setStageLinks] = useState<DevTicketLinkInput[]>([]);
  const [stageFiles, setStageFiles] = useState<File[]>([]);
  const [stageUploadProgress, setStageUploadProgress] = useState<Record<number, number>>({});
  const [stageCanceledIndices, setStageCanceledIndices] = useState<Record<number, boolean>>({});
  const [stageDragging, setStageDragging] = useState(false);
  const [requestDragging, setRequestDragging] = useState(false);
  const [commentDragging, setCommentDragging] = useState(false);
  const [commentUploadProgress, setCommentUploadProgress] = useState<Record<number, number>>({});
  const [commentCanceledIndices, setCommentCanceledIndices] = useState<Record<number, boolean>>({});
  const [activeRequestUploads, setActiveRequestUploads] = useState<ActiveUploadItem[]>([]);
  const [activeResolutionUploads, setActiveResolutionUploads] = useState<ActiveUploadItem[]>([]);

  // Review + Resolution editing
  const [reviewNote, setReviewNote] = useState("");
  const [editingResolution, setEditingResolution] = useState(false);
  const [resolutionDraft, setResolutionDraft] = useState("");

  // Unified composer
  const [commentAudience, setCommentAudience] = useState<"public" | "internal">("public");
  const [flagClarification, setFlagClarification] = useState(false);
  const [commentBody, setCommentBody] = useState("");
  const [commentFiles, setCommentFiles] = useState<File[]>([]);
  const [replyToComment, setReplyToComment] = useState<{
    id: string;
    author_name: string;
    preview: string;
    is_internal: boolean;
  } | null>(null);
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);

  // Labels & Docs linking
  const [addingLabel, setAddingLabel] = useState(false);
  const [labelDraft, setLabelDraft] = useState("");
  const [linkingDoc, setLinkingDoc] = useState(false);
  const [docSearch, setDocSearch] = useState("");

  // Time logging
  const [addingTime, setAddingTime] = useState(false);
  const [newTimeLabel, setNewTimeLabel] = useState("Planning");
  const [newTimeHours, setNewTimeHours] = useState("0.5");

  const commentFileRef = useRef<HTMLInputElement>(null);
  const commentTextareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const requestFileRef = useRef<HTMLInputElement>(null);
  const resolutionFileRef = useRef<HTMLInputElement>(null);
  const stageFileRef = useRef<HTMLInputElement>(null);
  const uploadControllersRef = useRef<Map<string, AbortController>>(new Map());
  const commentControllersRef = useRef<Map<number, AbortController>>(new Map());
  const stageControllersRef = useRef<Map<number, AbortController>>(new Map());
  const stageCanceledRef = useRef<Set<number>>(new Set());

  const cancelActiveUpload = (id: string, isResolution: boolean) => {
    uploadControllersRef.current.get(id)?.abort();
    uploadControllersRef.current.delete(id);
    const setList = isResolution ? setActiveResolutionUploads : setActiveRequestUploads;
    setList((prev) =>
      prev.map((row) => (row.id === id ? { ...row, status: "canceled" } : row)),
    );
    window.setTimeout(() => {
      setList((prev) => prev.filter((row) => row.id !== id));
    }, 1500);
  };

  useEffect(() => {
    const upCtrls = uploadControllersRef.current;
    const cmCtrls = commentControllersRef.current;
    const stCtrls = stageControllersRef.current;
    return () => {
      upCtrls.forEach((ctrl) => ctrl.abort());
      upCtrls.clear();
      cmCtrls.forEach((ctrl) => ctrl.abort());
      cmCtrls.clear();
      stCtrls.forEach((ctrl) => ctrl.abort());
      stCtrls.clear();
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    };
  }, [ticketId]);

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ["dev-tickets"] });
  };

  const { data: ticket, isLoading, isError } = useQuery({
    queryKey: ["dev-tickets", "detail", ticketId ?? "none"],
    queryFn: () => getDevTicketApi(ticketId!),
    enabled: !!ticketId,
  });

  const { data: reviewers = [], isLoading: reviewersLoading } = useQuery({
    queryKey: ["dev-tickets", "reviewers"],
    queryFn: getDevReviewersApi,
    enabled: !!ticketId && !!ticket?.can_manage,
    staleTime: 60_000,
  });

  const { data: timeCategories = ["Planning", "Design", "Coding", "Testing"] } = useQuery({
    queryKey: ["dev-tickets", "time-categories"],
    queryFn: getDevTimeCategoriesApi,
    enabled: !!ticketId && !!ticket?.can_manage,
    staleTime: 60_000,
  });

  const { data: savedLabels = [] } = useQuery({
    queryKey: ["dev-tickets", "labels"],
    queryFn: getDevTicketLabelsApi,
    enabled: !!ticketId && !!ticket?.can_manage,
    staleTime: 60_000,
  });

  const docPickerQuery =
    stageAction === "under_review" || stageAction === "resolved" ? stageDocSearch : docSearch;

  const { data: allDocs = [] } = useQuery({
    queryKey: ["portal-docs", "picker", docPickerQuery],
    queryFn: () => getPortalDocsArticlesApi({ q: docPickerQuery.trim() || undefined }),
    enabled:
      !!ticketId &&
      (linkingDoc || stageAction === "under_review" || stageAction === "resolved"),
    staleTime: 15_000,
  });

  // Mark read on open
  useEffect(() => {
    if (!ticketId) return;
    let cancelled = false;
    markDevTicketReadApi(ticketId)
      .then(() => {
        if (cancelled) return;
        void qc.invalidateQueries({ queryKey: ["dev-tickets", "unread-summary"] });
        void qc.invalidateQueries({ queryKey: ["dev-tickets", "mine"] });
        void qc.invalidateQueries({ queryKey: ["dev-tickets", "board"] });
        void qc.invalidateQueries({ queryKey: ["dev-tickets", "paged"] });
        void qc.invalidateQueries({ queryKey: ["dev-tickets", "detail", ticketId] });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [ticketId, qc]);

  // Reset local states on ticket change
  useEffect(() => {
    if (!ticketId) return;
    setEditing(false);
    setMenuOpen(false);
    setShowContext(false);
    setShowReads(true);
    setStageAction(null);
    setStageNote("");
    setStageReviewerId("");
    setStageDocIds([]);
    setStageDocSearch("");
    setStageLinks([]);
    setStageFiles([]);
    setStageUploadProgress({});
    setStageCanceledIndices({});
    stageCanceledRef.current.clear();
    setStageDragging(false);
    setRequestDragging(false);
    setCommentDragging(false);
    setCommentUploadProgress({});
    setCommentCanceledIndices({});
    setActiveRequestUploads([]);
    setActiveResolutionUploads([]);
    setReviewNote("");
    setEditingResolution(false);
    setResolutionDraft("");
    setCommentAudience("public");
    setFlagClarification(false);
    setCommentBody("");
    setCommentFiles([]);
    setReplyToComment(null);
    setHighlightedCommentId(null);
    setAddingLabel(false);
    setLabelDraft("");
    setLinkingDoc(false);
    setDocSearch("");
    setAddingTime(false);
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

  const patchMut = useMutation({
    mutationFn: (payload: DevTicketUpdatePayload) => updateDevTicketApi(ticketId!, payload),
    onSuccess: () => invalidateAll(),
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not update the ticket")),
  });

  const deleteMut = useMutation({
    mutationFn: () => deleteDevTicketApi(ticketId!),
    onSuccess: () => {
      invalidateAll();
      toast.success("Ticket deleted");
      onDeleted();
    },
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not delete the ticket")),
  });

  const workflowMut = useMutation({
    mutationFn: async (vars: {
      payload: DevTicketWorkflowPayload;
      files?: File[];
    }) => {
      const uploadList = [...(vars.files ?? [])];
      if (uploadList.length > 0) {
        const init: Record<number, number> = {};
        uploadList.forEach((_, idx) => {
          init[idx] = 0;
        });
        setStageUploadProgress(init);
        setStageCanceledIndices({});
        stageCanceledRef.current.clear();
      }
      const updated = await applyDevTicketWorkflowActionApi(ticketId!, vars.payload);
      const failed: string[] = [];
      let canceledCount = 0;
      for (let idx = 0; idx < uploadList.length; idx += 1) {
        if (stageCanceledRef.current.has(idx)) {
          canceledCount += 1;
          continue;
        }
        const file = uploadList[idx];
        const ctrl = new AbortController();
        stageControllersRef.current.set(idx, ctrl);
        try {
          await uploadDevTicketAttachmentApi(
            ticketId!,
            file,
            undefined,
            undefined,
            true,
            (pct) => setStageUploadProgress((prev) => ({ ...prev, [idx]: pct })),
            ctrl.signal,
          );
        } catch (err) {
          if (isUploadAborted(err)) {
            canceledCount += 1;
          } else {
            failed.push(file.name);
          }
        } finally {
          stageControllersRef.current.delete(idx);
        }
      }
      return { updated, failed, canceledCount };
    },
    onSuccess: ({ failed, canceledCount }, { payload }) => {
      invalidateAll();
      setStageAction(null);
      setStageNote("");
      setStageReviewerId("");
      setStageDocIds([]);
      setStageDocSearch("");
      setStageLinks([]);
      setStageFiles([]);
      setStageUploadProgress({});
      setStageCanceledIndices({});
      const targetStatus =
        payload.action === "move"
          ? payload.target_status
          : payload.action === "queue"
            ? "queue"
            : payload.action === "start"
              ? "under_dev"
              : payload.action === "review"
                ? "under_review"
                : "resolved";
      if (failed.length > 0) {
        toast.error(
          `Moved to ${TICKET_STATUS_LABEL[targetStatus]}, failed uploads: ${failed.join(", ")}`,
        );
      } else if (canceledCount > 0) {
        toast.success(
          `Moved to ${TICKET_STATUS_LABEL[targetStatus]} (${canceledCount} upload canceled)`,
        );
      } else {
        toast.success(`Moved to ${TICKET_STATUS_LABEL[targetStatus]}`);
      }
    },
    onError: (e) => {
      setStageUploadProgress({});
      setStageCanceledIndices({});
      toast.error(ticketErrorDetail(e, "Could not update ticket stage"));
    },
  });

  const reviewMut = useMutation({
    mutationFn: (vars: { decision: ReviewDecision; feedback_note: string }) =>
      reviewDevTicketApi(ticketId!, vars),
    onSuccess: (_data, vars) => {
      setReviewNote("");
      invalidateAll();
      toast.success(vars.decision === "approved" ? "Approved" : "Changes requested");
    },
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not save review decision")),
  });

  const commentMut = useMutation({
    mutationFn: async () => {
      const filesToUpload = [...commentFiles];
      if (filesToUpload.length > 0) {
        const init: Record<number, number> = {};
        filesToUpload.forEach((_, idx) => {
          init[idx] = 0;
        });
        setCommentUploadProgress(init);
        setCommentCanceledIndices({});
      }
      const body = commentBody.trim() || "Attached files";
      const created = flagClarification
        ? await requestDevTicketClarificationApi(ticketId!, body)
        : await addDevTicketCommentApi(ticketId!, {
            body,
            is_internal: replyToComment?.is_internal ? true : commentAudience === "internal",
            parent_comment_id: replyToComment?.id ?? null,
          });
      const failed: string[] = [];
      let canceledCount = 0;
      await Promise.all(
        filesToUpload.map(async (file, idx) => {
          const ctrl = new AbortController();
          commentControllersRef.current.set(idx, ctrl);
          try {
            await uploadDevTicketAttachmentApi(
              ticketId!,
              file,
              created.id,
              undefined,
              false,
              (pct) => setCommentUploadProgress((prev) => ({ ...prev, [idx]: pct })),
              ctrl.signal,
            );
          } catch (err) {
            if (isUploadAborted(err)) {
              canceledCount += 1;
            } else {
              failed.push(file.name);
            }
          } finally {
            commentControllersRef.current.delete(idx);
          }
        }),
      );
      return { failed, canceledCount, wasClarification: flagClarification };
    },
    onSuccess: ({ failed, canceledCount, wasClarification }) => {
      setCommentBody("");
      setCommentFiles([]);
      setReplyToComment(null);
      setCommentUploadProgress({});
      setCommentCanceledIndices({});
      setFlagClarification(false);
      if (commentFileRef.current) commentFileRef.current.value = "";
      invalidateAll();
      if (wasClarification) toast.success("Clarification request sent");
      if (failed.length > 0) {
        toast.error(`Comment sent, failed uploads: ${failed.join(", ")}`);
      } else if (canceledCount > 0) {
        toast.success(`Comment sent (${canceledCount} upload canceled)`);
      }
    },
    onError: (e) => {
      setCommentUploadProgress({});
      setCommentCanceledIndices({});
      toast.error(ticketErrorDetail(e, "Could not send message"));
    },
  });

  const uploadMut = useMutation({
    mutationFn: async ({ files, isResolution }: { files: File[]; isResolution: boolean }) => {
      const setList = isResolution ? setActiveResolutionUploads : setActiveRequestUploads;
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
      setList((prev) => [...prev, ...batch.map((b) => b.item)]);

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
              isResolution,
              (pct) => {
                setList((prev) =>
                  prev.map((row) =>
                    row.id === item.id
                      ? { ...row, percent: pct, status: pct >= 100 ? "saving" : "uploading" }
                      : row,
                  ),
                );
              },
              ctrl.signal,
            );
            setList((prev) => prev.filter((row) => row.id !== item.id));
          } catch (err) {
            if (isUploadAborted(err)) {
              canceledCount += 1;
            } else {
              failed.push(file.name);
              setList((prev) =>
                prev.map((row) => (row.id === item.id ? { ...row, status: "error" } : row)),
              );
              window.setTimeout(() => {
                setList((prev) => prev.filter((row) => row.id !== item.id));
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
      if (requestFileRef.current) requestFileRef.current.value = "";
      if (resolutionFileRef.current) resolutionFileRef.current.value = "";
      invalidateAll();
      if (failed.length > 0) {
        toast.error(`Failed uploads: ${failed.join(", ")}`);
      } else if (canceledCount > 0) {
        toast.success("Upload canceled");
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
      invalidateAll();
      toast.success("Attachment removed");
    },
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not remove attachment")),
  });

  const attachmentLabelMut = useMutation({
    mutationFn: (vars: { attachmentId: string; label: string | null }) =>
      updateDevTicketAttachmentLabelApi(ticketId!, vars.attachmentId, vars.label),
    onSuccess: () => invalidateAll(),
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not update attachment label")),
  });

  const timeMut = useMutation({
    mutationFn: (entries: { category_label: string; minutes: number }[]) =>
      replaceDevTicketTimeEntriesApi(ticketId!, entries),
    onSuccess: () => {
      invalidateAll();
      setAddingTime(false);
    },
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not save time entries")),
  });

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
    const matches = (ticket?.comments ?? []).filter(
      (c) =>
        !c.is_internal &&
        c.body.trim() === feedback &&
        (!ticket?.reviewed_by_user_id || c.author_user_id === ticket.reviewed_by_user_id),
    );
    return matches.length > 0 ? matches[matches.length - 1] : null;
  }, [ticket?.comments, ticket?.review_feedback, ticket?.reviewed_by_user_id]);

  if (!ticketId) return null;

  const previewText = (text: string, max = 110) => {
    const clean = text.replace(/\s+/g, " ").trim();
    return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}...` : clean;
  };

  const startReply = (target: {
    id: string;
    author_name: string;
    body: string;
    is_internal: boolean;
  }) => {
    setReplyToComment({
      id: target.id,
      author_name: target.author_name,
      preview: previewText(target.body),
      is_internal: target.is_internal,
    });
    if (target.is_internal) {
      setCommentAudience("internal");
      setFlagClarification(false);
    }
    window.setTimeout(() => {
      commentTextareaRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      commentTextareaRef.current?.focus();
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
    isAdmin ||
    (ticket?.can_manage === true && att.is_resolution) ||
    att.uploaded_by_user_id === user?.id;

  const openStageAction = (target: TicketStatus) => {
    if (!ticket) return;
    if (target === "under_dev" && ticket.status !== "resolved") {
      workflowMut.mutate({ payload: { action: "move", target_status: "under_dev" } });
      return;
    }
    setStageAction(target);
    setStagePriority(ticket.priority);
    const defaultReviewer =
      ticket.reviewer_user_id ??
      (reviewers.some((r) => r.id === ticket.reporter_user_id)
        ? ticket.reporter_user_id
        : "");
    setStageReviewerId(defaultReviewer);
    setStageNote("");
    setStageDocIds(ticket.linked_articles.map((a) => a.id));
    setStageDocSearch("");
    setStageLinks([]);
    setStageFiles([]);
  };

  const submitStageAction = () => {
    if (!stageAction) return;
    const payload: Extract<DevTicketWorkflowPayload, { action: "move" }> = {
      action: "move",
      target_status: stageAction,
    };
    if (stageAction === "queue") payload.priority = stagePriority;
    if (stageAction === "under_review") {
      payload.reviewer_user_id = stageReviewerId;
      payload.note = stageNote.trim();
      payload.linked_article_ids = stageDocIds;
      if (stageLinks.length > 0) payload.links = stageLinks;
    }
    if (stageAction === "resolved") {
      payload.note = stageNote.trim();
      payload.linked_article_ids = stageDocIds;
      if (stageLinks.length > 0) payload.links = stageLinks;
    }
    workflowMut.mutate({
      payload,
      files:
        stageAction === "under_review" || stageAction === "resolved" ? stageFiles : undefined,
    });
  };

  const cyclePriority = () => {
    if (!ticket) return;
    const idx = TICKET_PRIORITY_ORDER.indexOf(ticket.priority);
    const next = TICKET_PRIORITY_ORDER[(idx + 1) % TICKET_PRIORITY_ORDER.length];
    patchMut.mutate({ priority: next });
  };

  const addLabel = (raw: string) => {
    if (!ticket) return;
    const clean = raw.trim().slice(0, 40);
    if (!clean || ticket.labels.some((l) => l.toLowerCase() === clean.toLowerCase())) return;
    patchMut.mutate({ labels: [...ticket.labels, clean] });
    setLabelDraft("");
    setAddingLabel(false);
  };

  const removeLabel = (lbl: string) => {
    if (!ticket) return;
    patchMut.mutate({ labels: ticket.labels.filter((l) => l !== lbl) });
  };

  const toggleLinkedDoc = (articleId: string) => {
    if (!ticket) return;
    const cur = ticket.linked_articles.map((a) => a.id);
    const next = cur.includes(articleId)
      ? cur.filter((id) => id !== articleId)
      : [...cur, articleId];
    patchMut.mutate({ linked_article_ids: next });
  };

  const adjustTimeEntry = (categoryLabel: string, deltaMinutes: number) => {
    if (!ticket) return;
    const current = ticket.time_entries.map((te) => ({
      category_label: te.category_label,
      minutes: te.minutes,
    }));
    const idx = current.findIndex(
      (te) => te.category_label.toLowerCase() === categoryLabel.toLowerCase(),
    );
    if (idx < 0) {
      if (deltaMinutes > 0) current.push({ category_label: categoryLabel, minutes: deltaMinutes });
    } else {
      const nextMin = current[idx].minutes + deltaMinutes;
      if (nextMin <= 0) current.splice(idx, 1);
      else current[idx].minutes = nextMin;
    }
    timeMut.mutate(current);
  };

  const addNewTimeEntry = () => {
    if (!ticket) return;
    const label = newTimeLabel.trim().slice(0, 40);
    const hours = parseFloat(newTimeHours);
    if (!label || !Number.isFinite(hours) || hours <= 0) return;
    const minutes = Math.max(1, Math.round(hours * 60));
    const current = ticket.time_entries
      .filter((te) => te.category_label.toLowerCase() !== label.toLowerCase())
      .map((te) => ({ category_label: te.category_label, minutes: te.minutes }));
    current.push({ category_label: label, minutes });
    timeMut.mutate(current);
  };

  const contextEntries = Object.entries(ticket?.context_meta ?? {}).filter(
    ([, v]) => v !== null && v !== undefined && v !== "",
  );
  const nextCta = ticket ? NEXT_STAGE_CTA[ticket.status] : undefined;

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
            {/* Sticky Header */}
            <div className="flex flex-col gap-3 border-b border-border bg-[var(--sp-card-bg)] px-4 py-4 sm:px-6">
              {/* Row 1: Meta pills + pinned utility icons */}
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
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setMenuOpen((v) => !v)}
                      aria-label="More actions"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-border text-muted-foreground hover:border-primary hover:text-foreground"
                    >
                      <MoreHorizontal size={16} />
                    </button>
                    {menuOpen && (
                      <div className="absolute right-0 top-10 z-50 w-52 overflow-hidden rounded-[10px] border border-border bg-popover p-1.5 text-popover-foreground shadow-xl">
                        {ticket.can_edit && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(true);
                              setMenuOpen(false);
                            }}
                            className="flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left text-xs font-medium hover:bg-muted"
                          >
                            <Pencil size={13} /> Edit request
                          </button>
                        )}
                        {ticket.can_manage && (
                          <div className="my-1 border-t border-border pt-1">
                            <p className="px-3 py-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                              Move to stage
                            </p>
                            {TICKET_STATUS_ORDER.filter((s) => s !== ticket.status).map((s) => (
                              <button
                                key={s}
                                type="button"
                                onClick={() => {
                                  setMenuOpen(false);
                                  openStageAction(s);
                                }}
                                className="flex w-full items-center justify-between rounded-[10px] px-3 py-1.5 text-left text-xs hover:bg-muted"
                              >
                                {TICKET_STATUS_LABEL[s]}
                              </button>
                            ))}
                          </div>
                        )}
                        {ticket.can_delete && (
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              if (
                                window.confirm(
                                  "Delete this ticket and its comments and attachments? This cannot be undone.",
                                )
                              ) {
                                deleteMut.mutate();
                              }
                            }}
                            className="flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                          >
                            <Trash2 size={13} /> Delete ticket
                          </button>
                        )}
                      </div>
                    )}
                  </div>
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

                {ticket.can_manage && nextCta && (
                  <div className="flex flex-wrap items-center gap-2 md:shrink-0">
                    <button
                      type="button"
                      disabled={workflowMut.isPending}
                      onClick={() => openStageAction(nextCta.target)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-primary px-4 text-xs font-bold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      {nextCta.label}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Inline Stage Confirmation Bar */}
            {stageAction && ticket.can_manage && (
              <div className="flex flex-col gap-3 border-b border-border bg-secondary/40 px-4 py-4 sm:px-6">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                    Move to {TICKET_STATUS_LABEL[stageAction]}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStageAction(null)}
                    className="text-xs font-medium text-muted-foreground hover:text-foreground"
                  >
                    Cancel
                  </button>
                </div>

                {stageAction === "queue" && (
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Priority
                    </label>
                    <select
                      value={stagePriority}
                      onChange={(e) => setStagePriority(e.target.value as TicketPriority)}
                      className={cn(INPUT_CLASS, "w-44")}
                    >
                      {TICKET_PRIORITY_ORDER.map((p) => (
                        <option key={p} value={p}>
                          {TICKET_PRIORITY_LABEL[p]}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {stageAction === "under_review" && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <label className={SECTION_LABEL_CLASS}>Reviewer (Ops or Admin)</label>
                      <select
                        value={stageReviewerId}
                        disabled={reviewersLoading}
                        onChange={(e) => setStageReviewerId(e.target.value)}
                        className={INPUT_CLASS}
                      >
                        <option value="">Select a reviewer</option>
                        {reviewers.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.full_name} ({r.roles.map(roleLabel).join(", ")})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-col gap-1 sm:col-span-2">
                      <label className={SECTION_LABEL_CLASS}>Note for reviewer</label>
                      <textarea
                        rows={2}
                        value={stageNote}
                        onChange={(e) => setStageNote(e.target.value)}
                        placeholder="What should be tested or verified?"
                        className="w-full rounded-[10px] border-2 border-border bg-transparent px-3 py-2 text-sm text-foreground outline-none focus:border-affair dark:focus:border-primary"
                      />
                    </div>
                  </div>
                )}

                {stageAction === "resolved" && (
                  <div className="flex flex-col gap-2">
                    <label className={SECTION_LABEL_CLASS}>What changed</label>
                    <textarea
                      rows={2}
                      value={stageNote}
                      onChange={(e) => setStageNote(e.target.value)}
                      placeholder="Summary of what was completed or fixed"
                      className="w-full rounded-[10px] border-2 border-border bg-transparent px-3 py-2 text-sm text-foreground outline-none focus:border-affair dark:focus:border-primary"
                    />
                  </div>
                )}

                {(stageAction === "under_review" || stageAction === "resolved") && (
                  <div className="grid grid-cols-1 gap-4 rounded-[10px] border border-border bg-background/60 p-3 lg:grid-cols-2">
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className={SECTION_LABEL_CLASS}>Docs to attach</span>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            void navigate({
                              to: "/docs",
                              search: {
                                create: "1",
                                ticketId: ticket.id,
                                ticketNumber: ticket.ticket_number,
                              } as never,
                            });
                          }}
                          className="text-xs font-bold text-affair hover:underline dark:text-primary"
                        >
                          + New doc
                        </button>
                      </div>
                      <input
                        value={stageDocSearch}
                        onChange={(e) => setStageDocSearch(e.target.value)}
                        placeholder="Search documentation..."
                        className={cn(INPUT_CLASS, "h-8")}
                      />
                      <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                        {allDocs.length === 0 ? (
                          <span className="text-xs text-muted-foreground">No docs found.</span>
                        ) : (
                          allDocs.map((doc) => {
                            const selected = stageDocIds.includes(doc.id);
                            return (
                              <button
                                key={doc.id}
                                type="button"
                                onClick={() =>
                                  setStageDocIds((prev) =>
                                    prev.includes(doc.id)
                                      ? prev.filter((id) => id !== doc.id)
                                      : [...prev, doc.id],
                                  )
                                }
                                className={cn(
                                  "rounded-[10px] border px-2.5 py-1 text-xs font-medium transition-colors",
                                  selected
                                    ? "border-primary bg-primary/10 text-primary"
                                    : "border-border text-foreground hover:border-primary",
                                )}
                              >
                                {doc.title}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col gap-3">
                      <div className="flex flex-col gap-1.5">
                        <span className={SECTION_LABEL_CLASS}>Links (demo, PR, staging)</span>
                        <TicketLinksEditor
                          links={stageLinks}
                          editable
                          defaultExpanded
                          placeholderUrl="https://loom.com/share/..."
                          onAdd={(link) => setStageLinks((prev) => [...prev, link])}
                          onRemove={(idx) =>
                            setStageLinks((prev) => prev.filter((_, i) => i !== idx))
                          }
                        />
                      </div>

                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setStageDragging(true);
                        }}
                        onDragLeave={(e) => {
                          if (e.currentTarget === e.target) setStageDragging(false);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          setStageDragging(false);
                          const dropped = extractDroppedFiles(e);
                          if (dropped.length > 0) {
                            setStageFiles((prev) => [...prev, ...dropped]);
                          }
                        }}
                        onPaste={(e) => {
                          const pasted = extractClipboardFiles(e);
                          if (pasted.length > 0) {
                            e.preventDefault();
                            setStageFiles((prev) => [...prev, ...pasted]);
                            toast.success(`Pasted ${pasted.length} file${pasted.length === 1 ? "" : "s"}`);
                          }
                        }}
                        className={cn(
                          "flex flex-col gap-2 rounded-[10px] border-2 border-dashed p-2.5 transition-colors",
                          stageDragging
                            ? "border-primary bg-primary/5"
                            : "border-border",
                        )}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => stageFileRef.current?.click()}
                            className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:border-primary"
                          >
                            <Paperclip size={13} />
                            Attach files{stageFiles.length > 0 ? ` (${stageFiles.length})` : ""}
                          </button>
                          <span className="text-[11px] text-muted-foreground">
                            Drop, paste, or upload
                          </span>
                          <input
                            ref={stageFileRef}
                            type="file"
                            multiple
                            className="hidden"
                            onChange={(e) => {
                              const picked = Array.from(e.target.files ?? []);
                              e.target.value = "";
                              if (picked.length > 0) {
                                setStageFiles((prev) => [...prev, ...picked]);
                              }
                            }}
                          />
                        </div>
                        <PendingFilesList
                          files={stageFiles}
                          disabled={workflowMut.isPending}
                          progressByIndex={
                            workflowMut.isPending || Object.keys(stageUploadProgress).length > 0
                              ? stageUploadProgress
                              : undefined
                          }
                          canceledIndices={stageCanceledIndices}
                          onCancel={(idx) => {
                            stageCanceledRef.current.add(idx);
                            stageControllersRef.current.get(idx)?.abort();
                            setStageCanceledIndices((prev) => ({ ...prev, [idx]: true }));
                          }}
                          onRemove={(idx) =>
                            setStageFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      workflowMut.isPending ||
                      (stageAction === "under_review" &&
                        (!stageReviewerId || !stageNote.trim())) ||
                      (stageAction === "resolved" && !stageNote.trim())
                    }
                    onClick={submitStageAction}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-primary px-4 text-xs font-bold text-primary-foreground hover:opacity-90 disabled:opacity-50"
                  >
                    <Send size={13} />
                    {workflowMut.isPending
                      ? "Saving..."
                      : `Confirm ${TICKET_STATUS_LABEL[stageAction]}`}
                  </button>
                </div>
              </div>
            )}

            {/* Two-Column Scrollable Body */}
            <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[1fr_320px]">
              {/* LEFT: Story + Timeline (ZERO tabs) */}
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

                {/* Clarification Spotlight */}
                {ticket.needs_clarification && ticket.status !== "resolved" && (
                  <div className="flex items-start gap-2.5 rounded-[10px] border-2 border-affair bg-affair/10 p-4 text-sm text-foreground">
                    <AlertCircle size={16} className="mt-0.5 shrink-0 text-affair dark:text-primary" />
                    <div className="flex flex-col gap-1">
                      <span className="text-xs font-bold uppercase tracking-wider text-affair dark:text-primary">
                        Clarification Needed
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Waiting on reporter response. Reply clears this flag automatically.
                      </span>
                    </div>
                  </div>
                )}

                {/* Under Review Spotlight */}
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
                            <button
                              type="button"
                              onClick={() => startReply(reviewFeedbackComment)}
                              className="inline-flex items-center gap-1 rounded-[10px] border border-border bg-background px-2.5 py-1 text-xs font-semibold text-foreground hover:border-primary"
                            >
                              <Reply size={12} />
                              Reply
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    {reviewLinks.length > 0 && (
                      <TicketLinksEditor links={reviewLinks} />
                    )}
                    {activeResolutionUploads.length > 0 && (
                      <UploadingFilesList
                        items={activeResolutionUploads}
                        onCancel={(id) => cancelActiveUpload(id, true)}
                      />
                    )}
                    {resolutionAttachments.length > 0 && (
                      <div className="flex flex-col gap-2">
                        {resolutionAttachments.map((att) => (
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

                {/* Resolved Spotlight */}
                {ticket.status === "resolved" && (
                  <div className="flex flex-col gap-3 rounded-[10px] border-2 border-green-600 bg-green-600/10 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-green-700 dark:text-green-400">
                        <CheckCircle2 size={14} /> What Changed
                      </span>
                      {ticket.resolved_at && (
                        <span className="text-xs tabular-nums text-muted-foreground">
                          Resolved {formatTicketDateTime(ticket.resolved_at)}
                          {ticket.resolved_by_name ? ` by ${ticket.resolved_by_name}` : ""}
                        </span>
                      )}
                    </div>
                    {editingResolution ? (
                      <div className="flex flex-col gap-2">
                        <textarea
                          rows={3}
                          value={resolutionDraft}
                          onChange={(e) => setResolutionDraft(e.target.value)}
                          className="w-full rounded-[10px] border-2 border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={patchMut.isPending || !resolutionDraft.trim()}
                            onClick={() =>
                              patchMut.mutate(
                                { resolution_message: resolutionDraft.trim() },
                                {
                                  onSuccess: () => {
                                    setEditingResolution(false);
                                    toast.success("Resolution updated");
                                  },
                                },
                              )
                            }
                            className="h-8 rounded-[10px] bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingResolution(false)}
                            className="h-8 rounded-[10px] border border-border px-3 text-xs font-semibold text-foreground"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        <p className="whitespace-pre-wrap text-sm text-foreground">
                          {ticket.resolution_message || "Resolved."}
                        </p>
                        {ticket.can_manage && (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setResolutionDraft(ticket.resolution_message ?? "");
                                setEditingResolution(true);
                              }}
                              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border bg-background/60 px-2.5 text-xs font-medium text-foreground hover:border-primary"
                            >
                              <Pencil size={12} /> Edit summary
                            </button>
                            <button
                              type="button"
                              disabled={uploadMut.isPending}
                              onClick={() => resolutionFileRef.current?.click()}
                              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border bg-background/60 px-2.5 text-xs font-medium text-foreground hover:border-primary"
                            >
                              <Paperclip size={12} /> Add resolution file
                            </button>
                            <input
                              ref={resolutionFileRef}
                              type="file"
                              multiple
                              className="hidden"
                              onChange={(e) => {
                                const files = Array.from(e.target.files ?? []);
                                if (files.length > 0) {
                                  uploadMut.mutate({ files, isResolution: true });
                                }
                              }}
                            />
                          </div>
                        )}
                      </div>
                    )}
                    {reviewLinks.length > 0 && (
                      <TicketLinksEditor links={reviewLinks} />
                    )}
                    {activeResolutionUploads.length > 0 && (
                      <UploadingFilesList
                        items={activeResolutionUploads}
                        onCancel={(id) => cancelActiveUpload(id, true)}
                      />
                    )}
                    {resolutionAttachments.length > 0 && (
                      <div className="flex flex-col gap-2">
                        {resolutionAttachments.map((att) => (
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
                  </div>
                )}

                {/* Request Description + Attachments */}
                <section className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className={SECTION_LABEL_CLASS}>Request</h3>
                    {contextEntries.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowContext((v) => !v)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground"
                      >
                        Page context
                        {showContext ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      </button>
                    )}
                  </div>

                  {editing && ticket.can_edit ? (
                    <TicketEditForm
                      key={ticket.id}
                      ticket={ticket}
                      pending={patchMut.isPending}
                      onSave={(payload) =>
                        patchMut.mutate(payload, {
                          onSuccess: () => {
                            setEditing(false);
                            toast.success("Ticket updated");
                          },
                        })
                      }
                      onCancel={() => setEditing(false)}
                    />
                  ) : (
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                      {ticket.description}
                    </p>
                  )}

                  {showContext && contextEntries.length > 0 && (
                    <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 rounded-[10px] border border-border bg-[var(--sp-card-bg)] p-3 text-xs sm:grid-cols-[120px_1fr]">
                      {contextEntries.map(([k, v]) => (
                        <div key={k} className="contents">
                          <dt className="text-muted-foreground">{k.replace(/_/g, " ")}</dt>
                          <dd className="break-words text-foreground">{String(v)}</dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  {/* Context Links */}
                  {(contextLinks.length > 0 || ticket.can_manage || ticket.can_edit) && (
                    <div className="flex flex-col gap-1.5 pt-1">
                      <span className={SECTION_LABEL_CLASS}>Links</span>
                      <TicketLinksEditor
                        links={contextLinks}
                        editable={ticket.can_manage || ticket.can_edit}
                        disabled={patchMut.isPending}
                        placeholderUrl="https://figma.com/... or https://..."
                        onAdd={(link) =>
                          patchMut.mutate({
                            links: [
                              ...ticket.links.map((l) => ({
                                id: l.id,
                                url: l.url,
                                label: l.label,
                                is_review: l.is_review,
                              })),
                              { ...link, is_review: false },
                            ],
                          })
                        }
                        onRemove={(_idx, removed) =>
                          patchMut.mutate({
                            links: ticket.links
                              .filter((l) => l.id !== removed.id)
                              .map((l) => ({
                                id: l.id,
                                url: l.url,
                                label: l.label,
                                is_review: l.is_review,
                              })),
                          })
                        }
                      />
                    </div>
                  )}

                  {/* Drop / paste / click upload */}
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
                      if (dropped.length > 0) {
                        uploadMut.mutate({ files: dropped, isResolution: false });
                      }
                    }}
                    onPaste={(e) => {
                      const pasted = extractClipboardFiles(e);
                      if (pasted.length > 0) {
                        e.preventDefault();
                        uploadMut.mutate({ files: pasted, isResolution: false });
                      }
                    }}
                    tabIndex={0}
                    className={cn(
                      "flex flex-wrap items-center gap-3 rounded-[10px] border-2 border-dashed p-2.5 outline-none transition-colors focus:border-primary",
                      requestDragging
                        ? "border-primary bg-primary/5"
                        : "border-border",
                    )}
                  >
                    <button
                      type="button"
                      disabled={uploadMut.isPending}
                      onClick={() => requestFileRef.current?.click()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary disabled:opacity-50"
                    >
                      <Paperclip size={13} />
                      {uploadMut.isPending ? "Uploading..." : "Attach files"}
                    </button>
                    <input
                      ref={requestFileRef}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        const files = Array.from(e.target.files ?? []);
                        e.target.value = "";
                        if (files.length > 0) {
                          uploadMut.mutate({ files, isResolution: false });
                        }
                      }}
                    />
                    <span className="text-xs tabular-nums text-muted-foreground">
                      Drop, paste, or upload · {formatBytes(ticket.attachment_used_bytes)} of{" "}
                      {formatBytes(ticket.attachment_limit_bytes)}
                    </span>
                  </div>

                  {activeRequestUploads.length > 0 && (
                    <UploadingFilesList
                      items={activeRequestUploads}
                      onCancel={(id) => cancelActiveUpload(id, false)}
                    />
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

                {/* Unified Activity & Discussion */}
                <section className="flex flex-col gap-4 border-t border-border pt-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className={SECTION_LABEL_CLASS}>Activity &amp; Discussion</h3>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {ticket.comments.length} comment{ticket.comments.length === 1 ? "" : "s"}
                    </span>
                  </div>

                  <div className="flex flex-col gap-2.5">
                    {ticket.comments.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No comments yet.</p>
                    ) : (
                      ticket.comments.map((c) => (
                        <div
                          key={c.id}
                          data-comment-id={c.id}
                          className={cn(
                            "flex flex-col gap-2 rounded-[10px] border p-3.5 transition-shadow",
                            c.is_internal
                              ? "border-affair bg-secondary/40"
                              : "border-border bg-[var(--sp-card-bg)]",
                            highlightedCommentId === c.id && "ring-2 ring-primary",
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-foreground">{c.author_name}</span>
                              <span className="rounded-[10px] border border-border px-2 py-0.5 text-xs font-medium text-muted-foreground">
                                {roleLabel(c.author_role)}
                              </span>
                              <span
                                className={cn(
                                  "rounded-[10px] border px-2 py-0.5 text-xs font-semibold",
                                  c.is_internal
                                    ? "border-affair text-affair dark:border-primary dark:text-primary"
                                    : "border-border text-muted-foreground",
                                )}
                              >
                                {c.is_internal ? "Internal" : "Public"}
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
                              <button
                                type="button"
                                onClick={() => startReply(c)}
                                className="inline-flex items-center gap-1 rounded-[10px] px-2 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                              >
                                <Reply size={12} />
                                Reply
                              </button>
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

                  {/* Unified Composer */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setCommentDragging(true);
                    }}
                    onDragLeave={(e) => {
                      if (e.currentTarget === e.target) setCommentDragging(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setCommentDragging(false);
                      const dropped = extractDroppedFiles(e);
                      if (dropped.length > 0) {
                        setCommentFiles((prev) => [...prev, ...dropped]);
                      }
                    }}
                    className={cn(
                      "flex flex-col gap-2.5 rounded-[10px] border-2 bg-[var(--sp-card-bg)] p-3 transition-colors",
                      commentDragging ? "border-primary bg-primary/5" : "border-border",
                    )}
                  >
                    {replyToComment && (
                      <div className="flex items-start justify-between gap-2 rounded-[10px] border border-primary/40 bg-primary/5 px-3 py-2 text-xs">
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="font-semibold text-foreground">
                            Replying to {replyToComment.author_name}
                            {replyToComment.is_internal ? " (Internal)" : ""}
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
                      ref={commentTextareaRef}
                      rows={3}
                      value={commentBody}
                      onChange={(e) => setCommentBody(e.target.value)}
                      onPaste={(e) => {
                        const pasted = extractClipboardFiles(e);
                        if (pasted.length > 0) {
                          e.preventDefault();
                          setCommentFiles((prev) => [...prev, ...pasted]);
                          toast.success(`Pasted ${pasted.length} file${pasted.length === 1 ? "" : "s"}`);
                        }
                      }}
                      placeholder={
                        replyToComment
                          ? `Reply to ${replyToComment.author_name}`
                          : "Write an update, ask a question, or paste/drop files"
                      }
                      className="w-full resize-none bg-transparent text-sm text-foreground outline-none"
                    />
                    <PendingFilesList
                      files={commentFiles}
                      disabled={commentMut.isPending}
                      progressByIndex={
                        commentMut.isPending || Object.keys(commentUploadProgress).length > 0
                          ? commentUploadProgress
                          : undefined
                      }
                      canceledIndices={commentCanceledIndices}
                      onCancel={(idx) => {
                        commentControllersRef.current.get(idx)?.abort();
                        setCommentCanceledIndices((prev) => ({ ...prev, [idx]: true }));
                      }}
                      onRemove={(idx) =>
                        setCommentFiles((prev) => prev.filter((_, i) => i !== idx))
                      }
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {ticket.can_comment_internal &&
                          !flagClarification &&
                          !replyToComment?.is_internal && (
                            <>
                              <button
                                type="button"
                                onClick={() => setCommentAudience("public")}
                                className={cn(
                                  "rounded-[10px] px-2.5 py-1 text-xs font-semibold transition-colors",
                                  commentAudience === "public"
                                    ? "border border-primary text-primary"
                                    : "text-muted-foreground hover:text-foreground",
                                )}
                              >
                                Public
                              </button>
                              <button
                                type="button"
                                onClick={() => setCommentAudience("internal")}
                                className={cn(
                                  "rounded-[10px] px-2.5 py-1 text-xs font-semibold transition-colors",
                                  commentAudience === "internal"
                                    ? "border border-affair text-affair dark:border-primary dark:text-primary"
                                    : "text-muted-foreground hover:text-foreground",
                                )}
                              >
                                Internal
                              </button>
                            </>
                          )}
                        {replyToComment?.is_internal && (
                          <span className="rounded-[10px] border border-affair px-2.5 py-1 text-xs font-semibold text-affair dark:border-primary dark:text-primary">
                            Internal
                          </span>
                        )}
                        {ticket.can_manage &&
                          ticket.status !== "resolved" &&
                          ticket.reporter_user_id !== user?.id &&
                          !replyToComment?.is_internal && (
                            <label className="inline-flex cursor-pointer items-center gap-1.5 pl-1 text-xs text-muted-foreground">
                              <input
                                type="checkbox"
                                checked={flagClarification}
                                onChange={(e) => {
                                  setFlagClarification(e.target.checked);
                                  if (e.target.checked) setCommentAudience("public");
                                }}
                              />
                              <span>Needs clarification</span>
                            </label>
                          )}
                        <button
                          type="button"
                          onClick={() => commentFileRef.current?.click()}
                          className={cn(
                            "inline-flex h-8 items-center gap-1 rounded-[10px] border px-2.5 text-xs font-medium transition-colors",
                            commentFiles.length > 0
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-border text-muted-foreground hover:border-primary hover:text-foreground",
                          )}
                        >
                          <Paperclip size={13} />
                          Attach{commentFiles.length > 0 ? ` (${commentFiles.length})` : ""}
                        </button>
                        <input
                          ref={commentFileRef}
                          type="file"
                          multiple
                          className="hidden"
                          onChange={(e) => {
                            const picked = Array.from(e.target.files ?? []);
                            e.target.value = "";
                            if (picked.length > 0) {
                              setCommentFiles((prev) => [...prev, ...picked]);
                            }
                          }}
                        />
                      </div>
                      <button
                        type="button"
                        disabled={
                          commentMut.isPending ||
                          (!commentBody.trim() && commentFiles.length === 0)
                        }
                        onClick={() => commentMut.mutate()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-[10px] bg-primary px-3.5 text-xs font-bold text-primary-foreground hover:opacity-90 disabled:opacity-50"
                      >
                        <MessageSquare size={13} />
                        {commentMut.isPending
                          ? commentFiles.length > 0
                            ? "Uploading..."
                            : "Sending..."
                          : "Send"}
                      </button>
                    </div>
                  </div>
                </section>
              </div>

              {/* RIGHT: Quiet Scannable Properties Rail */}
              <aside className="flex flex-col gap-5 bg-[var(--sp-card-bg)] p-6">
                {/* Details */}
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
                        <button
                          type="button"
                          disabled={patchMut.isPending}
                          onClick={cyclePriority}
                          title="Click to cycle priority"
                          className={cn(
                            "rounded-[10px] border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide transition-opacity hover:opacity-80 disabled:opacity-50",
                            PRIORITY_PILL_CLASS[ticket.priority],
                          )}
                        >
                          {TICKET_PRIORITY_LABEL[ticket.priority]}
                        </button>
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Expected by</dt>
                      <dd>
                        <input
                          type="date"
                          value={ticket.expected_date ?? ""}
                          disabled={patchMut.isPending}
                          onChange={(e) =>
                            patchMut.mutate({ expected_date: e.target.value || null })
                          }
                          aria-label="Expected by date"
                          className="h-8 w-36 rounded-[10px] border-2 border-border bg-transparent px-2 text-xs font-bold tabular-nums text-affair outline-none focus:border-affair dark:text-primary dark:focus:border-primary"
                        />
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

                {/* Labels */}
                <div className="flex flex-col gap-2 border-t border-border pt-4">
                  <h3 className={SECTION_LABEL_CLASS}>Labels</h3>
                  <div className="flex flex-wrap gap-1.5">
                    {ticket.labels.map((lbl) => (
                      <span
                        key={lbl}
                        className={cn(LABEL_PILL_CLASS, "inline-flex items-center gap-1")}
                      >
                        {lbl}
                        {ticket.can_manage && (
                          <button
                            type="button"
                            onClick={() => removeLabel(lbl)}
                            aria-label={`Remove ${lbl}`}
                            className="opacity-70 hover:text-rose-500 hover:opacity-100"
                          >
                            <X size={11} />
                          </button>
                        )}
                      </span>
                    ))}
                    {ticket.can_manage && !addingLabel && (
                      <button
                        type="button"
                        onClick={() => setAddingLabel(true)}
                        className="rounded-[10px] border border-border px-2 py-0.5 text-xs font-semibold text-muted-foreground hover:border-primary hover:text-foreground"
                      >
                        + Label
                      </button>
                    )}
                    {!ticket.can_manage && ticket.labels.length === 0 && (
                      <span className="text-xs text-muted-foreground">None</span>
                    )}
                  </div>
                  {ticket.can_manage &&
                    savedLabels.some(
                      (lbl) => !ticket.labels.some((cur) => cur.toLowerCase() === lbl.toLowerCase()),
                    ) && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {savedLabels
                          .filter(
                            (lbl) =>
                              !ticket.labels.some((cur) => cur.toLowerCase() === lbl.toLowerCase()),
                          )
                          .map((lbl) => (
                            <button
                              key={lbl}
                              type="button"
                              disabled={patchMut.isPending}
                              onClick={() => addLabel(lbl)}
                              className="rounded-[10px] border border-dashed border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-[#D6D2CC] hover:bg-[#F4F2EE] hover:text-[#231134] disabled:opacity-50 dark:hover:border-white/25 dark:hover:bg-white/10 dark:hover:text-[#F5F3F7]"
                            >
                              + {lbl}
                            </button>
                          ))}
                      </div>
                    )}
                  {addingLabel && (
                    <div className="flex items-center gap-1.5">
                      <input
                        value={labelDraft}
                        maxLength={40}
                        onChange={(e) => setLabelDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addLabel(labelDraft);
                          }
                        }}
                        placeholder="Label name"
                        className={cn(INPUT_CLASS, "h-8")}
                      />
                      <button
                        type="button"
                        onClick={() => addLabel(labelDraft)}
                        className="h-8 shrink-0 rounded-[10px] bg-primary px-2.5 text-xs font-bold text-primary-foreground"
                      >
                        Add
                      </button>
                    </div>
                  )}
                </div>

                {/* Linked Docs */}
                <div className="flex flex-col gap-2.5 border-t border-border pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className={SECTION_LABEL_CLASS}>Linked Docs</h3>
                    {ticket.can_manage && (
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            void navigate({
                              to: "/docs",
                              search: {
                                create: "1",
                                ticketId: ticket.id,
                                ticketNumber: ticket.ticket_number,
                              } as never,
                            });
                          }}
                          className="text-xs font-bold text-affair hover:underline dark:text-primary"
                        >
                          + New
                        </button>
                        <button
                          type="button"
                          onClick={() => setLinkingDoc((v) => !v)}
                          className="text-xs font-bold text-affair hover:underline dark:text-primary"
                        >
                          {linkingDoc ? "Done" : "+ Link"}
                        </button>
                      </div>
                    )}
                  </div>
                  {linkingDoc && (
                    <div className="flex flex-col gap-2">
                      <input
                        value={docSearch}
                        onChange={(e) => setDocSearch(e.target.value)}
                        placeholder="Search docs..."
                        className={cn(INPUT_CLASS, "h-8")}
                      />
                      <div className="flex max-h-40 flex-col gap-1 overflow-y-auto">
                        {allDocs.length === 0 ? (
                          <p className="text-xs text-muted-foreground">No docs found.</p>
                        ) : (
                          allDocs.map((doc) => {
                            const linked = ticket.linked_articles.some((a) => a.id === doc.id);
                            return (
                              <button
                                key={doc.id}
                                type="button"
                                disabled={patchMut.isPending}
                                onClick={() => toggleLinkedDoc(doc.id)}
                                className={cn(
                                  "flex items-center justify-between gap-2 rounded-[10px] border px-2.5 py-1.5 text-left text-xs transition-colors",
                                  linked
                                    ? "border-primary font-semibold text-primary"
                                    : "border-border text-foreground hover:border-primary",
                                )}
                              >
                                <span>{doc.title}</span>
                                <span className="shrink-0 text-xs">
                                  {linked ? "Linked" : "Link"}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                  {ticket.linked_articles.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No docs linked yet.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {ticket.linked_articles.map((doc) => (
                        <div
                          key={doc.id}
                          className="flex items-start justify-between gap-2 rounded-[10px] border border-border bg-background p-2.5"
                        >
                          <Link
                            to="/docs"
                            search={{ slug: doc.slug } as never}
                            onClick={onClose}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground hover:text-primary"
                          >
                            <FileText size={13} className="shrink-0 text-affair dark:text-primary" />
                            <span>{doc.title}</span>
                          </Link>
                          {ticket.can_manage && (
                            <button
                              type="button"
                              onClick={() => toggleLinkedDoc(doc.id)}
                              aria-label={`Unlink ${doc.title}`}
                              className="text-muted-foreground hover:text-rose-500"
                            >
                              <X size={13} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Time Logged (Editable categories, manual anytime) */}
                {ticket.can_manage && (
                  <div className="flex flex-col gap-2.5 border-t border-border pt-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className={cn(SECTION_LABEL_CLASS, "inline-flex items-center gap-1.5")}>
                        <Clock size={13} /> Time Logged
                      </h3>
                      <span className="text-xs font-bold tabular-nums text-foreground">
                        {formatDurationMinutes(ticket.total_logged_minutes)}
                      </span>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {ticket.time_entries.map((entry) => (
                        <div
                          key={entry.id}
                          className="flex items-center justify-between gap-2 rounded-[10px] border border-border bg-background px-2.5 py-1.5 text-xs"
                        >
                          <span className="font-medium text-foreground">
                            {entry.category_label}
                          </span>
                          <div className="flex items-center gap-1.5 tabular-nums">
                            <button
                              type="button"
                              disabled={timeMut.isPending}
                              onClick={() => adjustTimeEntry(entry.category_label, -30)}
                              aria-label={`Subtract 30m from ${entry.category_label}`}
                              className="rounded-[10px] border border-border px-2 py-0.5 text-xs font-bold text-muted-foreground hover:border-primary hover:text-foreground disabled:opacity-40"
                            >
                              -
                            </button>
                            <span className="w-11 text-center font-bold text-foreground">
                              {formatDurationMinutes(entry.minutes)}
                            </span>
                            <button
                              type="button"
                              disabled={timeMut.isPending}
                              onClick={() => adjustTimeEntry(entry.category_label, 30)}
                              aria-label={`Add 30m to ${entry.category_label}`}
                              className="rounded-[10px] border border-border px-2 py-0.5 text-xs font-bold text-muted-foreground hover:border-primary hover:text-foreground disabled:opacity-40"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    {addingTime ? (
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center gap-1.5">
                          <input
                            list="dev-time-categories-list"
                            value={newTimeLabel}
                            maxLength={40}
                            onChange={(e) => setNewTimeLabel(e.target.value)}
                            placeholder="Category"
                            className={cn(INPUT_CLASS, "h-8 min-w-0 flex-1")}
                          />
                          <datalist id="dev-time-categories-list">
                            {timeCategories.map((c) => (
                              <option key={c} value={c} />
                            ))}
                          </datalist>
                          <input
                            type="number"
                            min="0.25"
                            step="0.25"
                            value={newTimeHours}
                            onChange={(e) => setNewTimeHours(e.target.value)}
                            aria-label="Hours"
                            className={cn(INPUT_CLASS, "h-8 w-16 tabular-nums")}
                          />
                          <span className="text-xs text-muted-foreground">h</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={timeMut.isPending || !newTimeLabel.trim()}
                            onClick={addNewTimeEntry}
                            className="h-8 rounded-[10px] bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setAddingTime(false)}
                            className="h-8 rounded-[10px] border border-border px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          const nextDefault =
                            timeCategories.find(
                              (c) =>
                                !ticket.time_entries.some(
                                  (te) => te.category_label.toLowerCase() === c.toLowerCase(),
                                ),
                            ) ?? "Planning";
                          setNewTimeLabel(nextDefault);
                          setNewTimeHours("0.5");
                          setAddingTime(true);
                        }}
                        className="inline-flex items-center gap-1 self-start text-xs font-bold text-affair hover:underline dark:text-primary"
                      >
                        <Plus size={13} /> Log category time
                      </button>
                    )}
                  </div>
                )}

                {/* Seen By / Opened Tracking (all statuses, dev + admin) */}
                {ticket.can_manage && (
                  <div className="flex flex-col gap-2 border-t border-border pt-4">
                    <button
                      type="button"
                      onClick={() => setShowReads((v) => !v)}
                      className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Eye size={13} /> Seen By ({ticket.reads.length})
                      </span>
                      {showReads ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    </button>
                    {showReads && (
                      <div className="flex flex-col gap-2 text-xs">
                        {ticket.status === "under_review" && ticket.reviewer_user_id && (() => {
                          const reviewerRead = ticket.reads.find(
                            (r) => r.user_id === ticket.reviewer_user_id,
                          );
                          return (
                            <p
                              className={cn(
                                "rounded-[10px] border px-2.5 py-1.5 text-xs",
                                reviewerRead
                                  ? "border-green-600/40 bg-green-600/5 text-green-700 dark:text-green-400"
                                  : "border-border text-muted-foreground",
                              )}
                            >
                              {reviewerRead
                                ? `Reviewer opened ${formatTicketDateTime(reviewerRead.last_read_at)}`
                                : `${ticket.reviewer_name ?? "Reviewer"} has not opened this yet`}
                            </p>
                          );
                        })()}
                        {ticket.reads.length === 0 ? (
                          <p className="text-muted-foreground">No one else has opened this yet.</p>
                        ) : (
                          <ul className="flex flex-col gap-1.5">
                            {ticket.reads.map((r) => (
                              <li
                                key={r.user_id}
                                className="flex items-center justify-between gap-2 text-foreground"
                              >
                                <span className="min-w-0 break-words">{r.full_name}</span>
                                <span className="shrink-0 tabular-nums text-muted-foreground">
                                  {formatTicketDateTime(r.last_read_at)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                )}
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
