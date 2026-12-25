import {
  Briefcase,
  BookOpen,
  ClipboardCheck,
  Gamepad2,
  GitMerge,
  GraduationCap,
  Home,
  Orbit,
  Rocket,
  Search,
  Target,
  Trophy,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import type { StudentNavigationItem } from "@/lib/studentNavigation";

export type LearnNavActive = StudentNavigationItem;

export const NAV_ITEMS: {
  key: LearnNavActive;
  label: string;
  to?: string;
  icon: LucideIcon;
  action?: "apply-internship";
}[] = [
  { key: "home", label: "Home", to: "/learn/home", icon: Home },
  { key: "my-courses", label: "My Learning", to: "/learn/my-courses", icon: GraduationCap },
  { key: "orbit", label: "Orbit", to: "/learn/orbit", icon: Orbit },
  { key: "books", label: "Books", to: "/learn/books", icon: BookOpen },
  { key: "checklists", label: "Programs", to: "/learn/checklists", icon: ClipboardCheck },
  { key: "missions", label: "Missions", to: "/learn/missions", icon: Target },
  { key: "games", label: "Live Quiz", to: "/learn/games", icon: Gamepad2 },
  { key: "drone-soccer", label: "Drone Soccer", to: "/learn/drone-soccer", icon: Target },
  { key: "arcade", label: "Arcade", to: "/learn/arcade", icon: Gamepad2 },
  { key: "rocket-lab", label: "RocketLab", to: "/learn/rocket-lab", icon: Rocket },
  { key: "leaderboard", label: "Leaderboard", to: "/learn/leaderboard", icon: Trophy },
  { key: "catalog", label: "Catalog", to: "/learn/catalog", icon: Search },
  { key: "paths", label: "Learning Paths", to: "/learn/paths", icon: GitMerge },
  { key: "internship-apply", label: "Apply for internship", icon: Briefcase, action: "apply-internship" },
  { key: "profile", label: "Profile", to: "/learn/profile", icon: UserRound },
];
