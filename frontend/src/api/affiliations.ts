import { api } from "@/api/client"

export interface AffiliationOption {
  id: string
  name: string
  kind: "university" | "school" | "company" | "other" | string
  aliases: string[]
  is_verified: boolean
  user_count: number
}

export const fetchPublicAffiliationsApi = (params?: {
  q?: string
  kind?: string
  limit?: number
}) =>
  api.get<AffiliationOption[]>("/public/affiliations", { params }).then((r) => r.data)

export const listAdminAffiliationsApi = (params?: {
  q?: string
  kind?: string
  role?: string
  limit?: number
}) =>
  api.get<AffiliationOption[]>("/admin/affiliations", { params }).then((r) => r.data)

export const updateAffiliationApi = (
  id: string,
  data: Partial<{ name: string; kind: string; aliases: string[]; is_verified: boolean }>,
) =>
  api.patch<AffiliationOption>(`/admin/affiliations/${id}`, data).then((r) => r.data)

export const mergeAffiliationsApi = (targetId: string, sourceId: string) =>
  api.post<AffiliationOption>(`/admin/affiliations/${targetId}/merge`, { source_id: sourceId }).then((r) => r.data)
