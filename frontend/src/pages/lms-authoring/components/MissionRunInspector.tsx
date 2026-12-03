import { DesignRunDetail } from "@/pages/lms-authoring/components/DesignRunDetail"
import { DroneRunDetail } from "@/pages/lms-authoring/components/DroneRunDetail"
import { RocketLabRunDetail } from "@/pages/lms-authoring/components/RocketLabRunDetail"
import type { DesignState } from "@/api/missionsDesign"

export interface MissionRunInspectorProps {
  attemptId: string
  missionKind?: string | null
  queryKeySuffix?: string
  fetchDesignDetail?: (attemptId: string) => Promise<DesignState>
}

/** Unified read-only run inspector for Madar (design), Drone Bench (drone), and RocketLab (rocketlab). */
export function MissionRunInspector({
  attemptId,
  missionKind = "design",
  queryKeySuffix,
  fetchDesignDetail,
}: MissionRunInspectorProps) {
  if (missionKind === "drone") {
    return <DroneRunDetail attemptId={attemptId} queryKeySuffix={queryKeySuffix} />
  }
  if (missionKind === "rocketlab") {
    return <RocketLabRunDetail attemptId={attemptId} queryKeySuffix={queryKeySuffix} />
  }
  return (
    <DesignRunDetail
      attemptId={attemptId}
      queryKeySuffix={queryKeySuffix}
      fetchFn={fetchDesignDetail}
    />
  )
}
