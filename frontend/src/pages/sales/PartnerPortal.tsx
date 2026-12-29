import { useEffect, useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { AlertCircle, Briefcase, Check, Clock, Download, Globe, Layers, MessageSquare, Plus, Wallet } from "lucide-react";
import {
  askPoolLeadQuestionApi,
  getPartnerMetaApi,
  getPartnerOverviewApi,
  listPartnerAssignmentsPagedApi,
  listPartnerCommissionsPagedApi,
  listPartnerResourcesApi,
  listPoolPagedApi,
  requestPoolAssignmentApi,
  submitPartnerLeadApi,
  type PoolLead,
} from "@/api/sales";
import { CountrySelect } from "@/components/ui/CountrySelect";
import { PaginationBar } from "@/components/ui/PaginationBar";
import { EmptyState, PageHeader, Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { DEFAULT_PAGE_SIZE } from "@/types/pagination";
import { getErrorMessage } from "@/lib/utils";
import { AssignmentDetailDrawer } from "./AssignmentDetailDrawer";
import {
  formatAed,
  formatShortDate,
  LeadCategoryBadges,
  LeadOfferingsPicker,
  SalesBadge,
} from "./common";

export type PartnerTabKey = "overview" | "pool" | "assignments" | "commissions" | "resources";

export default function PartnerPortal({ initialTab = "overview" }: { initialTab?: PartnerTabKey }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();

  const [tab, setTab] = useState<PartnerTabKey>(initialTab);
  useEffect(() => setTab(initialTab), [initialTab]);

  const [showSubmitForm, setShowSubmitForm] = useState(false);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | null>(null);

  // Pool pagination
  const [poolPage, setPoolPage] = useState(1);
  const [poolPageSize, setPoolPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [requestLead, setRequestLead] = useState<PoolLead | null>(null);
  const [reqTrackKey, setReqTrackKey] = useState("active_bd");
  const [reqNote, setReqNote] = useState("");
  const [questionLeadId, setQuestionLeadId] = useState<string | null>(null);
  const [questionDraft, setQuestionDraft] = useState("");

  // Assignments filters & pagination
  const [asgFilter, setAsgFilter] = useState<"all" | "ongoing" | "requested" | "closed">("all");
  const [asgPage, setAsgPage] = useState(1);
  const [asgPageSize, setAsgPageSize] = useState(DEFAULT_PAGE_SIZE);

  // Commissions pagination
  const [commPage, setCommPage] = useState(1);
  const [commPageSize, setCommPageSize] = useState(DEFAULT_PAGE_SIZE);

  // Lead Submit Form State
  const [leadForm, setLeadForm] = useState({
    org_name: "",
    org_type: "School / School Group",
    country: "UAE",
    website_url: "",
    lead_types: [] as Array<"programs" | "products" | "partnerships">,
    offering_ids: [] as string[],
    product_ids: [] as string[],
    track_key: "active_bd",
    existing_connection: "No existing relationship",
    business_case: "",
    estimated_value_aed: 25000,
    contact_name: "",
    contact_email: "",
    contact_phone: "",
  });

  const metaQuery = useQuery({
    queryKey: ["sales", "partner", "meta"],
    queryFn: getPartnerMetaApi,
  });

  const overviewQuery = useQuery({
    queryKey: ["sales", "partner", "overview"],
    queryFn: getPartnerOverviewApi,
  });

  const poolQuery = useQuery({
    queryKey: ["sales", "partner", "pool", poolPage, poolPageSize],
    queryFn: () =>
      listPoolPagedApi({
        page: poolPage,
        page_size: poolPageSize,
      }),
    placeholderData: keepPreviousData,
    enabled: tab === "pool",
  });

  const assignmentsQuery = useQuery({
    queryKey: ["sales", "partner", "assignments", asgFilter, asgPage, asgPageSize],
    queryFn: () =>
      listPartnerAssignmentsPagedApi({
        status: asgFilter === "all" ? undefined : asgFilter,
        page: asgPage,
        page_size: asgPageSize,
      }),
    placeholderData: keepPreviousData,
    enabled: tab === "assignments",
  });

  const commissionsQuery = useQuery({
    queryKey: ["sales", "partner", "commissions", commPage, commPageSize],
    queryFn: () => listPartnerCommissionsPagedApi({ page: commPage, page_size: commPageSize }),
    placeholderData: keepPreviousData,
    enabled: tab === "commissions",
  });

  const resourcesQuery = useQuery({
    queryKey: ["sales", "partner", "resources"],
    queryFn: () => listPartnerResourcesApi(),
    enabled: tab === "resources",
  });

  const requestPoolMut = useMutation({
    mutationFn: () =>
      requestPoolAssignmentApi(requestLead!.id, {
        track_key: reqTrackKey,
        request_note: reqNote || undefined,
      }),
    onSuccess: async () => {
      setRequestLead(null);
      setReqNote("");
      await qc.invalidateQueries({ queryKey: ["sales", "partner"] });
      toast.success("Assignment request submitted (email + notification sent)");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const submitLeadMut = useMutation({
    mutationFn: () => submitPartnerLeadApi(leadForm),
    onSuccess: async (res) => {
      setShowSubmitForm(false);
      setLeadForm({
        org_name: "",
        org_type: "School / School Group",
        country: "UAE",
        website_url: "",
        lead_types: [],
        offering_ids: metaQuery.data?.offerings[0] ? [metaQuery.data.offerings[0].id] : [],
        product_ids: [],
        track_key: "active_bd",
        existing_connection: "No existing relationship",
        business_case: "",
        estimated_value_aed: 25000,
        contact_name: "",
        contact_email: "",
        contact_phone: "",
      });
      await qc.invalidateQueries({ queryKey: ["sales", "partner"] });
      toast.success(res.message || "Lead submitted for team review (no email sent)");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const askQuestionMut = useMutation({
    mutationFn: ({ leadId, question }: { leadId: string; question: string }) =>
      askPoolLeadQuestionApi(leadId, question),
    onSuccess: async () => {
      setQuestionDraft("");
      await qc.invalidateQueries({ queryKey: ["sales", "partner", "pool"] });
      toast.success("Question sent to SpacePoint team");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (metaQuery.isLoading || overviewQuery.isLoading || !metaQuery.data || !overviewQuery.data) {
    return <Spinner />;
  }

  const meta = metaQuery.data;
  const overview = overviewQuery.data;
  const leadSegments =
    meta.rules.lead_segments && meta.rules.lead_segments.length > 0
      ? meta.rules.lead_segments
      : [
          "School / School Group",
          "University",
          "Government",
          "Corporate",
          "Potential Franchise Partner",
        ];
  const offMap = new Map(meta.offerings.map((o) => [o.id, o]));
  const prodMap = new Map((meta.shop_products ?? []).map((p) => [p.id, p]));
  const atCap = overview.active_assignments >= overview.effective_cap;
  const canSubmitOrClaim = overview.can_claim_or_submit !== false;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Partner Portal"
        action={
          <div className="flex items-center gap-2.5 flex-wrap">
            <SalesBadge tone={atCap ? "rose" : "purple"}>
              {overview.active_assignments} / {overview.effective_cap} Active Cap
            </SalesBadge>
            <button
              type="button"
              disabled={!canSubmitOrClaim}
              onClick={() => {
                setTab("assignments");
                setShowSubmitForm(true);
                if (leadForm.offering_ids.length === 0 && meta.offerings[0]) {
                  setLeadForm((f) => ({ ...f, offering_ids: [meta.offerings[0].id] }));
                }
                navigate({ to: "/partners/assignments" });
              }}
              className="h-10 px-4 inline-flex items-center gap-2 rounded-[10px] bg-primary text-primary-foreground text-sm font-semibold cursor-pointer disabled:opacity-45"
            >
              <Plus size={15} />
              <span>Submit Lead</span>
            </button>
          </div>
        }
      />

      {!canSubmitOrClaim && (
        <div className="rounded-[10px] border border-rose-300 dark:border-rose-800 bg-rose-100/70 dark:bg-rose-950/40 px-4 py-3 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2.5 text-sm text-rose-900 dark:text-rose-200">
            <AlertCircle size={17} className="shrink-0" />
            <span>
              {overview.gate_reason ||
                "Please complete your legal details and sign your Independent Contractor Agreement to activate your account"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate({ to: "/partners/documents" })}
            className="h-9 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
          >
            Review &amp; Sign Agreement
          </button>
        </div>
      )}

      {tab === "overview" && (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-[10px] border border-border bg-card p-5 flex flex-col gap-2">
              <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                <Briefcase size={14} />
                <span>Active Assignments</span>
              </span>
              <span className="font-display text-2xl font-extrabold tabular-nums">
                {overview.active_assignments} / {overview.effective_cap}
              </span>
            </div>
            <div className="rounded-[10px] border border-border bg-card p-5 flex flex-col gap-2">
              <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                <Clock size={14} />
                <span>Pending Requests</span>
              </span>
              <span className="font-display text-2xl font-extrabold tabular-nums">
                {overview.pending_requests}
              </span>
            </div>
            <div className="rounded-[10px] border border-border bg-card p-5 flex flex-col gap-2">
              <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                <Check size={14} />
                <span>Deals Won</span>
              </span>
              <span className="font-display text-2xl font-extrabold tabular-nums">
                {overview.deals_won}
              </span>
            </div>
            <div className="rounded-[10px] border border-border bg-card p-5 flex flex-col gap-2">
              <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                <Wallet size={14} />
                <span>Collected Commissions</span>
              </span>
              <span className="font-display text-2xl font-extrabold tabular-nums">
                {formatAed(overview.collected_commissions_aed)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="flex flex-col gap-3">
              <h2 className="font-display text-lg font-bold flex items-center gap-2">
                <AlertCircle size={17} />
                <span>Action Needed</span>
              </h2>
              {overview.action_needed.length === 0 ? (
                <div className="rounded-[10px] border border-border bg-card">
                  <EmptyState title="No urgent SLA alerts" />
                </div>
              ) : (
                overview.action_needed.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => setSelectedAssignmentId(row.id)}
                    className="rounded-[10px] border border-border bg-card p-4 text-left hover:border-primary cursor-pointer flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <strong>{row.display_org_name}</strong>
                      <div className="flex flex-wrap gap-1.5">
                        {row.sla_badges.map((b, i) => (
                          <SalesBadge key={i} tone={b.tone}>
                            {b.label}
                          </SalesBadge>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock size={13} />
                        <span>{row.days_remaining ?? 0}d left</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Layers size={13} />
                        <span>{row.stage_label}</span>
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>

            <div className="flex flex-col gap-3">
              <h2 className="font-display text-lg font-bold flex items-center gap-2">
                <Briefcase size={17} />
                <span>Ongoing Assignments</span>
              </h2>
              {overview.ongoing.length === 0 ? (
                <div className="rounded-[10px] border border-border bg-card">
                  <EmptyState title="No ongoing assignments" />
                </div>
              ) : (
                overview.ongoing.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => setSelectedAssignmentId(row.id)}
                    className="rounded-[10px] border border-border bg-card p-4 text-left hover:border-primary cursor-pointer flex flex-col gap-2.5"
                  >
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <strong className="text-base">{row.display_org_name}</strong>
                      <div className="flex flex-wrap gap-1.5">
                        {row.sla_badges.map((b, i) => (
                          <SalesBadge key={i} tone={b.tone}>
                            {b.label}
                          </SalesBadge>
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {row.offering_ids.map((oid) => {
                        const o = offMap.get(oid);
                        return o ? <SalesBadge key={oid}>{o.title}</SalesBadge> : null;
                      })}
                    </div>
                    <div className="flex items-center flex-wrap gap-3 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Layers size={13} />
                        <span>{row.stage_label}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock size={13} />
                        <span>{row.days_remaining ?? 0}d left</span>
                      </span>
                      <SalesBadge tone="purple">{row.track_label}</SalesBadge>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "pool" && (
        <div className="flex flex-col gap-4">

          {poolQuery.isLoading ? (
            <Spinner />
          ) : (poolQuery.data?.items.length ?? 0) === 0 ? (
            <div className="rounded-[10px] border border-border bg-card">
              <EmptyState title="No pool opportunities match these filters" />
            </div>
          ) : (
            <>
              <div className="rounded-[10px] border border-border bg-card overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-secondary border-b border-border text-xs uppercase text-muted-foreground">
                      <th className="text-left px-4 py-3 font-bold">Target</th>
                      <th className="text-left px-4 py-3 font-bold">Segment</th>
                      <th className="text-left px-4 py-3 font-bold">Country</th>
                      <th className="text-left px-4 py-3 font-bold">Offerings</th>
                      <th className="text-left px-4 py-3 font-bold">Stage</th>
                      <th className="text-left px-4 py-3 font-bold">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {poolQuery.data!.items.map((row) => (
                      <tr key={row.id} className="border-b border-border last:border-b-0">
                        <td className="px-4 py-3.5">
                          <div className="font-semibold">{row.display_label}</div>
                          <div className="text-xs text-muted-foreground mt-0.5">
                            Source: {row.source}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">{row.org_type}</td>
                        <td className="px-4 py-3.5">{row.country}</td>
                        <td className="px-4 py-3.5">
                          <LeadCategoryBadges
                            offeringIds={row.offering_ids}
                            productIds={row.product_ids}
                            offMap={offMap}
                            prodMap={prodMap}
                          />
                        </td>
                        <td className="px-4 py-3.5 text-xs">
                          <span className={row.stage_key !== "target_id" ? "text-primary font-semibold" : "text-muted-foreground"}>
                            {row.stage_label}
                          </span>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => {
                                setQuestionLeadId(row.id);
                                setQuestionDraft("");
                              }}
                              className="h-8 px-2.5 rounded-[10px] border border-border bg-transparent hover:border-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <MessageSquare size={12} />
                              <span>
                                {(row.questions?.length ?? 0) > 0
                                  ? `Q&A (${row.questions!.length})`
                                  : "Ask"}
                              </span>
                            </button>
                            {row.already_requested ? (
                              <span className="text-xs font-semibold text-primary">Requested</span>
                            ) : (
                              <button
                                type="button"
                                disabled={atCap || !canSubmitOrClaim}
                                onClick={() => {
                                  setRequestLead(row);
                                  setReqTrackKey(meta.rules.tracks[1]?.key ?? "active_bd");
                              }}
                              className="h-8 px-3 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer disabled:opacity-45"
                              >
                                Request Assignment
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                page={poolPage}
                pageSize={poolPageSize}
                total={poolQuery.data!.total}
                totalPages={poolQuery.data!.total_pages}
                onPageChange={setPoolPage}
                onPageSizeChange={setPoolPageSize}
                isFetching={poolQuery.isFetching}
              />
            </>
          )}
        </div>
      )}

      {tab === "assignments" && (
        showSubmitForm ? (
          <div className="flex flex-col gap-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-xl font-bold">Submit New Lead</h2>
              <button
                type="button"
                onClick={() => setShowSubmitForm(false)}
                className="h-9 px-3.5 rounded-[10px] border border-border bg-card text-xs font-semibold cursor-pointer"
              >
                Back to Assignments
              </button>
            </div>

            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                submitLeadMut.mutate();
              }}
              className="grid grid-cols-1 sm:grid-cols-2 gap-4"
            >
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Institution Name</span>
                <input
                  required
                  value={leadForm.org_name}
                  onChange={(e) => setLeadForm({ ...leadForm, org_name: e.target.value })}
                  className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Organization Type</span>
                <select
                  value={leadForm.org_type}
                  onChange={(e) => setLeadForm({ ...leadForm, org_type: e.target.value })}
                  className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground"
                >
                  {leadSegments.map((seg) => (
                    <option key={seg} value={seg}>
                      {seg}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Country</span>
                <CountrySelect
                  required
                  value={leadForm.country}
                  onChange={(val) => setLeadForm({ ...leadForm, country: val })}
                  className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Website</span>
                <input
                  type="url"
                  value={leadForm.website_url}
                  onChange={(e) => setLeadForm({ ...leadForm, website_url: e.target.value })}
                  placeholder="https://..."
                  className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground"
                />
              </label>

              <div className="sm:col-span-2 flex flex-col gap-2">
                <span className="text-sm font-medium">Lead Type</span>
                <LeadOfferingsPicker
                  offerings={meta.offerings}
                  products={meta.shop_products ?? []}
                  selectedLeadTypes={leadForm.lead_types}
                  selectedOfferingIds={leadForm.offering_ids}
                  selectedProductIds={leadForm.product_ids}
                  onChangeLeadTypes={(types) => setLeadForm((f) => ({ ...f, lead_types: types }))}
                  onChangeOfferings={(ids) => setLeadForm((f) => ({ ...f, offering_ids: ids }))}
                  onChangeProducts={(ids) => setLeadForm((f) => ({ ...f, product_ids: ids }))}
                />
              </div>

              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Contribution Track</span>
                <select
                  value={leadForm.track_key}
                  onChange={(e) => setLeadForm({ ...leadForm, track_key: e.target.value })}
                  className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground"
                >
                  {meta.rules.tracks.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Existing Connection</span>
                <select
                  value={leadForm.existing_connection}
                  onChange={(e) => setLeadForm({ ...leadForm, existing_connection: e.target.value })}
                  className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground"
                >
                  <option>No existing relationship</option>
                  <option>I know a relevant contact</option>
                  <option>I have already discussed the opportunity</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Contact Name (Optional)</span>
                <input
                  value={leadForm.contact_name}
                  onChange={(e) => setLeadForm({ ...leadForm, contact_name: e.target.value })}
                  className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Contact Email (Optional)</span>
                <input
                  type="email"
                  value={leadForm.contact_email}
                  onChange={(e) => setLeadForm({ ...leadForm, contact_email: e.target.value })}
                  className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Contact Phone (Optional)</span>
                <input
                  value={leadForm.contact_phone}
                  onChange={(e) => setLeadForm({ ...leadForm, contact_phone: e.target.value })}
                  className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Estimated Value (AED)</span>
                <input
                  type="number"
                  min={0}
                  value={leadForm.estimated_value_aed}
                  onChange={(e) =>
                    setLeadForm({ ...leadForm, estimated_value_aed: Number(e.target.value) || 0 })
                  }
                  className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">
                <span>Business Case (2 to 4 sentences)</span>
                <textarea
                  required
                  rows={3}
                  value={leadForm.business_case}
                  onChange={(e) => setLeadForm({ ...leadForm, business_case: e.target.value })}
                  className="p-3 rounded-[10px] border border-border bg-card text-foreground"
                />
              </label>
              <div className="sm:col-span-2 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowSubmitForm(false)}
                  className="h-10 px-4 rounded-[10px] border border-border bg-card text-sm font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitLeadMut.isPending}
                  className="h-10 px-5 rounded-[10px] bg-primary text-primary-foreground text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  Submit Lead
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="inline-flex rounded-[10px] border border-border bg-card p-1 gap-1">
                {(["all", "ongoing", "requested", "closed"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => {
                      setAsgFilter(f);
                      setAsgPage(1);
                    }}
                    className={`h-8 px-3 rounded-[10px] text-xs font-semibold cursor-pointer ${
                      asgFilter === f ? "bg-secondary text-foreground" : "text-muted-foreground"
                    }`}
                  >
                    {f.charAt(0).toUpperCase() + f.slice(1)}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowSubmitForm(true);
                  if (leadForm.offering_ids.length === 0 && meta.offerings[0]) {
                    setLeadForm((f) => ({ ...f, offering_ids: [meta.offerings[0].id] }));
                  }
                }}
                className="h-9 px-4 inline-flex items-center gap-1.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
              >
                <Plus size={14} />
                <span>Submit Lead</span>
              </button>
            </div>

            {assignmentsQuery.isLoading ? (
              <Spinner />
            ) : (assignmentsQuery.data?.items.length ?? 0) === 0 ? (
              <div className="rounded-[10px] border border-border bg-card">
                <EmptyState title="No assignments found" />
              </div>
            ) : (
              <>
                <div className="rounded-[10px] border border-border bg-card overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-secondary border-b border-border text-xs uppercase text-muted-foreground">
                        <th className="text-left px-4 py-3 font-bold">Institution</th>
                        <th className="text-left px-4 py-3 font-bold">Offerings</th>
                        <th className="text-left px-4 py-3 font-bold">Track</th>
                        <th className="text-left px-4 py-3 font-bold">Stage</th>
                        <th className="text-left px-4 py-3 font-bold">Limit to Close</th>
                        <th className="text-left px-4 py-3 font-bold">State</th>
                      </tr>
                    </thead>
                    <tbody>
                      {assignmentsQuery.data!.items.map((row) => (
                        <tr
                          key={row.id}
                          onClick={() => setSelectedAssignmentId(row.id)}
                          className="border-b border-border last:border-b-0 hover:bg-secondary/60 cursor-pointer"
                        >
                          <td className="px-4 py-3.5">
                            <div className="font-semibold">{row.display_org_name}</div>
                            <div className="inline-flex items-center gap-1 text-xs text-muted-foreground mt-1">
                              <Globe size={12} />
                              <span>{row.country}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex flex-wrap gap-1.5">
                              {row.offering_ids.map((oid) => {
                                const o = offMap.get(oid);
                                return o ? <SalesBadge key={oid}>{o.title}</SalesBadge> : null;
                              })}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-xs">
                            <span className="text-primary font-semibold">
                              {row.track_label} ({row.commission_rate_pct}%)
                            </span>
                          </td>
                          <td className="px-4 py-3.5">{row.stage_label}</td>
                          <td className="px-4 py-3.5 tabular-nums">
                            {row.status === "ongoing" && row.days_remaining != null
                              ? `${row.days_remaining}d left`
                              : "—"}
                          </td>
                          <td className="px-4 py-3.5 text-xs">
                            <div className="flex flex-wrap gap-2">
                              {row.status === "ongoing" ? (
                                row.sla_badges.map((b, i) => (
                                  <span
                                    key={i}
                                    className={
                                      b.tone === "rose"
                                        ? "text-rose-600 dark:text-rose-400 font-semibold"
                                        : b.tone === "green"
                                          ? "text-green-600 dark:text-green-400 font-semibold"
                                          : "text-muted-foreground font-medium"
                                    }
                                  >
                                    {b.label}
                                  </span>
                                ))
                              ) : row.status === "requested" ? (
                                <span className="text-primary font-semibold">Requested</span>
                              ) : (
                                <span
                                  className={
                                    row.close_outcome === "won"
                                      ? "text-green-600 dark:text-green-400 font-semibold"
                                      : row.close_outcome === "lost" || row.close_outcome === "rejected"
                                        ? "text-rose-600 dark:text-rose-400 font-semibold"
                                        : "text-muted-foreground font-medium"
                                  }
                                >
                                  Closed ({row.close_outcome || "done"})
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationBar
                  page={asgPage}
                  pageSize={asgPageSize}
                  total={assignmentsQuery.data!.total}
                  totalPages={assignmentsQuery.data!.total_pages}
                  onPageChange={setAsgPage}
                  onPageSizeChange={setAsgPageSize}
                  isFetching={assignmentsQuery.isFetching}
                />
              </>
            )}
          </div>
        )
      )}

      {tab === "commissions" && (
        <div className="flex flex-col gap-4">
          {commissionsQuery.isLoading ? (
            <Spinner />
          ) : (commissionsQuery.data?.items.length ?? 0) === 0 ? (
            <div className="rounded-[10px] border border-border bg-card">
              <EmptyState title="No commissions recorded yet" />
            </div>
          ) : (
            <>
              <div className="rounded-[10px] border border-border bg-card overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-secondary border-b border-border text-xs uppercase text-muted-foreground">
                      <th className="text-left px-4 py-3 font-bold">Deal</th>
                      <th className="text-left px-4 py-3 font-bold">Receipt</th>
                      <th className="text-left px-4 py-3 font-bold">Collected (ex. VAT)</th>
                      <th className="text-left px-4 py-3 font-bold">Rate</th>
                      <th className="text-left px-4 py-3 font-bold">Commission</th>
                      <th className="text-left px-4 py-3 font-bold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {commissionsQuery.data!.items.map((c) => (
                      <tr key={c.id} className="border-b border-border last:border-b-0">
                        <td className="px-4 py-3.5 font-semibold">{c.org_name}</td>
                        <td className="px-4 py-3.5 tabular-nums">{c.receipt_number}</td>
                        <td className="px-4 py-3.5 tabular-nums">
                          {formatAed(c.eligible_collected_aed)}
                        </td>
                        <td className="px-4 py-3.5 tabular-nums">{c.rate_pct}%</td>
                        <td className="px-4 py-3.5 font-bold tabular-nums">
                          {formatAed(c.commission_aed)}
                        </td>
                        <td className="px-4 py-3.5">
                          <SalesBadge
                            tone={
                              c.status === "paid"
                                ? "green"
                                : c.status === "approved"
                                  ? "purple"
                                  : c.status === "voided"
                                    ? "rose"
                                    : "neutral"
                            }
                          >
                            {c.status.replace("_", " ")}
                          </SalesBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                page={commPage}
                pageSize={commPageSize}
                total={commissionsQuery.data!.total}
                totalPages={commissionsQuery.data!.total_pages}
                onPageChange={setCommPage}
                onPageSizeChange={setCommPageSize}
                isFetching={commissionsQuery.isFetching}
              />
            </>
          )}
        </div>
      )}

      {tab === "resources" && (
        <div className="flex flex-col gap-6">
          <div>
            <h2 className="font-display text-lg font-bold mb-3">Program Offerings</h2>
            <div className="rounded-[10px] border border-border bg-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-secondary border-b border-border text-xs uppercase text-muted-foreground">
                    <th className="text-left px-4 py-3 font-bold">Program</th>
                    <th className="text-left px-4 py-3 font-bold">Duration</th>
                    <th className="text-left px-4 py-3 font-bold">Pricing Basis</th>
                    <th className="text-left px-4 py-3 font-bold">Base Price</th>
                    <th className="text-left px-4 py-3 font-bold">Default Commission</th>
                  </tr>
                </thead>
                <tbody>
                  {meta.offerings.map((o) => (
                    <tr key={o.id} className="border-b border-border last:border-b-0">
                      <td className="px-4 py-3.5">
                        <div className="font-semibold">{o.title}</div>
                        {o.tagline && (
                          <div className="text-xs text-muted-foreground">{o.tagline}</div>
                        )}
                      </td>
                      <td className="px-4 py-3.5">{o.duration || "—"}</td>
                      <td className="px-4 py-3.5">{o.basis}</td>
                      <td className="px-4 py-3.5 tabular-nums">{formatAed(o.price_aed)}</td>
                      <td className="px-4 py-3.5 tabular-nums">
                        {meta.rules.default_commission_rate_pct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {resourcesQuery.isLoading ? (
            <Spinner />
          ) : (
            <div>
              <h2 className="font-display text-lg font-bold mb-3">Sales Materials</h2>
              <div className="rounded-[10px] border border-border bg-card overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-secondary border-b border-border text-xs uppercase text-muted-foreground">
                      <th className="text-left px-4 py-3 font-bold">Title</th>
                      <th className="text-left px-4 py-3 font-bold">Category</th>
                      <th className="text-left px-4 py-3 font-bold">Format</th>
                      <th className="text-left px-4 py-3 font-bold">Updated</th>
                      <th className="text-left px-4 py-3 font-bold">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(resourcesQuery.data || [])
                      .filter((r) => r.kind === "material")
                      .map((m) => (
                        <tr key={m.id} className="border-b border-border last:border-b-0">
                          <td className="px-4 py-3.5 font-semibold">{m.title}</td>
                          <td className="px-4 py-3.5">
                            <SalesBadge tone="purple">{m.category || "Material"}</SalesBadge>
                          </td>
                          <td className="px-4 py-3.5">{m.format_label || "PDF"}</td>
                          <td className="px-4 py-3.5 tabular-nums">
                            {formatShortDate(m.updated_at)}
                          </td>
                          <td className="px-4 py-3.5">
                            {m.download_url || m.external_url ? (
                              <a
                                href={m.download_url || m.external_url || "#"}
                                target="_blank"
                                rel="noreferrer"
                                className="h-8 px-3 inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-card text-xs font-semibold hover:bg-secondary"
                              >
                                <Download size={13} />
                                <span>Download</span>
                              </a>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {questionLeadId && (() => {
        const qLead = poolQuery.data?.items.find((x) => x.id === questionLeadId);
        if (!qLead) return null;
        const qList = qLead.questions ?? [];
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
            onClick={() => setQuestionLeadId(null)}
          >
            <div
              className="w-full max-w-lg rounded-[10px] border border-border bg-card p-6 flex flex-col gap-4 max-h-[85vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-display text-lg font-bold">Lead Questions</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {qLead.display_label} — {qLead.org_type} ({qLead.country})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setQuestionLeadId(null)}
                  className="h-8 px-2.5 rounded-[10px] border border-border text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>

              <div className="flex flex-col gap-2.5">
                {qList.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Ask the SpacePoint team for more context before requesting this lead.
                  </p>
                ) : (
                  qList.map((q) => (
                    <div
                      key={q.id}
                      className="rounded-[10px] border border-border bg-background p-3.5 flex flex-col gap-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">Your Question</span>
                        <SalesBadge tone={q.status === "answered" ? "green" : "purple"}>
                          {q.status === "answered" ? "Answered" : "Awaiting Reply"}
                        </SalesBadge>
                      </div>
                      <p className="text-sm text-foreground">{q.question}</p>
                      {q.answer && (
                        <div className="rounded-[10px] border border-primary/30 bg-primary/5 p-2.5 flex flex-col gap-1">
                          <span className="text-[11px] font-semibold text-primary">
                            {q.answered_by || "SpacePoint Team"}
                          </span>
                          <p className="text-xs text-foreground">{q.answer}</p>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <form
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  if (!questionDraft.trim()) return;
                  askQuestionMut.mutate({ leadId: qLead.id, question: questionDraft.trim() });
                }}
                className="flex flex-col gap-2.5 border-t border-border pt-3"
              >
                <textarea
                  required
                  rows={3}
                  value={questionDraft}
                  onChange={(e) => setQuestionDraft(e.target.value)}
                  placeholder="What would you like to know about this lead?"
                  className="p-3 rounded-[10px] border border-border bg-background text-sm text-foreground"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={askQuestionMut.isPending || !questionDraft.trim()}
                    className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {askQuestionMut.isPending ? "Sending..." : "Send Question"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {requestLead && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setRequestLead(null)}
        >
          <div
            className="w-full max-w-md rounded-[10px] border border-border bg-card p-6 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-lg font-bold">Request Assignment</h3>
            <div className="text-sm font-semibold">{requestLead.display_label}</div>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span>Contribution Track</span>
              <select
                value={reqTrackKey}
                onChange={(e) => setReqTrackKey(e.target.value)}
                className="h-10 px-3 rounded-[10px] border border-border bg-background text-foreground"
              >
                {meta.rules.tracks.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span>Approach Note</span>
              <textarea
                rows={3}
                value={reqNote}
                onChange={(e) => setReqNote(e.target.value)}
                placeholder="Summarize your existing relationship or planned approach"
                className="p-3 rounded-[10px] border border-border bg-background text-foreground"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRequestLead(null)}
                className="h-9 px-4 rounded-[10px] border border-border bg-card text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={requestPoolMut.isPending}
                onClick={() => requestPoolMut.mutate()}
                className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
              >
                Submit Request
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedAssignmentId && (
        <AssignmentDetailDrawer
          assignmentId={selectedAssignmentId}
          mode="partner"
          stages={meta.stages}
          offerings={meta.offerings}
          shopProducts={meta.shop_products}
          rules={meta.rules}
          timeLimits={meta.time_limits}
          onClose={() => setSelectedAssignmentId(null)}
        />
      )}
    </div>
  );
}
