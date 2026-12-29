import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import {
  createSalesStageApi,
  deleteSalesResourceApi,
  deleteSalesStageApi,
  updateOfferingSalesConfigApi,
  updateSalesDocumentRequirementsApi,
  updateSalesRulesApi,
  updateSalesStageApi,
  updateSalesTimeLimitsApi,
  updateShopProductSalesConfigApi,
  uploadSalesMaterialApi,
  type BdDocumentRequirementConfig,
  type SalesFullConfig,
  type SalesRulesConfig,
} from "@/api/sales";
import { SubNavTabs } from "@/components/ui/SubNavTabs";
import { useToast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/utils";
import { formatAed, SalesBadge } from "./common";

export function TeamConfigTab({ config }: { config: SalesFullConfig }) {
  const toast = useToast();
  const qc = useQueryClient();

  const [subTab, setSubTab] = useState<"time_limits" | "rules_stages" | "documents" | "content">(
    "time_limits",
  );
  const [tl, setTl] = useState(config.time_limits);
  const [rules, setRules] = useState<SalesRulesConfig>(config.rules);
  const [newSegment, setNewSegment] = useState("");
  const [newLabelPreset, setNewLabelPreset] = useState("");
  const [docReqs, setDocReqs] = useState<BdDocumentRequirementConfig[]>(
    config.document_requirements ?? [],
  );

  const [newStageLabel, setNewStageLabel] = useState("");
  const [newStagePartnerCanSet, setNewStagePartnerCanSet] = useState(true);
  const [newStageTerminal, setNewStageTerminal] = useState(false);
  const [newStagePlaybook, setNewStagePlaybook] = useState("");
  const [newStageExit, setNewStageExit] = useState("");

  const [showAddMat, setShowAddMat] = useState(false);
  const [matTitle, setMatTitle] = useState("");
  const [matCat, setMatCat] = useState("Pitch Deck");
  const [matFormat, setMatFormat] = useState("PDF");
  const [matUrl, setMatUrl] = useState("");
  const [matFile, setMatFile] = useState<File | null>(null);

  const sortedStages = [...config.stages].sort((a, b) => a.sort_order - b.sort_order);

  const refreshConfig = async () => {
    await qc.invalidateQueries({ queryKey: ["sales"] });
  };

  const saveTimeMut = useMutation({
    mutationFn: () => updateSalesTimeLimitsApi(tl),
    onSuccess: async () => {
      await refreshConfig();
      toast.success("Time limits saved");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const saveRulesMut = useMutation({
    mutationFn: (nextRules: SalesRulesConfig) => updateSalesRulesApi(nextRules),
    onSuccess: async () => {
      await refreshConfig();
      toast.success("Rules saved");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const createStageMut = useMutation({
    mutationFn: () => {
      const cleanLabel = newStageLabel.trim();
      const key =
        cleanLabel
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "")
          .slice(0, 48) || `stage_${Date.now()}`;
      return createSalesStageApi({
        key,
        label: cleanLabel,
        sort_order: sortedStages.length + 1,
        partner_can_set: newStagePartnerCanSet,
        is_terminal: newStageTerminal,
        is_active: true,
        playbook_hint: newStagePlaybook.trim() || undefined,
        exit_criteria: newStageExit.trim() || undefined,
      });
    },
    onSuccess: async () => {
      setNewStageLabel("");
      setNewStagePartnerCanSet(true);
      setNewStageTerminal(false);
      setNewStagePlaybook("");
      setNewStageExit("");
      await refreshConfig();
      toast.success("Stage added");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const stageMut = useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string;
      body: {
        label?: string;
        sort_order?: number;
        partner_can_set?: boolean;
        is_terminal?: boolean;
        is_active?: boolean;
        playbook_hint?: string;
        exit_criteria?: string;
      };
    }) => updateSalesStageApi(id, body),
    onSuccess: async () => {
      await refreshConfig();
      toast.success("Stage updated");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const reorderStageMut = useMutation({
    mutationFn: async ({ idx, dir }: { idx: number; dir: -1 | 1 }) => {
      const target = idx + dir;
      if (target < 0 || target >= sortedStages.length) return;
      const a = sortedStages[idx];
      const b = sortedStages[target];
      await Promise.all([
        updateSalesStageApi(a.id, { sort_order: b.sort_order }),
        updateSalesStageApi(b.id, { sort_order: a.sort_order }),
      ]);
    },
    onSuccess: async () => {
      await refreshConfig();
      toast.success("Stage order updated");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const deleteStageMut = useMutation({
    mutationFn: deleteSalesStageApi,
    onSuccess: async () => {
      await refreshConfig();
      toast.success("Stage removed");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const offeringMut = useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string;
      body: { show_in_sales?: boolean };
    }) => updateOfferingSalesConfigApi(id, body),
    onSuccess: async () => {
      await refreshConfig();
      toast.success("Offering visibility updated");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const shopProductMut = useMutation({
    mutationFn: ({ id, show_in_sales }: { id: string; show_in_sales: boolean }) =>
      updateShopProductSalesConfigApi(id, { show_in_sales }),
    onSuccess: async () => {
      await refreshConfig();
      toast.success("Product visibility updated");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const createMaterialMut = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append("title", matTitle.trim());
      fd.append("category", matCat.trim());
      fd.append("format_label", matFormat.trim());
      if (matUrl.trim()) fd.append("external_url", matUrl.trim());
      if (matFile) fd.append("file", matFile);
      return uploadSalesMaterialApi(fd);
    },
    onSuccess: async () => {
      setShowAddMat(false);
      setMatTitle("");
      setMatUrl("");
      setMatFile(null);
      await refreshConfig();
      toast.success("Material uploaded");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const deleteResMut = useMutation({
    mutationFn: deleteSalesResourceApi,
    onSuccess: async () => {
      await refreshConfig();
      toast.success("Material removed");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const saveDocsMut = useMutation({
    mutationFn: () => updateSalesDocumentRequirementsApi(docReqs),
    onSuccess: async () => {
      await refreshConfig();
      await qc.invalidateQueries({ queryKey: ["my-contractor-agreement"] });
      toast.success("Document requirements saved");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <div className="flex flex-col gap-6">
      <SubNavTabs
        tabs={[
          { key: "time_limits", label: "Time Limits" },
          { key: "rules_stages", label: "Rules & Stages" },
          { key: "documents", label: "Documents" },
          { key: "content", label: "Offerings & Materials" },
        ]}
        active={subTab}
        onChange={setSubTab}
      />

      {subTab === "documents" && (
        <div className="rounded-[10px] border border-border bg-card p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h3 className="text-sm font-semibold">Partner Compliance Document Rules</h3>
              <p className="text-xs text-muted-foreground">
                Add, remove, or configure partner documents as required, optional, or hidden, and target all partners, UAE-based residents only, or international partners only. Partners must upload all applicable required documents before signing their agreement.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setDocReqs([
                  ...docReqs,
                  {
                    key: `custom_${Date.now()}`,
                    doc_type: "",
                    label: "",
                    requirement: "required",
                    schedule: "A",
                    audience: "all",
                  },
                ])
              }
              className="h-9 px-3.5 rounded-[10px] border border-border bg-background hover:border-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Plus size={14} />
              <span>Add Document</span>
            </button>
          </div>

          <div className="flex flex-col gap-3">
            {docReqs.map((doc, idx) => (
              <div
                key={doc.key}
                className="rounded-[10px] border border-border bg-background p-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
              >
                <label className="md:col-span-3 flex flex-col gap-1 text-xs font-semibold">
                  <span>Document Name</span>
                  <input
                    value={doc.doc_type}
                    placeholder="e.g. Bank Letter"
                    onChange={(e) => {
                      const next = [...docReqs];
                      next[idx] = { ...doc, doc_type: e.target.value };
                      setDocReqs(next);
                    }}
                    className="h-9 px-3 rounded-[10px] border border-border bg-card text-xs font-normal"
                  />
                </label>
                <label className="md:col-span-3 flex flex-col gap-1 text-xs font-semibold">
                  <span>Description</span>
                  <input
                    value={doc.label}
                    placeholder="Short instructions for the partner"
                    onChange={(e) => {
                      const next = [...docReqs];
                      next[idx] = { ...doc, label: e.target.value };
                      setDocReqs(next);
                    }}
                    className="h-9 px-3 rounded-[10px] border border-border bg-card text-xs font-normal"
                  />
                </label>
                <label className="md:col-span-2 flex flex-col gap-1 text-xs font-semibold">
                  <span>Status</span>
                  <select
                    value={doc.requirement}
                    onChange={(e) => {
                      const next = [...docReqs];
                      next[idx] = {
                        ...doc,
                        requirement: e.target.value as BdDocumentRequirementConfig["requirement"],
                      };
                      setDocReqs(next);
                    }}
                    className="h-9 px-3 rounded-[10px] border border-border bg-card text-xs font-normal"
                  >
                    <option value="required">Required</option>
                    <option value="optional">Optional</option>
                    <option value="hidden">Hidden</option>
                  </select>
                </label>
                <label className="md:col-span-2 flex flex-col gap-1 text-xs font-semibold">
                  <span>Schedule</span>
                  <select
                    value={doc.schedule ?? "all"}
                    onChange={(e) => {
                      const next = [...docReqs];
                      next[idx] = {
                        ...doc,
                        schedule: e.target.value as BdDocumentRequirementConfig["schedule"],
                      };
                      setDocReqs(next);
                    }}
                    className="h-9 px-3 rounded-[10px] border border-border bg-card text-xs font-normal"
                  >
                    <option value="all">All Schedules</option>
                    <option value="A">Schedule A (BD)</option>
                    <option value="B">Schedule B (Instructor)</option>
                  </select>
                </label>
                <label className="md:col-span-2 flex flex-col gap-1 text-xs font-semibold">
                  <span>Residency</span>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={doc.audience}
                      onChange={(e) => {
                        const next = [...docReqs];
                        next[idx] = {
                          ...doc,
                          audience: e.target.value as BdDocumentRequirementConfig["audience"],
                        };
                        setDocReqs(next);
                      }}
                      className="h-9 px-2.5 flex-1 min-w-0 rounded-[10px] border border-border bg-card text-xs font-normal"
                    >
                      <option value="all">All</option>
                      <option value="uae">UAE-Based</option>
                      <option value="international">International</option>
                    </select>
                    <button
                      type="button"
                      aria-label="Remove document"
                      onClick={() => setDocReqs(docReqs.filter((_, i) => i !== idx))}
                      className="h-9 w-9 shrink-0 rounded-[10px] border border-border bg-card hover:border-rose-500/60 hover:text-rose-500 inline-flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </label>
              </div>
            ))}
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              disabled={saveDocsMut.isPending || docReqs.some((d) => !d.doc_type.trim())}
              onClick={() => saveDocsMut.mutate()}
              className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {saveDocsMut.isPending ? "Saving..." : "Save Document Rules"}
            </button>
          </div>
        </div>
      )}

      {subTab === "time_limits" && (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            saveTimeMut.mutate();
          }}
          className="grid grid-cols-2 lg:grid-cols-4 gap-3"
        >
          <label className="flex flex-col gap-1 text-xs font-semibold">
            <span>Lead Review SLA (Business Days)</span>
            <input
              type="number"
              min={1}
              value={tl.review_sla_business_days}
              onChange={(e) =>
                setTl({ ...tl, review_sla_business_days: Number(e.target.value) || 1 })
              }
              className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm font-normal tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold">
            <span>First Outreach SLA (Days)</span>
            <input
              type="number"
              min={1}
              value={tl.first_outreach_days}
              onChange={(e) =>
                setTl({ ...tl, first_outreach_days: Number(e.target.value) || 1 })
              }
              className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm font-normal tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold">
            <span>Update Cadence (Days)</span>
            <input
              type="number"
              min={1}
              value={tl.update_interval_days}
              onChange={(e) =>
                setTl({ ...tl, update_interval_days: Number(e.target.value) || 1 })
              }
              className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm font-normal tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold">
            <span>Protection Window (Days)</span>
            <input
              type="number"
              min={7}
              value={tl.initial_protection_days}
              onChange={(e) =>
                setTl({ ...tl, initial_protection_days: Number(e.target.value) || 7 })
              }
              className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm font-normal tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold">
            <span>Default Extension (Days)</span>
            <input
              type="number"
              min={7}
              value={tl.default_extension_days}
              onChange={(e) =>
                setTl({ ...tl, default_extension_days: Number(e.target.value) || 7 })
              }
              className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm font-normal tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold">
            <span>Max Extensions</span>
            <input
              type="number"
              min={0}
              value={tl.max_extensions}
              onChange={(e) => setTl({ ...tl, max_extensions: Number(e.target.value) || 0 })}
              className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm font-normal tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold">
            <span>Expiry Warning (Days)</span>
            <input
              type="number"
              min={1}
              value={tl.expiry_warning_days}
              onChange={(e) =>
                setTl({ ...tl, expiry_warning_days: Number(e.target.value) || 1 })
              }
              className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm font-normal tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold">
            <span>Onboarding Deadline (Days)</span>
            <input
              type="number"
              min={1}
              value={tl.onboarding_deadline_days}
              onChange={(e) =>
                setTl({ ...tl, onboarding_deadline_days: Number(e.target.value) || 7 })
              }
              className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm font-normal tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold">
            <span>Onboarding Extension (Days)</span>
            <input
              type="number"
              min={1}
              value={tl.onboarding_extension_days}
              onChange={(e) =>
                setTl({ ...tl, onboarding_extension_days: Number(e.target.value) || 1 })
              }
              className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm font-normal tabular-nums"
            />
          </label>
          <label className="col-span-2 lg:col-span-4 inline-flex items-center gap-2 text-xs font-semibold cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={Boolean(tl.auto_reclaim_expired)}
              onChange={(e) => setTl({ ...tl, auto_reclaim_expired: e.target.checked })}
              className="accent-primary"
            />
            <span>Auto-reclaim expired partner assignments back to BD Pool</span>
          </label>
          <div className="col-span-2 lg:col-span-4 flex justify-end pt-1">
            <button
              type="submit"
              disabled={saveTimeMut.isPending}
              className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
            >
              Save Time Limits
            </button>
          </div>
        </form>
      )}

      {subTab === "rules_stages" && (
        <div className="flex flex-col gap-7">
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              saveRulesMut.mutate(rules);
            }}
            className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
          >
            <label className="flex flex-col gap-1 text-xs font-semibold">
              <span>Default Active Cap per Partner</span>
              <input
                type="number"
                min={1}
                value={rules.default_active_cap}
                onChange={(e) =>
                  setRules({ ...rules, default_active_cap: Number(e.target.value) || 1 })
                }
                className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm font-normal tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold">
              <span>Default Commission Rate (%)</span>
              <input
                type="number"
                step="0.5"
                min={0}
                max={100}
                value={rules.default_commission_rate_pct}
                onChange={(e) =>
                  setRules({
                    ...rules,
                    default_commission_rate_pct: Number(e.target.value) || 0,
                  })
                }
                className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm font-normal tabular-nums"
              />
            </label>
            <div>
              <button
                type="submit"
                disabled={saveRulesMut.isPending}
                className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
              >
                Save Rules
              </button>
            </div>
          </form>

          <div className="rounded-[10px] border border-border bg-card p-5 flex flex-col gap-3">
            <div className="flex flex-col gap-0.5">
              <h3 className="text-sm font-semibold">Lead Segments</h3>
              <p className="text-xs text-muted-foreground">
                Organization segments available when creating or submitting leads.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(rules.lead_segments ?? []).map((seg) => (
                <span
                  key={seg}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] border border-border bg-transparent text-xs font-semibold"
                >
                  <span>{seg}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${seg}`}
                    onClick={() => {
                      const next = {
                        ...rules,
                        lead_segments: (rules.lead_segments ?? []).filter((s) => s !== seg),
                      };
                      setRules(next);
                      saveRulesMut.mutate(next);
                    }}
                    className="text-muted-foreground hover:text-rose-500 cursor-pointer"
                  >
                    <Trash2 size={11} />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex items-center gap-2 max-w-md">
              <input
                value={newSegment}
                onChange={(e) => setNewSegment(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const clean = newSegment.trim();
                    if (!clean || (rules.lead_segments ?? []).includes(clean)) return;
                    const next = {
                      ...rules,
                      lead_segments: [...(rules.lead_segments ?? []), clean],
                    };
                    setRules(next);
                    setNewSegment("");
                    saveRulesMut.mutate(next);
                  }
                }}
                placeholder="Add new segment (e.g. Science Center)"
                className="h-9 flex-1 px-3 rounded-[10px] border border-border bg-background text-xs"
              />
              <button
                type="button"
                disabled={!newSegment.trim() || saveRulesMut.isPending}
                onClick={() => {
                  const clean = newSegment.trim();
                  if (!clean || (rules.lead_segments ?? []).includes(clean)) return;
                  const next = {
                    ...rules,
                    lead_segments: [...(rules.lead_segments ?? []), clean],
                  };
                  setRules(next);
                  setNewSegment("");
                  saveRulesMut.mutate(next);
                }}
                className="h-9 px-3.5 rounded-[10px] border border-border bg-background hover:border-primary text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Plus size={13} />
                <span>Add</span>
              </button>
            </div>
          </div>

          <div className="rounded-[10px] border border-border bg-card p-5 flex flex-col gap-3">
            <div className="flex flex-col gap-0.5">
              <h3 className="text-sm font-semibold">Template Lead Labels</h3>
              <p className="text-xs text-muted-foreground">
                Quick-pick labels shown on leads alongside free-text custom labels.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(rules.lead_label_presets ?? []).map((lbl) => (
                <span
                  key={lbl}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] border border-primary/50 bg-transparent text-xs font-semibold"
                >
                  <span>{lbl}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${lbl}`}
                    onClick={() => {
                      const next = {
                        ...rules,
                        lead_label_presets: (rules.lead_label_presets ?? []).filter(
                          (x) => x !== lbl,
                        ),
                      };
                      setRules(next);
                      saveRulesMut.mutate(next);
                    }}
                    className="text-muted-foreground hover:text-rose-500 cursor-pointer"
                  >
                    <Trash2 size={11} />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex items-center gap-2 max-w-md">
              <input
                value={newLabelPreset}
                onChange={(e) => setNewLabelPreset(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const clean = newLabelPreset.trim();
                    if (!clean || (rules.lead_label_presets ?? []).includes(clean)) return;
                    const next = {
                      ...rules,
                      lead_label_presets: [...(rules.lead_label_presets ?? []), clean],
                    };
                    setRules(next);
                    setNewLabelPreset("");
                    saveRulesMut.mutate(next);
                  }
                }}
                placeholder="Add template label (e.g. Q1 Campaign)"
                className="h-9 flex-1 px-3 rounded-[10px] border border-border bg-background text-xs"
              />
              <button
                type="button"
                disabled={!newLabelPreset.trim() || saveRulesMut.isPending}
                onClick={() => {
                  const clean = newLabelPreset.trim();
                  if (!clean || (rules.lead_label_presets ?? []).includes(clean)) return;
                  const next = {
                    ...rules,
                    lead_label_presets: [...(rules.lead_label_presets ?? []), clean],
                  };
                  setRules(next);
                  setNewLabelPreset("");
                  saveRulesMut.mutate(next);
                }}
                className="h-9 px-3.5 rounded-[10px] border border-border bg-background hover:border-primary text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Plus size={13} />
                <span>Add</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="font-display text-base font-bold">Pipeline Stages</h3>

            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                if (!newStageLabel.trim()) return;
                createStageMut.mutate();
              }}
              className="rounded-[10px] border border-border bg-card p-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
            >
              <input
                required
                value={newStageLabel}
                onChange={(e) => setNewStageLabel(e.target.value)}
                placeholder="New stage label (e.g. Demo Scheduled)"
                className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm md:col-span-3"
              />
              <input
                value={newStagePlaybook}
                onChange={(e) => setNewStagePlaybook(e.target.value)}
                placeholder="Playbook hint (optional)"
                className="h-9 px-3 rounded-[10px] border border-border bg-background text-xs md:col-span-3"
              />
              <input
                value={newStageExit}
                onChange={(e) => setNewStageExit(e.target.value)}
                placeholder="Exit criteria (optional)"
                className="h-9 px-3 rounded-[10px] border border-border bg-background text-xs md:col-span-3"
              />
              <div className="md:col-span-3 flex items-center justify-end gap-3 flex-wrap">
                <label className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newStagePartnerCanSet}
                    onChange={(e) => setNewStagePartnerCanSet(e.target.checked)}
                    className="accent-primary"
                  />
                  <span>Partner</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newStageTerminal}
                    onChange={(e) => setNewStageTerminal(e.target.checked)}
                    className="accent-primary"
                  />
                  <span>Terminal</span>
                </label>
                <button
                  type="submit"
                  disabled={createStageMut.isPending}
                  className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Add</span>
                </button>
              </div>
            </form>

            <div className="rounded-[10px] border border-border bg-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-secondary border-b border-border text-xs uppercase text-muted-foreground">
                    <th className="text-left px-4 py-2.5 font-bold">Order</th>
                    <th className="text-left px-4 py-2.5 font-bold">Label</th>
                    <th className="text-left px-4 py-2.5 font-bold">Playbook Hint</th>
                    <th className="text-left px-4 py-2.5 font-bold">Exit Criteria</th>
                    <th className="text-left px-4 py-2.5 font-bold">Partner Can Set</th>
                    <th className="text-left px-4 py-2.5 font-bold">Terminal</th>
                    <th className="text-left px-4 py-2.5 font-bold">Active</th>
                    <th className="text-left px-4 py-2.5 font-bold">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedStages.map((s, idx) => (
                    <tr key={s.id} className="border-b border-border last:border-b-0">
                      <td className="px-4 py-2.5">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0 || reorderStageMut.isPending}
                            onClick={() => reorderStageMut.mutate({ idx, dir: -1 })}
                            className="h-7 w-7 inline-flex items-center justify-center rounded-[10px] border border-border bg-background hover:bg-secondary disabled:opacity-40 cursor-pointer"
                            aria-label="Move stage up"
                          >
                            <ArrowUp size={12} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === sortedStages.length - 1 || reorderStageMut.isPending}
                            onClick={() => reorderStageMut.mutate({ idx, dir: 1 })}
                            className="h-7 w-7 inline-flex items-center justify-center rounded-[10px] border border-border bg-background hover:bg-secondary disabled:opacity-40 cursor-pointer"
                            aria-label="Move stage down"
                          >
                            <ArrowDown size={12} />
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          defaultValue={s.label}
                          onBlur={(e) => {
                            if (e.target.value.trim() && e.target.value !== s.label) {
                              stageMut.mutate({
                                id: s.id,
                                body: { label: e.target.value.trim() },
                              });
                            }
                          }}
                          className="h-8 px-2.5 rounded-[10px] border border-border bg-background text-xs w-40"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          defaultValue={s.playbook_hint ?? ""}
                          placeholder="Hint..."
                          onBlur={(e) => {
                            if (e.target.value !== (s.playbook_hint ?? "")) {
                              stageMut.mutate({
                                id: s.id,
                                body: { playbook_hint: e.target.value },
                              });
                            }
                          }}
                          className="h-8 px-2.5 rounded-[10px] border border-border bg-background text-xs w-48"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          defaultValue={s.exit_criteria ?? ""}
                          placeholder="Criteria..."
                          onBlur={(e) => {
                            if (e.target.value !== (s.exit_criteria ?? "")) {
                              stageMut.mutate({
                                id: s.id,
                                body: { exit_criteria: e.target.value },
                              });
                            }
                          }}
                          className="h-8 px-2.5 rounded-[10px] border border-border bg-background text-xs w-48"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="checkbox"
                          checked={s.partner_can_set}
                          onChange={(e) =>
                            stageMut.mutate({
                              id: s.id,
                              body: { partner_can_set: e.target.checked },
                            })
                          }
                          className="accent-affair"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="checkbox"
                          checked={s.is_terminal}
                          onChange={(e) =>
                            stageMut.mutate({ id: s.id, body: { is_terminal: e.target.checked } })
                          }
                          className="accent-affair"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="checkbox"
                          checked={s.is_active}
                          onChange={(e) =>
                            stageMut.mutate({ id: s.id, body: { is_active: e.target.checked } })
                          }
                          className="accent-affair"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => deleteStageMut.mutate(s.id)}
                          className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] border border-rose-300 dark:border-rose-800 bg-rose-100 dark:bg-rose-950/50 text-rose-800 dark:text-rose-400 cursor-pointer"
                          aria-label="Delete stage"
                        >
                          <Trash2 size={12} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === "content" && (
        <div className="flex flex-col gap-7">
          <div>
            <h3 className="font-display text-base font-bold mb-3">
              Program Offerings
            </h3>
            <div className="rounded-[10px] border border-border bg-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-secondary border-b border-border text-xs uppercase text-muted-foreground">
                    <th className="text-left px-4 py-2.5 font-bold">Program</th>
                    <th className="text-left px-4 py-2.5 font-bold">Duration</th>
                    <th className="text-left px-4 py-2.5 font-bold">Basis</th>
                    <th className="text-left px-4 py-2.5 font-bold">Base Price</th>
                    <th className="text-left px-4 py-2.5 font-bold">Show in Sales</th>
                  </tr>
                </thead>
                <tbody>
                  {config.offerings.map((o) => (
                    <tr key={o.id} className="border-b border-border last:border-b-0">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold">{o.title}</div>
                        {o.tagline && (
                          <div className="text-xs text-muted-foreground">{o.tagline}</div>
                        )}
                      </td>
                      <td className="px-4 py-2.5">{o.duration || "—"}</td>
                      <td className="px-4 py-2.5">{o.basis}</td>
                      <td className="px-4 py-2.5 tabular-nums">{formatAed(o.price_aed)}</td>
                      <td className="px-4 py-2.5">
                        <input
                          type="checkbox"
                          checked={o.show_in_sales}
                          onChange={(e) =>
                            offeringMut.mutate({
                              id: o.id,
                              body: { show_in_sales: e.target.checked },
                            })
                          }
                          className="accent-affair"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-base font-bold">Shop Products &amp; Kits</h3>
            </div>
            <div className="rounded-[10px] border border-border bg-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-secondary border-b border-border text-xs uppercase text-muted-foreground">
                    <th className="text-left px-4 py-2.5 font-bold">Product</th>
                    <th className="text-left px-4 py-2.5 font-bold">Type</th>
                    <th className="text-left px-4 py-2.5 font-bold">Price</th>
                    <th className="text-left px-4 py-2.5 font-bold">Show in Sales</th>
                  </tr>
                </thead>
                <tbody>
                  {(config.shop_products ?? []).map((p) => (
                    <tr key={p.id} className="border-b border-border last:border-b-0">
                      <td className="px-4 py-2.5 font-semibold">
                        <div>{p.title}</div>
                        {p.category && (
                          <div className="text-xs font-normal text-muted-foreground">{p.category}</div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 capitalize">{p.product_type}</td>
                      <td className="px-4 py-2.5 tabular-nums">{formatAed(p.price_aed)}</td>
                      <td className="px-4 py-2.5">
                        <input
                          type="checkbox"
                          checked={p.show_in_sales}
                          onChange={(e) =>
                            shopProductMut.mutate({
                              id: p.id,
                              show_in_sales: e.target.checked,
                            })
                          }
                          className="accent-affair"
                        />
                      </td>
                    </tr>
                  ))}
                  {(config.shop_products ?? []).length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-4 text-xs text-muted-foreground">
                        No shop products found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-base font-bold">Partner Materials</h3>
              <button
                type="button"
                onClick={() => setShowAddMat(true)}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-card text-xs font-semibold hover:bg-secondary cursor-pointer"
              >
                <Plus size={14} />
                <span>Add Material</span>
              </button>
            </div>
            <div className="rounded-[10px] border border-border bg-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-secondary border-b border-border text-xs uppercase text-muted-foreground">
                    <th className="text-left px-4 py-2.5 font-bold">Title</th>
                    <th className="text-left px-4 py-2.5 font-bold">Category</th>
                    <th className="text-left px-4 py-2.5 font-bold">Format</th>
                    <th className="text-left px-4 py-2.5 font-bold">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {config.materials.map((m) => (
                    <tr key={m.id} className="border-b border-border last:border-b-0">
                      <td className="px-4 py-2.5 font-semibold">{m.title}</td>
                      <td className="px-4 py-2.5">
                        <SalesBadge tone="purple">{m.category || "Material"}</SalesBadge>
                      </td>
                      <td className="px-4 py-2.5">{m.format_label || "PDF"}</td>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => deleteResMut.mutate(m.id)}
                          className="h-8 px-2.5 rounded-[10px] border border-rose-300 dark:border-rose-800 bg-rose-100 dark:bg-rose-950/50 text-rose-800 dark:text-rose-400 text-xs font-semibold cursor-pointer"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {showAddMat && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setShowAddMat(false)}
        >
          <div
            className="w-full max-w-md rounded-[10px] border border-border bg-card p-6 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-lg font-bold">Add Partner Material</h3>
            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                createMaterialMut.mutate();
              }}
              className="flex flex-col gap-3"
            >
              <label className="flex flex-col gap-1 text-sm font-medium">
                <span>Title</span>
                <input
                  required
                  value={matTitle}
                  onChange={(e) => setMatTitle(e.target.value)}
                  className="h-10 px-3 rounded-[10px] border border-border bg-background"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                <span>Category</span>
                <input
                  value={matCat}
                  onChange={(e) => setMatCat(e.target.value)}
                  className="h-10 px-3 rounded-[10px] border border-border bg-background"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                <span>Format</span>
                <input
                  value={matFormat}
                  onChange={(e) => setMatFormat(e.target.value)}
                  className="h-10 px-3 rounded-[10px] border border-border bg-background"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                <span>External URL (Optional)</span>
                <input
                  type="url"
                  value={matUrl}
                  onChange={(e) => setMatUrl(e.target.value)}
                  className="h-10 px-3 rounded-[10px] border border-border bg-background"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                <span>Upload File (Optional)</span>
                <input
                  type="file"
                  onChange={(e) => setMatFile(e.target.files?.[0] ?? null)}
                  className="text-xs"
                />
              </label>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddMat(false)}
                  className="h-9 px-4 rounded-[10px] border border-border bg-card text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                >
                  Save Material
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
