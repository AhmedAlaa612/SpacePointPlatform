import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Clock,
  ExternalLink,
  MessageSquare,
  Paperclip,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { UserProfileModal } from "@/components/UserProfileModal";
import {
  answerPoolLeadQuestionApi,
  closeAssignmentLostApi,
  closeAssignmentWonApi,
  createAssignmentRequestApi,
  decideAssignmentRequestApi,
  deleteLeadAttachmentApi,
  getAdminAssignmentDetailApi,
  getPartnerAssignmentDetailApi,
  handoffReferralApi,
  listSalesReceiptsApi,
  postAdminAssignmentUpdateApi,
  postPartnerUpdateApi,
  resolveAssignmentRequestApi,
  returnAssignmentToPoolApi,
  updateAdminLeadApi,
  updateAssignmentRateApi,
  uploadLeadAttachmentApi,
  type AdminLead,
  type LeadAttachment,
  type PipelineStage,
  type PoolQuestion,
  type SalesActivity,
  type SalesOffering,
  type SalesRulesConfig,
  type SalesTimeLimitsConfig,
  type ShopProductOffering,
} from "@/api/sales";
import { CountrySelect } from "@/components/ui/CountrySelect";
import { SubNavTabs } from "@/components/ui/SubNavTabs";
import { EmptyState, Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/utils";
import {
  formatAed,
  formatShortDate,
  LeadOfferingsPicker,
  poolStatusTone,
  SalesBadge,
} from "./common";

type DrawerTab = "updates" | "details" | "attachments" | "extend" | "info" | "qa";

const DEFAULT_SEGMENTS = [
  "School / School Group",
  "University",
  "Government / Corporate",
  "Potential Franchise Partner",
];

export function AssignmentDetailDrawer({
  assignmentId,
  lead,
  mode,
  stages,
  offerings,
  shopProducts = [],
  rules,
  timeLimits,
  onClose,
  onLeadUpdated,
}: {
  assignmentId?: string | null;
  lead?: AdminLead | null;
  mode: "partner" | "admin";
  stages: PipelineStage[];
  offerings: SalesOffering[];
  shopProducts?: ShopProductOffering[];
  rules: SalesRulesConfig;
  timeLimits: SalesTimeLimitsConfig;
  onClose: () => void;
  onLeadUpdated?: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const isPartner = mode === "partner";

  const effectiveAssignmentId =
    assignmentId || lead?.active_assignment_id || lead?.latest_assignment_id || null;

  const [tab, setTab] = useState<DrawerTab>(
    !assignmentId && lead ? "details" : "updates",
  );
  const [updateText, setUpdateText] = useState("");
  const [extDays, setExtDays] = useState(timeLimits.default_extension_days);
  const [extReason, setExtReason] = useState("");
  const [infoCat, setInfoCat] = useState("Pricing");
  const [infoMsg, setInfoMsg] = useState("");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [qaDrafts, setQaDrafts] = useState<Record<string, string>>({});

  const [showLostModal, setShowLostModal] = useState(false);
  const [lossReason, setLossReason] = useState("");
  const [lossNotes, setLossNotes] = useState("");
  const [rateDraft, setRateDraft] = useState<string>("");

  const [showWonModal, setShowWonModal] = useState(false);
  const [wonReceiptId, setWonReceiptId] = useState("");
  const [wonCollected, setWonCollected] = useState("");
  const [wonNotes, setWonNotes] = useState("");
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const [decisionNote, setDecisionNote] = useState("");
  const [decisionFile, setDecisionFile] = useState<File | null>(null);
  const decisionFileRef = useRef<HTMLInputElement>(null);

  const [attLabel, setAttLabel] = useState("");
  const attInputRef = useRef<HTMLInputElement>(null);

  const segments =
    rules.lead_segments && rules.lead_segments.length > 0
      ? rules.lead_segments
      : DEFAULT_SEGMENTS;

  const detailQuery = useQuery({
    queryKey: ["sales", mode, "assignment", effectiveAssignmentId],
    queryFn: () =>
      isPartner
        ? getPartnerAssignmentDetailApi(effectiveAssignmentId!)
        : getAdminAssignmentDetailApi(effectiveAssignmentId!),
    enabled: Boolean(effectiveAssignmentId),
  });

  const receiptsQuery = useQuery({
    queryKey: ["sales", "admin", "receipts"],
    queryFn: listSalesReceiptsApi,
    enabled: !isPartner && showWonModal,
  });

  const detail = detailQuery.data ?? null;
  const activeLeadId = detail?.lead_id ?? lead?.id ?? null;

  const [editForm, setEditForm] = useState({
    org_name: "",
    org_type: segments[0] ?? "School / School Group",
    country: "",
    website_url: "",
    contact_name: "",
    contact_email: "",
    contact_phone: "",
    business_case: "",
    stage_key: "target_id",
    priority: "B" as "A" | "B" | "C",
    estimated_value_aed: 0,
    is_anonymized_in_pool: true,
    hide_contact_details: false,
    pool_label: "",
    offering_ids: [] as string[],
    product_ids: [] as string[],
  });

  useEffect(() => {
    const source = detail ?? lead;
    if (!source) return;
    setEditForm({
      org_name: detail ? detail.display_org_name : lead?.org_name ?? "",
      org_type: source.org_type || segments[0] || "School / School Group",
      country: source.country || "",
      website_url: source.website_url || "",
      contact_name: source.contact_name || "",
      contact_email: source.contact_email || "",
      contact_phone: source.contact_phone || "",
      business_case: source.business_case || "",
      stage_key: source.stage_key,
      priority: (source.priority as "A" | "B" | "C") || "B",
      estimated_value_aed: source.estimated_value_aed ?? 0,
      is_anonymized_in_pool: source.is_anonymized_in_pool ?? true,
      hide_contact_details: source.hide_contact_details ?? false,
      pool_label: source.pool_label || "",
      offering_ids: source.offering_ids ?? [],
      product_ids: source.product_ids ?? [],
    });
  }, [detail?.id, lead?.id]);

  // Keep local attachments/questions synced when refreshed via lead prop or detail query
  const attachments: LeadAttachment[] = detail?.attachments ?? lead?.attachments ?? [];
  const questions: PoolQuestion[] = detail?.questions ?? lead?.questions ?? [];
  const activities: SalesActivity[] = detail?.activities ?? lead?.activities ?? [];

  const invalidateAll = async () => {
    await qc.invalidateQueries({ queryKey: ["sales"] });
    onLeadUpdated?.();
  };

  const saveEditMut = useMutation({
    mutationFn: () =>
      updateAdminLeadApi(activeLeadId!, {
        org_name: editForm.org_name,
        org_type: editForm.org_type,
        country: editForm.country,
        website_url: editForm.website_url || undefined,
        contact_name: editForm.contact_name || undefined,
        contact_email: editForm.contact_email || undefined,
        contact_phone: editForm.contact_phone || undefined,
        business_case: editForm.business_case || undefined,
        stage_key: editForm.stage_key,
        priority: editForm.priority,
        estimated_value_aed: editForm.estimated_value_aed,
        is_anonymized_in_pool: editForm.is_anonymized_in_pool,
        hide_contact_details: editForm.hide_contact_details,
        pool_label: editForm.pool_label || undefined,
        offering_ids: editForm.offering_ids,
        product_ids: editForm.product_ids,
      }),
    onSuccess: async () => {
      await invalidateAll();
      toast.success("Lead updated");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const uploadAttMut = useMutation({
    mutationFn: ({ file, label }: { file: File; label?: string }) =>
      uploadLeadAttachmentApi(activeLeadId!, file, label),
    onSuccess: async () => {
      setAttLabel("");
      if (attInputRef.current) attInputRef.current.value = "";
      await invalidateAll();
      toast.success("Attachment uploaded");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const deleteAttMut = useMutation({
    mutationFn: (attachmentId: string) =>
      deleteLeadAttachmentApi(activeLeadId!, attachmentId),
    onSuccess: async () => {
      await invalidateAll();
      toast.success("Attachment removed");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const answerQMut = useMutation({
    mutationFn: ({ questionId, answer }: { questionId: string; answer: string }) =>
      answerPoolLeadQuestionApi(activeLeadId!, questionId, answer),
    onSuccess: async (_, vars) => {
      setQaDrafts((prev) => ({ ...prev, [vars.questionId]: "" }));
      await invalidateAll();
      toast.success("Reply sent");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const updateMut = useMutation({
    mutationFn: ({ body, stage_key }: { body: string; stage_key?: string }) =>
      isPartner
        ? postPartnerUpdateApi(effectiveAssignmentId!, { body, stage_key })
        : postAdminAssignmentUpdateApi(effectiveAssignmentId!, { body, stage_key }),
    onSuccess: async () => {
      setUpdateText("");
      await invalidateAll();
      toast.success("Message sent");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const decideMut = useMutation({
    mutationFn: async ({ approve }: { approve: boolean }) => {
      if (decisionFile && activeLeadId) {
        await uploadLeadAttachmentApi(
          activeLeadId,
          decisionFile,
          approve ? "Approval Attachment" : "Rejection Attachment",
        );
      }
      return decideAssignmentRequestApi(effectiveAssignmentId!, {
        approve,
        reason: decisionNote.trim() || undefined,
      });
    },
    onSuccess: async (_, vars) => {
      setDecisionNote("");
      setDecisionFile(null);
      if (decisionFileRef.current) decisionFileRef.current.value = "";
      await invalidateAll();
      toast.success(vars.approve ? "Assignment approved" : "Request rejected");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const handoffMut = useMutation({
    mutationFn: () => handoffReferralApi(effectiveAssignmentId!),
    onSuccess: async () => {
      await invalidateAll();
      toast.success("Referral handed off to SpacePoint");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const requestMut = useMutation({
    mutationFn: (payload: {
      request_type: "extension" | "information";
      category?: string;
      requested_days?: number;
      message: string;
    }) => createAssignmentRequestApi(effectiveAssignmentId!, payload),
    onSuccess: async () => {
      setExtReason("");
      setInfoMsg("");
      await invalidateAll();
      toast.success("Request submitted");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const resolveReqMut = useMutation({
    mutationFn: ({
      reqId,
      approve,
      response_text,
    }: {
      reqId: string;
      approve: boolean;
      response_text?: string;
    }) => resolveAssignmentRequestApi(reqId, { approve, response_text }),
    onSuccess: async () => {
      await invalidateAll();
      toast.success("Request updated");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const returnPoolMut = useMutation({
    mutationFn: () => returnAssignmentToPoolApi(effectiveAssignmentId!),
    onSuccess: async () => {
      await invalidateAll();
      toast.success("Lead returned to Pool with preserved stage");
      onClose();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const closeLostMut = useMutation({
    mutationFn: () =>
      closeAssignmentLostApi(effectiveAssignmentId!, {
        loss_reason: lossReason,
        notes: lossNotes,
      }),
    onSuccess: async () => {
      setShowLostModal(false);
      await invalidateAll();
      toast.success("Deal closed lost");
      onClose();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const closeWonMut = useMutation({
    mutationFn: () =>
      closeAssignmentWonApi(effectiveAssignmentId!, {
        commercial_document_id: wonReceiptId || undefined,
        eligible_collected_aed:
          !wonReceiptId && wonCollected ? Number(wonCollected) : undefined,
        notes: wonNotes || undefined,
      }),
    onSuccess: async () => {
      setShowWonModal(false);
      await invalidateAll();
      toast.success("Deal closed won");
      onClose();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const rateMut = useMutation({
    mutationFn: (rate: number) => updateAssignmentRateApi(effectiveAssignmentId!, rate),
    onSuccess: async () => {
      setRateDraft("");
      await invalidateAll();
      toast.success("Commission rate updated");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const offMap = new Map(offerings.map((o) => [o.id, o]));
  const prodMap = new Map(shopProducts.map((p) => [p.id, p]));
  const currentStageKey = detail?.stage_key ?? lead?.stage_key ?? "target_id";
  const displayName = detail?.display_org_name ?? lead?.org_name ?? "";
  const displayOfferingIds = detail?.offering_ids ?? lead?.offering_ids ?? [];
  const displayProductIds = detail?.product_ids ?? lead?.product_ids ?? [];
  const salesOfferings = offerings.filter((o) => o.show_in_sales !== false);
  const salesProducts = shopProducts.filter((p) => p.show_in_sales);

  const visibleStages = stages.filter(
    (s) => s.is_active && (!isPartner || s.partner_can_set || s.key === currentStageKey),
  );

  const tabs = [
    { key: "updates" as DrawerTab, label: `Updates (${activities.length})` },
    { key: "details" as DrawerTab, label: "Lead & Client Info" },
    { key: "attachments" as DrawerTab, label: `Attachments (${attachments.length})` },
    ...(detail
      ? [
          {
            key: "extend" as DrawerTab,
            label: `Extend (${detail.requests.filter((r) => r.request_type === "extension").length})`,
          },
          {
            key: "info" as DrawerTab,
            label: `Info (${detail.requests.filter((r) => r.request_type === "information").length})`,
          },
        ]
      : []),
    ...(!isPartner && questions.length > 0
      ? [{ key: "qa" as DrawerTab, label: `Q&A (${questions.length})` }]
      : []),
  ];

  const isLoading = Boolean(effectiveAssignmentId && detailQuery.isLoading && !lead);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60"
      onClick={onClose}
    >
      <section
        className="w-full max-w-2xl h-full bg-background border-l border-border flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {isLoading || (!detail && !lead) ? (
          <div className="p-6">
            <Spinner />
          </div>
        ) : (
          <>
            <header className="bg-card px-5 pt-5 pb-3 flex flex-col gap-3 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-col gap-1.5 min-w-0">
                  <div className="flex items-center flex-wrap gap-2.5">
                    <h2 className="font-display text-xl font-bold text-foreground">
                      {displayName}
                    </h2>
                    <span className="text-xs font-bold tabular-nums text-foreground">
                      {formatAed(detail?.estimated_value_aed ?? lead?.estimated_value_aed ?? 0)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      {(detail?.org_type ?? lead?.org_type) || "—"}
                      {(detail?.country ?? lead?.country)
                        ? ` — ${detail?.country ?? lead?.country}`
                        : ""}
                    </span>
                    {(detail?.contact_name ?? lead?.contact_name) && (
                      <span>
                        Contact:{" "}
                        <strong className="text-foreground font-semibold">
                          {detail?.contact_name ?? lead?.contact_name}
                        </strong>
                        {(detail?.contact_email ?? lead?.contact_email)
                          ? ` (${detail?.contact_email ?? lead?.contact_email})`
                          : ""}
                      </span>
                    )}
                    {!isPartner && detail && (
                      <button
                        type="button"
                        onClick={() => setProfileUserId(detail.partner_user_id)}
                        className="group inline-flex items-center gap-1 font-semibold text-foreground hover:text-primary hover:underline cursor-pointer"
                      >
                        <span>Partner: {detail.partner_name}</span>
                        <ExternalLink
                          size={11}
                          className="text-muted-foreground group-hover:text-primary"
                        />
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {detail ? (
                      <>
                        <SalesBadge tone="purple">
                          {detail.track_label} {detail.commission_rate_pct}%
                        </SalesBadge>
                        {detail.status === "ongoing" && detail.days_remaining != null ? (
                          <SalesBadge>
                            <Clock size={12} />
                            <span>{detail.days_remaining}d Limit to Close</span>
                          </SalesBadge>
                        ) : (
                          <SalesBadge>{detail.close_outcome || detail.status}</SalesBadge>
                        )}
                        {detail.sla_badges.map((b, idx) => (
                          <SalesBadge key={idx} tone={b.tone}>
                            {b.label}
                          </SalesBadge>
                        ))}
                      </>
                    ) : lead ? (
                      <>
                        <SalesBadge>Source: {lead.source}</SalesBadge>
                        <SalesBadge tone={poolStatusTone(lead.pool_status)}>
                          {lead.pool_status.replace("_", " ")}
                        </SalesBadge>
                      </>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close drawer"
                  className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-[10px] border border-border bg-card hover:bg-secondary cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              {(displayOfferingIds.length > 0 || displayProductIds.length > 0) && (
                <div className="flex flex-wrap gap-1.5">
                  {displayOfferingIds.map((oid) => {
                    const o = offMap.get(oid);
                    return o ? <SalesBadge key={oid}>{o.title}</SalesBadge> : null;
                  })}
                  {displayProductIds.map((pid) => {
                    const p = prodMap.get(pid);
                    return p ? (
                      <SalesBadge key={pid} tone="green">
                        {p.title}
                      </SalesBadge>
                    ) : null;
                  })}
                </div>
              )}

              <div className="flex items-center justify-between flex-wrap gap-3 pt-1">
                <div className="flex items-center flex-wrap gap-3">
                  <label className="flex items-center gap-2 text-xs font-semibold">
                    <span>Stage</span>
                    <select
                      disabled={isPartner && detail?.status !== "ongoing"}
                      value={currentStageKey}
                      onChange={(e) => {
                        const nextStage = e.target.value;
                        if (detail) {
                          updateMut.mutate({
                            body: `Moved stage to ${stages.find((s) => s.key === nextStage)?.label ?? nextStage}.`,
                            stage_key: nextStage,
                          });
                        } else if (activeLeadId) {
                          updateAdminLeadApi(activeLeadId, { stage_key: nextStage })
                            .then(async () => {
                              await invalidateAll();
                              toast.success("Stage updated");
                            })
                            .catch((err) => toast.error(getErrorMessage(err)));
                        }
                      }}
                      className="h-9 px-2.5 rounded-[10px] border border-border bg-card text-foreground text-xs font-semibold"
                    >
                      {visibleStages.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!isPartner && detail && (
                    <form
                      onSubmit={(e: FormEvent) => {
                        e.preventDefault();
                        const parsed = Number(rateDraft || detail.commission_rate_pct);
                        if (!Number.isNaN(parsed)) rateMut.mutate(parsed);
                      }}
                      className="flex items-center gap-1.5 text-xs font-semibold"
                    >
                      <span>Commission %</span>
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={100}
                        value={
                          rateDraft !== ""
                            ? rateDraft
                            : String(detail.commission_rate_pct)
                        }
                        onChange={(e) => setRateDraft(e.target.value)}
                        className="h-9 w-20 px-2.5 rounded-[10px] border border-border bg-card text-foreground text-xs tabular-nums"
                      />
                      {rateDraft !== "" &&
                        Number(rateDraft) !== detail.commission_rate_pct && (
                          <button
                            type="submit"
                            disabled={rateMut.isPending}
                            className="h-9 px-2.5 rounded-[10px] border border-border bg-card text-xs font-semibold cursor-pointer"
                          >
                            Save
                          </button>
                        )}
                    </form>
                  )}
                </div>

                {!isPartner && detail?.status === "ongoing" && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      disabled={returnPoolMut.isPending}
                      onClick={() => returnPoolMut.mutate()}
                      className="h-9 px-3 rounded-[10px] border border-border bg-card text-xs font-semibold hover:bg-secondary cursor-pointer"
                    >
                      Return to Pool
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowLostModal(true)}
                      className="h-9 px-3 rounded-[10px] border border-rose-300 dark:border-rose-800 bg-rose-100 dark:bg-rose-950/50 text-rose-800 dark:text-rose-400 text-xs font-semibold cursor-pointer"
                    >
                      Close Lost
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowWonModal(true)}
                      className="h-9 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                    >
                      Close Won
                    </button>
                  </div>
                )}
              </div>
            </header>

            <SubNavTabs
              tabs={tabs}
              active={tab}
              onChange={setTab}
              className="px-5 bg-card shrink-0"
            />

            <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-5">
              {detail?.status === "requested" && (
                <div className="rounded-[10px] border border-primary/40 bg-card p-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Assignment Request Review
                    </span>
                    {!isPartner && (
                      <button
                        type="button"
                        onClick={() => setProfileUserId(detail.partner_user_id)}
                        className="group inline-flex items-center gap-1.5 text-xs font-semibold text-foreground hover:text-primary hover:underline cursor-pointer"
                      >
                        <span>Partner: {detail.partner_name}</span>
                        <ExternalLink
                          size={12}
                          className="text-muted-foreground group-hover:text-primary"
                        />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div>
                      <span className="text-muted-foreground">Segment</span>
                      <div className="font-semibold">{detail.org_type || "—"}</div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Track</span>
                      <div className="font-semibold">{detail.track_label}</div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Commission</span>
                      <div className="font-semibold tabular-nums">
                        {detail.commission_rate_pct}%
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Est. Value</span>
                      <div className="font-semibold tabular-nums">
                        {formatAed(detail.estimated_value_aed)}
                      </div>
                    </div>
                  </div>
                  <div className="rounded-[10px] border border-border bg-background p-3 flex flex-col gap-1">
                    <span className="text-[11px] font-semibold text-muted-foreground">
                      Partner Request Note
                    </span>
                    <p className="text-sm text-foreground whitespace-pre-wrap">
                      {detail.request_note || "No note provided."}
                    </p>
                  </div>
                  {!isPartner && (
                    <div className="flex flex-col gap-2 pt-2 border-t border-border">
                      <textarea
                        rows={2}
                        value={decisionNote}
                        onChange={(e) => setDecisionNote(e.target.value)}
                        placeholder="Optional message to include when approving or rejecting..."
                        className="p-2.5 rounded-[10px] border border-border bg-background text-xs text-foreground"
                      />
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <label className="h-8 px-2.5 rounded-[10px] border border-border bg-background hover:border-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                            <Paperclip size={12} />
                            <span>Attach File</span>
                            <input
                              ref={decisionFileRef}
                              type="file"
                              className="hidden"
                              onChange={(e) =>
                                setDecisionFile(e.target.files?.[0] ?? null)
                              }
                            />
                          </label>
                          {decisionFile && (
                            <span className="inline-flex items-center gap-1.5 text-xs text-foreground">
                              <span className="truncate max-w-[180px]">
                                {decisionFile.name}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setDecisionFile(null);
                                  if (decisionFileRef.current)
                                    decisionFileRef.current.value = "";
                                }}
                                className="text-muted-foreground hover:text-rose-500 cursor-pointer"
                              >
                                <X size={12} />
                              </button>
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={decideMut.isPending}
                            onClick={() => decideMut.mutate({ approve: false })}
                            className="h-8 px-3 rounded-[10px] border border-rose-600/50 bg-transparent text-rose-700 dark:text-rose-400 text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            disabled={decideMut.isPending}
                            onClick={() => decideMut.mutate({ approve: true })}
                            className="h-8 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Approve
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === "updates" && (
                <div className="flex flex-col gap-4">
                  {detail &&
                    (detail.status === "ongoing" || detail.status === "requested") && (
                      <form
                        onSubmit={(e: FormEvent) => {
                          e.preventDefault();
                          if (!updateText.trim()) return;
                          updateMut.mutate({ body: updateText.trim() });
                        }}
                        className="flex flex-col gap-2.5"
                      >
                        <textarea
                          required
                          rows={3}
                          value={updateText}
                          onChange={(e) => setUpdateText(e.target.value)}
                          placeholder={
                            detail.status === "requested"
                              ? isPartner
                                ? "Reply to the SpacePoint team or add more context..."
                                : "Ask the partner a question before approving..."
                              : isPartner
                                ? "Log outreach, send an update, or ask a question..."
                                : "Send a message, guidance, or update to the partner..."
                          }
                          className="p-3 rounded-[10px] border border-border bg-card text-sm text-foreground"
                        />
                        <div className="flex items-center justify-between gap-2">
                          {isPartner &&
                          detail.status === "ongoing" &&
                          detail.track_key === "referral" &&
                          detail.close_outcome !== "handed_off" ? (
                            <button
                              type="button"
                              disabled={handoffMut.isPending}
                              onClick={() => handoffMut.mutate()}
                              className="h-9 px-3 rounded-[10px] border border-border bg-card text-xs font-semibold hover:bg-secondary cursor-pointer"
                            >
                              Hand Off Referral
                            </button>
                          ) : (
                            <span />
                          )}
                          <button
                            type="submit"
                            disabled={updateMut.isPending}
                            className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                          >
                            {detail.status === "requested"
                              ? "Send Message"
                              : "Send Update"}
                          </button>
                        </div>
                      </form>
                    )}

                  {activities.length === 0 ? (
                    <EmptyState title="No updates logged yet" />
                  ) : (
                    <div className="flex flex-col gap-3">
                      {activities.map((act) => (
                        <div
                          key={act.id}
                          className="rounded-[10px] border border-border bg-card p-3.5 flex flex-col gap-1.5"
                        >
                          <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
                            <strong className="text-foreground">{act.actor_name}</strong>
                            <div className="flex items-center gap-2">
                              <SalesBadge>
                                {act.event_type.replace(/_/g, " ")}
                              </SalesBadge>
                              <span className="text-muted-foreground tabular-nums">
                                {formatShortDate(act.created_at)}
                              </span>
                            </div>
                          </div>
                          <p className="text-sm text-foreground whitespace-pre-wrap">
                            {act.body}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === "details" &&
                (isPartner ? (
                  <div className="rounded-[10px] border border-border bg-card p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    <div>
                      <span className="text-xs text-muted-foreground block">
                        Institution
                      </span>
                      <strong>{displayName}</strong>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground block">
                        Segment
                      </span>
                      <strong>{detail?.org_type || "—"}</strong>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground block">
                        Country
                      </span>
                      <strong>{detail?.country || "—"}</strong>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground block">
                        Estimated Value
                      </span>
                      <strong className="tabular-nums">
                        {formatAed(detail?.estimated_value_aed ?? 0)}
                      </strong>
                    </div>
                    {detail?.website_url && (
                      <div className="sm:col-span-2">
                        <span className="text-xs text-muted-foreground block">
                          Website
                        </span>
                        <a
                          href={
                            detail.website_url.startsWith("http")
                              ? detail.website_url
                              : `https://${detail.website_url}`
                          }
                          target="_blank"
                          rel="noreferrer"
                          className="text-primary hover:underline font-semibold"
                        >
                          {detail.website_url}
                        </a>
                      </div>
                    )}
                    <div>
                      <span className="text-xs text-muted-foreground block">
                        Contact
                      </span>
                      <strong>{detail?.contact_name || "—"}</strong>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground block">
                        Email
                      </span>
                      <strong>{detail?.contact_email || "—"}</strong>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground block">
                        Phone
                      </span>
                      <strong className="tabular-nums">
                        {detail?.contact_phone || "—"}
                      </strong>
                    </div>
                    {detail?.loss_reason && (
                      <div>
                        <span className="text-xs text-muted-foreground block">
                          Loss Reason
                        </span>
                        <SalesBadge tone="rose">{detail.loss_reason}</SalesBadge>
                      </div>
                    )}
                    <div className="sm:col-span-2">
                      <span className="text-xs text-muted-foreground block">
                        Description
                      </span>
                      <p className="mt-1 whitespace-pre-wrap">
                        {detail?.business_case || "—"}
                      </p>
                    </div>
                  </div>
                ) : (
                  <form
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault();
                      if (!activeLeadId) return;
                      saveEditMut.mutate();
                    }}
                    className="flex flex-col gap-4"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="flex flex-col gap-1 text-xs font-semibold sm:col-span-2">
                        <span>Organization Name</span>
                        <input
                          required
                          value={editForm.org_name}
                          onChange={(e) =>
                            setEditForm({ ...editForm, org_name: e.target.value })
                          }
                          className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm font-normal"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs font-semibold">
                        <span>Segment</span>
                        <select
                          value={editForm.org_type}
                          onChange={(e) =>
                            setEditForm({ ...editForm, org_type: e.target.value })
                          }
                          className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm font-normal"
                        >
                          {segments.map((seg) => (
                            <option key={seg} value={seg}>
                              {seg}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-1 text-xs font-semibold">
                        <span>Country</span>
                        <CountrySelect
                          value={editForm.country}
                          onChange={(val) =>
                            setEditForm({ ...editForm, country: val })
                          }
                          className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm font-normal"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs font-semibold">
                        <span>Estimated Value (AED)</span>
                        <input
                          type="number"
                          min={0}
                          value={editForm.estimated_value_aed}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              estimated_value_aed: Number(e.target.value) || 0,
                            })
                          }
                          className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm font-normal tabular-nums"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs font-semibold">
                        <span>Website</span>
                        <input
                          value={editForm.website_url}
                          onChange={(e) =>
                            setEditForm({ ...editForm, website_url: e.target.value })
                          }
                          placeholder="https://..."
                          className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm font-normal"
                        />
                      </label>
                    </div>

                    <div className="flex flex-col gap-2 pt-1">
                      <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Contact
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          value={editForm.contact_name}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              contact_name: e.target.value,
                            })
                          }
                          placeholder="Contact name"
                          className="h-9 px-3 rounded-[10px] border border-border bg-card text-xs"
                        />
                        <input
                          type="email"
                          value={editForm.contact_email}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              contact_email: e.target.value,
                            })
                          }
                          placeholder="Email"
                          className="h-9 px-3 rounded-[10px] border border-border bg-card text-xs"
                        />
                        <input
                          value={editForm.contact_phone}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              contact_phone: e.target.value,
                            })
                          }
                          placeholder="Phone"
                          className="h-9 px-3 rounded-[10px] border border-border bg-card text-xs tabular-nums"
                        />
                      </div>
                    </div>

                    <label className="flex flex-col gap-1 text-xs font-semibold">
                      <span>Description</span>
                      <textarea
                        rows={3}
                        value={editForm.business_case}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            business_case: e.target.value,
                          })
                        }
                        placeholder="Lead description, notes, or opportunity context..."
                        className="p-3 rounded-[10px] border border-border bg-card text-sm font-normal"
                      />
                    </label>

                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs font-semibold">
                        Programs &amp; Products
                      </span>
                      <LeadOfferingsPicker
                        offerings={salesOfferings}
                        products={salesProducts}
                        selectedOfferingIds={editForm.offering_ids}
                        selectedProductIds={editForm.product_ids}
                        onChangeOfferings={(ids) =>
                          setEditForm((f) => ({ ...f, offering_ids: ids }))
                        }
                        onChangeProducts={(ids) =>
                          setEditForm((f) => ({ ...f, product_ids: ids }))
                        }
                      />
                    </div>

                    <div className="flex items-center justify-between flex-wrap gap-3 pt-1">
                      <div className="flex items-center gap-4 flex-wrap">
                        <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editForm.is_anonymized_in_pool}
                            onChange={(e) =>
                              setEditForm({
                                ...editForm,
                                is_anonymized_in_pool: e.target.checked,
                              })
                            }
                            className="accent-primary"
                          />
                          <span>Hide name in partner pool</span>
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editForm.hide_contact_details}
                            onChange={(e) =>
                              setEditForm({
                                ...editForm,
                                hide_contact_details: e.target.checked,
                              })
                            }
                            className="accent-primary"
                          />
                          <span>Hide contact details</span>
                        </label>
                      </div>

                      <button
                        type="submit"
                        disabled={saveEditMut.isPending}
                        className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {saveEditMut.isPending ? "Saving..." : "Save Changes"}
                      </button>
                    </div>
                  </form>
                ))}

              {tab === "attachments" && (
                <div className="flex flex-col gap-3">
                  {!isPartner && activeLeadId && (
                    <div className="flex items-center gap-2 flex-wrap">
                      <input
                        value={attLabel}
                        onChange={(e) => setAttLabel(e.target.value)}
                        placeholder="Label (e.g. Proposal)"
                        className="h-9 flex-1 min-w-[160px] px-3 rounded-[10px] border border-border bg-card text-xs"
                      />
                      <label className="h-9 px-3 rounded-[10px] border border-border bg-card hover:border-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                        <Upload size={13} />
                        <span>
                          {uploadAttMut.isPending ? "Uploading..." : "Upload File"}
                        </span>
                        <input
                          ref={attInputRef}
                          type="file"
                          className="hidden"
                          disabled={uploadAttMut.isPending}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              uploadAttMut.mutate({
                                file: f,
                                label: attLabel.trim() || undefined,
                              });
                            }
                          }}
                        />
                      </label>
                    </div>
                  )}

                  {attachments.length === 0 ? (
                    <EmptyState title="No attachments yet" />
                  ) : (
                    <div className="flex flex-col gap-2">
                      {attachments.map((att) => (
                        <div
                          key={att.id}
                          className="rounded-[10px] border border-border bg-card px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {att.label && (
                              <SalesBadge tone="purple">{att.label}</SalesBadge>
                            )}
                            {att.url ? (
                              <a
                                href={att.url}
                                target="_blank"
                                rel="noreferrer"
                                className="font-semibold text-primary hover:underline truncate"
                              >
                                {att.filename}
                              </a>
                            ) : (
                              <span className="font-semibold truncate">
                                {att.filename}
                              </span>
                            )}
                          </div>
                          {!isPartner && (
                            <button
                              type="button"
                              aria-label="Delete attachment"
                              disabled={deleteAttMut.isPending}
                              onClick={() => deleteAttMut.mutate(att.id)}
                              className="h-7 w-7 shrink-0 rounded-[10px] border border-border hover:border-rose-500/60 hover:text-rose-500 inline-flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === "extend" && detail && (
                <div className="flex flex-col gap-4">
                  <div className="rounded-[10px] border border-border bg-card p-4 flex items-center justify-between flex-wrap gap-3 text-sm">
                    <span className="tabular-nums">
                      Extensions used:{" "}
                      <strong>
                        {detail.extension_count} / {timeLimits.max_extensions}
                      </strong>
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      Expires {formatShortDate(detail.expires_at)}
                    </span>
                  </div>

                  {isPartner && detail.status === "ongoing" && (
                    <form
                      onSubmit={(e: FormEvent) => {
                        e.preventDefault();
                        requestMut.mutate({
                          request_type: "extension",
                          requested_days: extDays,
                          message: extReason,
                        });
                      }}
                      className="flex flex-col gap-3"
                    >
                      <label className="flex flex-col gap-1.5 text-sm font-medium">
                        <span>Requested Days</span>
                        <input
                          type="number"
                          min={7}
                          max={180}
                          value={extDays}
                          onChange={(e) => setExtDays(Number(e.target.value) || 30)}
                          className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground tabular-nums"
                        />
                      </label>
                      <label className="flex flex-col gap-1.5 text-sm font-medium">
                        <span>Justification</span>
                        <textarea
                          required
                          rows={2}
                          value={extReason}
                          onChange={(e) => setExtReason(e.target.value)}
                          className="p-3 rounded-[10px] border border-border bg-card text-foreground"
                        />
                      </label>
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={requestMut.isPending}
                          className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                        >
                          Request Extension
                        </button>
                      </div>
                    </form>
                  )}

                  {detail.requests
                    .filter((r) => r.request_type === "extension")
                    .map((r) => (
                      <div
                        key={r.id}
                        className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <strong className="text-sm tabular-nums">
                            +{r.requested_days} days
                          </strong>
                          <SalesBadge
                            tone={
                              r.status === "approved"
                                ? "green"
                                : r.status === "rejected"
                                  ? "rose"
                                  : "purple"
                            }
                          >
                            {r.status}
                          </SalesBadge>
                        </div>
                        <p className="text-sm">{r.message}</p>
                        {!isPartner && r.status === "open" && (
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                resolveReqMut.mutate({ reqId: r.id, approve: false })
                              }
                              className="h-8 px-3 rounded-[10px] border border-rose-300 dark:border-rose-800 bg-rose-100 dark:bg-rose-950/50 text-rose-800 dark:text-rose-400 text-xs font-semibold cursor-pointer"
                            >
                              Deny
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                resolveReqMut.mutate({ reqId: r.id, approve: true })
                              }
                              className="h-8 px-3 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                            >
                              Approve
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                </div>
              )}

              {tab === "info" && detail && (
                <div className="flex flex-col gap-4">
                  {isPartner && detail.status === "ongoing" && (
                    <form
                      onSubmit={(e: FormEvent) => {
                        e.preventDefault();
                        requestMut.mutate({
                          request_type: "information",
                          category: infoCat,
                          message: infoMsg,
                        });
                      }}
                      className="flex flex-col gap-3"
                    >
                      <label className="flex flex-col gap-1.5 text-sm font-medium">
                        <span>Label / Topic</span>
                        <input
                          required
                          value={infoCat}
                          onChange={(e) => setInfoCat(e.target.value)}
                          placeholder="e.g. Pricing, Proposal, Technical"
                          className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground"
                        />
                      </label>
                      <label className="flex flex-col gap-1.5 text-sm font-medium">
                        <span>Request Details</span>
                        <textarea
                          required
                          rows={2}
                          value={infoMsg}
                          onChange={(e) => setInfoMsg(e.target.value)}
                          className="p-3 rounded-[10px] border border-border bg-card text-foreground"
                        />
                      </label>
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={requestMut.isPending}
                          className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                        >
                          Send Request
                        </button>
                      </div>
                    </form>
                  )}

                  {detail.requests
                    .filter((r) => r.request_type === "information")
                    .map((r) => (
                      <div
                        key={r.id}
                        className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <SalesBadge tone="purple">
                            {r.category || "Information"}
                          </SalesBadge>
                          <SalesBadge
                            tone={r.status === "answered" ? "green" : "rose"}
                          >
                            {r.status}
                          </SalesBadge>
                        </div>
                        <p className="text-sm">{r.message}</p>
                        {r.response_text && (
                          <div className="rounded-[10px] bg-secondary border border-border p-3 text-sm">
                            <strong>SpacePoint Reply:</strong> {r.response_text}
                          </div>
                        )}
                        {!isPartner && r.status === "open" && (
                          <form
                            onSubmit={(e: FormEvent) => {
                              e.preventDefault();
                              const txt = replyDrafts[r.id] || "";
                              if (!txt.trim()) return;
                              resolveReqMut.mutate({
                                reqId: r.id,
                                approve: true,
                                response_text: txt,
                              });
                            }}
                            className="flex flex-col gap-2"
                          >
                            <textarea
                              required
                              rows={2}
                              value={replyDrafts[r.id] || ""}
                              onChange={(e) =>
                                setReplyDrafts((prev) => ({
                                  ...prev,
                                  [r.id]: e.target.value,
                                }))
                              }
                              placeholder="Write reply"
                              className="p-2.5 rounded-[10px] border border-border bg-background text-sm text-foreground"
                            />
                            <div className="flex justify-end">
                              <button
                                type="submit"
                                className="h-8 px-3 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                              >
                                Send Reply
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    ))}
                </div>
              )}

              {tab === "qa" && !isPartner && (
                <div className="flex flex-col gap-3">
                  {questions.length === 0 ? (
                    <EmptyState title="No partner questions yet" />
                  ) : (
                    questions.map((q) => (
                      <div
                        key={q.id}
                        className="rounded-[10px] border border-border bg-card p-3.5 flex flex-col gap-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground inline-flex items-center gap-1.5">
                            <MessageSquare size={12} />
                            <span>{q.partner_name}</span>
                          </span>
                          <SalesBadge
                            tone={q.status === "answered" ? "green" : "purple"}
                          >
                            {q.status === "answered" ? "Answered" : "Open"}
                          </SalesBadge>
                        </div>
                        <p className="text-sm text-foreground">{q.question}</p>
                        {q.answer ? (
                          <div className="rounded-[10px] border border-primary/30 bg-primary/5 p-2.5 flex flex-col gap-0.5">
                            <span className="text-[11px] font-semibold text-primary">
                              {q.answered_by || "SpacePoint Team"}
                            </span>
                            <p className="text-xs text-foreground">{q.answer}</p>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 pt-1">
                            <input
                              value={qaDrafts[q.id] ?? ""}
                              onChange={(e) =>
                                setQaDrafts((prev) => ({
                                  ...prev,
                                  [q.id]: e.target.value,
                                }))
                              }
                              placeholder="Write your reply..."
                              className="h-8 flex-1 px-2.5 rounded-[10px] border border-border bg-background text-xs"
                            />
                            <button
                              type="button"
                              disabled={
                                answerQMut.isPending ||
                                !(qaDrafts[q.id] ?? "").trim()
                              }
                              onClick={() =>
                                answerQMut.mutate({
                                  questionId: q.id,
                                  answer: (qaDrafts[q.id] ?? "").trim(),
                                })
                              }
                              className="h-8 px-3 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Reply
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </section>

      {showLostModal && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setShowLostModal(false)}
        >
          <div
            className="w-full max-w-md rounded-[10px] border border-border bg-card p-6 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-lg font-bold">
              Close Assignment Lost
            </h3>
            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                closeLostMut.mutate();
              }}
              className="flex flex-col gap-3"
            >
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Loss Reason</span>
                <input
                  required
                  value={lossReason}
                  onChange={(e) => setLossReason(e.target.value)}
                  placeholder="e.g. Budget frozen, Timeline postponed, No response"
                  className="h-10 px-3 rounded-[10px] border border-border bg-background text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Notes</span>
                <textarea
                  rows={3}
                  value={lossNotes}
                  onChange={(e) => setLossNotes(e.target.value)}
                  className="p-3 rounded-[10px] border border-border bg-background text-foreground"
                />
              </label>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowLostModal(false)}
                  className="h-9 px-4 rounded-[10px] border border-border bg-card text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={closeLostMut.isPending}
                  className="h-9 px-4 rounded-[10px] border border-rose-300 dark:border-rose-800 bg-rose-100 dark:bg-rose-950/50 text-rose-800 dark:text-rose-400 text-xs font-semibold cursor-pointer"
                >
                  Confirm Close Lost
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showWonModal && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setShowWonModal(false)}
        >
          <div
            className="w-full max-w-md rounded-[10px] border border-border bg-card p-6 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-lg font-bold">
              Close Assignment Won
            </h3>
            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                closeWonMut.mutate();
              }}
              className="flex flex-col gap-3"
            >
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Link Collected Receipt (Optional)</span>
                <select
                  value={wonReceiptId}
                  onChange={(e) => setWonReceiptId(e.target.value)}
                  className="h-10 px-3 rounded-[10px] border border-border bg-background text-foreground"
                >
                  <option value="">
                    No receipt yet (enter amount or link later)
                  </option>
                  {(receiptsQuery.data || []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.doc_number} —{" "}
                      {r.client_organization_name || r.client_name} (AED{" "}
                      {r.subtotal_aed})
                    </option>
                  ))}
                </select>
              </label>
              {!wonReceiptId && (
                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  <span>Eligible Collected Subtotal ex. VAT (Optional AED)</span>
                  <input
                    type="number"
                    min={0}
                    value={wonCollected}
                    onChange={(e) => setWonCollected(e.target.value)}
                    className="h-10 px-3 rounded-[10px] border border-border bg-background text-foreground tabular-nums"
                  />
                </label>
              )}
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Notes</span>
                <textarea
                  rows={2}
                  value={wonNotes}
                  onChange={(e) => setWonNotes(e.target.value)}
                  className="p-3 rounded-[10px] border border-border bg-background text-foreground"
                />
              </label>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowWonModal(false)}
                  className="h-9 px-4 rounded-[10px] border border-border bg-card text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={closeWonMut.isPending}
                  className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                >
                  Confirm Close Won
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {profileUserId && (
        <UserProfileModal
          userId={profileUserId}
          onClose={() => setProfileUserId(null)}
        />
      )}
    </div>,
    document.body,
  );
}
