import { useState } from "react"
import { ProgressPanel } from "@/pages/lms-authoring/components/LmsProgressAndMissions"
import { CohortQuizAnalysisPanel } from "@/pages/lms-authoring/components/CohortQuizAnalysisPanel"
import { CompetitionAnalysisTab } from "@/pages/admin/components/CompetitionAnalysis"
import { SubNavTabs } from "@/components/ui/SubNavTabs"

type ScopeSubTab = "individual" | "teams"

const SCOPE_TABS: { key: ScopeSubTab; label: string }[] = [
  { key: "individual", label: "Individual" },
  { key: "teams", label: "Teams" },
]

/** Cohort Progress view with Individual and Teams scope tabs. */
export function CohortProgressPanel({
  cohortId,
  cohortName,
}: {
  cohortId: string
  cohortName: string
}) {
  const [scope, setScope] = useState<ScopeSubTab>("individual")

  return (
    <div className="flex flex-col gap-5">
      <SubNavTabs tabs={SCOPE_TABS} active={scope} onChange={setScope} />
      {scope === "individual" && <ProgressPanel cohortId={cohortId} scopeLabel={cohortName} />}
      {scope === "teams" && <CompetitionAnalysisTab cohortId={cohortId} view="progress" />}
    </div>
  )
}

/** Cohort Analysis view with Individual and Teams scope tabs. */
export function CohortAnalysisPanel({ cohortId }: { cohortId: string }) {
  const [scope, setScope] = useState<ScopeSubTab>("individual")

  return (
    <div className="flex flex-col gap-5">
      <SubNavTabs tabs={SCOPE_TABS} active={scope} onChange={setScope} />
      {scope === "individual" && <CohortQuizAnalysisPanel cohortId={cohortId} />}
      {scope === "teams" && <CompetitionAnalysisTab cohortId={cohortId} view="analysis" />}
    </div>
  )
}
