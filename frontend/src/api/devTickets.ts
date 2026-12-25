import { api } from "./client";
import type { PaginatedResponse } from "@/types/pagination";
import type {
  DevBoard,
  DevBoardFilters,
  DevAdminTracker,
  DevComment,
  DevPickerUser,
  DevPulse,
  DevReadReceipt,
  DevStickyNote,
  DevTicketCard,
  DevTicketCreatePayload,
  DevTicketDetail,
  DevTicketUpdatePayload,
  DevTicketWorkflowPayload,
  DevUnreadSummary,
  DevUploadResult,
  ReviewDecision,
  StickyNoteColor,
} from "@/types/devTickets";

/** Technical ticketing API (`/dev-tickets`). */

function compactParams(obj: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined && value !== null && value !== "") out[key] = value;
  }
  return out;
}

export const getDevUnreadSummaryApi = () =>
  api.get<DevUnreadSummary>("/dev-tickets/unread-summary").then((r) => r.data);

export const getMyDevTicketsApi = (
  params: { status?: string; q?: string; scope?: "mine" | "general" } = {},
) =>
  api
    .get<DevTicketCard[]>("/dev-tickets/mine", { params: compactParams(params) })
    .then((r) => r.data);

export const createDevTicketApi = (payload: DevTicketCreatePayload) =>
  api.post<DevTicketDetail>("/dev-tickets", payload).then((r) => r.data);

export const getDevBoardApi = (
  filters: DevBoardFilters & { column_limit?: number } = {},
) =>
  api
    .get<DevBoard>("/dev-tickets/board", { params: compactParams(filters) })
    .then((r) => r.data);

export const getDevTicketsPagedApi = (
  params: DevBoardFilters & { page?: number; page_size?: number } = {},
) =>
  api
    .get<PaginatedResponse<DevTicketCard>>("/dev-tickets/paged", {
      params: compactParams(params),
    })
    .then((r) => r.data);

export const getDevPulseApi = (developerId?: string) =>
  api
    .get<DevPulse>("/dev-tickets/pulse", {
      params: compactParams({ developer_id: developerId }),
    })
    .then((r) => r.data);

export const getDevAdminTrackerApi = (limit = 20) =>
  api
    .get<DevAdminTracker>("/dev-tickets/admin-tracker", { params: { limit } })
    .then((r) => r.data);

export const getDevTicketApi = (id: string) =>
  api.get<DevTicketDetail>(`/dev-tickets/${id}`).then((r) => r.data);

export const updateDevTicketApi = (id: string, payload: DevTicketUpdatePayload) =>
  api.patch<DevTicketDetail>(`/dev-tickets/${id}`, payload).then((r) => r.data);

export const applyDevTicketWorkflowActionApi = (
  id: string,
  payload: DevTicketWorkflowPayload,
) =>
  api
    .post<DevTicketDetail>(`/dev-tickets/${id}/workflow`, payload)
    .then((r) => r.data);

export const requestDevTicketClarificationApi = (id: string, body: string) =>
  api
    .post<DevComment>(`/dev-tickets/${id}/clarification`, { body })
    .then((r) => r.data);

export const deleteDevTicketApi = (id: string) =>
  api.delete(`/dev-tickets/${id}`).then((r) => r.data);

export const requestDevTicketReviewApi = (id: string) =>
  api.post<DevTicketDetail>(`/dev-tickets/${id}/request-review`).then((r) => r.data);

export const reviewDevTicketApi = (
  id: string,
  payload: { decision: ReviewDecision; feedback_note: string },
) =>
  api.post<DevTicketDetail>(`/dev-tickets/${id}/review`, payload).then((r) => r.data);

export const markDevTicketReadApi = (id: string) =>
  api.post(`/dev-tickets/${id}/read`).then((r) => r.data);

export const getDevTicketReadsApi = (id: string) =>
  api
    .get<{ ticket_id: string; reads: DevReadReceipt[] }>(`/dev-tickets/${id}/reads`)
    .then((r) => r.data);

export const addDevTicketCommentApi = (
  id: string,
  payload: {
    body: string;
    is_internal: boolean;
    parent_comment_id?: string | null;
  },
) =>
  api.post<DevComment>(`/dev-tickets/${id}/comments`, payload).then((r) => r.data);

export const uploadDevTicketAttachmentApi = (
  id: string,
  file: File,
  commentId?: string | null,
  label?: string | null,
  isResolution = false,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
) => {
  const form = new FormData();
  form.append("file", file);
  if (commentId) form.append("comment_id", commentId);
  if (label?.trim()) form.append("label", label.trim());
  if (isResolution) form.append("is_resolution", "true");
  return api
    .post<DevUploadResult>(`/dev-tickets/${id}/attachments`, form, {
      signal,
      onUploadProgress: onProgress
        ? (event) => {
            const total = event.total ?? file.size;
            if (total > 0) {
              onProgress(Math.min(100, Math.round((event.loaded * 100) / total)));
            }
          }
        : undefined,
    })
    .then((r) => r.data);
};

export async function downloadDevAttachmentApi(
  ticketId: string,
  attachmentId: string,
  fileName: string,
): Promise<void> {
  const res = await api.get(
    `/dev-tickets/${ticketId}/attachments/${attachmentId}/download`,
    { responseType: "blob" },
  );
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function fetchDevAttachmentBlobUrlApi(
  ticketId: string,
  attachmentId: string,
): Promise<string> {
  const res = await api.get(
    `/dev-tickets/${ticketId}/attachments/${attachmentId}/download`,
    { params: { inline: true }, responseType: "blob" },
  );
  return URL.createObjectURL(res.data as Blob);
}

export const getDevTimeCategoriesApi = () =>
  api.get<string[]>("/dev-tickets/time-categories").then((r) => r.data);

export const getDevTicketLabelsApi = () =>
  api.get<string[]>("/dev-tickets/labels").then((r) => r.data);

export const getDevStickyNotesApi = () =>
  api.get<DevStickyNote[]>("/dev-tickets/sticky-notes").then((r) => r.data);

export const createDevStickyNoteApi = (payload: {
  body?: string;
  color?: StickyNoteColor;
}) => api.post<DevStickyNote>("/dev-tickets/sticky-notes", payload).then((r) => r.data);

export const updateDevStickyNoteApi = (
  id: string,
  payload: { body?: string; color?: StickyNoteColor },
) =>
  api
    .patch<DevStickyNote>(`/dev-tickets/sticky-notes/${id}`, payload)
    .then((r) => r.data);

export const deleteDevStickyNoteApi = (id: string) =>
  api.delete(`/dev-tickets/sticky-notes/${id}`).then((r) => r.data);

export const replaceDevTicketTimeEntriesApi = (
  ticketId: string,
  entries: { category_label: string; minutes: number }[],
) =>
  api
    .put<DevTicketDetail>(`/dev-tickets/${ticketId}/time-entries`, { entries })
    .then((r) => r.data);

export const deleteDevTicketAttachmentApi = (
  ticketId: string,
  attachmentId: string,
) => api.delete(`/dev-tickets/${ticketId}/attachments/${attachmentId}`).then((r) => r.data);

export const updateDevTicketAttachmentLabelApi = (
  ticketId: string,
  attachmentId: string,
  label: string | null,
) =>
  api
    .patch(`/dev-tickets/${ticketId}/attachments/${attachmentId}/label`, { label })
    .then((r) => r.data);

export const reorderDevQueueApi = (ticketIds: string[]) =>
  api.post("/dev-tickets/queue/reorder", { ticket_ids: ticketIds }).then((r) => r.data);

export const getDevDevelopersApi = () =>
  api.get<DevPickerUser[]>("/dev-tickets/developers").then((r) => r.data);

export const getDevReviewersApi = () =>
  api.get<DevPickerUser[]>("/dev-tickets/reviewers").then((r) => r.data);
