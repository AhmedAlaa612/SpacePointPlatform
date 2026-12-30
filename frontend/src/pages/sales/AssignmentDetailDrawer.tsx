import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  MessageSquare,
  Paperclip,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { UserProfileModal } from "@/components/UserProfileModal";
import {
  answerPoolLeadQuestionApi,
  closeAssignmentLostApi,
  closeAssignmentWonApi,
  closeLeadLostApi,
  closeLeadWonApi,
  createAssignmentRequestApi,
  decideAssignmentRequestApi,
  deleteLeadAttachmentApi,
  getAdminAssignmentDetailApi,
  getLeadAccountHistoryApi,
  getPartnerAssignmentDetailApi,
  handoffReferralApi,
  listSalesReceiptsApi,
  logLeadActivityApi,
  markAdminLeadReadApi,
  parkLeadApi,
  postAdminAssignmentUpdateApi,
  postPartnerUpdateApi,
  resolveAssignmentRequestApi,
  returnAssignmentToPoolApi,
  setLeadPoolVisibilityApi,
  unparkLeadApi,
  updateAdminLeadApi,
  updateAssignmentRateApi,
  uploadLeadAttachmentApi,
  type AdminLead,
  type LeadAttachment,
  type LeadReadItem,
  type LeadTypeKey,
  type PipelineStage,
  type PoolQuestion,
  type SalesActivity,
  type SalesAdminOwner,
  type SalesOffering,
  type SalesRulesConfig,
  type SalesTimeLimitsConfig,
  type ShopProductOffering,
} from "@/api/sales";
import {
  formatTicketDateTime,
  isImageMime,
  isPdfMime,
  isPreviewableMime,
  isVideoMime,
} from "@/components/dev/ticketUtils";
import { CountrySelect } from "@/components/ui/CountrySelect";
import { SubNavTabs } from "@/components/ui/SubNavTabs";
import { EmptyState, Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/utils";
import {
  formatAed,
  formatShortDate,
  LeadLabelChips,
  LeadLabelsPicker,
  LeadOfferingsPicker,
  SalesBadge,
  SearchableSelect,
} from "./common";

type DrawerTab =
  | "updates"
  | "details"
  | "pool"
  | "account"
  | "extend"
  | "info"
  | "qa";

function contactInitials(name?: string | null): string {
  const parts = (name || "?").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function inferMime(att: LeadAttachment): string {
  if (att.content_type && att.content_type.trim()) return att.content_type;
  const low = (att.filename || "").toLowerCase();
  if (low.endsWith(".pdf")) return "application/pdf";
  if (/\.(png|jpe?g|gif|webp|svg|bmp)$/.test(low)) return "image/png";
  if (/\.(mp4|webm|mov|m4v|ogv)$/.test(low)) return "video/mp4";
  return "";
}

function LeadAttachmentRow({
  att,
  canDelete,
  deletePending,
  onDelete,
}: {
  att: LeadAttachment;
  canDelete: boolean;
  deletePending: boolean;
  onDelete: () => void;
}) {
  const mime = inferMime(att);
  const canPreview = Boolean(att.url && isPreviewableMime(mime));
  const [showPreview, setShowPreview] = useState(false);

  return (
    <div className="flex flex-col gap-2 rounded-[10px] border border-border bg-background p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {att.label && <SalesBadge tone="purple">{att.label}</SalesBadge>}
            <span className="break-words text-xs font-semibold text-foreground">
              {att.filename}
            </span>
          </div>
          {(att.uploaded_by || att.uploaded_at) && (
            <span className="flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground tabular-nums">
              {att.uploaded_by && <span>{att.uploaded_by}</span>}
              {att.uploaded_at && <span>{formatTicketDateTime(att.uploaded_at)}</span>}
            </span>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {canPreview && (
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary cursor-pointer"
            >
              {showPreview ? <EyeOff size={13} /> : <Eye size={13} />}
              {showPreview ? "Hide" : "Preview"}
            </button>
          )}
          {att.url && (
            <>
              <a
                href={att.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary"
              >
                <ExternalLink size={13} />
                Open
              </a>
              <a
                href={att.url}
                download={att.filename}
                aria-label={`Download ${att.filename}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary"
              >
                <Download size={13} />
              </a>
            </>
          )}
          {canDelete && (
            <button
              type="button"
              disabled={deletePending}
              onClick={onDelete}
              aria-label={`Remove ${att.filename}`}
              className="inline-flex h-8 items-center justify-center rounded-[10px] border border-rose-500/60 px-2 text-xs font-medium text-rose-600 hover:bg-rose-500/10 disabled:opacity-50 dark:text-rose-400 cursor-pointer"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>

      {canPreview && showPreview && att.url && (
        <div className="pt-1">
          {isVideoMime(mime) ? (
            <video
              src={att.url}
              controls
              preload="metadata"
              className="max-h-[420px] w-full rounded-[10px] border border-border bg-black"
            >
              {att.filename}
            </video>
          ) : isImageMime(mime) ? (
            <img
              src={att.url}
              alt={att.filename}
              className="max-h-[420px] w-auto max-w-full rounded-[10px] border border-border object-contain"
            />
          ) : isPdfMime(mime) ? (
            <object
              data={att.url}
              type="application/pdf"
              className="h-[420px] w-full rounded-[10px] border border-border"
            >
              <a
                href={att.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border px-3 text-xs font-medium text-foreground hover:border-primary"
              >
                <ExternalLink size={13} /> Open {att.filename}
              </a>
            </object>
          ) : null}
        </div>
      )}
    </div>
  );
}

const DEFAULT_SEGMENTS = [
  "School / School Group",
  "University",
  "Government",
  "Corporate",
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
  owners = [],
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
  owners?: SalesAdminOwner[];
  onClose: () => void;
  onLeadUpdated?: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const isPartner = mode === "partner";

  const effectiveAssignmentId =
    assignmentId || lead?.active_assignment_id || lead?.latest_assignment_id || null;

  const [tab, setTab] = useState<DrawerTab>(
    !assignmentId && lead ? "updates" : "updates",
  );
  const [updateText, setUpdateText] = useState("");
  const [activityInternal, setActivityInternal] = useState(true);
  const [isEditingInfo, setIsEditingInfo] = useState(false);
  const [showUploadBar, setShowUploadBar] = useState(false);
  const [showReads, setShowReads] = useState(false);
  const [localReads, setLocalReads] = useState<LeadReadItem[] | null>(null);
  const [showParkModal, setShowParkModal] = useState(false);
  const [parkUntil, setParkUntil] = useState("");
  const [parkReason, setParkReason] = useState("");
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

  const accountQuery = useQuery({
    queryKey: ["sales", "admin", "account-history", activeLeadId],
    queryFn: () => getLeadAccountHistoryApi(activeLeadId!),
    enabled: !isPartner && tab === "account" && Boolean(activeLeadId),
  });

  const labelPresets = rules.lead_label_presets ?? [
    "Priority",
    "Warm Intro",
    "Institutional",
    "Budget Approved",
    "Follow Up",
    "Event Lead",
  ];

  const [editForm, setEditForm] = useState({
    org_name: "",
    org_type: segments[0] ?? "School / School Group",
    country: "",
    website_url: "",
    links: [{ label: "Website", url: "" }] as Array<{ label: string; url: string }>,
    contact_name: "",
    contact_email: "",
    contact_phone: "",
    contacts: [{ name: "", role: "", email: "", phone: "" }] as Array<{
      name: string;
      role: string;
      email: string;
      phone: string;
    }>,
    business_case: "",
    stage_key: "target_id",
    priority: "B" as "A" | "B" | "C",
    estimated_value_aed: 0,
    internal_owner_user_id: "",
    labels: [] as string[],
    next_action_at: "",
    next_action_note: "",
    is_anonymized_in_pool: true,
    hide_contact_details: false,
    pool_label: "",
    pool_fit_summary: "",
    lead_types: [] as LeadTypeKey[],
    offering_ids: [] as string[],
    product_ids: [] as string[],
  });

  useEffect(() => {
    const source = detail ?? lead;
    if (!source) return;
    setIsEditingInfo(false);
    setShowUploadBar(false);
    setLocalReads(null);
    const sourceLinks =
      source.links && source.links.length > 0
        ? source.links.map((lnk) => ({ label: lnk.label || "", url: lnk.url || "" }))
        : source.website_url
          ? [{ label: "Website", url: source.website_url }]
          : [{ label: "Website", url: "" }];
    const sourceContacts =
      source.contacts && source.contacts.length > 0
        ? source.contacts.map((c) => ({
            name: c.name || "",
            role: c.role || "",
            email: c.email || "",
            phone: c.phone || "",
          }))
        : source.contact_name || source.contact_email || source.contact_phone
          ? [
              {
                name: source.contact_name || "",
                role: "",
                email: source.contact_email || "",
                phone: source.contact_phone || "",
              },
            ]
          : [{ name: "", role: "", email: "", phone: "" }];
    setEditForm({
      org_name: detail ? detail.display_org_name : lead?.org_name ?? "",
      org_type: source.org_type || segments[0] || "School / School Group",
      country: source.country || "",
      website_url: source.website_url || "",
      links: sourceLinks,
      contact_name: source.contact_name || "",
      contact_email: source.contact_email || "",
      contact_phone: source.contact_phone || "",
      contacts: sourceContacts,
      business_case: source.business_case || "",
      stage_key: source.stage_key,
      priority: (source.priority as "A" | "B" | "C") || "B",
      estimated_value_aed: source.estimated_value_aed ?? 0,
      internal_owner_user_id: source.internal_owner_user_id || "",
      labels: source.labels ?? [],
      next_action_at: source.next_action_at ? source.next_action_at.slice(0, 10) : "",
      next_action_note: source.next_action_note || "",
      is_anonymized_in_pool: source.is_anonymized_in_pool ?? true,
      hide_contact_details: source.hide_contact_details ?? false,
      pool_label: source.pool_label || "",
      pool_fit_summary: source.pool_fit_summary || "",
      lead_types: (source.lead_types ?? []) as LeadTypeKey[],
      offering_ids: source.offering_ids ?? [],
      product_ids: source.product_ids ?? [],
    });
  }, [detail?.id, lead?.id]);

  // Mark lead as viewed when admin opens the drawer
  useEffect(() => {
    if (isPartner || !activeLeadId) return;
    let active = true;
    markAdminLeadReadApi(activeLeadId)
      .then((rows) => {
        if (active) setLocalReads(rows);
      })
      .catch(() => {
        // Non-blocking
      });
    return () => {
      active = false;
    };
  }, [isPartner, activeLeadId]);

  // Keep local attachments/questions synced when refreshed via lead prop or detail query
  const attachments: LeadAttachment[] = detail?.attachments ?? lead?.attachments ?? [];
  const questions: PoolQuestion[] = detail?.questions ?? lead?.questions ?? [];
  const activities: SalesActivity[] = detail?.activities ?? lead?.activities ?? [];
  const reads: LeadReadItem[] = localReads ?? detail?.reads ?? lead?.reads ?? [];

  const invalidateAll = async () => {
    await qc.invalidateQueries({ queryKey: ["sales"] });
    onLeadUpdated?.();
  };

  const saveEditMut = useMutation({
    mutationFn: () => {
      const cleanedContacts = editForm.contacts
        .map((c) => ({
          name: c.name.trim() || undefined,
          role: c.role.trim() || undefined,
          email: c.email.trim() || undefined,
          phone: c.phone.trim() || undefined,
        }))
        .filter((c) => c.name || c.role || c.email || c.phone);
      const cleanedLinks = editForm.links
        .map((lnk) => ({
          label: lnk.label.trim() || undefined,
          url: lnk.url.trim(),
        }))
        .filter((lnk) => lnk.url);
      const primaryContact = cleanedContacts[0];
      const primaryLink = cleanedLinks[0];
      return updateAdminLeadApi(activeLeadId!, {
        org_name: editForm.org_name,
        org_type: editForm.org_type,
        country: editForm.country,
        website_url: primaryLink?.url || undefined,
        links: cleanedLinks,
        contact_name: primaryContact?.name || undefined,
        contact_email: primaryContact?.email || undefined,
        contact_phone: primaryContact?.phone || undefined,
        contacts: cleanedContacts,
        business_case: editForm.business_case || undefined,
        stage_key: editForm.stage_key,
        priority: editForm.priority,
        estimated_value_aed: editForm.estimated_value_aed,
        internal_owner_user_id: editForm.internal_owner_user_id || null,
        clear_internal_owner: !editForm.internal_owner_user_id,
        labels: editForm.labels,
        next_action_at: editForm.next_action_at
          ? new Date(`${editForm.next_action_at}T09:00:00Z`).toISOString()
          : null,
        clear_next_action: !editForm.next_action_at,
        next_action_note: editForm.next_action_note || null,
        is_anonymized_in_pool: editForm.is_anonymized_in_pool,
        hide_contact_details: editForm.hide_contact_details,
        pool_label: editForm.pool_label || undefined,
        pool_fit_summary: editForm.pool_fit_summary || undefined,
        lead_types: editForm.lead_types,
        offering_ids: editForm.offering_ids,
        product_ids: editForm.product_ids,
      });
    },
    onSuccess: async () => {
      setIsEditingInfo(false);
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
      setShowUploadBar(false);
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

  const directActMut = useMutation({
    mutationFn: () =>
      logLeadActivityApi(activeLeadId!, {
        event_type: "note",
        body: updateText.trim(),
        is_internal: activityInternal,
      }),
    onSuccess: async () => {
      setUpdateText("");
      await invalidateAll();
      toast.success("Note added");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const poolVisMut = useMutation({
    mutationFn: (visibility: "internal" | "pool") =>
      setLeadPoolVisibilityApi(activeLeadId!, {
        visibility,
        is_anonymized_in_pool: editForm.is_anonymized_in_pool,
        hide_contact_details: editForm.hide_contact_details,
        pool_label: editForm.pool_label || undefined,
        pool_fit_summary: editForm.pool_fit_summary || undefined,
      }),
    onSuccess: async (_, vis) => {
      await invalidateAll();
      toast.success(
        vis === "pool"
          ? "Published to BD Pool"
          : "Pulled back to internal library",
      );
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const parkMut = useMutation({
    mutationFn: () =>
      parkLeadApi(activeLeadId!, {
        parked_until: new Date(`${parkUntil}T09:00:00Z`).toISOString(),
        park_reason: parkReason.trim() || undefined,
      }),
    onSuccess: async () => {
      setShowParkModal(false);
      setParkUntil("");
      setParkReason("");
      await invalidateAll();
      toast.success("Lead parked");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const unparkMut = useMutation({
    mutationFn: () => unparkLeadApi(activeLeadId!),
    onSuccess: async () => {
      await invalidateAll();
      toast.success("Lead unparked");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const closeLostMut = useMutation<unknown, Error>({
    mutationFn: async () =>
      detail?.status === "ongoing" && effectiveAssignmentId
        ? closeAssignmentLostApi(effectiveAssignmentId, {
            loss_reason: lossReason,
            notes: lossNotes,
          })
        : closeLeadLostApi(activeLeadId!, {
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

  const closeWonMut = useMutation<unknown, Error>({
    mutationFn: async () =>
      detail?.status === "ongoing" && effectiveAssignmentId
        ? closeAssignmentWonApi(effectiveAssignmentId, {
            commercial_document_id: wonReceiptId || undefined,
            eligible_collected_aed:
              !wonReceiptId && wonCollected ? Number(wonCollected) : undefined,
            notes: wonNotes || undefined,
          })
        : closeLeadWonApi(activeLeadId!, {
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

  const currentPoolStatus = detail?.pool_status ?? lead?.pool_status ?? "internal";
  const currentVisibility = detail?.visibility ?? lead?.visibility ?? "internal";
  const currentParkedUntil = detail?.parked_until ?? lead?.parked_until ?? null;
  const isParkedNow = Boolean(
    currentParkedUntil && new Date(currentParkedUntil).getTime() > Date.now(),
  );
  const currentStageObj = stages.find((s) => s.key === currentStageKey);
  const ownerOptions = owners.map((o) => ({
    value: o.id,
    label: o.full_name,
    sublabel: o.email,
  }));

  const tabs = [
    { key: "updates" as DrawerTab, label: `Updates (${activities.length})` },
    { key: "details" as DrawerTab, label: "Lead Info" },
    ...(!isPartner ? [{ key: "pool" as DrawerTab, label: "BD Pool" }] : []),
    ...(!isPartner ? [{ key: "account" as DrawerTab, label: "Account" }] : []),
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
            <header className="bg-card px-5 pt-4 pb-3 flex flex-col gap-2.5 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="flex items-baseline flex-wrap gap-2.5">
                    <h2 className="font-display text-lg font-bold text-foreground">
                      {displayName}
                    </h2>
                    <span className="text-xs font-bold tabular-nums text-muted-foreground">
                      {formatAed(detail?.estimated_value_aed ?? lead?.estimated_value_aed ?? 0)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    <span>
                      {(detail?.org_type ?? lead?.org_type) || "—"}
                      {(detail?.country ?? lead?.country)
                        ? ` — ${detail?.country ?? lead?.country}`
                        : ""}
                    </span>
                    <span className="text-foreground font-medium capitalize">
                      {detail
                        ? detail.status === "ongoing" && detail.days_remaining != null
                          ? `${detail.track_label} (${detail.commission_rate_pct}%) — ${detail.days_remaining}d left`
                          : detail.close_outcome || detail.status
                        : currentVisibility === "pool" && currentPoolStatus === "pool"
                          ? "BD Pool"
                          : currentPoolStatus.replace("_", " ")}
                    </span>
                    {isParkedNow && (
                      <span className="tabular-nums">
                        Parked until {formatShortDate(currentParkedUntil)}
                      </span>
                    )}
                    {!isPartner && detail && (
                      <button
                        type="button"
                        onClick={() => setProfileUserId(detail.partner_user_id)}
                        className="group inline-flex items-center gap-1 font-semibold text-foreground hover:text-primary hover:underline cursor-pointer"
                      >
                        <span>{detail.partner_name}</span>
                        <ExternalLink
                          size={11}
                          className="text-muted-foreground group-hover:text-primary"
                        />
                      </button>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close drawer"
                  className="h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-[10px] border border-border bg-background hover:bg-secondary cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="flex items-center justify-between flex-wrap gap-2 pt-0.5">
                <div className="flex items-center flex-wrap gap-2">
                  <SearchableSelect
                    disabled={isPartner && detail?.status !== "ongoing"}
                    value={currentStageKey}
                    onChange={(nextStage) => {
                      if (detail && detail.status === "ongoing") {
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
                    options={visibleStages.map((s) => ({ value: s.key, label: s.label }))}
                    placeholder="Stage"
                    searchPlaceholder="Search stages..."
                    className="w-40"
                  />
                  {!isPartner && owners.length > 0 && (
                    <SearchableSelect
                      value={editForm.internal_owner_user_id}
                      onChange={(ownerId) => {
                        setEditForm((f) => ({ ...f, internal_owner_user_id: ownerId }));
                        if (activeLeadId) {
                          updateAdminLeadApi(activeLeadId, {
                            internal_owner_user_id: ownerId || null,
                            clear_internal_owner: !ownerId,
                          })
                            .then(async () => {
                              await invalidateAll();
                              toast.success("Owner updated");
                            })
                            .catch((err) => toast.error(getErrorMessage(err)));
                        }
                      }}
                      options={ownerOptions}
                      placeholder="Owner"
                      searchPlaceholder="Search owners..."
                      allowClear
                      className="w-36"
                    />
                  )}
                  {!isPartner && detail && (
                    <form
                      onSubmit={(e: FormEvent) => {
                        e.preventDefault();
                        const parsed = Number(rateDraft || detail.commission_rate_pct);
                        if (!Number.isNaN(parsed)) rateMut.mutate(parsed);
                      }}
                      className="flex items-center gap-1 text-xs"
                    >
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={100}
                        title="Commission %"
                        value={
                          rateDraft !== ""
                            ? rateDraft
                            : String(detail.commission_rate_pct)
                        }
                        onChange={(e) => setRateDraft(e.target.value)}
                        className="h-9 w-16 px-2 rounded-[10px] border border-border bg-background text-foreground text-xs tabular-nums"
                      />
                      {rateDraft !== "" &&
                        Number(rateDraft) !== detail.commission_rate_pct && (
                          <button
                            type="submit"
                            disabled={rateMut.isPending}
                            className="h-9 px-2 rounded-[10px] border border-border bg-background text-xs font-semibold cursor-pointer"
                          >
                            Save
                          </button>
                        )}
                    </form>
                  )}
                </div>

                {!isPartner &&
                  currentPoolStatus !== "closed_won" &&
                  currentPoolStatus !== "closed_lost" && (
                    <SearchableSelect
                      value=""
                      onChange={(action) => {
                        if (action === "return_to_pool") returnPoolMut.mutate();
                        else if (action === "unpark") unparkMut.mutate();
                        else if (action === "park") setShowParkModal(true);
                        else if (action === "close_lost") setShowLostModal(true);
                        else if (action === "close_won") setShowWonModal(true);
                      }}
                      options={[
                        ...(detail?.status === "ongoing"
                          ? [{ value: "return_to_pool", label: "Return to Pool" }]
                          : isParkedNow
                            ? [{ value: "unpark", label: "Unpark" }]
                            : [{ value: "park", label: "Park" }]),
                        { value: "close_won", label: "Close Won" },
                        { value: "close_lost", label: "Close Lost" },
                      ]}
                      placeholder="Actions"
                      searchPlaceholder="Search actions..."
                      className="w-36"
                    />
                  )}
              </div>

              {(currentStageObj?.playbook_hint || currentStageObj?.exit_criteria) && (
                <div className="text-xs text-muted-foreground border-l-2 border-primary/60 pl-2.5 flex flex-col gap-0.5">
                  {currentStageObj.playbook_hint && (
                    <span>
                      <strong className="text-foreground">Playbook:</strong>{" "}
                      {currentStageObj.playbook_hint}
                    </span>
                  )}
                  {currentStageObj.exit_criteria && (
                    <span>
                      <strong className="text-foreground">Exit criteria:</strong>{" "}
                      {currentStageObj.exit_criteria}
                    </span>
                  )}
                </div>
              )}
            </header>

            <SubNavTabs
              tabs={tabs}
              active={tab}
              onChange={setTab}
              className="px-5 bg-card shrink-0 no-scrollbar"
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
                  {(!isPartner && activeLeadId) ||
                  (detail && (detail.status === "ongoing" || detail.status === "requested")) ? (
                    <form
                      onSubmit={(e: FormEvent) => {
                        e.preventDefault();
                        if (!updateText.trim()) return;
                        if (
                          !isPartner &&
                          (!detail || detail.status !== "ongoing" || activityInternal)
                        ) {
                          directActMut.mutate();
                        } else {
                          updateMut.mutate({ body: updateText.trim() });
                        }
                      }}
                      className="flex flex-col gap-2.5"
                    >
                      <textarea
                        required
                        rows={3}
                        value={updateText}
                        onChange={(e) => setUpdateText(e.target.value)}
                        placeholder={
                          isPartner
                            ? detail?.status === "requested"
                              ? "Reply to the SpacePoint team or add more context..."
                              : "Log outreach, send an update, or ask a question..."
                            : activityInternal
                              ? "Add an internal note..."
                              : "Post an update..."
                        }
                        className="p-3 rounded-[10px] border border-border bg-card text-sm text-foreground"
                      />
                      <div className="flex items-center justify-between gap-2">
                        {isPartner &&
                        detail?.status === "ongoing" &&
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
                        ) : !isPartner ? (
                          <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                            <input
                              type="checkbox"
                              checked={activityInternal}
                              onChange={(e) => setActivityInternal(e.target.checked)}
                              className="accent-primary"
                            />
                            <span>Internal only</span>
                          </label>
                        ) : (
                          <span />
                        )}
                        <button
                          type="submit"
                          disabled={updateMut.isPending || directActMut.isPending}
                          className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                        >
                          {!isPartner ? "Add note" : "Send Update"}
                        </button>
                      </div>
                    </form>
                  ) : null}

                  {activities.length === 0 ? (
                    <EmptyState title="No updates logged yet" />
                  ) : (
                    <div className="flex flex-col gap-3">
                      {activities.map((act) => (
                        <div
                          key={act.id}
                          className={`rounded-[10px] border border-border bg-card p-3.5 flex flex-col gap-1.5 ${
                            act.is_internal ? "border-l-[3px] border-l-primary" : ""
                          }`}
                        >
                          <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
                            <div className="flex items-center gap-2">
                              <strong className="text-foreground">{act.actor_name}</strong>
                              <span className="text-muted-foreground capitalize">
                                {act.event_type.replace(/_/g, " ")}
                              </span>
                              {act.is_internal && (
                                <span className="text-primary font-semibold">Internal</span>
                              )}
                            </div>
                            <span className="text-muted-foreground tabular-nums">
                              {formatShortDate(act.created_at)}
                            </span>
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

              {tab === "details" && (() => {
                const viewSource = detail ?? lead;
                const viewLeadTypes = (viewSource?.lead_types ?? []) as LeadTypeKey[];
                const viewOfferingTitles = (viewSource?.offering_ids ?? [])
                  .map((oid) => salesOfferings.find((o) => o.id === oid)?.title)
                  .filter((t): t is string => Boolean(t));
                const viewProductTitles = (viewSource?.product_ids ?? [])
                  .map((pid) => salesProducts.find((p) => p.id === pid)?.title)
                  .filter((t): t is string => Boolean(t));
                const viewLinks =
                  viewSource?.links && viewSource.links.length > 0
                    ? viewSource.links
                    : viewSource?.website_url
                      ? [{ label: "Website", url: viewSource.website_url }]
                      : [];
                const viewContacts =
                  viewSource?.contacts && viewSource.contacts.length > 0
                    ? viewSource.contacts
                    : viewSource?.contact_name ||
                        viewSource?.contact_email ||
                        viewSource?.contact_phone
                      ? [
                          {
                            name: viewSource.contact_name || null,
                            role: null,
                            email: viewSource.contact_email || null,
                            phone: viewSource.contact_phone || null,
                          },
                        ]
                      : [];
                const viewLabels = viewSource?.labels ?? [];

                if (!isPartner && isEditingInfo) {
                  return (
                    <div className="flex flex-col gap-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          Editing Lead Info
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsEditingInfo(false)}
                          className="h-8 px-3 rounded-[10px] border border-border bg-card hover:border-primary text-xs font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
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
                          <label className="flex flex-col gap-1 text-xs font-semibold sm:col-span-2">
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
                        </div>

                        <div className="flex flex-col gap-2 pt-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                              Contacts
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setEditForm((f) => ({
                                  ...f,
                                  contacts: [
                                    ...f.contacts,
                                    { name: "", role: "", email: "", phone: "" },
                                  ],
                                }))
                              }
                              className="h-7 px-2.5 inline-flex items-center gap-1 rounded-[10px] border border-border bg-card hover:border-primary text-[11px] font-semibold cursor-pointer"
                            >
                              <Plus size={12} />
                              Add contact
                            </button>
                          </div>
                          <div className="flex flex-col gap-2">
                            {editForm.contacts.map((c, idx) => (
                              <div
                                key={idx}
                                className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] gap-2 items-center"
                              >
                                <input
                                  value={c.name}
                                  onChange={(e) =>
                                    setEditForm((f) => ({
                                      ...f,
                                      contacts: f.contacts.map((row, i) =>
                                        i === idx ? { ...row, name: e.target.value } : row,
                                      ),
                                    }))
                                  }
                                  placeholder="Name"
                                  className="h-9 px-2.5 rounded-[10px] border border-border bg-card text-xs"
                                />
                                <input
                                  value={c.role}
                                  onChange={(e) =>
                                    setEditForm((f) => ({
                                      ...f,
                                      contacts: f.contacts.map((row, i) =>
                                        i === idx ? { ...row, role: e.target.value } : row,
                                      ),
                                    }))
                                  }
                                  placeholder="Role / Title"
                                  className="h-9 px-2.5 rounded-[10px] border border-border bg-card text-xs"
                                />
                                <input
                                  type="email"
                                  value={c.email}
                                  onChange={(e) =>
                                    setEditForm((f) => ({
                                      ...f,
                                      contacts: f.contacts.map((row, i) =>
                                        i === idx ? { ...row, email: e.target.value } : row,
                                      ),
                                    }))
                                  }
                                  placeholder="Email"
                                  className="h-9 px-2.5 rounded-[10px] border border-border bg-card text-xs"
                                />
                                <input
                                  value={c.phone}
                                  onChange={(e) =>
                                    setEditForm((f) => ({
                                      ...f,
                                      contacts: f.contacts.map((row, i) =>
                                        i === idx ? { ...row, phone: e.target.value } : row,
                                      ),
                                    }))
                                  }
                                  placeholder="Phone"
                                  className="h-9 px-2.5 rounded-[10px] border border-border bg-card text-xs tabular-nums"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditForm((f) => ({
                                      ...f,
                                      contacts:
                                        f.contacts.length <= 1
                                          ? [{ name: "", role: "", email: "", phone: "" }]
                                          : f.contacts.filter((_, i) => i !== idx),
                                    }))
                                  }
                                  title="Remove contact"
                                  className="h-9 w-9 inline-flex items-center justify-center rounded-[10px] border border-border bg-card text-muted-foreground hover:text-rose-600 hover:border-rose-500/50 cursor-pointer shrink-0"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="flex flex-col gap-2 pt-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                              Links
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setEditForm((f) => ({
                                  ...f,
                                  links: [...f.links, { label: "", url: "" }],
                                }))
                              }
                              className="h-7 px-2.5 inline-flex items-center gap-1 rounded-[10px] border border-border bg-card hover:border-primary text-[11px] font-semibold cursor-pointer"
                            >
                              <Plus size={12} />
                              Add link
                            </button>
                          </div>
                          <div className="flex flex-col gap-2">
                            {editForm.links.map((lnk, idx) => (
                              <div
                                key={idx}
                                className="grid grid-cols-1 sm:grid-cols-[150px_1fr_auto] gap-2 items-center"
                              >
                                <input
                                  value={lnk.label}
                                  onChange={(e) =>
                                    setEditForm((f) => ({
                                      ...f,
                                      links: f.links.map((row, i) =>
                                        i === idx ? { ...row, label: e.target.value } : row,
                                      ),
                                    }))
                                  }
                                  placeholder="Label"
                                  className="h-9 px-2.5 rounded-[10px] border border-border bg-card text-xs"
                                />
                                <input
                                  value={lnk.url}
                                  onChange={(e) =>
                                    setEditForm((f) => ({
                                      ...f,
                                      links: f.links.map((row, i) =>
                                        i === idx ? { ...row, url: e.target.value } : row,
                                      ),
                                    }))
                                  }
                                  placeholder="https://..."
                                  className="h-9 px-2.5 rounded-[10px] border border-border bg-card text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditForm((f) => ({
                                      ...f,
                                      links:
                                        f.links.length <= 1
                                          ? [{ label: "Website", url: "" }]
                                          : f.links.filter((_, i) => i !== idx),
                                    }))
                                  }
                                  title="Remove link"
                                  className="h-9 w-9 inline-flex items-center justify-center rounded-[10px] border border-border bg-card text-muted-foreground hover:text-rose-600 hover:border-rose-500/50 cursor-pointer shrink-0"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            ))}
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
                          <span className="text-xs font-semibold">Labels</span>
                          <LeadLabelsPicker
                            value={editForm.labels}
                            presets={labelPresets}
                            onChange={(labels) => setEditForm((f) => ({ ...f, labels }))}
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="flex flex-col gap-1 text-xs font-semibold">
                            <span>Next Action Date</span>
                            <input
                              type="date"
                              value={editForm.next_action_at}
                              onChange={(e) =>
                                setEditForm({ ...editForm, next_action_at: e.target.value })
                              }
                              className="h-9 px-3 rounded-[10px] border border-border bg-card text-xs font-normal tabular-nums"
                            />
                          </label>
                          <label className="flex flex-col gap-1 text-xs font-semibold">
                            <span>Next Action Note</span>
                            <input
                              value={editForm.next_action_note}
                              onChange={(e) =>
                                setEditForm({ ...editForm, next_action_note: e.target.value })
                              }
                              placeholder="Follow-up action..."
                              className="h-9 px-3 rounded-[10px] border border-border bg-card text-xs font-normal"
                            />
                          </label>
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <span className="text-xs font-semibold">Lead Type</span>
                          <LeadOfferingsPicker
                            offerings={salesOfferings}
                            products={salesProducts}
                            selectedLeadTypes={editForm.lead_types}
                            selectedOfferingIds={editForm.offering_ids}
                            selectedProductIds={editForm.product_ids}
                            onChangeLeadTypes={(types) =>
                              setEditForm((f) => ({ ...f, lead_types: types }))
                            }
                            onChangeOfferings={(ids) =>
                              setEditForm((f) => ({ ...f, offering_ids: ids }))
                            }
                            onChangeProducts={(ids) =>
                              setEditForm((f) => ({ ...f, product_ids: ids }))
                            }
                          />
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                          <button
                            type="button"
                            onClick={() => setIsEditingInfo(false)}
                            className="h-9 px-4 rounded-[10px] border border-border bg-card text-xs font-semibold cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={saveEditMut.isPending}
                            className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {saveEditMut.isPending ? "Saving..." : "Save Changes"}
                          </button>
                        </div>
                      </form>
                    </div>
                  );
                }

                return (
                  <div className="flex flex-col gap-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                        Lead Information
                      </span>
                      {!isPartner && (
                        <button
                          type="button"
                          onClick={() => setIsEditingInfo(true)}
                          className="h-8 px-3 rounded-[10px] border border-[#D7D2CB] bg-transparent hover:border-primary text-xs font-semibold text-foreground inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Pencil size={12} />
                          Edit
                        </button>
                      )}
                    </div>

                    {/* Card 1: About & Scope */}
                    <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-3">
                      <div className="flex items-center justify-between flex-wrap gap-2 pb-2.5 border-b border-border">
                        <h3 className="font-display text-sm font-bold text-foreground">
                          About &amp; Scope
                        </h3>
                        {viewLeadTypes.length > 0 && (
                          <span className="text-xs font-semibold text-muted-foreground capitalize">
                            {viewLeadTypes.join(" · ")}
                          </span>
                        )}
                      </div>

                      {viewSource?.business_case ? (
                        <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">
                          {viewSource.business_case}
                        </p>
                      ) : (
                        <p className="text-xs text-muted-foreground">No description added yet.</p>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2.5 border-t border-border text-xs">
                        <div className="flex flex-col gap-0.5">
                          <span className="text-[11px] text-muted-foreground">Programs</span>
                          <span className="font-semibold text-foreground">
                            {viewOfferingTitles.length > 0 ? viewOfferingTitles.join(", ") : "—"}
                          </span>
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <span className="text-[11px] text-muted-foreground">Products</span>
                          <span className="font-semibold text-foreground">
                            {viewProductTitles.length > 0 ? viewProductTitles.join(", ") : "—"}
                          </span>
                        </div>
                        {!isPartner && (
                          <div className="flex flex-col gap-0.5">
                            <span className="text-[11px] text-muted-foreground">Next Follow-up</span>
                            <span className="font-semibold text-foreground tabular-nums">
                              {viewSource?.next_action_at
                                ? `${formatShortDate(viewSource.next_action_at)}${
                                    viewSource.next_action_note
                                      ? ` — ${viewSource.next_action_note}`
                                      : ""
                                  }`
                                : "—"}
                            </span>
                          </div>
                        )}
                        {isPartner && (
                          <div className="flex flex-col gap-0.5">
                            <span className="text-[11px] text-muted-foreground">Estimated Value</span>
                            <span className="font-semibold text-foreground tabular-nums">
                              {formatAed(detail?.estimated_value_aed ?? 0)}
                            </span>
                          </div>
                        )}
                        {viewSource?.loss_reason && (
                          <div className="flex flex-col gap-0.5">
                            <span className="text-[11px] text-muted-foreground">Loss Reason</span>
                            <div>
                              <SalesBadge tone="rose">{viewSource.loss_reason}</SalesBadge>
                            </div>
                          </div>
                        )}
                        {!isPartner && viewLabels.length > 0 && (
                          <div className="sm:col-span-2 flex flex-col gap-1">
                            <span className="text-[11px] text-muted-foreground">Labels</span>
                            <LeadLabelChips labels={viewLabels} />
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Card 2: Contacts */}
                    <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-border">
                        <h3 className="font-display text-sm font-bold text-foreground">
                          Contacts ({viewContacts.length})
                        </h3>
                        {!isPartner && (
                          <button
                            type="button"
                            onClick={() => setIsEditingInfo(true)}
                            className="h-7 px-2.5 rounded-[10px] border border-border bg-background hover:border-primary text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Plus size={12} />
                            Add
                          </button>
                        )}
                      </div>
                      {viewContacts.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No contacts added yet.</p>
                      ) : (
                        <div className="flex flex-col divide-y divide-border">
                          {viewContacts.map((c, idx) => (
                            <div
                              key={idx}
                              className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0"
                            >
                              <div className="w-8 h-8 rounded-[10px] border border-border bg-secondary text-primary font-display text-xs font-bold flex items-center justify-center shrink-0">
                                {contactInitials(c.name || c.email)}
                              </div>
                              <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                                <div className="flex flex-wrap items-baseline gap-x-2">
                                  <strong className="text-sm text-foreground">
                                    {c.name || "Unnamed contact"}
                                  </strong>
                                  {c.role && (
                                    <span className="text-xs text-muted-foreground">{c.role}</span>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs">
                                  {c.email && (
                                    <a
                                      href={`mailto:${c.email}`}
                                      className="text-primary hover:underline break-all"
                                    >
                                      {c.email}
                                    </a>
                                  )}
                                  {c.phone && (
                                    <a
                                      href={`tel:${c.phone}`}
                                      className="text-muted-foreground hover:text-foreground tabular-nums"
                                    >
                                      {c.phone}
                                    </a>
                                  )}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Card 3: Links */}
                    <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-border">
                        <h3 className="font-display text-sm font-bold text-foreground">
                          Links ({viewLinks.length})
                        </h3>
                        {!isPartner && (
                          <button
                            type="button"
                            onClick={() => setIsEditingInfo(true)}
                            className="h-7 px-2.5 rounded-[10px] border border-border bg-background hover:border-primary text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Plus size={12} />
                            Add
                          </button>
                        )}
                      </div>
                      {viewLinks.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No links added yet.</p>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {viewLinks.map((lnk, idx) => {
                            const href = lnk.url.startsWith("http")
                              ? lnk.url
                              : `https://${lnk.url}`;
                            return (
                              <a
                                key={`${lnk.url}-${idx}`}
                                href={href}
                                target="_blank"
                                rel="noreferrer"
                                className="flex items-center justify-between gap-3 rounded-[10px] border border-border bg-background px-3 py-2.5 hover:border-primary transition-colors"
                              >
                                <div className="min-w-0 flex flex-col">
                                  <span className="text-xs font-semibold text-foreground">
                                    {lnk.label || "Link"}
                                  </span>
                                  <span className="text-xs text-muted-foreground truncate">
                                    {lnk.url}
                                  </span>
                                </div>
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary shrink-0">
                                  Open
                                  <ExternalLink size={12} />
                                </span>
                              </a>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Card 4: Attachments (inline preview + direct open) */}
                    <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-border">
                        <h3 className="font-display text-sm font-bold text-foreground">
                          Attachments ({attachments.length})
                        </h3>
                        {!isPartner && activeLeadId && (
                          <button
                            type="button"
                            onClick={() => setShowUploadBar((v) => !v)}
                            className="h-7 px-2.5 rounded-[10px] border border-border bg-background hover:border-primary text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Upload size={12} />
                            {showUploadBar ? "Close" : "Upload"}
                          </button>
                        )}
                      </div>

                      {!isPartner && activeLeadId && showUploadBar && (
                        <div className="flex items-center gap-2 flex-wrap">
                          <input
                            value={attLabel}
                            onChange={(e) => setAttLabel(e.target.value)}
                            placeholder="Label (e.g. Proposal)"
                            className="h-9 flex-1 min-w-[160px] px-3 rounded-[10px] border border-border bg-background text-xs"
                          />
                          <label className="h-9 px-3 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                            <Upload size={13} />
                            <span>
                              {uploadAttMut.isPending ? "Uploading..." : "Choose File"}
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
                        <p className="text-xs text-muted-foreground">No attachments yet.</p>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {attachments.map((att) => (
                            <LeadAttachmentRow
                              key={att.id}
                              att={att}
                              canDelete={!isPartner}
                              deletePending={deleteAttMut.isPending}
                              onDelete={() => deleteAttMut.mutate(att.id)}
                            />
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Card 5: Viewed by (admin only, matching Dev panel) */}
                    {!isPartner && (
                      <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-2">
                        <button
                          type="button"
                          onClick={() => setShowReads((v) => !v)}
                          className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <Eye size={13} /> Viewed by ({reads.length})
                          </span>
                          {showReads ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </button>
                        {showReads && (
                          <div className="pt-2 border-t border-border text-xs">
                            {reads.length === 0 ? (
                              <p className="text-muted-foreground">No views recorded yet.</p>
                            ) : (
                              <ul className="flex flex-col gap-1.5">
                                {reads.map((r) => (
                                  <li
                                    key={r.user_id}
                                    className="flex items-center justify-between gap-2 text-foreground"
                                  >
                                    <span className="min-w-0 break-words font-medium">
                                      {r.full_name}
                                    </span>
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
                  </div>
                );
              })()}

              {tab === "pool" && !isPartner && (
                <div className="flex flex-col gap-5">
                  <div className="flex items-center justify-between flex-wrap gap-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-sm font-semibold text-foreground">
                        Current Visibility:{" "}
                        <span className="text-primary">
                          {currentVisibility === "pool" && currentPoolStatus === "pool"
                            ? "Published in BD Pool"
                            : currentPoolStatus === "assigned"
                              ? "Assigned to Partner"
                              : "Internal Library Only"}
                        </span>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Only leads published to the BD Pool are visible to BD Partners.
                      </span>
                    </div>
                    {(currentPoolStatus === "internal" || currentPoolStatus === "pool") && (
                      <button
                        type="button"
                        disabled={poolVisMut.isPending}
                        onClick={() =>
                          poolVisMut.mutate(currentVisibility === "pool" ? "internal" : "pool")
                        }
                        className={
                          currentVisibility === "pool"
                            ? "h-9 px-3.5 rounded-[10px] border border-border bg-card text-xs font-semibold hover:bg-secondary cursor-pointer"
                            : "h-9 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                        }
                      >
                        {currentVisibility === "pool" ? "Pull from Pool" : "Post to BD Pool"}
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col gap-3">
                    <label className="flex flex-col gap-1 text-xs font-semibold">
                      <span>Pool Label (shown when anonymized)</span>
                      <input
                        value={editForm.pool_label}
                        onChange={(e) => setEditForm({ ...editForm, pool_label: e.target.value })}
                        placeholder={`${editForm.org_type} (${editForm.country})`}
                        className="h-9 px-3 rounded-[10px] border border-border bg-card text-xs font-normal"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-semibold">
                      <span>Pool Fit Summary</span>
                      <textarea
                        rows={2}
                        value={editForm.pool_fit_summary}
                        onChange={(e) =>
                          setEditForm({ ...editForm, pool_fit_summary: e.target.value })
                        }
                        placeholder="Short anonymized context shown to partners before requesting..."
                        className="p-2.5 rounded-[10px] border border-border bg-card text-xs font-normal"
                      />
                    </label>
                    <div className="flex flex-wrap items-center gap-5">
                      <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editForm.is_anonymized_in_pool}
                          onChange={(e) =>
                            setEditForm({ ...editForm, is_anonymized_in_pool: e.target.checked })
                          }
                          className="accent-primary"
                        />
                        <span>Hide name in partner pool</span>
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editForm.hide_contact_details}
                          onChange={(e) =>
                            setEditForm({ ...editForm, hide_contact_details: e.target.checked })
                          }
                          className="accent-primary"
                        />
                        <span>Hide contact details</span>
                      </label>
                    </div>
                  </div>

                  <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Partner Pool Preview
                    </span>
                    <div className="text-sm font-semibold text-foreground">
                      {editForm.is_anonymized_in_pool
                        ? editForm.pool_label || `${editForm.org_type} (${editForm.country})`
                        : editForm.org_name}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {editForm.org_type} — {editForm.country}
                    </div>
                    {editForm.pool_fit_summary && (
                      <p className="text-xs text-foreground/90 pt-1">{editForm.pool_fit_summary}</p>
                    )}
                    <div className="flex flex-wrap gap-2 text-xs text-muted-foreground pt-1 border-t border-border">
                      <span>
                        {[
                          ...displayOfferingIds.map((oid) => offMap.get(oid)?.title).filter(Boolean),
                          ...displayProductIds.map((pid) => prodMap.get(pid)?.title).filter(Boolean),
                        ].join(", ") || "No offerings attached"}
                      </span>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={saveEditMut.isPending}
                      onClick={() => saveEditMut.mutate()}
                      className="h-9 px-4 rounded-[10px] border border-border bg-card hover:border-primary text-xs font-semibold cursor-pointer"
                    >
                      Save Pool Settings
                    </button>
                  </div>
                </div>
              )}

              {tab === "account" && !isPartner && (
                <div className="flex flex-col gap-5">
                  {accountQuery.isLoading ? (
                    <Spinner />
                  ) : !accountQuery.data ? (
                    <EmptyState title="No account history available" />
                  ) : (
                    <>
                      <div className="flex flex-col gap-1.5">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          Organization
                        </h4>
                        {accountQuery.data.organization ? (
                          <div className="rounded-[10px] border border-border bg-card p-3.5 grid grid-cols-2 gap-2 text-xs">
                            <div>
                              <span className="text-muted-foreground block">Name</span>
                              <strong>{accountQuery.data.organization.name}</strong>
                            </div>
                            <div>
                              <span className="text-muted-foreground block">Type</span>
                              <strong>{accountQuery.data.organization.org_type}</strong>
                            </div>
                            <div>
                              <span className="text-muted-foreground block">Location</span>
                              <strong>
                                {accountQuery.data.organization.city
                                  ? `${accountQuery.data.organization.city}, `
                                  : ""}
                                {accountQuery.data.organization.country || "—"}
                              </strong>
                            </div>
                            <div>
                              <span className="text-muted-foreground block">Domain</span>
                              <strong>
                                {accountQuery.data.organization.website_domain || "—"}
                              </strong>
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            Not yet linked to a Spine organization.
                          </span>
                        )}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          Contacts ({accountQuery.data.contacts.length})
                        </h4>
                        {accountQuery.data.contacts.length === 0 ? (
                          <span className="text-xs text-muted-foreground">No linked contacts.</span>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {accountQuery.data.contacts.map((c) => (
                              <div
                                key={c.id}
                                className="rounded-[10px] border border-border bg-card px-3.5 py-2.5 flex items-center justify-between flex-wrap gap-2 text-xs"
                              >
                                <div>
                                  <strong className="text-foreground">{c.full_name}</strong>
                                  <span className="text-muted-foreground block">
                                    {c.email || c.phone || "—"}
                                  </span>
                                </div>
                                <span className="text-muted-foreground capitalize">
                                  {c.lifecycle_stage || "lead"}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          Related Leads ({accountQuery.data.related_leads.length})
                        </h4>
                        {accountQuery.data.related_leads.length === 0 ? (
                          <span className="text-xs text-muted-foreground">No related leads.</span>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {accountQuery.data.related_leads.map((rl) => (
                              <div
                                key={rl.id}
                                className="rounded-[10px] border border-border bg-card px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                              >
                                <div>
                                  <strong className="text-foreground">{rl.org_name}</strong>
                                  <span className="text-muted-foreground block">
                                    {rl.stage_label} — {rl.pool_status.replace("_", " ")}
                                  </span>
                                </div>
                                <span className="font-semibold tabular-nums">
                                  {formatAed(rl.estimated_value_aed)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          Commercial Documents ({accountQuery.data.commercial_documents.length})
                        </h4>
                        {accountQuery.data.commercial_documents.length === 0 ? (
                          <span className="text-xs text-muted-foreground">
                            No quotations, invoices, or receipts linked.
                          </span>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {accountQuery.data.commercial_documents.map((doc) => (
                              <div
                                key={doc.id}
                                className="rounded-[10px] border border-border bg-card px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                              >
                                <div>
                                  <strong className="font-mono text-foreground">
                                    {doc.doc_number}
                                  </strong>
                                  <span className="text-muted-foreground block capitalize">
                                    {doc.doc_type} — {doc.status}
                                  </span>
                                </div>
                                <span className="font-semibold tabular-nums">
                                  {formatAed(doc.total_aed)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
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

      {showParkModal && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setShowParkModal(false)}
        >
          <div
            className="w-full max-w-md rounded-[10px] border border-border bg-card p-6 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-lg font-bold">Park Lead</h3>
            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                if (!parkUntil) return;
                parkMut.mutate();
              }}
              className="flex flex-col gap-3"
            >
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Revisit Date</span>
                <input
                  required
                  type="date"
                  value={parkUntil}
                  onChange={(e) => setParkUntil(e.target.value)}
                  className="h-10 px-3 rounded-[10px] border border-border bg-background text-foreground tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Reason (Optional)</span>
                <textarea
                  rows={2}
                  value={parkReason}
                  onChange={(e) => setParkReason(e.target.value)}
                  placeholder="e.g. Budget opens next term"
                  className="p-3 rounded-[10px] border border-border bg-background text-foreground"
                />
              </label>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowParkModal(false)}
                  className="h-9 px-4 rounded-[10px] border border-border bg-card text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={parkMut.isPending || !parkUntil}
                  className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                >
                  Park Lead
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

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
