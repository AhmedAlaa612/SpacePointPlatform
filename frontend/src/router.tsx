import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  useLocation,
} from "@tanstack/react-router";
import { AppShell, ApplicantShell } from "@/components/layout/Sidebar";
import { Login } from "@/pages/auth/Login";
import { tokens } from "@/api/client";
import { orgRoleHomePath, roleHomePath } from "@/lib/roleHome";
import type { OrgSandboxRole, Role } from "@/types/shared";

// Shared pages
import SharedProfile from "@/pages/shared/Profile";

// Interns domain pages
import Dashboard from "@/pages/interns/Dashboard";
import ProposeMission from "@/pages/interns/ProposeMission";
import ManageMissions from "@/pages/interns/ManageMissions";
import Tracker from "@/pages/interns/Tracker";
import Calendar from "@/pages/interns/Calendar";
import Leaderboard from "@/pages/interns/Leaderboard";
import Admin from "@/pages/interns/Admin";
import MindMap from "@/pages/interns/MindMap";
import ProjectMindMap from "@/pages/interns/ProjectMindMap";

// Ambassadors domain pages
import AmbassadorDashboard from "@/pages/ambassadors/Dashboard";
import AmbassadorLeads from "@/pages/ambassadors/Leads";
import AmbassadorTasks from "@/pages/ambassadors/Tasks";
import AmbassadorNetwork from "@/pages/ambassadors/Network";
import AmbassadorTeacherProfile from "@/pages/ambassadors/TeacherProfile";
import AmbassadorLeaderboard from "@/pages/ambassadors/Leaderboard";
import AmbassadorMaterials from "@/pages/ambassadors/Materials";
import AmbassadorTeacherPortal from "@/pages/ambassadors/TeacherPortal";
import AmbassadorsAdminNetwork from "@/pages/ambassadors/admin/Network";
import AmbassadorsAdminTasks from "@/pages/ambassadors/admin/Tasks";
import AmbassadorsAdminLeads from "@/pages/ambassadors/admin/Leads";
import AmbassadorsAdminSessions from "@/pages/ambassadors/admin/Sessions";
import AmbassadorsAdminTitles from "@/pages/ambassadors/admin/Titles";
import AmbassadorsAdminBadges from "@/pages/ambassadors/admin/Badges";
import AmbassadorsAdminSettings from "@/pages/ambassadors/admin/Settings";
import AdminAmbassador from "@/pages/ambassadors/AdminAmbassador";

// Instructors domain pages
import InstructorStatus from "@/pages/instructors/Status";
import InstructorVideos from "@/pages/instructors/pipeline/Videos";
import InstructorModules from "@/pages/instructors/pipeline/Modules";
import InstructorModuleDetail from "@/pages/instructors/pipeline/ModuleDetail";
import InstructorApply from "@/pages/instructors/apply/InstructorApply";
import InstructorDashboard from "@/pages/instructors/Dashboard";
import InstructorTraining from "@/pages/instructors/Training";
import InstructorTrainingPlayer from "@/pages/instructors/TrainingPlayer";
import InstructorLibrary from "@/pages/instructors/Library";
import UserDocuments from "@/pages/shared/UserDocuments";
import PersonalDocuments from "@/pages/shared/PersonalDocuments";
import MyArticles from "@/pages/cms/MyArticles";
import ProfileCard from "@/pages/shared/ProfileCard";
import InstructorIdCard from "@/pages/instructors/ProfileCard";
import InstructorPayments from "@/pages/instructors/Payments";
import InstructorsAdminOverview from "@/pages/instructors/admin/Overview";
import InstructorsAdminApplicants from "@/pages/instructors/admin/Applicants";
import InstructorsAdminInvitations from "@/pages/instructors/admin/Invitations";
import InstructorsAdminInstructors from "@/pages/instructors/admin/Instructors";
import InstructorsAdminFacilitators from "@/pages/instructors/admin/Facilitators";
import InstructorsAdminPayments from "@/pages/instructors/admin/Payments";
import InstructorsAdminCertificates from "@/pages/instructors/admin/Certificates";
import ApplicantReviewPage from "@/pages/instructors/ApplicantReview";
import FacilitatorTraining from "@/pages/instructors/facilitator/Training";
import FacilitatorLibrary from "@/pages/instructors/facilitator/Library";
import FacilitatorApplication from "@/pages/instructors/facilitator/Application";
import FacilitatorPreSessionQuizzes from "@/pages/instructors/facilitator/PreSessionQuizzes";
import InstructorAvailableSessions from "@/pages/instructors/AvailableSessions";
import InstructorMySessions from "@/pages/instructors/MySessions";
import InstructorSessionDetail from "@/pages/instructors/SessionDetail";
import CohortReadinessQuiz from "@/pages/instructors/CohortReadinessQuiz";
import GameLiveConsole from "@/pages/instructors/GameLiveConsole";
import InstructorMyHoldings from "@/pages/instructors/MyHoldings";
import TakeAssessment from "@/pages/instructors/TakeAssessment";
import AssessmentQuestionsAdmin from "@/pages/instructors/admin/AssessmentQuestions";
import InstructorPerformance from "@/pages/instructors/admin/InstructorPerformance";
import RateInstructor from "@/pages/instructors/admin/RateInstructor";

// Admin hub
import AdminHub from "@/pages/admin/Dashboard";
import AdminUsers from "@/pages/admin/Users";
import AdminAnnouncements from "@/pages/admin/Announcements";
import AdminDocuments from "@/pages/admin/Documents";
import AdminApplications from "@/pages/admin/Applications";
import AdminRoleRequests from "@/pages/admin/RoleRequests";
import Settings from "@/pages/admin/Settings";

// Sessions/spine domain pages (V2 R2-3/R2-4/R2-5)
import AdminPrograms from "@/pages/admin/Programs";
import AdminProgramDetail from "@/pages/admin/ProgramDetail";
import AdminCohorts from "@/pages/admin/Cohorts";
import AdminCohortDetail from "@/pages/admin/CohortDetail";
import CohortWizard from "@/pages/admin/CohortWizard";
import ProgramWizard from "@/pages/admin/ProgramWizard";
import CompetitionJudging from "@/pages/admin/CompetitionJudging";
import JudgeTeams from "@/pages/judge/JudgeTeams";
import JudgeTeamDetail from "@/pages/judge/JudgeTeamDetail";
import JudgeTournament from "@/pages/judge/JudgeTournament";

// Dev ticketing (2026-12) — /dev/backlog (developer + admin) and /my-tickets (all roles)
import DevBacklog from "@/pages/dev/Backlog";
import MyTickets from "@/pages/shared/MyTickets";
import PortalDocs from "@/pages/shared/PortalDocs";
import AdminSessionDetail from "@/pages/admin/SessionDetail";
import SessionGameAssignmentDetail from "@/pages/admin/SessionGameAssignmentDetail";
import AdminContacts from "@/pages/admin/Contacts";
import AdminMergeReviews from "@/pages/admin/MergeReviews";
import AdminCheckIn from "@/pages/admin/CheckIn";
import SessionsCalendar from "@/pages/sessions/Calendar";
import OpsDashboard from "@/pages/sessions/OpsDashboard";
import ThisWeek from "@/pages/sessions/ThisWeek";
import Reviews from "@/pages/sessions/Reviews";
import OpsInstructors from "@/pages/operations/OpsInstructors";
import OpsInstructorProfile from "@/pages/operations/OpsInstructorProfile";
import OpsOrganizations from "@/pages/operations/OpsOrganizations";
import OpsOrganizationDetail from "@/pages/operations/OpsOrganizationDetail";

// Inventory (I1-4)
import InventoryKits from "@/pages/operations/inventory/Kits";
import InventoryKitDetail from "@/pages/operations/inventory/KitDetail";
import InventoryLocationDetail from "@/pages/operations/inventory/LocationDetail";
import InventoryStock from "@/pages/operations/inventory/Stock";
import InventoryWarehouses from "@/pages/operations/inventory/Warehouses";
import InventoryCatalog from "@/pages/operations/inventory/Catalog";
import InventoryFulfilment from "@/pages/operations/inventory/Fulfilment";
import InventoryProcurement from "@/pages/operations/inventory/Procurement";
import InventoryClients from "@/pages/operations/inventory/Clients";
import InventoryCommercialDocs from "@/pages/operations/inventory/CommercialDocs";
import InventoryCoverage from "@/pages/operations/inventory/Coverage";
import InventorySupportTickets from "@/pages/operations/inventory/SupportTickets";
import InventoryShop from "@/pages/operations/inventory/Shop";
import SalesProgramRequests from "@/pages/operations/inventory/ProgramRequests";
import DeliverySettings from "@/pages/operations/DeliverySettings";
import GroundStationDevices from "@/pages/operations/GroundStationDevices";
import TestAccounts from "@/pages/operations/TestAccounts";
import Birthdays from "@/pages/operations/Birthdays";
import WebsiteManagement from "@/pages/operations/website/WebsiteManagement";
import OrganizationEvents from "@/pages/organization/OrganizationEvents";
import OrganizationPrograms from "@/pages/organization/OrganizationPrograms";
import OrganizationTeam from "@/pages/organization/OrganizationTeam";
import NebulaHome from "@/pages/nebula/NebulaHome";
import NebulaEditor from "@/pages/nebula/NebulaEditor";
import NebulaPresenter from "@/pages/nebula/NebulaPresenter";
import NebulaVotePage from "@/pages/nebula/NebulaVotePage";
import NebulaSimEmbed from "@/pages/nebula/NebulaSimEmbed";
import { FormsHubPage } from "@/features/forms/pages/FormsHubPage";
import { FormStudioPage } from "@/features/forms/pages/FormStudioPage";
import { PublicFormPage } from "@/features/forms/pages/PublicFormPage";
import { OrganizationSignup } from "@/pages/auth/OrganizationSignup";

// Unified apply flow
import ApplyFlow from "@/pages/apply/ApplyFlow";

// Public landing pages (no auth) — shown at bare /instructors and /interns when logged out
import InstructorsLanding from "@/pages/public/InstructorsLanding";
import InternsLanding from "@/pages/public/InternsLanding";
import Ticket from "@/pages/public/Ticket";
import KitScan from "@/pages/public/KitScan";

// Space Mentors domain
import PublicDirectory from "@/pages/mentors/PublicDirectory";
import PublicProfile from "@/pages/mentors/PublicProfile";
import MentorsManagement from "@/pages/operations/mentors/MentorsManagement";
import MentorSettings from "@/pages/mentors/MentorSettings";
import MentorApply from "@/pages/mentors/apply/MentorApply";

// Business Development Partner & Sales CRM domain
import PartnerOnboarding from "@/pages/sales/PartnerOnboarding";
import PartnerPortal from "@/pages/sales/PartnerPortal";
import BdOperations from "@/pages/sales/BdOperations";

// LMS student surface (LMS D1) — a separate surface in the same app: own shell,
// own login/signup, no portal chrome. See pages/learn/LearnShell.tsx.
import { LearnShell } from "@/pages/learn/LearnShell";
import LearnLogin from "@/pages/learn/LearnLogin";
import LearnSignup from "@/pages/learn/LearnSignup";
import LearnInviteLink from "@/pages/learn/LearnInviteLink";
import LearnSetPassword from "@/pages/learn/LearnSetPassword";
import ForgotPassword from "@/pages/learn/ForgotPassword";
import LearnLanding from "@/pages/learn/LearnLanding";
import { resolveLearnLanding } from "@/pages/learn/resolveLearnLanding";
import LearnCatalog from "@/pages/learn/LearnCatalog";
import LearnMyCourses from "@/pages/learn/LearnMyCourses";
import LearnCourse from "@/pages/learn/LearnCourse";
import LearnCheckoutSuccess from "@/pages/learn/LearnCheckoutSuccess";
import LearnPlayer from "@/pages/learn/LearnPlayer";
import LearnPaths from "@/pages/learn/LearnPaths";
import LearnPath from "@/pages/learn/LearnPath";
import LearnProfile from "@/pages/learn/LearnProfile";
import LearnLeaderboard from "@/pages/learn/LearnLeaderboard";
import LearnOrbit from "@/pages/learn/orbit/LearnOrbit";
import LearnGames from "@/pages/learn/LearnGames";
import GamePlay from "@/pages/learn/GamePlay";
import LearnProgram from "@/pages/learn/LearnProgram";
import LearnChecklists from "@/pages/learn/LearnChecklists";
import RoadmapBoard from "@/pages/learn/board/RoadmapBoard";
import CohortQuizPage from "@/pages/learn/CohortQuizPage";
import HintStationPage from "@/pages/learn/hints/HintStationPage";
import MissionCatalog from "@/pages/learn/MissionCatalog";
import MissionPage from "@/pages/learn/MissionPage";
import DesignMissionPage from "@/pages/learn/DesignMissionPage";
import DroneMissionPage from "@/pages/learn/DroneMissionPage";
import RocketLabMissionPage from "@/pages/learn/RocketLabMissionPage";
import OperateMissionPage from "@/pages/learn/OperateMissionPage";
import OperateBriefingPage from "@/pages/learn/OperateBriefingPage";
import DesignBriefingPage from "@/pages/learn/DesignBriefingPage";
import GroundStationAttemptPage from "@/pages/learn/GroundStationAttemptPage";
import LearnArcade from "@/pages/learn/LearnArcade";
import LearnArcadeGame from "@/pages/learn/LearnArcadeGame";
import LearnDroneSoccer from "@/pages/learn/LearnDroneSoccer";
import LearnRocketLab from "@/pages/learn/LearnRocketLab";
import LearnBooks from "@/pages/learn/LearnBooks";
import LearnBookDetail from "@/pages/learn/LearnBookDetail";
import LearnBookReader from "@/pages/learn/LearnBookReader";

// LMS authoring surface (LM1-13) — shared by operations + facilitator
// (backend's require_lms_content), own top-level path so one URL space works
// for both roles rather than duplicating pages under /operations and /instructors.
import LmsCourses from "@/pages/lms-authoring/LmsCourses";
import LmsBooks from "@/pages/lms-authoring/LmsBooks";
import LmsBookDetail from "@/pages/lms-authoring/LmsBookDetail";
import LmsCourseDetail from "@/pages/lms-authoring/LmsCourseDetail";
import LmsModuleDetail from "@/pages/lms-authoring/LmsModuleDetail";
import LmsProgramAdmin from "@/pages/lms-authoring/LmsProgramAdmin";
import LmsLearningPaths from "@/pages/lms-authoring/LmsLearningPaths";
import LmsLearningPathDetail from "@/pages/lms-authoring/LmsLearningPathDetail";
import LmsOrbitAdmin from "@/pages/lms-authoring/LmsOrbitAdmin";
import LmsProgressGrid from "@/pages/lms-authoring/LmsProgressGrid";
import LmsMissions from "@/pages/lms-authoring/LmsMissions";
import LmsDesignLibrary from "@/pages/lms-authoring/LmsDesignLibrary";
import LmsMissionDetail from "@/pages/lms-authoring/LmsMissionDetail";
import LmsStudents from "@/pages/lms-authoring/LmsStudents";
import LmsStudentDetail from "@/pages/lms-authoring/LmsStudentDetail";
import LmsInviteCodes from "@/pages/lms-authoring/LmsInviteCodes";
import LmsGames from "@/pages/lms-authoring/LmsGames";
import LmsGameDetail from "@/pages/lms-authoring/LmsGameDetail";
import LmsCohortQuizAdmin from "@/pages/lms-authoring/LmsCohortQuizAdmin";
import LmsStudentNavigation from "@/pages/lms-authoring/LmsStudentNavigation";

const rootRoute = createRootRoute({ component: () => <Outlet /> });

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  component: Login,
});

// Role-agnostic counterpart to /learn/set-password (LM1-7) — same
// token-authenticated component, used by the bulk-instructor-import welcome
// email and any other non-LMS "an account was created for you" flow.
const setPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/set-password",
  component: LearnSetPassword,
});

// Self-service "Forgot password?" (portal side) — same dual-mount precedent
// as setPasswordRoute above; see ForgotPassword.tsx's docstring.
const forgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/forgot-password",
  component: ForgotPassword,
});

/** Public ticket page. Sits at the root (not under the auth shell) because a
 * student holding a QR code has no account — the token in the path is the
 * credential, exactly as it is when staff scan the same code at the door. */
const ticketRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/t/$ticketToken",
  component: Ticket,
});

/** Public kit scan (I2-6). Same reasoning as the ticket page above: whoever is
 *  holding the box has the code, and the page tells them nothing they can't
 *  already read off the sticker. */
const kitScanRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/k/$kitToken",
  component: KitScan,
});



import { useAuth } from "@/context/AuthContext";

/** Bare /instructors and /interns are the only public routes nested in this
 * layout — marketing landing pages for logged-out visitors. Every other
 * nested route still requires a token. */
const PUBLIC_UNAUTHED_PATHS = new Set(["/instructors", "/interns"]);

/** Authenticated shell (PLAN §7 `_auth`): redirect to /login when no token. */
const authLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "auth",
  beforeLoad: ({ location }) => {
    if (!tokens.access && !PUBLIC_UNAUTHED_PATHS.has(location.pathname)) {
      throw redirect({ to: "/login" });
    }
  },
  component: () => {
    const { currentUser, isLoading, activeRole } = useAuth();
    const { pathname } = useLocation();

    if (isLoading) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
          <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      );
    }

    if (!currentUser) {
      if (pathname === "/instructors") return <InstructorsLanding />;
      if (pathname === "/interns") return <InternsLanding />;
      return null;
    }

    return (
      <div className="min-h-screen bg-background text-foreground">
        {activeRole === "applicant" || activeRole === "bd_applicant" ? (
          <ApplicantShell>
            <Outlet />
          </ApplicantShell>
        ) : (
          <AppShell>
            <Outlet />
          </AppShell>
        )}
      </div>
    );
  },
});

const indexRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/",
  beforeLoad: () => {
    // roleHomePath is the single source of truth for "what is this role's
    // portal home" — LearnNav's "Back to portal" link reuses it too, so the
    // two can't drift apart.
    throw redirect({
      to: roleHomePath(
        localStorage.getItem("active_role") as Role | null,
        localStorage.getItem("active_org_role") as OrgSandboxRole | null,
      ),
    });
  },
});

const documentsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/documents",
  beforeLoad: () => {
    const role = localStorage.getItem("active_role") as Role | null;
    if (role === "admin") throw redirect({ to: "/admin/documents" });
    if (role === "instructor" || role === "facilitator") throw redirect({ to: "/instructors/personal-documents" });
    if (role === "bd_partner") throw redirect({ to: "/partners/documents" });
    if (role === "ambassador" || role === "teacher") throw redirect({ to: "/ambassadors/documents" });
    throw redirect({ to: "/interns/documents" });
  },
});

// Contributor articles (Step 5) — a role-agnostic surface like /documents
// above: interns, instructors, facilitators, and staff all draft here, so
// one URL space serves every role instead of per-domain duplicates.
const articlesRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/articles",
  component: MyArticles,
});

const requireMentorsAccess = () => {
  const role = localStorage.getItem("active_role");
  if (role !== "organization" && role !== "mentor" && role !== "operations" && role !== "admin" && role !== "coo") {
    throw redirect({ to: "/" });
  }
};

const mentorsDirectoryRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/mentors",
  beforeLoad: requireMentorsAccess,
  component: PublicDirectory,
});

const mentorDetailRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/mentors/$slug",
  beforeLoad: requireMentorsAccess,
  component: PublicProfile,
});

const mentorProfileRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/mentor/profile",
  component: SharedProfile,
});

const profileRedirectRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/profile",
  beforeLoad: () => {
    const role = localStorage.getItem("active_role");
    if (role === "admin") throw redirect({ to: "/admin/profile" });
    if (role === "operations" || role === "coo" || role === "storekeeper") throw redirect({ to: "/operations/profile" });
    if (role === "ambassador" || role === "teacher") throw redirect({ to: "/ambassadors/profile" });
    if (role === "instructor" || role === "facilitator") throw redirect({ to: "/instructors/profile" });
    if (role === "organization") throw redirect({ to: "/organization/profile" });
    if (role === "mentor") throw redirect({ to: "/mentor/profile" });
    throw redirect({ to: "/interns/profile" });
  },
});

const mentorSettingsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/mentor/settings",
  component: () => <MentorSettings initialTab="profile" />,
});

const mentorAvailabilityRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/mentor/availability",
  component: () => <MentorSettings initialTab="slots" />,
});

const mentorSessionsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/mentor/sessions",
  component: () => <MentorSettings initialTab="bookings" />,
});

const internsLayoutRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/interns",
  beforeLoad: () => {
    // No token means bare /interns (a path the parent authLayoutRoute lets
    // through unauthenticated) — defer to authLayoutRoute's component, which
    // renders the public InternsLanding page directly instead of this subtree.
    if (!tokens.access) return;
    const role = localStorage.getItem("active_role");
    if (role !== "intern" && role !== "leader" && role !== "admin") {
      throw redirect({ to: "/" });
    }
  },
  component: () => <Outlet />,
});

const p = () => internsLayoutRoute;
const internsRoutes = [
  createRoute({ getParentRoute: p, path: "/", component: Dashboard }),
  createRoute({ getParentRoute: p, path: "/tracker", component: Tracker }),
  createRoute({ getParentRoute: p, path: "/calendar", component: Calendar }),
  createRoute({ getParentRoute: p, path: "/leaderboard", component: Leaderboard }),
  createRoute({ getParentRoute: p, path: "/profile", component: SharedProfile }),
  createRoute({ getParentRoute: p, path: "/documents", component: PersonalDocuments }),
  createRoute({ getParentRoute: p, path: "/id-card", component: ProfileCard }),
  createRoute({
    getParentRoute: p,
    path: "/admin",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      if (role !== "admin") {
        throw redirect({ to: "/" });
      }
    },
    component: Admin,
  }),
  createRoute({ getParentRoute: p, path: "/mind-map/$epicId", component: MindMap }),
  createRoute({ getParentRoute: p, path: "/mind-map/project/$projectId", component: ProjectMindMap }),
  createRoute({ getParentRoute: p, path: "/propose-mission", component: ProposeMission }),
  createRoute({ getParentRoute: p, path: "/manage-missions", component: ManageMissions }),
];

const ambassadorsLayoutRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/ambassadors",
  beforeLoad: () => {
    const role = localStorage.getItem("active_role");
    if (role !== "ambassador" && role !== "teacher" && role !== "admin") {
      throw redirect({ to: "/" });
    }
  },
  component: () => <Outlet />,
});

const pa = () => ambassadorsLayoutRoute;
const ambassadorsRoutes = [
  createRoute({
    getParentRoute: pa,
    path: "/",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      if (role === "teacher") {
        throw redirect({ to: "/ambassadors/teacher-portal" });
      }
    },
    component: AmbassadorDashboard,
  }),
  createRoute({
    getParentRoute: pa,
    path: "/leads",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      if (role !== "ambassador" && role !== "admin") {
        throw redirect({ to: "/" });
      }
    },
    component: AmbassadorLeads,
  }),
  createRoute({ getParentRoute: pa, path: "/tasks", component: AmbassadorTasks }),
  createRoute({
    getParentRoute: pa,
    path: "/network",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      if (role !== "ambassador" && role !== "admin") {
        throw redirect({ to: "/" });
      }
    },
    component: AmbassadorNetwork,
  }),
  createRoute({
    getParentRoute: pa,
    path: "/network/teacher/$teacherId",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      if (role !== "ambassador" && role !== "admin") {
        throw redirect({ to: "/" });
      }
    },
    component: AmbassadorTeacherProfile,
  }),
  createRoute({ getParentRoute: pa, path: "/leaderboard", component: AmbassadorLeaderboard }),
  createRoute({ getParentRoute: pa, path: "/profile", component: SharedProfile }),
  createRoute({ getParentRoute: pa, path: "/documents", component: PersonalDocuments }),
  createRoute({ getParentRoute: pa, path: "/id-card", component: ProfileCard }),
  createRoute({ getParentRoute: pa, path: "/materials", component: AmbassadorMaterials }),
  createRoute({ getParentRoute: pa, path: "/teacher-portal", component: AmbassadorTeacherPortal }),
  createRoute({
    getParentRoute: pa,
    path: "/admin",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      if (role !== "admin") {
        throw redirect({ to: "/" });
      }
      throw redirect({ to: "/ambassadors/admin/network" });
    },
  }),
  createRoute({
    getParentRoute: pa,
    path: "/admin/network",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      if (role !== "admin") {
        throw redirect({ to: "/" });
      }
    },
    component: AmbassadorsAdminNetwork,
  }),
  createRoute({
    getParentRoute: pa,
    path: "/admin/tasks",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      if (role !== "admin") {
        throw redirect({ to: "/" });
      }
    },
    component: AmbassadorsAdminTasks,
  }),
  createRoute({
    getParentRoute: pa,
    path: "/admin/leads",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      if (role !== "admin") {
        throw redirect({ to: "/" });
      }
    },
    component: AmbassadorsAdminLeads,
  }),
  createRoute({
    getParentRoute: pa,
    path: "/admin/sessions",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      if (role !== "admin") {
        throw redirect({ to: "/" });
      }
    },
    component: AmbassadorsAdminSessions,
  }),
  createRoute({
    getParentRoute: pa,
    path: "/admin/titles",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      if (role !== "admin") {
        throw redirect({ to: "/" });
      }
    },
    component: AmbassadorsAdminTitles,
  }),
  createRoute({
    getParentRoute: pa,
    path: "/admin/badges",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      if (role !== "admin") {
        throw redirect({ to: "/" });
      }
    },
    component: AmbassadorsAdminBadges,
  }),
  createRoute({
    getParentRoute: pa,
    path: "/admin/settings",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      if (role !== "admin") {
        throw redirect({ to: "/" });
      }
    },
    component: AmbassadorsAdminSettings,
  }),
  createRoute({
    getParentRoute: pa,
    path: "/admin/ambassador/$ambassadorId",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      if (role !== "admin") {
        throw redirect({ to: "/" });
      }
    },
    component: AdminAmbassador,
  }),
];

const instructorsLayoutRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/instructors",
  beforeLoad: ({ location }) => {
    // No token means bare /instructors (the only path the parent authLayoutRoute
    // lets through unauthenticated) — defer to authLayoutRoute's component, which
    // renders the public InstructorsLanding page directly instead of this subtree.
    if (!tokens.access) return;
    let role = localStorage.getItem("active_role");

    // Auto-align active_role if navigating to instructor status or dashboard with appropriate role claim
    if (tokens.access) {
      try {
        const payload = JSON.parse(atob(tokens.access.split(".")[1] || ""));
        const roles = Array.isArray(payload.roles) ? payload.roles : [];
        if (location.pathname.startsWith("/instructors/status") && role !== "applicant" && roles.includes("applicant")) {
          localStorage.setItem("active_role", "applicant");
          role = "applicant";
        } else if (location.pathname.startsWith("/instructors") && role === "student" && roles.includes("instructor")) {
          localStorage.setItem("active_role", "instructor");
          role = "instructor";
        }
      } catch {
        // Continue with current role
      }
    }

    if (role !== "instructor" && role !== "facilitator" && role !== "applicant" && role !== "admin") {
      // Operations manages the instructor-assessment gate and ratings (the same
      // role the backend already requires on those endpoints — require_operations),
      // so it gets into just those subpaths rather than the whole instructor
      // section (personal dashboards, training, payments, etc. stay admin-only).
      const opsAllowedPaths = [
        "/instructors/admin/assessment-questions",
        "/instructors/admin/ratings/",
        "/instructors/assessment/",
        "/instructors/facilitator/quizzes",
      ];
      const opsAllowed = role === "operations" && (
        opsAllowedPaths.some((p) => location.pathname.startsWith(p)) ||
        /^\/instructors\/admin\/instructors\/[^/]+\/performance$/.test(location.pathname)
      );
      if (!opsAllowed) throw redirect({ to: "/" });
    }
  },
  component: () => <Outlet />,
});

const pi = () => instructorsLayoutRoute;
const instructorsRoutes = [
  createRoute({
    getParentRoute: pi,
    path: "/",
    beforeLoad: () => {
      if (!tokens.access) return; // unreachable render-wise; see instructorsLayoutRoute above
      const role = localStorage.getItem("active_role");
      if (role === "facilitator") {
        throw redirect({ to: "/instructors/facilitator/training" });
      } else if (role === "applicant") {
        throw redirect({ to: "/instructors/status" });
      } else if (role === "admin") {
        throw redirect({ to: "/instructors/admin" });
      } else {
        throw redirect({ to: "/instructors/dashboard" });
      }
    },
  }),
  createRoute({ getParentRoute: pi, path: "/status", component: InstructorStatus }),
  createRoute({ getParentRoute: pi, path: "/videos", component: InstructorVideos }),
  createRoute({ getParentRoute: pi, path: "/modules", component: InstructorModules }),
  createRoute({ getParentRoute: pi, path: "/modules/$moduleId", component: InstructorModuleDetail }),
  createRoute({ getParentRoute: pi, path: "/dashboard", component: InstructorDashboard }),
  createRoute({ getParentRoute: pi, path: "/training", component: InstructorTraining }),
  createRoute({ getParentRoute: pi, path: "/training/player/$videoId", component: InstructorTrainingPlayer }),
  createRoute({ getParentRoute: pi, path: "/library", component: InstructorLibrary }),
  createRoute({ getParentRoute: pi, path: "/documents", component: UserDocuments }),
  createRoute({ getParentRoute: pi, path: "/personal-documents", component: PersonalDocuments }),
  createRoute({ getParentRoute: pi, path: "/id-card", component: InstructorIdCard }),
  createRoute({ getParentRoute: pi, path: "/profile", component: SharedProfile }),
  createRoute({ getParentRoute: pi, path: "/payments", component: InstructorPayments }),
  createRoute({ getParentRoute: pi, path: "/facilitator/training", component: FacilitatorTraining }),
  createRoute({ getParentRoute: pi, path: "/facilitator/library", component: FacilitatorLibrary }),
  createRoute({ getParentRoute: pi, path: "/facilitator/application", component: FacilitatorApplication }),
  createRoute({ getParentRoute: pi, path: "/facilitator/quizzes", component: FacilitatorPreSessionQuizzes }),
  createRoute({ getParentRoute: pi, path: "/available-sessions", component: InstructorAvailableSessions }),
  createRoute({ getParentRoute: pi, path: "/my-sessions", component: InstructorMySessions }),
  createRoute({ getParentRoute: pi, path: "/my-holdings", component: InstructorMyHoldings }),
  createRoute({ getParentRoute: pi, path: "/sessions/$sessionId", component: InstructorSessionDetail }),
  createRoute({ getParentRoute: pi, path: "/cohorts/$cohortId/readiness-quiz", component: CohortReadinessQuiz }),
  createRoute({ getParentRoute: pi, path: "/game-runs/$runId", component: GameLiveConsole }),
  createRoute({ getParentRoute: pi, path: "/assessment/$cohortCallId", component: TakeAssessment }),
  createRoute({
    getParentRoute: pi,
    path: "/admin",
    beforeLoad: () => {
      throw redirect({ to: "/instructors/admin/overview" });
    },
  }),
  createRoute({ getParentRoute: pi, path: "/admin/overview", component: InstructorsAdminOverview }),
  createRoute({ getParentRoute: pi, path: "/admin/applicants", component: InstructorsAdminApplicants }),
  createRoute({ getParentRoute: pi, path: "/admin/applicants/$userId", component: ApplicantReviewPage }),
  createRoute({ getParentRoute: pi, path: "/admin/invitations", component: InstructorsAdminInvitations }),
  createRoute({ getParentRoute: pi, path: "/admin/instructors", component: InstructorsAdminInstructors }),
  createRoute({ getParentRoute: pi, path: "/admin/instructors/$userId/performance", component: InstructorPerformance }),
  createRoute({ getParentRoute: pi, path: "/admin/ratings/$cohortId/$instructorUserId", component: RateInstructor }),
  createRoute({ getParentRoute: pi, path: "/admin/assessment-questions", component: AssessmentQuestionsAdmin }),
  createRoute({ getParentRoute: pi, path: "/admin/facilitators", component: InstructorsAdminFacilitators }),
  createRoute({ getParentRoute: pi, path: "/admin/payments", component: InstructorsAdminPayments }),
  createRoute({ getParentRoute: pi, path: "/admin/certificates", component: InstructorsAdminCertificates }),
];

/**
 * Guard for the flat `/admin/*` routes. Until I0-1 none of them had one at all —
 * any authenticated user (an intern, an applicant) could navigate to
 * `/admin/users` and render the shell; only the backend's 403 stopped them
 * seeing data. Client-side guards are cosmetic by design in this app (they read
 * localStorage, and the backend is the real authorization boundary) — but a
 * redirect beats a page full of failed requests.
 */
const requireAdminRole = () => {
  if (localStorage.getItem("active_role") !== "admin") {
    throw redirect({ to: "/" });
  }
};

const requireDevRole = () => {
  const role = localStorage.getItem("active_role");
  if (role !== "developer" && role !== "admin") {
    throw redirect({ to: "/" });
  }
};

const adminHubRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/admin",
  beforeLoad: requireAdminRole,
  component: AdminHub,
});

const adminUsersRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/admin/users",
  beforeLoad: requireAdminRole,
  component: AdminUsers,
});

const adminDocumentsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/admin/documents",
  beforeLoad: requireAdminRole,
  component: AdminDocuments,
});

const adminSettingsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/admin/settings",
  beforeLoad: requireAdminRole,
  component: Settings,
});

const adminProfileRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/admin/profile",
  beforeLoad: requireAdminRole,
  component: SharedProfile,
});

const adminApplicationsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/admin/applications",
  beforeLoad: requireAdminRole,
  component: AdminApplications,
});

const adminRoleRequestsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/admin/role-requests",
  beforeLoad: requireAdminRole,
  component: AdminRoleRequests,
});

const adminBirthdaysRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/admin/birthdays",
  beforeLoad: requireAdminRole,
  component: Birthdays,
});

const adminAnnouncementsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/admin/announcements",
  beforeLoad: () => {
    throw redirect({ to: "/operations/announcements" });
  },
});

/**
 * Legacy `/admin/*` aliases for pages that live in the operations domain.
 * S6-2 created `/operations/*` but left these behind pointing at the same
 * components, so every ops page had two URLs and the `/admin` copy had no role
 * guard. Kept as redirects rather than deleted outright so existing bookmarks
 * and any pasted links still land somewhere useful. Nothing in the app links
 * here any more (verified 2026-07-28).
 *
 * NOTE: `/sessions/calendar` is deliberately NOT in this list — it is the
 * shared calendar for instructors/facilitators (linked from `Sidebar.tsx` and
 * `SessionsSubNav.tsx`, backend guard is any authenticated user). Redirecting
 * it to `/operations/calendar` would bounce every non-ops user to `/`.
 */
const adminProgramsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/admin/programs",
  beforeLoad: () => {
    throw redirect({ to: "/operations/programs" });
  },
});
const adminCohortsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/admin/cohorts",
  beforeLoad: () => {
    throw redirect({ to: "/operations/cohorts" });
  },
});
const adminContactsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/admin/contacts",
  beforeLoad: () => {
    throw redirect({ to: "/operations/contacts" });
  },
});
const adminMergeReviewsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/admin/merge-reviews",
  beforeLoad: () => {
    throw redirect({ to: "/operations/merge-reviews" });
  },
});
const adminCheckInRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/admin/checkin",
  beforeLoad: () => {
    throw redirect({ to: "/operations/checkin" });
  },
});

/** Shared calendar — instructors/facilitators/ops all read it; the backend
 *  scopes what each of them sees. Distinct from `/operations/calendar`. */
const sessionsCalendarRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/sessions/calendar",
  component: SessionsCalendar,
});

// ── Operations domain (V2 S6-2) — dedicated route tree, separate from admin ──
/** Roles that live in the operations domain. `coo` and `storekeeper` (I1-4)
 *  only reach the inventory pages inside it — the rest 403 at the API, so the
 *  sidebar doesn't offer them (see Sidebar.tsx::getNavItems). */
const OPERATIONS_DOMAIN_ROLES = new Set(["operations", "admin", "coo", "storekeeper"]);
const OPERATIONS_INSTRUCTOR_PATH_RE =
  /^\/operations\/(programs(\/(?!new\/?$)[^/]+)?|cohorts(\/[^/]+(\/(judging|sessions\/[^/]+))?)?)\/?$/;

const operationsLayoutRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/operations",
  beforeLoad: ({ location }) => {
    const role = localStorage.getItem("active_role");
    if (role && OPERATIONS_DOMAIN_ROLES.has(role)) return;
    if (role === "instructor" && OPERATIONS_INSTRUCTOR_PATH_RE.test(location.pathname)) {
      return;
    }
    throw redirect({ to: "/" });
  },
  component: () => <Outlet />,
});

const po = () => operationsLayoutRoute;
const operationsRoutes = [
  createRoute({ getParentRoute: po, path: "/dashboard", component: OpsDashboard }),
  createRoute({ getParentRoute: po, path: "/this-week", component: ThisWeek }),
  createRoute({ getParentRoute: po, path: "/reviews", component: Reviews }),
  createRoute({ getParentRoute: po, path: "/programs", component: AdminPrograms }),
  createRoute({ getParentRoute: po, path: "/programs/new", component: ProgramWizard }),
  createRoute({ getParentRoute: po, path: "/programs/$programId", component: AdminProgramDetail }),
  createRoute({ getParentRoute: po, path: "/cohorts", component: AdminCohorts }),
  createRoute({
    getParentRoute: po,
    path: "/cohorts/new",
    component: CohortWizard,
    validateSearch: (s: Record<string, unknown>): { programId?: string } => ({
      programId: typeof s.programId === "string" ? s.programId : undefined,
    }),
  }),
  createRoute({ getParentRoute: po, path: "/cohorts/$cohortId", component: AdminCohortDetail }),
  createRoute({ getParentRoute: po, path: "/cohorts/$cohortId/judging", component: CompetitionJudging }),
  createRoute({ getParentRoute: po, path: "/cohorts/$cohortId/sessions/$sessionId", component: AdminSessionDetail }),
  createRoute({ getParentRoute: po, path: "/instructors", component: OpsInstructors }),
  createRoute({ getParentRoute: po, path: "/instructors/$userId", component: OpsInstructorProfile }),
  createRoute({ getParentRoute: po, path: "/organizations", component: OpsOrganizations }),
  createRoute({ getParentRoute: po, path: "/organizations/$orgId", component: OpsOrganizationDetail }),
  createRoute({ getParentRoute: po, path: "/game-assignments/$assignmentId", component: SessionGameAssignmentDetail }),
  createRoute({ getParentRoute: po, path: "/contacts", component: AdminContacts }),
  createRoute({ getParentRoute: po, path: "/merge-reviews", component: AdminMergeReviews }),
  createRoute({ getParentRoute: po, path: "/checkin", component: AdminCheckIn }),
  createRoute({ getParentRoute: po, path: "/calendar", component: SessionsCalendar }),
  createRoute({ getParentRoute: po, path: "/profile", component: SharedProfile }),
  // Inventory (I1-4)
  createRoute({
    getParentRoute: po,
    path: "/inventory/dashboard",
    beforeLoad: () => {
      throw redirect({ to: "/operations/inventory" });
    },
  }),
  createRoute({ getParentRoute: po, path: "/inventory", component: InventoryKits }),
  createRoute({ getParentRoute: po, path: "/inventory/kits/$kitId", component: InventoryKitDetail }),
  createRoute({ getParentRoute: po, path: "/inventory/locations/$locationId", component: InventoryLocationDetail }),
  createRoute({ getParentRoute: po, path: "/inventory/stock", component: InventoryStock }),
  createRoute({ getParentRoute: po, path: "/inventory/warehouses", component: InventoryWarehouses }),
  createRoute({ getParentRoute: po, path: "/inventory/catalog", component: InventoryCatalog }),
  createRoute({ getParentRoute: po, path: "/inventory/fulfilment", component: InventoryFulfilment }),
  createRoute({ getParentRoute: po, path: "/inventory/procurement", component: InventoryProcurement }),
  createRoute({
    getParentRoute: po,
    path: "/inventory/vendors",
    component: () => <InventoryCatalog initialTab="vendors" />,
  }),
  createRoute({
    getParentRoute: po,
    path: "/inventory/clients",
    beforeLoad: () => {
      if (localStorage.getItem("active_role") === "storekeeper") {
        throw redirect({ to: "/operations/inventory" });
      }
    },
    component: InventoryClients,
  }),
  createRoute({
    getParentRoute: po,
    path: "/inventory/commercial-docs",
    beforeLoad: () => {
      if (localStorage.getItem("active_role") === "storekeeper") {
        throw redirect({ to: "/operations/inventory" });
      }
    },
    component: InventoryCommercialDocs,
  }),
  createRoute({ getParentRoute: po, path: "/inventory/coverage", component: InventoryCoverage }),
  createRoute({ getParentRoute: po, path: "/inventory/tickets", component: InventorySupportTickets }),
  createRoute({ getParentRoute: po, path: "/inventory/shop", component: InventoryShop }),
  createRoute({
    getParentRoute: po,
    path: "/sales/program-requests",
    beforeLoad: () => {
      if (localStorage.getItem("active_role") === "storekeeper") {
        throw redirect({ to: "/operations/inventory" });
      }
    },
    component: SalesProgramRequests,
  }),
  createRoute({ getParentRoute: po, path: "/delivery-settings", component: DeliverySettings }),
  createRoute({
    getParentRoute: po,
    path: "/announcements",
    beforeLoad: () => {
      if (localStorage.getItem("active_role") === "storekeeper") {
        throw redirect({ to: "/operations/inventory" });
      }
    },
    component: AdminAnnouncements,
  }),
  createRoute({ getParentRoute: po, path: "/ground-station-devices", component: GroundStationDevices }),
  createRoute({ getParentRoute: po, path: "/test-accounts", component: TestAccounts }),
  createRoute({ getParentRoute: po, path: "/website", component: WebsiteManagement }),
  // Website hub tabs as deep-linkable routes (same pattern as the LMS and
  // Programs sidebar groups — one route per section, shared component).
  createRoute({ getParentRoute: po, path: "/website/events", component: () => <WebsiteManagement initialTab="events" /> }),
  createRoute({ getParentRoute: po, path: "/website/programs", component: () => <WebsiteManagement initialTab="programs" /> }),
  createRoute({ getParentRoute: po, path: "/website/case-studies", component: () => <WebsiteManagement initialTab="case-studies" /> }),
  createRoute({ getParentRoute: po, path: "/website/estimator", component: () => <WebsiteManagement initialTab="estimator" /> }),
  createRoute({ getParentRoute: po, path: "/website/partners", component: () => <WebsiteManagement initialTab="partners" /> }),
  createRoute({ getParentRoute: po, path: "/website/faqs", component: () => <WebsiteManagement initialTab="faqs" /> }),
  createRoute({ getParentRoute: po, path: "/website/media", component: () => <WebsiteManagement initialTab="media" /> }),
  createRoute({ getParentRoute: po, path: "/website/newsletters", component: () => <WebsiteManagement initialTab="newsletters" /> }),
  createRoute({ getParentRoute: po, path: "/website/articles", component: () => <WebsiteManagement initialTab="articles" /> }),
  createRoute({ getParentRoute: po, path: "/website/people", component: () => <WebsiteManagement initialTab="people" /> }),
  createRoute({ getParentRoute: po, path: "/website/labs", component: () => <WebsiteManagement initialTab="labs" /> }),
  createRoute({ getParentRoute: po, path: "/website/policies", component: () => <WebsiteManagement initialTab="policies" /> }),
  createRoute({
    getParentRoute: po,
    path: "/birthdays",
    beforeLoad: () => {
      throw redirect({ to: "/admin/birthdays" });
    },
  }),
  createRoute({ getParentRoute: po, path: "/mentors", component: () => <MentorsManagement initialTab="roster" /> }),
  createRoute({ getParentRoute: po, path: "/mentors/roster", component: () => <MentorsManagement initialTab="roster" /> }),
  createRoute({ getParentRoute: po, path: "/mentors/list", component: () => <MentorsManagement initialTab="roster" /> }),
  createRoute({ getParentRoute: po, path: "/mentors/applications", component: () => <MentorsManagement initialTab="applications" /> }),
  createRoute({ getParentRoute: po, path: "/mentors/topics", component: () => <MentorsManagement initialTab="topics" /> }),
  createRoute({
    getParentRoute: po,
    path: "/bd",
    beforeLoad: () => { throw redirect({ to: "/bd/assignments" }); },
  }),
  createRoute({
    getParentRoute: po,
    path: "/bd/assignments",
    beforeLoad: () => { throw redirect({ to: "/bd/assignments" }); },
  }),
  createRoute({
    getParentRoute: po,
    path: "/bd/leads",
    beforeLoad: () => { throw redirect({ to: "/bd/leads" }); },
  }),
  createRoute({
    getParentRoute: po,
    path: "/bd/partners",
    beforeLoad: () => { throw redirect({ to: "/bd/partners" }); },
  }),
  createRoute({
    getParentRoute: po,
    path: "/bd/commissions",
    beforeLoad: () => { throw redirect({ to: "/bd/commissions" }); },
  }),
  createRoute({
    getParentRoute: po,
    path: "/bd/config",
    beforeLoad: () => { throw redirect({ to: "/bd/config" }); },
  }),
];

const bdLayoutRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/bd",
  beforeLoad: () => {
    const r = localStorage.getItem("active_role");
    if (r !== "admin" && r !== "operations") {
      throw redirect({ to: "/" });
    }
  },
  component: () => <Outlet />,
});

const pbd = () => bdLayoutRoute;
const bdRoutes = [
  createRoute({ getParentRoute: pbd, path: "/", beforeLoad: () => { throw redirect({ to: "/bd/assignments" }); } }),
  createRoute({ getParentRoute: pbd, path: "/assignments", component: () => <BdOperations initialTab="assignments" /> }),
  createRoute({ getParentRoute: pbd, path: "/leads", component: () => <BdOperations initialTab="leads" /> }),
  createRoute({ getParentRoute: pbd, path: "/partners", component: () => <BdOperations initialTab="partners" /> }),
  createRoute({ getParentRoute: pbd, path: "/onboarding", component: () => <BdOperations initialTab="onboarding" /> }),
  createRoute({ getParentRoute: pbd, path: "/invitations", component: () => <BdOperations initialTab="invitations" /> }),
  createRoute({ getParentRoute: pbd, path: "/commissions", component: () => <BdOperations initialTab="commissions" /> }),
  createRoute({ getParentRoute: pbd, path: "/config", component: () => <BdOperations initialTab="config" /> }),
];

const partnersLayoutRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/partners",
  beforeLoad: () => {
    if (!tokens.access) throw redirect({ to: "/login" });
  },
  component: () => <Outlet />,
});

const pp = () => partnersLayoutRoute;
const partnersRoutes = [
  createRoute({ getParentRoute: pp, path: "/", component: () => <PartnerPortal initialTab="overview" /> }),
  createRoute({ getParentRoute: pp, path: "/pool", component: () => <PartnerPortal initialTab="pool" /> }),
  createRoute({ getParentRoute: pp, path: "/assignments", component: () => <PartnerPortal initialTab="assignments" /> }),
  createRoute({ getParentRoute: pp, path: "/commissions", component: () => <PartnerPortal initialTab="commissions" /> }),
  createRoute({ getParentRoute: pp, path: "/resources", component: () => <PartnerPortal initialTab="resources" /> }),
  createRoute({ getParentRoute: pp, path: "/documents", component: PersonalDocuments }),
  createRoute({ getParentRoute: pp, path: "/onboarding", component: PartnerOnboarding }),
];

const organizationSignupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/organization-signup",
  component: OrganizationSignup,
});

const organizationLayoutRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/organization",
  beforeLoad: () => {
    const role = localStorage.getItem("active_role");
    if (role !== "organization" && role !== "operations" && role !== "admin") {
      throw redirect({ to: "/" });
    }
  },
  component: () => <Outlet />,
});

const porg = () => organizationLayoutRoute;
const organizationRoutes = [
  createRoute({
    getParentRoute: porg,
    path: "/nebula",
    component: NebulaHome,
  }),
  createRoute({
    getParentRoute: porg,
    path: "/forms",
    component: FormsHubPage,
  }),
  createRoute({
    getParentRoute: porg,
    path: "/",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role") as Role | null;
      const orgRole =
        role === "organization"
          ? (localStorage.getItem("active_org_role") as OrgSandboxRole | null)
          : null;
      throw redirect({ to: orgRoleHomePath(orgRole) });
    },
  }),
  createRoute({ getParentRoute: porg, path: "/programs", component: OrganizationPrograms }),
  createRoute({
    getParentRoute: porg,
    path: "/programs/manage/$programId",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      const orgRole = localStorage.getItem("active_org_role");
      if (role === "organization" && (orgRole === "instructor" || orgRole === "judge")) {
        throw redirect({ to: "/organization/programs" });
      }
    },
    component: AdminProgramDetail,
  }),
  createRoute({ getParentRoute: porg, path: "/programs/$cohortId", component: AdminCohortDetail }),
  createRoute({ getParentRoute: porg, path: "/programs/$cohortId/sessions/$sessionId", component: AdminSessionDetail }),
  createRoute({ getParentRoute: porg, path: "/programs/$cohortId/judging", component: CompetitionJudging }),
  createRoute({ getParentRoute: porg, path: "/game-assignments/$assignmentId", component: SessionGameAssignmentDetail }),
  createRoute({ getParentRoute: porg, path: "/my-sessions", component: InstructorMySessions }),
  createRoute({
    getParentRoute: porg,
    path: "/checkin",
    beforeLoad: () => {
      throw redirect({ to: "/organization/programs" });
    },
  }),
  createRoute({ getParentRoute: porg, path: "/sessions/$sessionId", component: InstructorSessionDetail }),
  createRoute({ getParentRoute: porg, path: "/cohorts/$cohortId/readiness-quiz", component: CohortReadinessQuiz }),
  createRoute({ getParentRoute: porg, path: "/game-runs/$runId", component: GameLiveConsole }),
  createRoute({ getParentRoute: porg, path: "/judging", component: JudgeTeams }),
  createRoute({ getParentRoute: porg, path: "/judging/tournament", component: JudgeTournament }),
  createRoute({ getParentRoute: porg, path: "/judging/teams/$teamId", component: JudgeTeamDetail }),
  createRoute({ getParentRoute: porg, path: "/events", component: OrganizationEvents }),
  createRoute({
    getParentRoute: porg,
    path: "/team",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      const orgRole = localStorage.getItem("active_org_role");
      if (role === "organization" && orgRole === "coordinator") {
        throw redirect({ to: "/organization/programs" });
      }
    },
    component: OrganizationTeam,
  }),
  createRoute({ getParentRoute: porg, path: "/mentors", component: PublicDirectory }),
  createRoute({ getParentRoute: porg, path: "/mentors/$slug", component: PublicProfile }),
  createRoute({ getParentRoute: porg, path: "/profile", component: SharedProfile }),
];


// Judge surface (Competition domain, 2026-08-24) — a temporary, cohort-scoped
// account with zero ops access, same "own separate surface" treatment as
// /learn for students (see roleHome.ts). Nested under authLayoutRoute (not a
// standalone shell like /learn) since a judge otherwise uses the ordinary
// portal chrome (AppShell/Sidebar) — it just has one page and no other role
// may see it.
// Dev domain (2026-12): developer + admin only. /dev/backlog is the developer
// role's home and hosts the technical ticketing board + detail drawer.
const devLayoutRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/dev",
  beforeLoad: requireDevRole,
  component: Outlet,
});

const pdev = () => devLayoutRoute;

const devRoutes = [
  createRoute({
    getParentRoute: pdev,
    path: "/backlog",
    component: DevBacklog,
    validateSearch: (
      search: Record<string, unknown>,
    ): { ticket?: string } => ({
      ticket: typeof search.ticket === "string" ? search.ticket : undefined,
    }),
  }),
];

// Reporter landing for every role (notification deep links use ?ticket={id}).
const myTicketsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/my-tickets",
  component: MyTickets,
  validateSearch: (
    search: Record<string, unknown>,
  ): { ticket?: string } => ({
    ticket: typeof search.ticket === "string" ? search.ticket : undefined,
  }),
});

const portalDocsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/docs",
  component: PortalDocs,
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    slug?: string;
    create?: string;
    ticketId?: string;
    ticketNumber?: string;
  } => ({
    slug: typeof search.slug === "string" ? search.slug : undefined,
    create: typeof search.create === "string" ? search.create : undefined,
    ticketId: typeof search.ticketId === "string" ? search.ticketId : undefined,
    ticketNumber:
      typeof search.ticketNumber === "string" ? search.ticketNumber : undefined,
  }),
});

const judgeLayoutRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/judge",
  beforeLoad: () => {
    const role = localStorage.getItem("active_role");
    if (role !== "judge" && role !== "admin") {
      throw redirect({ to: "/" });
    }
  },
  component: () => <Outlet />,
});

const pj = () => judgeLayoutRoute;
const judgeRoutes = [
  createRoute({ getParentRoute: pj, path: "/", component: JudgeTeams }),
  createRoute({ getParentRoute: pj, path: "/tournament", component: JudgeTournament }),
  createRoute({ getParentRoute: pj, path: "/teams/$teamId", component: JudgeTeamDetail }),
];

// LMS authoring (LM1-13) — own top-level layout, not nested under /operations
// or /instructors, since backend's require_lms_content allows both operations
// AND facilitator (plus admin) and those two roles land in different portal
// domains. One URL space, gated on activeRole directly.
//
// "instructor" was added 2026-08-17 for /lms-authoring/cohort-missions only;
// as of 2026-08-22 the Cohort Missions page was folded into the Programs
// page (/lms-authoring/curriculum), which is now role-aware end to end, so
// plain instructors have full (cohort-scoped) access across this whole URL
// space rather than just one page.
const lmsAuthoringLayoutRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/lms-authoring",
  beforeLoad: () => {
    const role = localStorage.getItem("active_role");
    if (!role || !["operations", "facilitator", "instructor", "admin", "lms_author", "organization"].includes(role)) {
      throw redirect({ to: "/" });
    }
  },
  component: () => <Outlet />,
});
const pla = () => lmsAuthoringLayoutRoute;
const lmsAuthoringRoutes = [
  createRoute({ getParentRoute: pla, path: "/courses", component: LmsCourses }),
  createRoute({
    getParentRoute: pla,
    path: "/student-navigation",
    beforeLoad: () => {
      const role = localStorage.getItem("active_role");
      if (role !== "operations" && role !== "admin") {
        throw redirect({ to: "/" });
      }
    },
    component: LmsStudentNavigation,
  }),
  createRoute({ getParentRoute: pla, path: "/books", component: LmsBooks }),
  createRoute({ getParentRoute: pla, path: "/books/$bookId", component: LmsBookDetail }),
  createRoute({ getParentRoute: pla, path: "/courses/$courseId", component: LmsCourseDetail }),
  createRoute({ getParentRoute: pla, path: "/modules/$moduleId", component: LmsModuleDetail }),
  createRoute({
    getParentRoute: pla,
    path: "/curriculum",
    component: LmsProgramAdmin,
    validateSearch: (s: Record<string, unknown>) => ({
      programId: typeof s.programId === "string" ? s.programId : undefined,
      cohortId: typeof s.cohortId === "string" ? s.cohortId : undefined,
      tab: typeof s.tab === "string" ? s.tab : undefined,
    }),
  }),
  createRoute({ getParentRoute: pla, path: "/learning-paths", component: LmsLearningPaths }),
  createRoute({ getParentRoute: pla, path: "/learning-paths/$pathId", component: LmsLearningPathDetail }),
  createRoute({ getParentRoute: pla, path: "/progress", component: LmsProgressGrid }),
  createRoute({ getParentRoute: pla, path: "/orbit", component: LmsOrbitAdmin }),
  createRoute({ getParentRoute: pla, path: "/missions", component: LmsMissions }),
  // Design v2 (7D-7). Its own section, not per-mission admin: the
  // component library has no mission_id and every design mission reads it.
  createRoute({ getParentRoute: pla, path: "/design-library", component: LmsDesignLibrary }),
  createRoute({ getParentRoute: pla, path: "/missions/$missionId", component: LmsMissionDetail }),
  createRoute({
    getParentRoute: pla, path: "/students", component: LmsStudents,
    // ?invite_code=FALL26 — the invite-codes page deep-links into a batch.
    validateSearch: (s: Record<string, unknown>) => ({
      invite_code: typeof s.invite_code === "string" ? s.invite_code : undefined,
    }),
  }),
  createRoute({
    getParentRoute: pla,
    path: "/students/$userId",
    component: LmsStudentDetail,
    validateSearch: (s: Record<string, unknown>) => ({
      from: typeof s.from === "string" ? s.from : undefined,
    }),
  }),
  createRoute({ getParentRoute: pla, path: "/invite-codes", component: LmsInviteCodes }),
  createRoute({ getParentRoute: pla, path: "/games", component: LmsGames }),
  createRoute({ getParentRoute: pla, path: "/games/$gameId", component: LmsGameDetail }),
  createRoute({ getParentRoute: pla, path: "/quiz-bank", component: LmsCohortQuizAdmin }),
];

// Apply routes — all use shared ApplyFlow (instructor uses InstructorApply for its own pipeline)
const applyAmbassadorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apply/ambassador",
  component: () => <ApplyFlow role="ambassador" />,
});
const applyAmbassadorCodeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apply/ambassador/$code",
  component: () => {
    const { code } = applyAmbassadorCodeRoute.useParams()
    return <ApplyFlow role="ambassador" prefillCode={code} />
  },
});
const applyInternRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apply/intern",
  component: () => <ApplyFlow role="intern" />,
});
const applyInternCodeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apply/intern/$code",
  component: () => {
    const { code } = applyInternCodeRoute.useParams()
    return <ApplyFlow role="intern" prefillCode={code} />
  },
});
const applyTeacherRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apply/teacher",
  component: () => <ApplyFlow role="teacher" />,
});
const applyTeacherCodeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apply/teacher/$code",
  component: () => {
    const { code } = applyTeacherCodeRoute.useParams()
    return <ApplyFlow role="teacher" prefillCode={code} />
  },
});
const applyFacilitatorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apply/facilitator",
  component: () => <ApplyFlow role="facilitator" />,
});
const applyFacilitatorCodeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apply/facilitator/$code",
  component: () => {
    const { code } = applyFacilitatorCodeRoute.useParams()
    return <ApplyFlow role="facilitator" prefillCode={code} />
  },
});

const applyInstructorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apply/instructor",
  component: InstructorApply,
});
const applyInstructorWithCodeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apply/instructor/$code",
  component: InstructorApply,
});

const applyMentorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apply/mentor",
  component: MentorApply,
});

const applyBdPartnerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apply/bd-partner",
  component: () => <ApplyFlow role="bd_partner" />,
});
const applyBdPartnerCodeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apply/bd-partner/$code",
  component: () => {
    const { code } = applyBdPartnerCodeRoute.useParams();
    return <ApplyFlow role="bd_partner" prefillCode={code} />;
  },
});

// ── Learn layout (LMS D1) — sibling of authLayoutRoute, not a child ─────────
// Students are a separate surface: own beforeLoad, own shell, no portal chrome.
// `/learn/login` and `/learn/signup` are NOT children of this route — they sit
// on rootRoute so the shell (and its auth check) never wraps them, the same way
// `loginRoute` sits outside `authLayoutRoute`.
const learnLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/learn",
  // No redirect at the layout level — bare /learn is a public landing page.
  // Individual student routes guard themselves instead (see below).
  component: LearnShell,
});

const learnLoginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/learn/login",
  component: LearnLogin,
});

const learnSignupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/learn/signup",
  component: LearnSignup,
});

const learnInviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/learn/invite/$code",
  component: LearnInviteLink,
});

const learnSetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/learn/set-password",
  component: LearnSetPassword,
});

// LMS side of forgotPasswordRoute above — same component, mounted at the
// /learn path so ForgotPassword's own login-path detection sends students
// back to /learn/login instead of the portal one.
const learnForgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/learn/forgot-password",
  component: ForgotPassword,
});

// A program student's real "home" is their latest program board, not this
// dashboard — redirects on every fresh visit to bare `/learn` (typed URL,
// refresh, a bookmark), same target resolveLearnLanding already computes
// for the post-login/signup landing. Reuses that helper rather than
// re-deriving "does this student have a program" here. Deliberately does
// NOT cover the sidebar/tab-bar Home link — that points at `learnHomeRoute`
// below instead, precisely so clicking Home always shows the general
// dashboard rather than bouncing a program student back to their board.
const learnLandingRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/",
  component: LearnLanding,
  beforeLoad: async () => {
    // Logged-out visitors stay on the public landing — resolving needs an
    // authed checklists call, and firing it without a token would 401 and
    // bounce to /learn/login via the api client's interceptor.
    if (!tokens.access) return;
    const target = await resolveLearnLanding();
    if (target !== "/learn") throw redirect({ to: target });
  },
});

// The Home icon's actual target (LearnSidebar.tsx/LearnMobileTabBar.tsx) —
// same `LearnLanding` component as bare `/learn`, but with no redirect, so
// clicking Home is a reliable way back to the general dashboard regardless
// of whether the student has a program.
const learnHomeRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/home",
  component: LearnLanding,
});

const learnCatalogRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/catalog",
  component: LearnCatalog,
});

const learnMyCoursesRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/my-courses",
  beforeLoad: () => {
    if (!tokens.access) {
      throw redirect({ to: "/learn/login" });
    }
  },
  component: LearnMyCourses,
});

// `?program=` (2026-09) — carries the originating checklist's assignment id
// through from a Roadmap board course tile so LearnCourse/LearnPlayer can
// offer a "back to your program" nudge on completion. Absent for anyone who
// got here any other way (catalog, My Learning, …).
const learnCourseRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/courses/$courseId",
  component: LearnCourse,
  validateSearch: (search: Record<string, unknown>): { program?: string } => ({
    program: typeof search.program === "string" ? search.program : undefined,
  }),
});

// Redesign 1h: one route for the whole course, sidebar swaps the content pane
// (no route change per item) — replaces the old per-module route below.
const learnPlayerRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/courses/$courseId/learn",
  component: LearnPlayer,
  validateSearch: (
    search: Record<string, unknown>,
  ): { program?: string; item?: string; preview?: string; outline?: string } => ({
    program: typeof search.program === "string" ? search.program : undefined,
    item: typeof search.item === "string" ? search.item : undefined,
    preview: typeof search.preview === "string" ? search.preview : undefined,
    outline: typeof search.outline === "string" ? search.outline : undefined,
  }),
});

// Stage S (Stripe Checkout, August Build Brief Branch 4) — the redirect
// target success_url points at. Never trusts the redirect alone; the page
// itself calls the server-side fulfil confirmation.
const learnCheckoutSuccessRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/checkout/success",
  validateSearch: (search: Record<string, unknown>): { session_id?: string } => ({
    session_id: typeof search.session_id === "string" ? search.session_id : undefined,
  }),
  component: LearnCheckoutSuccess,
});

// Learning paths (self-paced ordered course sequences, 2026-08-08, design 4a).
const learnPathsRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/paths",
  component: LearnPaths,
});

const learnPathRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/paths/$pathId",
  component: LearnPath,
});

// LMS Program checklist (2026-08-21 redesign) — /learn/checklists, kept well
// clear of /learn/programs/$cohortId (LearnProgram.tsx, the public catalog's
// unrelated program detail/registration page).
const learnChecklistsRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/checklists",
  beforeLoad: () => {
    if (!tokens.access) {
      throw redirect({ to: "/learn/login" });
    }
  },
  component: LearnChecklists,
});

// Roadmap board (2026-09) — replaces the old flat LearnChecklist.tsx
// outright with a gated visual roadmap. See pages/learn/board/RoadmapBoard.tsx.
const learnChecklistRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/checklists/$assignmentId",
  beforeLoad: () => {
    if (!tokens.access) {
      throw redirect({ to: "/learn/login" });
    }
  },
  component: RoadmapBoard,
});

// Cohort knowledge quiz (2026-09) — a `quiz` checklist item's task-drawer
// nav target. Keyed on both ids (not just item_id) since the student-facing
// start/submit/result endpoints are scoped under the assignment, same as
// every other checklist item action.
const learnCohortQuizRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/checklists/$assignmentId/quiz/$itemId",
  component: CohortQuizPage,
});

// Interactive Card Hint Station (2026-11) — progressive assistance for onsite challenges
const learnHintStationRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/checklists/$assignmentId/hints",
  beforeLoad: () => {
    if (!tokens.access) {
      throw redirect({ to: "/learn/login" });
    }
  },
  component: HintStationPage,
});

// Student profile (design 2a/2b, 2026-08-08).
const learnProfileRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/profile",
  beforeLoad: () => {
    if (!tokens.access) {
      throw redirect({ to: "/learn/login" });
    }
  },
  component: LearnProfile,
});

// Upcoming-program detail page (2026-08-08) — replaces UpcomingProgramRow's
// inline expand with a real page (full details, location + map, full
// registration form).
// Missions (Phase 2 Stage 5) — standalone challenges, sibling of the course
// catalog rather than nested under it (own table, own attempt flow).
const learnMissionsRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/missions",
  component: MissionCatalog,
});

const learnMissionRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/missions/$missionId",
  component: MissionPage,
});

// The design-mission wizard (P7-5) — a distinct nine-step surface, not the
// generic attempt-flow page above (a design is iterative, saved freely
// across many steps; a submission/quiz attempt is a single act). Keyed on
// attempt_id, not mission_id: /missions/design/$attemptId.
// `?phase=` (2026-09) — the Roadmap board's Madar tiles deep-link straight
// into one wizard tab (e.g. a "ConOps" tile opens ?phase=conops) instead of
// always landing on Setup. See DesignMissionPage.tsx's own seed/write-back.
// `?program=` (2026-09) joins `?phase=` here the same way it does on the
// course routes above — DesignMissionPage.tsx's own docblock covers why it
// has to be captured once at mount rather than read reactively.
const learnDesignMissionRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/missions/design/$attemptId",
  component: DesignMissionPage,
  validateSearch: (search: Record<string, unknown>): { phase?: string; program?: string } => ({
    phase: typeof search.phase === "string" ? search.phase : undefined,
    program: typeof search.program === "string" ? search.program : undefined,
  }),
});

const learnDroneMissionRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/missions/drone/$attemptId",
  component: DroneMissionPage,
  validateSearch: (search: Record<string, unknown>): { step?: string; program?: string } => ({
    step: typeof search.step === "string" ? search.step : undefined,
    program: typeof search.program === "string" ? search.program : undefined,
  }),
});

const learnRocketLabMissionRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/missions/rocketlab/$attemptId",
  component: RocketLabMissionPage,
  validateSearch: (search: Record<string, unknown>): { step?: string; program?: string } => ({
    step: typeof search.step === "string" ? search.step : undefined,
    program: typeof search.program === "string" ? search.program : undefined,
  }),
});

// The operate-mission console (Stage 7B-4) — same reasoning as design
// above: a bounded live session, not a single quiz/submission-shaped
// attempt form. Keyed on attempt_id.
const learnOperateMissionRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/missions/operate/$attemptId",
  component: OperateMissionPage,
});

// Pre-design briefing (Design v2, 7D-4) — same split as the operate
// briefing below: keyed on mission_id, read before an attempt exists, so
// reading the flight rules never costs a retry.
const learnDesignBriefingRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/missions/design/brief/$missionId",
  component: DesignBriefingPage,
  validateSearch: (search: Record<string, unknown>): { variant?: string; team?: string } => ({
    variant: typeof search.variant === "string" ? search.variant : undefined,
    team: typeof search.team === "string" ? search.team : undefined,
  }),
});

// Pre-flight briefing (Operate v2, Stage 7C-7). Keyed on mission_id, not
// attempt_id, because it is deliberately read *before* an attempt exists —
// a student can re-read the flight rules as often as they like without
// spending a retry. `?variant=` and `?team=` carry the choices made on the
// mission page through to the "Begin flight" call that finally creates one.
const learnOperateBriefingRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/missions/operate/brief/$missionId",
  component: OperateBriefingPage,
  validateSearch: (search: Record<string, unknown>): { variant?: string; team?: string } => ({
    variant: typeof search.variant === "string" ? search.variant : undefined,
    team: typeof search.team === "string" ? search.team : undefined,
  }),
});

// Ground Station (2026-09-14 rework) — now a real mission (solo or team,
// no scoring), same "own route, keyed on the attempt" shape as Operate.
// Reachable only by starting the mission from the catalog — no bare
// /learn/ground-station route anymore, since a rig belongs to one attempt.
const learnGroundStationAttemptRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/missions/ground-station/$attemptId",
  component: GroundStationAttemptPage,
});

const learnProgramRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/programs/$cohortId",
  component: LearnProgram,
});

// Leaderboard (P2-4, linked into the frontend in Live Games Phase 2C 8-2).
const learnLeaderboardRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/leaderboard",
  component: LearnLeaderboard,
});

const learnOrbitRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/orbit",
  beforeLoad: () => {
    if (!tokens.access) {
      throw redirect({ to: "/learn/login" });
    }
  },
  component: LearnOrbit,
});

// Live Quiz (Live Games Phase 2C, 8-8, D5) — own top-level surface.
const learnGamesRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/games",
  component: LearnGames,
});

const learnDroneSoccerRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/drone-soccer",
  component: LearnDroneSoccer,
  validateSearch: (search: Record<string, unknown>): { cohort?: string; program?: string; itemId?: string } => ({
    cohort: typeof search.cohort === "string" && search.cohort ? search.cohort : undefined,
    program: typeof search.program === "string" && search.program ? search.program : undefined,
    itemId: typeof search.itemId === "string" && search.itemId ? search.itemId : undefined,
  }),
});

const learnGamePlayRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/games/$runId",
  component: GamePlay,
});

const learnArcadeRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/arcade",
  component: LearnArcade,
});

const learnArcadeGameRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/arcade/$gameKey",
  component: LearnArcadeGame,
  validateSearch: (search: Record<string, unknown>): { mode?: "explorer" | "engineer"; program?: string; itemId?: string } => ({
    mode: search.mode === "engineer" ? "engineer" : search.mode === "explorer" ? "explorer" : undefined,
    program: typeof search.program === "string" ? search.program : undefined,
    itemId: typeof search.itemId === "string" ? search.itemId : undefined,
  }),
});

const learnBooksRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/books",
  component: LearnBooks,
});

const learnBookDetailRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/books/$bookId",
  component: LearnBookDetail,
});

const learnBookReaderRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/books/$bookId/read",
  component: LearnBookReader,
  validateSearch: (
    search: Record<string, unknown>,
  ): { profile?: string; chapter?: string; spread?: string; program?: string; itemId?: string } => ({
    profile: typeof search.profile === "string" ? search.profile : undefined,
    chapter: typeof search.chapter === "string" ? search.chapter : undefined,
    spread: typeof search.spread === "string" ? search.spread : undefined,
    program: typeof search.program === "string" ? search.program : undefined,
    itemId: typeof search.itemId === "string" ? search.itemId : undefined,
  }),
});

const learnNebulaDeckRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/decks/$deckId",
  component: () => <NebulaPresenter mode="student" />,
});

const nebulaHomeRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/nebula",
  beforeLoad: () => {
    if (!tokens.access) throw redirect({ to: "/login" });
  },
  component: NebulaHome,
});

const nebulaEditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/nebula/$deckId/edit",
  beforeLoad: () => {
    if (!tokens.access) throw redirect({ to: "/login" });
  },
  component: NebulaEditor,
});

const nebulaPresentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/nebula/$deckId/present",
  beforeLoad: () => {
    if (!tokens.access) throw redirect({ to: "/login" });
  },
  component: () => <NebulaPresenter mode="team" />,
});

const nebulaPublicViewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/nebula/view/$publicToken",
  component: () => <NebulaPresenter mode="public" />,
});

const nebulaVoteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/nebula/vote/$joinCode",
  component: NebulaVotePage,
});

const nebulaSimEmbedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/nebula/sim/$provider/$simKey",
  component: NebulaSimEmbed,
});

const formsHomeRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/forms",
  beforeLoad: () => {
    if (!tokens.access) throw redirect({ to: "/login" });
  },
  component: FormsHubPage,
});

const formsStudioRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "/forms/$formId/edit",
  beforeLoad: () => {
    if (!tokens.access) throw redirect({ to: "/login" });
  },
  component: () => {
    const { formId } = formsStudioRoute.useParams();
    return <FormStudioPage formId={formId} />;
  },
});

const publicFormRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/f/$slug",
  component: () => {
    const { slug } = publicFormRoute.useParams();
    return <PublicFormPage slug={slug} />;
  },
});

const publicFormArRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/f/$slug/ar",
  component: () => {
    const { slug } = publicFormArRoute.useParams();
    return <PublicFormPage slug={slug} forcedLang="ar" />;
  },
});

const publicFormEnRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/f/$slug/en",
  component: () => {
    const { slug } = publicFormEnRoute.useParams();
    return <PublicFormPage slug={slug} forcedLang="en" />;
  },
});

const learnRocketLabRoute = createRoute({
  getParentRoute: () => learnLayoutRoute,
  path: "/rocket-lab",
  component: LearnRocketLab,
  validateSearch: (search: Record<string, unknown>): { program?: string; itemId?: string; mod?: string; pathway?: string } => ({
    program: typeof search.program === "string" ? search.program : undefined,
    itemId: typeof search.itemId === "string" ? search.itemId : undefined,
    mod: typeof search.mod === "string" ? search.mod : undefined,
    pathway: typeof search.pathway === "string" ? search.pathway : undefined,
  }),
});

const routeTree = rootRoute.addChildren([
  ticketRoute,
  kitScanRoute,
  nebulaPublicViewRoute,
  nebulaVoteRoute,
  nebulaSimEmbedRoute,
  nebulaEditRoute,
  nebulaPresentRoute,
  publicFormRoute,
  publicFormArRoute,
  publicFormEnRoute,
  loginRoute,
  organizationSignupRoute,
  setPasswordRoute,
  forgotPasswordRoute,
  learnLoginRoute,
  learnSignupRoute,
  learnInviteRoute,
  learnSetPasswordRoute,
  learnForgotPasswordRoute,
  learnLayoutRoute.addChildren([
    learnLandingRoute, learnHomeRoute, learnCatalogRoute, learnMyCoursesRoute, learnCourseRoute, learnPlayerRoute,
    learnCheckoutSuccessRoute,
    learnPathsRoute, learnPathRoute, learnChecklistsRoute, learnChecklistRoute, learnCohortQuizRoute, learnHintStationRoute,
    learnProfileRoute, learnProgramRoute, learnLeaderboardRoute, learnOrbitRoute,
    learnGamesRoute, learnGamePlayRoute, learnDroneSoccerRoute,
    learnArcadeRoute, learnArcadeGameRoute,
    learnRocketLabRoute,
    learnBooksRoute, learnBookDetailRoute, learnBookReaderRoute, learnNebulaDeckRoute,
    learnMissionsRoute, learnDesignBriefingRoute, learnDesignMissionRoute, learnDroneMissionRoute, learnRocketLabMissionRoute, learnOperateBriefingRoute,
    learnOperateMissionRoute, learnMissionRoute, learnGroundStationAttemptRoute,
  ]),
  applyAmbassadorRoute,
  applyAmbassadorCodeRoute,
  applyInternRoute,
  applyInternCodeRoute,
  applyTeacherRoute,
  applyTeacherCodeRoute,
  applyFacilitatorRoute,
  applyFacilitatorCodeRoute,
  applyInstructorRoute,
  applyInstructorWithCodeRoute,
  applyMentorRoute,
  applyBdPartnerRoute,
  applyBdPartnerCodeRoute,
  authLayoutRoute.addChildren([
    indexRoute,
    nebulaHomeRoute,
    formsHomeRoute,
    formsStudioRoute,
    documentsRoute,
    articlesRoute,
    mentorProfileRoute,
    profileRedirectRoute,
    mentorSettingsRoute,
    mentorAvailabilityRoute,
    mentorSessionsRoute,
    mentorsDirectoryRoute,
    mentorDetailRoute,
    myTicketsRoute,
    portalDocsRoute,
    devLayoutRoute.addChildren(devRoutes),
    adminHubRoute,
    adminUsersRoute,
    adminDocumentsRoute,
    adminApplicationsRoute,
    adminRoleRequestsRoute,
    adminBirthdaysRoute,
    adminAnnouncementsRoute,
    adminSettingsRoute,
    adminProgramsRoute,
    adminCohortsRoute,
    adminContactsRoute,
    adminMergeReviewsRoute,
    adminCheckInRoute,
    sessionsCalendarRoute,
    adminProfileRoute,
    operationsLayoutRoute.addChildren(operationsRoutes),
    bdLayoutRoute.addChildren(bdRoutes),
    organizationLayoutRoute.addChildren(organizationRoutes),
    judgeLayoutRoute.addChildren(judgeRoutes),
    lmsAuthoringLayoutRoute.addChildren(lmsAuthoringRoutes),
    internsLayoutRoute.addChildren(internsRoutes),
    ambassadorsLayoutRoute.addChildren(ambassadorsRoutes),
    instructorsLayoutRoute.addChildren(instructorsRoutes),
    partnersLayoutRoute.addChildren(partnersRoutes),
  ]),
]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
