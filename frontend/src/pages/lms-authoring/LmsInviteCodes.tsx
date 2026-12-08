import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { isAxiosError } from "axios"
import { Check, ChevronDown, ChevronUp, Gift, Link2, Plus, Users, X } from "lucide-react"
import { PaginationBar } from "@/components/ui/PaginationBar"
import { PageHeader, EmptyState, Spinner } from "@/components/ui/primitives"
import { DEFAULT_PAGE_SIZE } from "@/types/pagination"
import { Modal, Field, ModalActions, ConfirmDialog } from "@/pages/admin/components/common"
import {
  listInviteCodesApi, createInviteCodeApi, updateInviteCodeApi, deleteInviteCodeApi,
  listInviteCodeGrantsApi, createInviteCodeGrantApi, deleteInviteCodeGrantApi,
  listCoursesApi, listLearningPathsApi,
  type InviteCode,
} from "@/api/lms_admin"
import { adminListBooksApi } from "@/api/lms_books"
import { getCohortsApi } from "@/api/sessions/cohorts"
import { getOrgCohortsApi } from "@/api/organizationPrograms"
import { useAuth } from "@/context/AuthContext"

function errorDetail(err: unknown, fallback: string): string {
  if (isAxiosError(err) && typeof err.response?.data?.detail === "string") return err.response.data.detail
  return fallback
}

/** Student invite codes (2026-08-13) — the gate on LMS signup, ported from
 * Madar where `invitation_codes` doubled as cohort identity ("Fall 2026
 * Batch"). Deliberately separate from the admin-only instructor codes at
 * /instructors/admin/invitations: same table, split by `kind`, so a school's
 * signup code can't also open the instructor application pipeline. */
export default function LmsInviteCodes() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [addOpen, setAddOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<InviteCode | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<InviteCode | null>(null)
  const [actionError, setActionError] = useState("")
  const [grantsOpenId, setGrantsOpenId] = useState<string | null>(null)
  const [copiedCode, setCopiedCode] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)

  const handleCopyLink = (code: string) => {
    const url = `${window.location.origin}/learn/invite/${code}`
    void navigator.clipboard.writeText(url).then(() => {
      setCopiedCode(code)
      setTimeout(() => {
        setCopiedCode((current) => (current === code ? null : current))
      }, 2000)
    })
  }

  const { data: codes = [], isLoading } = useQuery({
    queryKey: ["lms-admin-invite-codes"],
    queryFn: listInviteCodesApi,
  })
  const totalPages = Math.max(1, Math.ceil(codes.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedCodes = codes.slice((safePage - 1) * pageSize, safePage * pageSize)
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["lms-admin-invite-codes"] })

  const toggleMutation = useMutation({
    mutationFn: (code: InviteCode) => updateInviteCodeApi(code.id, { is_active: !code.is_active }),
    onSuccess: () => { setActionError(""); invalidate() },
    onError: (e) => setActionError(errorDetail(e, "Couldn't update this code")),
  })
  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteInviteCodeApi(id),
    onSuccess: () => { setActionError(""); setDeleteTarget(null); invalidate() },
    onError: (e) => setActionError(errorDetail(e, "Couldn't delete this code")),
  })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Invite codes"
        action={
          <button
            data-tour="invite-new-code-btn"
            onClick={() => setAddOpen(true)}
            className="flex items-center gap-1.5 h-9 px-4 bg-primary text-primary-foreground text-sm font-medium rounded-xl hover:opacity-90 transition-colors"
          >
            <Plus size={14} /> New code
          </button>
        }
      />

      {actionError && <p className="text-sm text-red-500">{actionError}</p>}

      {isLoading ? (
        <Spinner />
      ) : codes.length === 0 ? (
        <EmptyState
          title="No invite codes yet"
          hint="Create one and share it with a school or cohort — nobody can sign up as a student without one."
        />
      ) : (
        <div className="flex flex-col gap-2">
          {pagedCodes.map((c) => {
            const isExpired = !!c.expires_at && new Date(c.expires_at).getTime() < Date.now()
            return (
              <div key={c.id} className="flex flex-col bg-card border border-border rounded-2xl overflow-hidden">
                <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-sm font-semibold text-foreground">{c.code}</span>
                      {isExpired ? (
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30">
                          Expired
                        </span>
                      ) : (
                        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${c.is_active
                          ? "bg-green-500/15 text-green-600 dark:text-green-400"
                          : "bg-muted text-muted-foreground"
                          }`}>
                          {c.is_active ? "Active" : "Inactive"}
                        </span>
                      )}
                      {c.kind === "observer" && (
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">
                          Observer batch
                        </span>
                      )}
                      {c.label && <span className="text-sm text-muted-foreground">{c.label}</span>}
                    </div>
                    <div className="text-xs text-muted-foreground mt-1 flex items-center gap-1.5 flex-wrap">
                      <span>{c.signups} signed up · {c.used_count}/{c.max_uses} uses</span>
                      {c.used_count >= c.max_uses && (
                        <span className="text-amber-600 dark:text-amber-400">· Limit reached</span>
                      )}
                      {c.expires_at && (
                        <span className={isExpired ? "text-red-600 dark:text-red-400 font-medium" : "text-muted-foreground"}>
                          · {isExpired ? "Expired on" : "Expires"} {new Date(c.expires_at).toLocaleDateString(undefined, {
                            month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit",
                          })}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 flex-wrap sm:flex-nowrap sm:shrink-0">
                    <button
                      onClick={() => handleCopyLink(c.code)}
                      className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium text-muted-foreground hover:bg-muted transition-colors"
                      title="Copy shareable link"
                    >
                      {copiedCode === c.code ? (
                        <>
                          <Check size={13} className="text-green-600 dark:text-green-400" />
                          <span className="text-green-600 dark:text-green-400 font-medium">Copied!</span>
                        </>
                      ) : (
                        <>
                          <Link2 size={13} /> Copy link
                        </>
                      )}
                    </button>
                    {c.signups > 0 && (
                      <button
                        onClick={() => void navigate({
                          to: "/lms-authoring/students",
                          search: { invite_code: c.code } as never,
                        })}
                        className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium text-muted-foreground hover:bg-muted transition-colors"
                        title="See the students who signed up with this code"
                      >
                        <Users size={13} /> Students
                      </button>
                    )}
                    <button
                      onClick={() => setGrantsOpenId(grantsOpenId === c.id ? null : c.id)}
                      className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium text-muted-foreground hover:bg-muted transition-colors"
                      title="Free courses/paths this code's students get"
                    >
                      <Gift size={13} /> Grants
                      {grantsOpenId === c.id ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    </button>
                    <button
                      onClick={() => toggleMutation.mutate(c)}
                      disabled={toggleMutation.isPending}
                      className="h-8 px-3 rounded-lg text-xs font-medium text-muted-foreground hover:bg-muted transition-colors disabled:opacity-50"
                    >
                      {c.is_active ? "Deactivate" : "Activate"}
                    </button>
                    <button
                      onClick={() => { setActionError(""); setEditTarget(c) }}
                      className="h-8 px-3 rounded-lg text-xs font-medium text-foreground hover:bg-muted transition-colors"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => { setActionError(""); setDeleteTarget(c) }}
                      className="h-8 px-3 rounded-lg text-xs font-medium text-red-600 hover:bg-red-500/10 transition-colors"
                    >
                      Delete
                    </button>
                  </div>
                </div>
                {grantsOpenId === c.id && <GrantsPanel code={c} />}
              </div>
            )
          })}
          <PaginationBar
            page={safePage}
            pageSize={pageSize}
            total={codes.length}
            totalPages={totalPages}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="invite codes"
          />
        </div>
      )}

      {addOpen && (
        <InviteCodeModal
          onClose={() => setAddOpen(false)}
          onSuccess={() => { invalidate(); setAddOpen(false) }}
        />
      )}
      {editTarget && (
        <InviteCodeModal
          existing={editTarget}
          onClose={() => setEditTarget(null)}
          onSuccess={() => { invalidate(); setEditTarget(null) }}
        />
      )}
      {deleteTarget && (
        <ConfirmDialog
          title={`Delete code "${deleteTarget.code}"?`}
          description={
            deleteTarget.signups > 0
              ? `${deleteTarget.signups} student(s) signed up with this code — it can't be deleted. Deactivate it instead so no new signups use it.`
              : "Nobody has used this code, so it can be removed cleanly."
          }
          confirmLabel="Delete"
          destructive
          pending={deleteMutation.isPending}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
        />
      )}
    </div>
  )
}

/** Free courses/paths a code batch gets, applied immediately to every
 * account that's ever used the code and to every future signup on it
 * (2026-08-21) — the code IS the batch, same string-match the page above
 * already filters students by. Removing a grant only stops it applying
 * going forward; it never revokes access already granted. */
function GrantsPanel({ code }: { code: InviteCode }) {
  const { currentUser } = useAuth()
  const isOrg = currentUser?.role === "organization"
  const queryClient = useQueryClient()
  const [pickerType, setPickerType] = useState<"course" | "path" | "program" | "book">("course")
  const [pickerId, setPickerId] = useState("")
  const [pickerEditionId, setPickerEditionId] = useState("")
  const [error, setError] = useState("")

  const { data: grants = [], isLoading } = useQuery({
    queryKey: ["lms-admin-invite-code-grants", code.id],
    queryFn: () => listInviteCodeGrantsApi(code.id),
  })
  const { data: courses = [] } = useQuery({ queryKey: ["lms-admin-courses"], queryFn: listCoursesApi })
  const { data: paths = [] } = useQuery({ queryKey: ["lms-admin-learning-paths"], queryFn: listLearningPathsApi })
  const { data: books = [] } = useQuery({ queryKey: ["lms-admin-books"], queryFn: adminListBooksApi })
  // "program" grants store a cohort_id (see InviteCodeGrant's own comment
  // — an LmsProgram is never assigned on its own, only resolved from a
  // cohort), so the picker offers cohorts, not programs.
  const { data: cohorts = [] } = useQuery<Array<{ id: string; name: string; program_name?: string | null }>>({
    queryKey: [isOrg ? "org-cohorts-all" : "sessions-cohorts-all"],
    queryFn: async () => (isOrg ? getOrgCohortsApi() : getCohortsApi()),
  })
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["lms-admin-invite-code-grants", code.id] })

  const grantedCourseIds = new Set(grants.filter((g) => g.course_id).map((g) => g.course_id))
  const grantedPathIds = new Set(grants.filter((g) => g.learning_path_id).map((g) => g.learning_path_id))
  const grantedCohortIds = new Set(grants.filter((g) => g.cohort_id).map((g) => g.cohort_id))
  const grantedBookIds = new Set(grants.filter((g) => g.book_id).map((g) => g.book_id))
  const availableCourses = courses.filter((c) => !grantedCourseIds.has(c.id))
  const availablePaths = paths.filter((p) => !grantedPathIds.has(p.id))
  const availableCohorts = cohorts.filter((c) => !grantedCohortIds.has(c.id))
  const availableBooks = books.filter((b) => !grantedBookIds.has(b.id))

  const selectedBookForGrant = pickerType === "book" ? books.find((b) => b.id === pickerId) : undefined

  const addMutation = useMutation({
    mutationFn: () => createInviteCodeGrantApi(
      code.id,
      pickerType === "course" ? { course_id: pickerId }
        : pickerType === "path" ? { learning_path_id: pickerId }
          : pickerType === "book" ? { book_id: pickerId, ...(pickerEditionId ? { book_edition_id: pickerEditionId } : {}) }
            : { cohort_id: pickerId },
    ),
    onSuccess: () => { setError(""); setPickerId(""); setPickerEditionId(""); invalidate() },
    onError: (e) => setError(isAxiosError(e) && typeof e.response?.data?.detail === "string" ? e.response.data.detail : "Couldn't add that grant"),
  })
  const removeMutation = useMutation({
    mutationFn: (grantId: string) => deleteInviteCodeGrantApi(code.id, grantId),
    onSuccess: invalidate,
  })

  return (
    <div className="flex flex-col gap-3 px-4 pb-4 pt-1 border-t border-border bg-muted/30">
      <p className="text-xs text-muted-foreground">
        Everyone who's used {code.code} — new or existing — gets these for free, no checkout involved.
      </p>

      {isLoading ? (
        <p className="text-xs text-muted-foreground">Loading grants…</p>
      ) : grants.length === 0 ? (
        <p className="text-xs text-muted-foreground">No free courses, paths, books, or programs attached yet.</p>
      ) : (
        <div className="flex flex-col gap-1">
          {grants.map((g) => (
            <div key={g.id} className="flex items-center justify-between gap-2 h-8 px-2 text-sm bg-card border border-border rounded-lg">
              <span className="truncate">
                {g.product_type === "course" ? g.course_title
                  : g.product_type === "learning_path" ? g.learning_path_title
                    : g.product_type === "book"
                      ? (g.book_edition_title ? `${g.book_title} (${g.book_edition_title})` : g.book_title)
                      : g.lms_program_name ? `${g.lms_program_name} (${g.cohort_name})` : g.cohort_name}
                <span className="ml-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {g.product_type === "course" ? "Course" : g.product_type === "learning_path" ? "Path" : g.product_type === "book" ? "Book" : "Program"}
                </span>
              </span>
              <button
                onClick={() => removeMutation.mutate(g.id)}
                disabled={removeMutation.isPending}
                className="shrink-0 text-muted-foreground hover:text-red-600 transition-colors disabled:opacity-50"
                title="Stop granting this — doesn't revoke access already given"
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <select
          value={pickerType}
          onChange={(e) => {
            setPickerType(e.target.value as "course" | "path" | "program" | "book")
            setPickerId("")
            setPickerEditionId("")
          }}
          className="w-auto shrink-0 h-9 px-2 border border-border bg-card text-foreground rounded-lg text-xs focus:outline-none focus:border-primary transition-colors cursor-pointer"
        >
          <option value="course">Course</option>
          <option value="path">Path</option>
          <option value="book">Book</option>
          <option value="program">Program</option>
        </select>
        <select
          value={pickerId}
          onChange={(e) => {
            setPickerId(e.target.value)
            setPickerEditionId("")
          }}
          className="flex-1 min-w-[160px] h-9 px-2 border border-border bg-card text-foreground rounded-lg text-xs focus:outline-none focus:border-primary transition-colors cursor-pointer"
        >
          <option value="">
            {pickerType === "course" ? "Add a course…" : pickerType === "path" ? "Add a path…" : pickerType === "book" ? "Add a book…" : "Add a cohort's program…"}
          </option>
          {pickerType === "course" && availableCourses.map((item) => (
            <option key={item.id} value={item.id}>{item.title}</option>
          ))}
          {pickerType === "path" && availablePaths.map((item) => (
            <option key={item.id} value={item.id}>{item.title}</option>
          ))}
          {pickerType === "book" && availableBooks.map((item) => (
            <option key={item.id} value={item.id}>{item.title}</option>
          ))}
          {pickerType === "program" && availableCohorts.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        {pickerType === "book" && selectedBookForGrant && (selectedBookForGrant.editions?.length ?? 0) > 0 && (
          <select
            value={pickerEditionId}
            onChange={(e) => setPickerEditionId(e.target.value)}
            className="w-auto shrink-0 h-9 px-2 border border-border bg-card text-foreground rounded-lg text-xs focus:outline-none focus:border-primary transition-colors cursor-pointer"
          >
            <option value="">Full book</option>
            {(selectedBookForGrant.editions ?? []).map((ed) => (
              <option key={ed.id} value={ed.id}>{ed.title} ({ed.chapter_keys.length} ch)</option>
            ))}
          </select>
        )}
        <button
          onClick={() => pickerId && addMutation.mutate()}
          disabled={!pickerId || addMutation.isPending}
          className="flex items-center gap-1 h-9 px-3 bg-primary text-primary-foreground text-xs font-medium rounded-lg hover:opacity-90 transition-colors disabled:opacity-50"
        >
          <Plus size={13} /> Grant
        </button>
      </div>
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  )
}

function toInputDatetime(isoStr?: string | null): string {
  if (!isoStr) return ""
  const d = new Date(isoStr)
  if (isNaN(d.getTime())) return ""
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function InviteCodeModal({ existing, onClose, onSuccess }: {
  existing?: InviteCode; onClose: () => void; onSuccess: () => void
}) {
  const [code, setCode] = useState(existing?.code ?? "")
  const [label, setLabel] = useState(existing?.label ?? "")
  const [maxUses, setMaxUses] = useState(String(existing?.max_uses ?? 30))
  const [kind, setKind] = useState<"student" | "observer">(existing?.kind === "observer" ? "observer" : "student")
  const [expiresAt, setExpiresAt] = useState(toInputDatetime(existing?.expires_at))
  const [error, setError] = useState("")

  // A code that's already been used can't be renamed (the server refuses —
  // students carry the literal string, not a reference), so don't offer it.
  const codeLocked = !!existing && existing.signups > 0

  const mutation = useMutation({
    mutationFn: () => {
      const payload = {
        label: label.trim() || null,
        max_uses: Number(maxUses) || 30,
        kind,
        expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
      }
      return existing
        ? updateInviteCodeApi(existing.id, codeLocked ? payload : { ...payload, code: code.trim().toUpperCase() })
        : createInviteCodeApi({ ...payload, code: code.trim().toUpperCase() })
    },
    onSuccess,
    onError: (e) => setError(errorDetail(e, "Couldn't save this code")),
  })

  return (
    <Modal title={existing ? "Edit invite code" : "New invite code"} onClose={onClose}>
      <div className="flex flex-col gap-3">
        {!existing && (
          <Field label="Code purpose">
            <div className="flex items-center p-1 bg-muted/60 border border-border rounded-xl text-xs w-fit">
              <button
                type="button"
                onClick={() => setKind("student")}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${kind === "student" ? "bg-background text-foreground shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
                  }`}
              >
                Student batch
              </button>
              <button
                type="button"
                onClick={() => setKind("observer")}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${kind === "observer" ? "bg-background text-indigo-600 dark:text-indigo-400 shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
                  }`}
              >
                Observer / Tester batch
              </button>
            </div>
            <p className="text-[11px] text-muted-foreground mt-1">
              {kind === "observer"
                ? "Signups on this code get the observer role (testing student view, observer toolbar, resets, partitioned from official analytics)."
                : "Standard student signups with full cohort learning flow."}
            </p>
          </Field>
        )}
        <Field label="Code">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="FALL26"
            autoFocus={!existing}
            disabled={codeLocked}
            className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm font-mono focus:outline-none focus:border-primary transition-colors disabled:opacity-60"
          />
        </Field>
        {codeLocked && (
          <p className="text-xs text-muted-foreground -mt-2">
            {existing!.signups} student(s) already signed up with this code, so it can't be renamed — change the
            batch name instead.
          </p>
        )}
        <Field label="Batch name (optional)">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Fall 2026 Batch"
            className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
          />
        </Field>
        <Field label="Expiry date & time (optional)">
          <div className="flex gap-2 items-center">
            <input
              type="datetime-local"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="flex-1 h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors cursor-pointer"
            />
            {expiresAt && (
              <button
                type="button"
                onClick={() => setExpiresAt("")}
                className="h-10 px-3 text-xs text-muted-foreground hover:text-foreground border border-border bg-card rounded-xl hover:bg-muted transition-colors"
                title="Clear expiry (perpetual)"
              >
                Clear
              </button>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground mt-1">
            After this date, the invite link becomes invalid and students who used it lose access to granted courses and programs.
          </p>
        </Field>
        <Field label="Max uses">
          <input
            value={maxUses}
            onChange={(e) => setMaxUses(e.target.value.replace(/[^0-9]/g, ""))}
            inputMode="numeric"
            className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
          />
        </Field>
        {error && <p className="text-xs text-red-500">{error}</p>}
        <ModalActions
          onCancel={onClose}
          onConfirm={() => mutation.mutate()}
          loading={mutation.isPending}
          disabled={!code.trim()}
          label={existing ? "Save changes" : "Create code"}
        />
      </div>
    </Modal>
  )
}
