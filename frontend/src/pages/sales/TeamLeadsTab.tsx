import { useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Building2,
  Columns3,
  Globe,
  List,
  MessageSquare,
  Plus,
  Send,
  X,
} from "lucide-react";
import {
  createTeamLeadApi,
  decidePendingLeadApi,
  listAdminLeadsPagedApi,
  listPendingLeadsAdminApi,
  listWebsiteLeadsForSalesPagedApi,
  sendWebsiteLeadToPoolApi,
  updateAdminLeadApi,
  type AdminLead,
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
import {
  formatAed,
  formatShortDate,
  LeadCategoryBadges,
  LeadOfferingsPicker,
  poolStatusTone,
  SalesBadge,
} from "./common";

export function TeamLeadsTab({ config }: { config: SalesFullConfig }) {
  const toast = useToast();
  const qc = useQueryClient();

  const [viewMode, setViewMode] = useState<"board" | "table">("board");
  const [categoryFilter, setCategoryFilter] = useState<"all" | "programs" | "products">("all");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const [showNewLeadModal, setShowNewLeadModal] = useState(false);
  const [showWebLeadsModal, setShowWebLeadsModal] = useState(false);
  const [webPage, setWebPage] = useState(1);
  const [webPageSize, setWebPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [inspectedLead, setInspectedLead] = useState<AdminLead | null>(null);

  const salesOfferings = config.offerings.filter((o) => o.show_in_sales);
  const salesProducts = (config.shop_products ?? []).filter((p) => p.show_in_sales && p.is_published);
  const leadSegments =
    config.rules.lead_segments && config.rules.lead_segments.length > 0
      ? config.rules.lead_segments
      : [
          "School / School Group",
          "University",
          "Government / Corporate",
          "Potential Franchise Partner",
        ];
  const offMap = new Map(config.offerings.map((o) => [o.id, o]));
  const prodMap = new Map((config.shop_products ?? []).map((p) => [p.id, p]));

  const [newLeadForm, setNewLeadForm] = useState({
    org_name: "",
    org_type: "School / School Group",
    country: "United Arab Emirates",
    website_url: "",
    contact_name: "",
    contact_email: "",
    contact_phone: "",
    offering_ids: salesOfferings[0] ? [salesOfferings[0].id] : ([] as string[]),
    product_ids: [] as string[],
    estimated_value_aed: 35000,
    priority: "A" as "A" | "B" | "C",
    is_anonymized_in_pool: true,
    hide_contact_details: false,
    pool_label: "",
    business_case: "",
  });

  const pendingQuery = useQuery({
    queryKey: ["sales", "admin", "leads", "pending"],
    queryFn: listPendingLeadsAdminApi,
  });

  const leadsQuery = useQuery({
    queryKey: ["sales", "admin", "leads", debouncedSearch, page, pageSize],
    queryFn: () =>
      listAdminLeadsPagedApi({
        q: debouncedSearch || undefined,
        page,
        page_size: pageSize,
      }),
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
      linkOrgId,
    }: {
      leadId: string;
      action: "approve_and_assign_submitter" | "approve_to_pool" | "reject";
      linkOrgId?: string;
    }) => decidePendingLeadApi(leadId, { action, link_organization_id: linkOrgId }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["sales"] });
      toast.success("Lead decision saved");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const toggleAnonMut = useMutation({
    mutationFn: ({ leadId, val }: { leadId: string; val: boolean }) =>
      updateAdminLeadApi(leadId, { is_anonymized_in_pool: val }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["sales", "admin", "leads"] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const createLeadMut = useMutation({
    mutationFn: () =>
      createTeamLeadApi({
        ...newLeadForm,
        website_url: newLeadForm.website_url.trim() || undefined,
        contact_name: newLeadForm.contact_name.trim() || undefined,
        contact_email: newLeadForm.contact_email.trim() || undefined,
        contact_phone: newLeadForm.contact_phone.trim() || undefined,
        pool_label: newLeadForm.pool_label.trim() || undefined,
        business_case: newLeadForm.business_case.trim() || undefined,
      }),
    onSuccess: async () => {
      setShowNewLeadModal(false);
      setNewLeadForm({
        org_name: "",
        org_type: "School / School Group",
        country: "United Arab Emirates",
        website_url: "",
        contact_name: "",
        contact_email: "",
        contact_phone: "",
        offering_ids: salesOfferings[0] ? [salesOfferings[0].id] : [],
        product_ids: [],
        estimated_value_aed: 35000,
        priority: "A",
        is_anonymized_in_pool: true,
        hide_contact_details: false,
        pool_label: "",
        business_case: "",
      });
      await qc.invalidateQueries({ queryKey: ["sales", "admin", "leads"] });
      toast.success("Lead added to Pool");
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

  const matchesCategory = (l: AdminLead) =>
    categoryFilter === "programs"
      ? l.offering_ids.length > 0
      : categoryFilter === "products"
        ? (l.product_ids?.length ?? 0) > 0
        : true;
  const pending = (pendingQuery.data ?? []).filter(matchesCategory);
  const allLeads = (leadsQuery.data?.items ?? []).filter(matchesCategory);
  const pool = allLeads.filter((l) => l.pool_status === "pool");
  const assigned = allLeads.filter((l) => l.pool_status === "assigned");
  const closed = allLeads.filter((l) => l.pool_status === "closed_won" || l.pool_status === "closed_lost");

  const renderLeadCard = (l: AdminLead, showAnonToggle: boolean) => {
    const hasPrograms = l.offering_ids.length > 0;
    const hasProducts = (l.product_ids?.length ?? 0) > 0;
    const openQuestionCount = (l.questions ?? []).filter((q) => q.status === "open").length;
    const activityCount = (l.activities ?? []).length;
    const hasChips =
      hasPrograms ||
      hasProducts ||
      openQuestionCount > 0 ||
      l.pool_status === "closed_won" ||
      l.pool_status === "closed_lost" ||
      l.is_anonymized_in_pool;

    return (
      <div key={l.id} className="flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => setInspectedLead(l)}
          className="w-full text-left rounded-[10px] border border-border bg-transparent hover:border-primary p-3.5 flex flex-col gap-2.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 w-full">
            <span className="font-mono text-xs font-bold text-foreground">
              {l.source}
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

          <div className="flex items-center justify-between text-xs pt-1 border-t border-border text-muted-foreground w-full">
            <span>{l.stage_label}</span>
            {activityCount > 0 && (
              <span className="inline-flex items-center gap-1 text-primary font-semibold tabular-nums">
                <MessageSquare size={11} /> {activityCount}
              </span>
            )}
          </div>

          {hasChips && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] w-full">
              {hasPrograms && (
                <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/70 bg-transparent font-bold text-primary">
                  Programs
                </span>
              )}
              {hasProducts && (
                <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-green-600/50 bg-transparent font-semibold text-green-700 dark:text-green-400">
                  Products
                </span>
              )}
              {openQuestionCount > 0 && (
                <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-amber-500/60 bg-transparent font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                  {openQuestionCount} Open Q
                </span>
              )}
              {l.pool_status === "closed_won" && (
                <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-green-600/50 bg-transparent font-semibold text-green-700 dark:text-green-400">
                  Won
                </span>
              )}
              {l.pool_status === "closed_lost" && (
                <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-rose-600/50 bg-transparent font-semibold text-rose-700 dark:text-rose-400">
                  Lost
                </span>
              )}
              {l.is_anonymized_in_pool && (
                <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent font-semibold text-muted-foreground">
                  Anonymized
                </span>
              )}
            </div>
          )}
        </button>

        {showAnonToggle && (
          <label className="inline-flex items-center gap-2 px-1 text-xs text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={l.is_anonymized_in_pool}
              onChange={(e) => toggleAnonMut.mutate({ leadId: l.id, val: e.target.checked })}
              className="accent-primary"
            />
            <span>Hide name in partner pool</span>
          </label>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {pending.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            <AlertCircle size={17} />
            <span>Pending Lead Review ({pending.length})</span>
          </h2>
          {pending.map((l) => (
              <div
                key={l.id}
                className="rounded-[10px] border border-border bg-card p-5 flex flex-col gap-4"
              >
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center flex-wrap gap-2">
                    <strong className="text-base">{l.org_name}</strong>
                    <SalesBadge tone="purple">Source: {l.source}</SalesBadge>
                    {l.submitted_by_name && (
                      <SalesBadge>Submitted by {l.submitted_by_name}</SalesBadge>
                    )}
                  </div>
                  <LeadCategoryBadges
                    offeringIds={l.offering_ids}
                    productIds={l.product_ids}
                    offMap={offMap}
                    prodMap={prodMap}
                  />
                </div>

                <div className="rounded-[10px] border border-border p-4 flex flex-col gap-1.5 text-sm">
                  <span className="text-xs font-bold uppercase text-muted-foreground mb-1">
                    Submission Details (Manual Review)
                  </span>
                  <div><strong>Segment:</strong> {l.org_type}</div>
                  <div><strong>Country:</strong> {l.country}</div>
                  <div><strong>Website:</strong> {l.website_url || "—"}</div>
                  <div><strong>Connection:</strong> {l.existing_connection || "—"}</div>
                  <div><strong>Business Case:</strong> {l.business_case || "—"}</div>
                </div>

                <div className="flex items-center justify-end flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={decideMut.isPending}
                    onClick={() => decideMut.mutate({ leadId: l.id, action: "reject" })}
                    className="h-9 px-3.5 rounded-[10px] border border-rose-300 dark:border-rose-800 bg-rose-100 dark:bg-rose-950/50 text-rose-800 dark:text-rose-400 text-xs font-semibold cursor-pointer"
                  >
                    Reject Lead
                  </button>
                  <button
                    type="button"
                    disabled={decideMut.isPending}
                    onClick={() =>
                      decideMut.mutate({
                        leadId: l.id,
                        action: "approve_to_pool",
                      })
                    }
                    className="h-9 px-3.5 rounded-[10px] border border-border bg-card text-xs font-semibold hover:bg-secondary cursor-pointer"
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
                    className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                  >
                    Approve &amp; Assign to Submitter
                  </button>
                </div>
              </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center flex-wrap gap-2.5">
          <div className="inline-flex rounded-[10px] border border-border bg-card p-1 gap-1">
            <button
              type="button"
              onClick={() => setViewMode("board")}
              className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-[10px] text-xs font-semibold cursor-pointer ${
                viewMode === "board" ? "bg-secondary text-foreground" : "text-muted-foreground"
              }`}
            >
              <Columns3 size={14} />
              <span>Board</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-[10px] text-xs font-semibold cursor-pointer ${
                viewMode === "table" ? "bg-secondary text-foreground" : "text-muted-foreground"
              }`}
            >
              <List size={14} />
              <span>Table</span>
            </button>
          </div>
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search leads"
            className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm w-56"
          />
          <div className="inline-flex rounded-[10px] border border-border bg-card p-1 gap-1">
            {(["all", "programs", "products"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`h-8 px-3 rounded-[10px] text-xs font-semibold capitalize cursor-pointer ${
                  categoryFilter === cat ? "bg-secondary text-foreground" : "text-muted-foreground"
                }`}
              >
                {cat === "all" ? "All" : cat}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowWebLeadsModal(true)}
            className="h-9 px-3.5 inline-flex items-center gap-2 rounded-[10px] border border-border bg-card text-xs font-semibold hover:bg-secondary cursor-pointer"
          >
            <Globe size={14} />
            <span>Website Leads</span>
          </button>
          <button
            type="button"
            onClick={() => setShowNewLeadModal(true)}
            className="h-9 px-4 inline-flex items-center gap-1.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
          >
            <Plus size={14} />
            <span>New Team Lead</span>
          </button>
        </div>
      </div>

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
                  <th className="text-left px-4 py-3 font-bold">Organization</th>
                  <th className="text-left px-4 py-3 font-bold">Source</th>
                  <th className="text-left px-4 py-3 font-bold">Offerings</th>
                  <th className="text-left px-4 py-3 font-bold">Status</th>
                  <th className="text-left px-4 py-3 font-bold">Stage</th>
                  <th className="text-left px-4 py-3 font-bold">Est. Value</th>
                </tr>
              </thead>
              <tbody>
                {allLeads.map((l) => (
                  <tr
                    key={l.id}
                    onClick={() => setInspectedLead(l)}
                    className="border-b border-border last:border-b-0 hover:bg-secondary/60 cursor-pointer"
                  >
                    <td className="px-4 py-3.5 font-semibold">{l.org_name}</td>
                    <td className="px-4 py-3.5">
                      <SalesBadge>{l.source}</SalesBadge>
                    </td>
                    <td className="px-4 py-3.5">
                      <LeadCategoryBadges
                        offeringIds={l.offering_ids}
                        productIds={l.product_ids}
                        offMap={offMap}
                        prodMap={prodMap}
                      />
                    </td>
                    <td className="px-4 py-3.5">
                      <SalesBadge tone={poolStatusTone(l.pool_status)}>
                        {l.pool_status.replace("_", " ")}
                      </SalesBadge>
                    </td>
                    <td className="px-4 py-3.5">{l.stage_label}</td>
                    <td className="px-4 py-3.5 tabular-nums">{formatAed(l.estimated_value_aed)}</td>
                  </tr>
                ))}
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
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {[
            { id: "pool", title: "Pool", items: pool, empty: "No leads in pool", showAnon: true },
            { id: "assigned", title: "Assigned", items: assigned, empty: "No assigned leads", showAnon: false },
            { id: "closed", title: "Closed", items: closed, empty: "No closed leads", showAnon: false },
          ].map((col) => (
            <div
              key={col.id}
              className="rounded-[10px] border border-border bg-card/60 p-3 flex flex-col gap-3 min-h-[320px]"
            >
              <div className="flex items-center justify-between px-1 pb-2 border-b border-border">
                <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                  {col.title}
                </h3>
                <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-[11px] font-bold text-muted-foreground tabular-nums">
                  {col.items.length}
                </span>
              </div>

              {col.items.length === 0 ? (
                <div className="flex-1 flex items-center justify-center py-10 text-xs text-muted-foreground">
                  {col.empty}
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {col.items.map((l) => renderLeadCard(l, col.showAnon))}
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
            className="w-full max-w-lg rounded-[10px] border border-border bg-card p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">New Team Lead</h3>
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
              <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
                <span>Organization Name</span>
                <input
                  required
                  value={newLeadForm.org_name}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, org_name: e.target.value })}
                  className="h-10 px-3 rounded-[10px] border border-border bg-background text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                <span>Segment</span>
                <select
                  value={newLeadForm.org_type}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, org_type: e.target.value })}
                  className="h-10 px-3 rounded-[10px] border border-border bg-background text-foreground"
                >
                  {leadSegments.map((seg) => (
                    <option key={seg} value={seg}>
                      {seg}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                <span>Country</span>
                <CountrySelect
                  required
                  value={newLeadForm.country}
                  onChange={(val) => setNewLeadForm({ ...newLeadForm, country: val })}
                  className="h-10 px-3 rounded-[10px] border border-border bg-background text-foreground"
                />
              </label>
              <div className="sm:col-span-2 flex flex-col gap-1.5">
                <span className="text-sm font-medium">Programs &amp; Products</span>
                <LeadOfferingsPicker
                  offerings={salesOfferings}
                  products={salesProducts}
                  selectedOfferingIds={newLeadForm.offering_ids}
                  selectedProductIds={newLeadForm.product_ids}
                  onChangeOfferings={(ids) =>
                    setNewLeadForm((f) => ({ ...f, offering_ids: ids }))
                  }
                  onChangeProducts={(ids) =>
                    setNewLeadForm((f) => ({ ...f, product_ids: ids }))
                  }
                />
              </div>
              <label className="flex flex-col gap-1 text-sm font-medium">
                <span>Estimated Value (AED)</span>
                <input
                  type="number"
                  min={0}
                  value={newLeadForm.estimated_value_aed}
                  onChange={(e) =>
                    setNewLeadForm({ ...newLeadForm, estimated_value_aed: Number(e.target.value) || 0 })
                  }
                  className="h-10 px-3 rounded-[10px] border border-border bg-background text-foreground tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                <span>Pool Label</span>
                <input
                  value={newLeadForm.pool_label}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, pool_label: e.target.value })}
                  placeholder="Anonymized target label"
                  className="h-10 px-3 rounded-[10px] border border-border bg-background text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
                <span>Website (Optional)</span>
                <input
                  value={newLeadForm.website_url}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, website_url: e.target.value })}
                  placeholder="https://..."
                  className="h-10 px-3 rounded-[10px] border border-border bg-background text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                <span>Contact Name</span>
                <input
                  value={newLeadForm.contact_name}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, contact_name: e.target.value })}
                  placeholder="Decision maker name"
                  className="h-10 px-3 rounded-[10px] border border-border bg-background text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                <span>Contact Email</span>
                <input
                  type="email"
                  value={newLeadForm.contact_email}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, contact_email: e.target.value })}
                  placeholder="name@org.com"
                  className="h-10 px-3 rounded-[10px] border border-border bg-background text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
                <span>Contact Phone</span>
                <input
                  value={newLeadForm.contact_phone}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, contact_phone: e.target.value })}
                  placeholder="+971..."
                  className="h-10 px-3 rounded-[10px] border border-border bg-background text-foreground tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
                <span>Description</span>
                <textarea
                  rows={3}
                  value={newLeadForm.business_case}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, business_case: e.target.value })}
                  placeholder="Context, institution notes, or fit details..."
                  className="p-3 rounded-[10px] border border-border bg-background text-foreground text-sm"
                />
              </label>
              <div className="flex flex-wrap items-center gap-5 sm:col-span-2">
                <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newLeadForm.is_anonymized_in_pool}
                    onChange={(e) =>
                      setNewLeadForm({ ...newLeadForm, is_anonymized_in_pool: e.target.checked })
                    }
                    className="accent-primary"
                  />
                  <span>Hide name in partner pool</span>
                </label>
                <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newLeadForm.hide_contact_details}
                    onChange={(e) =>
                      setNewLeadForm({ ...newLeadForm, hide_contact_details: e.target.checked })
                    }
                    className="accent-primary"
                  />
                  <span>Hide contact details</span>
                </label>
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewLeadModal(false)}
                  className="h-9 px-4 rounded-[10px] border border-border bg-card text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createLeadMut.isPending}
                  className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                >
                  Add to Pool
                </button>
              </div>
            </form>
          </div>
        </div>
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
                          {w.reference_code && <SalesBadge>{w.reference_code}</SalesBadge>}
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
                        <SalesBadge tone="green">Sent to Pool</SalesBadge>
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

      {inspectedLead && (
        <AssignmentDetailDrawer
          lead={inspectedLead}
          mode="admin"
          stages={config.stages}
          offerings={config.offerings}
          shopProducts={config.shop_products}
          rules={config.rules}
          timeLimits={config.time_limits}
          onClose={() => setInspectedLead(null)}
        />
      )}
    </div>
  );
}
