import axios from "axios";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiBaseUrl } from "@/api/client";
import type { PaginatedResponse } from "@/types/pagination";
import type {
  FormAnalytics,
  FormDeliveryJob,
  FormLang,
  FormListItem,
  FormRecord,
  FormSchemaDoc,
  FormSettings,
  FormStatus,
  FormSubmission,
  FormTemplate,
  FormTheme,
  FormVersionSummary,
  LanguageMode,
  LocalizedText,
  PresentationStyle,
  PublicDraftResponse,
  PublicFormPayload,
  PublicSubmitResponse,
  UploadedFileRef,
} from "../schema/types";

/**
 * Isolated axios client for public respondent endpoints so an expired portal
 * token in localStorage can NEVER redirect a public form respondent to /login.
 */
export const publicFormsApi = axios.create({ baseURL: apiBaseUrl });

export const formsKeys = {
  all: ["forms"] as const,
  list: (params: Record<string, unknown>) => ["forms", "list", params] as const,
  detail: (formId: string) => ["forms", "detail", formId] as const,
  submissions: (formId: string, params: Record<string, unknown>) =>
    ["forms", "submissions", formId, params] as const,
  deliveries: (formId: string) => ["forms", "deliveries", formId] as const,
  analytics: (formId: string) => ["forms", "analytics", formId] as const,
  templates: (category?: string) => ["forms", "templates", category ?? "all"] as const,
  publicForm: (slug: string, lang?: FormLang) => ["public-form", slug, lang ?? "default"] as const,
};

// --- Studio Queries & Mutations ---

export interface FormsListParams {
  page: number;
  page_size: number;
  search?: string;
  status?: string;
  presentation_style?: string;
}

export function useFormsPaged(params: FormsListParams) {
  return useQuery({
    queryKey: formsKeys.list(params as unknown as Record<string, unknown>),
    queryFn: async () => {
      const { data } = await api.get<PaginatedResponse<FormListItem>>("/forms/paged", {
        params: {
          page: params.page,
          page_size: params.page_size,
          search: params.search || undefined,
          status: params.status || undefined,
          presentation_style: params.presentation_style || undefined,
        },
      });
      return data;
    },
    placeholderData: keepPreviousData,
  });
}

export function useFormDetail(formId: string | undefined) {
  return useQuery({
    queryKey: formsKeys.detail(formId ?? ""),
    queryFn: async () => {
      const { data } = await api.get<FormRecord>(`/forms/${formId}`);
      return data;
    },
    enabled: Boolean(formId),
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
}

export function useFormTemplates(category?: string) {
  return useQuery({
    queryKey: formsKeys.templates(category),
    queryFn: async () => {
      const { data } = await api.get<FormTemplate[]>("/forms/templates", {
        params: category ? { category } : undefined,
      });
      return data;
    },
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
}

export interface CreateFormTemplatePayload {
  name: LocalizedText;
  description?: LocalizedText;
  category: string;
  theme?: FormTheme;
  settings?: FormSettings;
  schema_snapshot?: FormSchemaDoc;
  presentation_style?: PresentationStyle;
  language_mode?: LanguageMode;
  default_language?: FormLang;
  is_featured?: boolean;
  source_form_id?: string;
}

export function useCreateFormTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateFormTemplatePayload) => {
      const { data } = await api.post<FormTemplate>("/forms/templates", payload);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["forms", "templates"] });
    },
  });
}

export interface UpdateFormTemplatePayload {
  templateId: string;
  name?: LocalizedText;
  description?: LocalizedText;
  category?: string;
  presentation_style?: PresentationStyle;
  language_mode?: LanguageMode;
  default_language?: FormLang;
  schema_snapshot?: FormSchemaDoc;
  theme?: FormTheme;
  settings?: FormSettings;
  is_featured?: boolean;
  source_form_id?: string;
}

export function useUpdateFormTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ templateId, ...body }: UpdateFormTemplatePayload) => {
      const { data } = await api.patch<FormTemplate>(`/forms/templates/${templateId}`, body);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["forms", "templates"] });
    },
  });
}

export function useDeleteFormTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (templateId: string) => {
      await api.delete(`/forms/templates/${templateId}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["forms", "templates"] });
    },
  });
}

export function useCreateFormFromTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (templateId: string) => {
      const { data } = await api.post<FormRecord>(`/forms/from-template/${templateId}`);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["forms", "list"] });
    },
  });
}

export interface CreateFormPayload {
  title: LocalizedText;
  description?: LocalizedText;
  slug?: string;
  presentation_style?: PresentationStyle;
  language_mode?: LanguageMode;
  default_language?: FormLang;
  draft_schema?: FormSchemaDoc;
  theme?: FormTheme;
  settings?: FormSettings;
}

export function useCreateForm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateFormPayload) => {
      const { data } = await api.post<FormRecord>("/forms", payload);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: formsKeys.all });
    },
  });
}

export interface UpdateFormPayload {
  formId: string;
  title?: LocalizedText;
  description?: LocalizedText;
  slug?: string;
  status?: FormStatus;
  presentation_style?: PresentationStyle;
  language_mode?: LanguageMode;
  default_language?: FormLang;
  draft_schema?: FormSchemaDoc;
  theme?: FormTheme;
  settings?: FormSettings;
}

export function useUpdateForm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ formId, ...body }: UpdateFormPayload) => {
      const { data } = await api.patch<FormRecord>(`/forms/${formId}`, body);
      return data;
    },
    onSuccess: (data) => {
      qc.setQueryData(formsKeys.detail(data.id), data);
      qc.invalidateQueries({ queryKey: ["forms", "list"] });
    },
  });
}

export function usePublishForm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (formId: string) => {
      const { data } = await api.post<{ form: FormRecord; version: FormVersionSummary }>(
        `/forms/${formId}/publish`
      );
      return data;
    },
    onSuccess: (data) => {
      qc.setQueryData(formsKeys.detail(data.form.id), data.form);
      qc.invalidateQueries({ queryKey: ["forms", "list"] });
    },
  });
}

export function useUnpublishForm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (formId: string) => {
      const { data } = await api.post<FormRecord>(`/forms/${formId}/unpublish`);
      return data;
    },
    onSuccess: (data) => {
      qc.setQueryData(formsKeys.detail(data.id), data);
      qc.invalidateQueries({ queryKey: ["forms", "list"] });
    },
  });
}

export function useDuplicateForm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (formId: string) => {
      const { data } = await api.post<FormRecord>(`/forms/${formId}/duplicate`);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["forms", "list"] });
    },
  });
}

export function useDeleteForm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (formId: string) => {
      await api.delete(`/forms/${formId}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["forms", "list"] });
    },
  });
}

export function useImportFormJson() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const { data } = await api.post<FormRecord>("/forms/import-json", { payload });
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["forms", "list"] });
    },
  });
}

export async function uploadFormAssetApi(formId: string, file: File): Promise<UploadedFileRef> {
  const fd = new FormData();
  fd.append("file", file);
  const { data } = await api.post<UploadedFileRef>(`/forms/${formId}/assets`, fd);
  return data;
}

// --- Submissions & Analytics ---

export interface SubmissionsListParams {
  page: number;
  page_size: number;
  search?: string;
  language?: string;
  status_filter?: "completed" | "partial" | "pending_payment" | "all";
}

export function useFormSubmissionsPaged(formId: string | undefined, params: SubmissionsListParams) {
  return useQuery({
    queryKey: formsKeys.submissions(formId ?? "", params as unknown as Record<string, unknown>),
    queryFn: async () => {
      const { data } = await api.get<PaginatedResponse<FormSubmission>>(
        `/forms/${formId}/submissions/paged`,
        {
          params: {
            page: params.page,
            page_size: params.page_size,
            search: params.search || undefined,
            language: params.language || undefined,
            status_filter: params.status_filter || "completed",
          },
        }
      );
      return data;
    },
    enabled: Boolean(formId),
    placeholderData: keepPreviousData,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
}

export function useDeleteSubmission(formId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (submissionId: string) => {
      await api.delete(`/forms/${formId}/submissions/${submissionId}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["forms", "submissions", formId] });
      qc.invalidateQueries({ queryKey: formsKeys.analytics(formId) });
      qc.invalidateQueries({ queryKey: formsKeys.detail(formId) });
    },
  });
}

export async function downloadFormExportApi(
  formId: string,
  slug: string,
  format: "xlsx" | "csv",
  lang: FormLang
): Promise<void> {
  const res = await api.get(`/forms/${formId}/submissions/export`, {
    params: { format, lang },
    responseType: "blob",
  });
  const blob = new Blob([res.data], {
    type:
      format === "csv"
        ? "text/csv;charset=utf-8"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug}-responses.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function useFormAnalytics(formId: string | undefined) {
  return useQuery({
    queryKey: formsKeys.analytics(formId ?? ""),
    queryFn: async () => {
      const { data } = await api.get<FormAnalytics>(`/forms/${formId}/analytics`);
      return data;
    },
    enabled: Boolean(formId),
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
}

export function useFormDeliveries(formId: string | undefined) {
  return useQuery({
    queryKey: formsKeys.deliveries(formId ?? ""),
    queryFn: async () => {
      const { data } = await api.get<FormDeliveryJob[]>(`/forms/${formId}/deliveries`);
      return data;
    },
    enabled: Boolean(formId),
  });
}

export function useRetryDeliveryJob(formId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (jobId: string) => {
      const { data } = await api.post<FormDeliveryJob>(
        `/forms/${formId}/deliveries/${jobId}/retry`
      );
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: formsKeys.deliveries(formId) });
    },
  });
}

export async function downloadSubmissionReceiptApi(
  formId: string,
  submissionId: string,
  slug: string,
  lang: FormLang
): Promise<void> {
  const res = await api.get(`/forms/${formId}/submissions/${submissionId}/receipt`, {
    params: { lang },
    responseType: "blob",
  });
  const blob = new Blob([res.data], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug}-receipt.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function buildPublicReceiptUrl(
  slug: string,
  submissionId: string,
  token: string,
  lang: FormLang
): string {
  const base = apiBaseUrl.replace(/\/$/, "");
  return `${base}/public/forms/${encodeURIComponent(slug)}/submissions/${encodeURIComponent(
    submissionId
  )}/receipt?token=${encodeURIComponent(token)}&lang=${lang}`;
}

// --- Public Respondent API ---

export function usePublicForm(slug: string, lang?: FormLang) {
  return useQuery({
    queryKey: formsKeys.publicForm(slug, lang),
    queryFn: async () => {
      const { data } = await publicFormsApi.get<PublicFormPayload>(`/public/forms/${slug}`, {
        params: lang ? { lang } : undefined,
      });
      return data;
    },
    enabled: Boolean(slug),
    retry: false,
  });
}

export async function recordPublicFormEventApi(
  slug: string,
  payload: {
    session_key: string;
    event_type: "view" | "start" | "step_view";
    block_id?: string;
    language?: FormLang;
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    referrer?: string;
  }
): Promise<void> {
  try {
    await publicFormsApi.post(`/public/forms/${slug}/events`, payload);
  } catch {
    // Telemetry must never interrupt the respondent.
  }
}

export async function uploadPublicFormFileApi(slug: string, file: File): Promise<UploadedFileRef> {
  const fd = new FormData();
  fd.append("file", file);
  const { data } = await publicFormsApi.post<UploadedFileRef>(`/public/forms/${slug}/upload`, fd);
  return data;
}

export async function savePublicDraftApi(
  slug: string,
  payload: {
    answers: Record<string, unknown>;
    language: FormLang;
    session_key?: string;
    resume_token?: string;
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    referrer?: string;
    prefill?: Record<string, unknown>;
  }
): Promise<PublicDraftResponse> {
  const { data } = await publicFormsApi.post<PublicDraftResponse>(
    `/public/forms/${slug}/draft`,
    payload
  );
  return data;
}

export async function getPublicDraftApi(
  slug: string,
  token: string
): Promise<PublicDraftResponse> {
  const { data } = await publicFormsApi.get<PublicDraftResponse>(
    `/public/forms/${slug}/draft/${encodeURIComponent(token)}`
  );
  return data;
}

export async function verifyPublicPaymentApi(
  slug: string,
  sessionId: string
): Promise<PublicSubmitResponse> {
  const { data } = await publicFormsApi.get<PublicSubmitResponse>(
    `/public/forms/${encodeURIComponent(slug)}/payment/verify`,
    { params: { session_id: sessionId } }
  );
  return data;
}

export function useSubmitPublicForm(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      answers: Record<string, unknown>;
      language: FormLang;
      session_key?: string;
      duration_ms?: number;
      utm_source?: string;
      utm_medium?: string;
      utm_campaign?: string;
      referrer?: string;
      prefill?: Record<string, unknown>;
      resume_token?: string;
    }) => {
      const { data } = await publicFormsApi.post<PublicSubmitResponse>(
        `/public/forms/${slug}/submit`,
        payload
      );
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["forms"] });
      qc.invalidateQueries({ queryKey: ["public-form"] });
    },
  });
}
