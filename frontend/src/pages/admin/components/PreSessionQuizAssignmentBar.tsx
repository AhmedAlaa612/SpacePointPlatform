import { useState } from "react"
import { createPortal } from "react-dom"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import {
  getPreQuizAssignmentApi,
  listPreQuizPresetsApi,
  setPreQuizAssignmentApi,
  type PreQuizScope,
} from "@/api/sessions/pre_session_quiz"
import CohortReadinessQuiz from "@/pages/instructors/CohortReadinessQuiz"
import { SessionPreQuizModal } from "@/pages/instructors/components/SessionPreQuizModal"
import { CreateOrgReadinessModal } from "@/pages/admin/components/OrgCohortHelpers"
import { useToast } from "@/components/ui/toast"
import { SearchableSelect } from "@/components/ui/SearchableSelect"
import { getErrorMessage } from "@/lib/utils"

export function PreSessionQuizAssignmentBar({
  scope,
  ownerId,
  dayTitle,
  readOnly = false,
  isPartnerContext = false,
}: {
  scope: PreQuizScope
  ownerId: string
  dayTitle?: string
  readOnly?: boolean
  isPartnerContext?: boolean
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const [previewOpen, setPreviewOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)

  const { data: presets = [] } = useQuery({
    queryKey: ["pre-quiz-presets"],
    queryFn: () => listPreQuizPresetsApi(false),
  })

  const { data: assignment, isLoading } = useQuery({
    queryKey: ["pre-quiz-assignment", scope, ownerId],
    queryFn: () => getPreQuizAssignmentApi(scope, ownerId),
    enabled: Boolean(ownerId),
  })

  const saveMut = useMutation({
    mutationFn: ({ preset_id, clear_override }: { preset_id: string | null; clear_override?: boolean }) =>
      setPreQuizAssignmentApi(scope, ownerId, preset_id, Boolean(clear_override)),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["pre-quiz-assignment"] })
      qc.invalidateQueries({ queryKey: ["session-pre-quiz-status"] })
      if (res.preset_name) {
        toast.success(`Assigned pre-session quiz: ${res.preset_name}`)
      } else {
        toast.success("Pre-session quiz updated")
      }
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to update pre-session quiz")),
  })

  const scopeLabel =
    scope === "programs"
      ? "Program Default"
      : scope === "variations"
        ? "Variation Default"
        : scope === "variation_days"
          ? dayTitle || "Variation Day"
          : scope === "cohorts"
            ? "Cohort Default"
            : dayTitle || "This Session"

  const selectedPreset = presets.find((p) => p.id === assignment?.preset_id) ?? null

  return (
    <div className="p-3 sm:p-3.5 rounded-xl border border-primary/25 bg-primary/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-foreground">
            Pre-Session Instructor Quiz ({scopeLabel})
          </span>
          {assignment?.inherited && assignment.level !== "none" && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
              Inherited from {assignment.level}
            </span>
          )}
          {assignment && !assignment.inherited && assignment.level !== "none" && scope !== "programs" && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-primary/15 text-primary border border-primary/30">
              Custom override
            </span>
          )}
        </div>
        {!assignment?.preset_name && (
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Optional — assign a readiness quiz preset that instructors must complete before starting the session.
          </p>
        )}
      </div>

      <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
        <SearchableSelect
          disabled={readOnly || isLoading || saveMut.isPending}
          value={assignment?.preset_id ?? ""}
          onChange={(val) => {
            saveMut.mutate({ preset_id: val ? val : null, clear_override: false })
          }}
          searchPlaceholder="Search quiz preset..."
          size="sm"
          className="bg-background text-xs font-medium w-full sm:w-auto sm:min-w-[220px]"
          options={[
            { value: "", label: "None (No pre-session quiz)" },
            ...presets.map((p) => ({
              value: p.id,
              label: p.name,
              sublabel: `${p.questions.length} Qs`,
            })),
          ]}
        />

        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
          {selectedPreset && (
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              title="Preview exact instructor quiz experience"
              className="flex-1 sm:flex-initial h-8 px-2.5 rounded-lg border border-primary/40 bg-primary/10 hover:bg-primary/20 text-[11px] font-semibold text-primary inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              Preview
            </button>
          )}

          {!readOnly && assignment && !assignment.inherited && scope !== "programs" && (
            <button
              type="button"
              disabled={saveMut.isPending}
              onClick={() => saveMut.mutate({ preset_id: null, clear_override: true })}
              title="Reset to inherited Program / Cohort setting"
              className="flex-1 sm:flex-initial h-8 px-2.5 rounded-lg border border-border bg-card hover:bg-muted text-[11px] font-medium text-muted-foreground hover:text-foreground inline-flex items-center justify-center cursor-pointer"
            >
              Reset to Inherited
            </button>
          )}

          {!readOnly && isPartnerContext && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="flex-1 sm:flex-initial h-8 px-2.5 rounded-lg border border-border bg-card hover:bg-muted text-[11px] font-semibold text-primary inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              + Create Assessment
            </button>
          )}

          {!isPartnerContext && (
            <Link
              to="/instructors/facilitator/quizzes"
              className="flex-1 sm:flex-initial h-8 px-2.5 rounded-lg border border-border bg-card hover:bg-muted text-[11px] font-semibold text-primary inline-flex items-center justify-center shrink-0"
            >
              Quiz Bank
            </Link>
          )}
        </div>
      </div>

      {createOpen && (
        <CreateOrgReadinessModal
          cohortId={scope === "cohorts" ? ownerId : undefined}
          onClose={() => setCreateOpen(false)}
          onCreated={(created) => {
            qc.invalidateQueries({ queryKey: ["pre-quiz-presets"] })
            qc.invalidateQueries({ queryKey: ["pre-quiz-assignment"] })
            qc.invalidateQueries({ queryKey: ["pre-quiz-ops-status"] })
            if (scope !== "cohorts") {
              saveMut.mutate({ preset_id: created.id, clear_override: false })
            }
            setCreateOpen(false)
          }}
        />
      )}

      {previewOpen && selectedPreset && (
        selectedPreset.phases && selectedPreset.phases.length > 0 ? (
          createPortal(
            <div className="fixed inset-0 z-50 bg-background overflow-y-auto">
              <CohortReadinessQuiz
                presetOverride={selectedPreset}
                isObserverMode={true}
                onExitObserver={() => setPreviewOpen(false)}
              />
            </div>,
            document.body
          )
        ) : (
          <SessionPreQuizModal
            open={previewOpen}
            onClose={() => setPreviewOpen(false)}
            isPreview
            quizStatus={{
              has_quiz: true,
              assignment_level: "cohort",
              preset: selectedPreset,
              my_attempt: null,
              trials: [],
              all_attempts: [],
            }}
          />
        )
      )}
    </div>
  )
}
