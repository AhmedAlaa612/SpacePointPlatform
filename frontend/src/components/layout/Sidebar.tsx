import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Antenna,
  Award,
  Bell,
  BookOpen,
  Boxes,
  Briefcase,
  Building2,
  Cake,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock,
  CreditCard,
  FileText,
  FolderOpen,
  GitMerge,
  Globe,
  GraduationCap,
  Layers,
  LayoutGrid,
  LayoutList,
  LifeBuoy,
  ListChecks,
  ListTodo,
  LogOut,
  Mail,
  Menu,
  Newspaper,
  Orbit,
  PanelLeftClose,
  PanelLeftOpen,
  PlayCircle,
  Presentation,
  QrCode,
  Settings as SettingsIcon,
  Share2,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Tag,
  Target,
  Ticket,
  Trophy,
  Truck,
  UserCog,
  Users,
  Video,
  Wallet,
  Warehouse,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useMyAccessGrants } from "@/hooks/useMyAccessGrants";
import { getNotificationsApi, markAllReadApi, markReadApi } from "@/api/notifications";
import { getPaymentSummaryApi } from "@/api/instructors/payments";
import { ORG_ROLE_LABEL, ROLE_LABEL, type Notification, type OrgSandboxRole, type Role } from "@/types/shared";
import { orgRoleHomePath, roleHomePath } from "@/lib/roleHome";
import { DomainIcon } from "@/components/ui/DomainIcon";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { PLAIN_LOGO } from "@/lib/logos";
import { BODY_BACKGROUND } from "@/lib/theme";
import { slugifyTourId } from "@/lib/tours";
import { cn } from "@/lib/utils";
import { TourProvider } from "@/context/TourContext";
import { TutorialLauncherMenu } from "@/components/ui/SpacePointTourCard";
import { TicketLauncherMenu } from "@/components/dev/TicketLauncherMenu";
import { CompleteProfileModal } from "@/components/CompleteProfileModal";

interface NavItem {
  label: string;
  to?: string;
  icon: LucideIcon;
  children?: NavItem[];
}

/** Per-label icon lookup so the (verbatim) nav-link branching stays terse. */
const ICONS: Record<string, LucideIcon> = {
  Dashboard: LayoutGrid,
  Board: LayoutGrid,
  Overview: LayoutGrid,
  Tracker: ListChecks,
  "Team Management": Users,
  "User Management": Users,
  Documents: FileText,
  "Personal Documents": FileText,
  "Students Progress": FileText,
  Applications: ClipboardList,
  Forms: FileText,
  Settings: SettingsIcon,
  "Profile & Settings": UserCog,
  "Test Accounts": UserCog,
  "Instructor ID Card": CreditCard,
  "ID Card": CreditCard,
  Leads: Target,
  Tasks: ListTodo,
  Network: Share2,
  Materials: FolderOpen,
  Leaderboard: Trophy,
  Tournament: Trophy,
  "My Sessions": GraduationCap,
  Sessions: CalendarDays,
  "This Week": CalendarDays,
  "Reviews": ListChecks,
  "Sessions Calendar": CalendarDays,
  Training: PlayCircle,
  "Instructor Training": PlayCircle,
  "SatKit Training": PlayCircle,
  Library: BookOpen,
  "Instructor Library": BookOpen,
  "Library Resources": BookOpen,
  "Instructor Assessment": ListChecks,
  Assessment: ListChecks,
  "Instructor Applications": ClipboardList,
  "Facilitator ID": CreditCard,
  Payments: Wallet,
  Status: Activity,
  Videos: Video,
  Modules: LayoutList,
  Application: ClipboardList,
  Applicants: ClipboardList,
  "Invitation Codes": Ticket,
  Instructors: Users,
  "Space Mentors": Users,
  Mentors: Users,
  "Mentors List": Users,
  Topics: Tag,
  Directory: Globe,
  Availability: Clock,
  "Mentor Portal": UserCog,
  "Mentor Settings": SettingsIcon,
  "Mentor Profile": UserCog,
  "Public Directory": Globe,
  LMS: BookOpen,
  Facilitators: Users,
  Certificates: Award,
  Titles: Award,
  Badges: Trophy,
  Programs: BookOpen,
  "Managed Programs": BookOpen,
  Cohorts: GraduationCap,
  "Managed Cohorts": GraduationCap,
  Contacts: Users,
  "Merge Reviews": GitMerge,
  "Check-in": QrCode,
  Operations: Warehouse,
  Inventory: Warehouse,
  "Ground Station": Antenna,
  "Ground Station Devices": Antenna,
  "My Articles": Newspaper,
  Website: Globe,
  "General Config": SettingsIcon,
  "Programs & Pricing": BookOpen,
  "Partners & Clients": Users,
  "Media & Press": Newspaper,
  "Newsletters & Leads": Bell,
  Events: CalendarDays,
  "My Events": CalendarDays,
  "Landing Pages": Globe,
  "Programs & Cohorts": Layers,
  Team: Users,
  Birthdays: Cake,
  Announcements: Mail,
  "Admin Hub": UserCog,
  Kits: Boxes,
  "My Kits & Items": Boxes,
  Stock: LayoutList,
  Fulfilment: Wrench,
  Procurement: ShoppingBag,
  "Delivery Settings": SettingsIcon,
  Catalogue: ClipboardList,
  Vendors: Truck,
  Clients: Users,
  "Invoices & Quotes": FileText,
  Sales: ShoppingCart,
  "Business Development": Briefcase,
  Assignments: ClipboardList,
  "Leads & Pool": Target,
  "Lead Pool": Target,
  "My Assignments": ClipboardList,
  Commissions: Wallet,
  Config: SettingsIcon,
  "Partners & Onboarding": Users,
  "Onboarding CMS": Layers,
  Onboarding: Layers,
  "Program Requests": GraduationCap,
  "Coverage & Care+": ShieldCheck,
  "Support & RMA": LifeBuoy,
  "Program Estimator": Layers,
  Shop: ShoppingCart,
  Learn: GraduationCap,
  Students: Users,
  "Invite Codes": Ticket,
  Interns: Users,
  Ambassadors: Share2,
  Courses: BookOpen,
  Books: BookOpen,
  Nebula: Presentation,
  "Learning Paths": GitMerge,
  "Live Quiz": PlayCircle,
  "Quiz Bank": ListChecks,
  Missions: Target,
  Progress: Activity,
  Orbit: Orbit,
  "Component library": Boxes,
  "Student Navigation": SettingsIcon,
  Organizations: Building2,
};

const mk = (label: string, to: string): NavItem => ({ label, to, icon: ICONS[label] ?? FileText });
const mkGroup = (label: string, to: string | undefined, children: NavItem[]): NavItem => ({
  label,
  to,
  icon: ICONS[label] ?? Users,
  children,
});

const LMS_GROUP = mkGroup("LMS", undefined, [
  mk("Courses", "/lms-authoring/courses"),
  mk("Books", "/lms-authoring/books"),
  mk("Learning Paths", "/lms-authoring/learning-paths"),
  mk("Programs", "/lms-authoring/curriculum"),
  mk("Live Quiz", "/lms-authoring/games"),
  mk("Quiz Bank", "/lms-authoring/quiz-bank"),
  mk("Missions", "/lms-authoring/missions"),
  mk("Orbit", "/lms-authoring/orbit"),
  mk("Students", "/lms-authoring/students"),
  mk("Invite Codes", "/lms-authoring/invite-codes"),
  mk("Progress", "/lms-authoring/progress"),
  mk("Component library", "/lms-authoring/design-library"),
]);

const LMS_OPS_GROUP = mkGroup("LMS", undefined, [
  ...LMS_GROUP.children!,
  mk("Student Navigation", "/lms-authoring/student-navigation"),
  mk("Ground Station Devices", "/operations/ground-station-devices"),
]);

const BD_GROUP = mkGroup("Business Development", undefined, [
  mk("Assignments", "/bd/assignments"),
  mk("Leads", "/bd/leads"),
  mk("Partners & Onboarding", "/bd/partners"),
  mk("Onboarding CMS", "/bd/onboarding"),
  mk("Invite Codes", "/bd/invitations"),
  mk("Commissions", "/bd/commissions"),
  mk("Config", "/bd/config"),
]);

// Unified Admin sidebar: Inbox request tools (Applications, Role Requests, Documents)
// live directly on the Admin Hub dashboard, while Instructor / Intern / Ambassador
// areas sit in collapsible sub-groups.
const ADMIN_NAV_ITEMS: NavItem[] = [
  mk("Dashboard", "/admin"),
  mk("User Management", "/admin/users"),
  mkGroup("Instructors", undefined, [
    mk("Overview", "/instructors/admin/overview"),
    mk("Applicants", "/instructors/admin/applicants"),
    mk("Instructors", "/instructors/admin/instructors"),
    mk("Invitation Codes", "/instructors/admin/invitations"),
    mk("Facilitators", "/instructors/admin/facilitators"),
    mk("Payments", "/instructors/admin/payments"),
    mk("Certificates", "/instructors/admin/certificates"),
  ]),
  mkGroup("Interns", undefined, [
    mk("Dashboard", "/interns"),
    mk("Tracker", "/interns/tracker"),
    mk("Team Management", "/interns/admin"),
  ]),
  mkGroup("Ambassadors", undefined, [
    mk("Network", "/ambassadors/admin/network"),
    mk("Tasks", "/ambassadors/admin/tasks"),
    mk("Leads", "/ambassadors/admin/leads"),
    mk("Sessions", "/ambassadors/admin/sessions"),
    mk("Titles", "/ambassadors/admin/titles"),
    mk("Badges", "/ambassadors/admin/badges"),
    mk("Settings", "/ambassadors/admin/settings"),
  ]),
  BD_GROUP,
  mk("Birthdays", "/admin/birthdays"),
  mk("Dev Backlog", "/dev/backlog"),
  mk("Learn", "/learn"),
  mk("Nebula", "/nebula"),
  mk("Forms", "/forms"),
  mk("Settings", "/admin/settings"),
  mk("Operations", "/operations/dashboard"),
];

const DEV_NAV_ITEMS: NavItem[] = [
  mk("Dev Backlog", "/dev/backlog"),
  mk("Learn", "/learn"),
];

const SALES_GROUP = mkGroup("Sales", undefined, [
  mk("Shop", "/operations/inventory/shop"),
  mk("Program Requests", "/operations/sales/program-requests"),
  mk("Clients", "/operations/inventory/clients"),
  mk("Invoices & Quotes", "/operations/inventory/commercial-docs"),
  mk("Coverage & Care+", "/operations/inventory/coverage"),
  mk("Support & RMA", "/operations/inventory/tickets"),
]);

const SALES_GROUP_STOREKEEPER = mkGroup("Sales", undefined, [
  mk("Shop", "/operations/inventory/shop"),
  mk("Coverage & Care+", "/operations/inventory/coverage"),
  mk("Support & RMA", "/operations/inventory/tickets"),
]);

const INVENTORY_GROUP_STOREKEEPER = mkGroup("Inventory", undefined, [
  mk("Kits", "/operations/inventory"),
  mk("Stock", "/operations/inventory/stock"),
  mk("Warehouses", "/operations/inventory/warehouses"),
  mk("Fulfilment", "/operations/inventory/fulfilment"),
  mk("Procurement", "/operations/inventory/procurement"),
  mk("Catalogue", "/operations/inventory/catalog"),
]);

const INVENTORY_GROUP = mkGroup("Inventory", undefined, [
  mk("Kits", "/operations/inventory"),
  mk("Stock", "/operations/inventory/stock"),
  mk("Warehouses", "/operations/inventory/warehouses"),
  mk("Fulfilment", "/operations/inventory/fulfilment"),
  mk("Procurement", "/operations/inventory/procurement"),
  mk("Catalogue", "/operations/inventory/catalog"),
]);

const PROGRAMS_GROUP = mkGroup("Programs", undefined, [
  mk("Programs", "/operations/programs"),
  mk("Cohorts", "/operations/cohorts"),
  mk("Instructors", "/operations/instructors"),
  mk("Reviews", "/operations/reviews"),
  mk("Delivery Settings", "/operations/delivery-settings"),
]);

const WEBSITE_GROUP = mkGroup("Website", undefined, [
  mk("General Config", "/operations/website"),
  mk("Events", "/operations/website/events"),
  mk("Programs & Pricing", "/operations/website/programs"),
  mk("Case Studies", "/operations/website/case-studies"),
  mk("Program Estimator", "/operations/website/estimator"),
  mk("Partners & Clients", "/operations/website/partners"),
  mk("FAQs", "/operations/website/faqs"),
  mk("Media & Press", "/operations/website/media"),
  mk("Newsletters & Leads", "/operations/website/newsletters"),
  mk("Articles & Queue", "/operations/website/articles"),
  mk("People & Showcase", "/operations/website/people"),
  mk("Labs R&D", "/operations/website/labs"),
  mk("Policies & Legal", "/operations/website/policies"),
]);

const MENTORS_GROUP = mkGroup("Mentors", undefined, [
  mk("Mentors List", "/operations/mentors/roster"),
  mk("Applications", "/operations/mentors/applications"),
  mk("Topics", "/operations/mentors/topics"),
]);

const OPERATIONS_NAV_ITEMS: NavItem[] = [
  mk("Dashboard", "/operations/dashboard"),
  PROGRAMS_GROUP,
  LMS_OPS_GROUP,
  INVENTORY_GROUP,
  WEBSITE_GROUP,
  SALES_GROUP,
  MENTORS_GROUP,
  mk("Organizations", "/operations/organizations"),
  mk("Announcements", "/operations/announcements"),
  mk("Nebula", "/nebula"),
  mk("Forms", "/forms"),
  mk("Learn", "/learn"),
  // mk("Sessions Calendar", "/operations/calendar"),
  // mk("Ground Station Devices", "/operations/ground-station-devices"),
  mk("Test Accounts", "/operations/test-accounts"),
  // mk("My Articles", "/articles"),
];

const DOMAIN_TITLE: Record<string, string> = {
  interns: "Interns",
  ambassadors: "Ambassadors",
  instructors: "Instructors",
  admin: "Admin",
  operations: "Operations",
  "lms-authoring": "Authoring",
  organization: "Partners",
  partners: "Business Development",
  bd: "Business Development",
  dev: "Dev",
  nebula: "Nebula",
};

/**
 * Nav-link set — computed from URL path domain + activeRole, VERBATIM from the
 * old Navbar (admin browsing /interns gets interns nav, etc.). Only difference:
 * each item now carries a lucide icon via `mk`.
 */
function buildInstructorNavItems(grants?: { hasAnyGrant: boolean }): NavItem[] {
  const items: NavItem[] = [
    mk("Overview", "/instructors/dashboard"),
    mk("Sessions", "/instructors/my-sessions"),
    mk("Nebula", "/nebula"),
    mk("Library Resources", "/instructors/library"),
    mk("SatKit Training", "/instructors/training"),
    mk("Personal Documents", "/instructors/personal-documents"),
    mk("Payments", "/instructors/payments"),
    mk("Learn", "/learn"),
  ];
  // One scoped surface only: Program & Cohort grants are managed from the
  // program page (cohort-only grants list just their cohorts there). Master
  // course/book authoring is a separate `lms_author` role, not a grant flag.
  if (grants?.hasAnyGrant) {
    items.push(mk("Managed Programs", "/operations/programs"));
  }
  items.push(
    mk("Instructor ID Card", "/instructors/id-card"),
    mk("My Kits & Items", "/instructors/my-holdings"),
  );
  return items;
}

function getNavItems(
  pathname: string,
  activeRole: Role | null,
  orgRole: "owner" | "coordinator" | "instructor" | "judge" | "observer" | null = null,
  instructorGrants?: { hasAnyGrant: boolean },
): NavItem[] {
  if (activeRole === "organization" || pathname.startsWith("/organization")) {
    if (orgRole === "instructor") {
      return [
        mk("My Sessions", "/organization/my-sessions"),
        mk("Orbit", "/lms-authoring/orbit"),
        mk("Nebula", "/organization/nebula"),
        mk("Learn", "/learn"),
      ];
    }
    if (orgRole === "judge") {
      return [
        mk("Judging", "/organization/judging"),
        mk("Tournament", "/organization/judging/tournament"),
        mk("Learn", "/learn"),
      ];
    }
    if (orgRole === "observer") {
      return [
        mk("Programs & Cohorts", "/organization/programs"),
        mk("Learn", "/learn"),
      ];
    }
    return [
      mk("Programs & Cohorts", "/organization/programs"),
      mk("Students", "/lms-authoring/students"),
      mk("Invite Codes", "/lms-authoring/invite-codes"),
      mk("Courses", "/lms-authoring/courses"),
      mk("Books", "/lms-authoring/books"),
      mk("Orbit", "/lms-authoring/orbit"),
      mk("Nebula", "/organization/nebula"),
      mk("Forms", "/organization/forms"),
      mk("Quiz Bank", "/lms-authoring/quiz-bank"),
      mk("Learn", "/learn"),
      mk("Landing Pages", "/organization/events"),
      ...(orgRole === "coordinator" ? [] : [mk("Team", "/organization/team")]),
      mk("Mentors", "/mentors"),
      mk("Profile & Settings", "/organization/profile"),
    ];
  }

  if (activeRole === "lms_author") {
    return [
      mk("Courses", "/lms-authoring/courses"),
      mk("Books", "/lms-authoring/books"),
      mk("Learning Paths", "/lms-authoring/learning-paths"),
      mk("Invite Codes", "/lms-authoring/invite-codes"),
      mk("Learn", "/learn"),
    ];
  }

  // LM1-13: shared by operations + facilitator (backend's require_lms_content),
  // its own top-level path so one URL space works for both roles rather than
  // duplicating pages under /operations and /instructors.

  // V2 S6-2: operations domain — dedicated sidebar, no longer piggybacking on admin.
  // Keep admin on the Operations sidebar when navigating into LMS authoring
  // (which sits under Operations in the sidebar).
  if ((pathname.startsWith("/operations") && activeRole !== "instructor") || (activeRole === "admin" && pathname.startsWith("/lms-authoring"))) {
    // I1-4: a storekeeper restocks, receives, and (2026-08-27) reads
    // everything in the inventory domain — but still can't create/edit/
    // delete anything outside a stock count. The full inventory nav is
    // offered now that every read behind it actually works
    // (require_storekeeper, not require_operations); the create/edit
    // controls each page renders are individually hidden for this role —
    // see e.g. Kits.tsx/Catalog.tsx's own `canManage` checks — so nothing
    // reachable from here is a dead end. Sessions/registrations/programs
    // stay off this nav entirely; those aren't the storekeeper's job.
    if (activeRole === "storekeeper") {
      return [
        INVENTORY_GROUP_STOREKEEPER,
        SALES_GROUP_STOREKEEPER,
        mk("Learn", "/learn"),
        mk("Profile & Settings", "/operations/profile"),
      ];
    }
    // I1-4: the COO can do anything with the inventory (2026-08-27 operator
    // directive) — full write parity with operations within the inventory
    // routers (`require_inventory_manage`), not just read access. Sessions
    // and registrations still aren't theirs — those stay ops-only.
    if (activeRole === "coo") {
      return [
        INVENTORY_GROUP,
        SALES_GROUP,
        mk("Learn", "/learn"),
        mk("Profile & Settings", "/operations/profile"),
      ];
    }
    return OPERATIONS_NAV_ITEMS;
  }
  if (pathname.startsWith("/dev")) {
    if (activeRole === "admin") {
      return ADMIN_NAV_ITEMS;
    }
    return DEV_NAV_ITEMS;
  }
  if (pathname.startsWith("/bd")) {
    if (activeRole === "admin") {
      return ADMIN_NAV_ITEMS;
    }
    return [BD_GROUP, ...OPERATIONS_NAV_ITEMS];
  }
  if (pathname.startsWith("/partners")) {
    if (activeRole === "admin") {
      return ADMIN_NAV_ITEMS;
    }
    if (pathname.startsWith("/partners/onboarding")) {
      return [
        mk("Onboarding", "/partners/onboarding"),
        mk("Learn", "/learn"),
      ];
    }
    return [
      mk("Overview", "/partners"),
      mk("Lead Pool", "/partners/pool"),
      mk("My Assignments", "/partners/assignments"),
      mk("Commissions", "/partners/commissions"),
      mk("Materials", "/partners/resources"),
      mk("Personal Documents", "/partners/documents"),
      mk("Learn", "/learn"),
    ];
  }
  if (pathname.startsWith("/admin")) {
    return ADMIN_NAV_ITEMS;
  }
  if (pathname.startsWith("/ambassadors")) {
    if (activeRole === "admin") {
      return ADMIN_NAV_ITEMS;
    }
    if (activeRole === "teacher") {
      return [
        mk("My Sessions", "/ambassadors/teacher-portal"),
        mk("Tasks", "/ambassadors/tasks"),
        mk("Materials", "/ambassadors/materials"),
        mk("Documents", "/ambassadors/documents"),
        mk("ID Card", "/ambassadors/id-card"),
        mk("Leaderboard", "/ambassadors/leaderboard"),
        mk("Learn", "/learn"),
      ];
    }
    return [
      mk("Dashboard", "/ambassadors"),
      mk("Leads", "/ambassadors/leads"),
      mk("Tasks", "/ambassadors/tasks"),
      mk("Network", "/ambassadors/network"),
      mk("Materials", "/ambassadors/materials"),
      mk("Documents", "/ambassadors/documents"),
      mk("ID Card", "/ambassadors/id-card"),
      mk("Leaderboard", "/ambassadors/leaderboard"),
      mk("Learn", "/learn"),
    ];
  }
  if (pathname.startsWith("/instructors")) {
    if (activeRole === "admin") {
      return ADMIN_NAV_ITEMS;
    }
    if (activeRole === "facilitator") {
      return [
        mk("Sessions", "/instructors/my-sessions"),
        mk("Nebula", "/nebula"),
        mkGroup("Instructors", undefined, [
          mk("Training", "/instructors/facilitator/training"),
          mk("Library", "/instructors/facilitator/library"),
          mk("Assessment", "/instructors/admin/assessment-questions"),
          mk("Pre-Session Quizzes", "/instructors/facilitator/quizzes"),
          mk("Applications", "/instructors/facilitator/application"),
        ]),
        LMS_GROUP,
        mk("Personal Documents", "/instructors/personal-documents"),
        mk("Learn", "/learn"),
        mk("Facilitator ID", "/instructors/id-card"),
        mk("My Kits & Items", "/instructors/my-holdings"),
      ];
    }
    if (activeRole === "applicant") {
      return [
        mk("Status", "/instructors/status"),
        mk("Videos", "/instructors/videos"),
        mk("Modules", "/instructors/modules"),
        mk("Learn", "/learn"),
      ];
    }
    if (activeRole === "operations") {
      // Operations only ever lands in /instructors/* via a direct link from a
      // cohort (rate an instructor, manage the question bank, preview the
      // assessment) — the rest of this section (personal dashboards,
      // training, payments) isn't theirs, so there's no full nav here.
      return [mk("Back to Operations", "/operations/dashboard")];
    }
    return buildInstructorNavItems(instructorGrants);
  }
  if (pathname.startsWith("/interns")) {
    if (activeRole === "admin") {
      return ADMIN_NAV_ITEMS;
    }
    return [
      mk("Board", "/interns"),
      mk("Tracker", "/interns/tracker"),
      mk("Propose a Mission", "/interns/propose-mission"),
      mk("Manage Missions", "/interns/manage-missions"),
      mk("Documents", "/interns/documents"),
      mk("My Articles", "/articles"),
      mk("ID Card", "/interns/id-card"),
      mk("Learn", "/learn"),
    ];
  }
  // Fallback based on activeRole (no domain in path yet).
  if (activeRole === "ambassador") {
    return [
      mk("Dashboard", "/ambassadors"),
      mk("Leads", "/ambassadors/leads"),
      mk("Tasks", "/ambassadors/tasks"),
      mk("Network", "/ambassadors/network"),
      mk("Materials", "/ambassadors/materials"),
      mk("Documents", "/ambassadors/documents"),
      mk("ID Card", "/ambassadors/id-card"),
      mk("Leaderboard", "/ambassadors/leaderboard"),
      mk("Learn", "/learn"),
    ];
  }
  if (activeRole === "teacher") {
    return [
      mk("My Sessions", "/ambassadors/teacher-portal"),
      mk("Tasks", "/ambassadors/tasks"),
      mk("Materials", "/ambassadors/materials"),
      mk("Documents", "/ambassadors/documents"),
      mk("ID Card", "/ambassadors/id-card"),
      mk("Leaderboard", "/ambassadors/leaderboard"),
      mk("Learn", "/learn"),
    ];
  }
  if (activeRole === "applicant") {
    return [
      mk("Status", "/instructors/status"),
      mk("Videos", "/instructors/videos"),
      mk("Modules", "/instructors/modules"),
      mk("Learn", "/learn"),
    ];
  }
  if (activeRole === "bd_applicant") {
    return [mk("Onboarding", "/partners/onboarding")];
  }
  if (activeRole === "instructor") {
    return buildInstructorNavItems(instructorGrants);
  }
  if (activeRole === "facilitator") {
    return [
      mk("Sessions", "/instructors/my-sessions"),
      mk("Nebula", "/nebula"),
      mkGroup("Instructors", undefined, [
        mk("Training", "/instructors/facilitator/training"),
        mk("Library", "/instructors/facilitator/library"),
        mk("Assessment", "/instructors/admin/assessment-questions"),
        mk("Pre-Session Quizzes", "/instructors/facilitator/quizzes"),
        mk("Applications", "/instructors/facilitator/application"),
      ]),
      LMS_GROUP,
      mk("Personal Documents", "/instructors/personal-documents"),
      mk("Learn", "/learn"),
      mk("Facilitator ID", "/instructors/id-card"),
      mk("My Kits & Items", "/instructors/my-holdings"),
    ];
  }
  if (activeRole === "admin") {
    return ADMIN_NAV_ITEMS;
  }
  if (activeRole === "developer") {
    return DEV_NAV_ITEMS;
  }
  if (activeRole === "operations") {
    return OPERATIONS_NAV_ITEMS;
  }
  if (activeRole === "mentor") {
    return [
      mk("Sessions", "/mentor/sessions"),
      mk("Availability", "/mentor/availability"),
      mk("Mentor Settings", "/mentor/settings"),
      mk("Directory", "/mentors"),
      mk("Learn", "/learn"),
      mk("Profile & Settings", "/mentor/profile"),
    ];
  }
  if (activeRole === "bd_partner") {
    return [
      mk("Overview", "/partners"),
      mk("Lead Pool", "/partners/pool"),
      mk("My Assignments", "/partners/assignments"),
      mk("Commissions", "/partners/commissions"),
      mk("Materials", "/partners/resources"),
      mk("Personal Documents", "/partners/documents"),
      mk("Learn", "/learn"),
    ];
  }
  if (activeRole === "storekeeper") {
    return [
      INVENTORY_GROUP_STOREKEEPER,
      SALES_GROUP_STOREKEEPER,
      mk("Learn", "/learn"),
      mk("Profile & Settings", "/operations/profile"),
    ];
  }
  if (activeRole === "coo") {
    return [
      INVENTORY_GROUP,
      SALES_GROUP,
      mk("Learn", "/learn"),
      mk("Profile & Settings", "/operations/profile"),
    ];
  }
  if (activeRole === "judge") {
    return [mk("Teams", "/judge"), mk("Tournament", "/judge/tournament"), mk("Learn", "/learn")];
  }
  if (activeRole === "intern" || activeRole === "leader") {
    return [
      mk("Board", "/interns"),
      mk("Tracker", "/interns/tracker"),
      mk("Propose a Mission", "/interns/propose-mission"),
      mk("Manage Missions", "/interns/manage-missions"),
      mk("Documents", "/interns/documents"),
      mk("My Articles", "/articles"),
      mk("ID Card", "/interns/id-card"),
      mk("Learn", "/learn"),
    ];
  }
  return [];
}

const isActive = (pathname: string, to?: string) =>
  !to || to === "#"
    ? false
    : to === "/operations/inventory"
      ? pathname === to || pathname.startsWith("/operations/inventory/kits")
      : to === "/interns" ||
        to === "/ambassadors" ||
        to === "/admin" ||
        to === "/instructors/dashboard" ||
        to === "/operations/website"
        ? pathname === to
        : pathname === to || pathname.startsWith(`${to}/`);

/* ─────────────────────────── sub-pieces ─────────────────────────── */

function resolveNotificationLink(n: Notification): string | null {
  if (n.link) return n.link;
  const title = (n.title ?? "").toLowerCase();
  if (title.includes("contract signed")) return "/instructors/admin/instructors";
  if (title.includes("payment letter")) return "/instructors/admin/payments";
  if (title.includes("internship letter")) return "/admin/users";
  if (title.includes("role request") || title.includes("intern application")) return "/admin/role-requests";
  if (title.includes("application")) return "/admin/applications";
  if (title.includes("document request")) return "/admin/documents?tab=requests";
  if (title.includes("lead")) return "/ambassadors/admin/leads";
  if (title.includes("course submitted")) return "/lms-authoring/courses";
  if (title.includes("learning path")) return "/lms-authoring/learning-paths";
  if (title.includes("procurement") || title.includes("clarification")) return "/operations/inventory/procurement";
  return null;
}

function NotificationsBell() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const { data: notifications = [] } = useQuery<Notification[]>({
    queryKey: ["notifications"],
    queryFn: getNotificationsApi,
    enabled: !!user,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const markOne = useMutation({
    mutationFn: markReadApi,
    onSuccess: (_data, id) =>
      queryClient.setQueryData<Notification[]>(["notifications"], (old = []) =>
        old.map((n) => (n.id === id ? { ...n, is_read: true } : n)),
      ),
  });

  const markAll = useMutation({
    mutationFn: markAllReadApi,
    onSuccess: () =>
      queryClient.setQueryData<Notification[]>(["notifications"], (old = []) =>
        old.map((n) => ({ ...n, is_read: true })),
      ),
  });

  const unread = notifications.filter((n) => !n.is_read).length;

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const handleToggle = () => {
    setOpen((v) => !v);
  };

  const handleNotificationClick = (n: Notification) => {
    if (!n.is_read) markOne.mutate(n.id);
    const target = resolveNotificationLink(n);
    if (!target) return;
    setOpen(false);
    const u = new URL(target, window.location.origin);
    const searchObj = Object.fromEntries(u.searchParams.entries());
    void navigate({
      to: u.pathname as never,
      search: (Object.keys(searchObj).length ? searchObj : undefined) as never,
      hash: u.hash ? u.hash.slice(1) : undefined,
    });
  };

  return (
    <div ref={ref} className="relative" data-tour="portal-notifications">
      <button
        type="button"
        onClick={handleToggle}
        className="relative rounded-xl p-2.5 text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
        aria-label="Notifications"
      >
        <Bell size={20} />
        {unread > 0 && (
          <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-popover shadow-lg">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <p className="text-sm font-semibold text-foreground">Notifications</p>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => markAll.mutate()}
                disabled={markAll.isPending}
                className="text-xs font-medium text-primary hover:underline disabled:opacity-50"
              >
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-80 overflow-y-auto">
            {notifications.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted-foreground">No notifications</p>
            ) : (
              notifications.map((n) => {
                const target = resolveNotificationLink(n);
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => handleNotificationClick(n)}
                    className={cn(
                      "flex w-full items-start justify-between gap-2 border-b border-border/50 px-4 py-3 text-left transition-colors last:border-0",
                      !n.is_read && "bg-muted/50",
                      target ? "cursor-pointer hover:bg-muted/80" : "cursor-default",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {!n.is_read && (
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                        )}
                        <p className="text-sm font-medium text-foreground">{n.title}</p>
                      </div>
                      {n.body && <p className="mt-0.5 text-xs text-muted-foreground">{n.body}</p>}
                      <p className="mt-1 text-xs text-muted-foreground/70">
                        {new Date(n.created_at).toLocaleDateString()}
                      </p>
                    </div>
                    {target && (
                      <ChevronRight
                        size={14}
                        className="mt-0.5 shrink-0 text-muted-foreground/70"
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface RoleSwitcherOption {
  key: string;
  role: Role;
  orgRole: OrgSandboxRole | null;
  label: string;
}

function buildRoleSwitcherOptions(
  roles: Role[],
  switchableOrgRoles: OrgSandboxRole[],
  isInternApplicant = false,
): RoleSwitcherOption[] {
  const opts: RoleSwitcherOption[] = [];
  for (const r of roles) {
    if (r === "observer") continue;
    if (r === "organization" && switchableOrgRoles.length > 0) {
      for (const orgRole of switchableOrgRoles) {
        opts.push({
          key: `organization:${orgRole}`,
          role: "organization",
          orgRole,
          label: `Organization - ${ORG_ROLE_LABEL[orgRole]}`,
        });
      }
    } else {
      opts.push({
        key: r,
        role: r,
        orgRole: null,
        label: r === "applicant" && isInternApplicant ? "Internship Onboarding" : ROLE_LABEL[r],
      });
    }
  }
  return opts;
}

function RoleSwitcher() {
  const { user, roles, activeRole, switchableOrgRoles, activeOrgRole, setActiveWorkspace } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // `observer` stays hidden while any operational role is present so users
  // aren't stranded in a read-only testing workspace.
  const isInternApplicant = user?.applicant_also_grant_role === "intern";
  const options = buildRoleSwitcherOptions(roles, switchableOrgRoles, isInternApplicant);
  if (options.length <= 1 || !activeRole) return null;

  const activeLabel =
    activeRole === "organization" && activeOrgRole
      ? `Organization - ${ORG_ROLE_LABEL[activeOrgRole]}`
      : activeRole === "applicant" && isInternApplicant
        ? "Internship Onboarding"
        : ROLE_LABEL[activeRole];

  const choose = (opt: RoleSwitcherOption) => {
    setActiveWorkspace(opt.role, opt.orgRole);
    setOpen(false);
    void navigate({ to: roleHomePath(opt.role, opt.orgRole) });
  };

  return (
    <div ref={ref} className="relative" data-tour="portal-role-switcher">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1 rounded-xl border border-border bg-background/60 px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs sm:text-sm font-medium text-foreground hover:bg-foreground/5 whitespace-nowrap"
      >
        <span className="truncate max-w-[140px] sm:max-w-none">{activeLabel}</span>
        <ChevronDown size={14} className="shrink-0" />
      </button>
      {open && (
        <ul className="absolute right-0 z-50 mt-2 w-56 overflow-hidden rounded-xl border border-border bg-popover py-1 shadow-lg">
          {options.map((opt) => {
            const isSelected =
              opt.role === activeRole &&
              (opt.role !== "organization" || opt.orgRole === null || opt.orgRole === activeOrgRole);
            return (
              <li key={opt.key}>
                <button
                  type="button"
                  onClick={() => choose(opt)}
                  className={cn(
                    "block w-full px-3 py-2 text-left text-sm hover:bg-muted",
                    isSelected ? "font-semibold text-primary" : "text-popover-foreground",
                  )}
                >
                  {opt.label}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Avatar({ to, size = "md" }: { to: string; size?: "sm" | "md" }) {
  const { user } = useAuth();
  const initials = user?.full_name
    ? user.full_name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase()
    : "?";
  const dim = size === "sm" ? "h-8 w-8 text-[11px]" : "h-10 w-10 text-xs";
  return (
    <Link
      to={to}
      data-tour="portal-profile-avatar"
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-primary/30 bg-primary/10 font-bold font-display tracking-wide text-primary transition-opacity hover:opacity-80",
        dim,
      )}
      aria-label="Profile"
    >
      {user?.photo_url ? (
        <img src={user.photo_url} alt="Profile" className="h-full w-full object-cover" />
      ) : (
        initials
      )}
    </Link>
  );
}

function NavLinkItem({
  item,
  pathname,
  pendingSignature,
  onNavigate,
}: {
  item: NavItem;
  pathname: string;
  pendingSignature: number;
  onNavigate?: () => void;
}) {
  const isChildActive = item.children?.some((c) => c.to && isActive(pathname, c.to)) ?? false;
  const isSelfActive = item.to ? isActive(pathname, item.to) : false;
  const [open, setOpen] = useState(isChildActive || isSelfActive);

  useEffect(() => {
    if (isChildActive || isSelfActive) {
      setOpen(true);
    }
  }, [isChildActive, isSelfActive]);

  const Icon = item.icon;
  const showBadge = item.to === "/instructors/payments" && pendingSignature > 0;
  const tourSlug = `portal-nav-${slugifyTourId(item.label)}`;

  if (item.children && item.children.length > 0) {
    return (
      <div className="space-y-1">
        <div
          data-tour={tourSlug}
          className={cn(
            "flex items-center justify-between gap-2.5 rounded-[10px] px-3.5 py-2.5 text-[13px] leading-snug transition-all cursor-pointer select-none outline-none focus-visible:ring-1 focus-visible:ring-[#653F84] dark:focus-visible:ring-[#A77DFF]",
            isSelfActive || isChildActive
              ? "border-2 border-[#653F84] dark:border-[#A77DFF] bg-transparent font-semibold text-[#653F84] dark:text-[#A77DFF]"
              : "border-2 border-transparent text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
          )}
          onClick={() => setOpen((v) => !v)}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <Icon className="h-4 w-4 shrink-0" />
            <span>{item.label}</span>
          </div>
          <ChevronDown
            className={cn("h-4 w-4 shrink-0 transition-transform duration-200 text-muted-foreground", !open && "-rotate-90")}
          />
        </div>

        {open && (
          <div className="pl-4 space-y-1 border-l-2 border-primary/30 ml-6 my-1">
            {item.children.map((child) => {
              const childActive = child.to ? isActive(pathname, child.to) : false;
              const ChildIcon = child.icon;
              return (
                <Link
                  key={child.label + (child.to ?? "")}
                  to={child.to ?? "#"}
                  onClick={onNavigate}
                  data-tour={`${tourSlug}-${slugifyTourId(child.label)}`}
                  className={cn(
                    "flex items-center gap-2.5 rounded-[10px] px-3 py-2 text-xs transition-all outline-none focus-visible:ring-1 focus-visible:ring-[#653F84] dark:focus-visible:ring-[#A77DFF]",
                    childActive
                      ? "border-2 border-[#653F84] dark:border-[#A77DFF] bg-transparent font-semibold text-[#653F84] dark:text-[#A77DFF]"
                      : "border-2 border-transparent text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
                  )}
                >
                  <ChildIcon className="h-4 w-4 shrink-0" />
                  <span>{child.label}</span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <Link
      to={item.to ?? "#"}
      onClick={onNavigate}
      data-tour={tourSlug}
      className={cn(
        "flex items-center gap-3 rounded-[10px] px-4 py-3 text-sm transition-all outline-none focus-visible:ring-1 focus-visible:ring-[#653F84] dark:focus-visible:ring-[#A77DFF]",
        isSelfActive
          ? "border-2 border-[#653F84] dark:border-[#A77DFF] bg-transparent font-semibold text-[#653F84] dark:text-[#A77DFF]"
          : "border-2 border-transparent text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
      )}
    >
      <Icon className="h-5 w-5 shrink-0" />
      <span className="truncate">{item.label}</span>
      {showBadge && (
        <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-black">
          {pendingSignature}
        </span>
      )}
    </Link>
  );
}

function NavLinks({
  items,
  pathname,
  pendingSignature,
  onNavigate,
}: {
  items: NavItem[];
  pathname: string;
  pendingSignature: number;
  onNavigate?: () => void;
}) {
  return (
    <>
      {items.map((l) => (
        <NavLinkItem
          key={l.label + (l.to ?? "")}
          item={l}
          pathname={pathname}
          pendingSignature={pendingSignature}
          onNavigate={onNavigate}
        />
      ))}
    </>
  );
}

function PortalTutorialButton({
  tourAttr = "portal-tutorial-btn",
  compact = false,
}: {
  tourAttr?: string;
  compact?: boolean;
}) {
  return <TutorialLauncherMenu tourAttr={tourAttr} compact={compact} align="right" side="bottom" />;
}

/* ─────────────────────────── shell ─────────────────────────── */

export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, activeRole, activeOrgRole, logout } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem("sp_sidebar_open") !== "false";
    } catch {
      return true;
    }
  });

  const toggleSidebar = () => {
    setSidebarOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("sp_sidebar_open", String(next));
      } catch { }
      return next;
    });
  };

  const { hasAnyGrant } = useMyAccessGrants();
  const navItems = getNavItems(
    pathname,
    activeRole,
    activeRole === "organization" ? activeOrgRole : null,
    activeRole === "instructor" ? { hasAnyGrant } : undefined,
  );

  const { data: paySummary } = useQuery({
    queryKey: ["instructor-payment-summary"],
    queryFn: getPaymentSummaryApi,
    enabled: !!user && activeRole === "instructor",
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const pendingSignature = paySummary?.pending_signature ?? 0;

  const profileTo =
    activeRole === "admin"
      ? "/admin/profile"
      : activeRole === "operations" || activeRole === "coo" || activeRole === "storekeeper"
        ? "/operations/profile"
        : activeRole === "ambassador" || activeRole === "teacher"
          ? "/ambassadors/profile"
          : activeRole === "applicant"
            ? "/instructors/status"
            : activeRole === "bd_applicant"
              ? "/partners/onboarding"
              : activeRole === "instructor" || activeRole === "facilitator"
              ? "/instructors/profile"
              : activeRole === "mentor"
                ? "/mentor/profile"
                : activeRole === "judge"
                  ? "/judge"
                  // unreachable while the switcher hides observer, kept so a stored
                  // observer value can't break the avatar link
                  : activeRole === "observer"
                    ? "/learn"
                    : activeRole === "lms_author"
                      ? "/lms-authoring/courses"
                      : activeRole === "developer"
                        ? "/dev/backlog"
                        : activeRole === "organization"
                          ? orgRoleHomePath(activeOrgRole)
                          : "/interns/profile";

  // Body scroll lock + Escape-to-close for the mobile drawer.
  useEffect(() => {
    if (!drawerOpen) return;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", onKey);
    };
  }, [drawerOpen]);

  // Close the drawer whenever the route changes.
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  // Ctrl+B / Cmd+B shortcut to toggle desktop sidebar.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        toggleSidebar();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!user) return null;

  const activeItem = navItems.find((i) => isActive(pathname, i.to));
  const domain = pathname.split("/")[1];
  const pageTitle = activeItem?.label ?? DOMAIN_TITLE[domain] ?? "SpacePoint";
  const roleLabel = activeRole ? ROLE_LABEL[activeRole] : "";

  const handleLogout = () => {
    void logout();
    void navigate({ to: "/login" });
  };

  return (
    <TourProvider surface="portal">
      <div className="min-h-screen">
        {/* ── Desktop sidebar ───────────────────────────────────────── */}
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-30 hidden w-64 flex-col rounded-none border-r border-border bg-[#EDEAE6] dark:bg-black transition-transform duration-200 md:flex",
            sidebarOpen ? "translate-x-0" : "-translate-x-full",
          )}
        >
          <div className="flex h-20 items-center justify-between border-b border-white/10 px-4">
            <Link to="/" aria-label="SpacePoint home" data-tour="portal-brand">
              <DomainIcon className="h-11 w-auto" />
            </Link>
            <button
              type="button"
              onClick={toggleSidebar}
              className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground cursor-pointer"
              title="Hide sidebar (Ctrl+B)"
              aria-label="Hide sidebar"
            >
              <PanelLeftClose size={18} />
            </button>
          </div>
          <nav className="flex-1 space-y-2 overflow-y-auto px-4 py-6">
            <NavLinks items={navItems} pathname={pathname} pendingSignature={pendingSignature} />
          </nav>
          <div className="border-t border-white/10 px-4 py-6">
            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm text-muted-foreground transition-all hover:bg-foreground/5 hover:text-destructive"
            >
              <LogOut className="h-5 w-5 shrink-0" />
              Sign Out
            </button>
          </div>
        </aside>

        {/* ── Mobile drawer + overlay ─────────────────────────────── */}
        <div
          className={cn(
            "fixed inset-0 z-40 bg-black/60 transition-opacity md:hidden",
            drawerOpen ? "opacity-100" : "pointer-events-none opacity-0",
          )}
          onClick={() => setDrawerOpen(false)}
        />
        <div
          className={cn(
            "fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-primary/15 bg-background transition-transform duration-300 md:hidden",
            drawerOpen ? "translate-x-0 visible" : "-translate-x-full invisible pointer-events-none",
          )}
        >
          <div className="flex h-20 shrink-0 items-center justify-between border-b border-white/10 px-6">
            <DomainIcon className="h-10 w-auto" />
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="p-1 text-muted-foreground transition-colors hover:text-foreground"
              aria-label="Close menu"
            >
              <X size={22} />
            </button>
          </div>
          {/* User-info strip */}
          <div className="flex shrink-0 items-center gap-3 border-b border-white/5 px-6 py-4">
            <Avatar to={profileTo} size="sm" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">{user.full_name}</p>
              {roleLabel && (
                <p className="text-xs font-medium uppercase tracking-wider text-primary">{roleLabel}</p>
              )}
            </div>
          </div>
          <nav className="flex-1 space-y-1 overflow-y-auto px-4 py-4">
            <NavLinks
              items={navItems}
              pathname={pathname}
              pendingSignature={pendingSignature}
              onNavigate={() => setDrawerOpen(false)}
            />
            <RoleSwitcherMobile onNavigate={() => setDrawerOpen(false)} />
          </nav>
          <div className="shrink-0 border-t border-white/10 px-4 py-5">
            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm text-muted-foreground transition-all hover:bg-foreground/5 hover:text-destructive"
            >
              <LogOut className="h-5 w-5 shrink-0" />
              Sign Out
            </button>
          </div>
        </div>

        {/* ── Content column ──────────────────────────────────────── */}
        <div
          className={cn(
            "flex min-h-screen flex-col transition-[margin] duration-200",
            sidebarOpen ? "md:ml-64" : "md:ml-0",
          )}
        >
          {/* Mobile top bar */}
          <header className="sticky top-0 z-20 grid h-16 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-1 rounded-none border-b border-border bg-[#EDEAE6] dark:bg-black px-3 md:hidden">
            <div className="flex items-center justify-self-start gap-0.5">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="-ml-1 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
                aria-label="Open menu"
              >
                <Menu size={22} />
              </button>
              <TicketLauncherMenu compact align="left" side="bottom" />
            </div>
            <Link
              to="/"
              className="flex min-w-0 items-center justify-self-center overflow-hidden"
              aria-label="SpacePoint home"
              data-tour="portal-brand"
            >
              <DomainIcon className="h-7 w-auto max-w-full sm:h-8" />
            </Link>
            <div className="flex items-center justify-self-end gap-0.5">
              <ThemeToggle className="rounded-xl p-1.5 text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground" />
              <NotificationsBell />
              <Avatar to={profileTo} size="sm" />
            </div>
          </header>

          {/* Desktop top header */}
          <header className="sticky top-0 z-20 hidden h-20 shrink-0 items-center justify-between rounded-none border-b border-border bg-[#EDEAE6] dark:bg-black px-8 md:flex">
            <div className="flex items-center gap-3">
              {!sidebarOpen && (
                <button
                  type="button"
                  onClick={toggleSidebar}
                  className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground cursor-pointer"
                  title="Show sidebar (Ctrl+B)"
                  aria-label="Show sidebar"
                >
                  <PanelLeftOpen size={18} />
                </button>
              )}
              <h2 className="font-display text-lg font-semibold capitalize text-foreground/90">{pageTitle}</h2>
            </div>
            <div className="flex items-center gap-1.5">
              <PortalTutorialButton />
              <TicketLauncherMenu align="right" side="bottom" />
              <NotificationsBell />
              <RoleSwitcher />
              <ThemeToggle />
              <div className="mx-1 text-right">
                <p className="text-sm font-semibold text-foreground">{user.full_name}</p>
                {roleLabel && (
                  <p className="text-xs font-medium uppercase tracking-wider text-primary">{roleLabel}</p>
                )}
              </div>
              <Avatar to={profileTo} />
            </div>
          </header>

          <main data-tour="page-workspace" className="flex-1 overflow-x-clip p-4 sm:p-6 lg:p-10">{children}</main>
        </div>
        <CompleteProfileModal />
      </div>
    </TourProvider>
  );
}

/**
 * Minimal shell for the `applicant` role — reference `base.html` uses a slim
 * sticky top bar (logo + Logout) instead of the full sidebar. No nav links,
 * no notifications bell/role-switcher; theme toggle kept in the corner per
 * plan §3.4 ("keep the theme toggle everywhere").
 */
export function ApplicantShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { logout, setActiveRole, roles } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const handleLogout = () => {
    void logout();
    void navigate({ to: "/login" });
  };

  const handleGoToLearn = () => {
    if (roles.includes("student")) {
      setActiveRole("student");
    }
    void navigate({ to: "/learn" });
  };

  return (
    <TourProvider surface="applicant">
      <div className="min-h-screen flex flex-col text-white" style={BODY_BACKGROUND}>
        <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between rounded-none border-b border-border bg-white dark:bg-black px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link to="/" aria-label="SpacePoint home" data-tour="applicant-brand" className="shrink-0">
              <img src={PLAIN_LOGO} alt="SpacePoint" className="h-7 sm:h-9 w-auto object-contain" />
            </Link>
          </div>

          {/* Desktop header controls */}
          <div className="hidden sm:flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleGoToLearn}
              className="text-xs font-medium text-gray-300 hover:text-white px-3 py-1.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              Explore courses
            </button>
            <RoleSwitcher />
            <PortalTutorialButton tourAttr="applicant-tutorial-btn" />
            <TicketLauncherMenu align="right" side="bottom" />
            <button
              type="button"
              onClick={handleLogout}
              className="text-sm font-medium text-gray-300 hover:text-white transition-colors whitespace-nowrap px-2 py-1"
            >
              Logout
            </button>
          </div>

          {/* Mobile header controls */}
          <div className="flex sm:hidden items-center gap-2">
            <RoleSwitcher />
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="p-1.5 text-gray-300 hover:text-white hover:bg-white/5 rounded-lg transition-colors"
              aria-label="Open menu"
            >
              <Menu size={22} />
            </button>
          </div>
        </header>

        {/* Mobile Drawer */}
        {drawerOpen && (
          <div className="fixed inset-0 z-50 sm:hidden">
            <div
              className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
              onClick={() => setDrawerOpen(false)}
            />
            <div className="fixed inset-y-0 right-0 w-72 max-w-[85vw] bg-card border-l border-white/10 p-5 shadow-2xl flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-white/10 pb-4">
                  <img src={PLAIN_LOGO} alt="SpacePoint" className="h-7 w-auto object-contain" />
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-white/5"
                    aria-label="Close menu"
                  >
                    <X size={20} />
                  </button>
                </div>

                <div className="flex flex-col gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      handleGoToLearn();
                    }}
                    className="flex items-center gap-2.5 w-full text-left text-sm font-medium text-gray-200 hover:text-white px-3.5 py-2.5 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 transition-colors"
                  >
                    <BookOpen size={16} className="text-primary shrink-0" />
                    <span>Explore courses</span>
                  </button>

                  <div className="pt-2 flex items-center gap-2">
                    <PortalTutorialButton tourAttr="applicant-tutorial-btn" />
                    <TicketLauncherMenu compact align="left" side="top" />
                  </div>
                </div>
              </div>

              <div className="border-t border-white/10 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    handleLogout();
                  }}
                  className="flex items-center gap-2.5 w-full text-left text-sm font-medium text-red-400 hover:text-red-300 px-3.5 py-2.5 rounded-xl hover:bg-red-500/10 transition-colors"
                >
                  <LogOut size={16} />
                  <span>Logout</span>
                </button>
              </div>
            </div>
          </div>
        )}
        <main data-tour="page-workspace" className="flex-1 overflow-x-clip p-4 sm:p-6 lg:p-10">{children}</main>
        <SiteFooter />
        <CompleteProfileModal />
      </div>
    </TourProvider>
  );
}

/** Drawer-only role switch section (mobile), rendered inline in the nav list. */
function RoleSwitcherMobile({ onNavigate }: { onNavigate: () => void }) {
  const { user, roles, activeRole, switchableOrgRoles, activeOrgRole, setActiveWorkspace } = useAuth();
  const navigate = useNavigate();
  const isInternApplicant = user?.applicant_also_grant_role === "intern";
  const options = buildRoleSwitcherOptions(roles, switchableOrgRoles, isInternApplicant);
  if (options.length <= 1 || !activeRole) return null;
  const choose = (opt: RoleSwitcherOption) => {
    setActiveWorkspace(opt.role, opt.orgRole);
    onNavigate();
    void navigate({ to: roleHomePath(opt.role, opt.orgRole) });
  };
  return (
    <div className="mt-2 border-t border-white/10 pt-3">
      <p className="px-4 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        Switch role
      </p>
      {options.map((opt) => {
        const isSelected =
          opt.role === activeRole &&
          (opt.role !== "organization" || opt.orgRole === null || opt.orgRole === activeOrgRole);
        return (
          <button
            key={opt.key}
            type="button"
            onClick={() => choose(opt)}
            className={cn(
              "block w-full rounded-xl px-4 py-2.5 text-left text-sm transition-colors hover:bg-foreground/5",
              isSelected ? "font-semibold text-primary" : "text-foreground",
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
