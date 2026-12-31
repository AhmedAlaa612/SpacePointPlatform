import { api } from "@/api/client";
import type { PaginatedResponse } from "@/types/pagination";
import type { CcMode, CcRecipient } from "@/types/sessions";
import type { Role } from "@/types/shared";

export type AnnouncementStatus = "draft" | "sending" | "sent" | "partial_failed";
export type EmailTheme = "dark" | "light";
export type CalloutTone = "purple" | "green" | "rose";

export interface ParagraphBlock {
  id: string;
  type: "paragraph";
  text: string;
}

export interface CalloutBlock {
  id: string;
  type: "callout";
  title: string;
  body: string;
  tone: CalloutTone;
}

export interface BulletsBlock {
  id: string;
  type: "bullets";
  heading: string;
  items: string[];
}

export type AnnouncementBlock = ParagraphBlock | CalloutBlock | BulletsBlock;

export interface AudienceFilter {
  mode: "filtered" | "all_active";
  roles: Role[];
  cohort_ids: string[];
  exclude_roles: Role[];
  user_ids: string[];
  exclude_user_ids: string[];
  cc_user_ids?: string[];
  cc_mode?: CcMode;
}

export interface AnnouncementRecipientCounts {
  total: number;
  pending: number;
  sent: number;
  failed: number;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  subject: string;
  theme: EmailTheme;
  eyebrow: string;
  headline: string;
  intro_text: string;
  banner_url: string | null;
  banner_alt: string | null;
  sections: AnnouncementBlock[];
  cta_label: string | null;
  cta_url: string | null;
  footer_note: string;
  audience_filter: AudienceFilter;
  status: AnnouncementStatus;
  rendered_html: string | null;
  rendered_text: string | null;
  created_by_user_id: string | null;
  published_by_user_id: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  counts: AnnouncementRecipientCounts;
}

export interface AnnouncementDraftPayload {
  title: string;
  subject: string;
  theme: EmailTheme;
  eyebrow: string;
  headline: string;
  intro_text: string;
  banner_url: string | null;
  banner_alt: string | null;
  sections: AnnouncementBlock[];
  cta_label: string | null;
  cta_url: string | null;
  footer_note: string;
  audience_filter: AudienceFilter;
}

export interface RenderPreviewPayload {
  subject: string;
  theme: EmailTheme;
  eyebrow: string;
  headline: string;
  intro_text: string;
  banner_url: string | null;
  banner_alt: string | null;
  sections: AnnouncementBlock[];
  cta_label: string | null;
  cta_url: string | null;
  footer_note: string;
  preview_name: string;
}

export interface RenderPreviewResponse {
  subject: string;
  html: string;
  text: string;
}

export interface RecipientPreviewItem {
  id: string;
  full_name: string;
  email: string;
  roles: Role[];
  matched_by: string[];
}

export interface RoleBreakdownItem {
  role: string;
  count: number;
}

export interface RecipientPreviewResponse {
  total_count: number;
  excluded_inactive_count: number;
  deduped_count: number;
  role_breakdown: RoleBreakdownItem[];
  recipients: RecipientPreviewItem[];
}

export interface TargetingCohortOption {
  id: string;
  name: string;
  program_name: string | null;
  status: string;
  enrolled_count: number;
}

export interface TargetingUserOption {
  id: string;
  full_name: string;
  email: string;
  roles: Role[];
  cohort_ids: string[];
}

export interface TargetingOptionsResponse {
  cohorts: TargetingCohortOption[];
  users: TargetingUserOption[];
  role_counts?: Record<string, number>;
  total_matching_users?: number;
}

export interface AnnouncementRecipientLog {
  id: string;
  announcement_id: string;
  user_id: string | null;
  email: string;
  full_name: string;
  roles: Role[];
  status: "pending" | "sent" | "failed";
  error_message: string | null;
  sent_at: string | null;
  created_at: string;
}

export interface AnnouncementRecipientsPage {
  items: AnnouncementRecipientLog[];
  counts: AnnouncementRecipientCounts;
  total_filtered: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface PublishResponse {
  announcement: AnnouncementItem;
  total_queued: number;
  dispatch_mode: "queued" | "inline" | "dropped";
}

export interface TestSendResponse {
  sent: boolean;
  email: string;
  message: string;
}

export const listAnnouncementCcRecipientsApi = async (q?: string): Promise<CcRecipient[]> => {
  const { data } = await api.get<CcRecipient[]>("/admin/announcements/cc-recipients", {
    params: q?.trim() ? { q: q.trim() } : undefined,
  });
  return data;
};

export const listAnnouncementsApi = async (params?: {
  status?: AnnouncementStatus | "all";
  search?: string;
}): Promise<AnnouncementItem[]> => {
  const { data } = await api.get("/admin/announcements", {
    params: {
      status: params?.status && params.status !== "all" ? params.status : undefined,
      search: params?.search?.trim() || undefined,
    },
  });
  return data;
};

export const listAnnouncementsPagedApi = async (params?: {
  status?: AnnouncementStatus | "all";
  search?: string;
  page?: number;
  page_size?: number;
}): Promise<PaginatedResponse<AnnouncementItem>> => {
  const { data } = await api.get<PaginatedResponse<AnnouncementItem>>("/admin/announcements/paged", {
    params: {
      status: params?.status && params.status !== "all" ? params.status : undefined,
      search: params?.search?.trim() || undefined,
      page: params?.page ?? 1,
      page_size: params?.page_size ?? 20,
    },
  });
  return data;
};

export const getAnnouncementApi = async (id: string): Promise<AnnouncementItem> => {
  const { data } = await api.get(`/admin/announcements/${id}`);
  return data;
};

export const createAnnouncementApi = async (
  payload: AnnouncementDraftPayload,
): Promise<AnnouncementItem> => {
  const { data } = await api.post("/admin/announcements", payload);
  return data;
};

export const updateAnnouncementApi = async (
  id: string,
  payload: Partial<AnnouncementDraftPayload>,
): Promise<AnnouncementItem> => {
  const { data } = await api.patch(`/admin/announcements/${id}`, payload);
  return data;
};

export const deleteAnnouncementApi = async (id: string): Promise<void> => {
  await api.delete(`/admin/announcements/${id}`);
};

export const duplicateAnnouncementApi = async (id: string): Promise<AnnouncementItem> => {
  const { data } = await api.post(`/admin/announcements/${id}/duplicate`);
  return data;
};

export const getTargetingOptionsApi = async (params?: {
  q?: string;
  role?: Role;
  cohort_ids?: string[];
  limit?: number;
}): Promise<TargetingOptionsResponse> => {
  const qs = new URLSearchParams();
  if (params?.q?.trim()) qs.set("q", params.q.trim());
  if (params?.role) qs.set("role", params.role);
  if (params?.limit != null) qs.set("limit", String(params.limit));
  for (const cid of params?.cohort_ids ?? []) {
    if (cid) qs.append("cohort_ids", cid);
  }
  const queryStr = qs.toString();
  const { data } = await api.get(
    `/admin/announcements/targeting-options${queryStr ? `?${queryStr}` : ""}`,
  );
  return data;
};

export const renderAnnouncementPreviewApi = async (
  payload: RenderPreviewPayload,
): Promise<RenderPreviewResponse> => {
  const { data } = await api.post("/admin/announcements/render-preview", payload);
  return data;
};

export const previewAnnouncementRecipientsApi = async (
  filter: AudienceFilter,
): Promise<RecipientPreviewResponse> => {
  const { data } = await api.post("/admin/announcements/preview-recipients", filter);
  return data;
};

export const uploadAnnouncementBannerApi = async (
  file: File,
): Promise<{ url: string; path: string }> => {
  const formData = new FormData();
  formData.append("file", file);
  const { data } = await api.post("/admin/announcements/upload-banner", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return data;
};

export const testSendAnnouncementApi = async (
  id: string,
  payload: { email?: string; preview_name?: string; draft_override?: RenderPreviewPayload },
): Promise<TestSendResponse> => {
  const { data } = await api.post(`/admin/announcements/${id}/test-send`, payload);
  return data;
};

export const publishAnnouncementApi = async (id: string): Promise<PublishResponse> => {
  const { data } = await api.post(`/admin/announcements/${id}/publish`);
  return data;
};

export const getAnnouncementRecipientsApi = async (
  id: string,
  params?: { status?: "all" | "pending" | "sent" | "failed"; search?: string; page?: number; page_size?: number },
): Promise<AnnouncementRecipientsPage> => {
  const { data } = await api.get(`/admin/announcements/${id}/recipients`, {
    params: {
      status: params?.status && params.status !== "all" ? params.status : undefined,
      search: params?.search?.trim() || undefined,
      page: params?.page ?? 1,
      page_size: params?.page_size ?? 50,
    },
  });
  return data;
};

export const retryFailedAnnouncementApi = async (id: string): Promise<PublishResponse> => {
  const { data } = await api.post(`/admin/announcements/${id}/retry-failed`);
  return data;
};
