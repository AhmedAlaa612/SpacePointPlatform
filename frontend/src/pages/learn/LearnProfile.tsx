import { useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { Award, Briefcase, CheckCircle2, Download, GraduationCap, LogOut, Pencil, Plus, Upload, Users } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { changePassword, fetchMe, updateMeApi, updatePhotoApi } from "@/api/auth";
import { fetchMyActivity, fetchMyCertificates, fetchMyCourses } from "@/api/lms";
import { fetchMyTeams } from "@/api/missions";
import { getIntakeEligibilityApi } from "@/api/instructors/applicant";
import { getInternshipIntakeEligibilityApi } from "@/api/internship";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CountrySelect } from "@/components/ui/CountrySelect";
import { CitySelect, useCitiesForCountry } from "@/components/ui/CitySelect";
import { AffiliationSelect } from "@/components/ui/AffiliationSelect";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { getCountries } from "@/lib/countries";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatTile } from "@/components/ProfileStatsCards";
import { EmptyState } from "@/components/ui/primitives";
import { ImageCropModal } from "@/components/ui/ImageCropModal";
import { isStudentOnlyAccount } from "@/lib/roleHome";
import { cn } from "@/lib/utils";
import { CourseProgress } from "./CourseProgress";
import { RedeemInviteModal } from "./components/RedeemInviteModal";
import { ApplyAsInstructorModal } from "./components/ApplyAsInstructorModal";
import { ApplyAsInternModal } from "./components/ApplyAsInternModal";
import { MascotAvatar } from "@/components/MascotAvatar";
import { MascotPickerModal } from "@/components/MascotPickerModal";

function errorDetail(err: unknown, fallback: string): string {
  if (isAxiosError(err) && typeof err.response?.data?.detail === "string") return err.response.data.detail;
  return fallback;
}

function formatBirthdate(val?: string | null) {
  if (!val) return "Not set";
  const clean = val.split("T")[0];
  const d = new Date(clean + "T00:00:00");
  return isNaN(d.getTime())
    ? val
    : d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

/** /learn/profile (design 2a/2b) — follows the portal's own profile
 * vocabulary (`pages/shared/Profile.tsx`'s edit mutations, `StatTile` from
 * `ProfileStatsCards.tsx`) rather than inventing a new one. Certificates
 * landed 2026-08-13 (auto-issued on course/path completion, see
 * `services/lms/certificates.py`); the achievements grid is still deferred,
 * as are playback-preference toggles — there's no backend to persist those
 * against. */
export default function LearnProfile() {
  const { currentUser, setCurrentUser, logout } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [editOpen, setEditOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [applyModalOpen, setApplyModalOpen] = useState(false);
  const [internModalOpen, setInternModalOpen] = useState(false);
  const [mascotModalOpen, setMascotModalOpen] = useState(false);
  const [profileTab, setProfileTab] = useState<"record" | "certificates" | "teams">("record");

  const { data: me } = useQuery({ queryKey: ["me"], queryFn: fetchMe, initialData: currentUser ?? undefined });
  const canApplyAsStudent = isStudentOnlyAccount(me?.roles);
  const { data: eligibility } = useQuery({
    queryKey: ["instructor-intake-eligibility"],
    queryFn: getIntakeEligibilityApi,
    enabled: !!me && canApplyAsStudent && !me.roles?.includes("applicant"),
  });
  const { data: internEligibility } = useQuery({
    queryKey: ["internship-intake-eligibility"],
    queryFn: getInternshipIntakeEligibilityApi,
    enabled: !!me && canApplyAsStudent,
  });
  const { data: dashboard } = useQuery({ queryKey: ["lms-my-courses"], queryFn: fetchMyCourses });
  const { data: activity } = useQuery({ queryKey: ["lms-my-activity"], queryFn: fetchMyActivity });
  const { data: certificates } = useQuery({ queryKey: ["lms-my-certificates"], queryFn: fetchMyCertificates });
  const { data: teams } = useQuery({ queryKey: ["my-teams"], queryFn: fetchMyTeams });

  const saveMascot = useMutation({
    mutationFn: (mascotId: string) => updateMeApi({ mascot_id: mascotId }),
    onSuccess: (updated) => {
      setCurrentUser(updated);
      void queryClient.invalidateQueries({ queryKey: ["me"] });
      void queryClient.invalidateQueries({ queryKey: ["lms-leaderboard"] });
      setMascotModalOpen(false);
    },
  });

  if (!me) return null;

  const initials = me.full_name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const memberSince = me.created_at
    ? new Date(me.created_at).toLocaleDateString("en-US", { month: "long", year: "numeric" })
    : null;

  const handleLogout = async () => {
    await logout();
    void navigate({ to: "/learn/login" });
  };

  return (
    <div className="mx-auto max-w-[1180px] px-5 sm:px-8 lg:px-10 py-6 sm:py-8 flex flex-col gap-6">
      <Card className="flex-col sm:flex-row items-start sm:items-center justify-between gap-5 sm:gap-6 p-5 sm:p-6">
        <div className="flex items-center gap-4 sm:gap-6 min-w-0 w-full sm:w-auto flex-1">
          {me.mascot_id ? (
            <MascotAvatar mascotId={me.mascot_id} size={88} alt={me.full_name} />
          ) : (
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-primary/10 border-2 border-primary/30 flex items-center justify-center text-xl sm:text-2xl font-display font-bold text-primary overflow-hidden shrink-0">
              {me.photo_url ? <img src={me.photo_url} alt="" className="w-full h-full object-cover" /> : initials}
            </div>
          )}
          <div className="flex-1 min-w-0 flex flex-col gap-1.5">
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="font-display text-xl sm:text-2xl font-bold tracking-tight">{me.full_name}</div>
              <span
                className={cn(
                  "text-[11px] font-semibold px-2.5 py-1 rounded-[10px]",
                  me.roles?.includes("observer")
                    ? "bg-sp-cta/10 text-sp-cta dark:text-sp-accent border border-sp-accent/30"
                    : "bg-sp-cta/10 text-sp-cta dark:text-sp-accent",
                )}
              >
                {me.roles?.includes("observer") ? "Observer" : "Student"}
              </span>
            </div>
            <div className="text-sm text-muted-foreground">{me.email}</div>
            {memberSince && <div className="text-xs text-muted-foreground">Student since {memberSince}</div>}
          </div>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap w-full sm:w-auto shrink-0">
          {canApplyAsStudent && eligibility?.eligible && (
            <Button
              onClick={() => setApplyModalOpen(true)}
              className="gap-1.5 shrink-0 flex-1 sm:flex-initial"
            >
              <GraduationCap className="size-3.5" /> Apply as instructor
            </Button>
          )}
          {canApplyAsStudent && internEligibility?.eligible && (
            <Button
              variant="outline"
              onClick={() => setInternModalOpen(true)}
              className="gap-1.5 shrink-0 flex-1 sm:flex-initial"
            >
              <Briefcase className="size-3.5" /> Apply for internship
            </Button>
          )}
          {canApplyAsStudent && !internEligibility?.eligible && internEligibility?.has_pending_request && (
            <span className="text-xs text-muted-foreground border border-border px-3 py-1.5 rounded-xl bg-muted/40 font-medium inline-flex items-center gap-1.5 shrink-0">
              <Briefcase className="size-3.5 text-muted-foreground" /> Internship pending review
            </span>
          )}
          <Button variant="outline" onClick={() => setMascotModalOpen(true)} className="shrink-0 flex-1 sm:flex-initial rounded-[10px]">
            Choose mascot
          </Button>
          <Button variant="outline" onClick={() => setEditOpen(true)} className="shrink-0 flex-1 sm:flex-initial rounded-[10px]">
            <Pencil className="size-3.5" /> Edit profile
          </Button>
        </div>
      </Card>

      <div className="grid lg:grid-cols-[1fr_340px] gap-5 items-start">
        <div className="flex flex-col gap-5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            {(
              [
                { key: "record", label: "Learning record" },
                { key: "certificates", label: "Certificates", count: certificates?.length ?? 0 },
                { key: "teams", label: "Teams", count: teams?.length ?? 0 },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setProfileTab(item.key)}
                className={cn(
                  "h-9 px-4 rounded-[10px] text-xs sm:text-sm font-bold transition-colors cursor-pointer inline-flex items-center gap-2 select-none",
                  profileTab === item.key
                    ? "bg-sp-cta text-white"
                    : "bg-transparent text-muted-foreground border-2 border-sp-control hover:text-foreground hover:border-sp-accent",
                )}
              >
                <span>{item.label}</span>
                {"count" in item && (
                  <span className="tabular-nums text-xs opacity-80">{item.count}</span>
                )}
              </button>
            ))}
          </div>

          {profileTab === "record" && (
            <>
          <div className="flex flex-col gap-3">
            <h2 className="font-display text-lg font-bold tracking-tight">Learning record</h2>
            <div className="grid grid-cols-3 gap-3 tabular-nums">
              <StatTile label="Enrolled" value={dashboard?.stats.total_enrolled ?? 0} />
              <StatTile label="In progress" value={dashboard?.stats.in_progress ?? 0} />
              <StatTile label="Modules done" value={dashboard?.stats.modules_done ?? 0} />
            </div>
          </div>

          <Card className="p-5 gap-4 rounded-[10px]">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold tracking-tight">Courses</h2>
              <button
                onClick={() => void navigate({ to: "/learn/my-courses" })}
                className="text-xs font-medium text-primary hover:opacity-80 cursor-pointer"
              >
                Go to my courses
              </button>
            </div>
            {!dashboard || dashboard.courses.length === 0 ? (
              <EmptyState title="No courses yet" hint="Enrol in something from the catalog to see it here." />
            ) : (
              <div className="flex flex-col divide-y divide-border">
                {dashboard.courses.map((c) => (
                  <div key={c.course_id} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium">{c.title}</div>
                      <div className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                        {c.status === "completed" ? "Completed" : `${c.modules_done} of ${c.modules_total} modules`}
                      </div>
                    </div>
                    <CourseProgress value={c.pct} className="w-36 shrink-0 hidden sm:flex" />
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-5 gap-4 rounded-[10px]">
            <h2 className="font-display text-base font-bold tracking-tight">Recent activity</h2>
            {!activity || activity.length === 0 ? (
              <EmptyState title="Nothing here yet" hint="Completed lessons, quizzes and flashcards will show up here." />
            ) : (
              <div className="flex flex-col gap-3">
                {activity.map((a) => (
                  <div key={a.item_id} className="flex items-start gap-3">
                    <CheckCircle2 className="size-4 text-primary shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-sm text-foreground leading-snug">
                        Completed <span className="font-medium">{a.item_title ?? a.item_kind}</span> in {a.course_title}
                      </div>
                      {a.completed_at && (
                        <div className="text-xs text-muted-foreground mt-0.5">
                          {new Date(a.completed_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
            </>
          )}

          {profileTab === "certificates" && (
          <Card className="p-5 gap-4 rounded-[10px]">
            <h2 className="font-display text-base font-bold tracking-tight">Certificates</h2>
            {!certificates || certificates.length === 0 ? (
              <EmptyState
                title="No certificates yet"
                hint="Completed programs, teams, courses, and learning paths appear here."
              />
            ) : (
              <div className="flex flex-col gap-2">
                {certificates.map((c) => {
                  const typeLabel =
                    c.type === "team_completion"
                      ? "Team"
                      : c.type === "student_completion"
                      ? "Program"
                      : c.type === "lms_path_completion"
                      ? "Learning path"
                      : "Course";
                  const dateLabel = c.issued_at
                    ? new Date(c.issued_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
                    : null;
                  return (
                    <div
                      key={c.id}
                      className="flex items-center gap-3 rounded-[10px] border border-border p-3"
                    >
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-[10px] ring-1 ring-primary/35 text-primary">
                        <Award className="size-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-foreground">{c.title}</div>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground mt-0.5">
                          <span>{typeLabel}</span>
                          {dateLabel && <span>{dateLabel}</span>}
                        </div>
                      </div>
                      {c.url ? (
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          className="shrink-0 flex items-center gap-1.5 text-sm font-medium text-primary hover:opacity-80"
                        >
                          <Download className="size-3.5" /> PDF
                        </a>
                      ) : (
                        <span className="shrink-0 text-xs text-rose-500">File unavailable</span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
          )}

          {profileTab === "teams" && (
          <Card className="p-5 gap-4 rounded-[10px]">
            <h2 className="font-display text-base font-bold tracking-tight">Teams</h2>
            {!teams || teams.length === 0 ? (
              <EmptyState title="No teams yet" hint="Join or create a team from a team-policy mission to see it here." />
            ) : (
              <div className="flex flex-col gap-2">
                {teams.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center gap-3 rounded-[10px] border border-border p-3"
                  >
                    <Users className="size-5 text-primary shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-foreground">{t.name}</div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>{t.cohort_id ? "Cohort team" : "Self-formed"}</span>
                        {t.member_names.length > 0 && <span>{t.member_names.join(", ")}</span>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
          )}
        </div>

        <div className="flex flex-col gap-5">
          <Card className="p-5 gap-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Account info</div>
            <div className="flex flex-col gap-3">
              <AccountField label="Email" value={me.email} />
              <AccountField label="Nationality" value={me.nationality || "Not set"} />
              <AccountField label="Date of birth" value={formatBirthdate(me.birthdate || me.date_of_birth)} />
              <AccountField label="University / Institution" value={me.organization_name || "Not set"} />
              <AccountField label="University / Student ID" value={me.student_id || "Not set"} />
              <AccountField label="WhatsApp" value={me.phone || "Not set"} />
              <AccountField
                label="Location"
                value={
                  [me.city_name, getCountries().find((c) => c.code === me.country)?.name ?? me.country]
                    .filter(Boolean)
                    .join(", ") || "Not set"
                }
              />
              {memberSince && <AccountField label="Member since" value={memberSince} />}
            </div>
            <div className="h-px bg-border" />
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Invite codes</span>
                <button
                  type="button"
                  onClick={() => setRedeemOpen(true)}
                  className="text-xs font-medium text-primary hover:opacity-80 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="size-3" /> Redeem code
                </button>
              </div>
              {(() => {
                const codes = (me.invitation_codes_used && me.invitation_codes_used.length > 0)
                  ? me.invitation_codes_used.map((c) => c.code)
                  : me.invitation_code_used
                  ? [me.invitation_code_used]
                  : [];
                if (codes.length === 0) {
                  return <span className="text-xs text-muted-foreground italic">None redeemed yet</span>;
                }
                return (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {codes.map((code) => (
                      <span
                        key={code}
                        className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20"
                      >
                        {code}
                      </span>
                    ))}
                  </div>
                );
              })()}
            </div>
            <div className="h-px bg-border" />
            <div className="flex items-center justify-between">
              <button onClick={() => setPwOpen(true)} className="text-sm font-medium text-primary hover:opacity-80 cursor-pointer text-left">
                Change password
              </button>
              <button onClick={() => void handleLogout()} className="text-sm font-medium text-destructive hover:opacity-80 cursor-pointer inline-flex items-center gap-1.5">
                <LogOut className="size-3.5" /> Sign out
              </button>
            </div>
          </Card>
        </div>
      </div>

      <EditProfileDialog open={editOpen} onOpenChange={setEditOpen} />
      <MascotPickerModal
        open={mascotModalOpen}
        onOpenChange={setMascotModalOpen}
        selectedId={me.mascot_id}
        saving={saveMascot.isPending}
        onSelect={(mascotId) => saveMascot.mutate(mascotId)}
      />
      <ChangePasswordDialog open={pwOpen} onOpenChange={setPwOpen} />
      {canApplyAsStudent && !me.roles?.includes("applicant") && (
        <ApplyAsInstructorModal open={applyModalOpen} onOpenChange={setApplyModalOpen} />
      )}
      {canApplyAsStudent && (
        <ApplyAsInternModal
          open={internModalOpen}
          onOpenChange={setInternModalOpen}
          initialUniversity={me.organization_name || ""}
          initialStudentId={me.student_id || ""}
        />
      )}
      <RedeemInviteModal
        open={redeemOpen}
        onOpenChange={setRedeemOpen}
        onSuccess={() => {
          void queryClient.invalidateQueries({ queryKey: ["me"] });
          void queryClient.invalidateQueries({ queryKey: ["lms-my-checklists"] });
          void queryClient.invalidateQueries({ queryKey: ["lms-my-courses"] });
        }}
      />
    </div>
  );
}

function AccountField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10.5px] font-medium uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="text-sm mt-0.5">{value}</div>
    </div>
  );
}

function EditProfileDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Mounting the form fresh each time it opens (instead of an effect
       * that resets state on `open`) is what discards any unsaved edits
       * from a previous open — React's own recommended fix for "reset state
       * when X changes" (see the set-state-in-effect rule this avoids). */}
      {open && <EditProfileForm onOpenChange={onOpenChange} />}
    </Dialog>
  );
}

function EditProfileForm({ onOpenChange }: { onOpenChange: (v: boolean) => void }) {
  const { currentUser, setCurrentUser } = useAuth();
  const queryClient = useQueryClient();
  const photoRef = useRef<HTMLInputElement>(null);
  const [fullName, setFullName] = useState(currentUser?.full_name ?? "");
  const [universityName, setUniversityName] = useState(
    currentUser?.affiliation_name ?? "",
  );
  const [studentId, setStudentId] = useState(currentUser?.student_id ?? "");
  const [phone, setPhone] = useState(currentUser?.phone ?? "");
  const [birthdate, setBirthdate] = useState(
    (currentUser?.birthdate ?? currentUser?.date_of_birth ?? "").split("T")[0]
  );
  const [nationality, setNationality] = useState(currentUser?.nationality ?? "");
  const [country, setCountry] = useState(currentUser?.country ?? "");
  const [cityId, setCityId] = useState(currentUser?.city_id ?? "");
  const [cityOther, setCityOther] = useState(currentUser?.city_other ?? "");
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [cropOpen, setCropOpen] = useState(false);

  const countryCities = useCitiesForCountry(country);

  const uploadPhoto = useMutation({
    mutationFn: (file: File) => updatePhotoApi(file),
    onSuccess: (updated) => {
      setCurrentUser(updated);
      void queryClient.invalidateQueries({ queryKey: ["me"] });
      setCropOpen(false);
      setCropSrc(null);
    },
  });

  const save = useMutation({
    mutationFn: () => updateMeApi({
      full_name: fullName,
      student_id: studentId.trim() || undefined,
      affiliation_name: universityName.trim(),
      phone: phone || undefined,
      birthdate: birthdate || undefined,
      date_of_birth: birthdate || undefined,
      nationality: nationality || undefined,
      country: country || undefined, city_id: cityId || undefined, city_other: cityOther || undefined,
    }),
    onSuccess: (updated) => {
      setCurrentUser(updated);
      void queryClient.invalidateQueries({ queryKey: ["me"] });
      onOpenChange(false);
    },
  });

  if (!currentUser) return null;

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="font-display">Edit profile</DialogTitle>
      </DialogHeader>
        <div className="flex flex-col gap-5 py-2">
          <div className="flex items-center gap-4">
            <div
              className="relative w-16 h-16 rounded-full bg-primary/10 border-2 border-primary/30 flex items-center justify-center text-lg font-display font-bold text-primary overflow-hidden shrink-0 cursor-pointer group"
              onClick={() => photoRef.current?.click()}
            >
              {currentUser.photo_url ? (
                <img src={currentUser.photo_url} alt="" className="w-full h-full object-cover" />
              ) : (
                currentUser.full_name.split(" ").map((w) => w[0]).slice(0, 2).join("")
              )}
              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                <Upload size={16} className="text-white" />
              </div>
              {uploadPhoto.isPending && (
                <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                </div>
              )}
            </div>
            <input
              ref={photoRef} type="file" accept="image/*" className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  const reader = new FileReader();
                  reader.onload = () => {
                    setCropSrc(reader.result as string);
                    setCropOpen(true);
                  };
                  reader.readAsDataURL(f);
                }
                e.currentTarget.value = "";
              }}
            />
            <div>
              <button onClick={() => photoRef.current?.click()} className="text-sm font-medium text-primary hover:opacity-80 cursor-pointer">
                Upload photo
              </button>
              <div className="text-xs text-muted-foreground mt-0.5">JPG or PNG</div>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">Full name</label>
              <input
                value={fullName} onChange={(e) => setFullName(e.target.value)}
                className="w-full h-11 rounded-xl border border-border bg-background px-3.5 text-sm focus:outline-none focus:border-primary transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                Date of birth <span className="normal-case font-normal">(optional)</span>
              </label>
              <input
                type="date"
                value={birthdate}
                onChange={(e) => setBirthdate(e.target.value)}
                className="w-full h-11 rounded-xl border border-border bg-background px-3.5 text-sm focus:outline-none focus:border-primary transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                Nationality
              </label>
              <CountrySelect
                value={nationality}
                onChange={setNationality}
                valueType="name"
                placeholder="Select nationality..."
                className="w-full h-11 rounded-xl border border-border bg-background px-3.5 text-sm focus:outline-none focus:border-primary transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                University / Institution <span className="normal-case font-normal">(for official letters)</span>
              </label>
              <AffiliationSelect
                value={universityName}
                onChange={(name) => setUniversityName(name)}
                kind="university"
                placeholder="Search or add your university…"
                buttonClassName="min-h-11 h-auto py-2 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                University ID / Student ID <span className="normal-case font-normal">(for official letters)</span>
              </label>
              <input
                value={studentId} onChange={(e) => setStudentId(e.target.value)} placeholder="e.g. H00412345"
                className="w-full h-11 rounded-xl border border-border bg-background px-3.5 text-sm focus:outline-none focus:border-primary transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">Email</label>
              <div className="w-full h-11 rounded-xl border border-border/60 bg-muted/30 px-3.5 flex items-center text-sm text-muted-foreground">
                {currentUser.email}
              </div>
              <div className="text-xs text-muted-foreground mt-1.5">Contact support to change your email — it's your sign-in.</div>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                WhatsApp <span className="normal-case font-normal">(optional)</span>
              </label>
              <input
                value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+234..."
                className="w-full h-11 rounded-xl border border-border bg-background px-3.5 text-sm focus:outline-none focus:border-primary transition-colors"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  Country <span className="normal-case font-normal">(optional)</span>
                </label>
                <CountrySelect
                  value={country} onChange={setCountry} valueType="code"
                  className="w-full h-11 rounded-xl border border-border bg-background px-3.5 text-sm focus:outline-none focus:border-primary transition-colors"
                />
              </div>
              {countryCities.length > 0 || country ? (
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                    City <span className="normal-case font-normal">(optional)</span>
                  </label>
                  <CitySelect
                    country={country} value={cityId} onChange={setCityId}
                    otherValue={cityOther} onOtherChange={setCityOther}
                    className="w-full h-11 rounded-xl border border-border bg-background px-3.5 text-sm focus:outline-none focus:border-primary transition-colors"
                  />
                </div>
              ) : null}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? "Saving..." : "Save changes"}
          </Button>
        </DialogFooter>

        {cropSrc && (
          <ImageCropModal
            isOpen={cropOpen}
            onClose={() => {
              if (!uploadPhoto.isPending) {
                setCropOpen(false);
                setCropSrc(null);
              }
            }}
            imageSrc={cropSrc}
            title="Crop Profile Photo"
            aspect={1}
            circularCrop={true}
            showPreview={false}
            isUploading={uploadPhoto.isPending}
            onCropComplete={async (croppedFile) => {
              await uploadPhoto.mutateAsync(croppedFile);
            }}
          />
        )}
    </DialogContent>
  );
}

function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const reset = () => {
    setCurrent(""); setNext(""); setConfirm(""); setError(null); setDone(false);
  };

  const change = useMutation({
    mutationFn: () => changePassword(next, current),
    onSuccess: () => {
      setDone(true);
      setError(null);
      setTimeout(() => { reset(); onOpenChange(false); }, 1500);
    },
    onError: (err: unknown) => setError(errorDetail(err, "Failed to change password")),
  });

  const submit = () => {
    setError(null);
    if (next.length < 8) return setError("Password must be at least 8 characters.");
    if (next !== confirm) return setError("Passwords do not match.");
    change.mutate();
  };

  const inputCls = "w-full h-11 rounded-xl border border-border bg-background px-3.5 text-sm focus:outline-none focus:border-primary transition-colors";

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) reset(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display">Change password</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3 py-2">
          <PasswordInput value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="Current password" className={inputCls} />
          <PasswordInput value={next} onChange={(e) => setNext(e.target.value)} placeholder="New password" className={inputCls} />
          <PasswordInput value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Confirm new password" className={inputCls} />
          {error && <p className="text-xs text-destructive">{error}</p>}
          {done && <p className="text-xs text-emerald-500 flex items-center gap-1.5"><CheckCircle2 size={14} /> Password updated</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={change.isPending}>{change.isPending ? "Updating..." : "Update password"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
