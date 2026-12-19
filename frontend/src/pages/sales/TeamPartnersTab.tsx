import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Download, ExternalLink, FileSignature, Lock, Search, ShieldCheck } from "lucide-react";
import {
  getAdminUserAgreementBundleApi,
  issueAdminContractorAgreementApi,
  updateAdminComplianceChecksApi,
} from "@/api/contractorAgreements";
import {
  getSalesApplicantDetailApi,
  listAdminPartnersPagedApi,
  listSalesApplicantsApi,
  reviewApplicantStageApi,
  reviewSalesApplicantApi,
  updatePartnerProfileApi,
  updateSalesApplicantDeadlineApi,
  type PartnerApplicant,
} from "@/api/sales";
import { UserProfileModal } from "@/components/UserProfileModal";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PaginationBar } from "@/components/ui/PaginationBar";
import { SubNavTabs } from "@/components/ui/SubNavTabs";
import { EmptyState, Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { cn, ensureAbsoluteUrl, getErrorMessage } from "@/lib/utils";
import { DEFAULT_PAGE_SIZE } from "@/types/pagination";
import { formatAed, SalesBadge, type SalesBadgeTone } from "./common";
import { OnboardingDeadlineBadge } from "./OnboardingPlayer";

const APPLICANT_STATUS_TONE: Record<string, SalesBadgeTone> = {
  in_progress: "purple",
  under_review: "purple",
  approved: "green",
  rejected: "rose",
};

const DONE_STATUSES = new Set(["completed", "passed", "submitted"]);

export function TeamPartnersTab() {
  const toast = useToast();
  const qc = useQueryClient();

  const [subTab, setSubTab] = useState<"onboarding" | "roster">("onboarding");

  // Pipeline state
  const [appStatusFilter, setAppStatusFilter] = useState<string>("all");
  const [appSearch, setAppSearch] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const [adminNotes, setAdminNotes] = useState("");
  const [customDeadline, setCustomDeadline] = useState("");
  const [reopenDays, setReopenDays] = useState(3);

  // Roster state
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [agreementUserId, setAgreementUserId] = useState<string | null>(null);
  const [issueSchedules, setIssueSchedules] = useState<("A" | "B")[]>(["A"]);

  const applicantsQuery = useQuery({
    queryKey: ["sales", "admin", "applicants", "all"],
    queryFn: () => listSalesApplicantsApi("all"),
  });

  const detailQuery = useQuery({
    queryKey: ["sales", "admin", "applicant-detail", selectedUserId],
    queryFn: () => getSalesApplicantDetailApi(selectedUserId!),
    enabled: Boolean(selectedUserId),
  });

  useEffect(() => {
    if (detailQuery.data) {
      setAdminNotes(detailQuery.data.admin_notes ?? "");
      if (detailQuery.data.onboarding_deadline) {
        const d = new Date(detailQuery.data.onboarding_deadline);
        if (!Number.isNaN(d.getTime())) {
          const pad = (n: number) => String(n).padStart(2, "0");
          setCustomDeadline(
            `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`,
          );
        }
      } else {
        setCustomDeadline("");
      }
    }
  }, [detailQuery.data]);

  const rosterQuery = useQuery({
    queryKey: ["sales", "admin", "partners", debouncedSearch, page, pageSize],
    queryFn: () =>
      listAdminPartnersPagedApi({
        q: debouncedSearch || undefined,
        page,
        page_size: pageSize,
      }),
    placeholderData: keepPreviousData,
    enabled: subTab === "roster",
  });

  const reviewMut = useMutation({
    mutationFn: ({
      userId,
      decision,
      notes,
      resetDeadlineDays,
    }: {
      userId: string;
      decision: "approved" | "rejected" | "in_progress";
      notes?: string;
      resetDeadlineDays?: number;
    }) =>
      reviewSalesApplicantApi(userId, {
        decision,
        admin_notes: notes,
        reset_deadline_days: resetDeadlineDays,
      }),
    onSuccess: async (_, vars) => {
      await qc.invalidateQueries({ queryKey: ["sales", "admin"] });
      toast.success(
        vars.decision === "approved"
          ? "Applicant granted BD Partner role"
          : vars.decision === "in_progress"
            ? "Sent back to applicant for updates"
            : "Applicant rejected (Student role retained)",
      );
      if (vars.decision !== "in_progress") {
        setSelectedUserId(null);
      }
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const deadlineMut = useMutation({
    mutationFn: ({
      userId,
      body,
    }: {
      userId: string;
      body: { onboarding_deadline?: string | null; extend_days?: number; clear_deadline?: boolean };
    }) => updateSalesApplicantDeadlineApi(userId, body),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["sales", "admin"] });
      toast.success("Onboarding deadline updated");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const stageReviewMut = useMutation({
    mutationFn: ({
      userId,
      stageId,
      decision,
      notes,
      resetDeadlineDays,
    }: {
      userId: string;
      stageId: string;
      decision: "approved" | "revision_requested";
      notes?: string;
      resetDeadlineDays?: number;
    }) =>
      reviewApplicantStageApi(userId, stageId, {
        decision,
        reviewer_notes: notes,
        reset_deadline_days: resetDeadlineDays,
      }),
    onSuccess: async (_, vars) => {
      await qc.invalidateQueries({ queryKey: ["sales", "admin"] });
      toast.success(
        vars.decision === "approved" ? "Stage approved" : "Stage revision requested",
      );
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const updatePartnerMut = useMutation({
    mutationFn: ({
      userId,
      body,
    }: {
      userId: string;
      body: {
        partner_status?: "active" | "paused" | "suspended";
        active_cap_override?: number | null;
        clear_cap_override?: boolean;
        agreement_signed?: boolean;
      };
    }) => updatePartnerProfileApi(userId, body),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["sales", "admin", "partners"] });
      toast.success("Partner profile updated");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const bundleQuery = useQuery({
    queryKey: ["contractor-agreements", "admin", agreementUserId],
    queryFn: () => getAdminUserAgreementBundleApi(agreementUserId!),
    enabled: !!agreementUserId,
  });

  const issueAgreementMut = useMutation({
    mutationFn: () =>
      issueAdminContractorAgreementApi(agreementUserId!, { schedules: issueSchedules }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["contractor-agreements", "admin", agreementUserId] });
      await qc.invalidateQueries({ queryKey: ["sales", "admin", "partners"] });
      toast.success("Contractor agreement issued");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const complianceMut = useMutation({
    mutationFn: ({
      agreementId,
      checks,
    }: {
      agreementId: string;
      checks: { key: string; received: boolean }[];
    }) => updateAdminComplianceChecksApi(agreementId, checks),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["contractor-agreements", "admin", agreementUserId] });
      toast.success("Compliance checklist updated");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const allApplicants = applicantsQuery.data ?? [];
  const nowMs = Date.now();
  const isOverdue = (a: PartnerApplicant) =>
    a.onboarding_status === "in_progress" &&
    Boolean(a.onboarding_deadline) &&
    new Date(a.onboarding_deadline!).getTime() < nowMs;

  const stats = useMemo(
    () => ({
      inProgress: allApplicants.filter((a) => a.onboarding_status === "in_progress").length,
      underReview: allApplicants.filter((a) => a.onboarding_status === "under_review").length,
      overdue: allApplicants.filter(isOverdue).length,
      approved: allApplicants.filter((a) => a.onboarding_status === "approved").length,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allApplicants],
  );

  const filteredApplicants = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    return allApplicants.filter((a) => {
      if (appStatusFilter === "expired") {
        if (!isOverdue(a)) return false;
      } else if (appStatusFilter !== "all" && a.onboarding_status !== appStatusFilter) {
        return false;
      }
      if (q) {
        return (
          a.full_name.toLowerCase().includes(q) ||
          a.email.toLowerCase().includes(q) ||
          (a.country || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allApplicants, appStatusFilter, appSearch]);

  const activeDetail = detailQuery.data;

  return (
    <div className="flex flex-col gap-5">
      <SubNavTabs
        tabs={[
          {
            key: "onboarding",
            label: `Onboarding Pipeline (${allApplicants.length})`,
          },
          { key: "roster", label: "Active Partners Roster" },
        ]}
        active={subTab}
        onChange={setSubTab}
      />

      {subTab === "onboarding" && (
        <div className="flex flex-col gap-5">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-[10px] border border-border bg-card p-4">
              <div className="text-xs font-semibold text-muted-foreground">In Progress</div>
              <div className="text-2xl font-bold tabular-nums mt-1">{stats.inProgress}</div>
            </div>
            <div className="rounded-[10px] border border-border bg-card p-4">
              <div className="text-xs font-semibold text-muted-foreground">Under Review</div>
              <div className="text-2xl font-bold text-primary tabular-nums mt-1">
                {stats.underReview}
              </div>
            </div>
            <div className="rounded-[10px] border border-border bg-card p-4">
              <div className="text-xs font-semibold text-muted-foreground">Overdue</div>
              <div className="text-2xl font-bold text-rose-600 tabular-nums mt-1">
                {stats.overdue}
              </div>
            </div>
            <div className="rounded-[10px] border border-border bg-card p-4">
              <div className="text-xs font-semibold text-muted-foreground">Approved Partners</div>
              <div className="text-2xl font-bold text-green-600 tabular-nums mt-1">
                {stats.approved}
              </div>
            </div>
          </div>

          {/* Search + Status Filter */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="text-xs font-semibold text-muted-foreground tabular-nums">
              {filteredApplicants.length} applicant{filteredApplicants.length === 1 ? "" : "s"}
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative">
                <Search
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  value={appSearch}
                  onChange={(e) => setAppSearch(e.target.value)}
                  placeholder="Search name or email..."
                  className="h-9 pl-8 pr-3 rounded-[10px] border border-border bg-card text-sm w-60"
                />
              </div>
              <select
                value={appStatusFilter}
                onChange={(e) => setAppStatusFilter(e.target.value)}
                className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm"
              >
                <option value="all">All Statuses</option>
                <option value="in_progress">In Progress</option>
                <option value="under_review">Under Review</option>
                <option value="expired">Overdue / Expired</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
          </div>

          {applicantsQuery.isLoading ? (
            <Spinner />
          ) : filteredApplicants.length === 0 ? (
            <div className="rounded-[10px] border border-border bg-card">
              <EmptyState title="No partner applicants matching filter" />
            </div>
          ) : (
            <div className="rounded-[10px] border border-border bg-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-secondary border-b border-border text-xs uppercase text-muted-foreground">
                    <th className="text-left px-4 py-3 font-bold">Applicant</th>
                    <th className="text-left px-4 py-3 font-bold">Status</th>
                    <th className="text-left px-4 py-3 font-bold">Step Progress</th>
                    <th className="text-left px-4 py-3 font-bold">Time Limit</th>
                    <th className="text-left px-4 py-3 font-bold">Started</th>
                    <th className="text-left px-4 py-3 font-bold">Submitted</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredApplicants.map((a) => (
                    <tr
                      key={a.user_id}
                      onClick={() => setSelectedUserId(a.user_id)}
                      className="border-b border-border last:border-b-0 hover:bg-secondary/40 transition-colors cursor-pointer"
                    >
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setProfileUserId(a.user_id);
                          }}
                          className="group inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary hover:underline text-left cursor-pointer"
                        >
                          <span>{a.full_name}</span>
                          <ExternalLink size={12} className="text-muted-foreground group-hover:text-primary shrink-0" />
                        </button>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground mt-0.5">
                          <span>{a.email}</span>
                          {a.country && <span>{a.country}</span>}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <SalesBadge tone={APPLICANT_STATUS_TONE[a.onboarding_status] ?? "neutral"}>
                          {a.onboarding_status.replace("_", " ")}
                        </SalesBadge>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {(a.stage_statuses || []).map((st, sIdx) => {
                              const done = st.status === "completed" || st.status === "approved";
                              const locked = st.status === "locked";
                              const rev = st.status === "revision_requested";
                              const pendingApr = st.status === "pending_approval";
                              return (
                                <span
                                  key={st.stage_id}
                                  title={`${st.title}: ${st.status}`}
                                  className={cn(
                                    "h-6 px-2 rounded-[10px] border text-[11px] font-bold inline-flex items-center gap-1 tabular-nums",
                                    done
                                      ? "border-green-500/40 bg-green-500/15 text-green-700 dark:text-green-400"
                                      : rev
                                        ? "border-rose-500/40 bg-rose-500/15 text-rose-600"
                                        : pendingApr
                                          ? "border-primary bg-primary/15 text-primary"
                                          : locked
                                            ? "border-border bg-muted/50 text-muted-foreground opacity-60"
                                            : "border-border bg-background text-foreground",
                                  )}
                                >
                                  {done ? (
                                    <Check size={11} />
                                  ) : locked ? (
                                    <Lock size={10} />
                                  ) : null}
                                  <span>S{sIdx + 1}</span>
                                </span>
                              );
                            })}
                            <span className="text-xs font-semibold tabular-nums text-muted-foreground ml-1">
                              {a.completed_count}/{a.total_required}
                            </span>
                          </div>
                          {a.current_step_title && (
                            <span className="text-xs text-muted-foreground">
                              {a.current_step_title}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <OnboardingDeadlineBadge
                          deadline={a.onboarding_deadline}
                          status={a.onboarding_status}
                          extensionUsed={a.onboarding_extension_used}
                          emptyFallback
                        />
                      </td>
                      <td className="px-4 py-3.5 text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                        {a.onboarding_started_at
                          ? new Date(a.onboarding_started_at).toLocaleDateString()
                          : "—"}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                        {a.onboarding_submitted_at
                          ? new Date(a.onboarding_submitted_at).toLocaleDateString()
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === "roster" && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search partner name or email"
              className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm w-full sm:w-72"
            />
          </div>

          {rosterQuery.isLoading ? (
            <Spinner />
          ) : (rosterQuery.data?.items.length ?? 0) === 0 ? (
            <div className="rounded-[10px] border border-border bg-card">
              <EmptyState title="No active BD partners" />
            </div>
          ) : (
            <>
              <div className="rounded-[10px] border border-border bg-card overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-secondary border-b border-border text-xs uppercase text-muted-foreground">
                      <th className="text-left px-4 py-3 font-bold">Partner</th>
                      <th className="text-left px-4 py-3 font-bold">Country</th>
                      <th className="text-left px-4 py-3 font-bold">Active Cap</th>
                      <th className="text-left px-4 py-3 font-bold">Cap Override</th>
                      <th className="text-left px-4 py-3 font-bold">Deals Won</th>
                      <th className="text-left px-4 py-3 font-bold">Commissions</th>
                      <th className="text-left px-4 py-3 font-bold">Agreement</th>
                      <th className="text-left px-4 py-3 font-bold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rosterQuery.data!.items.map((p) => (
                      <tr key={p.user_id} className="border-b border-border last:border-b-0">
                        <td className="px-4 py-3.5">
                          <button
                            type="button"
                            onClick={() => setProfileUserId(p.user_id)}
                            className="group inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary hover:underline text-left cursor-pointer"
                          >
                            <span>{p.full_name}</span>
                            <ExternalLink size={12} className="text-muted-foreground group-hover:text-primary shrink-0" />
                          </button>
                          <div className="text-xs text-muted-foreground">{p.email}</div>
                        </td>
                        <td className="px-4 py-3.5">{p.country || "—"}</td>
                        <td className="px-4 py-3.5 font-bold tabular-nums">
                          {p.active_assignments} / {p.effective_cap}
                        </td>
                        <td className="px-4 py-3.5">
                          <input
                            type="number"
                            min={1}
                            defaultValue={p.active_cap_override ?? ""}
                            placeholder={String(p.effective_cap)}
                            onBlur={(e) => {
                              const raw = e.target.value.trim();
                              if (raw === "" && p.active_cap_override != null) {
                                updatePartnerMut.mutate({
                                  userId: p.user_id,
                                  body: { clear_cap_override: true },
                                });
                              } else if (raw !== "" && Number(raw) !== p.active_cap_override) {
                                updatePartnerMut.mutate({
                                  userId: p.user_id,
                                  body: { active_cap_override: Number(raw) },
                                });
                              }
                            }}
                            className="h-8 w-20 px-2 rounded-[10px] border border-border bg-background text-xs tabular-nums"
                          />
                        </td>
                        <td className="px-4 py-3.5 tabular-nums">{p.won_count}</td>
                        <td className="px-4 py-3.5 tabular-nums">
                          {formatAed(p.collected_commissions_aed)}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() =>
                                updatePartnerMut.mutate({
                                  userId: p.user_id,
                                  body: { agreement_signed: !p.agreement_signed },
                                })
                              }
                              className="cursor-pointer"
                            >
                              <SalesBadge tone={p.agreement_signed ? "green" : "neutral"}>
                                {p.agreement_signed ? "Signed" : "Pending"}
                              </SalesBadge>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAgreementUserId(p.user_id);
                                setIssueSchedules(["A"]);
                              }}
                              className="h-7 px-2.5 rounded-[10px] border border-border bg-background text-xs font-semibold hover:border-primary inline-flex items-center gap-1 cursor-pointer"
                            >
                              <FileSignature size={12} />
                              <span>Agreement &amp; Docs</span>
                            </button>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <select
                            value={p.partner_status}
                            onChange={(e) =>
                              updatePartnerMut.mutate({
                                userId: p.user_id,
                                body: {
                                  partner_status: e.target.value as
                                    | "active"
                                    | "paused"
                                    | "suspended",
                                },
                              })
                            }
                            className="h-8 px-2 rounded-[10px] border border-border bg-background text-xs"
                          >
                            <option value="active">Active</option>
                            <option value="paused">Paused</option>
                            <option value="suspended">Suspended</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                page={page}
                pageSize={pageSize}
                total={rosterQuery.data!.total}
                totalPages={rosterQuery.data!.total_pages}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                isFetching={rosterQuery.isFetching}
              />
            </>
          )}
        </div>
      )}

      {/* Applicant Onboarding Detail & Review Modal */}
      <Dialog open={!!selectedUserId} onOpenChange={(open) => !open && setSelectedUserId(null)}>
        <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto rounded-[10px]">
          <DialogHeader>
            <DialogTitle>BD Applicant Onboarding Review</DialogTitle>
          </DialogHeader>
          {detailQuery.isLoading || !activeDetail ? (
            <Spinner />
          ) : (
            <div className="flex flex-col gap-5 text-sm">
              {/* Applicant Header */}
              <div className="rounded-[10px] border border-border bg-secondary/40 p-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="font-bold text-base">{activeDetail.full_name}</div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground mt-0.5">
                    <span>{activeDetail.email}</span>
                    {activeDetail.phone && <span className="tabular-nums">{activeDetail.phone}</span>}
                    {activeDetail.country && <span>{activeDetail.country}</span>}
                  </div>
                  {activeDetail.bio_notes && (
                    <p className="text-xs text-foreground mt-2">{activeDetail.bio_notes}</p>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <SalesBadge
                    tone={APPLICANT_STATUS_TONE[activeDetail.onboarding_status] ?? "neutral"}
                  >
                    {activeDetail.onboarding_status.replace("_", " ")}
                  </SalesBadge>
                  <OnboardingDeadlineBadge
                    deadline={activeDetail.onboarding_deadline}
                    status={activeDetail.onboarding_status}
                    extensionUsed={activeDetail.onboarding_extension_used}
                  />
                </div>
              </div>

              {/* Time Limit Controls (hidden once approved) */}
              {activeDetail.onboarding_status !== "approved" && (
                <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-3">
                  <strong className="text-xs uppercase tracking-wider text-muted-foreground">
                    Time Limit Management
                  </strong>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={deadlineMut.isPending}
                      onClick={() =>
                        deadlineMut.mutate({ userId: activeDetail.user_id, body: { extend_days: 3 } })
                      }
                      className="h-8 px-3 rounded-[10px] border border-border bg-background hover:border-primary text-xs font-semibold cursor-pointer"
                    >
                      +3 Days
                    </button>
                    <button
                      type="button"
                      disabled={deadlineMut.isPending}
                      onClick={() =>
                        deadlineMut.mutate({ userId: activeDetail.user_id, body: { extend_days: 7 } })
                      }
                      className="h-8 px-3 rounded-[10px] border border-border bg-background hover:border-primary text-xs font-semibold cursor-pointer"
                    >
                      +7 Days
                    </button>
                    <button
                      type="button"
                      disabled={deadlineMut.isPending}
                      onClick={() =>
                        deadlineMut.mutate({
                          userId: activeDetail.user_id,
                          body: { clear_deadline: true },
                        })
                      }
                      className="h-8 px-3 rounded-[10px] border border-border bg-background text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      Clear Limit
                    </button>
                    <div className="flex items-center gap-1.5 ml-auto">
                      <input
                        type="datetime-local"
                        value={customDeadline}
                        onChange={(e) => setCustomDeadline(e.target.value)}
                        className="h-8 px-2.5 rounded-[10px] border border-border bg-background text-xs tabular-nums"
                      />
                      <button
                        type="button"
                        disabled={!customDeadline || deadlineMut.isPending}
                        onClick={() =>
                          deadlineMut.mutate({
                            userId: activeDetail.user_id,
                            body: { onboarding_deadline: new Date(customDeadline).toISOString() },
                          })
                        }
                        className="h-8 px-3 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer disabled:opacity-45"
                      >
                        Set
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Stage-by-Stage Submissions & Stage Approvals */}
              <div className="flex flex-col gap-3">
                <strong className="text-xs uppercase tracking-wider text-muted-foreground">
                  Stages &amp; Item Submissions ({activeDetail.completed_count} / {activeDetail.total_required})
                </strong>

                {(activeDetail.stage_statuses || []).map((stage, sIdx) => {
                  const stageDone = stage.status === "completed" || stage.status === "approved";
                  return (
                    <div key={stage.stage_id} className="rounded-[10px] border border-border overflow-hidden">
                      <div className="bg-secondary/60 px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-border">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold tabular-nums text-muted-foreground">
                            Stage {sIdx + 1}
                          </span>
                          <strong className="text-sm">{stage.title}</strong>
                          {stage.requires_approval && (
                            <SalesBadge tone="purple">
                              <ShieldCheck size={11} className="mr-1" />
                              Approval Gate
                            </SalesBadge>
                          )}
                          <SalesBadge
                            tone={
                              stageDone
                                ? "green"
                                : stage.status === "revision_requested"
                                  ? "rose"
                                  : stage.status === "locked"
                                    ? "neutral"
                                    : "purple"
                            }
                          >
                            {stage.status.replace("_", " ")}
                          </SalesBadge>
                        </div>

                        {stage.requires_approval && stage.status !== "locked" && stage.status !== "approved" && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={stageReviewMut.isPending}
                              onClick={() =>
                                stageReviewMut.mutate({
                                  userId: activeDetail.user_id,
                                  stageId: stage.stage_id,
                                  decision: "approved",
                                  notes: adminNotes || undefined,
                                })
                              }
                              className="h-7 px-2.5 rounded-[10px] bg-green-600 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Approve Stage
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="divide-y divide-border">
                        {stage.steps.map((step, idx) => {
                          const done = DONE_STATUSES.has(step.status);
                          const subUrl =
                            typeof step.response?.url === "string" ? step.response.url : null;
                          const subNotes =
                            typeof step.response?.notes === "string" ? step.response.notes : null;
                          return (
                            <div key={step.item_id} className="p-3.5 flex flex-col gap-2">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-2.5">
                                  <span className="text-xs font-bold tabular-nums text-muted-foreground">
                                    {String(idx + 1).padStart(2, "0")}
                                  </span>
                                  <span className="font-semibold text-sm">{step.title}</span>
                                  <SalesBadge>{step.item_type.toUpperCase()}</SalesBadge>
                                </div>
                                <div className="flex items-center gap-2">
                                  {step.score_pct != null && (
                                    <SalesBadge tone={step.status === "passed" ? "green" : "rose"}>
                                      <span className="tabular-nums">Score {step.score_pct}%</span>
                                    </SalesBadge>
                                  )}
                                  <SalesBadge
                                    tone={done ? "green" : step.status === "failed" ? "rose" : "neutral"}
                                  >
                                    {step.status}
                                  </SalesBadge>
                                </div>
                              </div>

                              {(step.signed_upload_url || subUrl || subNotes) && (
                                <div className="flex flex-wrap items-center gap-3 text-xs pt-1">
                                  {step.signed_upload_url && (
                                    <a
                                      href={step.signed_upload_url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 font-semibold text-primary underline"
                                    >
                                      <Download size={12} />
                                      <span>Open Uploaded File</span>
                                    </a>
                                  )}
                                  {subUrl && (
                                    <a
                                      href={ensureAbsoluteUrl(subUrl)}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 font-semibold text-primary underline"
                                    >
                                      <ExternalLink size={12} />
                                      <span>{subUrl}</span>
                                    </a>
                                  )}
                                  {subNotes && (
                                    <span className="text-muted-foreground">Notes: {subNotes}</span>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Admin Notes & Review Decision (hidden once approved) */}
              {activeDetail.onboarding_status !== "approved" && (
                <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-3">
                  <label className="flex flex-col gap-1.5 text-xs font-semibold">
                    <span>Reviewer Notes / Feedback</span>
                    <textarea
                      rows={3}
                      value={adminNotes}
                      onChange={(e) => setAdminNotes(e.target.value)}
                      placeholder="Feedback visible to the applicant (e.g. what to update or why rejected)..."
                      className="p-3 rounded-[10px] border border-border bg-background text-sm font-normal"
                    />
                  </label>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={reviewMut.isPending}
                        onClick={() =>
                          reviewMut.mutate({
                            userId: activeDetail.user_id,
                            decision: "in_progress",
                            notes: adminNotes || undefined,
                            resetDeadlineDays: reopenDays,
                          })
                        }
                        className="h-9 px-3 rounded-[10px] border border-border bg-background hover:border-primary text-xs font-semibold cursor-pointer"
                      >
                        Request Updates (+{reopenDays}d)
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        aria-label="Reset deadline days"
                        value={reopenDays}
                        onChange={(e) => setReopenDays(Math.max(1, Number(e.target.value) || 3))}
                        className="input w-16 h-9 text-xs text-center tabular-nums"
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={reviewMut.isPending}
                        onClick={() =>
                          reviewMut.mutate({
                            userId: activeDetail.user_id,
                            decision: "rejected",
                            notes: adminNotes || undefined,
                          })
                        }
                        className="h-9 px-3.5 rounded-[10px] border border-rose-300 dark:border-rose-800 bg-rose-100 dark:bg-rose-950/50 text-rose-800 dark:text-rose-400 text-xs font-semibold cursor-pointer"
                      >
                        Reject (Keep Student Role)
                      </button>
                      <button
                        type="button"
                        disabled={reviewMut.isPending}
                        onClick={() =>
                          reviewMut.mutate({
                            userId: activeDetail.user_id,
                            decision: "approved",
                            notes: adminNotes || undefined,
                          })
                        }
                        className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                      >
                        Approve (Grant BD Partner)
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Contractor Agreement & Compliance Vault Modal */}
      <Dialog open={!!agreementUserId} onOpenChange={(open) => !open && setAgreementUserId(null)}>
        <DialogContent className="sm:max-w-2xl max-h-[88vh] overflow-y-auto rounded-[10px]">
          <DialogHeader>
            <DialogTitle>Contractor Agreement &amp; Compliance Vault</DialogTitle>
          </DialogHeader>
          {bundleQuery.isLoading || !bundleQuery.data ? (
            <Spinner />
          ) : (
            <div className="flex flex-col gap-5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div>
                  <div className="font-bold text-base">{bundleQuery.data.full_name}</div>
                  <div className="text-xs text-muted-foreground">{bundleQuery.data.email}</div>
                </div>
                {bundleQuery.data.active_agreement ? (
                  <div className="flex items-center gap-2 flex-wrap">
                    <SalesBadge tone="purple">
                      {bundleQuery.data.active_agreement.ref_number}
                    </SalesBadge>
                    {bundleQuery.data.active_agreement.schedules.map((s) => (
                      <SalesBadge key={s}>Schedule {s}</SalesBadge>
                    ))}
                    <SalesBadge
                      tone={bundleQuery.data.active_agreement.status === "signed" ? "green" : "rose"}
                    >
                      {bundleQuery.data.active_agreement.status === "signed"
                        ? "Signed"
                        : "Pending Signature"}
                    </SalesBadge>
                  </div>
                ) : (
                  <SalesBadge tone="neutral">No Agreement Issued</SalesBadge>
                )}
              </div>

              {bundleQuery.data.active_agreement && (
                <div className="rounded-[10px] border border-border bg-secondary/40 p-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <strong className="text-xs uppercase tracking-wider text-muted-foreground">
                      Active Agreement Details
                    </strong>
                    {(bundleQuery.data.active_agreement.signed_pdf_url ||
                      bundleQuery.data.active_agreement.unsigned_pdf_url) && (
                      <a
                        href={
                          bundleQuery.data.active_agreement.signed_pdf_url ||
                          bundleQuery.data.active_agreement.unsigned_pdf_url ||
                          "#"
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="h-8 px-3 rounded-[10px] border border-border bg-card text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Download size={13} />
                        <span>
                          {bundleQuery.data.active_agreement.signed_pdf_url
                            ? "Download Signed PDF"
                            : "Download Draft PDF"}
                        </span>
                      </a>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-muted-foreground">Nationality: </span>
                      <span>{bundleQuery.data.active_agreement.nationality || "—"}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">ID: </span>
                      <span className="tabular-nums">
                        {bundleQuery.data.active_agreement.id_type === "emirates_id"
                          ? "Emirates ID"
                          : bundleQuery.data.active_agreement.id_type === "passport"
                            ? "Passport"
                            : "—"}{" "}
                        {bundleQuery.data.active_agreement.id_number || ""}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Address: </span>
                      <span>{bundleQuery.data.active_agreement.residential_address || "—"}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Mobile: </span>
                      <span className="tabular-nums">
                        {bundleQuery.data.active_agreement.mobile || "—"}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {bundleQuery.data.active_agreement && (
                <div className="flex flex-col gap-2">
                  <strong className="text-xs uppercase tracking-wider text-muted-foreground">
                    Page 7 Compliance Verification
                  </strong>
                  <div className="rounded-[10px] border border-border divide-y divide-border">
                    {bundleQuery.data.active_agreement.compliance_items.map((item) => (
                      <label
                        key={item.key}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={item.received}
                            disabled={complianceMut.isPending}
                            onChange={(e) =>
                              complianceMut.mutate({
                                agreementId: bundleQuery.data!.active_agreement!.id,
                                checks: [{ key: item.key, received: e.target.checked }],
                              })
                            }
                            className="accent-primary"
                          />
                          <span>{item.label}</span>
                        </div>
                        <SalesBadge tone={item.received ? "green" : "neutral"}>
                          {item.received ? "Verified" : item.required_for}
                        </SalesBadge>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2">
                <strong className="text-xs uppercase tracking-wider text-muted-foreground">
                  Uploaded Vault Documents ({bundleQuery.data.vault_documents.length})
                </strong>
                {bundleQuery.data.vault_documents.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No files uploaded to contractor document vault yet.
                  </p>
                ) : (
                  <div className="rounded-[10px] border border-border divide-y divide-border">
                    {bundleQuery.data.vault_documents.map((doc) => (
                      <div
                        key={doc.id}
                        className="flex items-center justify-between gap-2 px-3.5 py-2 text-xs"
                      >
                        <span className="font-semibold">{doc.document_type}</span>
                        <a
                          href={doc.file_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-primary font-semibold inline-flex items-center gap-1 underline"
                        >
                          <Download size={12} />
                          <span>Open File</span>
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-[10px] border border-border bg-card p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-xs">
                  <span className="font-semibold">Issue / Re-issue Schedules:</span>
                  {(["A", "B"] as const).map((sched) => (
                    <label key={sched} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={issueSchedules.includes(sched)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setIssueSchedules((prev) =>
                              Array.from(new Set([...prev, sched])).sort() as ("A" | "B")[],
                            );
                          } else {
                            setIssueSchedules((prev) => prev.filter((x) => x !== sched));
                          }
                        }}
                        className="accent-primary"
                      />
                      <span>Schedule {sched}</span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={issueSchedules.length === 0 || issueAgreementMut.isPending}
                  onClick={() => issueAgreementMut.mutate()}
                  className="h-8 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer disabled:opacity-45"
                >
                  {bundleQuery.data.active_agreement ? "Re-issue ICA" : "Issue ICA"}
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {profileUserId && (
        <UserProfileModal
          userId={profileUserId}
          onClose={() => setProfileUserId(null)}
        />
      )}
    </div>
  );
}
