import { api } from "./client";
import type {
  PortalDocsArticleCard,
  PortalDocsArticleCreatePayload,
  PortalDocsArticleDetail,
  PortalDocsArticleUpdatePayload,
  PortalDocsCategory,
  PortalDocsMedia,
} from "@/types/portalDocs";

/** Internal Portal Docs Wiki API (`/portal-docs`). */

function compactParams(obj: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined && value !== null && value !== "") out[key] = value;
  }
  return out;
}

export const getPortalDocsCategoriesApi = () =>
  api.get<PortalDocsCategory[]>("/portal-docs/categories").then((r) => r.data);

export const createPortalDocsCategoryApi = (payload: {
  name: string;
  description?: string | null;
  sort_order?: number;
}) =>
  api.post<PortalDocsCategory>("/portal-docs/categories", payload).then((r) => r.data);

export const updatePortalDocsCategoryApi = (
  id: string,
  payload: { name?: string; description?: string | null; sort_order?: number },
) =>
  api
    .patch<PortalDocsCategory>(`/portal-docs/categories/${id}`, payload)
    .then((r) => r.data);

export const deletePortalDocsCategoryApi = (id: string) =>
  api.delete(`/portal-docs/categories/${id}`).then((r) => r.data);

export const getPortalDocsArticlesApi = (
  params: {
    category_id?: string;
    q?: string;
    status?: string;
    role?: string;
  } = {},
) =>
  api
    .get<PortalDocsArticleCard[]>("/portal-docs/articles", {
      params: compactParams(params),
    })
    .then((r) => r.data);

export const getPortalDocsArticleApi = (slugOrId: string) =>
  api
    .get<PortalDocsArticleDetail>(`/portal-docs/articles/${encodeURIComponent(slugOrId)}`)
    .then((r) => r.data);

export const createPortalDocsArticleApi = (payload: PortalDocsArticleCreatePayload) =>
  api.post<PortalDocsArticleDetail>("/portal-docs/articles", payload).then((r) => r.data);

export const updatePortalDocsArticleApi = (
  id: string,
  payload: PortalDocsArticleUpdatePayload,
) =>
  api
    .patch<PortalDocsArticleDetail>(`/portal-docs/articles/${id}`, payload)
    .then((r) => r.data);

export const deletePortalDocsArticleApi = (id: string) =>
  api.delete(`/portal-docs/articles/${id}`).then((r) => r.data);

export const uploadPortalDocsMediaApi = (
  articleId: string,
  file: File,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
) => {
  const form = new FormData();
  form.append("file", file);
  return api
    .post<PortalDocsMedia>(`/portal-docs/articles/${articleId}/media`, form, {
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

export const deletePortalDocsMediaApi = (articleId: string, mediaId: string) =>
  api.delete(`/portal-docs/articles/${articleId}/media/${mediaId}`).then((r) => r.data);

export async function fetchPortalDocsMediaBlobUrlApi(
  articleId: string,
  mediaId: string,
): Promise<string> {
  const res = await api.get(`/portal-docs/articles/${articleId}/media/${mediaId}/file`, {
    responseType: "blob",
  });
  return URL.createObjectURL(res.data as Blob);
}

export async function downloadPortalDocsMediaApi(
  articleId: string,
  mediaId: string,
  fileName: string,
): Promise<void> {
  const res = await api.get(`/portal-docs/articles/${articleId}/media/${mediaId}/file`, {
    params: { download: true },
    responseType: "blob",
  });
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
