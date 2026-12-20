/** Types for the internal Portal Docs Wiki (`/portal-docs`). */

export type PortalDocStatus = "draft" | "published";

export interface PortalDocsCategory {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sort_order: number;
  article_count: number;
  created_at: string;
}

export interface PortalDocsMedia {
  id: string;
  article_id: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  uploaded_by_user_id: string | null;
  created_at: string;
  file_url: string;
}

export interface PortalDocsLinkedTicket {
  id: string;
  ticket_number: string;
  title: string;
  status: string;
}

export interface PortalDocsArticleCard {
  id: string;
  category_id: string | null;
  category_name: string | null;
  title: string;
  slug: string;
  summary: string | null;
  status: PortalDocStatus;
  visible_roles: string[];
  is_all_roles: boolean;
  media_count: number;
  has_video: boolean;
  linked_tickets: PortalDocsLinkedTicket[];
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PortalDocsArticleDetail extends PortalDocsArticleCard {
  content_md: string;
  media: PortalDocsMedia[];
  can_edit: boolean;
}

export interface PortalDocsArticleCreatePayload {
  title: string;
  slug?: string | null;
  summary?: string | null;
  content_md: string;
  category_id?: string | null;
  status: PortalDocStatus;
  visible_roles: string[];
  is_all_roles: boolean;
  ticket_ids?: string[] | null;
}

export interface PortalDocsArticleUpdatePayload {
  title?: string;
  slug?: string | null;
  summary?: string | null;
  content_md?: string;
  category_id?: string | null;
  status?: PortalDocStatus;
  visible_roles?: string[];
  is_all_roles?: boolean;
  ticket_ids?: string[];
}
