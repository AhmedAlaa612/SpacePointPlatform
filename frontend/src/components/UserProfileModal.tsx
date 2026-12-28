import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useNavigate } from "@tanstack/react-router"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { X, FileText, ExternalLink, CreditCard, Trash2, Download } from "lucide-react"
import { useAuth } from "@/context/AuthContext"
import { getUserProfileApi, getUserStatsApi } from "@/api/auth"
import { getInstructorPerformanceApi } from "@/api/instructor_assessment"
import { getUserDossierApi, getUserIdCardApi, downloadUserDocumentsZipApi, type DossierItem } from "@/api/admin/users"
import { deleteGeneratedDocumentApi } from "@/api/documents"
import { deleteCertificateApi } from "@/api/instructors/payments_admin"
import { ROLE_LABEL } from "@/types/shared"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { useToast } from "@/components/ui/toast"
import { ROLE_BADGE, AmbassadorCard, TeacherCard, InstructorCard, StudentCard } from "@/components/ProfileStatsCards"
import { InstructorPaymentHistoryPanel } from "@/components/InstructorPaymentHistoryPanel"
import { getCountries } from "@/lib/countries"

const DELETABLE_CATEGORIES: Record<string, (id: string) => Promise<unknown>> = {
  Documents: deleteGeneratedDocumentApi,
  Certificates: deleteCertificateApi,
}

function IdCardDialog({ userId, role, onClose }: { userId: string; role: string; onClose: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["admin-user-id-card", userId, role],
    queryFn: () => getUserIdCardApi(userId, role),
  })
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-md p-4" onClick={onClose}>
      <div className="bg-card border border-border rounded-2xl p-5 max-w-xl w-full flex flex-col gap-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between pb-2 border-b border-border">
          <div>
            <p className="text-base font-bold text-foreground">Official ID Card — {role.toUpperCase()}</p>
            <p className="text-xs text-muted-foreground">{data?.card_id ?? "Loading ID..."}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted"><X size={18} /></button>
        </div>
        {isLoading ? (
          <div className="py-16 flex justify-center"><div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {data?.front_b64 ? (
              <div>
                <p className="text-xs font-semibold text-muted-foreground mb-1.5 uppercase tracking-wider">Front Side</p>
                <img src={`data:image/png;base64,${data.front_b64}`} alt="Front" className="w-full rounded-xl border border-border shadow-md" />
              </div>
            ) : null}
            {data?.back_b64 ? (
              <div>
                <p className="text-xs font-semibold text-muted-foreground mb-1.5 uppercase tracking-wider">Back Side</p>
                <img src={`data:image/png;base64,${data.back_b64}`} alt="Back" className="w-full rounded-xl border border-border shadow-md" />
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}

function DossierSection({
  userId,
  downloading,
  onDownloadZip,
  highlightCategory,
  focusDossier,
}: {
  userId: string
  downloading?: boolean
  onDownloadZip?: () => void
  highlightCategory?: string
  focusDossier?: boolean
}) {
  const [cardView, setCardView] = useState<string | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const focusRef = useRef<HTMLDivElement>(null)
  const qc = useQueryClient()
  const { data, isLoading } = useQuery({
    queryKey: ["admin-user-dossier", userId],
    queryFn: () => getUserDossierApi(userId),
  })

  const deleteItem = useMutation({
    mutationFn: ({ category, id }: { category: string; id: string }) => DELETABLE_CATEGORIES[category](id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-user-dossier", userId] }),
  })

  const groups = (data?.items ?? []).reduce<Record<string, DossierItem[]>>((acc, item) => {
    (acc[item.category] ??= []).push(item)
    return acc
  }, {})

  useEffect(() => {
    if (isLoading) return
    if (focusRef.current) {
      focusRef.current.scrollIntoView({ behavior: "smooth", block: "center" })
    } else if (focusDossier && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: "smooth", block: "center" })
    }
  }, [isLoading, highlightCategory, focusDossier, userId])

  const isHighlighted = (category: string) =>
    !!highlightCategory && category.toLowerCase().includes(highlightCategory.toLowerCase())

  return (
    <Card ref={cardRef} className={focusDossier && !highlightCategory ? "ring-1 ring-primary/50" : undefined}>
      <CardContent className="p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Documents</p>
          {onDownloadZip && (
            <Button
              size="sm"
              variant="outline"
              disabled={downloading}
              onClick={onDownloadZip}
              className="h-7 text-xs gap-1.5"
              title="Download all uploaded documents in a zip file"
            >
              {downloading ? (
                <span className="w-3 h-3 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              ) : (
                <Download size={12} />
              )}
              Download ZIP
            </Button>
          )}
        </div>
        {isLoading ? (
          <div className="py-4 flex justify-center"><div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>
        ) : Object.keys(groups).length === 0 ? (
          <p className="text-sm text-muted-foreground italic">No documents on file.</p>
        ) : (
          Object.entries(groups).map(([category, items]) => {
            const highlighted = isHighlighted(category)
            return (
              <div
                key={category}
                ref={highlighted ? focusRef : undefined}
                className={
                  highlighted
                    ? "flex flex-col gap-1.5 rounded-xl p-2 -mx-2 bg-primary/5 ring-1 ring-primary/40"
                    : "flex flex-col gap-1.5"
                }
              >
                <p className="text-[11px] font-semibold text-muted-foreground">{category}</p>
                {items.map((item, i) => (
                  <div key={i} className="flex items-center gap-2 text-sm px-2.5 py-1.5 rounded-lg bg-muted/50">
                    {category === "ID Cards" ? <CreditCard size={14} className="text-muted-foreground shrink-0" /> : <FileText size={14} className="text-muted-foreground shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <p className="text-foreground truncate">{item.label}</p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {[item.meta, item.date ? new Date(item.date).toLocaleDateString() : null].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    {category === "ID Cards" && item.url ? (
                      <button
                        onClick={() => setCardView(new URL(item.url!, window.location.origin).searchParams.get("role") ?? "")}
                        className="p-1 rounded text-muted-foreground hover:text-primary shrink-0"
                      >
                        <ExternalLink size={14} />
                      </button>
                    ) : item.url ? (
                      <a href={item.url} target="_blank" rel="noreferrer" className="p-1 rounded text-muted-foreground hover:text-primary shrink-0">
                        <ExternalLink size={14} />
                      </a>
                    ) : null}
                    {item.id && DELETABLE_CATEGORIES[category] ? (
                      <button
                        onClick={() => {
                          if (confirm("Are you sure you want to delete this document permanently?")) {
                            deleteItem.mutate({ category, id: item.id! })
                          }
                        }}
                        disabled={deleteItem.isPending}
                        className="p-1 rounded text-muted-foreground hover:text-destructive shrink-0"
                      >
                        <Trash2 size={14} />
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            )
          })
        )}
      </CardContent>
      {cardView && <IdCardDialog userId={userId} role={cardView} onClose={() => setCardView(null)} />}
    </Card>
  )
}

interface Props {
  userId: string
  onClose: () => void
  highlightCategory?: string
  focusDossier?: boolean
  onOpenLetter?: (letterId: string) => void
}

export function UserProfileModal({ userId, onClose, highlightCategory, focusDossier, onOpenLetter }: Props) {
  const { activeRole } = useAuth()
  const navigate = useNavigate()
  const isOpsView = activeRole === "operations"

  const { data: user, isLoading: loadingUser } = useQuery({
    queryKey: ["user-profile", userId],
    queryFn: () => getUserProfileApi(userId),
  })

  const roles = user?.roles ?? []
  const isAmbassador = roles.includes("ambassador")
  const isTeacher = roles.includes("teacher")
  const isInstructor = roles.includes("instructor") || roles.includes("facilitator")
  const canAccessOpsProfile = (isOpsView || activeRole === "admin") && isInstructor

  const { data: stats, isLoading: loadingStats } = useQuery({
    queryKey: ["user-stats", userId],
    queryFn: () => getUserStatsApi(userId),
    // Every role's stats come from this one endpoint, so gating it by role
    // means adding a role to the endpoint does nothing until someone
    // remembers to add it here too — which is exactly what happened to
    // students. `!!user` is the only condition that belongs here.
    enabled: !!user,
  })

  const { data: opsPerf } = useQuery({
    queryKey: ["instructor-performance", userId],
    queryFn: () => getInstructorPerformanceApi(userId),
    enabled: canAccessOpsProfile && !!user,
    retry: false,
  })

  const openOpsProfile = () => {
    onClose()
    void navigate({ to: `/operations/instructors/${userId}` })
  }

  const isLoading = loadingUser || loadingStats
  const [downloading, setDownloading] = useState(false)
  const toast = useToast()

  const handleDownloadZip = async () => {
    try {
      setDownloading(true)
      await downloadUserDocumentsZipApi(userId, user?.full_name)
      toast.success("Downloaded documents zip successfully")
    } catch (err: any) {
      toast.error(err.message || "Failed to download documents")
    } finally {
      setDownloading(false)
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="bg-background w-full max-w-lg h-screen flex flex-col shadow-2xl border-l border-border">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <p className="text-sm font-semibold text-foreground">Profile</p>
          <div className="flex items-center gap-2">
            {canAccessOpsProfile && (
              <Button
                size="sm"
                variant="outline"
                onClick={openOpsProfile}
                className="h-8 text-xs gap-1.5"
              >
                <ExternalLink size={13} />
                Performance
              </Button>
            )}
            {!isOpsView && (
              <Button
                size="sm"
                variant="outline"
                disabled={downloading || isLoading || !user}
                onClick={handleDownloadZip}
                className="h-8 text-xs gap-1.5"
                title="Download all uploaded documents in a zip file"
              >
                {downloading ? (
                  <span className="w-3.5 h-3.5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Download size={13} />
                )}
                Download Documents (.zip)
              </Button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted transition-colors"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto">
          <div className="p-5 flex flex-col gap-4">
            {isLoading ? (
              <div className="flex items-center justify-center py-16">
                <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              </div>
            ) : !user ? (
              <p className="text-sm text-muted-foreground text-center py-8">User not found</p>
            ) : (
              <>
                {/* Identity */}
                <Card>
                  <CardContent className="p-5 flex items-center gap-5">
                    <div className="w-20 h-20 rounded-full bg-muted border-2 border-border flex items-center justify-center text-xl font-bold text-foreground overflow-hidden shrink-0">
                      {user.photo_url ? (
                        <img src={user.photo_url} alt={user.full_name} className="w-full h-full object-cover" />
                      ) : (
                        user.full_name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-lg font-bold text-foreground truncate">{user.full_name}</p>
                        {user.card_id && (
                          <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary shrink-0">
                            {user.card_id}
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground truncate">{user.email}</p>
                      {!roles.includes("organization") && user.affiliation_name && (
                        <p className="text-xs text-muted-foreground mt-0.5 truncate">{user.affiliation_name}</p>
                      )}
                      {!roles.includes("organization") && !user.affiliation_name && !user.organization_name && user.country && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {getCountries().find((c) => c.code === user.country)?.name ?? user.country}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {roles.map((r) => (
                          <span key={r} className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${ROLE_BADGE[r] ?? "bg-muted text-foreground"}`}>
                            {ROLE_LABEL[r] ?? r}
                          </span>
                        ))}
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Organization Info — strictly for partner organization accounts/members */}
                {(roles.includes("organization") || (user.org_roles && user.org_roles.length > 0)) && user.organization_name && (
                  <Card>
                    <CardContent className="p-5 flex flex-col gap-3">
                      <p className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Organization Profile</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Organization Name</p>
                          <p className="text-foreground font-semibold">{user.organization_name || <span className="text-muted-foreground italic">Not set</span>}</p>
                        </div>
                        {user.organization_name_arabic && (
                          <div>
                            <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Arabic Name</p>
                            <p className="text-foreground">{user.organization_name_arabic}</p>
                          </div>
                        )}
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Organization Type</p>
                          <p className="text-foreground capitalize">{user.organization_type || <span className="text-muted-foreground italic">Not set</span>}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Country</p>
                          <p className="text-foreground">
                            {(() => {
                              const code = user.organization_country || user.country
                              if (!code) return <span className="text-muted-foreground italic">Not set</span>
                              return getCountries().find((c) => c.code === code)?.name ?? code
                            })()}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">City</p>
                          <p className="text-foreground">{user.organization_city || user.city_other || <span className="text-muted-foreground italic">Not set</span>}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Contact Person</p>
                          <p className="text-foreground">{user.full_name}</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* Account info */}
                <Card>
                  <CardContent className="p-5 flex flex-col gap-3">
                    <p className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Account info</p>
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div>
                        <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Email</p>
                        <p className="text-foreground truncate">{user.email}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">WhatsApp</p>
                        <p className="text-foreground">{user.phone ?? <span className="text-muted-foreground italic">Not set</span>}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Status</p>
                        <p className={`font-medium ${user.status === "active" ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}`}>
                          {user.status}
                        </p>
                      </div>
                      {!roles.includes("organization") && (
                        <>
                          <div>
                            <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Affiliation</p>
                            <p className="text-foreground">
                              {user.affiliation_name || <span className="text-muted-foreground italic">Not set</span>}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Nationality</p>
                            <p className="text-foreground">
                              {user.nationality || <span className="text-muted-foreground italic">Not set</span>}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Date of Birth</p>
                            <p className="text-foreground">
                              {user.birthdate || user.date_of_birth ? (
                                new Date(user.birthdate || user.date_of_birth!).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
                              ) : (
                                <span className="text-muted-foreground italic">Not set</span>
                              )}
                            </p>
                          </div>
                        </>
                      )}
                      {user.created_at && (
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Member since</p>
                          <p className="text-foreground">
                            {new Date(user.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}
                          </p>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Internship Profile */}
                {user.intern_profile && (
                  <Card>
                    <CardContent className="p-5 flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Internship Details</p>
                        {user.intern_profile.ref_number && (
                          <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-primary/10 text-primary">
                            Ref {user.intern_profile.ref_number}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">University ID</p>
                          <p className="text-foreground font-mono">
                            {user.intern_profile.university_id_number || user.student_id || <span className="text-muted-foreground italic font-sans">Not set</span>}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Department</p>
                          <p className="text-foreground">{user.intern_profile.department || <span className="text-muted-foreground italic">Not set</span>}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Start Date</p>
                          <p className="text-foreground">{user.intern_profile.start_date || <span className="text-muted-foreground italic">Not set</span>}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Duration / Hours</p>
                          <p className="text-foreground">
                            {user.intern_profile.duration_weeks != null
                              ? `${user.intern_profile.duration_weeks} wks${user.intern_profile.hours_per_week != null ? ` · ${user.intern_profile.hours_per_week}h/wk` : ""}`
                              : <span className="text-muted-foreground italic">Not set</span>}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Accepted / Letter Date</p>
                          <p className="text-foreground">{user.intern_profile.letter_date || <span className="text-muted-foreground italic">Not set</span>}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Work City</p>
                          <p className="text-foreground">{user.intern_profile.work_city_name || <span className="text-muted-foreground italic">Not set</span>}</p>
                        </div>
                        {user.intern_profile.supervisor_name && (
                          <div className="sm:col-span-2">
                            <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Supervisor</p>
                            <p className="text-foreground">
                              {user.intern_profile.supervisor_name}
                              {user.intern_profile.supervisor_email ? ` · ${user.intern_profile.supervisor_email}` : ""}
                              {user.intern_profile.supervisor_phone ? ` · ${user.intern_profile.supervisor_phone}` : ""}
                            </p>
                          </div>
                        )}
                      </div>
                      {(user.intern_profile.letter_url || user.intern_profile.signed_letter_url) && (
                        <div className="flex flex-wrap gap-3 pt-2 border-t border-border text-xs">
                          {user.intern_profile.letter_url && (
                            <a
                              href={user.intern_profile.letter_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-primary hover:underline inline-flex items-center gap-1"
                            >
                              <FileText size={13} /> View Offer Letter <ExternalLink size={11} />
                            </a>
                          )}
                          {user.intern_profile.signed_letter_url && (
                            <a
                              href={user.intern_profile.signed_letter_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                            >
                              <FileText size={13} /> Signed Letter
                              {user.intern_profile.letter_signed_at ? ` (${new Date(user.intern_profile.letter_signed_at).toLocaleDateString()})` : ""}
                              <ExternalLink size={11} />
                            </a>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}

                {/* Instructor Details */}
                {(isInstructor || user.nationality || user.work_status || user.graduated_university || user.fluent_languages?.length) && (
                  <Card>
                    <CardContent className="p-5 flex flex-col gap-3">
                      <p className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Instructor Details</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Nationality</p>
                          <p className="text-foreground">{user.nationality || <span className="text-muted-foreground italic">Not set</span>}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Work Status</p>
                          <p className="text-foreground">{user.work_status || <span className="text-muted-foreground italic">Not set</span>}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Graduated University</p>
                          <p className="text-foreground">{user.graduated_university || <span className="text-muted-foreground italic">Not set</span>}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">Fluent Languages</p>
                          <p className="text-foreground">
                            {user.fluent_languages?.length ? (
                              user.fluent_languages.join(", ")
                            ) : (
                              <span className="text-muted-foreground italic">Not set</span>
                            )}
                          </p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* Location — the user's city, plus (instructors only) the
                    cities they're open to work in. Always shown for
                    instructors, since "no cities set" is itself information
                    an admin needs when staffing; hidden for other roles with
                    no city so students don't get an empty card. */}
                {(isInstructor || user.city_name || user.city_other || user.city_of_residence_name) && (
                  <Card>
                    <CardContent className="p-5 flex flex-col gap-3">
                      <p className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Location</p>
                      <div className="flex flex-col gap-3 text-sm">
                        <div>
                          <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-0.5">City</p>
                          {/* Same precedence as the contract generator's
                              _resolve_living_area: structured city first,
                              then free-text "Other", then the applicant
                              profile — instructors onboarded before the
                              general city field existed have it only there. */}
                          <p className="text-foreground">
                            {user.city_name || user.city_other || user.city_of_residence_name || (
                              <span className="text-muted-foreground italic">Not set</span>
                            )}
                          </p>
                        </div>
                        {isInstructor && (
                          <div>
                            <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium mb-1">
                              Open to work in
                            </p>
                            {user.deliver_city_names?.length ? (
                              <div className="flex flex-wrap gap-1.5">
                                {user.deliver_city_names.map((name) => (
                                  <span
                                    key={name}
                                    className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20"
                                  >
                                    {name}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <p className="text-muted-foreground italic">Not set</p>
                            )}
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                )}

                {isAmbassador && stats?.ambassador && (
                  <AmbassadorCard name={user.full_name} stats={stats.ambassador} />
                )}
                {isTeacher && stats?.teacher && (
                  <TeacherCard name={user.full_name} stats={stats.teacher} />
                )}
                {isInstructor && stats?.instructor && (
                  <InstructorCard
                    stats={stats.instructor}
                    hideCompensation={isOpsView}
                    onOpenOpsProfile={canAccessOpsProfile ? openOpsProfile : undefined}
                    averageRating={opsPerf ? opsPerf.average_rating : undefined}
                    unratedCohortsCount={opsPerf?.unrated_cohorts_count}
                    isCertified={opsPerf?.is_certified}
                  />
                )}
                {isInstructor && !stats?.instructor && canAccessOpsProfile && (
                  <Card>
                    <CardContent className="p-5 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Operations Performance &amp; Rating</p>
                        <p className="text-sm text-foreground mt-1">
                          {opsPerf
                            ? opsPerf.average_rating != null
                              ? `Overall rating: ${opsPerf.average_rating.toFixed(1)} / 5${opsPerf.unrated_cohorts_count ? ` (${opsPerf.unrated_cohorts_count} unrated)` : ""}`
                              : "No ratings yet"
                            : "View delivery history, 10-dimension ratings, and certification"}
                        </p>
                      </div>
                      <Button size="sm" variant="outline" className="gap-1.5 shrink-0" onClick={openOpsProfile}>
                        <ExternalLink size={13} />
                        Performance
                      </Button>
                    </CardContent>
                  </Card>
                )}
                {stats?.student && <StudentCard stats={stats.student} />}

                {isInstructor && activeRole === "admin" && !isOpsView && (
                  <InstructorPaymentHistoryPanel
                    userId={userId}
                    compact
                    onOpenLetter={
                      onOpenLetter
                        ? (letterId) => {
                            onClose()
                            onOpenLetter(letterId)
                          }
                        : undefined
                    }
                  />
                )}

                {!isOpsView && (
                  <DossierSection
                    userId={userId}
                    downloading={downloading}
                    onDownloadZip={handleDownloadZip}
                    highlightCategory={highlightCategory}
                    focusDossier={focusDossier}
                  />
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
