import type { FormRecord } from "../schema/types";

export type FormAvailabilityKey =
  | "open"
  | "scheduled"
  | "closed"
  | "limit_reached"
  | "unpublished";

export interface FormAvailabilityInfo {
  key: FormAvailabilityKey;
  label: string;
  description: string;
}

const DATE_TIME_FMT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function parseScheduleDate(value: unknown): Date | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const dt = new Date(value);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function formatScheduleDateTime(date: Date): string {
  return DATE_TIME_FMT.format(date);
}

export function computeFormAvailability(
  form: Pick<FormRecord, "published_version_id" | "settings" | "submission_count">,
  nowMs: number = Date.now()
): FormAvailabilityInfo {
  if (!form.published_version_id) {
    return {
      key: "unpublished",
      label: "Not published",
      description: "Publish the form to make it available publicly.",
    };
  }

  const settings = form.settings ?? {};
  const openAt = parseScheduleDate(settings.open_at);
  const closeAt = parseScheduleDate(settings.close_at);

  if (openAt && nowMs < openAt.getTime()) {
    return {
      key: "scheduled",
      label: "Scheduled",
      description: closeAt
        ? `Opens ${formatScheduleDateTime(openAt)} · Closes ${formatScheduleDateTime(closeAt)}`
        : `Opens ${formatScheduleDateTime(openAt)}`,
    };
  }

  if (closeAt && nowMs > closeAt.getTime()) {
    return {
      key: "closed",
      label: "Closed",
      description: `The schedule ended ${formatScheduleDateTime(closeAt)}. The form is no longer accepting responses.`,
    };
  }

  const maxSubs =
    settings.max_submissions !== null && settings.max_submissions !== undefined
      ? Number(settings.max_submissions)
      : null;
  const submissionCount = Number(form.submission_count ?? 0);
  if (maxSubs !== null && maxSubs > 0 && submissionCount >= maxSubs) {
    return {
      key: "limit_reached",
      label: "Response limit reached",
      description: `${submissionCount} of ${maxSubs} responses received. The form is no longer accepting responses.`,
    };
  }

  if (closeAt) {
    return {
      key: "open",
      label: "Open",
      description: `Accepting responses until ${formatScheduleDateTime(closeAt)}.`,
    };
  }

  if (openAt) {
    return {
      key: "open",
      label: "Open",
      description: `Accepting responses since ${formatScheduleDateTime(openAt)}.`,
    };
  }

  return {
    key: "open",
    label: "Open",
    description: "Accepting responses. No schedule limits set.",
  };
}
