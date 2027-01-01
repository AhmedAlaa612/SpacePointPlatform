import { useEffect, useRef, useState } from "react"
import { keepPreviousData, useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { useSearch } from "@tanstack/react-router"
import { Trash2, UserPlus, FileText, Pencil, UserX, UserCheck, FileSpreadsheet, FolderArchive, ChevronDown, BellRing, X } from "lucide-react"
import type { Role, User } from "@/types/shared"
import { ROLE_LABEL } from "@/types/shared"
import { DEFAULT_PAGE_SIZE } from "@/types/pagination"
import { UserProfileModal } from "@/components/UserProfileModal"
import { AVATAR_PRESETS } from "@/components/games/avatarPresets"
import type { Team } from "@/types/interns"
import { getUsersPagedApi, getUsersFilterOptionsApi, exportUsersExcelApi, exportUsersDocsZipApi, sendInternDocRemindersApi, createUserApi, updateUserApi, deleteUserApi, getUserPasswordResetLinkApi } from "@/api/admin/users"
import { listAdminAffiliationsApi } from "@/api/affiliations"
import { MultiFilterPopover, type MultiFilterGroup } from "@/components/ui/MultiFilterPopover"
import { useToast } from "@/components/ui/toast"
import { getTeamsApi, addTeamMemberApi } from "@/api/interns/teams"
import { listAdminTemplatesApi, adminGenerateDocumentApi } from "@/api/documents"
import { getSettingsApi } from "@/api/admin/settings"
import { cn } from "@/lib/utils"
import { Modal, Field, ModalActions, Spinner } from "@/pages/admin/components/common"
import { PaginationBar } from "@/components/ui/PaginationBar"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { PasswordInput } from "@/components/ui/PasswordInput"
import { CountrySelect } from "@/components/ui/CountrySelect"
import { CityNameSelect } from "@/components/ui/CitySelect"
import { OrgGrantsAndQuotasForm, type OrgGrantsAndQuotasData } from "@/components/organization/OrgGrantsAndQuotasForm"

const ALL_ROLES: Role[] = ["admin", "intern", "leader", "applicant", "instructor", "facilitator", "ambassador", "teacher", "operations", "coo", "storekeeper", "student", "judge", "lms_author", "observer", "organization", "mentor", "bd_applicant", "bd_partner", "developer"]

const EXPORT_DOC_OPTIONS: Array<{ key: string; label: string }> = [
  { key: "cv", label: "CV / Resume" },
  { key: "internship_letter", label: "Internship Letter" },
  { key: "contract", label: "Instructor Contract" },
  { key: "emirates_id", label: "Emirates ID" },
  { key: "passport", label: "Passport" },
  { key: "visa", label: "Visa" },
  { key: "clearance", label: "Police Clearance" },
  { key: "photo", label: "Photo" },
  { key: "certificates", label: "Certificates" },
]

const roleBadgeColor: Record<Role, string> = {
  admin: "bg-foreground text-background",
  leader: "bg-[#643f83] text-white",
  intern: "bg-[#653F84] text-white",
  applicant: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400",
  instructor: "bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400",
  facilitator: "bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-400",
  ambassador: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400",
  teacher: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400",
  operations: "bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-400",
  coo: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-400",
  storekeeper: "bg-slate-200 text-slate-700 dark:bg-slate-500/20 dark:text-slate-300",
  student: "bg-cyan-100 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-400",
  judge: "bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-500/15 dark:text-fuchsia-400",
  lms_author: "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-400",
  observer: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-400",
  organization: "bg-[#643f83]/20 text-[#a880ff]",
  mentor: "bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-400",
  bd_applicant: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400",
  bd_partner: "bg-[#653F84]/15 text-[#653F84] dark:text-[#A880FF]",
  developer: "bg-foreground/10 text-foreground",
}

/* ================================================================== */
/* Users page                                                          */
/* ================================================================== */
export default function Users() {
  const { userId: searchUserId, focus: searchFocus, view: searchView, role: searchRole } = useSearch({
    strict: false,
  }) as {
    userId?: string
    focus?: string
    view?: string
    role?: Role | "all"
  }
  const queryClient = useQueryClient()
  const toast = useToast()
  const [createOpen, setCreateOpen] = useState(false)
  const [changePasswordUser, setChangePasswordUser] = useState<User | null>(null)
  const [resetLinkData, setResetLinkData] = useState<{ user: User; url: string } | null>(null)
  const [documentsUser, setDocumentsUser] = useState<User | null>(null)
  const [editUser, setEditUser] = useState<User | null>(null)
  const [profileUserId, setProfileUserId] = useState<string | null>(searchUserId ?? null)
  const [search, setSearch] = useState("")
  const debouncedSearch = useDebouncedValue(search, 250)
  const [roleFilter, setRoleFilter] = useState<Role | "all">(searchRole ?? "all")
  const [affiliationIds, setAffiliationIds] = useState<string[]>([])
  const [statusFilters, setStatusFilters] = useState<string[]>([])
  const [countryFilters, setCountryFilters] = useState<string[]>([])
  const [inviteCodeFilters, setInviteCodeFilters] = useState<string[]>([])
  const [workCityIds, setWorkCityIds] = useState<string[]>([])
  const [onboardedFrom, setOnboardedFrom] = useState<string>("")
  const [onboardedTo, setOnboardedTo] = useState<string>("")
  const [startFrom, setStartFrom] = useState<string>("")
  const [startTo, setStartTo] = useState<string>("")
  const [letterStatusFilters, setLetterStatusFilters] = useState<string[]>([])
  const [durationFilters, setDurationFilters] = useState<string[]>([])
  const [exportingCsv, setExportingCsv] = useState(false)
  const [exportingZip, setExportingZip] = useState(false)
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [exportDocs, setExportDocs] = useState<string[]>([])
  const [reminderConfirmOpen, setReminderConfirmOpen] = useState(false)
  const [sendingReminders, setSendingReminders] = useState(false)
  const exportMenuRef = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<"staff" | "students" | "organizations">(
    searchView === "students" || searchView === "organizations"
      ? searchView
      : "staff"
  )
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)

  useEffect(() => {
    if (searchUserId) setProfileUserId(searchUserId)
  }, [searchUserId])

  useEffect(() => {
    if (searchView === "students" || searchView === "organizations" || searchView === "staff") {
      setView(searchView)
    }
  }, [searchView])

  useEffect(() => {
    if (searchRole) setRoleFilter(searchRole)
  }, [searchRole])

  const clearInternFilters = () => {
    setWorkCityIds([])
    setOnboardedFrom("")
    setOnboardedTo("")
    setStartFrom("")
    setStartTo("")
    setLetterStatusFilters([])
    setDurationFilters([])
  }

  const clearAllFilters = () => {
    setRoleFilter("all")
    setAffiliationIds([])
    setStatusFilters([])
    setCountryFilters([])
    setInviteCodeFilters([])
    clearInternFilters()
  }

  useEffect(() => {
    setPage(1)
  }, [
    debouncedSearch,
    roleFilter,
    view,
    affiliationIds,
    statusFilters,
    countryFilters,
    inviteCodeFilters,
    workCityIds,
    onboardedFrom,
    onboardedTo,
    startFrom,
    startTo,
    letterStatusFilters,
    durationFilters,
    pageSize,
  ])

  const studentsOnly = view === "students"
  const organizationsOnly = view === "organizations"
  const isInternFilter = !studentsOnly && !organizationsOnly && roleFilter === "intern"

  const { data: filterOptions } = useQuery({
    queryKey: ["users", "filter-options", view, !studentsOnly && roleFilter !== "all" ? roleFilter : "all"],
    queryFn: () =>
      getUsersFilterOptionsApi({
        view,
        role: !studentsOnly && roleFilter !== "all" ? roleFilter : undefined,
      }),
    staleTime: 60_000,
  })

  const { data: affiliationOptions = [] } = useQuery({
    queryKey: ["admin-affiliations", "users-filter", isInternFilter ? "intern" : studentsOnly ? "student" : "all"],
    queryFn: () =>
      listAdminAffiliationsApi({
        role: isInternFilter ? "intern" : studentsOnly ? "student" : undefined,
        limit: 500,
      }),
    enabled: !organizationsOnly,
    staleTime: 60_000,
  })

  const activeFilters = {
    view,
    role: !studentsOnly && roleFilter !== "all" ? roleFilter : undefined,
    q: debouncedSearch.trim() || undefined,
    affiliation_ids: !organizationsOnly && affiliationIds.length > 0 ? affiliationIds : undefined,
    statuses: statusFilters.length > 0 ? statusFilters : undefined,
    countries: !organizationsOnly && countryFilters.length > 0 ? countryFilters : undefined,
    invite_codes: !organizationsOnly && inviteCodeFilters.length > 0 ? inviteCodeFilters : undefined,
    onboarded_from: isInternFilter && onboardedFrom ? onboardedFrom : undefined,
    onboarded_to: isInternFilter && onboardedTo ? onboardedTo : undefined,
    work_city_ids: isInternFilter && workCityIds.length > 0 ? workCityIds : undefined,
    start_from: isInternFilter && startFrom ? startFrom : undefined,
    start_to: isInternFilter && startTo ? startTo : undefined,
    letter_statuses: isInternFilter && letterStatusFilters.length > 0 ? letterStatusFilters : undefined,
    duration_weeks: isInternFilter && durationFilters.length > 0 ? durationFilters.map((d) => Number(d)).filter((n) => Number.isFinite(n)) : undefined,
  }

  const { data: usersPage, isLoading, isFetching } = useQuery({
    queryKey: [
      "users",
      "paged",
      view,
      roleFilter,
      debouncedSearch,
      affiliationIds,
      statusFilters,
      countryFilters,
      inviteCodeFilters,
      isInternFilter ? workCityIds : [],
      isInternFilter ? onboardedFrom : "",
      isInternFilter ? onboardedTo : "",
      isInternFilter ? startFrom : "",
      isInternFilter ? startTo : "",
      isInternFilter ? letterStatusFilters : [],
      isInternFilter ? durationFilters : [],
      page,
      pageSize,
    ],
    queryFn: () =>
      getUsersPagedApi({
        ...activeFilters,
        page,
        page_size: pageSize,
      }),
    placeholderData: keepPreviousData,
  })

  const LETTER_STATUS_LABEL: Record<string, string> = {
    signed: "Signed",
    unsigned: "Awaiting signature",
    no_letter: "No letter",
  }

  const filterGroups: MultiFilterGroup[] = []

  if (!studentsOnly && !organizationsOnly) {
    filterGroups.push({
      key: "role",
      label: "Role",
      single: true,
      searchPlaceholder: "Search role...",
      options: ALL_ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] })),
      selected: roleFilter === "all" ? [] : [roleFilter],
      onChange: (next) => {
        const val = (next[0] as Role | undefined) ?? "all"
        if (val === "organization") {
          setView("organizations")
          setRoleFilter("all")
          setAffiliationIds([])
          setCountryFilters([])
          setInviteCodeFilters([])
          clearInternFilters()
        } else {
          setRoleFilter(val)
          if (val !== "intern") clearInternFilters()
        }
      },
    })
  }

  if (!organizationsOnly) {
    filterGroups.push({
      key: "affiliation",
      label: "Affiliation",
      searchPlaceholder: "Search university, school, org...",
      options: affiliationOptions.map((a) => ({
        value: a.id,
        label: a.name,
        sublabel: a.kind ? a.kind.charAt(0).toUpperCase() + a.kind.slice(1) : undefined,
        count: a.user_count,
      })),
      selected: affiliationIds,
      onChange: setAffiliationIds,
    })
  }

  filterGroups.push({
    key: "status",
    label: "Status",
    searchable: false,
    options: [
      { value: "active", label: "Active", count: filterOptions?.statuses?.active ?? 0 },
      { value: "inactive", label: "Inactive", count: filterOptions?.statuses?.inactive ?? 0 },
    ],
    selected: statusFilters,
    onChange: setStatusFilters,
  })

  if (!organizationsOnly) {
    filterGroups.push({
      key: "country",
      label: "Country",
      searchPlaceholder: "Search country...",
      options: (filterOptions?.countries ?? []).map((c) => ({
        value: c.value,
        label: c.label,
        count: c.count,
      })),
      selected: countryFilters,
      onChange: setCountryFilters,
    })

    const inviteOptions = [
      ...(filterOptions?.invite_codes ?? []).map((ic) => ({
        value: ic.code,
        label: ic.code,
        count: ic.count,
      })),
    ]
    if ((filterOptions?.no_invite_code_count ?? 0) > 0) {
      inviteOptions.push({
        value: "__none__",
        label: "No invite code",
        count: filterOptions!.no_invite_code_count,
      })
    }
    filterGroups.push({
      key: "invite_code",
      label: "Invite Code",
      searchPlaceholder: "Search invite code...",
      options: inviteOptions,
      selected: inviteCodeFilters,
      onChange: setInviteCodeFilters,
    })
  }

  if (isInternFilter) {
    filterGroups.push(
      {
        key: "city",
        label: "Internship City",
        searchPlaceholder: "Search city...",
        options: (filterOptions?.cities ?? []).map((c) => ({
          value: c.id,
          label: c.name,
          sublabel: c.country,
          count: c.count,
        })),
        selected: workCityIds,
        onChange: setWorkCityIds,
      },
      {
        key: "accepted_date",
        type: "date-range",
        label: "Accepted Date",
        fromLabel: "Accepted from",
        toLabel: "Accepted to",
        description: "Filters by internship letter date (or intern profile creation date).",
        from: onboardedFrom,
        to: onboardedTo,
        onChange: ({ from, to }) => {
          setOnboardedFrom(from)
          setOnboardedTo(to)
        },
      },
      {
        key: "start_date",
        type: "date-range",
        label: "Start Date",
        fromLabel: "Start from",
        toLabel: "Start to",
        description: "Filters by the intern's first day of work.",
        from: startFrom,
        to: startTo,
        onChange: ({ from, to }) => {
          setStartFrom(from)
          setStartTo(to)
        },
      },
      {
        key: "letter_status",
        label: "Letter Status",
        searchable: false,
        options: [
          { value: "signed", label: "Signed", count: filterOptions?.letter_statuses?.signed ?? 0 },
          { value: "unsigned", label: "Awaiting signature", count: filterOptions?.letter_statuses?.unsigned ?? 0 },
          { value: "no_letter", label: "No letter", count: filterOptions?.letter_statuses?.no_letter ?? 0 },
        ],
        selected: letterStatusFilters,
        onChange: setLetterStatusFilters,
      },
      {
        key: "duration",
        label: "Duration",
        searchable: false,
        options: (filterOptions?.durations ?? []).map((d) => ({
          value: String(d.weeks),
          label: `${d.weeks} week${d.weeks === 1 ? "" : "s"}`,
          count: d.count,
        })),
        selected: durationFilters,
        onChange: setDurationFilters,
      },
    )
  }

  const activeChips: Array<{ key: string; label: string; onRemove: () => void }> = []
  if (!studentsOnly && !organizationsOnly && roleFilter !== "all") {
    activeChips.push({
      key: "role",
      label: `Role: ${ROLE_LABEL[roleFilter]}`,
      onRemove: () => {
        setRoleFilter("all")
        clearInternFilters()
      },
    })
  }
  if (!organizationsOnly) {
    for (const id of affiliationIds) {
      const name = affiliationOptions.find((a) => a.id === id)?.name ?? "Affiliation"
      activeChips.push({
        key: `aff-${id}`,
        label: name,
        onRemove: () => setAffiliationIds((prev) => prev.filter((x) => x !== id)),
      })
    }
  }
  for (const st of statusFilters) {
    activeChips.push({
      key: `status-${st}`,
      label: `Status: ${st.charAt(0).toUpperCase() + st.slice(1)}`,
      onRemove: () => setStatusFilters((prev) => prev.filter((x) => x !== st)),
    })
  }
  if (!organizationsOnly) {
    for (const val of countryFilters) {
      const label = filterOptions?.countries.find((c) => c.value === val)?.label ?? val
      activeChips.push({
        key: `country-${val}`,
        label,
        onRemove: () => setCountryFilters((prev) => prev.filter((x) => x !== val)),
      })
    }
    for (const code of inviteCodeFilters) {
      activeChips.push({
        key: `ic-${code}`,
        label: code === "__none__" ? "No invite code" : `Code: ${code}`,
        onRemove: () => setInviteCodeFilters((prev) => prev.filter((x) => x !== code)),
      })
    }
  }
  if (isInternFilter) {
    for (const id of workCityIds) {
      const name = filterOptions?.cities.find((c) => c.id === id)?.name ?? "City"
      activeChips.push({
        key: `city-${id}`,
        label: `City: ${name}`,
        onRemove: () => setWorkCityIds((prev) => prev.filter((x) => x !== id)),
      })
    }
    if (onboardedFrom || onboardedTo) {
      activeChips.push({
        key: "accepted-range",
        label: `Accepted: ${onboardedFrom || "…"} → ${onboardedTo || "…"}`,
        onRemove: () => {
          setOnboardedFrom("")
          setOnboardedTo("")
        },
      })
    }
    if (startFrom || startTo) {
      activeChips.push({
        key: "start-range",
        label: `Start: ${startFrom || "…"} → ${startTo || "…"}`,
        onRemove: () => {
          setStartFrom("")
          setStartTo("")
        },
      })
    }
    for (const ls of letterStatusFilters) {
      activeChips.push({
        key: `ls-${ls}`,
        label: `Letter: ${LETTER_STATUS_LABEL[ls] ?? ls}`,
        onRemove: () => setLetterStatusFilters((prev) => prev.filter((x) => x !== ls)),
      })
    }
    for (const d of durationFilters) {
      activeChips.push({
        key: `dur-${d}`,
        label: `${d}w`,
        onRemove: () => setDurationFilters((prev) => prev.filter((x) => x !== d)),
      })
    }
  }

  useEffect(() => {
    if (!exportMenuOpen) return
    const onDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExportMenuOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [exportMenuOpen])

  const handleExportExcel = async () => {
    try {
      setExportingCsv(true)
      await exportUsersExcelApi({
        ...activeFilters,
        include_docs: exportDocs.length > 0 ? exportDocs : undefined,
      })
      setExportMenuOpen(false)
    } catch (err: any) {
      toast.error(err?.message || "Failed to export Excel")
    } finally {
      setExportingCsv(false)
    }
  }

  const handleExportDocsZip = async () => {
    try {
      setExportingZip(true)
      await exportUsersDocsZipApi({
        ...activeFilters,
        include_docs: exportDocs.length > 0 ? exportDocs : undefined,
      })
      setExportMenuOpen(false)
    } catch (err: any) {
      toast.error(err?.message || "Failed to download documents ZIP")
    } finally {
      setExportingZip(false)
    }
  }

  const handleSendInternReminders = async () => {
    try {
      setSendingReminders(true)
      const res = await sendInternDocRemindersApi(activeFilters)
      setReminderConfirmOpen(false)
      if (res.sent_count === 0 && res.skipped_count > 0) {
        toast.success(`All ${res.skipped_count} filtered intern${res.skipped_count === 1 ? "" : "s"} already completed their documents!`)
      } else {
        toast.success(
          `Sent reminders to ${res.sent_count} intern${res.sent_count === 1 ? "" : "s"}` +
            (res.skipped_count > 0 ? ` (${res.skipped_count} already complete)` : ""),
        )
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || err?.message || "Failed to send reminders")
    } finally {
      setSendingReminders(false)
    }
  }

  const filteredUsers = usersPage?.items ?? []
  const totalUsers = usersPage?.total ?? 0
  const totalPages = usersPage?.total_pages ?? 1


  const deleteMutation = useMutation({
    mutationFn: deleteUserApi,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["users"] }),
  })

  const resetLinkMutation = useMutation({
    mutationFn: async (u: User) => {
      const res = await getUserPasswordResetLinkApi(u.id)
      return { user: u, url: res.reset_url }
    },
    onSuccess: (data) => {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(data.url).catch(() => { })
      }
      setResetLinkData(data)
    },
  })

  // Deactivating (not deleting) is the right lever for an account that's
  // done but shouldn't lose its history — a judge who already scored
  // teams, most concretely: status="inactive" blocks login/every request
  // immediately (already enforced backend-wide), without touching rows
  // that reference them (e.g. competition_scores, which CASCADE on a real
  // delete and would silently erase the evaluations they gave).
  const statusMutation = useMutation({
    mutationFn: ({ id, status: next }: { id: string; status: string }) => updateUserApi(id, { status: next }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["users"] }),
  })

  if (isLoading) return <Spinner />

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-baseline gap-3">
        <h1 className="text-xl font-bold text-foreground tracking-tight">Users</h1>
        <p className="text-sm text-muted-foreground tabular-nums">
          {totalUsers} {organizationsOnly ? "organization" : "user"}{totalUsers !== 1 ? "s" : ""}
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <div
          data-tour="admin-users-toolbar"
          className="flex flex-col md:flex-row md:items-center gap-2"
        >
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={organizationsOnly ? "Search by organization, contact, or email…" : "Search by name, email, or ID…"}
            className="h-9 px-3 w-full md:w-56 lg:w-72 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors shrink-0"
          />
          <div className="flex items-center justify-between gap-2 w-full md:flex-1 min-w-0">
            <div className="shrink-0">
              <MultiFilterPopover
                groups={filterGroups}
                onClearAll={clearAllFilters}
              />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {isInternFilter && (
                <button
                  type="button"
                  onClick={() => setReminderConfirmOpen(true)}
                  disabled={totalUsers === 0 || sendingReminders}
                  className="flex items-center gap-1.5 h-9 px-3 sm:px-3.5 border border-border bg-card text-foreground text-xs sm:text-sm font-medium rounded-xl hover:bg-muted transition-colors shrink-0 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  title="Remind filtered interns who have unsigned letters or missing CV/documents"
                >
                  <BellRing size={14} className="text-primary" />
                  <span>
                    <span className="hidden sm:inline">Send </span>Reminder
                  </span>
                </button>
              )}
              {!organizationsOnly && (
                <div ref={exportMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setExportMenuOpen((v) => !v)}
                    disabled={totalUsers === 0}
                    className={cn(
                      "flex items-center gap-1.5 h-9 px-3 sm:px-3.5 border bg-card text-xs sm:text-sm font-medium rounded-xl hover:bg-muted transition-colors shrink-0 disabled:opacity-50 whitespace-nowrap cursor-pointer",
                      exportMenuOpen || exportDocs.length > 0
                        ? "border-primary text-primary"
                        : "border-border text-foreground",
                    )}
                  >
                    <FileSpreadsheet size={14} />
                    <span>
                      Export{exportDocs.length > 0 ? ` (${exportDocs.length})` : ""}
                    </span>
                    <ChevronDown size={13} className={cn("transition-transform", exportMenuOpen && "rotate-180")} />
                  </button>

                  {exportMenuOpen && (
                    <div className="absolute right-0 top-full z-50 mt-1.5 w-72 rounded-xl border border-border bg-card shadow-xl p-3 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          Include document links / files
                        </span>
                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setExportDocs(EXPORT_DOC_OPTIONS.map((o) => o.key))}
                            className="font-semibold text-primary hover:underline cursor-pointer"
                          >
                            All
                          </button>
                          {exportDocs.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setExportDocs([])}
                              className="font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-1 max-h-52 overflow-y-auto pr-1">
                        {EXPORT_DOC_OPTIONS.map((doc) => {
                          const checked = exportDocs.includes(doc.key)
                          return (
                            <label
                              key={doc.key}
                              className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs hover:bg-secondary cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setExportDocs((prev) =>
                                    prev.includes(doc.key)
                                      ? prev.filter((k) => k !== doc.key)
                                      : [...prev, doc.key],
                                  )
                                }
                                className="accent-primary shrink-0"
                              />
                              <span className={checked ? "font-semibold text-foreground" : "text-foreground"}>
                                {doc.label}
                              </span>
                            </label>
                          )
                        })}
                      </div>

                      <p className="text-[11px] text-muted-foreground leading-snug">
                        Excel links stay valid for 7 days. Leave unchecked for names &amp; details only (or all uploaded docs in ZIP).
                      </p>

                      <div className="flex flex-col gap-1.5 pt-1 border-t border-border">
                        <button
                          type="button"
                          onClick={() => void handleExportExcel()}
                          disabled={exportingCsv || exportingZip || totalUsers === 0}
                          className="w-full h-8 px-3 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50 cursor-pointer"
                        >
                          <FileSpreadsheet size={13} />
                          <span>{exportingCsv ? "Exporting Excel…" : "Export Excel (.xlsx)"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExportDocsZip()}
                          disabled={exportingZip || exportingCsv || totalUsers === 0}
                          className="w-full h-8 px-3 rounded-[10px] border border-border bg-background text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-muted disabled:opacity-50 cursor-pointer"
                        >
                          <FolderArchive size={13} />
                          <span>
                            {exportingZip
                              ? "Building ZIP…"
                              : exportDocs.length > 0
                                ? `Download ${exportDocs.length} Doc Type${exportDocs.length === 1 ? "" : "s"} (ZIP)`
                                : "Download All Docs (ZIP)"}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
              <button
                data-tour="admin-new-user-btn"
                onClick={() => setCreateOpen(true)}
                className="flex items-center gap-1.5 h-9 px-3.5 sm:px-4 bg-primary text-primary-foreground text-xs sm:text-sm font-medium rounded-xl hover:opacity-90 transition-colors shrink-0 whitespace-nowrap"
              >
                <UserPlus size={14} />
                <span>
                  {organizationsOnly ? (
                    <>
                      New org<span className="hidden sm:inline">anization</span>
                    </>
                  ) : (
                    "New user"
                  )}
                </span>
              </button>
            </div>
          </div>
        </div>

        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onRemove}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] border border-primary/40 bg-primary/5 text-xs font-medium text-foreground hover:bg-primary/10 transition-colors cursor-pointer"
              >
                <span>{chip.label}</span>
                <X size={11} className="text-muted-foreground" />
              </button>
            ))}
            <button
              type="button"
              onClick={clearAllFilters}
              className="px-2 py-1 text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Clear all
            </button>
          </div>
        )}

        <div className="flex justify-center">
          <div className="flex items-center h-9 p-1 border border-border bg-card rounded-xl text-sm">
            {([
              { key: "staff", label: "Staff" },
              { key: "students", label: "Students" },
              { key: "organizations", label: "Organizations" },
            ] as const).map((v) => (
              <button
                key={v.key}
                onClick={() => {
                  setView(v.key)
                  setRoleFilter("all")
                  clearInternFilters()
                  if (v.key === "organizations") {
                    setAffiliationIds([])
                    setCountryFilters([])
                    setInviteCodeFilters([])
                  }
                }}
                className={cn(
                  "h-7 px-3 rounded-lg transition-colors cursor-pointer",
                  view === v.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          {filteredUsers.map((u) => (
            <div
              key={u.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:p-4 bg-card border border-border rounded-2xl hover:border-muted-foreground/30 transition-colors"
            >
              <button
                onClick={() => setProfileUserId(u.id)}
                className="flex items-center gap-3 min-w-0 text-left hover:opacity-80 transition-opacity"
              >
                <div className="w-10 h-10 rounded-full bg-foreground text-background text-xs font-semibold flex items-center justify-center flex-shrink-0 overflow-hidden">
                  {u.photo_url ? (
                    <img src={u.photo_url} alt={u.full_name} className="w-full h-full object-cover" />
                  ) : (
                    (organizationsOnly && u.organization_name ? u.organization_name : u.full_name).split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase()
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-sm font-medium text-foreground truncate">
                      {organizationsOnly && u.organization_name ? `${u.organization_name} (${u.full_name})` : u.full_name}
                    </p>
                    {u.card_id && (
                      <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-primary/10 text-primary shrink-0">
                        {u.card_id}
                      </span>
                    )}
                    {organizationsOnly && u.organization_type && (
                      <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-primary/15 text-primary shrink-0">
                        {u.organization_type}
                        {u.organization_country ? ` · ${u.organization_country.toUpperCase()}` : ""}
                      </span>
                    )}
                    {u.status !== "active" && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
                        Inactive
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground truncate">
                    {u.email}
                    {!organizationsOnly && u.affiliation_name ? ` · ${u.affiliation_name}` : ""}
                    {isInternFilter && u.intern_ref_number ? ` · Ref ${u.intern_ref_number}` : ""}
                    {isInternFilter && u.intern_city_name ? ` · ${u.intern_city_name}` : ""}
                    {isInternFilter && u.intern_duration_weeks != null ? ` · ${u.intern_duration_weeks}w` : ""}
                    {isInternFilter && u.intern_onboarded_at ? ` · Accepted ${u.intern_onboarded_at}` : ""}
                    {isInternFilter && u.intern_letter_status ? ` · ${LETTER_STATUS_LABEL[u.intern_letter_status] ?? u.intern_letter_status}` : ""}
                    {!organizationsOnly && !u.affiliation_name && u.organization_name ? ` · ${u.organization_name}` : ""}
                    {organizationsOnly && u.organization_city ? ` · ${u.organization_city}` : ""}
                  </p>
                  <div className="flex sm:hidden flex-wrap gap-1 mt-1.5">
                    {u.roles.map((r) => (
                      <span key={r} className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${roleBadgeColor[r]}`}>
                        {ROLE_LABEL[r]}
                      </span>
                    ))}
                  </div>
                </div>
              </button>

              <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-2.5 sm:pt-0 border-t sm:border-t-0 border-border/40">
                <div className="hidden sm:flex flex-wrap gap-1 justify-end max-w-[220px]">
                  {u.roles.map((r) => (
                    <span key={r} className={`text-xs font-semibold px-2 py-0.5 rounded-full ${roleBadgeColor[r]}`}>
                      {ROLE_LABEL[r]}
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-1 sm:gap-1.5 w-full sm:w-auto justify-between sm:justify-start">
                  <button
                    onClick={() => resetLinkMutation.mutate(u)}
                    disabled={resetLinkMutation.isPending}
                    className="px-2 py-1 text-xs font-medium text-primary hover:opacity-80 bg-primary/10 rounded-lg transition-colors"
                    title="Generate & copy password reset link"
                  >
                    Reset link
                  </button>
                  <button
                    onClick={() => setChangePasswordUser(u)}
                    className="px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground bg-muted/40 sm:bg-transparent rounded-lg sm:rounded-none transition-colors"
                  >
                    Change password
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setEditUser(u)}
                      className="p-2 sm:p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                      title="Edit user"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      onClick={() => setDocumentsUser(u)}
                      className="p-2 sm:p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                      title="Documents"
                    >
                      <FileText size={15} />
                    </button>
                    <button
                      onClick={() => {
                        const next = u.status === "active" ? "inactive" : "active"
                        if (confirm(`${next === "inactive" ? "Deactivate" : "Reactivate"} ${u.full_name}?`)) {
                          statusMutation.mutate({ id: u.id, status: next })
                        }
                      }}
                      className="p-2 sm:p-1.5 rounded-lg text-muted-foreground hover:text-amber-500 hover:bg-amber-500/10 transition-colors"
                      title={u.status === "active" ? "Deactivate" : "Reactivate"}
                    >
                      {u.status === "active" ? <UserX size={15} /> : <UserCheck size={15} />}
                    </button>
                    <button
                      onClick={() => { if (confirm(`Delete ${u.organization_name || u.full_name}?`)) deleteMutation.mutate(u.id) }}
                      className="p-2 sm:p-1.5 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-red-500/10 transition-colors"
                      title="Delete user"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
          {filteredUsers.length === 0 && (
            <div className="flex items-center justify-center h-32 border border-dashed border-border rounded-2xl">
              <p className="text-sm text-muted-foreground">
                {debouncedSearch.trim() || roleFilter !== "all"
                  ? "No users match your search/filter"
                  : "No users yet"}
              </p>
            </div>
          )}
        </div>

        <PaginationBar
          page={page}
          pageSize={pageSize}
          total={totalUsers}
          totalPages={totalPages}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel={organizationsOnly ? "organizations" : "users"}
          isFetching={isFetching}
        />

        {createOpen && (
          <CreateUserModal
            defaultRoles={organizationsOnly ? ["organization"] : ["intern"]}
            onClose={() => setCreateOpen(false)}
            onSuccess={(createdUser) => {
              queryClient.invalidateQueries({ queryKey: ["users"] })
              queryClient.invalidateQueries({ queryKey: ["admin-website-organizations"] })
              if (createdUser?.roles?.includes("organization") || createdUser?.organization_id) {
                setView("organizations")
              }
              setCreateOpen(false)
            }}
          />
        )}

        {changePasswordUser && (
          <ChangePasswordModal
            user={changePasswordUser}
            onClose={() => setChangePasswordUser(null)}
            onSuccess={() => setChangePasswordUser(null)}
          />
        )}

        {resetLinkData && (
          <ResetLinkModal
            user={resetLinkData.user}
            url={resetLinkData.url}
            onClose={() => setResetLinkData(null)}
          />
        )}

        {reminderConfirmOpen && (
          <Modal
            title="Send Internship Document Reminders"
            onClose={() => !sendingReminders && setReminderConfirmOpen(false)}
          >
            <div className="space-y-4 text-sm">
              <p className="text-muted-foreground leading-relaxed">
                This will check the <strong className="text-foreground">{totalUsers}</strong> filtered intern{totalUsers === 1 ? "" : "s"} and send a personalized email &amp; in-app notification to anyone who still needs to:
              </p>
              <ul className="list-disc pl-5 space-y-1 text-xs text-muted-foreground">
                <li>Sign their Internship Letter</li>
                <li>Upload their CV / Resume</li>
                <li>Upload required documents (Emirates ID, Passport, Personal Picture, Clearance 1 &amp; 2)</li>
              </ul>
              <p className="text-xs text-muted-foreground">
                Interns who have already completed everything will be skipped automatically.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setReminderConfirmOpen(false)}
                  disabled={sendingReminders}
                  className="h-9 px-3.5 rounded-xl border border-border bg-card text-foreground text-xs font-medium hover:bg-muted transition-colors disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleSendInternReminders()}
                  disabled={sendingReminders}
                  className="h-9 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 transition-opacity disabled:opacity-50 cursor-pointer"
                >
                  {sendingReminders ? "Sending…" : "Send Reminders"}
                </button>
              </div>
            </div>
          </Modal>
        )}

        {documentsUser && (
          <DocumentsModal user={documentsUser} onClose={() => setDocumentsUser(null)} />
        )}

        {editUser && (
          <EditUserModal
            user={editUser}
            onClose={() => setEditUser(null)}
            onSuccess={() => {
              queryClient.invalidateQueries({ queryKey: ["users"] })
              queryClient.invalidateQueries({ queryKey: ["admin-website-organizations"] })
              setEditUser(null)
            }}
          />
        )}

        {profileUserId && (
          <UserProfileModal
            userId={profileUserId}
            onClose={() => setProfileUserId(null)}
            highlightCategory={searchFocus === "contract" ? "Contract" : undefined}
            focusDossier={searchFocus === "contract" || searchFocus === "dossier"}
          />
        )}
      </div>
    </div>
  )
}

function LmsAuthorPermissionsField({
  canPublish,
  setCanPublish,
  scopeAll,
  setScopeAll,
}: {
  canPublish: boolean
  setCanPublish: (val: boolean) => void
  scopeAll: boolean
  setScopeAll: (val: boolean) => void
}) {
  return (
    <div className="rounded-xl border border-violet-500/20 bg-violet-500/5 p-3 flex flex-col gap-3">
      <span className="text-xs font-semibold text-violet-700 dark:text-violet-400">LMS Author Permissions</span>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">Publishing access</span>
        <div className="flex rounded-lg border border-border overflow-hidden shrink-0">
          <button
            type="button"
            onClick={() => setCanPublish(false)}
            className={`h-8 px-3 text-xs font-medium transition-colors ${!canPublish
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
              }`}
          >
            Draft only
          </button>
          <button
            type="button"
            onClick={() => setCanPublish(true)}
            className={`h-8 px-3 text-xs font-medium transition-colors ${canPublish
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
              }`}
          >
            Publish access
          </button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">Content access</span>
        <div className="flex rounded-lg border border-border overflow-hidden shrink-0">
          <button
            type="button"
            onClick={() => setScopeAll(false)}
            className={`h-8 px-3 text-xs font-medium transition-colors ${!scopeAll
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
              }`}
          >
            Authored content only
          </button>
          <button
            type="button"
            onClick={() => setScopeAll(true)}
            className={`h-8 px-3 text-xs font-medium transition-colors ${scopeAll
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
              }`}
          >
            Full access
          </button>
        </div>
      </div>
    </div>
  )
}

/* ================================================================== */
/* Create user modal                                                   */
/* ================================================================== */
function CreateUserModal({
  defaultRoles = ["intern"],
  onClose,
  onSuccess,
}: {
  defaultRoles?: Role[]
  onClose: () => void
  onSuccess: (createdUser?: User) => void
}) {
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [roles, setRoles] = useState<Role[]>(defaultRoles)
  const [authorCanPublish, setAuthorCanPublish] = useState(false)
  const [authorScopeAll, setAuthorScopeAll] = useState(false)
  const [orgNameLatin, setOrgNameLatin] = useState("")
  const [orgNameArabic, setOrgNameArabic] = useState("")
  const [orgType, setOrgType] = useState("university")
  const [orgCountry, setOrgCountry] = useState("AE")
  const [orgCity, setOrgCity] = useState("")
  const [orgGrants, setOrgGrants] = useState<OrgGrantsAndQuotasData>({
    is_approved: true,
    can_publish_events: false,
    can_author_courses: false,
    can_publish_courses: false,
    course_scope_all: false,
    allowed_course_ids: [],
    quiz_scope: "own",
    allowed_quiz_template_ids: [],
    max_events: null,
    max_programs: null,
    max_cohorts: null,
    max_students_per_cohort: null,
    max_observers_per_cohort: null,
  })
  const [teamId, setTeamId] = useState("")
  const [phone, setPhone] = useState("")
  const [error, setError] = useState("")

  const { data: teams = [] } = useQuery<Team[]>({ queryKey: ["teams"], queryFn: getTeamsApi })

  const toggleRole = (role: Role) =>
    setRoles((prev) => {
      if (prev.includes(role)) return prev.filter((r) => r !== role)
      if (role === "organization" && prev.length === 1 && prev[0] === "intern") {
        return ["organization"]
      }
      return [...prev, role]
    })

  const isOrg = roles.includes("organization")

  const mutation = useMutation({
    mutationFn: async () => {
      const user = await createUserApi({
        full_name: fullName,
        email,
        password,
        roles,
        phone: phone || undefined,
        author_can_publish: roles.includes("lms_author") ? authorCanPublish : undefined,
        author_scope_all: roles.includes("lms_author") ? authorScopeAll : undefined,
        ...(isOrg
          ? {
            org_name_latin: orgNameLatin.trim() || fullName.trim(),
            org_name_arabic: orgNameArabic.trim() || undefined,
            org_type: orgType,
            org_country: orgCountry,
            org_city: orgCity.trim() || undefined,
            org_is_approved: orgGrants.is_approved,
            org_can_publish_events: orgGrants.can_publish_events,
            org_can_author_courses: orgGrants.can_author_courses,
            org_can_publish_courses: orgGrants.can_publish_courses,
            org_course_scope_all: orgGrants.course_scope_all,
            org_allowed_course_ids: orgGrants.allowed_course_ids,
            org_quiz_scope: orgGrants.quiz_scope,
            org_allowed_quiz_template_ids: orgGrants.allowed_quiz_template_ids,
            org_max_events: orgGrants.max_events,
            org_max_programs: orgGrants.max_programs,
            org_max_cohorts: orgGrants.max_cohorts,
            org_max_students_per_cohort: orgGrants.max_students_per_cohort,
            org_max_observers_per_cohort: orgGrants.max_observers_per_cohort,
          }
          : {}),
      })
      if (teamId && roles.includes("intern")) {
        await addTeamMemberApi(teamId, user.id)
      }
      return user
    },
    onSuccess: (createdUser) => onSuccess(createdUser),
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Failed to create user"),
  })

  return (
    <Modal title={isOrg ? "New organization account" : "New user"} onClose={onClose}>
      <div className="flex flex-col gap-3">
        {isOrg && (
          <div className="rounded-xl border border-primary/25 bg-primary/5 p-3 flex flex-col gap-3">
            <span className="text-xs font-semibold text-primary">Organization Profile</span>
            <Field label="Organization Name *">
              <input
                value={orgNameLatin}
                onChange={(e) => setOrgNameLatin(e.target.value)}
                placeholder="Abu Dhabi University"
                autoFocus
                className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
              />
            </Field>
            <Field label="Organization Arabic Name (optional)">
              <input
                value={orgNameArabic}
                onChange={(e) => setOrgNameArabic(e.target.value)}
                placeholder="جامعة أبوظبي"
                className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
              />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Field label="Type">
                <select
                  value={orgType}
                  onChange={(e) => setOrgType(e.target.value)}
                  className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
                >
                  <option value="university">University</option>
                  <option value="school">School</option>
                  <option value="company">Company</option>
                  <option value="government">Government</option>
                  <option value="ngo">NGO / Club</option>
                  <option value="other">Other</option>
                </select>
              </Field>
              <Field label="Country">
                <CountrySelect
                  value={orgCountry}
                  onChange={setOrgCountry}
                  valueType="code"
                  className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
                />
              </Field>
              <Field label="City">
                <CityNameSelect
                  country={orgCountry}
                  value={orgCity}
                  onChange={setOrgCity}
                  className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
                />
              </Field>
            </div>
          </div>
        )}
        <Field label={isOrg ? "Contact person full name *" : "Full name"}>
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Jane Smith" autoFocus={!isOrg}
            className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors" />
        </Field>
        <Field label="Email">
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jane@example.com" type="email"
            className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors" />
        </Field>
        <Field label="Password">
          <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••"
            className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors" />
        </Field>
        <Field label="Roles">
          <div className="flex flex-wrap gap-1.5">
            {ALL_ROLES.map((r) => (
              <label
                key={r}
                className={cn(
                  "flex items-center px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors select-none",
                  roles.includes(r) ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted"
                )}
              >
                <input type="checkbox" checked={roles.includes(r)} onChange={() => toggleRole(r)} className="hidden" />
                {ROLE_LABEL[r]}
              </label>
            ))}
          </div>
        </Field>
        {roles.includes("lms_author") && (
          <LmsAuthorPermissionsField
            canPublish={authorCanPublish}
            setCanPublish={setAuthorCanPublish}
            scopeAll={authorScopeAll}
            setScopeAll={setAuthorScopeAll}
          />
        )}
        {roles.includes("organization") && (
          <OrgGrantsAndQuotasForm
            data={orgGrants}
            onChange={setOrgGrants}
          />
        )}
        {roles.includes("intern") && (
          <Field label="Team (optional)">
            <select value={teamId} onChange={(e) => setTeamId(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors cursor-pointer">
              <option value="" className="bg-card text-foreground">— No team —</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id} className="bg-card text-foreground">{t.name}</option>
              ))}
            </select>
          </Field>
        )}
        <Field label="WhatsApp number (optional)">
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+971 50 000 0000"
            className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors" />
        </Field>
        {error && <p className="text-xs text-red-500">{error}</p>}
        <ModalActions
          onCancel={onClose} onConfirm={() => mutation.mutate()}
          loading={mutation.isPending} disabled={!fullName.trim() || !email.trim() || !password.trim() || roles.length === 0 || (isOrg && !orgNameLatin.trim())}
          label={isOrg ? "Create organization" : "Create user"}
        />
      </div>
    </Modal>
  )
}

/* ================================================================== */
/* Reset link modal                                                    */
/* ================================================================== */
function ResetLinkModal({
  user,
  url,
  onClose,
}: {
  user: User
  url: string
  onClose: () => void
}) {
  const [copied, setCopied] = useState(true)

  const handleCopy = () => {
    navigator.clipboard?.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <Modal title={`Password reset link — ${user.organization_name || user.full_name}`} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <p className="text-xs text-muted-foreground">
          Share this direct link with <strong>{user.email}</strong> so they can set or reset their password (valid for 72 hours):
        </p>
        <div className="rounded-xl border border-border bg-background p-3 font-mono text-xs text-foreground break-all select-all">
          {url}
        </div>
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 border border-border rounded-xl text-xs font-medium text-muted-foreground hover:bg-muted transition-colors"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="h-9 px-4 bg-primary text-primary-foreground rounded-xl text-xs font-medium hover:opacity-90 transition-colors"
          >
            {copied ? "Copied to clipboard ✓" : "Copy link"}
          </button>
        </div>
      </div>
    </Modal>
  )
}

/* ================================================================== */
/* Change password modal                                               */
/* ================================================================== */
function ChangePasswordModal({ user, onClose, onSuccess }: {
  user: User; onClose: () => void; onSuccess: () => void
}) {
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState("")

  const mutation = useMutation({
    mutationFn: () => updateUserApi(user.id, { password }),
    onSuccess,
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Failed to update password"),
  })

  const mismatch = confirm.length > 0 && password !== confirm

  return (
    <Modal title={`Change password — ${user.full_name}`} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <Field label="New password">
          <PasswordInput
            value={password} onChange={(e) => { setPassword(e.target.value); setError("") }}
            placeholder="••••••••" autoFocus
            className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
          />
        </Field>
        <Field label="Confirm password">
          <PasswordInput
            value={confirm} onChange={(e) => setConfirm(e.target.value)}
            placeholder="••••••••"
            className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
          />
          {mismatch && <p className="text-xs text-red-500 mt-1">Passwords do not match</p>}
        </Field>
        {error && <p className="text-xs text-red-500">{error}</p>}
        <ModalActions
          onCancel={onClose} onConfirm={() => mutation.mutate()}
          loading={mutation.isPending}
          disabled={!password.trim() || password !== confirm}
          label="Update password"
        />
      </div>
    </Modal>
  )
}

/* ================================================================== */
/* Documents modal                                                     */
/* ================================================================== */

type DocTemplate = { id: string; key: string; name: string; roles: string[]; body_text?: string }

const DOC_TYPE_LABEL: Record<string, string> = {
  certificate: "Certificate",
  confirmation_letter: "Confirmation Letter",
  completion_letter: "Completion Letter",
  recommendation_letter: "Recommendation Letter",
}

function templateDocType(key: string): string {
  for (const suffix of ["recommendation_letter", "completion_letter", "confirmation_letter", "certificate"]) {
    if (key.endsWith(suffix)) return suffix
  }
  return key
}

function prefillText(tpl: DocTemplate, user: User): string {
  const text = tpl.body_text ?? ""
  const startDate = user.created_at
    ? new Date(user.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
    : "[start date]"
  const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
  const role = tpl.roles[0] ?? "member"
  return text
    .replace(/{name}/g, user.full_name)
    .replace(/{start_date}/g, startDate)
    .replace(/{end_date}/g, today)
    .replace(/{role}/g, role.charAt(0).toUpperCase() + role.slice(1))
    .replace(/{program}/g, `${role.charAt(0).toUpperCase() + role.slice(1)} Program`)
}

function DocumentsModal({ user, onClose }: { user: User; onClose: () => void }) {
  const [selected, setSelected] = useState<DocTemplate | null>(null)
  const [bodyText, setBodyText] = useState("")
  const [signatoryName, setSignatoryName] = useState("")
  const [signatoryTitle, setSignatoryTitle] = useState("")
  const [documentDate, setDocumentDate] = useState("")
  const [documentTitle, setDocumentTitle] = useState("")
  const [fileUrl, setFileUrl] = useState<string | null>(null)
  const [error, setError] = useState("")

  const { data: allTemplates = [], isLoading } = useQuery({
    queryKey: ["admin-templates"],
    queryFn: listAdminTemplatesApi,
  })

  const { data: systemSettings } = useQuery<any>({
    queryKey: ["admin-settings"],
    queryFn: getSettingsApi,
  })

  // Filter to only templates relevant to this user's roles
  const templates: DocTemplate[] = allTemplates.filter((t) =>
    t.roles.some((r) => user.roles.includes(r as any))
  )

  function pickTemplate(t: DocTemplate) {
    setSelected(t)
    setBodyText(prefillText(t, user))
    setSignatoryName(systemSettings?.admin_signatory_name || "ABDULLAH ALSALMANI")
    setSignatoryTitle(systemSettings?.admin_signatory_title || "Co-Founder & CEO of SpacePoint")
    setDocumentTitle(t.name)

    const today = new Date().toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric" })
    setDocumentDate(today)

    setFileUrl(null)
    setError("")
  }

  const generate = useMutation({
    mutationFn: () => adminGenerateDocumentApi({
      user_id: user.id,
      template_key: selected!.key,
      body_text: bodyText,
      signatory_name: signatoryName || undefined,
      signatory_title: signatoryTitle || undefined,
      date: documentDate || undefined,
      title: documentTitle || undefined,
    }),
    onSuccess: (r) => { setFileUrl(r.file_url); setError("") },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Generation failed"),
  })

  return (
    <Modal title={`Generate document — ${user.full_name}`} onClose={onClose}>
      <div className="flex flex-col gap-4">

        {/* ── Step 1: template picker ── */}
        {!selected ? (
          <>
            <p className="text-xs text-muted-foreground">
              Select a document template for this user.
            </p>
            {isLoading ? (
              <Spinner />
            ) : templates.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">
                No templates available for this user's roles.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {templates.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => pickTemplate(t)}
                    className="flex items-start gap-3 p-3 text-left border border-border rounded-xl hover:border-primary/50 hover:bg-primary/5 transition-colors"
                  >
                    <FileText size={15} className="text-primary mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{t.name}</p>
                      <p className="text-xs text-muted-foreground capitalize mt-0.5">
                        {DOC_TYPE_LABEL[templateDocType(t.key)] ?? t.key}
                        {" · "}
                        {t.roles.map((r) => r.charAt(0).toUpperCase() + r.slice(1)).join(", ")}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          /* ── Step 2: edit text + generate ── */
          <>
            <div className="flex items-center gap-2">
              <button
                onClick={() => { setSelected(null); setFileUrl(null); setError("") }}
                className="text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                ← Back
              </button>
              <span className="text-xs text-muted-foreground">·</span>
              <p className="text-xs font-medium text-foreground">{selected.name}</p>
            </div>

            <Field label="Document text">
              <textarea
                value={bodyText}
                onChange={(e) => { setBodyText(e.target.value); setError("") }}
                rows={7}
                className="w-full px-3 py-2 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors resize-none"
              />
            </Field>

            <div className="flex flex-col gap-3 mt-1">
              <Field label="Document Title">
                <input
                  value={documentTitle}
                  onChange={(e) => setDocumentTitle(e.target.value)}
                  placeholder="e.g. Recommendation Letter"
                  className="w-full h-9 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
                />
              </Field>
              <Field label="Date">
                <input
                  value={documentDate}
                  onChange={(e) => setDocumentDate(e.target.value)}
                  placeholder="e.g. 27 June 2026"
                  className="w-full h-9 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
                />
              </Field>
              <Field label="Signatory Name">
                <input
                  value={signatoryName}
                  onChange={(e) => setSignatoryName(e.target.value)}
                  placeholder="e.g. Abdullah Alsalmani"
                  className="w-full h-9 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
                />
              </Field>
              <Field label="Signatory Title">
                <input
                  value={signatoryTitle}
                  onChange={(e) => setSignatoryTitle(e.target.value)}
                  placeholder="e.g. Co-Founder & CEO"
                  className="w-full h-9 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
                />
              </Field>
            </div>

            <div className="flex flex-col gap-1.5 mt-1">
              <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                Signatory Signature
              </label>
              <div className="relative overflow-hidden rounded-xl border border-border bg-muted/20 p-2 flex items-center justify-center min-h-[40px] max-w-[200px]">
                {systemSettings?.admin_signature_url ? (
                  <img
                    src={systemSettings.admin_signature_url}
                    alt="Admin signature"
                    className="max-h-8 object-contain dark:invert"
                  />
                ) : (
                  <span className="text-[10px] text-amber-500 italic">No admin signature uploaded in settings</span>
                )}
              </div>
            </div>

            {error && <p className="text-xs text-red-500">{error}</p>}

            {fileUrl ? (
              <div className="flex flex-col gap-2">
                <a
                  href={fileUrl} target="_blank" rel="noreferrer"
                  className="flex items-center justify-center gap-1.5 h-10 bg-emerald-600 text-white rounded-xl text-sm font-medium hover:opacity-90 transition-colors"
                >
                  <FileText size={14} /> Open document ↗
                </a>
                <button
                  onClick={() => { setFileUrl(null) }}
                  className="h-9 border border-border rounded-xl text-sm text-muted-foreground hover:bg-muted transition-colors"
                >
                  Generate another
                </button>
              </div>
            ) : (
              <button
                onClick={() => generate.mutate()}
                disabled={!bodyText.trim() || generate.isPending}
                className="h-10 bg-primary text-primary-foreground rounded-xl text-sm font-medium hover:opacity-90 transition-colors disabled:opacity-50"
              >
                {generate.isPending ? "Generating…" : "Generate document"}
              </button>
            )}
          </>
        )}

        <button
          onClick={onClose}
          className="w-full h-9 border border-border rounded-xl text-sm font-medium text-muted-foreground hover:bg-muted transition-colors"
        >
          Done
        </button>
      </div>
    </Modal>
  )
}

/* ================================================================== */
/* Edit user modal                                                     */
/* ================================================================== */
function EditUserModal({ user, onClose, onSuccess }: { user: User; onClose: () => void; onSuccess: () => void }) {
  const [fullName, setFullName] = useState(user.full_name)
  const [email, setEmail] = useState(user.email)
  const [roles, setRoles] = useState<Role[]>(user.roles)
  const [authorCanPublish, setAuthorCanPublish] = useState(user.author_can_publish ?? false)
  const [authorScopeAll, setAuthorScopeAll] = useState(user.author_scope_all ?? false)
  const [orgNameLatin, setOrgNameLatin] = useState(user.organization_name || "")
  const [orgNameArabic, setOrgNameArabic] = useState(user.organization_name_arabic || "")
  const [orgType, setOrgType] = useState(user.organization_type || "university")
  const [orgCountry, setOrgCountry] = useState(user.organization_country || user.country || "AE")
  const [orgCity, setOrgCity] = useState(user.organization_city || user.city_other || "")
  const [orgGrants, setOrgGrants] = useState<OrgGrantsAndQuotasData>({
    is_approved: user.org_is_approved ?? true,
    can_publish_events: user.org_can_publish_events ?? false,
    can_author_courses: user.org_can_author_courses ?? false,
    can_publish_courses: user.org_can_publish_courses ?? false,
    course_scope_all: user.org_course_scope_all ?? false,
    allowed_course_ids: user.org_allowed_course_ids || [],
    quiz_scope: (user.org_quiz_scope as "all" | "selected" | "own") || "own",
    allowed_quiz_template_ids: user.org_allowed_quiz_template_ids || [],
    max_events: user.org_max_events ?? null,
    max_programs: user.org_max_programs ?? null,
    max_cohorts: user.org_max_cohorts ?? null,
    max_students_per_cohort: user.org_max_students_per_cohort ?? null,
    max_observers_per_cohort: user.org_max_observers_per_cohort ?? null,
  })
  const [phone, setPhone] = useState(user.phone || "")
  const [avatar, setAvatar] = useState(user.avatar || "")
  const [error, setError] = useState("")
  const isStudent = user.roles.includes("student")
  const isOrg = roles.includes("organization")

  const toggleRole = (role: Role) =>
    setRoles((prev) => (prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]))

  const mutation = useMutation({
    mutationFn: () => updateUserApi(user.id, {
      full_name: fullName, email, roles, phone: phone || undefined,
      // Only sent for students — avatar is the live-games identity, and
      // there is nothing for a staff account to set it on.
      ...(isStudent ? { avatar: avatar || undefined } : {}),
      ...(roles.includes("lms_author") ? { author_can_publish: authorCanPublish, author_scope_all: authorScopeAll } : {}),
      ...(isOrg
        ? {
          org_name_latin: orgNameLatin.trim() || fullName.trim(),
          org_name_arabic: orgNameArabic.trim(),
          org_type: orgType,
          org_country: orgCountry,
          org_city: orgCity.trim(),
          org_is_approved: orgGrants.is_approved,
          org_can_publish_events: orgGrants.can_publish_events,
          org_can_author_courses: orgGrants.can_author_courses,
          org_can_publish_courses: orgGrants.can_publish_courses,
          org_course_scope_all: orgGrants.course_scope_all,
          org_allowed_course_ids: orgGrants.allowed_course_ids,
          org_quiz_scope: orgGrants.quiz_scope,
          org_allowed_quiz_template_ids: orgGrants.allowed_quiz_template_ids,
          org_max_events: orgGrants.max_events,
          org_max_programs: orgGrants.max_programs,
          org_max_cohorts: orgGrants.max_cohorts,
          org_max_students_per_cohort: orgGrants.max_students_per_cohort,
          org_max_observers_per_cohort: orgGrants.max_observers_per_cohort,
        }
        : {}),
    }),
    onSuccess,
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Failed to update user"),
  })

  return (
    <Modal title={`Edit ${isOrg ? "organization" : "user"} — ${user.organization_name || user.full_name}`} onClose={onClose}>
      <div className="flex flex-col gap-3">
        {isOrg && (
          <div className="rounded-xl border border-primary/25 bg-primary/5 p-3 flex flex-col gap-3">
            <span className="text-xs font-semibold text-primary">Organization Profile</span>
            <Field label="Organization Name *">
              <input
                value={orgNameLatin}
                onChange={(e) => setOrgNameLatin(e.target.value)}
                placeholder="Abu Dhabi University"
                className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
              />
            </Field>
            <Field label="Organization Arabic Name (optional)">
              <input
                value={orgNameArabic}
                onChange={(e) => setOrgNameArabic(e.target.value)}
                placeholder="جامعة أبوظبي"
                className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
              />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Field label="Type">
                <select
                  value={orgType}
                  onChange={(e) => setOrgType(e.target.value)}
                  className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
                >
                  <option value="university">University</option>
                  <option value="school">School</option>
                  <option value="company">Company</option>
                  <option value="government">Government</option>
                  <option value="ngo">NGO / Club</option>
                  <option value="other">Other</option>
                </select>
              </Field>
              <Field label="Country">
                <CountrySelect
                  value={orgCountry}
                  onChange={setOrgCountry}
                  valueType="code"
                  className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
                />
              </Field>
              <Field label="City">
                <CityNameSelect
                  country={orgCountry}
                  value={orgCity}
                  onChange={setOrgCity}
                  className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
                />
              </Field>
            </div>
          </div>
        )}
        <Field label={isOrg ? "Contact person full name" : "Full name"}>
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Jane Smith" autoFocus
            className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors" />
        </Field>
        <Field label="Email">
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jane@example.com" type="email"
            className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors" />
        </Field>
        <Field label="Roles">
          <div className="flex flex-wrap gap-1.5">
            {ALL_ROLES.map((r) => (
              <label
                key={r}
                className={cn(
                  "flex items-center px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors select-none",
                  roles.includes(r) ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted"
                )}
              >
                <input type="checkbox" checked={roles.includes(r)} onChange={() => toggleRole(r)} className="hidden" />
                {ROLE_LABEL[r]}
              </label>
            ))}
          </div>
        </Field>
        {roles.includes("lms_author") && (
          <LmsAuthorPermissionsField
            canPublish={authorCanPublish}
            setCanPublish={setAuthorCanPublish}
            scopeAll={authorScopeAll}
            setScopeAll={setAuthorScopeAll}
          />
        )}
        {roles.includes("organization") && (
          <OrgGrantsAndQuotasForm
            data={orgGrants}
            onChange={setOrgGrants}
          />
        )}
        <Field label="WhatsApp number (optional)">
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+971 50 000 0000"
            className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors" />
        </Field>
        {isStudent && (
          <>
            <Field label="Avatar">
              <div className="flex flex-wrap gap-1.5">
                {AVATAR_PRESETS.map((preset) => {
                  const Icon = preset.icon
                  const active = avatar === preset.key
                  return (
                    <button
                      key={preset.key}
                      onClick={() => setAvatar(active ? "" : preset.key)}
                      title={preset.label}
                      className={cn(
                        "size-10 rounded-xl border flex items-center justify-center transition-colors",
                        active ? "border-primary bg-primary/10 text-primary"
                          : "border-border text-muted-foreground hover:bg-muted",
                      )}
                    >
                      <Icon size={16} />
                    </button>
                  )
                })}
              </div>
            </Field>
          </>
        )}
        {error && <p className="text-xs text-red-500">{error}</p>}
        <ModalActions
          onCancel={onClose} onConfirm={() => mutation.mutate()}
          loading={mutation.isPending} disabled={!fullName.trim() || !email.trim() || roles.length === 0 || (isOrg && !orgNameLatin.trim())}
          label="Save changes"
        />
      </div>
    </Modal>
  )
}
