import { useState } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { Plus, ChevronRight, CloudUpload, Eye, Lock } from "lucide-react"
import { PaginationBar } from "@/components/ui/PaginationBar"
import { PageHeader, EmptyState, Spinner } from "@/components/ui/primitives"
import { DEFAULT_PAGE_SIZE } from "@/types/pagination"
import { Modal, Field, ModalActions, ConfirmDialog } from "@/pages/admin/components/common"
import { useToast } from "@/components/ui/toast"
import { useAuth } from "@/context/AuthContext"
import {
  listCoursesApi, createCourseApi, updateCourseApi, publishCourseApi, unpublishCourseApi, submitCourseForReviewApi, deleteCourseApi,
  listInstructorOptionsApi, getCoursesVideoBackendStatusApi, migrateCourseVideosToR2Api,
  type AdminCourse, type CourseKind, type CourseLevel, type CourseVideoBackend,
} from "@/api/lms_admin"

/** LMS course authoring (LM1-13) — the LM1-5 admin API's course list. Own
 * page, not bolted onto Cohorts.tsx (105 KB, three stale-prop bugs). */
export default function LmsCourses() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const toast = useToast()
  const { user, activeRole } = useAuth()
  const cannotPublish = activeRole === "lms_author" && !user?.author_can_publish
  const canViewAudit = activeRole === "admin" || activeRole === "operations"
  // Hide only when the backend explicitly says this org cannot author — a
  // missing flag (older backend / cached session) must not hide the button,
  // the create endpoint still enforces the grant.
  const canCreateCourse = activeRole !== "organization" || user?.org_can_author_courses !== false
  const [createOpen, setCreateOpen] = useState(false)
  const [accessTarget, setAccessTarget] = useState<AdminCourse | null>(null)

  const [deleteTarget, setDeleteTarget] = useState<AdminCourse | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [submittedCourseIds, setSubmittedCourseIds] = useState<Set<string>>(new Set())
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)

  const { data: courses = [], isLoading } = useQuery<AdminCourse[]>({
    queryKey: ["lms-admin-courses"],
    queryFn: listCoursesApi,
  })

  // Per-course R2/VPS video counts — separate query from the course list
  // itself so a slow/failed video-status join never blocks the page's main
  // content from rendering; a course with no entry here just shows no badge.
  const { data: videoBackendRows } = useQuery<CourseVideoBackend[]>({
    queryKey: ["lms-admin-courses-video-backend-status"],
    queryFn: getCoursesVideoBackendStatusApi,
  })
  const videoBackendByCourse = new Map((videoBackendRows ?? []).map((row) => [row.course_id, row]))

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["lms-admin-courses"] })

  const publishMutation = useMutation({
    mutationFn: (course: AdminCourse) =>
      course.is_published ? unpublishCourseApi(course.id) : publishCourseApi(course.id),
    onSuccess: invalidate,
    onError: (e: any) => toast.error(e?.response?.data?.detail ?? "Failed to update publish status"),
  })

  const submitReviewMutation = useMutation({
    mutationFn: (courseId: string) => submitCourseForReviewApi(courseId),
    onSuccess: (res, courseId) => {
      setSubmittedCourseIds((prev) => new Set(prev).add(courseId))
      toast.success(res.message || "Submitted for review! An administrator will review your course.")
    },
    onError: (e: any) => toast.error(e?.response?.data?.detail ?? "Failed to submit for review"),
  })

  const migrateMutation = useMutation({
    mutationFn: (courseId: string) => migrateCourseVideosToR2Api(courseId),
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ["lms-admin-courses-video-backend-status"] })
      toast.success(
        r.queued > 0
          ? `Queued ${r.queued} video${r.queued === 1 ? "" : "s"} for re-encode onto R2. Each one keeps playing its current version until its own encode finishes.`
          : r.still_processing > 0
            ? `Nothing queued — ${r.still_processing} video${r.still_processing === 1 ? " is" : "s are"} still on its first upload transcode. Try again once ${r.still_processing === 1 ? "it finishes" : "those finish"}.`
            : "Already on R2 — nothing to migrate.",
      )
    },
    onError: () => toast.error("Couldn't start the migration — try again."),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCourseApi(id),
    onSuccess: () => { setDeleteError(null); setDeleteTarget(null); invalidate() },
    onError: (e: any) => setDeleteError(e?.response?.data?.detail ?? "Failed to delete course"),
  })

  if (isLoading) return <Spinner />

  const totalPages = Math.max(1, Math.ceil(courses.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedCourses = courses.slice((safePage - 1) * pageSize, safePage * pageSize)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="LMS"
        action={
          canCreateCourse ? (
            <button
              onClick={() => setCreateOpen(true)}
              className="flex items-center gap-1.5 h-9 px-4 bg-primary text-primary-foreground text-sm font-medium rounded-xl hover:opacity-90 transition-colors"
            >
              <Plus size={14} /> New course
            </button>
          ) : undefined
        }
      />

      {courses.length === 0 ? (
        <EmptyState title="No courses yet" hint="Create one to start building content." />
      ) : (
        <div className="flex flex-col gap-2">
          {pagedCourses.map((course) => (
            <div
              key={course.id}
              onClick={() => void navigate({ to: `/lms-authoring/courses/${course.id}` })}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 p-4 bg-card border border-border rounded-2xl hover:border-muted-foreground/30 transition-colors cursor-pointer"
            >
              <div className="flex items-start sm:items-center gap-3 sm:gap-4 min-w-0 flex-1">
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-muted shrink-0 overflow-hidden flex items-center justify-center text-[10px] text-muted-foreground">
                  {course.image_url ? (
                    <img src={course.image_url} alt="" className="w-full h-full object-cover" />
                  ) : "No image"}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-medium text-foreground truncate">{course.title}</p>
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-full ${course.is_published ? "bg-green-500/15 text-green-600 dark:text-green-400" : "bg-muted text-muted-foreground"
                        }`}
                    >
                      {course.is_published ? "Published" : "Draft"}
                    </span>
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-full ${course.access_mode === "open"
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                          : course.access_mode === "paid"
                            ? "bg-primary/15 text-primary"
                            : "bg-muted text-muted-foreground"
                        }`}
                    >
                      {course.access_mode === "open"
                        ? "Open"
                        : course.access_mode === "paid"
                          ? `Paid${course.price_cents ? ` · $${(course.price_cents / 100).toFixed(2)}` : ""}`
                          : `Invite-only${course.price_cents ? ` · $${(course.price_cents / 100).toFixed(2)}` : ""}`}
                    </span>
                    {!course.is_published && course.submitted_for_review_at && (
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                        Pending Review
                      </span>
                    )}
                    {course.organization_name && (
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                        {course.organization_name}
                      </span>
                    )}
                    {course.can_edit === false && (
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                        Shared (Read-only)
                      </span>
                    )}
                    {course.average_rating !== undefined && course.average_rating !== null && (
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center gap-1">
                        ★ {course.average_rating.toFixed(1)}
                        {course.ratings_count ? <span className="opacity-75 font-normal">({course.ratings_count})</span> : null}
                      </span>
                    )}
                    {course.kind === "mission" && (
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary">Mission</span>
                    )}
                    {course.level && (
                      <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground capitalize">{course.level}</span>
                    )}
                    {course.track && <span className="text-xs text-muted-foreground">{course.track}</span>}
                  </div>
                  {course.description && <p className="text-xs text-muted-foreground truncate">{course.description}</p>}
                  {course.instructor_name && <p className="text-xs text-muted-foreground mt-0.5">Instructor: {course.instructor_name}</p>}
                  {(() => {
                    const backend = videoBackendByCourse.get(course.id)
                    if (!backend) return null
                    return (
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Video: {backend.r2 > 0 && <span className="text-emerald-600 dark:text-emerald-400">{backend.r2} on R2</span>}
                        {backend.r2 > 0 && backend.vps > 0 && " · "}
                        {backend.vps > 0 && <span className="text-amber-600 dark:text-amber-400">{backend.vps} still on VPS</span>}
                      </p>
                    )
                  })()}
                  {canViewAudit && (course.created_by_name || course.created_at) && (
                    <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-1 flex-wrap">
                      {course.created_by_name && (
                        <span>Created by <span className="text-foreground/80 font-medium">{course.created_by_name}</span></span>
                      )}
                      {course.created_by_name && course.created_at && <span>•</span>}
                      {course.created_at && (
                        <span>{new Date(course.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}</span>
                      )}
                    </div>
                  )}
                </div>
                <ChevronRight size={18} className="text-muted-foreground shrink-0 sm:hidden mt-0.5" />
              </div>

              <div
                className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap shrink-0 sm:ml-3 pt-2.5 sm:pt-0 border-t border-border/40 sm:border-t-0 justify-end"
                onClick={(e) => e.stopPropagation()}
              >
                {course.can_edit !== false && (
                  <button
                    onClick={() => setAccessTarget(course)}
                    title="Edit course access"
                    className="flex items-center gap-1 h-8 px-3 rounded-lg text-xs font-medium border border-border text-foreground hover:bg-muted transition-colors"
                  >
                    <Lock size={13} /> Access
                  </button>
                )}
                <button
                  onClick={() => void navigate({ to: `/learn/courses/${course.id}/learn`, search: { preview: true } as never })}
                  title="Preview course in student player"
                  className="flex items-center gap-1 h-8 px-3 rounded-lg text-xs font-medium border border-border text-foreground hover:bg-muted transition-colors"
                >
                  <Eye size={13} /> Preview
                </button>
                {course.can_edit !== false && (
                  <>
                    {(videoBackendByCourse.get(course.id)?.vps ?? 0) > 0 && (
                      <button
                        onClick={() => migrateMutation.mutate(course.id)}
                    disabled={migrateMutation.isPending}
                    title="Re-encode this course's VPS videos onto R2 — each keeps playing its current version until its own encode finishes"
                    className="flex items-center gap-1 h-8 px-3 rounded-lg text-xs font-medium border border-border text-foreground hover:bg-muted transition-colors disabled:opacity-50"
                  >
                    <CloudUpload size={13} /> Migrate to R2
                  </button>
                )}
                {cannotPublish ? (
                  course.is_published ? (
                    <span
                      title="Published and visible in catalog"
                      className="h-8 px-2.5 rounded-lg text-xs font-medium border border-border text-green-600 dark:text-green-400 flex items-center select-none cursor-default"
                    >
                      Published
                    </span>
                  ) : (
                    <button
                      onClick={() => submitReviewMutation.mutate(course.id)}
                      disabled={submitReviewMutation.isPending || Boolean(course.submitted_for_review_at || submittedCourseIds.has(course.id))}
                      title="Submit this course to administrators for review and publishing"
                      className="h-8 px-3 rounded-lg text-xs font-medium border border-amber-500/40 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 transition-colors disabled:opacity-60 flex items-center gap-1.5"
                    >
                      {Boolean(course.submitted_for_review_at || submittedCourseIds.has(course.id)) ? "Submitted for review" : "Submit for review"}
                    </button>
                  )
                ) : (
                  <button
                    onClick={() => publishMutation.mutate(course)}
                    disabled={publishMutation.isPending}
                    className="h-8 px-3 rounded-lg text-xs font-medium border border-border text-foreground hover:bg-muted transition-colors disabled:opacity-50"
                  >
                    {course.is_published ? "Unpublish" : "Publish"}
                  </button>
                )}

                <button
                  onClick={() => setDeleteTarget(course)}
                  className="h-8 px-3 rounded-lg text-xs font-medium text-red-600 hover:bg-red-500/10 transition-colors"
                >
                  Delete
                </button>
                  </>
                )}
                <ChevronRight size={16} className="text-muted-foreground ml-1 hidden sm:block" />
              </div>
            </div>
          ))}
          <PaginationBar
            page={safePage}
            pageSize={pageSize}
            total={courses.length}
            totalPages={totalPages}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="courses"
          />
        </div>
      )}

      {createOpen && (
        <CreateCourseModal
          onClose={() => setCreateOpen(false)}
          onSuccess={(course) => { invalidate(); setCreateOpen(false); void navigate({ to: `/lms-authoring/courses/${course.id}` }) }}
        />
      )}

      {accessTarget && (
        <EditCourseAccessModal
          course={accessTarget}
          onClose={() => setAccessTarget(null)}
          onSaved={() => {
            invalidate()
            setAccessTarget(null)
            toast.success("Course access updated")
          }}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Delete "${deleteTarget.title}"?`}
          description="Only possible if no student has ever enrolled. Unpublish it instead if you just want it hidden."
          confirmLabel="Delete"
          destructive
          pending={deleteMutation.isPending}
          error={deleteError}
          onCancel={() => { setDeleteTarget(null); setDeleteError(null) }}
          onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
        />
      )}
    </div>
  )
}

function CreateCourseModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: (course: AdminCourse) => void }) {
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const kind: CourseKind = "course"
  const [level, setLevel] = useState<CourseLevel | "">("")
  const [track, setTrack] = useState("")
  const [outcomes, setOutcomes] = useState<string[]>([""])
  const [instructorId, setInstructorId] = useState("")
  const [instructorTitle, setInstructorTitle] = useState("")
  const [accessMode, setAccessMode] = useState<"open" | "invite" | "paid">("open")
  const [priceDollars, setPriceDollars] = useState("")
  const [error, setError] = useState("")

  const { data: instructors = [] } = useQuery({ queryKey: ["lms-admin-instructors"], queryFn: listInstructorOptionsApi })

  const mutation = useMutation({
    mutationFn: () => createCourseApi({
      title: title.trim(), description: description.trim() || undefined, kind,
      level: level || undefined, track: track.trim() || undefined,
      outcomes: outcomes.map((o) => o.trim()).filter(Boolean),
      instructor_id: instructorId || undefined, instructor_title: instructorTitle.trim() || undefined,
      access_mode: accessMode,
      price_cents: accessMode === "paid" && priceDollars.trim() ? Math.round(Number(priceDollars) * 100) : undefined,
    }),
    onSuccess,
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Failed to create course"),
  })

  return (
    <Modal title="New course" onClose={onClose} maxWidth="sm:max-w-xl max-w-xl">
      <div className="flex flex-col gap-3">
        <Field label="Title">
          <input
            value={title} onChange={(e) => setTitle(e.target.value)} placeholder="CubeSat Basics" autoFocus
            className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
          />
        </Field>
        <Field label="Description (optional)">
          <textarea
            value={description} onChange={(e) => setDescription(e.target.value)} rows={3}
            className="w-full px-3 py-2 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors resize-none"
          />
        </Field>
        <div className={accessMode === "paid" ? "grid grid-cols-2 gap-3" : ""}>
          <Field label="Access">
            <select
              value={accessMode} onChange={(e) => setAccessMode(e.target.value as "open" | "invite" | "paid")}
              className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors cursor-pointer"
            >
              <option value="open">Open — anyone self-enrolls</option>
              <option value="invite">Invite-only — admin grant only</option>
              <option value="paid">Paid — Stripe Checkout</option>
            </select>
          </Field>
          {accessMode === "paid" && (
            <Field label="Price (USD)">
              <input
                value={priceDollars} onChange={(e) => setPriceDollars(e.target.value)}
                type="number" min="0" step="0.01" placeholder="49.00"
                className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
              />
            </Field>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Level (optional)">
            <select
              value={level} onChange={(e) => setLevel(e.target.value as CourseLevel | "")}
              className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors cursor-pointer"
            >
              <option value="">—</option>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
          </Field>
          <Field label="Track (optional)">
            <input
              value={track} onChange={(e) => setTrack(e.target.value)} placeholder="Spacecraft systems"
              className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
            />
          </Field>
        </div>
        <Field label="What you'll be able to do (optional)">
          <div className="flex flex-col gap-2">
            {outcomes.map((o, i) => (
              <div key={i} className="flex gap-2">
                <input
                  value={o} placeholder="Explain a power budget"
                  onChange={(e) => setOutcomes((prev) => prev.map((x, idx) => (idx === i ? e.target.value : x)))}
                  className="flex-1 h-9 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
                />
                <button
                  onClick={() => setOutcomes((prev) => prev.filter((_, idx) => idx !== i))}
                  disabled={outcomes.length === 1}
                  className="h-9 px-3 text-xs text-red-600 hover:bg-red-500/10 rounded-lg transition-colors disabled:opacity-30"
                >
                  Remove
                </button>
              </div>
            ))}
            <button
              onClick={() => setOutcomes((prev) => [...prev, ""])}
              className="h-8 px-3 border border-dashed border-border rounded-xl text-xs font-medium text-muted-foreground hover:bg-muted transition-colors w-fit"
            >
              + Add outcome
            </button>
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Instructor (optional)">
            <select
              value={instructorId} onChange={(e) => setInstructorId(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors cursor-pointer"
            >
              <option value="">—</option>
              {instructors.map((i) => <option key={i.id} value={i.id}>{i.full_name}</option>)}
            </select>
          </Field>
          <Field label="Instructor title (optional)">
            <input
              value={instructorTitle} onChange={(e) => setInstructorTitle(e.target.value)} placeholder="Lead Systems Engineer"
              className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
            />
          </Field>
        </div>
        {error && <p className="text-xs text-red-500">{error}</p>}
        <ModalActions
          onCancel={onClose} onConfirm={() => mutation.mutate()} loading={mutation.isPending}
          disabled={!title.trim() || (accessMode === "paid" && !(Number(priceDollars) > 0))}
          label="Create course"
        />
      </div>
    </Modal>
  )
}

function EditCourseAccessModal({
  course,
  onClose,
  onSaved,
}: {
  course: AdminCourse
  onClose: () => void
  onSaved: () => void
}) {
  const [accessMode, setAccessMode] = useState<"open" | "invite" | "paid">(course.access_mode)
  const [priceDollars, setPriceDollars] = useState(
    course.price_cents ? (course.price_cents / 100).toFixed(2) : "",
  )
  const [error, setError] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: () =>
      updateCourseApi(course.id, {
        access_mode: accessMode,
        price_cents:
          (accessMode === "paid" || accessMode === "invite") && priceDollars.trim() && Number(priceDollars) > 0
            ? Math.round(Number(priceDollars) * 100)
            : null,
      }),
    onSuccess: onSaved,
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Failed to update course access"),
  })

  return (
    <Modal title={`Course access — ${course.title}`} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Access">
            <select
              value={accessMode}
              onChange={(e) => setAccessMode(e.target.value as "open" | "invite" | "paid")}
              className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors cursor-pointer"
            >
              <option value="open">Open — anyone self-enrolls</option>
              <option value="invite">Invite-only — admin grant only</option>
              <option value="paid">Paid — Stripe Checkout</option>
            </select>
          </Field>
          {(accessMode === "paid" || accessMode === "invite") && (
            <Field label={accessMode === "invite" ? "Price (USD, optional)" : "Price (USD)"}>
              <input
                value={priceDollars}
                onChange={(e) => setPriceDollars(e.target.value)}
                type="number"
                min="0"
                step="0.01"
                placeholder="49.00"
                className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
              />
            </Field>
          )}
        </div>
        {error && <p className="text-xs text-red-500">{error}</p>}
        <ModalActions
          onCancel={onClose}
          onConfirm={() => mutation.mutate()}
          loading={mutation.isPending}
          disabled={accessMode === "paid" && !(Number(priceDollars) > 0)}
          label="Save"
        />
      </div>
    </Modal>
  )
}
