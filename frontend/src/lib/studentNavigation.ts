export const STUDENT_NAVIGATION_ITEMS = [
  "home",
  "catalog",
  "books",
  "missions",
  "paths",
  "checklists",
  "my-courses",
  "orbit",
  "games",
  "arcade",
  "rocket-lab",
  "drone-soccer",
  "leaderboard",
  "profile",
  "internship-apply",
] as const;

export type StudentNavigationItem = (typeof STUDENT_NAVIGATION_ITEMS)[number];

export interface StudentNavigationConfig {
  visible_items: StudentNavigationItem[];
  show_active_program_shortcut: boolean;
}

export const DEFAULT_STUDENT_NAVIGATION_CONFIG: StudentNavigationConfig = {
  visible_items: ["home", "my-courses", "orbit", "books", "checklists", "games", "drone-soccer", "leaderboard", "internship-apply"],
  show_active_program_shortcut: true,
};

export const STUDENT_NAVIGATION_QUERY_KEY = ["lms-student-navigation"] as const;
