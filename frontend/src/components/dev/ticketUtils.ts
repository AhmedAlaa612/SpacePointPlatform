import type { TicketPriority, TicketStatus } from "@/types/devTickets";

export function ticketErrorDetail(error: unknown, fallback: string): string {
  const err = error as { response?: { data?: { detail?: unknown } } } | null;
  const detail = err?.response?.data?.detail;
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0] as { msg?: string };
    if (first?.msg) return first.msg;
  }
  return fallback;
}

export function formatTicketDate(value: string | null | undefined): string {
  if (!value) return "";
  const iso = value.length === 10 ? `${value}T00:00:00` : value;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function formatTicketDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })} ${d.toLocaleTimeString(
    undefined,
    { hour: "numeric", minute: "2-digit" },
  )}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function formatDurationMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "0m";
  const h = minutes / 60;
  if (minutes >= 60) {
    return Number.isInteger(h) ? `${h}h` : `${h.toFixed(1)}h`;
  }
  return `${Math.round(minutes)}m`;
}

export function isImageMime(contentType: string): boolean {
  return (contentType || "").toLowerCase().startsWith("image/");
}

export function isVideoMime(contentType: string): boolean {
  return (contentType || "").toLowerCase().startsWith("video/");
}

export function isPdfMime(contentType: string): boolean {
  return (contentType || "").toLowerCase() === "application/pdf";
}

export function isPreviewableMime(contentType: string): boolean {
  return isImageMime(contentType) || isVideoMime(contentType) || isPdfMime(contentType);
}

/** Status pill classes — DS allows rose/green for status only; everything else uses tokens. */
export const STATUS_PILL_CLASS: Record<TicketStatus, string> = {
  submitted: "border-border text-muted-foreground",
  queue: "border-primary/50 text-primary",
  under_dev: "border-primary text-primary",
  under_review: "border-affair text-affair dark:border-primary dark:text-primary",
  resolved: "border-green-600/60 text-green-700 dark:text-green-400",
};

/** Priority pill classes — strict SpacePoint palette (zero amber/yellow). */
export const PRIORITY_PILL_CLASS: Record<TicketPriority, string> = {
  urgent: "border-rose-500 text-rose-600 dark:text-rose-400",
  high: "border-affair text-affair dark:border-primary dark:text-primary",
  medium: "border-border text-foreground",
  low: "border-border text-muted-foreground",
};

/** Neutral off-white pill for saved dev-stage labels (Research, Design, Implementation, Testing, Documentation). */
export const LABEL_PILL_CLASS =
  "rounded-[10px] border border-[#D6D2CC] bg-[#F4F2EE] px-2 py-0.5 text-[11px] font-medium text-[#231134] dark:border-white/20 dark:bg-white/10 dark:text-[#F5F3F7]";

export function roleLabel(role: string): string {
  const map: Record<string, string> = {
    admin: "Admin",
    operations: "Operations",
    developer: "Developer",
    instructor: "Instructor",
    facilitator: "Facilitator",
    intern: "Intern",
    leader: "Team Leader",
    ambassador: "Ambassador",
    teacher: "Teacher",
    student: "Student",
    applicant: "Applicant",
    organization: "Organization",
    mentor: "Mentor",
    coo: "COO",
    storekeeper: "Storekeeper",
    judge: "Judge",
    lms_author: "LMS Author",
    bd_partner: "BD Partner",
    bd_applicant: "BD Applicant",
  };
  return map[role] ?? role;
}
