import { ScopedAccessModal } from "@/components/ScopedAccessModal"

interface CohortLmsEditorsModalProps {
  cohortId: string
  cohortName: string
  open: boolean
  onClose: () => void
}

export function CohortLmsEditorsModal({
  cohortId,
  cohortName,
  open,
  onClose,
}: CohortLmsEditorsModalProps) {
  return (
    <ScopedAccessModal
      open={open}
      onClose={onClose}
      targetType="cohort"
      targetId={cohortId}
      targetName={cohortName}
    />
  )
}
