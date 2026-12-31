import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Eye,
  FileText,
  Image as ImageIcon,
  List,
  Mail,
  Monitor,
  Plus,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";

import {
  createAnnouncementApi,
  deleteAnnouncementApi,
  duplicateAnnouncementApi,
  getAnnouncementApi,
  getAnnouncementRecipientsApi,
  getTargetingOptionsApi,
  listAnnouncementCcRecipientsApi,
  listAnnouncementsPagedApi,
  previewAnnouncementRecipientsApi,
  publishAnnouncementApi,
  renderAnnouncementPreviewApi,
  retryFailedAnnouncementApi,
  testSendAnnouncementApi,
  updateAnnouncementApi,
  uploadAnnouncementBannerApi,
  type AnnouncementBlock,
  type AnnouncementDraftPayload,
  type AnnouncementItem,
  type AnnouncementStatus,
  type AudienceFilter,
  type TargetingUserOption,
} from "@/api/admin/announcements";
import { PaginationBar } from "@/components/ui/PaginationBar";
import { CcRecipientsPicker } from "@/components/ui/CcRecipientsPicker";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useAuth } from "@/context/AuthContext";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { EmptyState, Spinner } from "@/pages/admin/components/common";
import { DEFAULT_PAGE_SIZE } from "@/types/pagination";
import { ROLE_LABEL, type Role } from "@/types/shared";

const ALL_ROLES: Role[] = [
  "admin",
  "operations",
  "coo",
  "storekeeper",
  "instructor",
  "facilitator",
  "student",
  "observer",
  "intern",
  "ambassador",
  "teacher",
  "leader",
  "applicant",
  "judge",
  "lms_author",
  "organization",
  "mentor",
];

const STATUS_META: Record<AnnouncementStatus, { label: string; className: string }> = {
  draft: {
    label: "Draft",
    className: "bg-muted text-muted-foreground border-border",
  },
  sending: {
    label: "Sending",
    className: "bg-primary/15 text-primary border-primary/30",
  },
  sent: {
    label: "Sent",
    className: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
  },
  partial_failed: {
    label: "Partial Failed",
    className: "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30",
  },
};

const INPUT_CLASS =
  "w-full rounded-[10px] border border-border bg-card px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary transition-colors";

const BTN_PRIMARY =
  "inline-flex items-center justify-center gap-2 rounded-[10px] bg-primary text-primary-foreground hover:opacity-90 px-4 py-2 text-sm font-medium transition-opacity disabled:opacity-50";

const BTN_SECONDARY =
  "inline-flex items-center justify-center gap-2 rounded-[10px] border border-border bg-card hover:bg-muted text-foreground px-3.5 py-2 text-sm font-medium transition-colors disabled:opacity-50";

const BTN_DESTRUCTIVE =
  "inline-flex items-center justify-center gap-2 rounded-[10px] bg-destructive/15 text-destructive border border-destructive/30 hover:bg-destructive/25 px-3.5 py-2 text-sm font-medium transition-colors disabled:opacity-50";

function errText(e: unknown, fallback: string): string {
  if (e && typeof e === "object") {
    const err = e as { response?: { data?: { detail?: string } }; message?: string };
    if (err.response?.data?.detail) return err.response.data.detail;
    if (err.message) return err.message;
  }
  return fallback;
}

function StatusBadge({ status }: { status: AnnouncementStatus }) {
  const meta = STATUS_META[status];
  return (
    <span className={`inline-flex items-center px-2.5 py-1 text-xs font-semibold border rounded-[10px] ${meta.className}`}>
      {meta.label}
    </span>
  );
}

function blankDraftPayload(): AnnouncementDraftPayload {
  return {
    title: "Untitled Announcement",
    subject: "Important Update from SpacePoint",
    theme: "light",
    eyebrow: "",
    headline: "Announcement",
    intro_text: "Hello {first_name},",
    banner_url: null,
    banner_alt: null,
    sections: [
      {
        id: `blk-${Date.now()}`,
        type: "paragraph",
        text: "Share your announcement message here.",
      },
    ],
    cta_label: null,
    cta_url: null,
    footer_note: "SpacePoint Team",
    audience_filter: {
      mode: "filtered",
      roles: [],
      cohort_ids: [],
      exclude_roles: [],
      user_ids: [],
      exclude_user_ids: [],
      cc_user_ids: [],
      cc_mode: "each",
    },
  };
}

function normalizeAudienceFilter(raw?: Partial<AudienceFilter> | null): AudienceFilter {
  return {
    mode: raw?.mode === "all_active" ? "all_active" : "filtered",
    roles: Array.isArray(raw?.roles) ? raw.roles : [],
    cohort_ids: Array.isArray(raw?.cohort_ids) ? raw.cohort_ids : [],
    exclude_roles: Array.isArray(raw?.exclude_roles) ? raw.exclude_roles : [],
    user_ids: Array.isArray(raw?.user_ids) ? raw.user_ids : [],
    exclude_user_ids: Array.isArray(raw?.exclude_user_ids) ? raw.exclude_user_ids : [],
    cc_user_ids: Array.isArray(raw?.cc_user_ids) ? raw.cc_user_ids : [],
    cc_mode: raw?.cc_mode === "summary" ? "summary" : "each",
  };
}

function toDraftPayload(item: AnnouncementItem): AnnouncementDraftPayload {
  return {
    title: item.title,
    subject: item.subject,
    theme: "light",
    eyebrow: item.eyebrow,
    headline: item.headline,
    intro_text: item.intro_text,
    banner_url: item.banner_url,
    banner_alt: item.banner_alt,
    sections: Array.isArray(item.sections) ? item.sections : [],
    cta_label: item.cta_label,
    cta_url: item.cta_url,
    footer_note: item.footer_note,
    audience_filter: normalizeAudienceFilter(item.audience_filter),
  };
}

function matchesBaseAudienceRule(
  u: { roles: Role[]; cohort_ids: string[] },
  filter: AudienceFilter,
): boolean {
  if (filter.mode === "all_active") {
    return !u.roles.some((r) => filter.exclude_roles.includes(r));
  }
  if (u.roles.some((r) => filter.exclude_roles.includes(r))) {
    return false;
  }
  const selectedNonStudent: Role[] = filter.roles.filter((r) => r !== "student");
  if (u.roles.some((r) => selectedNonStudent.includes(r))) {
    return true;
  }
  if (filter.roles.includes("student") && u.roles.includes("student")) {
    if (filter.cohort_ids.length === 0) return true;
    return u.cohort_ids.some((cid) => filter.cohort_ids.includes(cid));
  }
  if (filter.roles.length === 0 && filter.cohort_ids.length > 0) {
    return u.cohort_ids.some((cid) => filter.cohort_ids.includes(cid));
  }
  return false;
}

function isUserSelectedInAudience(
  u: { id: string; roles: Role[]; cohort_ids: string[] },
  filter: AudienceFilter,
): boolean {
  if (filter.exclude_user_ids.includes(u.id)) return false;
  if (filter.mode === "filtered" && filter.user_ids.includes(u.id)) return true;
  return matchesBaseAudienceRule(u, filter);
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ── Delivery Logs Modal (Live Auto-Polling while Sending) ────────────────────

function DeliveryLogsModal({
  announcementId,
  onClose,
}: {
  announcementId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "sent" | "failed">("all");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, debouncedSearch]);

  const { data: announcement } = useQuery({
    queryKey: ["admin-announcement", announcementId],
    queryFn: () => getAnnouncementApi(announcementId),
    refetchInterval: (q) => (q.state.data?.status === "sending" ? 1500 : false),
    refetchOnMount: "always",
  });

  const { data: logsPage, isLoading, isFetching } = useQuery({
    queryKey: ["admin-announcement-recipients", announcementId, statusFilter, debouncedSearch, page, pageSize],
    queryFn: () =>
      getAnnouncementRecipientsApi(announcementId, {
        status: statusFilter,
        search: debouncedSearch,
        page,
        page_size: pageSize,
      }),
    placeholderData: keepPreviousData,
    refetchInterval: (q) =>
      announcement?.status === "sending" || (q.state.data?.counts?.pending ?? 0) > 0 ? 1500 : false,
    refetchOnMount: "always",
  });

  useEffect(() => {
    if (!announcement) return;
    queryClient.invalidateQueries({ queryKey: ["admin-announcement-recipients", announcementId] });
    queryClient.invalidateQueries({ queryKey: ["admin-announcements"] });
  }, [announcement?.status, announcement?.counts?.sent, announcement?.counts?.failed, announcementId, queryClient]);

  const retryMutation = useMutation({
    mutationFn: () => retryFailedAnnouncementApi(announcementId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-announcements"] });
      queryClient.invalidateQueries({ queryKey: ["admin-announcement", announcementId] });
      queryClient.invalidateQueries({ queryKey: ["admin-announcement-recipients", announcementId] });
    },
  });

  const counts = logsPage?.counts ?? announcement?.counts ?? { total: 0, pending: 0, sent: 0, failed: 0 };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-[10px] border border-border bg-card p-6 gap-4 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-lg font-bold">Delivery Log</h3>
              {announcement && <StatusBadge status={announcement.status} />}
              <span className="px-2.5 py-1 rounded-[10px] text-xs font-semibold bg-primary/15 text-primary border border-primary/30">
                {counts.sent} / {counts.total} sent
              </span>
              {counts.failed > 0 && (
                <span className="px-2.5 py-1 rounded-[10px] text-xs font-semibold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
                  {counts.failed} failed
                </span>
              )}
              {counts.pending > 0 && (
                <span className="px-2.5 py-1 rounded-[10px] text-xs font-semibold bg-muted text-muted-foreground border border-border">
                  {counts.pending} pending
                </span>
              )}
            </div>
            {announcement && (
              <div className="text-xs text-muted-foreground mt-1">{announcement.title}</div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {counts.failed > 0 && announcement?.status !== "sending" && (
              <button
                type="button"
                onClick={() => retryMutation.mutate()}
                disabled={retryMutation.isPending}
                className={BTN_DESTRUCTIVE}
              >
                <RefreshCw className={`w-4 h-4 ${retryMutation.isPending ? "animate-spin" : ""}`} />
                <span>Retry Failed ({counts.failed})</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-[10px] text-muted-foreground hover:bg-muted"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(["all", "pending", "sent", "failed"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setStatusFilter(st);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-[10px] text-xs font-semibold transition-colors ${
                  statusFilter === st
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-card text-foreground"
                }`}
              >
                {st === "all" ? "All" : st === "pending" ? "Pending" : st === "sent" ? "Sent" : "Failed"}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search recipient"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className={`${INPUT_CLASS} pl-9`}
            />
          </div>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-y-auto rounded-[10px] border border-border">
          {isLoading ? (
            <Spinner />
          ) : !logsPage || logsPage.items.length === 0 ? (
            <EmptyState icon={<Mail className="w-8 h-8" />} title="No matching recipients" />
          ) : (
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="py-2.5 px-3">Recipient</th>
                  <th className="py-2.5 px-3">Email</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Timestamp / Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {logsPage.items.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2.5 px-3 font-medium">{row.full_name}</td>
                    <td className="py-2.5 px-3 text-xs text-muted-foreground">{row.email}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-[10px] text-xs font-semibold ${
                          row.status === "sent"
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                            : row.status === "failed"
                              ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                              : "bg-primary/15 text-primary"
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-muted-foreground">
                      {row.error_message ? row.error_message : row.sent_at ? formatDateTime(row.sent_at) : "Pending"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination */}
        {logsPage && (
          <PaginationBar
            page={page}
            pageSize={pageSize}
            total={logsPage.total_filtered}
            totalPages={logsPage.total_pages}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="recipients"
            isFetching={isFetching}
          />
        )}
      </div>
    </div>
  );
}

// ── Studio Editor View (Stage 2) ─────────────────────────────────────────────

function AnnouncementStudio({
  announcementId,
  onBack,
  onSelectId,
  onOpenLogs,
}: {
  announcementId: string;
  onBack: () => void;
  onSelectId: (id: string) => void;
  onOpenLogs: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const { data: serverItem, isLoading } = useQuery({
    queryKey: ["admin-announcement", announcementId],
    queryFn: () => getAnnouncementApi(announcementId),
    refetchInterval: (q) => (q.state.data?.status === "sending" ? 1500 : false),
  });

  const [draft, setDraft] = useState<AnnouncementDraftPayload | null>(null);
  const [dirty, setDirty] = useState(false);
  const [editorTab, setEditorTab] = useState<"compose" | "audience">("compose");
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [previewFormat, setPreviewFormat] = useState<"html" | "text">("html");
  const [testEmail, setTestEmail] = useState<string>(currentUser?.email ?? "");
  const [activeRole, setActiveRole] = useState<Role>("instructor");
  const [roleUserSearch, setRoleUserSearch] = useState("");
  const debouncedRoleSearch = useDebouncedValue(roleUserSearch.trim(), 200);
  const [selectionViewFilter, setSelectionViewFilter] = useState<"all" | "selected" | "unselected">("all");
  const [studentCohortFilter, setStudentCohortFilter] = useState<string[]>([]);
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    setDraft(null);
    setDebouncedPreviewInput(null);
    setDirty(false);
    setPublishConfirmOpen(false);
    setFeedback(null);
    setRoleUserSearch("");
    setSelectionViewFilter("all");
    setStudentCohortFilter([]);
  }, [announcementId]);

  useEffect(() => {
    if (serverItem && !dirty) {
      const nextDraft = toDraftPayload(serverItem);
      setDraft(nextDraft);
      setStudentCohortFilter(nextDraft.audience_filter.cohort_ids);
      if (nextDraft.audience_filter.roles.length > 0) {
        setActiveRole(nextDraft.audience_filter.roles[0]);
      }
    }
  }, [serverItem, dirty]);

  const isLocked = serverItem?.status !== "draft";

  const showNotice = (type: "ok" | "err", text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 4000);
  };

  const activeCohortQueryIds = activeRole === "student" ? studentCohortFilter : [];

  const { data: targetingOptions, isFetching: loadingRoleUsers } = useQuery({
    queryKey: ["admin-announcements-targeting", activeRole, activeCohortQueryIds, debouncedRoleSearch],
    queryFn: () =>
      getTargetingOptionsApi({
        role: activeRole,
        cohort_ids: activeCohortQueryIds.length > 0 ? activeCohortQueryIds : undefined,
        q: debouncedRoleSearch || undefined,
        limit: 1000,
      }),
    placeholderData: keepPreviousData,
  });

  const activeAudience = draft?.audience_filter ?? blankDraftPayload().audience_filter;

  const { data: recipientPreview, isFetching: loadingRecipients } = useQuery({
    queryKey: ["admin-announcements-preview-recipients", activeAudience],
    queryFn: () => previewAnnouncementRecipientsApi(activeAudience),
    enabled: Boolean(draft),
  });

  const selectedCountByRole = useMemo(() => {
    const map = new Map<string, number>();
    for (const rb of recipientPreview?.role_breakdown ?? []) {
      map.set(rb.role, rb.count);
    }
    return map;
  }, [recipientPreview]);

  const roleCounts = targetingOptions?.role_counts ?? {};
  const roleUsers = targetingOptions?.users ?? [];
  const allCohorts = targetingOptions?.cohorts ?? [];

  const cohortNameById = useMemo(
    () => new Map(allCohorts.map((c) => [c.id, c])),
    [allCohorts],
  );

  const displayedRoleUsers = useMemo(() => {
    if (selectionViewFilter === "all") return roleUsers;
    return roleUsers.filter((u) => {
      const sel = isUserSelectedInAudience(u, activeAudience);
      return selectionViewFilter === "selected" ? sel : !sel;
    });
  }, [roleUsers, selectionViewFilter, activeAudience]);

  const allDisplayedSelected = useMemo(
    () =>
      displayedRoleUsers.length > 0 &&
      displayedRoleUsers.every((u) => isUserSelectedInAudience(u, activeAudience)),
    [displayedRoleUsers, activeAudience],
  );

  const previewName = "Explorer";

  const [debouncedPreviewInput, setDebouncedPreviewInput] = useState<{
    draft: AnnouncementDraftPayload;
    previewName: string;
  } | null>(null);

  useEffect(() => {
    if (!draft) return;
    if (debouncedPreviewInput === null) {
      setDebouncedPreviewInput({ draft, previewName });
      return;
    }
    const t = setTimeout(() => setDebouncedPreviewInput({ draft, previewName }), 150);
    return () => clearTimeout(t);
  }, [draft, previewName]);

  const { data: renderedPreview } = useQuery({
    queryKey: ["admin-announcements-render-preview", debouncedPreviewInput],
    queryFn: () =>
      renderAnnouncementPreviewApi({
        subject: debouncedPreviewInput!.draft.subject,
        theme: debouncedPreviewInput!.draft.theme,
        eyebrow: debouncedPreviewInput!.draft.eyebrow,
        headline: debouncedPreviewInput!.draft.headline,
        intro_text: debouncedPreviewInput!.draft.intro_text,
        banner_url: debouncedPreviewInput!.draft.banner_url,
        banner_alt: debouncedPreviewInput!.draft.banner_alt,
        sections: debouncedPreviewInput!.draft.sections,
        cta_label: debouncedPreviewInput!.draft.cta_label,
        cta_url: debouncedPreviewInput!.draft.cta_url,
        footer_note: debouncedPreviewInput!.draft.footer_note,
        preview_name: debouncedPreviewInput!.previewName,
      }),
    enabled: Boolean(debouncedPreviewInput),
    placeholderData: (prev) => prev,
  });

  const saveMutation = useMutation({
    mutationFn: (payload: AnnouncementDraftPayload) => updateAnnouncementApi(announcementId, payload),
    onSuccess: (updated) => {
      setDraft(toDraftPayload(updated));
      setDirty(false);
      queryClient.invalidateQueries({ queryKey: ["admin-announcements"] });
      queryClient.invalidateQueries({ queryKey: ["admin-announcement", announcementId] });
      showNotice("ok", "Draft saved");
    },
    onError: (e) => showNotice("err", errText(e, "Failed to save draft")),
  });

  const duplicateMutation = useMutation({
    mutationFn: () => duplicateAnnouncementApi(announcementId),
    onSuccess: (clone) => {
      queryClient.invalidateQueries({ queryKey: ["admin-announcements"] });
      onSelectId(clone.id);
      showNotice("ok", "Duplicated into a new draft");
    },
    onError: (e) => showNotice("err", errText(e, "Failed to duplicate")),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteAnnouncementApi(announcementId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-announcements"] });
      onBack();
    },
    onError: (e) => showNotice("err", errText(e, "Failed to delete draft")),
  });

  const bannerUploadMutation = useMutation({
    mutationFn: (file: File) => uploadAnnouncementBannerApi(file),
    onSuccess: (res) => {
      if (!draft) return;
      updateDraft({ ...draft, banner_url: res.url });
      showNotice("ok", "Banner image uploaded");
    },
    onError: (e) => showNotice("err", errText(e, "Banner upload failed")),
  });

  const testSendMutation = useMutation({
    mutationFn: async () => {
      if (!draft) throw new Error("Draft not loaded");
      return testSendAnnouncementApi(announcementId, {
        email: testEmail.trim() || undefined,
        preview_name: previewName,
        draft_override: {
          subject: draft.subject,
          theme: draft.theme,
          eyebrow: draft.eyebrow,
          headline: draft.headline,
          intro_text: draft.intro_text,
          banner_url: draft.banner_url,
          banner_alt: draft.banner_alt,
          sections: draft.sections,
          cta_label: draft.cta_label,
          cta_url: draft.cta_url,
          footer_note: draft.footer_note,
          preview_name: previewName,
        },
      });
    },
    onSuccess: (res) => showNotice("ok", res.message),
    onError: (e) => showNotice("err", errText(e, "Test send failed")),
  });

  const publishMutation = useMutation({
    mutationFn: async () => {
      if (dirty && draft && serverItem?.status === "draft") {
        await updateAnnouncementApi(announcementId, draft);
      }
      return publishAnnouncementApi(announcementId);
    },
    onSuccess: (res) => {
      setDirty(false);
      setPublishConfirmOpen(false);
      queryClient.invalidateQueries({ queryKey: ["admin-announcements"] });
      queryClient.invalidateQueries({ queryKey: ["admin-announcement", announcementId] });
      showNotice("ok", `Queued ${res.total_queued} emails`);
      onOpenLogs(announcementId);
    },
    onError: (e) => showNotice("err", errText(e, "Failed to publish announcement")),
  });

  if (isLoading || !draft || !serverItem) {
    return <Spinner />;
  }

  const updateDraft = (next: AnnouncementDraftPayload) => {
    setDraft(next);
    setDirty(true);
  };

  const updateFilter = (nextFilter: AudienceFilter) => {
    updateDraft({ ...draft, audience_filter: nextFilter });
  };

  const updateBlock = (blockId: string, updater: (b: AnnouncementBlock) => AnnouncementBlock) => {
    updateDraft({
      ...draft,
      sections: draft.sections.map((b) => (b.id === blockId ? updater(b) : b)),
    });
  };

  const addBlock = (type: AnnouncementBlock["type"]) => {
    const id = `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let newBlock: AnnouncementBlock;
    if (type === "paragraph") {
      newBlock = { id, type: "paragraph", text: "Write announcement details here." };
    } else if (type === "callout") {
      newBlock = { id, type: "callout", title: "Key Highlight", body: "Important notice for recipients.", tone: "purple" };
    } else {
      newBlock = { id, type: "bullets", heading: "Action Items", items: ["First item", "Second item"] };
    }
    updateDraft({ ...draft, sections: [...draft.sections, newBlock] });
  };

  const moveBlock = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= draft.sections.length) return;
    const copy = [...draft.sections];
    const [moved] = copy.splice(index, 1);
    copy.splice(nextIdx, 0, moved);
    updateDraft({ ...draft, sections: copy });
  };

  const removeBlock = (blockId: string) => {
    updateDraft({ ...draft, sections: draft.sections.filter((b) => b.id !== blockId) });
  };

  const toggleUserSelection = (u: TargetingUserOption) => {
    const currentlySelected = isUserSelectedInAudience(u, activeAudience);
    if (currentlySelected) {
      const nextUserIds = activeAudience.user_ids.filter((id) => id !== u.id);
      const baseMatched = matchesBaseAudienceRule(u, activeAudience);
      const nextExcludeIds = baseMatched
        ? Array.from(new Set([...activeAudience.exclude_user_ids, u.id]))
        : activeAudience.exclude_user_ids;
      updateFilter({
        ...activeAudience,
        user_ids: nextUserIds,
        exclude_user_ids: nextExcludeIds,
      });
      return;
    }

    const nextExcludeIds = activeAudience.exclude_user_ids.filter((id) => id !== u.id);
    const nextFilterWithoutDirect: AudienceFilter = {
      ...activeAudience,
      exclude_user_ids: nextExcludeIds,
    };
    const matchedByBase = matchesBaseAudienceRule(u, nextFilterWithoutDirect);
    const nextUserIds = matchedByBase
      ? activeAudience.user_ids
      : Array.from(new Set([...activeAudience.user_ids, u.id]));
    updateFilter({
      ...activeAudience,
      exclude_user_ids: nextExcludeIds,
      user_ids: nextUserIds,
    });
  };

  const handleSelectAllInActiveRole = () => {
    const isNarrowed = Boolean(debouncedRoleSearch) || selectionViewFilter !== "all";
    if (!isNarrowed) {
      const loadedIds = new Set(roleUsers.map((u) => u.id));
      if (activeAudience.mode === "all_active") {
        updateFilter({
          ...activeAudience,
          exclude_roles: activeAudience.exclude_roles.filter((r) => r !== activeRole),
          exclude_user_ids: activeAudience.exclude_user_ids.filter((id) => !loadedIds.has(id)),
        });
        return;
      }

      const nextRoles = activeAudience.roles.includes(activeRole)
        ? activeAudience.roles
        : [...activeAudience.roles, activeRole];
      const nextExcludeRoles = activeAudience.exclude_roles.filter((r) => r !== activeRole);
      const nextCohortIds =
        activeRole === "student" ? studentCohortFilter : activeAudience.cohort_ids;
      const nextExcludeUserIds = activeAudience.exclude_user_ids.filter((id) => !loadedIds.has(id));
      const nextUserIds = activeAudience.user_ids.filter((id) => !loadedIds.has(id));
      updateFilter({
        ...activeAudience,
        mode: "filtered",
        roles: nextRoles,
        exclude_roles: nextExcludeRoles,
        cohort_ids: nextCohortIds,
        exclude_user_ids: nextExcludeUserIds,
        user_ids: nextUserIds,
      });
      return;
    }

    const visibleIds = new Set(displayedRoleUsers.map((u) => u.id));
    const nextExcludeIds = activeAudience.exclude_user_ids.filter((id) => !visibleIds.has(id));
    const tempFilter: AudienceFilter = { ...activeAudience, exclude_user_ids: nextExcludeIds };
    const toAdd = displayedRoleUsers
      .filter((u) => !matchesBaseAudienceRule(u, tempFilter))
      .map((u) => u.id);
    updateFilter({
      ...activeAudience,
      exclude_user_ids: nextExcludeIds,
      user_ids: Array.from(new Set([...activeAudience.user_ids, ...toAdd])),
    });
  };

  const handleClearActiveRole = () => {
    const isNarrowed = Boolean(debouncedRoleSearch) || selectionViewFilter !== "all";
    if (!isNarrowed) {
      const loadedIds = new Set(roleUsers.map((u) => u.id));
      if (activeAudience.mode === "all_active") {
        updateFilter({
          ...activeAudience,
          exclude_roles: Array.from(new Set([...activeAudience.exclude_roles, activeRole])),
          user_ids: activeAudience.user_ids.filter((id) => !loadedIds.has(id)),
        });
        return;
      }

      const nextRoles = activeAudience.roles.filter((r) => r !== activeRole);
      const nextCohortIds = activeRole === "student" ? [] : activeAudience.cohort_ids;
      const nextUserIds = activeAudience.user_ids.filter((id) => !loadedIds.has(id));
      const nextExcludeIds = activeAudience.exclude_user_ids.filter((id) => !loadedIds.has(id));
      updateFilter({
        ...activeAudience,
        roles: nextRoles,
        cohort_ids: nextCohortIds,
        user_ids: nextUserIds,
        exclude_user_ids: nextExcludeIds,
      });
      return;
    }

    const visibleIds = new Set(displayedRoleUsers.map((u) => u.id));
    const nextUserIds = activeAudience.user_ids.filter((id) => !visibleIds.has(id));
    const extraExcludes = displayedRoleUsers
      .filter((u) => matchesBaseAudienceRule(u, activeAudience))
      .map((u) => u.id);
    updateFilter({
      ...activeAudience,
      user_ids: nextUserIds,
      exclude_user_ids: Array.from(new Set([...activeAudience.exclude_user_ids, ...extraExcludes])),
    });
  };

  const handleStudentCohortFilterChange = (nextCohorts: string[]) => {
    setStudentCohortFilter(nextCohorts);
    if (activeAudience.mode === "filtered" && activeAudience.roles.includes("student")) {
      updateFilter({
        ...activeAudience,
        cohort_ids: nextCohorts,
      });
    }
  };

  const handleSelectAllActiveUsers = () => {
    setStudentCohortFilter([]);
    updateFilter({
      ...activeAudience,
      mode: "all_active",
      roles: [],
      cohort_ids: [],
      exclude_roles: [],
      user_ids: [],
      exclude_user_ids: [],
    });
  };

  const handleClearAllAudience = () => {
    setStudentCohortFilter([]);
    updateFilter({
      ...activeAudience,
      mode: "filtered",
      roles: [],
      cohort_ids: [],
      exclude_roles: [],
      user_ids: [],
      exclude_user_ids: [],
    });
  };

  const totalRecipients = recipientPreview?.total_count ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onBack} className={BTN_SECONDARY}>
          <List className="w-4 h-4" />
          <span>Back to Announcements</span>
        </button>

        {feedback && (
          <div
            className={`px-3.5 py-2 rounded-[10px] text-xs font-semibold border ${
              feedback.type === "ok"
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                : "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30"
            }`}
          >
            {feedback.text}
          </div>
        )}
      </div>

      <div className="rounded-[10px] border border-border bg-card p-5 flex flex-col">
        {/* Studio Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border">
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status={serverItem.status} />
            {serverItem.status !== "draft" && (
              <span className="px-2.5 py-1 rounded-[10px] text-xs font-semibold bg-primary/15 text-primary border border-primary/30">
                {serverItem.counts.sent} / {serverItem.counts.total} sent
              </span>
            )}
            <div className="flex items-center rounded-[10px] border border-border p-0.5 bg-card">
              <button
                type="button"
                onClick={() => setEditorTab("compose")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-colors ${
                  editorTab === "compose" ? "bg-primary text-primary-foreground" : "text-foreground"
                }`}
              >
                Compose Email
              </button>
              <button
                type="button"
                onClick={() => setEditorTab("audience")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-colors ${
                  editorTab === "audience" ? "bg-primary text-primary-foreground" : "text-foreground"
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Audience ({totalRecipients})</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {serverItem.status !== "draft" && (
              <button type="button" onClick={() => onOpenLogs(serverItem.id)} className={BTN_SECONDARY}>
                <FileText className="w-4 h-4" />
                <span>
                  Logs ({serverItem.counts.sent}/{serverItem.counts.total})
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => duplicateMutation.mutate()}
              disabled={duplicateMutation.isPending}
              className={BTN_SECONDARY}
            >
              <Copy className="w-4 h-4" />
              <span>Duplicate</span>
            </button>
            {!isLocked && (
              <button
                type="button"
                onClick={() => deleteMutation.mutate()}
                disabled={deleteMutation.isPending}
                className={BTN_SECONDARY}
              >
                <Trash2 className="w-4 h-4 text-destructive" />
                <span>Delete</span>
              </button>
            )}
            {!isLocked && (
              <button
                type="button"
                onClick={() => saveMutation.mutate(draft)}
                disabled={saveMutation.isPending}
                className={BTN_SECONDARY}
              >
                <Check className="w-4 h-4" />
                <span>{dirty ? "Save Draft" : "Saved"}</span>
              </button>
            )}
            {!isLocked && (
              <button
                type="button"
                onClick={() => setPublishConfirmOpen(true)}
                disabled={totalRecipients === 0}
                className={BTN_PRIMARY}
              >
                <Send className="w-4 h-4" />
                <span>Publish ({totalRecipients})</span>
              </button>
            )}
          </div>
        </div>

        {/* Two-Column Split: Composer/Audience Left, Sandboxed 1:1 Iframe Preview Right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-5">
          {/* Left Column */}
          <div className="lg:col-span-6 space-y-5">
            {editorTab === "compose" ? (
              <div className="space-y-5">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Internal Title
                  </label>
                  <input
                    type="text"
                    value={draft.title}
                    disabled={isLocked}
                    onChange={(e) => updateDraft({ ...draft, title: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                  <div className="sm:col-span-7">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Email Subject Line
                      </label>
                      {!isLocked && (
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft({
                              ...draft,
                              subject: draft.subject ? `${draft.subject} {first_name}` : "{first_name}",
                            })
                          }
                          className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                        >
                          + Insert {"{first_name}"}
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={draft.subject}
                      disabled={isLocked}
                      onChange={(e) => updateDraft({ ...draft, subject: e.target.value })}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                      Subtitle / Date (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. December 2026"
                      value={draft.eyebrow}
                      disabled={isLocked}
                      onChange={(e) => updateDraft({ ...draft, eyebrow: e.target.value })}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Headline
                    </label>
                    {!isLocked && (
                      <button
                        type="button"
                        onClick={() => updateDraft({ ...draft, headline: `${draft.headline} {first_name}` })}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        + Insert {"{first_name}"}
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={draft.headline}
                    disabled={isLocked}
                    onChange={(e) => updateDraft({ ...draft, headline: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Intro Text
                    </label>
                    {!isLocked && (
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft({
                            ...draft,
                            intro_text: draft.intro_text ? `${draft.intro_text} {first_name}` : "{first_name}",
                          })
                        }
                        className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                      >
                        + Insert {"{first_name}"}
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    value={draft.intro_text}
                    disabled={isLocked}
                    onChange={(e) => updateDraft({ ...draft, intro_text: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </div>

                {/* Banner Image */}
                <div className="pt-2 border-t border-border space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Header Banner Image
                    </span>
                    {!isLocked && (
                      <div className="flex items-center gap-3">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) bannerUploadMutation.mutate(f);
                            e.target.value = "";
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={bannerUploadMutation.isPending}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{bannerUploadMutation.isPending ? "Uploading..." : "Upload Image"}</span>
                        </button>
                        {draft.banner_url && (
                          <button
                            type="button"
                            onClick={() => updateDraft({ ...draft, banner_url: null, banner_alt: null })}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-destructive hover:underline"
                          >
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>Clear</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-8">
                      <input
                        type="url"
                        placeholder="https://... or /files/website-assets/..."
                        value={draft.banner_url ?? ""}
                        disabled={isLocked}
                        onChange={(e) => updateDraft({ ...draft, banner_url: e.target.value || null })}
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <input
                        type="text"
                        placeholder="Alt text"
                        value={draft.banner_alt ?? ""}
                        disabled={isLocked}
                        onChange={(e) => updateDraft({ ...draft, banner_alt: e.target.value || null })}
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>
                </div>

                {/* Structured Content Blocks */}
                <div className="pt-2 border-t border-border space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Content Blocks ({draft.sections.length})
                    </span>
                    {!isLocked && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button type="button" onClick={() => addBlock("paragraph")} className={BTN_SECONDARY}>
                          <Plus className="w-3.5 h-3.5" />
                          <span>Paragraph</span>
                        </button>
                        <button type="button" onClick={() => addBlock("callout")} className={BTN_SECONDARY}>
                          <Plus className="w-3.5 h-3.5" />
                          <span>Callout</span>
                        </button>
                        <button type="button" onClick={() => addBlock("bullets")} className={BTN_SECONDARY}>
                          <Plus className="w-3.5 h-3.5" />
                          <span>Bullet List</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-3">
                    {draft.sections.map((block, index) => (
                      <div
                        key={block.id}
                        className="rounded-[10px] border border-border bg-muted/40 p-3.5 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-primary">
                            {block.type === "paragraph"
                              ? "Rich Paragraph"
                              : block.type === "callout"
                                ? "Callout Box"
                                : "Bullet List"}
                          </span>
                          {!isLocked && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => moveBlock(index, -1)}
                                disabled={index === 0}
                                className="p-1 rounded-[10px] text-muted-foreground hover:text-foreground disabled:opacity-30"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveBlock(index, 1)}
                                disabled={index === draft.sections.length - 1}
                                className="p-1 rounded-[10px] text-muted-foreground hover:text-foreground disabled:opacity-30"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeBlock(block.id)}
                                className="p-1 rounded-[10px] text-destructive hover:bg-destructive/15"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {block.type === "paragraph" && (
                          <div className="space-y-1.5">
                            <textarea
                              rows={3}
                              value={block.text}
                              disabled={isLocked}
                              onChange={(e) => updateBlock(block.id, () => ({ ...block, text: e.target.value }))}
                              className={INPUT_CLASS}
                            />
                            {!isLocked && (
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <button
                                  type="button"
                                  onClick={() => updateBlock(block.id, () => ({ ...block, text: `${block.text} **bold**` }))}
                                  className="px-2 py-1 rounded-[10px] border border-border font-bold hover:bg-muted"
                                >
                                  B
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateBlock(block.id, () => ({ ...block, text: `${block.text} *italic*` }))}
                                  className="px-2 py-1 rounded-[10px] border border-border italic hover:bg-muted"
                                >
                                  I
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateBlock(block.id, () => ({
                                      ...block,
                                      text: `${block.text} [Portal Link](https://portal.spacepoint.ae)`,
                                    }))
                                  }
                                  className="px-2 py-1 rounded-[10px] border border-border font-medium hover:bg-muted cursor-pointer"
                                >
                                  + Link
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateBlock(block.id, () => ({
                                      ...block,
                                      text: block.text ? `${block.text} {first_name}` : "{first_name}",
                                    }))
                                  }
                                  className="px-2 py-1 rounded-[10px] border border-border font-medium text-primary hover:bg-muted cursor-pointer"
                                >
                                  + Insert {"{first_name}"}
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {block.type === "callout" && (
                          <div className="space-y-2.5">
                            <input
                              type="text"
                              placeholder="Callout heading"
                              value={block.title}
                              disabled={isLocked}
                              onChange={(e) => updateBlock(block.id, () => ({ ...block, title: e.target.value }))}
                              className={INPUT_CLASS}
                            />
                            <textarea
                              rows={2}
                              value={block.body}
                              disabled={isLocked}
                              onChange={(e) => updateBlock(block.id, () => ({ ...block, body: e.target.value }))}
                              className={INPUT_CLASS}
                            />
                            {!isLocked && (
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateBlock(block.id, () => ({
                                      ...block,
                                      body: block.body ? `${block.body} {first_name}` : "{first_name}",
                                    }))
                                  }
                                  className="px-2 py-1 rounded-[10px] border border-border font-medium text-primary hover:bg-muted cursor-pointer"
                                >
                                  + Insert {"{first_name}"}
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {block.type === "bullets" && (
                          <div className="space-y-2">
                            <input
                              type="text"
                              placeholder="List heading"
                              value={block.heading}
                              disabled={isLocked}
                              onChange={(e) => updateBlock(block.id, () => ({ ...block, heading: e.target.value }))}
                              className={INPUT_CLASS}
                            />
                            <div className="space-y-1.5">
                              {block.items.map((item, itemIdx) => (
                                <div key={itemIdx} className="flex items-center gap-2">
                                  <input
                                    type="text"
                                    value={item}
                                    disabled={isLocked}
                                    onChange={(e) => {
                                      const nextItems = [...block.items];
                                      nextItems[itemIdx] = e.target.value;
                                      updateBlock(block.id, () => ({ ...block, items: nextItems }));
                                    }}
                                    className={INPUT_CLASS}
                                  />
                                  {!isLocked && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const nextItems = block.items.filter((_, idx) => idx !== itemIdx);
                                        updateBlock(block.id, () => ({ ...block, items: nextItems }));
                                      }}
                                      className="p-2 rounded-[10px] text-muted-foreground hover:text-destructive"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  )}
                                </div>
                              ))}
                              {!isLocked && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateBlock(block.id, () => ({ ...block, items: [...block.items, "New item"] }))
                                  }
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>Add Bullet Item</span>
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* CTA + Footer */}
                <div className="pt-2 border-t border-border grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                      CTA Button Label
                    </label>
                    <input
                      type="text"
                      value={draft.cta_label ?? ""}
                      disabled={isLocked}
                      onChange={(e) => updateDraft({ ...draft, cta_label: e.target.value || null })}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                      CTA Button URL
                    </label>
                    <input
                      type="url"
                      value={draft.cta_url ?? ""}
                      disabled={isLocked}
                      onChange={(e) => updateDraft({ ...draft, cta_url: e.target.value || null })}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Footer Note
                  </label>
                  <input
                    type="text"
                    value={draft.footer_note}
                    disabled={isLocked}
                    onChange={(e) => updateDraft({ ...draft, footer_note: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
            ) : (
              /* Audience Tab — Inline Two-Pane Role & Member Filter Picker */
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Select Audience by Role
                    </span>
                    <span className="px-2 py-0.5 rounded-[10px] text-xs font-semibold bg-primary/15 text-primary border border-primary/30 tabular-nums">
                      {totalRecipients} selected
                    </span>
                  </div>
                  {!isLocked && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSelectAllActiveUsers}
                        className="h-7 px-2.5 rounded-[10px] border border-border bg-card hover:border-primary text-xs font-medium text-foreground transition-colors cursor-pointer"
                      >
                        Select everyone
                      </button>
                      {totalRecipients > 0 && (
                        <button
                          type="button"
                          onClick={handleClearAllAudience}
                          className="h-7 px-2.5 rounded-[10px] border border-border bg-card hover:border-destructive hover:text-destructive text-xs font-medium text-muted-foreground transition-colors cursor-pointer"
                        >
                          Clear all
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Inline Two-Pane Picker (Left: Roles, Right: Members + Cohort Extra Filter for Students) */}
                <div className="rounded-[10px] border border-border bg-card overflow-hidden grid grid-cols-1 sm:grid-cols-12 min-h-[380px]">
                  {/* Left Pane: Role Categories */}
                  <div className="sm:col-span-4 border-b sm:border-b-0 sm:border-r border-border bg-card max-h-[420px] overflow-y-auto divide-y divide-border">
                    {ALL_ROLES.map((role) => {
                      const isActive = activeRole === role;
                      const totalForRole = roleCounts[role] ?? 0;
                      const selectedForRole = selectedCountByRole.get(role) ?? 0;
                      const hasCohortScope =
                        role === "student" &&
                        activeAudience.mode === "filtered" &&
                        activeAudience.roles.includes("student") &&
                        activeAudience.cohort_ids.length > 0;

                      return (
                        <button
                          key={role}
                          type="button"
                          onClick={() => {
                            setActiveRole(role);
                            setRoleUserSearch("");
                            setSelectionViewFilter("all");
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-none text-left text-xs transition-colors cursor-pointer ${
                            isActive
                              ? "bg-primary/15 text-primary font-semibold"
                              : "text-foreground hover:bg-muted/40 font-medium"
                          }`}
                        >
                          <span className="min-w-0 flex flex-col">
                            <span>{ROLE_LABEL[role]}</span>
                            {hasCohortScope && (
                              <span className="text-[11px] font-normal text-muted-foreground tabular-nums">
                                {activeAudience.cohort_ids.length} cohort{activeAudience.cohort_ids.length === 1 ? "" : "s"}
                              </span>
                            )}
                          </span>
                          <span
                            className={`shrink-0 px-1.5 py-0.5 rounded-[10px] text-[11px] font-semibold tabular-nums ${
                              selectedForRole > 0
                                ? totalForRole > 0 && selectedForRole >= totalForRole
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-primary/20 text-primary"
                                : "text-muted-foreground"
                            }`}
                          >
                            {selectedForRole > 0 ? `${selectedForRole}/${totalForRole}` : totalForRole}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Right Pane: Role Members, Cohort Extra Filter (Students), Search, Select All / Clear */}
                  <div className="sm:col-span-8 flex flex-col min-w-0">
                    {/* Role Pane Header */}
                    <div className="px-3 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-foreground">
                          {ROLE_LABEL[activeRole]}
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {selectedCountByRole.get(activeRole) ?? 0} of {roleCounts[activeRole] ?? 0} selected
                        </span>
                      </div>
                      {!isLocked && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleSelectAllInActiveRole}
                            disabled={displayedRoleUsers.length === 0 || allDisplayedSelected}
                            className="text-xs font-semibold text-primary hover:underline disabled:opacity-40 cursor-pointer"
                          >
                            Select all
                          </button>
                          <button
                            type="button"
                            onClick={handleClearActiveRole}
                            disabled={(selectedCountByRole.get(activeRole) ?? 0) === 0}
                            className="text-xs font-semibold text-muted-foreground hover:text-destructive disabled:opacity-40 cursor-pointer"
                          >
                            Clear
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Extra Cohort Filter for Students */}
                    {activeRole === "student" && (
                      <div className="px-3 py-2.5 border-b border-border bg-muted/15 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                            Cohort Filter (Students)
                          </span>
                          {studentCohortFilter.length > 0 && !isLocked && (
                            <button
                              type="button"
                              onClick={() => handleStudentCohortFilterChange([])}
                              className="text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                            >
                              All cohorts
                            </button>
                          )}
                        </div>
                        <SearchableSelect
                          value=""
                          disabled={isLocked}
                          onChange={(cohortId) => {
                            if (!cohortId || studentCohortFilter.includes(cohortId)) return;
                            handleStudentCohortFilterChange([...studentCohortFilter, cohortId]);
                          }}
                          placeholder="Filter students by cohort..."
                          searchPlaceholder="Search cohort..."
                          className="w-full bg-card"
                          options={allCohorts
                            .filter((c) => !studentCohortFilter.includes(c.id))
                            .map((c) => ({
                              value: c.id,
                              label: c.program_name ? `${c.name} (${c.program_name})` : c.name,
                            }))}
                        />
                        {studentCohortFilter.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {studentCohortFilter.map((cid) => {
                              const c = cohortNameById.get(cid);
                              return (
                                <span
                                  key={cid}
                                  className="inline-flex items-center gap-1.5 rounded-[10px] border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-foreground"
                                >
                                  <span>{c ? c.name : cid}</span>
                                  {!isLocked && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleStudentCohortFilterChange(
                                          studentCohortFilter.filter((id) => id !== cid),
                                        )
                                      }
                                      aria-label={`Remove ${c?.name ?? "cohort"}`}
                                      className="text-muted-foreground hover:text-foreground cursor-pointer"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  )}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Search + Selection Status Filter */}
                    <div className="px-3 py-2 border-b border-border flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1.5 flex-1 min-w-[160px] rounded-[10px] border border-border bg-transparent px-2.5">
                        <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <input
                          type="text"
                          value={roleUserSearch}
                          onChange={(e) => setRoleUserSearch(e.target.value)}
                          placeholder={`Search ${ROLE_LABEL[activeRole].toLowerCase()}...`}
                          className="sp-bare-input w-full h-8 bg-transparent border-0 ring-0 shadow-none text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-0"
                        />
                        {roleUserSearch && (
                          <button
                            type="button"
                            onClick={() => setRoleUserSearch("")}
                            aria-label="Clear search"
                            className="text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="inline-flex items-center rounded-[10px] border border-border bg-transparent p-0.5 text-[11px]">
                        {(["all", "selected", "unselected"] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setSelectionViewFilter(st)}
                            className={`px-2 py-1 rounded-[8px] font-medium transition-colors cursor-pointer ${
                              selectionViewFilter === st
                                ? "bg-primary text-primary-foreground"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {st === "all" ? "All" : st === "selected" ? "Selected" : "Unselected"}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Member Checkbox List */}
                    <div className="flex-1 max-h-72 overflow-y-auto divide-y divide-border">
                      {loadingRoleUsers && roleUsers.length === 0 ? (
                        <div className="py-10 text-center text-xs text-muted-foreground">
                          Loading members...
                        </div>
                      ) : displayedRoleUsers.length === 0 ? (
                        <div className="py-10 text-center text-xs text-muted-foreground">
                          No matching {ROLE_LABEL[activeRole].toLowerCase()} found.
                        </div>
                      ) : (
                        displayedRoleUsers.map((u) => {
                          const selected = isUserSelectedInAudience(u, activeAudience);
                          return (
                            <button
                              key={u.id}
                              type="button"
                              disabled={isLocked}
                              onClick={() => toggleUserSelection(u)}
                              className={`w-full flex items-start gap-2.5 rounded-none px-3 py-2.5 text-left transition-colors ${
                                selected ? "bg-primary/10" : "hover:bg-muted/40"
                              } ${isLocked ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}
                            >
                              <span
                                className={`mt-0.5 w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${
                                  selected
                                    ? "bg-primary border-primary text-primary-foreground"
                                    : "border-border bg-transparent"
                                }`}
                              >
                                {selected && <Check className="w-3 h-3" strokeWidth={3} />}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-medium text-foreground break-words">
                                  {u.full_name}
                                </span>
                                <span className="block text-xs text-muted-foreground break-all">
                                  {u.email}
                                </span>
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>

                {/* Optional Team Member CC */}
                <div className="pt-2 border-t border-border space-y-2.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
                    CC Team Members (Optional)
                  </span>
                  <CcRecipientsPicker
                    recipientsQueryKey={["announcement-cc-recipients"]}
                    fetchRecipients={() => listAnnouncementCcRecipientsApi()}
                    selectedIds={activeAudience.cc_user_ids ?? []}
                    onChangeIds={(nextIds) =>
                      updateFilter({ ...activeAudience, cc_user_ids: nextIds })
                    }
                    ccMode={activeAudience.cc_mode ?? "each"}
                    onChangeMode={(nextMode) =>
                      updateFilter({ ...activeAudience, cc_mode: nextMode })
                    }
                    allowPerEmail
                    disabled={isLocked}
                  />
                  {(activeAudience.cc_user_ids?.length ?? 0) > 0 &&
                    (activeAudience.cc_mode ?? "each") === "each" &&
                    totalRecipients > 50 && (
                      <div className="rounded-[10px] border border-yellow-500/50 bg-yellow-500/10 p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs text-yellow-800 dark:text-yellow-300">
                        <div className="flex items-start gap-2 min-w-0 flex-1">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span className="leading-snug">
                            Sending to <strong className="tabular-nums">{totalRecipients}</strong> recipients with{" "}
                            <strong>Each email</strong> selected will deliver{" "}
                            <strong className="tabular-nums">{totalRecipients}</strong> separate CC emails to each
                            copied team member. Use <strong>Single summary</strong> instead, or ignore to continue.
                          </span>
                        </div>
                        {!isLocked && (
                          <button
                            type="button"
                            onClick={() =>
                              updateFilter({ ...activeAudience, cc_mode: "summary" })
                            }
                            className="shrink-0 h-8 px-3 rounded-[10px] border border-yellow-600/40 bg-yellow-500/20 hover:bg-yellow-500/30 font-semibold text-yellow-900 dark:text-yellow-200 transition-colors cursor-pointer"
                          >
                            Switch to Single summary
                          </button>
                        )}
                      </div>
                    )}
                </div>

                {/* Live Resolved Recipients + Role Breakdown */}
                <div className="pt-2 border-t border-border space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Resolved Active Recipients
                    </span>
                    <div className="flex items-center gap-2">
                      {loadingRecipients && <span className="text-xs text-muted-foreground">Updating...</span>}
                      <span className="px-2.5 py-0.5 rounded-[10px] text-xs font-semibold bg-primary/15 text-primary border border-primary/30">
                        {totalRecipients} total
                      </span>
                    </div>
                  </div>

                  {recipientPreview && recipientPreview.role_breakdown.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {recipientPreview.role_breakdown.map((rb) => (
                        <span
                          key={rb.role}
                          className="px-2.5 py-1 rounded-[10px] text-xs font-semibold bg-muted text-foreground border border-border"
                        >
                          {ROLE_LABEL[rb.role as Role] ?? rb.role}: {rb.count}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="max-h-56 overflow-y-auto space-y-1.5">
                    {(recipientPreview?.recipients ?? []).map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border bg-card px-3 py-2"
                      >
                        <div>
                          <div className="text-sm font-semibold">{r.full_name}</div>
                          <div className="text-xs text-muted-foreground">{r.email}</div>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {r.roles.map((role) => (
                            <span
                              key={role}
                              className="px-2 py-0.5 rounded-[10px] text-xs font-medium bg-muted text-muted-foreground"
                            >
                              {ROLE_LABEL[role] ?? role}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                    {!loadingRecipients && totalRecipients === 0 && (
                      <div className="rounded-[10px] border border-border p-4 text-center text-sm text-muted-foreground">
                        No active recipients matched current filters.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: 1:1 Sandboxed Iframe Preview */}
          <div className="lg:col-span-6 flex flex-col rounded-[10px] border border-border bg-muted/40 overflow-hidden min-h-[640px]">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-card border-b border-border">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-primary" />
                <span className="text-xs font-bold uppercase tracking-wider">User view</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center rounded-[10px] border border-border p-0.5">
                  <button
                    type="button"
                    onClick={() => setPreviewDevice("desktop")}
                    className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-[8px] ${
                      previewDevice === "desktop" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    <span>600px</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice("mobile")}
                    className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-[8px] ${
                      previewDevice === "mobile" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>375px</span>
                  </button>
                </div>

                <div className="flex items-center rounded-[10px] border border-border p-0.5">
                  <button
                    type="button"
                    onClick={() => setPreviewFormat("html")}
                    className={`px-2 py-1 text-xs font-semibold rounded-[8px] ${
                      previewFormat === "html"
                        ? "bg-foreground text-background"
                        : "text-muted-foreground"
                    }`}
                  >
                    HTML
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewFormat("text")}
                    className={`px-2 py-1 text-xs font-semibold rounded-[8px] ${
                      previewFormat === "text"
                        ? "bg-foreground text-background"
                        : "text-muted-foreground"
                    }`}
                  >
                    Text
                  </button>
                </div>
              </div>
            </div>

            <div className="px-4 py-2 bg-muted/60 border-b border-border flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-muted-foreground">Subject:</span>
              <span className="font-semibold">
                {renderedPreview?.subject || draft.subject || "(No subject)"}
              </span>
            </div>

            <div className="flex-1 overflow-auto p-4 flex justify-center items-start">
              {previewFormat === "html" ? (
                <iframe
                  title="1:1 Email Preview"
                  sandbox=""
                  srcDoc={renderedPreview?.html ?? ""}
                  style={{
                    width: previewDevice === "desktop" ? "620px" : "375px",
                    maxWidth: "100%",
                    height: "700px",
                  }}
                  className="rounded-[10px] border border-border bg-white transition-all"
                />
              ) : (
                <pre
                  style={{ width: previewDevice === "desktop" ? "620px" : "375px", maxWidth: "100%" }}
                  className="rounded-[10px] border border-border bg-card p-5 text-xs font-mono whitespace-pre-wrap"
                >
                  {renderedPreview?.text ?? ""}
                </pre>
              )}
            </div>

            {/* Test Send Bar */}
            <div className="px-3.5 py-2.5 bg-card border-t border-border flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                <Mail className="w-4 h-4 text-muted-foreground shrink-0" />
                <input
                  type="email"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  placeholder="Test email address"
                  className="w-full rounded-[10px] border border-border bg-background px-3 py-1.5 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={() => testSendMutation.mutate()}
                disabled={!testEmail.trim() || testSendMutation.isPending}
                className={BTN_SECONDARY}
              >
                <Send className="w-3.5 h-3.5" />
                <span>{testSendMutation.isPending ? "Sending..." : "Send Test Email"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Pre-Send Confirmation Modal with Role Breakdown */}
      {publishConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-[10px] border border-border bg-card p-6 space-y-4 shadow-2xl">
            <h3 className="text-lg font-bold">Confirm Broadcast</h3>
            <div className="space-y-3 text-sm">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
                  Subject
                </span>
                <span className="font-semibold">{draft.subject}</span>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
                    Total Active Recipients
                  </span>
                  <span className="text-xl font-bold text-primary">
                    {totalRecipients}
                  </span>
                </div>
                {recipientPreview && recipientPreview.excluded_inactive_count > 0 && (
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
                      Inactive Excluded
                    </span>
                    <span className="text-sm font-semibold">{recipientPreview.excluded_inactive_count}</span>
                  </div>
                )}
              </div>

              {recipientPreview && recipientPreview.role_breakdown.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
                    Role Breakdown
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {recipientPreview.role_breakdown.map((rb) => (
                      <span
                        key={rb.role}
                        className="px-2.5 py-1 rounded-[10px] text-xs font-semibold bg-muted border border-border"
                      >
                        {ROLE_LABEL[rb.role as Role] ?? rb.role}: {rb.count}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {(activeAudience.cc_user_ids?.length ?? 0) > 0 && (
                <div className="space-y-2 pt-2 border-t border-border">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      CC Team Members
                    </span>
                    <span className="px-2.5 py-0.5 rounded-[10px] text-xs font-semibold bg-secondary border border-border text-foreground tabular-nums">
                      {activeAudience.cc_user_ids!.length} selected —{" "}
                      {(activeAudience.cc_mode ?? "each") === "summary" ? "Single summary" : "Each email"}
                    </span>
                  </div>
                  {(activeAudience.cc_mode ?? "each") === "each" && totalRecipients > 50 && (
                    <div className="rounded-[10px] border border-yellow-500/50 bg-yellow-500/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-yellow-800 dark:text-yellow-300">
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span className="leading-snug">
                          Each CC&apos;d team member will receive{" "}
                          <strong className="tabular-nums">{totalRecipients}</strong> separate emails. Switch to{" "}
                          <strong>Single summary</strong> to send 1 summary email, or ignore and send anyway.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => updateFilter({ ...activeAudience, cc_mode: "summary" })}
                        className="shrink-0 h-8 px-3 rounded-[10px] border border-yellow-600/40 bg-yellow-500/20 hover:bg-yellow-500/30 font-semibold text-yellow-900 dark:text-yellow-200 transition-colors cursor-pointer"
                      >
                        Switch to Single summary
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPublishConfirmOpen(false)}
                className={BTN_SECONDARY}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => publishMutation.mutate()}
                disabled={publishMutation.isPending || totalRecipients === 0}
                className={BTN_PRIMARY}
              >
                <Send className="w-4 h-4" />
                <span>{publishMutation.isPending ? "Queuing..." : `Confirm & Send (${totalRecipients})`}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Main Two-Stage Archive + Studio Page (/admin/announcements) ──────────────

export default function AdminAnnouncements() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [logsAnnouncementId, setLogsAnnouncementId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<AnnouncementStatus | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearch = useDebouncedValue(searchQuery, 250);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, debouncedSearch]);

  const { data: announcementsPage, isLoading, isFetching } = useQuery({
    queryKey: ["admin-announcements", statusFilter, debouncedSearch, page, pageSize],
    queryFn: () =>
      listAnnouncementsPagedApi({
        status: statusFilter,
        search: debouncedSearch,
        page,
        page_size: pageSize,
      }),
    placeholderData: keepPreviousData,
    refetchInterval: (q) =>
      q.state.data?.items?.some((a) => a.status === "sending") ? 2500 : false,
  });

  const items = announcementsPage?.items ?? [];
  const totalAnnouncements = announcementsPage?.total ?? 0;
  const totalPages = announcementsPage?.total_pages ?? 1;

  const createMutation = useMutation({
    mutationFn: () => createAnnouncementApi(blankDraftPayload()),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["admin-announcements"] });
      setSelectedId(created.id);
    },
  });

  return (
    <div className="space-y-6">
      {selectedId ? (
        <AnnouncementStudio
          announcementId={selectedId}
          onBack={() => setSelectedId(null)}
          onSelectId={(id) => setSelectedId(id)}
          onOpenLogs={(id) => setLogsAnnouncementId(id)}
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              Email Announcements
            </h1>
            <button
              type="button"
              onClick={() => createMutation.mutate()}
              disabled={createMutation.isPending}
              className={BTN_PRIMARY}
            >
              <Plus className="w-4 h-4" />
              <span>{createMutation.isPending ? "Creating..." : "New Announcement"}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(["all", "draft", "sending", "sent", "partial_failed"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-[10px] text-xs font-semibold transition-colors ${
                    statusFilter === st
                      ? "bg-primary text-primary-foreground"
                      : "border border-border bg-card text-foreground"
                  }`}
                >
                  {st === "all" ? "All" : STATUS_META[st].label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search title or subject"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={`${INPUT_CLASS} pl-9`}
              />
            </div>
          </div>

          <div className="rounded-[10px] border border-border bg-card overflow-x-auto">
            {isLoading && !announcementsPage ? (
              <Spinner />
            ) : items.length === 0 ? (
              <div className="py-6 flex flex-col items-center">
                <EmptyState
                  icon={<Mail className="w-10 h-10" />}
                  title="No announcements found"
                />
                <button
                  type="button"
                  onClick={() => createMutation.mutate()}
                  className={BTN_PRIMARY}
                >
                  <Plus className="w-4 h-4" />
                  <span>New Announcement</span>
                </button>
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    <th className="py-3 px-4">Announcement</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Progress</th>
                    <th className="py-3 px-4">Updated</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-sm">
                  {items.map((item) => (
                    <tr key={item.id} className="hover:bg-muted/40 transition-colors">
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => setSelectedId(item.id)}
                          className="text-left group"
                        >
                          <div className="font-semibold group-hover:text-primary">
                            {item.title}
                          </div>
                          <div className="text-xs text-muted-foreground mt-0.5">{item.subject}</div>
                        </button>
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="py-3.5 px-4">
                        {item.status === "draft" ? (
                          <span className="text-xs text-muted-foreground">Not published</span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold">
                              {item.counts.sent} / {item.counts.total}
                            </span>
                            {item.counts.failed > 0 && (
                              <span className="px-2 py-0.5 rounded-[10px] text-xs font-semibold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
                                {item.counts.failed} failed
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-muted-foreground">
                        {formatDateTime(item.updated_at)}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-2">
                          {item.status !== "draft" && (
                            <button
                              type="button"
                              onClick={() => setLogsAnnouncementId(item.id)}
                              className={BTN_SECONDARY}
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>Logs</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedId(item.id)}
                            className={BTN_PRIMARY}
                          >
                            <span>{item.status === "draft" ? "Edit" : "Inspect"}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <PaginationBar
            page={page}
            pageSize={pageSize}
            total={totalAnnouncements}
            totalPages={totalPages}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="announcements"
            isFetching={isFetching}
          />
        </div>
      )}

      {logsAnnouncementId && (
        <DeliveryLogsModal
          announcementId={logsAnnouncementId}
          onClose={() => setLogsAnnouncementId(null)}
        />
      )}
    </div>
  );
}
