import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getSalesConfigApi } from "@/api/sales";
import { PageHeader, Spinner } from "@/components/ui/primitives";
import { TeamAssignmentsTab } from "./TeamAssignmentsTab";
import { TeamCommissionsTab } from "./TeamCommissionsTab";
import { TeamConfigTab } from "./TeamConfigTab";
import { TeamInvitationsTab } from "./TeamInvitationsTab";
import { TeamLeadsTab } from "./TeamLeadsTab";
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
  const [tab, setTab] = useState<BdOpsTabKey>(initialTab);
  useEffect(() => setTab(initialTab), [initialTab]);

  const configQuery = useQuery({
    queryKey: ["sales", "admin", "config"],
    queryFn: getSalesConfigApi,
  });

  if (configQuery.isLoading || !configQuery.data) {
    return <Spinner />;
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={`Business Development — ${TAB_TITLE[tab]}`} />

      {tab === "assignments" && <TeamAssignmentsTab config={configQuery.data} />}
      {tab === "leads" && <TeamLeadsTab config={configQuery.data} />}
      {tab === "partners" && <TeamPartnersTab />}
      {tab === "onboarding" && <TeamOnboardingCmsTab config={configQuery.data} />}
      {tab === "invitations" && <TeamInvitationsTab />}
      {tab === "commissions" && <TeamCommissionsTab />}
      {tab === "config" && <TeamConfigTab config={configQuery.data} />}
    </div>
  );
}
