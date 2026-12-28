import { useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { isAxiosError } from "axios"
import { Briefcase, Upload } from "lucide-react"
import { useAuth } from "@/context/AuthContext"
import { getPublicFormConfigApi } from "@/api/apply"
import { applyAsStudentInternApi } from "@/api/internship"
import { fetchPublicCities } from "@/api/lms"
import {
  CustomQuestionsFields,
  isFieldEnabled,
  isFieldRequired,
  validateCustomQuestionAnswers,
} from "@/components/apply/CustomQuestionsFields"
import { computeAgeYears, evaluateQuestionsForSource, resolveFieldConfig } from "@/lib/applyConditionEvaluator"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { AffiliationSelect } from "@/components/ui/AffiliationSelect"

interface ApplyAsInternModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialUniversity?: string
  initialStudentId?: string
  onSuccess?: () => void
}

const DURATION_OPTIONS = [
  { value: 4, label: "4 weeks (1 month)" },
  { value: 8, label: "8 weeks (2 months)" },
  { value: 12, label: "12 weeks (3 months)" },
  { value: 16, label: "16 weeks (4 months)" },
]

export function ApplyAsInternModal({
  open,
  onOpenChange,
  initialUniversity = "",
  initialStudentId = "",
  onSuccess,
}: ApplyAsInternModalProps) {
  const { currentUser } = useAuth()
  const queryClient = useQueryClient()

  const [university, setUniversity] = useState(
    initialUniversity || currentUser?.affiliation_name || currentUser?.organization_name || "",
  )
  const [universityIdNumber, setUniversityIdNumber] = useState(initialStudentId || currentUser?.student_id || "")
  const [major, setMajor] = useState("")
  const [preferredCityId, setPreferredCityId] = useState("")
  const [requestedStartDate, setRequestedStartDate] = useState("")
  const [requestedDurationWeeks, setRequestedDurationWeeks] = useState(8)
  const [cvFile, setCvFile] = useState<File | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [questionFiles, setQuestionFiles] = useState<Record<string, File | null>>({})

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { data: cities = [] } = useQuery({
    queryKey: ["public-cities"],
    queryFn: fetchPublicCities,
    enabled: open,
  })

  const { data: formConfig } = useQuery({
    queryKey: ["apply-form-config", "intern", "student"],
    queryFn: () => getPublicFormConfigApi("intern", "student"),
    enabled: open,
  })
  const applicantAge = computeAgeYears(currentUser?.birthdate || currentUser?.date_of_birth)
  const fieldValues = {
    birthdate: currentUser?.birthdate || currentUser?.date_of_birth,
    university,
    university_id_number: universityIdNumber,
    major,
    preferred_city_id: preferredCityId,
    requested_start_date: requestedStartDate,
    requested_duration_weeks: requestedDurationWeeks,
  }
  const fields = resolveFieldConfig(formConfig?.fields, { applicantAge, answers, fieldValues })
  const { visibleQuestions, prunedAnswers, ageRequired } = evaluateQuestionsForSource(
    formConfig?.questions ?? [],
    { source: "student", applicantAge, answers, questionFiles, fieldValues },
  )
  const universityEnabled = isFieldEnabled(fields, "university", true)
  const universityRequired = isFieldRequired(fields, "university", false)
  const studentIdEnabled = isFieldEnabled(fields, "university_id_number", true)
  const studentIdRequired = isFieldRequired(fields, "university_id_number", false)
  const cvRequired = isFieldRequired(fields, "cv", false)
  const cvEnabled = isFieldEnabled(fields, "cv", true)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (universityRequired && !university.trim()) {
      setError("Please specify your school or university.")
      return
    }
    if (studentIdRequired && !universityIdNumber.trim()) {
      setError("Please enter your student or university ID number.")
      return
    }
    if (isFieldRequired(fields, "major", false) && !major.trim()) {
      setError("Please enter your major / academic discipline.")
      return
    }
    if (isFieldRequired(fields, "preferred_city_id", false) && !preferredCityId) {
      setError("Please select a preferred work city.")
      return
    }
    if (isFieldRequired(fields, "requested_start_date", false) && !requestedStartDate) {
      setError("Please choose a requested start date.")
      return
    }
    if (cvRequired && !cvFile) {
      setError("Please upload your CV / Resume.")
      return
    }
    const qErr = validateCustomQuestionAnswers(visibleQuestions, prunedAnswers, questionFiles, {
      ageRequired,
      applicantAge,
    })
    if (qErr) {
      setError(qErr)
      return
    }

    setLoading(true)
    setError(null)

    try {
      const visibleFiles: Record<string, File | null> = {}
      for (const q of visibleQuestions) {
        if (questionFiles[q.id]) visibleFiles[q.id] = questionFiles[q.id]
      }
      await applyAsStudentInternApi(
        {
          university: university.trim() || undefined,
          university_id_number: universityIdNumber.trim() || undefined,
          major: major.trim() || undefined,
          preferred_city_id: preferredCityId || undefined,
          requested_start_date: requestedStartDate || undefined,
          requested_duration_weeks: requestedDurationWeeks,
          answers: prunedAnswers,
        },
        cvFile,
        visibleFiles,
      )

      void queryClient.invalidateQueries({ queryKey: ["me"] })
      void queryClient.invalidateQueries({ queryKey: ["internship-intake-eligibility"] })
      void queryClient.invalidateQueries({ queryKey: ["my-role-requests"] })

      if (onSuccess) onSuccess()
      onOpenChange(false)
    } catch (err: unknown) {
      if (isAxiosError(err) && typeof err.response?.data?.detail === "string") {
        setError(err.response.data.detail)
      } else {
        setError("Failed to submit internship application. Please try again.")
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2 text-primary font-semibold text-xs uppercase tracking-wider mb-1">
            <Briefcase className="size-4" />
            Internship Application
          </div>
          <DialogTitle className="text-lg font-bold">Apply for an Internship</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Submit your university information and preferences to join our engineering and space missions.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 mt-2">
          {error && (
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
              {error}
            </div>
          )}

          {/* Account Snapshot (Read Only) */}
          <div className="rounded-xl border border-border bg-muted/30 p-3 text-xs flex flex-col gap-1">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Applicant Name:</span>
              <span className="font-medium text-foreground">{currentUser?.full_name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Email:</span>
              <span className="font-medium text-foreground">{currentUser?.email}</span>
            </div>
          </div>

          {/* University / Institution */}
          {universityEnabled && (
            <div data-tour="intern-modal-university">
              <label className="text-xs font-medium text-foreground block mb-1">
                School / University{" "}
                {universityRequired && <span className="text-rose-600 dark:text-rose-400">*</span>}
              </label>
              <AffiliationSelect
                value={university}
                onChange={(name) => setUniversity(name)}
                kind="university"
                placeholder="Search or add your university…"
                required={universityRequired}
                buttonClassName="rounded-[10px]"
              />
            </div>
          )}

          {/* Student ID */}
          {studentIdEnabled && (
            <div data-tour="intern-modal-student-id">
              <label className="text-xs font-medium text-foreground block mb-1">
                Student / University ID Number{" "}
                {studentIdRequired && <span className="text-rose-600 dark:text-rose-400">*</span>}
              </label>
              <input
                type="text"
                className="input w-full font-mono rounded-[10px]"
                value={universityIdNumber}
                onChange={(e) => setUniversityIdNumber(e.target.value)}
                placeholder="e.g. 10008543"
                required={studentIdRequired}
              />
            </div>
          )}

          {/* Major / Field of Study */}
          {isFieldEnabled(fields, "major", true) && (
            <div>
              <label className="text-xs font-medium text-foreground block mb-1">
                Major / Academic Discipline{" "}
                {isFieldRequired(fields, "major", false) && <span className="text-destructive">*</span>}
              </label>
              <input
                type="text"
                className="input w-full"
                value={major}
                onChange={(e) => setMajor(e.target.value)}
                placeholder="e.g. Aerospace Engineering / Computer Science"
                required={isFieldRequired(fields, "major", false)}
              />
            </div>
          )}

          {/* Preferred Location */}
          {isFieldEnabled(fields, "preferred_city_id", true) && (
            <div>
              <label className="text-xs font-medium text-foreground block mb-1">
                Preferred Work City / Center{" "}
                {isFieldRequired(fields, "preferred_city_id", false) && <span className="text-destructive">*</span>}
              </label>
              <select
                className="input w-full"
                value={preferredCityId}
                onChange={(e) => setPreferredCityId(e.target.value)}
              >
                <option value="">No preference / Remote</option>
                {cities.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Requested Start Date */}
            {isFieldEnabled(fields, "requested_start_date", true) && (
              <div>
                <label className="text-xs font-medium text-foreground block mb-1">
                  Requested Start Date{" "}
                  {isFieldRequired(fields, "requested_start_date", false) && <span className="text-destructive">*</span>}
                </label>
                <input
                  type="date"
                  className="input w-full"
                  value={requestedStartDate}
                  onChange={(e) => setRequestedStartDate(e.target.value)}
                />
              </div>
            )}

            {/* Duration Weeks */}
            {isFieldEnabled(fields, "requested_duration_weeks", true) && (
              <div>
                <label className="text-xs font-medium text-foreground block mb-1">
                  Internship Duration{" "}
                  {isFieldRequired(fields, "requested_duration_weeks", false) && <span className="text-destructive">*</span>}
                </label>
                <select
                  className="input w-full"
                  value={requestedDurationWeeks}
                  onChange={(e) => setRequestedDurationWeeks(Number(e.target.value))}
                >
                  {DURATION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* CV Upload */}
          {cvEnabled && (
            <div>
              <label className="text-xs font-medium text-foreground block mb-1">
                CV / Resume (PDF){cvRequired && <span className="text-destructive"> *</span>}
              </label>
              <div className="flex items-center gap-3">
                <label className="relative cursor-pointer h-9 px-3 bg-secondary text-secondary-foreground font-semibold text-xs rounded-xl hover:opacity-90 transition-opacity flex items-center gap-1.5 shrink-0">
                  <Upload size={14} />
                  {cvFile ? "Replace File" : "Choose PDF"}
                  <input
                    type="file"
                    accept="application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) setCvFile(f)
                    }}
                  />
                </label>
                <span className="text-xs text-muted-foreground truncate">
                  {cvFile ? cvFile.name : "No file selected"}
                </span>
              </div>
            </div>
          )}

          {visibleQuestions.length > 0 && (
            <div data-tour="intern-modal-questions" className="pt-2 border-t border-border">
              <CustomQuestionsFields
                questions={visibleQuestions}
                answers={answers}
                onChange={setAnswers}
                questionFiles={questionFiles}
                onFileChange={(qid, f) => setQuestionFiles((prev) => ({ ...prev, [qid]: f }))}
                labelClassName="text-xs font-medium text-foreground block mb-1"
              />
            </div>
          )}

          <DialogFooter className="mt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={loading}
              className="rounded-[10px]"
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={loading} data-tour="intern-modal-submit" className="font-semibold rounded-[10px]">
              {loading ? "Submitting..." : "Submit Application"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
