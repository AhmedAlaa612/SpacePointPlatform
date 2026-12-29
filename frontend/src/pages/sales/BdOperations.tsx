import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FileSpreadsheet, Globe, Plus } from "lucide-react";
import { exportLeadsExcelApi, getAdminLeadCountsApi, getSalesConfigApi } from "@/api/sales";
import { Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/utils";
import { TeamAssignmentsTab } from "./TeamAssignmentsTab";
import { TeamCommissionsTab } from "./TeamCommissionsTab";
import { TeamConfigTab } from "./TeamConfigTab";
import { TeamInvitationsTab } from "./TeamInvitationsTab";
import { TeamLeadsTab, type LeadViewTab } from "./TeamLeadsTab";
import { TeamOnboardingCmsTab } from "./TeamOnboardingCmsTab";
import { TeamPartnersTab } from "./TeamPartnersTab";

export type BdOpsTabKey =
  | "assignments"
  | "leads"
  | "partners"
  | "onboarding"
  | "invitations"
  | "commissions"
  | "config";

const TAB_TITLE: Record<BdOpsTabKey, string> = {
  assignments: "Assignments",
  leads: "Leads",
  partners: "Partners & Onboarding",
  onboarding: "Onboarding CMS",
  invitations: "Invite Codes",
  commissions: "Commissions",
  config: "Config",
};

export default function BdOperations({
  initialTab = "assignments",
}: {
  initialTab?: BdOpsTabKey;
}) {
  const toast = useToast();
  const [tab, setTab] = useState<BdOpsTabKey>(initialTab);
  const [leadViewTab, setLeadViewTab] = useState<LeadViewTab>("all");
  const [showNewLeadModal, setShowNewLeadModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showWebLeadsModal, setShowWebLeadsModal] = useState(false);
  const [exporting, setExporting] = useState(false);
  useEffect(() => setTab(initialTab), [initialTab]);

  const configQuery = useQuery({
    queryKey: ["sales", "admin", "config"],
    queryFn: getSalesConfigApi,
  });

  const countsQuery = useQuery({
    queryKey: ["sales", "admin", "leads", "counts"],
    queryFn: getAdminLeadCountsApi,
    enabled: tab === "leads",
  });

  if (configQuery.isLoading || !configQuery.data) {
    return <Spinner />;
  }

  const counts = countsQuery.data ?? {
    all: 0,
    internal: 0,
    pool: 0,
    assigned: 0,
    overdue: 0,
    parked: 0,
    pending: 0,
  };

  const leadViewTabs: Array<{ key: LeadViewTab; label: string }> = [
    { key: "all", label: `All (${counts.all})` },
    { key: "internal", label: `Internal (${counts.internal})` },
    { key: "pool", label: `BD Pool (${counts.pool})` },
    { key: "assigned", label: `Assigned (${counts.assigned})` },
    { key: "overdue", label: `Overdue (${counts.overdue})` },
    { key: "parked", label: `Parked (${counts.parked})` },
  ];

  const handleExportLeads = async () => {
    setExporting(true);
    try {
      await exportLeadsExcelApi({ view: leadViewTab === "all" ? undefined : leadViewTab });
      toast.success("Excel export downloaded");
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 sp-wireframe">
      <div
        className={`sp-wireframe-header relative overflow-hidden -mx-4 -mt-4 sm:-mx-6 sm:-mt-6 lg:-mx-10 lg:-mt-10 px-4 sm:px-6 lg:px-10 pt-8 bg-[#231134] text-white ${
          tab === "leads" ? "pb-0 min-h-[160px] flex flex-col justify-between" : "pb-16 min-h-[160px]"
        }`}
      >
        <img
          src="/space-logo-white.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none absolute bottom-0 right-6 w-48 sm:w-64 opacity-10"
        />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <h1 className="text-2xl font-bold tracking-tight text-white">
            {TAB_TITLE[tab]}
          </h1>
          {tab === "leads" && (
            <div className="grid grid-cols-2 gap-2 shrink-0 self-start md:self-auto">
              <button
                type="button"
                onClick={() => setShowImportModal(true)}
                className="h-9 px-3 inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-white/25 bg-transparent hover:bg-white/10 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet size={13} />
                <span>Import Excel</span>
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={handleExportLeads}
                className="h-9 px-3 inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-white/25 bg-transparent hover:bg-white/10 text-xs font-semibold text-white cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Download size={13} />
                <span>{exporting ? "Exporting..." : "Export Excel"}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowWebLeadsModal(true)}
                className="h-9 px-3 inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-white/25 bg-transparent hover:bg-white/10 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
              >
                <Globe size={13} />
                <span>Website Leads</span>
              </button>
              <button
                type="button"
                onClick={() => setShowNewLeadModal(true)}
                className="h-9 px-3.5 inline-flex items-center justify-center gap-1.5 rounded-[10px] bg-[#653F84] hover:opacity-90 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
              >
                <Plus size={14} />
                <span>New Lead</span>
              </button>
            </div>
          )}
        </div>
        {tab === "leads" && (
          <div
            className="relative z-10 flex items-center gap-1 border-b border-white/15 overflow-x-auto scrollbar-none no-scrollbar mt-10"
            role="tablist"
          >
            {leadViewTabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={leadViewTab === t.key}
                onClick={() => setLeadViewTab(t.key)}
                className={`h-9 px-3 -mb-px border-b-2 text-sm font-medium transition-colors shrink-0 whitespace-nowrap cursor-pointer tabular-nums ${
                  leadViewTab === t.key
                    ? "border-[#D7D2CB] text-white"
                    : "border-transparent text-white/70 hover:text-white"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {tab === "assignments" && <TeamAssignmentsTab config={configQuery.data} />}
      {tab === "leads" && (
        <TeamLeadsTab
          config={configQuery.data}
          viewTab={leadViewTab}
          onViewTabChange={setLeadViewTab}
          showNewLeadModal={showNewLeadModal}
          setShowNewLeadModal={setShowNewLeadModal}
          showImportModal={showImportModal}
          setShowImportModal={setShowImportModal}
          showWebLeadsModal={showWebLeadsModal}
          setShowWebLeadsModal={setShowWebLeadsModal}
        />
      )}
      {tab === "partners" && <TeamPartnersTab />}
      {tab === "onboarding" && <TeamOnboardingCmsTab config={configQuery.data} />}
      {tab === "invitations" && <TeamInvitationsTab />}
      {tab === "commissions" && <TeamCommissionsTab />}
      {tab === "config" && <TeamConfigTab config={configQuery.data} />}
    </div>
  );
}
