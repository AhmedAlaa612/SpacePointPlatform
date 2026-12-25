/** Types for the technical ticketing backlog (`/dev-tickets`). */

export type TicketType = "problem" | "feature" | "task";
export type TicketStatus = "submitted" | "queue" | "under_dev" | "under_review" | "resolved";
export type TicketPriority = "low" | "medium" | "high" | "urgent";
export type TicketVisibility = "general" | "private";
export type ReviewState = "pending" | "changes_required" | "approved";
export type ReviewDecision = "approved" | "changes_required";

export const TICKET_STATUS_ORDER: TicketStatus[] = [
  "submitted",
  "queue",
  "under_dev",
  "under_review",
  "resolved",
];

export const TICKET_PRIORITY_ORDER: TicketPriority[] = [
  "low",
  "medium",
  "high",
  "urgent",
];

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  submitted: "Submitted",
  queue: "Queue",
  under_dev: "Under Dev",
  under_review: "Under Review",
  resolved: "Resolved",
};

export const TICKET_TYPE_LABEL: Record<TicketType, string> = {
  problem: "Problem",
  feature: "Feature",
  task: "Task",
};

export const TICKET_PRIORITY_LABEL: Record<TicketPriority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

export interface DevUserBrief {
  id: string;
  full_name: string;
}

export interface DevArticleBrief {
  id: string;
  title: string;
  slug: string;
  status: string;
}

export interface DevAssignee {
  user_id: string;
  full_name: string;
  assigned_at: string;
}

export interface DevAttachment {
  id: string;
  ticket_id: string;
  comment_id: string | null;
  file_name: string;
  content_type: string;
  size_bytes: number;
  uploaded_by_user_id: string | null;
  uploaded_by_name: string | null;
  label: string | null;
  is_resolution: boolean;
  created_at: string;
  download_url: string;
}

export interface DevComment {
  id: string;
  ticket_id: string;
  author_user_id: string | null;
  author_name: string;
  author_role: string;
  is_internal: boolean;
  parent_comment_id: string | null;
  parent_author_name: string | null;
  parent_body_preview: string | null;
  body: string;
  created_at: string;
  attachments: DevAttachment[];
}

export interface DevReadReceipt {
  user_id: string;
  full_name: string;
  last_read_at: string;
}

export interface DevTicketLink {
  id: string;
  url: string;
  label: string | null;
  is_review: boolean;
  added_by_user_id: string | null;
  added_by_name: string | null;
  created_at: string | null;
}

export interface DevTicketLinkInput {
  id?: string;
  url: string;
  label?: string | null;
  is_review?: boolean;
}

export interface DevTimeEntry {
  id: string;
  category_label: string;
  minutes: number;
  logged_by_user_id: string | null;
  updated_at: string;
}

export interface DevTimeCategoryTotal {
  category_label: string;
  minutes: number;
  ticket_count: number;
}

export interface DevTicketCard {
  id: string;
  ticket_number: string;
  type: TicketType;
  status: TicketStatus;
  priority: TicketPriority;
  visibility: TicketVisibility;
  title: string;
  labels: string[];
  queue_position: number | null;
  needed_by_date: string | null;
  expected_date: string | null;
  needs_clarification: boolean;
  review_state: ReviewState | null;
  reporter_user_id: string;
  reporter_name: string;
  reporter_role: string;
  created_at: string;
  last_activity_at: string;
  resolved_at: string | null;
  assignees: DevAssignee[];
  comment_count: number;
  attachment_count: number;
  link_count: number;
  doc_link_count: number;
  unread_comment_count: number;
  linked_articles: DevArticleBrief[];
  attachment_used_bytes: number;
}

export interface DevTicketDetail extends DevTicketCard {
  department: string;
  description: string;
  delegated_from_ticket_id: string | null;
  review_feedback: string | null;
  reviewer_user_id: string | null;
  reviewer_name: string | null;
  review_request_note: string | null;
  reviewed_by_user_id: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  resolved_by_user_id: string | null;
  resolved_by_name: string | null;
  resolution_message: string | null;
  context_meta: Record<string, unknown> | null;
  updated_at: string;
  comments: DevComment[];
  attachments: DevAttachment[];
  links: DevTicketLink[];
  reads: DevReadReceipt[];
  time_entries: DevTimeEntry[];
  total_logged_minutes: number;
  attachment_limit_bytes: number;
  can_manage: boolean;
  can_comment_internal: boolean;
  can_review: boolean;
  can_edit: boolean;
  can_delete: boolean;
}

export interface DevBoardColumn {
  status: TicketStatus;
  items: DevTicketCard[];
  total: number;
  has_more: boolean;
}

export interface DevBoard {
  columns: DevBoardColumn[];
  total: number;
  column_limit: number;
}

export interface DevPulseCounts {
  problem: number;
  feature: number;
  task: number;
  total: number;
}

export interface DevUnderDevItem {
  id: string;
  ticket_number: string;
  title: string;
  type: TicketType;
  priority: TicketPriority;
  expected_date: string | null;
  last_activity_at: string | null;
  assignees: DevAssignee[];
}

export interface DevPulse {
  today: DevPulseCounts;
  this_week: DevPulseCounts;
  this_month: DevPulseCounts;
  under_dev_count: number;
  under_dev: DevUnderDevItem[];
  time_breakdown_this_month: DevTimeCategoryTotal[];
  time_logged_tickets_this_month: number;
  time_total_minutes_this_month: number;
  generated_at: string;
}

export interface DevTrackerColumn {
  key: string;
  items: DevTicketCard[];
  total: number;
  has_more: boolean;
}

export interface DevAdminTracker {
  under_dev: DevTrackerColumn;
  queue: DevTrackerColumn;
  clarification_needed: DevTrackerColumn;
  pending_review: DevTrackerColumn;
  resolved: DevTrackerColumn;
}

export interface DevUnreadSummary {
  my_tickets_unread: number;
  my_tickets_needs_clarification: number;
  board_unread: number;
}

export interface DevPickerUser {
  id: string;
  full_name: string;
  email: string;
  roles: string[];
}

export interface DevUploadResult {
  attachment: DevAttachment;
  attachment_used_bytes: number;
  attachment_limit_bytes: number;
}

export interface DevBoardFilters {
  scope?: "all" | "general" | "mine" | "my_private" | "developer_id";
  developer_id?: string;
  type?: TicketType;
  status?: TicketStatus;
  exclude_status?: TicketStatus;
  label?: string;
  q?: string;
}

export interface DevTicketCreatePayload {
  type: TicketType;
  priority: TicketPriority;
  title: string;
  description: string;
  visibility?: TicketVisibility;
  reporter_role?: string;
  needed_by_date?: string | null;
  context_meta?: Record<string, unknown> | null;
  labels?: string[] | null;
  links?: DevTicketLinkInput[] | null;
  assignee_ids?: string[] | null;
}

export interface DevTicketUpdatePayload {
  status?: TicketStatus;
  priority?: TicketPriority;
  title?: string;
  description?: string;
  resolution_message?: string;
  labels?: string[];
  links?: DevTicketLinkInput[];
  visibility?: TicketVisibility;
  needed_by_date?: string | null;
  expected_date?: string | null;
  needs_clarification?: boolean;
  assignee_ids?: string[];
  linked_article_ids?: string[];
}

export type DevTicketWorkflowPayload =
  | {
      action: "move";
      target_status: TicketStatus;
      priority?: TicketPriority;
      reviewer_user_id?: string;
      note?: string;
      linked_article_ids?: string[];
      links?: DevTicketLinkInput[];
    }
  | { action: "queue"; priority: TicketPriority }
  | { action: "start" }
  | {
      action: "review";
      reviewer_user_id: string;
      note: string;
      linked_article_ids?: string[];
      links?: DevTicketLinkInput[];
    }
  | {
      action: "resolve";
      note: string;
      linked_article_ids?: string[];
      links?: DevTicketLinkInput[];
    };

export type StickyNoteColor = "lime" | "green" | "red" | "blue";

export interface DevStickyNote {
  id: string;
  body: string;
  color: StickyNoteColor;
  sort_order: number;
  created_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}
