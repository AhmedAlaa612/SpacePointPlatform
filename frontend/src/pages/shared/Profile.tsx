import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Check, Upload, CheckCircle2 } from "lucide-react"
import { useAuth } from "@/context/AuthContext"
import { updatePhotoApi, updateMeApi, getUserStatsApi, fetchMe, changePassword } from "@/api/auth"
import { getIdCardApi } from "@/api/documents"
import { getProfileApi, updateProfileApi } from "@/api/instructors/instructor"
import { ROLE_LABEL } from "@/types/shared"
import { Button } from "@/components/ui/button"
import { CountrySelect } from "@/components/ui/CountrySelect"
import { CitySelect, CityNameSelect, useCitiesForCountry } from "@/components/ui/CitySelect"
import { PasswordInput } from "@/components/ui/PasswordInput"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog"
import { AmbassadorCard, TeacherCard, InstructorCard, StudentCard } from "@/components/ProfileStatsCards"
import { ImageCropModal } from "@/components/ui/ImageCropModal"
import { LanguageMultiSelect } from "@/components/ui/LanguageMultiSelect"
import { AffiliationSelect } from "@/components/ui/AffiliationSelect"

export default function Profile() {
  const { user, roles, activeRole, setCurrentUser } = useAuth()
  const qc = useQueryClient()
  const photoRef = useRef<HTMLInputElement>(null)

  const isAmbassador = roles.includes("ambassador")
  const isTeacher = roles.includes("teacher")
  const isInstructor = roles.includes("instructor") || roles.includes("facilitator")
  const isOrganization = roles.includes("organization")
  const hasApplicantDetails =
    roles.includes("instructor") || roles.includes("facilitator") || roles.includes("applicant")

  const { data: me } = useQuery({ queryKey: ["me"], queryFn: fetchMe, initialData: user ?? undefined })

  const [fullName, setFullName] = useState(user?.full_name ?? "")
  const [studentId, setStudentId] = useState(user?.student_id ?? "")
  const [phone, setPhone] = useState(user?.phone ?? "")
  const [birthdate, setBirthdate] = useState(user?.birthdate ?? user?.date_of_birth ?? "")
  const [country, setCountry] = useState(user?.country ?? "")
  const countryCities = useCitiesForCountry(country)
  const [cityOfResidenceId, setCityOfResidenceId] = useState("")
  const [cityOther, setCityOther] = useState("")
  const [hasTransport, setHasTransport] = useState(false)
  const [deliverCityIds, setDeliverCityIds] = useState<string[]>([])
  const [nationality, setNationality] = useState(user?.nationality ?? "")
  const [workStatus, setWorkStatus] = useState("")
  const [fluentLanguages, setFluentLanguages] = useState<string[]>([])
  const [graduatedUniversity, setGraduatedUniversity] = useState("")
  const [orgNameLatin, setOrgNameLatin] = useState(user?.organization_name ?? "")
  const [orgNameArabic, setOrgNameArabic] = useState(user?.organization_name_arabic ?? "")
  const [orgType, setOrgType] = useState(user?.organization_type ?? "university")
  const [orgCountry, setOrgCountry] = useState(user?.organization_country ?? "uae")
  const [orgCity, setOrgCity] = useState(user?.organization_city ?? "")
  const [saved, setSaved] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)
  const [cropSrc, setCropSrc] = useState<string | null>(null)
  const [cropOpen, setCropOpen] = useState(false)

  const { data: instructorProfile } = useQuery({
    queryKey: ["instructor-profile"],
    queryFn: getProfileApi,
    enabled: isInstructor,
  })

  useEffect(() => {
    if (!me) return
    setFullName(me.full_name ?? "")
    setStudentId(me.student_id ?? "")
    setPhone(me.phone ?? "")
    setBirthdate(me.birthdate ?? me.date_of_birth ?? "")
    setCountry(me.country ?? "")
    setNationality((prev) => me.nationality ?? prev)
    setCityOfResidenceId(me.city_of_residence_id ?? "")
    setCityOther(me.city_other ?? "")
    setHasTransport(!!me.has_own_transportation)
    setDeliverCityIds(me.deliver_city_ids ?? [])
    setOrgNameLatin(me.organization_name ?? "")
    setOrgNameArabic(me.organization_name_arabic ?? "")
    setOrgType(me.organization_type ?? "university")
    setOrgCountry(me.organization_country ?? "uae")
    setOrgCity(me.organization_city ?? "")
  }, [me])

  useEffect(() => {
    if (!instructorProfile) return
    setNationality(instructorProfile.nationality ?? "")
    setWorkStatus(instructorProfile.work_status ?? "")
    setFluentLanguages(instructorProfile.fluent_languages ?? [])
    setGraduatedUniversity(instructorProfile.graduated_university ?? "")
  }, [instructorProfile])

  const { data: idCard } = useQuery({
    queryKey: ["instructor-id-card", activeRole],
    queryFn: () => getIdCardApi(activeRole ?? "instructor"),
    enabled: isInstructor,
  })

  const uploadPhoto = useMutation({
    mutationFn: (file: File) => updatePhotoApi(file),
    onSuccess: (updated) => {
      setCurrentUser(updated)
      qc.invalidateQueries({ queryKey: ["me"] })
      setCropOpen(false)
      setCropSrc(null)
    },
  })

  const saveInfo = useMutation({
    mutationFn: async () => {
      const updated = await updateMeApi({
        full_name: fullName,
        student_id: studentId.trim() || undefined,
        phone: phone || undefined,
        country: country || undefined,
        nationality: !isOrganization ? (nationality || undefined) : undefined,
        birthdate: birthdate || undefined,
        date_of_birth: birthdate || undefined,
        ...(hasApplicantDetails
          ? {
              city_of_residence_id: cityOfResidenceId || undefined,
              city_other: cityOther || undefined,
              deliver_city_ids: deliverCityIds,
              has_own_transportation: hasTransport,
            }
          : {}),
        ...(isOrganization
          ? {
              org_name_latin: orgNameLatin.trim() || undefined,
              org_name_arabic: orgNameArabic.trim(),
              org_type: orgType,
              org_country: orgCountry,
              org_city: orgCity.trim(),
            }
          : {}),
      })
      if (isInstructor) {
        await updateProfileApi({
          nationality: nationality || undefined,
          work_status: workStatus || undefined,
          fluent_languages: fluentLanguages,
          graduated_university: graduatedUniversity || undefined,
        })
      }
      return updated
    },
    onSuccess: (updated) => {
      setCurrentUser(updated)
      qc.invalidateQueries({ queryKey: ["me"] })
      // Contract preview is regenerated server-side from current name/city on
      // every unsigned GET /instructors/profile (routers/instructors/instructor.py
      // ::_ensure_contract) — but only when that query actually refetches.
      // Without this, "instructor-profile" keeps serving its cached value
      // (staleTime: 30s, main.tsx) and Personal Documents shows the contract
      // as it looked before this save.
      qc.invalidateQueries({ queryKey: ["instructor-profile"] })
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    },
  })

  const { data: stats } = useQuery({
    queryKey: ["user-stats", user?.id],
    queryFn: () => getUserStatsApi(user!.id),
    // Every role's stats come from this one endpoint (see UserProfileModal),
    // so gating it by role means students never fire this query at all.
    enabled: !!user,
  })

  if (!user) return null

  const initial = user.full_name.charAt(0).toUpperCase()
  const isCertifiedInstructor = !!(me?.is_certified_instructor ?? user.is_certified_instructor)
  const titleLabel = roles.includes("instructor")
    ? (isCertifiedInstructor ? "Certified Instructor" : "Instructor")
    : activeRole
    ? ROLE_LABEL[activeRole]
    : roles[0]
    ? ROLE_LABEL[roles[0]]
    : ""
  const joined = me?.created_at
    ? new Date(me.created_at).toLocaleDateString("en-US", { month: "long", year: "numeric" })
    : null

  const toggleDeliverCity = (cityId: string) =>
    setDeliverCityIds((prev) => (prev.includes(cityId) ? prev.filter((v) => v !== cityId) : [...prev, cityId]))

  const labelCls = "block text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5"
  const inputCls =
    "w-full rounded-xl bg-background border border-border px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 transition-all"

  return (
    <div className="max-w-3xl mx-auto flex flex-col gap-8">
      {/* ── Profile card ─────────────────────────────────────── */}
      <div className="relative z-20 rounded-3xl border border-white/5 bg-card/60 backdrop-blur-xl p-8 shadow-2xl">
        {/* Header */}
        <div className="flex items-center gap-6 pb-8 border-b border-white/10 mb-8">
          <div
            className="relative w-20 h-20 rounded-full bg-muted flex items-center justify-center text-2xl font-display font-bold text-primary border-2 border-primary shadow-[0_0_20px_rgba(167,125,255,0.3)] cursor-pointer group overflow-hidden shrink-0"
            onClick={() => photoRef.current?.click()}
            title="Click to change photo"
          >
            {user.photo_url ? (
              <img src={user.photo_url} alt="Profile" className="w-full h-full object-cover" />
            ) : (
              initial
            )}
            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center rounded-full">
              <Upload size={18} className="text-white" />
            </div>
            {uploadPhoto.isPending && (
              <div className="absolute inset-0 bg-black/50 flex items-center justify-center rounded-full">
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              </div>
            )}
          </div>
          <input
            ref={photoRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) {
                const reader = new FileReader()
                reader.onload = () => {
                  setCropSrc(reader.result as string)
                  setCropOpen(true)
                }
                reader.readAsDataURL(f)
              }
              e.currentTarget.value = ""
            }}
          />
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-bold text-foreground truncate">{user.full_name}</h2>
            {titleLabel && (
              <p className="text-primary tracking-wider uppercase text-xs font-semibold mt-1">{titleLabel}</p>
            )}
            {(idCard?.card_id || joined) && (
              <p className="text-muted-foreground/80 text-xs mt-1">
                {idCard?.card_id && <span className="font-mono">{idCard.card_id}</span>}
                {idCard?.card_id && joined && <span> · </span>}
                {joined && <span>Joined {joined}</span>}
              </p>
            )}
          </div>
        </div>

        {/* Form */}
        <div className="flex flex-col gap-6">
          {isOrganization && (
            <div className="rounded-2xl border border-primary/25 bg-primary/5 p-5 flex flex-col gap-5">
              <div>
                <p className="text-sm font-semibold text-primary">Organization Profile</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Public and coordinator details for your organization across SpacePoint events.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label className={labelCls}>Organization Name *</label>
                  <input
                    value={orgNameLatin}
                    onChange={(e) => setOrgNameLatin(e.target.value)}
                    placeholder="Abu Dhabi University"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Organization Arabic Name (Optional)</label>
                  <input
                    value={orgNameArabic}
                    onChange={(e) => setOrgNameArabic(e.target.value)}
                    placeholder="جامعة أبوظبي"
                    className={inputCls}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                <div>
                  <label className={labelCls}>Organization Type</label>
                  <select
                    value={orgType}
                    onChange={(e) => setOrgType(e.target.value)}
                    className={inputCls}
                  >
                    <option value="university">University</option>
                    <option value="school">School</option>
                    <option value="company">Company</option>
                    <option value="government">Government Entity</option>
                    <option value="ngo">NGO / Club</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Country</label>
                  <CountrySelect
                    value={orgCountry}
                    onChange={setOrgCountry}
                    valueType="code"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>City</label>
                  <CityNameSelect
                    country={orgCountry}
                    value={orgCity}
                    onChange={setOrgCity}
                    className={inputCls}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label className={labelCls}>{isOrganization ? "Contact Person Full Name" : "Full Name"}</label>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>University / Student ID</label>
              <input
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder="e.g. H00412345"
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label className={labelCls}>Phone Number</label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+971 50 000 0000"
                className={inputCls}
              />
            </div>
            {!isOrganization && (
              <div>
                <label className={labelCls}>Nationality</label>
                <CountrySelect
                  value={nationality}
                  onChange={setNationality}
                  valueType="name"
                  placeholder="Select nationality..."
                  className={inputCls}
                />
              </div>
            )}
          </div>

          <div className={isOrganization ? "" : "grid grid-cols-1 sm:grid-cols-2 gap-5"}>
            <div>
              <label className={labelCls}>
                Email <span className="normal-case font-normal text-muted-foreground/60">(cannot be changed)</span>
              </label>
              <div className="w-full rounded-xl bg-muted/30 border border-border/60 px-4 py-2.5 text-sm text-muted-foreground select-all">
                {user.email}
              </div>
            </div>
            {!isOrganization && (
              <div>
                <label className={labelCls}>Date of Birth</label>
                <input
                  type="date"
                  value={birthdate}
                  onChange={(e) => setBirthdate(e.target.value)}
                  className={inputCls}
                />
              </div>
            )}
          </div>

          {hasApplicantDetails ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {country && (
                <div>
                  <label className={labelCls}>City of Residence</label>
                  <CitySelect
                    country={country}
                    value={cityOfResidenceId}
                    onChange={(v) => {
                      setCityOfResidenceId(v)
                      if (v) setCityOther("")
                    }}
                    otherValue={cityOther}
                    onOtherChange={setCityOther}
                    className={inputCls}
                  />
                </div>
              )}
              <div>
                <label className={labelCls}>Country</label>
                <CountrySelect value={country} onChange={setCountry} valueType="code" className={inputCls} />
              </div>
            </div>
          ) : !isOrganization ? (
            <div>
              <label className={labelCls}>Country</label>
              <CountrySelect value={country} onChange={setCountry} valueType="code" className={inputCls} />
            </div>
          ) : null}

          {hasApplicantDetails && (
            <>
              <div className="flex items-center justify-between bg-background/50 border border-border rounded-xl px-5 py-4">
                <div>
                  <p className="text-foreground text-sm font-medium">Own Transportation</p>
                  <p className="text-muted-foreground text-xs mt-0.5">
                    Do you have your own vehicle to travel to workshop locations?
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setHasTransport((v) => !v)}
                  className={`relative w-12 h-6 rounded-full transition-all shrink-0 ${
                    hasTransport ? "bg-primary" : "bg-muted-foreground/30"
                  }`}
                  aria-pressed={hasTransport}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${
                      hasTransport ? "translate-x-6" : ""
                    }`}
                  />
                </button>
              </div>

              {countryCities.length > 0 && (
              <div>
                <label className={labelCls}>Cities I Can Deliver In</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-1.5">
                  {countryCities.map((c) => (
                    <label
                      key={c.id}
                      className="flex items-center gap-2.5 rounded-xl border border-border px-3.5 py-2.5 text-sm cursor-pointer transition-colors hover:bg-muted"
                    >
                      <input
                        type="checkbox"
                        className="sr-only peer"
                        checked={deliverCityIds.includes(c.id)}
                        onChange={() => toggleDeliverCity(c.id)}
                      />
                      <span className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-md border border-border bg-background transition-colors peer-checked:border-primary peer-checked:bg-primary">
                        <Check className="h-3 w-3 text-primary-foreground opacity-0 peer-checked:opacity-100" strokeWidth={3} />
                      </span>
                      <span className="text-muted-foreground peer-checked:text-foreground">{c.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            </>
          )}

          {isInstructor && (
            <div className="pt-4 border-t border-border flex flex-col gap-5">
              <div>
                <p className="text-sm font-semibold text-foreground">Instructor Profile Details</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Metadata displayed on your SpacePoint instructor profile and credentials.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label className={labelCls}>Work Status</label>
                  <input
                    value={workStatus}
                    onChange={(e) => setWorkStatus(e.target.value)}
                    placeholder="e.g. Space Systems Engineer, University Student"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>University / Affiliation</label>
                  <AffiliationSelect
                    value={graduatedUniversity}
                    onChange={(name) => setGraduatedUniversity(name)}
                    kind="university"
                    placeholder="Search or add your university…"
                    buttonClassName={inputCls}
                  />
                </div>
              </div>

              <div>
                <label className={labelCls}>Fluent Languages</label>
                <LanguageMultiSelect
                  value={fluentLanguages}
                  onChange={setFluentLanguages}
                  placeholder="Select fluent languages..."
                />
              </div>
            </div>
          )}

          {saved && (
            <p className="text-sm text-emerald-500 font-medium flex items-center gap-1.5">
              <CheckCircle2 size={15} /> Changes saved
            </p>
          )}

          <div className="flex items-center gap-4 pt-2">
            <button
              onClick={() => saveInfo.mutate()}
              disabled={saveInfo.isPending}
              className="flex-1 py-3 rounded-xl bg-primary text-primary-foreground font-bold text-sm hover:bg-primary/90 transition-all shadow-lg shadow-primary/20 disabled:opacity-60"
            >
              {saveInfo.isPending ? "Saving…" : "Save Changes"}
            </button>
            <button
              onClick={() => setPwOpen(true)}
              className="px-5 py-3 rounded-xl border border-border text-muted-foreground hover:text-foreground hover:border-foreground/20 text-sm font-medium transition-all"
            >
              Change Password
            </button>
          </div>
        </div>
      </div>

      {/* ── Extra: role stat cards ───────────────────────────── */}
      {isAmbassador && stats?.ambassador && <AmbassadorCard name={user.full_name} stats={stats.ambassador} />}
      {isTeacher && stats?.teacher && <TeacherCard name={user.full_name} stats={stats.teacher} />}
      {isInstructor && stats?.instructor && <InstructorCard stats={stats.instructor} />}
      {stats?.student && <StudentCard stats={stats.student} />}

      <ChangePasswordDialog open={pwOpen} onOpenChange={setPwOpen} mustChange={!!user.must_change_password} />

      {cropSrc && (
        <ImageCropModal
          isOpen={cropOpen}
          onClose={() => {
            if (!uploadPhoto.isPending) {
              setCropOpen(false)
              setCropSrc(null)
            }
          }}
          imageSrc={cropSrc}
          title="Crop Profile Photo"
          aspect={1}
          circularCrop={true}
          showPreview={false}
          isUploading={uploadPhoto.isPending}
          onCropComplete={async (croppedFile) => {
            await uploadPhoto.mutateAsync(croppedFile)
          }}
        />
      )}
    </div>
  )
}

function ChangePasswordDialog({
  open,
  onOpenChange,
  mustChange,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  mustChange: boolean
}) {
  const [current, setCurrent] = useState("")
  const [next, setNext] = useState("")
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const reset = () => {
    setCurrent("")
    setNext("")
    setConfirm("")
    setError(null)
    setDone(false)
  }

  const change = useMutation({
    mutationFn: () => changePassword(next, mustChange ? undefined : current),
    onSuccess: () => {
      setDone(true)
      setError(null)
      setTimeout(() => {
        reset()
        onOpenChange(false)
      }, 1500)
    },
    onError: (err: any) => setError(err?.response?.data?.detail || "Failed to change password"),
  })

  const submit = () => {
    setError(null)
    if (next.length < 8) return setError("Password must be at least 8 characters.")
    if (next !== confirm) return setError("Passwords do not match.")
    change.mutate()
  }

  const inputCls =
    "w-full rounded-xl bg-background border border-border px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary transition-all"

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v)
        if (!v) reset()
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base font-display font-bold">Change Password</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3 py-2">
          {!mustChange && (
            <PasswordInput
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              placeholder="Current password"
              className={inputCls}
            />
          )}
          <PasswordInput
            value={next}
            onChange={(e) => setNext(e.target.value)}
            placeholder="New password"
            className={inputCls}
          />
          <PasswordInput
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Confirm new password"
            className={inputCls}
          />
          {error && <p className="text-xs text-red-500">{error}</p>}
          {done && (
            <p className="text-xs text-emerald-500 flex items-center gap-1.5">
              <CheckCircle2 size={14} /> Password updated
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={change.isPending}>
            {change.isPending ? "Updating…" : "Update Password"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
