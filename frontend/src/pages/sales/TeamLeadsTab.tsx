import { useEffect, useRef, useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Columns3,
  List,
  MessageSquare,
  Plus,
  Send,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  bulkUpdateLeadsApi,
  createTeamLeadApi,
  decidePendingLeadApi,
  listAdminLeadsPagedApi,
  listPendingLeadsAdminApi,
  listSalesAdminOwnersApi,
  listWebsiteLeadsForSalesPagedApi,
  sendWebsiteLeadToPoolApi,
  uploadLeadAttachmentApi,
  type AdminLead,
  type AdminLeadsQueryParams,
  type LeadTypeKey,
  type SalesFullConfig,
} from "@/api/sales";
import { CountrySelect } from "@/components/ui/CountrySelect";
import { PaginationBar } from "@/components/ui/PaginationBar";
import { EmptyState, Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { DEFAULT_PAGE_SIZE } from "@/types/pagination";
import { getErrorMessage } from "@/lib/utils";
import { AssignmentDetailDrawer } from "./AssignmentDetailDrawer";
import { CompetingRequestsModal } from "./CompetingRequestsModal";
import { ExcelImportModal } from "./ExcelImportModal";
import {
  formatAed,
  formatShortDate,
  LeadLabelChips,
  LeadOfferingsPicker,
  MultiFilterPopover,
  SearchableSelect,
} from "./common";

export type LeadViewTab = "all" | "internal" | "pool" | "assigned" | "overdue" | "parked";

function isLeadOverdue(l: AdminLead): boolean {
  if (!l.next_action_at) return false;
  if (l.pool_status === "closed_won" || l.pool_status === "closed_lost") return false;
  if (l.parked_until && new Date(l.parked_until).getTime() > Date.now()) return false;
  return new Date(l.next_action_at).getTime() < Date.now();
}

function isLeadParked(l: AdminLead): boolean {
  if (!l.parked_until) return false;
  return new Date(l.parked_until).getTime() > Date.now();
}

function statusLabel(l: AdminLead): { text: string; className: string } {
  if (l.pool_status === "closed_won") {
    return { text: "Won", className: "text-green-600 dark:text-green-400 font-semibold" };
  }
  if (l.pool_status === "closed_lost") {
    return { text: "Lost", className: "text-rose-600 dark:text-rose-400 font-semibold" };
  }
  if (isLeadParked(l)) {
    return { text: "Parked", className: "text-muted-foreground font-medium" };
  }
  if (l.pool_status === "assigned") {
    return { text: "Assigned", className: "text-primary font-semibold" };
  }
  if (l.visibility === "pool" && l.pool_status === "pool") {
    return { text: "BD Pool", className: "text-foreground font-medium" };
  }
  return { text: "Internal", className: "text-muted-foreground font-medium" };
}

export function TeamLeadsTab({
  config,
  viewTab = "all",
  showNewLeadModal: showNewLeadModalProp,
  setShowNewLeadModal: setShowNewLeadModalProp,
  showImportModal: showImportModalProp,
  setShowImportModal: setShowImportModalProp,
  showWebLeadsModal: showWebLeadsModalProp,
  setShowWebLeadsModal: setShowWebLeadsModalProp,
}: {
  config: SalesFullConfig;
  viewTab?: LeadViewTab;
  onViewTabChange?: (next: LeadViewTab) => void;
  showNewLeadModal?: boolean;
  setShowNewLeadModal?: (v: boolean) => void;
  showImportModal?: boolean;
  setShowImportModal?: (v: boolean) => void;
  showWebLeadsModal?: boolean;
  setShowWebLeadsModal?: (v: boolean) => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();

  const [viewMode, setViewMode] = useState<"board" | "table">("board");
  const [localNewLead, setLocalNewLead] = useState(false);
  const [localImport, setLocalImport] = useState(false);
  const [localWebLeads, setLocalWebLeads] = useState(false);
  const showNewLeadModal = showNewLeadModalProp ?? localNewLead;
  const setShowNewLeadModal = setShowNewLeadModalProp ?? setLocalNewLead;
  const showImportModal = showImportModalProp ?? localImport;
  const setShowImportModal = setShowImportModalProp ?? setLocalImport;
  const showWebLeadsModal = showWebLeadsModalProp ?? localWebLeads;
  const setShowWebLeadsModal = setShowWebLeadsModalProp ?? setLocalWebLeads;
  useEffect(() => {
    setPage(1);
    setSelectedIds(new Set());
  }, [viewTab]);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [ownerFilters, setOwnerFilters] = useState<string[]>([]);
  const [labelFilters, setLabelFilters] = useState<string[]>([]);
  const [segmentFilters, setSegmentFilters] = useState<string[]>([]);
  const [stageFilters, setStageFilters] = useState<string[]>([]);
  const [leadTypeFilters, setLeadTypeFilters] = useState<LeadTypeKey[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkOwner, setBulkOwner] = useState("");
  const [bulkStage, setBulkStage] = useState("");
  const [bulkLabel, setBulkLabel] = useState("");
  const [bulkParkDate, setBulkParkDate] = useState("");
  const [showBulkPark, setShowBulkPark] = useState(false);

  const [webPage, setWebPage] = useState(1);
  const [webPageSize, setWebPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [inspectedLead, setInspectedLead] = useState<AdminLead | null>(null);
  const [requestsModalLead, setRequestsModalLead] = useState<AdminLead | null>(null);

  const salesOfferings = config.offerings.filter((o) => o.show_in_sales);
  const salesProducts = (config.shop_products ?? []).filter(
    (p) => p.show_in_sales && p.is_published,
  );
  const leadSegments =
    config.rules.lead_segments && config.rules.lead_segments.length > 0
      ? config.rules.lead_segments
      : [
          "School / School Group",
          "University",
          "Government",
          "Corporate",
          "Potential Franchise Partner",
        ];
  const labelPresets = config.rules.lead_label_presets ?? [
    "Priority",
    "Warm Intro",
    "Institutional",
    "Budget Approved",
    "Follow Up",
    "Event Lead",
  ];

  const newLeadFileInputRef = useRef<HTMLInputElement | null>(null);
  const [newLeadContacts, setNewLeadContacts] = useState<
    Array<{ name: string; role: string; email: string; phone: string }>
  >([{ name: "", role: "", email: "", phone: "" }]);
  const [newLeadLinks, setNewLeadLinks] = useState<Array<{ label: string; url: string }>>([
    { label: "Website", url: "" },
  ]);
  const [newLeadAttachments, setNewLeadAttachments] = useState<
    Array<{ file: File; label: string }>
  >([]);

  const [newLeadForm, setNewLeadForm] = useState({
    org_name: "",
    org_type: leadSegments[0] ?? "School / School Group",
    country: "United Arab Emirates",
    website_url: "",
    contact_name: "",
    contact_email: "",
    contact_phone: "",
    lead_types: [] as LeadTypeKey[],
    offering_ids: [] as string[],
    product_ids: [] as string[],
    estimated_value_aed: 35000,
    priority: "B" as "A" | "B" | "C",
    visibility: "internal" as "internal" | "pool",
    internal_owner_user_id: "",
    labels: [] as string[],
    next_action_at: "",
    next_action_note: "",
    is_anonymized_in_pool: true,
    hide_contact_details: false,
    pool_label: "",
    business_case: "",
  });

  const ownersQuery = useQuery({
    queryKey: ["sales", "admin", "owners"],
    queryFn: listSalesAdminOwnersApi,
  });
  const owners = ownersQuery.data ?? [];

  const pendingQuery = useQuery({
    queryKey: ["sales", "admin", "leads", "pending"],
    queryFn: listPendingLeadsAdminApi,
  });

  const queryParams: AdminLeadsQueryParams = {
    view: viewTab === "all" ? undefined : viewTab,
    q: debouncedSearch || undefined,
    owner_user_ids: ownerFilters.length ? ownerFilters.join(",") : undefined,
    labels: labelFilters.length ? labelFilters.join(",") : undefined,
    segments: segmentFilters.length ? segmentFilters.join(",") : undefined,
    stage_keys: stageFilters.length ? stageFilters.join(",") : undefined,
    lead_types: leadTypeFilters.length ? leadTypeFilters.join(",") : undefined,
    page,
    page_size: pageSize,
  };

  const leadsQuery = useQuery({
    queryKey: ["sales", "admin", "leads", "list", queryParams],
    queryFn: () => listAdminLeadsPagedApi(queryParams),
    placeholderData: keepPreviousData,
  });

  const websiteLeadsQuery = useQuery({
    queryKey: ["sales", "admin", "website-leads", webPage, webPageSize],
    queryFn: () => listWebsiteLeadsForSalesPagedApi({ page: webPage, page_size: webPageSize }),
    enabled: showWebLeadsModal,
    placeholderData: keepPreviousData,
  });

  const decideMut = useMutation({
    mutationFn: ({
      leadId,
      action,
    }: {
      leadId: string;
      action: "approve_and_assign_submitter" | "approve_to_pool" | "reject";
    }) => decidePendingLeadApi(leadId, { action }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["sales"] });
      toast.success("Lead decision saved");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const bulkMut = useMutation({
    mutationFn: bulkUpdateLeadsApi,
    onSuccess: async (res) => {
      setSelectedIds(new Set());
      setBulkOwner("");
      setBulkStage("");
      setBulkLabel("");
      setShowBulkPark(false);
      setBulkParkDate("");
      await qc.invalidateQueries({ queryKey: ["sales"] });
      toast.success(`Updated ${res.updated_count} leads`);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const createLeadMut = useMutation({
    mutationFn: async () => {
      const cleanedContacts = newLeadContacts
        .map((c) => ({
          name: c.name.trim() || undefined,
          role: c.role.trim() || undefined,
          email: c.email.trim() || undefined,
          phone: c.phone.trim() || undefined,
        }))
        .filter((c) => c.name || c.role || c.email || c.phone);
      const cleanedLinks = newLeadLinks
        .map((lnk) => ({
          label: lnk.label.trim() || undefined,
          url: lnk.url.trim(),
        }))
        .filter((lnk) => lnk.url);

      const primaryContact = cleanedContacts[0];
      const primaryLink = cleanedLinks[0];

      const created = await createTeamLeadApi({
        org_name: newLeadForm.org_name.trim(),
        org_type: newLeadForm.org_type,
        country: newLeadForm.country,
        website_url: primaryLink?.url || undefined,
        links: cleanedLinks,
        contact_name: primaryContact?.name || undefined,
        contact_email: primaryContact?.email || undefined,
        contact_phone: primaryContact?.phone || undefined,
        contacts: cleanedContacts,
        lead_types: newLeadForm.lead_types,
        offering_ids: newLeadForm.offering_ids,
        product_ids: newLeadForm.product_ids,
        estimated_value_aed: newLeadForm.estimated_value_aed,
        priority: newLeadForm.priority,
        visibility: newLeadForm.visibility,
        internal_owner_user_id: newLeadForm.internal_owner_user_id || null,
        labels: newLeadForm.labels,
        next_action_at: newLeadForm.next_action_at
          ? new Date(`${newLeadForm.next_action_at}T09:00:00Z`).toISOString()
          : null,
        next_action_note: newLeadForm.next_action_note.trim() || null,
        is_anonymized_in_pool: newLeadForm.is_anonymized_in_pool,
        hide_contact_details: newLeadForm.hide_contact_details,
        pool_label: newLeadForm.pool_label.trim() || undefined,
        business_case: newLeadForm.business_case.trim() || undefined,
      });

      const failedFiles: string[] = [];
      for (const item of newLeadAttachments) {
        try {
          await uploadLeadAttachmentApi(created.id, item.file, item.label.trim() || undefined);
        } catch (err) {
          failedFiles.push(`${item.file.name} (${getErrorMessage(err)})`);
        }
      }
      return { created, failedFiles };
    },
    onSuccess: async ({ failedFiles }) => {
      setShowNewLeadModal(false);
      setNewLeadContacts([{ name: "", role: "", email: "", phone: "" }]);
      setNewLeadLinks([{ label: "Website", url: "" }]);
      setNewLeadAttachments([]);
      if (newLeadFileInputRef.current) newLeadFileInputRef.current.value = "";
      setNewLeadForm({
        org_name: "",
        org_type: leadSegments[0] ?? "School / School Group",
        country: "United Arab Emirates",
        website_url: "",
        contact_name: "",
        contact_email: "",
        contact_phone: "",
        lead_types: [],
        offering_ids: [],
        product_ids: [],
        estimated_value_aed: 35000,
        priority: "B",
        visibility: "internal",
        internal_owner_user_id: "",
        labels: [],
        next_action_at: "",
        next_action_note: "",
        is_anonymized_in_pool: true,
        hide_contact_details: false,
        pool_label: "",
        business_case: "",
      });
      await qc.invalidateQueries({ queryKey: ["sales"] });
      if (failedFiles.length > 0) {
        toast.error(`Lead saved, but failed to upload: ${failedFiles.join(", ")}`);
      } else {
        toast.success("Lead saved (in-app notification only, no email)");
      }
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const sendWebLeadMut = useMutation({
    mutationFn: (wlId: string) => sendWebsiteLeadToPoolApi(wlId),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["sales"] });
      toast.success("Website inquiry sent to BD Pool");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const pending = pendingQuery.data ?? [];
  const allLeads = leadsQuery.data?.items ?? [];

  // Derive label filter options from presets + labels on current page
  const allLabelOptions = Array.from(
    new Set([
      ...labelPresets,
      ...allLeads.flatMap((l) => l.labels ?? []),
    ]),
  )
    .sort()
    .map((lbl) => ({ value: lbl, label: lbl }));

  const ownerOptions = owners.map((o) => ({
    value: o.id,
    label: o.full_name,
    sublabel: o.email,
  }));
  const segmentOptions = leadSegments.map((s) => ({ value: s, label: s }));
  const stageOptions = [...config.stages]
    .filter((s) => s.is_active)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((s) => ({ value: s.key, label: s.label }));

  const internalCol = allLeads.filter(
    (l) => l.pool_status === "internal" && !isLeadParked(l),
  );
  const poolCol = allLeads.filter(
    (l) => l.visibility === "pool" && l.pool_status === "pool" && !isLeadParked(l),
  );
  const assignedCol = allLeads.filter((l) => l.pool_status === "assigned");
  const closedCol = allLeads.filter(
    (l) => l.pool_status === "closed_won" || l.pool_status === "closed_lost",
  );
  const parkedCol = allLeads.filter(
    (l) => isLeadParked(l) && l.pool_status !== "closed_won" && l.pool_status !== "closed_lost",
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === allLeads.length && allLeads.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(allLeads.map((l) => l.id)));
    }
  };

  const renderLeadCard = (l: AdminLead) => {
    const activityCount = (l.activities ?? []).length;
    const pendingReqs = l.pending_request_count ?? 0;
    const overdue = isLeadOverdue(l);
    const st = statusLabel(l);
    const isSelected = inspectedLead?.id === l.id;

    return (
      <div
        key={l.id}
        onClick={() => setInspectedLead(l)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setInspectedLead(l);
          }
        }}
        className={`w-full text-left rounded-[10px] border bg-transparent hover:border-primary p-3.5 flex flex-col gap-2.5 transition-colors cursor-pointer ${
          isSelected ? "border-primary" : "border-[#D7D2CB]"
        }`}
      >
        <div className="flex items-center justify-between gap-2 w-full">
          <span className="font-mono text-xs font-semibold text-muted-foreground">
            {l.internal_owner_name || l.source}
          </span>
          <span className="font-bold text-xs text-foreground tabular-nums">
            {formatAed(l.estimated_value_aed)}
          </span>
        </div>

        <div className="space-y-0.5 w-full">
          <div className="text-sm font-semibold text-foreground flex items-center gap-1.5">
            <Building2 size={12} className="text-primary shrink-0" />
            <span>{l.org_name}</span>
          </div>
          <div className="text-xs text-muted-foreground">
            {l.org_type}
            {l.country ? ` — ${l.country}` : ""}
          </div>
        </div>

        {(l.labels?.length ?? 0) > 0 && <LeadLabelChips labels={l.labels} />}

        <div className="flex items-center justify-between text-xs pt-1.5 border-t border-border text-muted-foreground w-full gap-2">
          <span>{l.stage_label}</span>
          <div className="flex items-center gap-2.5">
            {overdue ? (
              <span className="text-rose-600 dark:text-rose-400 font-semibold tabular-nums">
                Overdue
              </span>
            ) : l.next_action_at ? (
              <span className="tabular-nums">{formatShortDate(l.next_action_at)}</span>
            ) : null}
            {activityCount > 0 && (
              <span className="inline-flex items-center gap-1 text-primary font-semibold tabular-nums">
                <MessageSquare size={11} />
                {activityCount}
              </span>
            )}
          </div>
        </div>

        {(pendingReqs > 0 || l.assigned_partner_name || l.pool_status === "closed_won" || l.pool_status === "closed_lost") && (
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className={st.className}>
              {l.assigned_partner_name ? l.assigned_partner_name : st.text}
            </span>
            {pendingReqs > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRequestsModalLead(l);
                }}
                className="text-xs font-semibold text-primary hover:underline cursor-pointer tabular-nums"
              >
                View requests ({pendingReqs})
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const boardColumns =
    viewTab === "parked"
      ? [{ id: "parked", title: "Parked", items: parkedCol, empty: "No parked leads" }]
      : [
          { id: "internal", title: "Internal", items: internalCol, empty: "No internal leads" },
          { id: "pool", title: "BD Pool", items: poolCol, empty: "No leads in pool" },
          { id: "assigned", title: "Assigned", items: assignedCol, empty: "No assigned leads" },
          { id: "closed", title: "Closed", items: closedCol, empty: "No closed leads" },
        ];

  return (
    <div className="flex flex-col gap-5">
      {pending.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="font-display text-base font-bold">
            Pending Submissions ({pending.length})
          </h2>
          {pending.map((l) => (
            <div
              key={l.id}
              className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex flex-col gap-0.5">
                  <strong className="text-sm text-foreground">{l.org_name}</strong>
                  <span className="text-xs text-muted-foreground">
                    {l.org_type} — {l.country}
                    {l.submitted_by_name ? ` — Submitted by ${l.submitted_by_name}` : ""}
                  </span>
                </div>
                <span className="text-xs font-bold tabular-nums">
                  {formatAed(l.estimated_value_aed)}
                </span>
              </div>
              {l.business_case && (
                <p className="text-xs text-foreground/90 whitespace-pre-wrap">{l.business_case}</p>
              )}
              <div className="flex items-center justify-end flex-wrap gap-2">
                <button
                  type="button"
                  disabled={decideMut.isPending}
                  onClick={() => decideMut.mutate({ leadId: l.id, action: "reject" })}
                  className="h-8 px-3 rounded-[10px] border border-rose-600/50 bg-transparent text-rose-700 dark:text-rose-400 text-xs font-semibold cursor-pointer"
                >
                  Reject
                </button>
                <button
                  type="button"
                  disabled={decideMut.isPending}
                  onClick={() => decideMut.mutate({ leadId: l.id, action: "approve_to_pool" })}
                  className="h-8 px-3 rounded-[10px] border border-border bg-background text-xs font-semibold hover:bg-secondary cursor-pointer"
                >
                  Approve to Pool
                </button>
                <button
                  type="button"
                  disabled={decideMut.isPending}
                  onClick={() =>
                    decideMut.mutate({
                      leadId: l.id,
                      action: "approve_and_assign_submitter",
                    })
                  }
                  className="h-8 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                >
                  Approve &amp; Assign
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center flex-wrap gap-2">
          <div className="inline-flex rounded-[10px] border border-border bg-card p-1 gap-1">
            <button
              type="button"
              onClick={() => setViewMode("board")}
              className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[10px] text-xs font-semibold cursor-pointer ${
                viewMode === "board" ? "bg-secondary text-foreground" : "text-muted-foreground"
              }`}
            >
              <Columns3 size={13} />
              <span>Board</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[10px] text-xs font-semibold cursor-pointer ${
                viewMode === "table" ? "bg-secondary text-foreground" : "text-muted-foreground"
              }`}
            >
              <List size={13} />
              <span>Table</span>
            </button>
          </div>

          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search leads..."
            className="h-9 px-3 rounded-[10px] border border-border bg-card text-xs text-foreground w-48"
          />

          <MultiFilterPopover
            groups={[
              {
                key: "owner",
                label: "Owner",
                options: ownerOptions,
                selected: ownerFilters,
                onChange: (next) => {
                  setOwnerFilters(next);
                  setPage(1);
                },
              },
              {
                key: "label",
                label: "Label",
                options: allLabelOptions,
                selected: labelFilters,
                onChange: (next) => {
                  setLabelFilters(next);
                  setPage(1);
                },
              },
              {
                key: "segment",
                label: "Segment",
                options: segmentOptions,
                selected: segmentFilters,
                onChange: (next) => {
                  setSegmentFilters(next);
                  setPage(1);
                },
              },
              {
                key: "stage",
                label: "Stage",
                options: stageOptions,
                selected: stageFilters,
                onChange: (next) => {
                  setStageFilters(next);
                  setPage(1);
                },
              },
              {
                key: "lead_type",
                label: "Lead Type",
                options: [
                  { value: "programs", label: "Programs" },
                  { value: "products", label: "Products" },
                  { value: "partnerships", label: "Partnerships" },
                ],
                selected: leadTypeFilters,
                onChange: (next) => {
                  setLeadTypeFilters(next as LeadTypeKey[]);
                  setPage(1);
                },
              },
            ]}
            onClearAll={() => {
              setOwnerFilters([]);
              setLabelFilters([]);
              setSegmentFilters([]);
              setStageFilters([]);
              setLeadTypeFilters([]);
              setPage(1);
            }}
          />
        </div>
      </div>

      {(ownerFilters.length > 0 ||
        labelFilters.length > 0 ||
        segmentFilters.length > 0 ||
        stageFilters.length > 0 ||
        leadTypeFilters.length > 0) && (
        <div className="flex items-center flex-wrap gap-2 text-xs">
          {ownerFilters.length > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] border border-border text-foreground">
              <strong className="text-muted-foreground font-semibold">Owner:</strong>
              <span>
                {ownerFilters
                  .map((id) => ownerOptions.find((o) => o.value === id)?.label ?? id)
                  .join(", ")}
              </span>
              <button
                type="button"
                onClick={() => {
                  setOwnerFilters([]);
                  setPage(1);
                }}
                aria-label="Clear owner filters"
                className="text-muted-foreground hover:text-rose-500 cursor-pointer"
              >
                <X size={11} />
              </button>
            </span>
          )}
          {labelFilters.length > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] border border-border text-foreground">
              <strong className="text-muted-foreground font-semibold">Label:</strong>
              <span>{labelFilters.join(", ")}</span>
              <button
                type="button"
                onClick={() => {
                  setLabelFilters([]);
                  setPage(1);
                }}
                aria-label="Clear label filters"
                className="text-muted-foreground hover:text-rose-500 cursor-pointer"
              >
                <X size={11} />
              </button>
            </span>
          )}
          {segmentFilters.length > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] border border-border text-foreground">
              <strong className="text-muted-foreground font-semibold">Segment:</strong>
              <span>{segmentFilters.join(", ")}</span>
              <button
                type="button"
                onClick={() => {
                  setSegmentFilters([]);
                  setPage(1);
                }}
                aria-label="Clear segment filters"
                className="text-muted-foreground hover:text-rose-500 cursor-pointer"
              >
                <X size={11} />
              </button>
            </span>
          )}
          {stageFilters.length > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] border border-border text-foreground">
              <strong className="text-muted-foreground font-semibold">Stage:</strong>
              <span>
                {stageFilters
                  .map((k) => stageOptions.find((s) => s.value === k)?.label ?? k)
                  .join(", ")}
              </span>
              <button
                type="button"
                onClick={() => {
                  setStageFilters([]);
                  setPage(1);
                }}
                aria-label="Clear stage filters"
                className="text-muted-foreground hover:text-rose-500 cursor-pointer"
              >
                <X size={11} />
              </button>
            </span>
          )}
          {leadTypeFilters.length > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] border border-border text-foreground">
              <strong className="text-muted-foreground font-semibold">Type:</strong>
              <span className="capitalize">{leadTypeFilters.join(", ")}</span>
              <button
                type="button"
                onClick={() => {
                  setLeadTypeFilters([]);
                  setPage(1);
                }}
                aria-label="Clear lead type filters"
                className="text-muted-foreground hover:text-rose-500 cursor-pointer"
              >
                <X size={11} />
              </button>
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setOwnerFilters([]);
              setLabelFilters([]);
              setSegmentFilters([]);
              setStageFilters([]);
              setLeadTypeFilters([]);
              setPage(1);
            }}
            className="text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer px-1"
          >
            Clear all
          </button>
        </div>
      )}

      {viewMode === "table" && selectedIds.size > 0 && (
        <div className="rounded-[10px] border border-primary/50 bg-card px-4 py-2.5 flex items-center flex-wrap gap-2.5 text-xs">
          <strong className="tabular-nums">{selectedIds.size} selected</strong>
          <SearchableSelect
            value={bulkOwner}
            onChange={(ownerId) => {
              setBulkOwner(ownerId);
              if (ownerId) {
                bulkMut.mutate({
                  lead_ids: Array.from(selectedIds),
                  action: "set_owner",
                  internal_owner_user_id: ownerId,
                });
              }
            }}
            options={ownerOptions}
            placeholder="Assign owner"
            searchPlaceholder="Search owners..."
            className="w-40"
          />
          <SearchableSelect
            value={bulkStage}
            onChange={(stKey) => {
              setBulkStage(stKey);
              if (stKey) {
                bulkMut.mutate({
                  lead_ids: Array.from(selectedIds),
                  action: "set_stage",
                  stage_key: stKey,
                });
              }
            }}
            options={stageOptions}
            placeholder="Move stage"
            searchPlaceholder="Search stages..."
            className="w-36"
          />
          <SearchableSelect
            value={bulkLabel}
            onChange={(lbl) => {
              setBulkLabel(lbl);
              if (lbl) {
                bulkMut.mutate({
                  lead_ids: Array.from(selectedIds),
                  action: "add_label",
                  label: lbl,
                });
              }
            }}
            options={allLabelOptions}
            placeholder="Add label"
            searchPlaceholder="Search labels..."
            className="w-36"
          />
          <button
            type="button"
            disabled={bulkMut.isPending}
            onClick={() =>
              bulkMut.mutate({
                lead_ids: Array.from(selectedIds),
                action: "push_to_pool",
              })
            }
            className="h-8 px-3 rounded-[10px] border border-border bg-background hover:border-primary font-semibold cursor-pointer"
          >
            Push to Pool
          </button>
          <button
            type="button"
            disabled={bulkMut.isPending}
            onClick={() =>
              bulkMut.mutate({
                lead_ids: Array.from(selectedIds),
                action: "pull_from_pool",
              })
            }
            className="h-8 px-3 rounded-[10px] border border-border bg-background hover:border-primary font-semibold cursor-pointer"
          >
            Pull from Pool
          </button>
          {showBulkPark ? (
            <div className="inline-flex items-center gap-1.5">
              <input
                type="date"
                value={bulkParkDate}
                onChange={(e) => setBulkParkDate(e.target.value)}
                className="h-8 px-2 rounded-[10px] border border-border bg-background text-xs"
              />
              <button
                type="button"
                disabled={!bulkParkDate || bulkMut.isPending}
                onClick={() =>
                  bulkMut.mutate({
                    lead_ids: Array.from(selectedIds),
                    action: "park",
                    parked_until: new Date(`${bulkParkDate}T09:00:00Z`).toISOString(),
                  })
                }
                className="h-8 px-3 rounded-[10px] bg-primary text-primary-foreground font-semibold cursor-pointer disabled:opacity-50"
              >
                Confirm Park
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowBulkPark(true)}
              className="h-8 px-3 rounded-[10px] border border-border bg-background hover:border-primary font-semibold cursor-pointer"
            >
              Park
            </button>
          )}
          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            className="h-8 px-2.5 text-muted-foreground hover:text-foreground font-semibold cursor-pointer ml-auto"
          >
            Clear
          </button>
        </div>
      )}

      {leadsQuery.isLoading ? (
        <Spinner />
      ) : allLeads.length === 0 ? (
        <div className="rounded-[10px] border border-border bg-card">
          <EmptyState title="No leads found" />
        </div>
      ) : viewMode === "table" ? (
        <>
          <div className="rounded-[10px] border border-border bg-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-secondary border-b border-border text-xs uppercase text-muted-foreground">
                  <th className="px-3 py-3 text-left w-8">
                    <input
                      type="checkbox"
                      checked={allLeads.length > 0 && selectedIds.size === allLeads.length}
                      onChange={toggleSelectAll}
                      className="accent-primary"
                    />
                  </th>
                  <th className="text-left px-4 py-3 font-bold">Organization</th>
                  <th className="text-left px-4 py-3 font-bold">Owner</th>
                  <th className="text-left px-4 py-3 font-bold">Labels</th>
                  <th className="text-left px-4 py-3 font-bold">Status</th>
                  <th className="text-left px-4 py-3 font-bold">Stage</th>
                  <th className="text-left px-4 py-3 font-bold">Next Action</th>
                  <th className="text-left px-4 py-3 font-bold">Est. Value</th>
                </tr>
              </thead>
              <tbody>
                {allLeads.map((l) => {
                  const st = statusLabel(l);
                  const overdue = isLeadOverdue(l);
                  const pendingReqs = l.pending_request_count ?? 0;
                  return (
                    <tr
                      key={l.id}
                      onClick={() => setInspectedLead(l)}
                      className="border-b border-border last:border-b-0 hover:bg-secondary/60 cursor-pointer"
                    >
                      <td
                        className="px-3 py-3.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={selectedIds.has(l.id)}
                          onChange={() => toggleSelect(l.id)}
                          className="accent-primary"
                        />
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-foreground">{l.org_name}</div>
                        <div className="text-xs text-muted-foreground">
                          {l.org_type} — {l.country}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-muted-foreground">
                        {l.internal_owner_name || "Unassigned"}
                      </td>
                      <td className="px-4 py-3.5">
                        <LeadLabelChips labels={l.labels} />
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <div className="flex flex-col gap-0.5">
                          <span className={st.className}>{st.text}</span>
                          {pendingReqs > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRequestsModalLead(l);
                              }}
                              className="text-left text-primary hover:underline font-semibold cursor-pointer tabular-nums"
                            >
                              View requests ({pendingReqs})
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs">{l.stage_label}</td>
                      <td className="px-4 py-3.5 text-xs tabular-nums">
                        {isLeadParked(l) ? (
                          <span className="text-muted-foreground">
                            Parked until {formatShortDate(l.parked_until)}
                          </span>
                        ) : l.next_action_at ? (
                          <span
                            className={
                              overdue
                                ? "text-rose-600 dark:text-rose-400 font-semibold"
                                : "text-foreground"
                            }
                          >
                            {formatShortDate(l.next_action_at)}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums font-semibold text-xs">
                        {formatAed(l.estimated_value_aed)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={page}
            pageSize={pageSize}
            total={leadsQuery.data!.total}
            totalPages={leadsQuery.data!.total_pages}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={[20, 50, 100]}
            isFetching={leadsQuery.isFetching}
          />
        </>
      ) : (
        <div
          className={`grid grid-cols-1 gap-4 items-start ${
            boardColumns.length === 1 ? "lg:grid-cols-1" : "md:grid-cols-2 xl:grid-cols-4"
          }`}
        >
          {boardColumns.map((col) => (
            <div
              key={col.id}
              className="rounded-[10px] border border-border bg-card/60 p-3 flex flex-col gap-3 min-h-[320px]"
            >
              <div className="flex items-center justify-between px-1 pb-2 border-b border-border">
                <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                  {col.title}
                </h3>
                <span className="text-xs font-bold text-muted-foreground tabular-nums">
                  {col.items.length}
                </span>
              </div>

              {col.items.length === 0 ? (
                <div className="flex-1 flex items-center justify-center py-10 text-xs text-muted-foreground">
                  {col.empty}
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {col.items.map((l) => renderLeadCard(l))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {showNewLeadModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setShowNewLeadModal(false)}
        >
          <div
            className="w-full max-w-2xl rounded-[10px] border border-border bg-card p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">New Lead</h3>
              <button
                type="button"
                onClick={() => setShowNewLeadModal(false)}
                className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] border border-border cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                createLeadMut.mutate();
              }}
              className="grid grid-cols-1 sm:grid-cols-2 gap-3"
            >
              <div className="sm:col-span-2 inline-flex rounded-[10px] border border-border bg-background p-1 gap-1 w-fit">
                {(["internal", "pool"] as const).map((vis) => (
                  <button
                    key={vis}
                    type="button"
                    onClick={() => setNewLeadForm({ ...newLeadForm, visibility: vis })}
                    className={`h-8 px-3 rounded-[10px] text-xs font-semibold cursor-pointer ${
                      newLeadForm.visibility === vis
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground"
                    }`}
                  >
                    {vis === "internal" ? "Internal Library" : "Post to BD Pool"}
                  </button>
                ))}
              </div>

              <label className="flex flex-col gap-1 text-xs font-semibold sm:col-span-2">
                <span>Organization Name</span>
                <input
                  required
                  value={newLeadForm.org_name}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, org_name: e.target.value })}
                  className="h-9 px-3 rounded-[10px] border border-border bg-background text-foreground text-sm font-normal"
                />
              </label>

              <div className="flex flex-col gap-1 text-xs font-semibold">
                <span>Segment</span>
                <SearchableSelect
                  value={newLeadForm.org_type}
                  onChange={(val) => setNewLeadForm({ ...newLeadForm, org_type: val })}
                  options={segmentOptions}
                  placeholder="Select segment"
                  searchPlaceholder="Search segments..."
                />
              </div>

              <label className="flex flex-col gap-1 text-xs font-semibold">
                <span>Country</span>
                <CountrySelect
                  required
                  value={newLeadForm.country}
                  onChange={(val) => setNewLeadForm({ ...newLeadForm, country: val })}
                  className="h-9 px-3 rounded-[10px] border border-border bg-background text-foreground text-xs font-normal"
                />
              </label>

              <div className="flex flex-col gap-1 text-xs font-semibold">
                <span>Internal Owner</span>
                <SearchableSelect
                  value={newLeadForm.internal_owner_user_id}
                  onChange={(val) =>
                    setNewLeadForm({ ...newLeadForm, internal_owner_user_id: val })
                  }
                  options={ownerOptions}
                  placeholder="Assign to me"
                  searchPlaceholder="Search team members..."
                  allowClear
                />
              </div>

              <label className="flex flex-col gap-1 text-xs font-semibold">
                <span>Estimated Value (AED)</span>
                <input
                  type="number"
                  min={0}
                  value={newLeadForm.estimated_value_aed}
                  onChange={(e) =>
                    setNewLeadForm({
                      ...newLeadForm,
                      estimated_value_aed: Number(e.target.value) || 0,
                    })
                  }
                  className="h-9 px-3 rounded-[10px] border border-border bg-background text-foreground text-xs font-normal tabular-nums"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold">
                <span>Next Action Date</span>
                <input
                  type="date"
                  value={newLeadForm.next_action_at}
                  onChange={(e) =>
                    setNewLeadForm({ ...newLeadForm, next_action_at: e.target.value })
                  }
                  className="h-9 px-3 rounded-[10px] border border-border bg-background text-foreground text-xs font-normal tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold">
                <span>Next Action Note</span>
                <input
                  value={newLeadForm.next_action_note}
                  onChange={(e) =>
                    setNewLeadForm({ ...newLeadForm, next_action_note: e.target.value })
                  }
                  placeholder="e.g. Call dean about Q2 pilot"
                  className="h-9 px-3 rounded-[10px] border border-border bg-background text-foreground text-xs font-normal"
                />
              </label>

              <div className="sm:col-span-2 flex flex-col gap-1.5 text-xs font-semibold">
                <span>Lead Type</span>
                <LeadOfferingsPicker
                  offerings={salesOfferings}
                  products={salesProducts}
                  selectedLeadTypes={newLeadForm.lead_types}
                  selectedOfferingIds={newLeadForm.offering_ids}
                  selectedProductIds={newLeadForm.product_ids}
                  onChangeLeadTypes={(types) =>
                    setNewLeadForm((f) => ({ ...f, lead_types: types }))
                  }
                  onChangeOfferings={(ids) =>
                    setNewLeadForm((f) => ({ ...f, offering_ids: ids }))
                  }
                  onChangeProducts={(ids) =>
                    setNewLeadForm((f) => ({ ...f, product_ids: ids }))
                  }
                />
              </div>

              <div className="sm:col-span-2 flex flex-col gap-2 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Contacts</span>
                  <button
                    type="button"
                    onClick={() =>
                      setNewLeadContacts((prev) => [
                        ...prev,
                        { name: "", role: "", email: "", phone: "" },
                      ])
                    }
                    className="h-7 px-2.5 inline-flex items-center gap-1 rounded-[10px] border border-border bg-background hover:border-primary text-[11px] font-semibold cursor-pointer"
                  >
                    <Plus size={12} />
                    Add contact
                  </button>
                </div>
                <div className="flex flex-col gap-2">
                  {newLeadContacts.map((c, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] gap-2 items-center"
                    >
                      <input
                        value={c.name}
                        onChange={(e) =>
                          setNewLeadContacts((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)),
                          )
                        }
                        placeholder="Name"
                        className="h-9 px-2.5 rounded-[10px] border border-border bg-background text-foreground text-xs font-normal"
                      />
                      <input
                        value={c.role}
                        onChange={(e) =>
                          setNewLeadContacts((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, role: e.target.value } : row)),
                          )
                        }
                        placeholder="Role / Title"
                        className="h-9 px-2.5 rounded-[10px] border border-border bg-background text-foreground text-xs font-normal"
                      />
                      <input
                        type="email"
                        value={c.email}
                        onChange={(e) =>
                          setNewLeadContacts((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, email: e.target.value } : row)),
                          )
                        }
                        placeholder="Email"
                        className="h-9 px-2.5 rounded-[10px] border border-border bg-background text-foreground text-xs font-normal"
                      />
                      <input
                        value={c.phone}
                        onChange={(e) =>
                          setNewLeadContacts((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, phone: e.target.value } : row)),
                          )
                        }
                        placeholder="Phone"
                        className="h-9 px-2.5 rounded-[10px] border border-border bg-background text-foreground text-xs font-normal tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setNewLeadContacts((prev) =>
                            prev.length <= 1
                              ? [{ name: "", role: "", email: "", phone: "" }]
                              : prev.filter((_, i) => i !== idx),
                          )
                        }
                        title="Remove contact"
                        className="h-9 w-9 inline-flex items-center justify-center rounded-[10px] border border-border bg-background text-muted-foreground hover:text-rose-600 hover:border-rose-500/50 cursor-pointer shrink-0"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="sm:col-span-2 flex flex-col gap-2 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Links</span>
                  <button
                    type="button"
                    onClick={() => setNewLeadLinks((prev) => [...prev, { label: "", url: "" }])}
                    className="h-7 px-2.5 inline-flex items-center gap-1 rounded-[10px] border border-border bg-background hover:border-primary text-[11px] font-semibold cursor-pointer"
                  >
                    <Plus size={12} />
                    Add link
                  </button>
                </div>
                <div className="flex flex-col gap-2">
                  {newLeadLinks.map((lnk, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-[180px_1fr_auto] gap-2 items-center"
                    >
                      <input
                        value={lnk.label}
                        onChange={(e) =>
                          setNewLeadLinks((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row)),
                          )
                        }
                        placeholder="e.g. Website, LinkedIn"
                        className="h-9 px-2.5 rounded-[10px] border border-border bg-background text-foreground text-xs font-normal"
                      />
                      <input
                        value={lnk.url}
                        onChange={(e) =>
                          setNewLeadLinks((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, url: e.target.value } : row)),
                          )
                        }
                        placeholder="https://..."
                        className="h-9 px-2.5 rounded-[10px] border border-border bg-background text-foreground text-xs font-normal"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setNewLeadLinks((prev) =>
                            prev.length <= 1
                              ? [{ label: "Website", url: "" }]
                              : prev.filter((_, i) => i !== idx),
                          )
                        }
                        title="Remove link"
                        className="h-9 w-9 inline-flex items-center justify-center rounded-[10px] border border-border bg-background text-muted-foreground hover:text-rose-600 hover:border-rose-500/50 cursor-pointer shrink-0"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="sm:col-span-2 flex flex-col gap-2 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Attachments</span>
                  <input
                    ref={newLeadFileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const picked = Array.from(e.target.files ?? []);
                      if (picked.length > 0) {
                        setNewLeadAttachments((prev) => [
                          ...prev,
                          ...picked.map((file) => ({ file, label: "" })),
                        ]);
                      }
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => newLeadFileInputRef.current?.click()}
                    className="h-7 px-2.5 inline-flex items-center gap-1 rounded-[10px] border border-border bg-background hover:border-primary text-[11px] font-semibold cursor-pointer"
                  >
                    <Upload size={12} />
                    Add files
                  </button>
                </div>
                {newLeadAttachments.length > 0 && (
                  <div className="flex flex-col gap-2">
                    {newLeadAttachments.map((item, idx) => (
                      <div
                        key={`${item.file.name}-${idx}`}
                        className="grid grid-cols-1 sm:grid-cols-[1fr_200px_auto] gap-2 items-center rounded-[10px] border border-border bg-background px-2.5 py-2"
                      >
                        <span className="text-xs text-foreground truncate" title={item.file.name}>
                          {item.file.name}
                        </span>
                        <input
                          value={item.label}
                          onChange={(e) =>
                            setNewLeadAttachments((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, label: e.target.value } : row,
                              ),
                            )
                          }
                          placeholder="Label (e.g. Proposal)"
                          className="h-8 px-2.5 rounded-[10px] border border-border bg-card text-foreground text-xs font-normal"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setNewLeadAttachments((prev) => prev.filter((_, i) => i !== idx))
                          }
                          title="Remove file"
                          className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] border border-border bg-card text-muted-foreground hover:text-rose-600 hover:border-rose-500/50 cursor-pointer shrink-0"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {newLeadForm.visibility === "pool" && (
                <>
                  <label className="flex flex-col gap-1 text-xs font-semibold sm:col-span-2">
                    <span>Pool Label</span>
                    <input
                      value={newLeadForm.pool_label}
                      onChange={(e) =>
                        setNewLeadForm({ ...newLeadForm, pool_label: e.target.value })
                      }
                      placeholder="Anonymized target label shown in BD Pool"
                      className="h-9 px-3 rounded-[10px] border border-border bg-background text-foreground text-xs font-normal"
                    />
                  </label>
                  <div className="flex flex-wrap items-center gap-5 sm:col-span-2">
                    <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newLeadForm.is_anonymized_in_pool}
                        onChange={(e) =>
                          setNewLeadForm({
                            ...newLeadForm,
                            is_anonymized_in_pool: e.target.checked,
                          })
                        }
                        className="accent-primary"
                      />
                      <span>Hide name in partner pool</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newLeadForm.hide_contact_details}
                        onChange={(e) =>
                          setNewLeadForm({
                            ...newLeadForm,
                            hide_contact_details: e.target.checked,
                          })
                        }
                        className="accent-primary"
                      />
                      <span>Hide contact details</span>
                    </label>
                  </div>
                </>
              )}

              <label className="flex flex-col gap-1 text-xs font-semibold sm:col-span-2">
                <span>Notes</span>
                <textarea
                  rows={3}
                  value={newLeadForm.business_case}
                  onChange={(e) =>
                    setNewLeadForm({ ...newLeadForm, business_case: e.target.value })
                  }
                  className="p-3 rounded-[10px] border border-border bg-background text-foreground text-xs font-normal"
                />
              </label>

              <div className="sm:col-span-2 flex items-center justify-between flex-wrap gap-2 pt-2 border-t border-border">
                <span className="text-xs text-muted-foreground">
                  Notifies admins in-app — no email sent.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewLeadModal(false)}
                    className="h-9 px-4 rounded-[10px] border border-border bg-background text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={createLeadMut.isPending}
                    className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                  >
                    {newLeadForm.visibility === "pool" ? "Save to BD Pool" : "Save Lead"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {showImportModal && (
        <ExcelImportModal
          owners={owners}
          labelPresets={labelPresets}
          onClose={() => setShowImportModal(false)}
        />
      )}

      {showWebLeadsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setShowWebLeadsModal(false)}
        >
          <div
            className="w-full max-w-2xl rounded-[10px] border border-border bg-card p-6 flex flex-col gap-4 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Website Program Requests</h3>
              <button
                type="button"
                onClick={() => setShowWebLeadsModal(false)}
                className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] border border-border cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            {websiteLeadsQuery.isLoading ? (
              <Spinner />
            ) : (websiteLeadsQuery.data?.items.length ?? 0) === 0 ? (
              <EmptyState title="No website requests found" />
            ) : (
              <>
                <div className="flex flex-col gap-3">
                  {websiteLeadsQuery.data!.items.map((w) => (
                    <div
                      key={w.id}
                      className="rounded-[10px] border border-border bg-background p-4 flex items-center justify-between flex-wrap gap-3"
                    >
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <strong>{w.organization_name || w.contact_name || w.email}</strong>
                          {w.reference_code && (
                            <span className="font-mono text-xs text-muted-foreground">
                              {w.reference_code}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground flex flex-wrap gap-3">
                          <span>{w.program_name || "Custom Program"}</span>
                          {w.estimated_total_aed != null && (
                            <span className="tabular-nums">{formatAed(w.estimated_total_aed)}</span>
                          )}
                          <span>{formatShortDate(w.created_at)}</span>
                        </div>
                      </div>
                      {w.sent_to_pool ? (
                        <span className="text-xs font-semibold text-green-600 dark:text-green-400">
                          Sent to Pool
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={sendWebLeadMut.isPending}
                          onClick={() => sendWebLeadMut.mutate(w.id)}
                          className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                        >
                          <Send size={13} />
                          <span>Send to BD Pool</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <PaginationBar
                  page={webPage}
                  pageSize={webPageSize}
                  total={websiteLeadsQuery.data!.total}
                  totalPages={websiteLeadsQuery.data!.total_pages}
                  onPageChange={setWebPage}
                  onPageSizeChange={setWebPageSize}
                />
              </>
            )}
          </div>
        </div>
      )}

      {requestsModalLead && (
        <CompetingRequestsModal
          leadId={requestsModalLead.id}
          orgName={requestsModalLead.org_name}
          onClose={() => setRequestsModalLead(null)}
        />
      )}

      {inspectedLead && (
        <AssignmentDetailDrawer
          lead={
            allLeads.find((l) => l.id === inspectedLead.id) ??
            pending.find((l) => l.id === inspectedLead.id) ??
            inspectedLead
          }
          mode="admin"
          stages={config.stages}
          offerings={config.offerings}
          shopProducts={config.shop_products}
          rules={config.rules}
          timeLimits={config.time_limits}
          owners={owners}
          onClose={() => setInspectedLead(null)}
        />
      )}
    </div>
  );
}
