/** The eight roles in the unified platform (PLAN §1). */
export type Role =
  | "admin"
  | "intern"
  | "leader"
  | "applicant"
  | "instructor"
  | "facilitator"
  | "ambassador"
  | "teacher"
  | "operations"
  // Inventory phase (I0-2). NOTE: neither has a frontend home yet — the pages
  // they need land in I1-4. Assignable so an admin can prepare accounts, but
  // a user holding only one of these has nowhere useful to be redirected to
  // until then. See INVENTORY_EXECUTION_PLAN.md.
  | "coo"
  | "storekeeper"
  // LMS phase (LM0-2). Students live at /learn/* — a separate surface with its
  // own shell, login and navbar, mounted outside the portal's auth layout. A
  // student who lands on "/" is redirected there by `indexRoute.beforeLoad`;
  // they have no portal home and are not meant to.
  | "student"
  // Competition domain (2026-08-24). A temporary, cohort-scoped judging
  // account — zero ops access, lives at /judge/*.
  | "judge"
  // LMS Author (2026-10). Partner course and learning path authoring.
  | "lms_author"
  // Observer (2026-10). A testing label, not a workspace — observers run
  // the student engine via /learn boards. Never an activeRole (see
  // AuthContext.resolveActiveRole + RoleSwitcher filtering); listed here
  // so multi-role accounts carrying it type-check and label correctly.
  | "observer"
  | "organization"
  | "mentor"
  | "bd_applicant"
  | "bd_partner"
  // Developer role (2026-12) — owns /dev/backlog and the internal Portal Docs Wiki.
  | "developer";

/**
 * There is deliberately no `ROLE_DOMAIN` map. One existed until I0-1
 * (2026-07-28) but nothing ever imported it, so it drifted and the plan's
 * decision register ended up citing a constant that did nothing.
 *
 * Role → domain routing actually lives in two places, and those are the ones to
 * edit:
 *   - `router.tsx` `indexRoute.beforeLoad` — where "/" sends each active role.
 *   - `components/layout/Sidebar.tsx` `getNavItems(pathname, activeRole)` —
 *     which nav set renders, chosen by URL path first and active role second.
 */

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Admin",
  intern: "Intern",
  leader: "Team Leader",
  applicant: "Instructor Application",
  instructor: "Instructor",
  facilitator: "Facilitator",
  ambassador: "Ambassador",
  teacher: "Teacher",
  operations: "Operations",
  coo: "COO",
  storekeeper: "Storekeeper",
  student: "Student",
  judge: "Judge",
  lms_author: "LMS Author",
  observer: "Observer",
  organization: "Organization",
  mentor: "Mentor",
  bd_applicant: "BD Partner Application",
  bd_partner: "BD Partner",
  developer: "Developer",
};

export type OrgSandboxRole = "owner" | "coordinator" | "instructor" | "judge" | "observer";

export const ORG_ROLE_LABEL: Record<OrgSandboxRole, string> = {
  owner: "Owner",
  coordinator: "Coordinator",
  instructor: "Instructor",
  judge: "Judge",
  observer: "Observer",
};

export interface User {
  id: string;
  full_name: string;
  email: string;
  roles: Role[];
  status: string;
  student_id?: string | null;
  author_can_publish?: boolean;
  author_scope_all?: boolean;
  organization_id?: string | null;
  organization_name?: string | null;
  organization_name_arabic?: string | null;
  organization_type?: string | null;
  organization_country?: string | null;
  organization_city?: string | null;
  /** Primary sandbox role inside a partner organization. */
  org_role?: OrgSandboxRole | null;
  /** All sandbox roles this member holds inside their partner organization. */
  org_roles?: OrgSandboxRole[];
  is_certified_instructor?: boolean;
  applicant_also_grant_role?: string | null;
  affiliation_id?: string | null;
  affiliation_name?: string | null;
  intern_onboarded_at?: string | null;
  intern_ref_number?: string | null;
  intern_city_name?: string | null;
  intern_duration_weeks?: number | null;
  intern_letter_status?: "signed" | "unsigned" | "no_letter" | string | null;
  intern_profile?: {
    ref_number?: string | null;
    university_id_number?: string | null;
    department?: string | null;
    start_date?: string | null;
    duration_weeks?: number | null;
    hours_per_week?: number | null;
    work_city_name?: string | null;
    supervisor_name?: string | null;
    supervisor_email?: string | null;
    supervisor_phone?: string | null;
    letter_date?: string | null;
    letter_signed_at?: string | null;
    letter_url?: string | null;
    signed_letter_url?: string | null;
  } | null;
  org_is_approved?: boolean;
  org_can_publish_events?: boolean;
  org_can_author_courses?: boolean;
  org_can_publish_courses?: boolean;
  org_course_scope_all?: boolean;
  org_allowed_course_ids?: string[];
  org_quiz_scope?: "all" | "selected" | "own" | string;
  org_allowed_quiz_template_ids?: string[];
  org_max_events?: number | null;
  org_max_programs?: number | null;
  org_max_cohorts?: number | null;
  org_max_students_per_cohort?: number | null;
  org_max_observers_per_cohort?: number | null;
  /** The account's default game avatar — an AVATAR_PRESETS key. A run still
   * snapshots its own, this is what it defaults from. */
  avatar?: string | null;
  mascot_id?: string | null;
  /** The code this person typed at signup. */
  invitation_code_used?: string | null;
  /** All invitation codes redeemed by this user. */
  invitation_codes_used?: { code: string; label: string | null; kind: string; redeemed_at: string }[];
  /** Resolved from the linked Contact — absent for accounts without one. */
  school_name?: string | null;
  phone?: string | null;
  country?: string | null;
  invite_code?: string | null;
  photo_url?: string | null;
  linkedin_url?: string | null;
  must_change_password?: boolean;
  created_at?: string;
  last_login_at?: string | null;
  // SP-0000 identity number (services/documents/id_card.py), shared across
  // every role this person holds. Null until assigned.
  card_number?: number | null;
  card_id?: string | null;
  // Resolved from the user's linked Contact — null/absent for staff users
  // without one, or students who never provided them.
  date_of_birth?: string | null;
  birthdate?: string | null;
  grade?: string | null;
  // The user's own city (2026-08-08), available to every role.
  city_id?: string | null;
  city_name?: string | null;
  // Free-text "Other" city (2026-08-08) — typed when the chosen country has
  // no SpacePoint city; mutually exclusive with city_id in practice.
  city_other?: string | null;
  // Applicant-derived fields (instructors/facilitators/applicants). Null/absent
  // when the user has no applicant_profile. Structured — reference `cities`.
  city_of_residence_id?: string | null;
  deliver_city_ids?: string[] | null;
  // Names resolved server-side (2026-08-09) so display surfaces don't each
  // fetch /public/cities to build an id->name map. deliver_city_names follows
  // deliver_city_ids order but omits deleted cities, so it can be SHORTER —
  // never index one array by the other's position.
  city_of_residence_name?: string | null;
  deliver_city_names?: string[] | null;
  has_own_transportation?: boolean | null;
  nationality?: string | null;
  work_status?: string | null;
  fluent_languages?: string[] | null;
  graduated_university?: string | null;
  missing_profile_fields?: string[];
}

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  token_type: string;
}

export interface Notification {
  id: string;
  user_id: string;
  title: string;
  body: string | null;
  type?: string | null;
  link?: string | null;
  is_read: boolean;
  created_at: string;
}
