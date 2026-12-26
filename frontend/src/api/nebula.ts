import axios from "axios";
import { api, apiBaseUrl } from "@/api/client";
import type { PaginatedResponse } from "@/types/pagination";
import type {
  DeckFormat,
  DeckStatus,
  InstructorAccess,
  LogoPos,
  NebulaAsset,
  NebulaAttachmentDetail,
  NebulaBrandKit,
  NebulaCanvasElement,
  NebulaComment,
  NebulaDeckDetail,
  NebulaDeckSummary,
  NebulaEmbeddables,
  NebulaEmbedGameRun,
  NebulaFolder,
  NebulaIcon,
  NebulaLayout,
  NebulaPoll,
  NebulaPollStatus,
  NebulaPublicPoll,
  NebulaSlide,
  NebulaTheme,
  ScopeType,
  TeamAccess,
} from "@/types/nebula";

export async function listNebulaDecksPagedApi(params: {
  page?: number;
  page_size?: number;
  q?: string;
  folder_id?: string;
  status?: string;
  scope?: "all" | "mine" | "assigned" | "templates";
  organization_id?: string;
}): Promise<PaginatedResponse<NebulaDeckSummary>> {
  const { data } = await api.get<PaginatedResponse<NebulaDeckSummary>>("/nebula/decks/paged", {
    params,
  });
  return data;
}

export async function getNebulaDeckApi(deckId: string): Promise<NebulaDeckDetail> {
  const { data } = await api.get<NebulaDeckDetail>(`/nebula/decks/${deckId}`);
  return data;
}

export async function getNebulaPublicDeckApi(publicToken: string): Promise<NebulaDeckDetail> {
  const { data } = await axios.get<NebulaDeckDetail>(`${apiBaseUrl}/nebula/public/${publicToken}`);
  return data;
}

export async function getNebulaStudentDeckApi(deckId: string): Promise<NebulaDeckDetail> {
  const { data } = await api.get<NebulaDeckDetail>(`/nebula/student/${deckId}`);
  return data;
}

export async function createNebulaDeckApi(payload: {
  title: string;
  description?: string | null;
  format?: DeckFormat;
  theme_key?: string;
  folder_id?: string | null;
  brand_kit_id?: string | null;
  show_logo?: boolean;
  logo_pos?: LogoPos;
  is_template?: boolean;
  template_category?: string | null;
  slides_json?: NebulaSlide[];
}): Promise<NebulaDeckDetail> {
  const { data } = await api.post<NebulaDeckDetail>("/nebula/decks", payload);
  return data;
}

export async function updateNebulaDeckApi(
  deckId: string,
  payload: {
    title?: string;
    description?: string | null;
    format?: DeckFormat;
    theme_key?: string;
    folder_id?: string | null;
    brand_kit_id?: string | null;
    show_logo?: boolean;
    logo_pos?: LogoPos;
    status?: DeckStatus;
    is_locked?: boolean;
    is_template?: boolean;
    template_category?: string | null;
    slides_json?: NebulaSlide[];
    expected_version?: number;
  },
): Promise<NebulaDeckDetail> {
  const { data } = await api.patch<NebulaDeckDetail>(`/nebula/decks/${deckId}`, payload);
  return data;
}

export async function deleteNebulaDeckApi(deckId: string): Promise<void> {
  await api.delete(`/nebula/decks/${deckId}`);
}

export async function duplicateNebulaDeckApi(
  deckId: string,
  payload: {
    title?: string;
    folder_id?: string | null;
    apply_brand_kit_id?: string | null;
    attach_session_id?: string | null;
  } = {},
): Promise<NebulaDeckDetail> {
  const { data } = await api.post<NebulaDeckDetail>(`/nebula/decks/${deckId}/duplicate`, payload);
  return data;
}

export async function importNebulaJsonApi(payload: {
  title?: string;
  payload: string | Record<string, unknown>;
  folder_id?: string | null;
  brand_kit_id?: string | null;
  deck_id?: string | null;
}): Promise<NebulaDeckDetail> {
  const { data } = await api.post<NebulaDeckDetail>("/nebula/decks/import-json", payload);
  return data;
}

export async function updateNebulaDeckShareApi(
  deckId: string,
  payload: {
    team_access?: TeamAccess;
    student_access_enabled?: boolean;
    public_share_enabled?: boolean;
    rotate_public_token?: boolean;
  },
): Promise<NebulaDeckSummary> {
  const { data } = await api.post<NebulaDeckSummary>(`/nebula/decks/${deckId}/share`, payload);
  return data;
}

export async function listNebulaFoldersApi(): Promise<NebulaFolder[]> {
  const { data } = await api.get<NebulaFolder[]>("/nebula/folders");
  return data;
}

export async function createNebulaFolderApi(payload: {
  name: string;
  default_brand_kit_id?: string | null;
}): Promise<NebulaFolder> {
  const { data } = await api.post<NebulaFolder>("/nebula/folders", payload);
  return data;
}

export async function deleteNebulaFolderApi(folderId: string): Promise<void> {
  await api.delete(`/nebula/folders/${folderId}`);
}

export interface NebulaBrandKitContext {
  scope: "spacepoint" | "organization";
  organization_id: string | null;
  organization_name: string;
  slug: string;
  kit_name: string;
  can_manage: boolean;
}

export async function getNebulaBrandKitContextApi(): Promise<NebulaBrandKitContext> {
  const { data } = await api.get<NebulaBrandKitContext>("/nebula/brand-kit/context");
  return data;
}

export async function listNebulaBrandKitsApi(): Promise<NebulaBrandKit[]> {
  const { data } = await api.get<NebulaBrandKit[]>("/nebula/brand-kits");
  return data;
}

export async function createNebulaBrandKitApi(payload: {
  name: string;
  tokens_json?: Record<string, string | number | boolean>;
  is_default?: boolean;
  logo_url?: string | null;
}): Promise<NebulaBrandKit> {
  const { data } = await api.post<NebulaBrandKit>("/nebula/brand-kits", payload);
  return data;
}

function buildUploadConfig(
  fileSize: number,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
) {
  return {
    headers: { "Content-Type": "multipart/form-data" },
    signal,
    onUploadProgress: onProgress
      ? (event: { loaded: number; total?: number }) => {
          const total = event.total ?? fileSize;
          if (total > 0) {
            onProgress(Math.min(100, Math.round((event.loaded * 100) / total)));
          }
        }
      : undefined,
  };
}

export async function uploadNebulaBrandKitLogoApi(
  kitId: string,
  file: File,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<NebulaBrandKit> {
  const fd = new FormData();
  fd.append("file", file);
  const { data } = await api.post<NebulaBrandKit>(
    `/nebula/brand-kits/${kitId}/logo`,
    fd,
    buildUploadConfig(file.size, onProgress, signal),
  );
  return data;
}

export async function updateNebulaBrandKitApi(
  kitId: string,
  payload: {
    name?: string;
    tokens_json?: Record<string, string | number>;
    is_default?: boolean;
    logo_url?: string | null;
  },
): Promise<NebulaBrandKit> {
  const { data } = await api.patch<NebulaBrandKit>(`/nebula/brand-kits/${kitId}`, payload);
  return data;
}

export async function deleteNebulaBrandKitApi(kitId: string): Promise<void> {
  await api.delete(`/nebula/brand-kits/${kitId}`);
}

export async function listNebulaThemesApi(): Promise<NebulaTheme[]> {
  const { data } = await api.get<NebulaTheme[]>("/nebula/themes");
  return data;
}

export async function createNebulaThemeApi(payload: {
  name: string;
  category?: string;
  tokens_json: Record<string, string>;
  bg_image_url?: string | null;
  is_default?: boolean;
}): Promise<NebulaTheme> {
  const { data } = await api.post<NebulaTheme>("/nebula/themes", payload);
  return data;
}

export async function updateNebulaThemeApi(
  themeId: string,
  payload: {
    name?: string;
    category?: string;
    tokens_json?: Record<string, string>;
    bg_image_url?: string | null;
    is_default?: boolean;
  },
): Promise<NebulaTheme> {
  const { data } = await api.patch<NebulaTheme>(`/nebula/themes/${themeId}`, payload);
  return data;
}

export async function uploadNebulaThemeBgApi(
  themeId: string,
  file: File,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<NebulaTheme> {
  const fd = new FormData();
  fd.append("file", file);
  const { data } = await api.post<NebulaTheme>(
    `/nebula/themes/${themeId}/background`,
    fd,
    buildUploadConfig(file.size, onProgress, signal),
  );
  return data;
}

export async function clearNebulaThemeBgApi(themeId: string): Promise<NebulaTheme> {
  const { data } = await api.delete<NebulaTheme>(`/nebula/themes/${themeId}/background`);
  return data;
}

export async function deleteNebulaThemeApi(themeId: string): Promise<void> {
  await api.delete(`/nebula/themes/${themeId}`);
}

export async function listNebulaIconsApi(): Promise<NebulaIcon[]> {
  const { data } = await api.get<NebulaIcon[]>("/nebula/icons");
  return data;
}

export async function uploadNebulaIconApi(payload: {
  file: File;
  name: string;
  category?: string;
  tags?: string;
  colorable?: boolean;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<NebulaIcon> {
  const fd = new FormData();
  fd.append("file", payload.file);
  fd.append("name", payload.name);
  fd.append("category", payload.category || "Custom");
  fd.append("tags", payload.tags || "");
  fd.append("colorable", payload.colorable === false ? "false" : "true");
  const { data } = await api.post<NebulaIcon>(
    "/nebula/icons",
    fd,
    buildUploadConfig(payload.file.size, payload.onProgress, payload.signal),
  );
  return data;
}

export async function updateNebulaIconApi(
  iconId: string,
  payload: {
    name?: string;
    category?: string;
    tags?: string[];
    colorable?: boolean;
  },
): Promise<NebulaIcon> {
  const { data } = await api.patch<NebulaIcon>(`/nebula/icons/${iconId}`, payload);
  return data;
}

export async function deleteNebulaIconApi(iconId: string): Promise<void> {
  await api.delete(`/nebula/icons/${iconId}`);
}

export async function uploadNebulaAssetApi(
  file: File,
  deckId?: string,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<NebulaAsset> {
  const fd = new FormData();
  fd.append("file", file);
  if (deckId) fd.append("deck_id", deckId);
  const { data } = await api.post<NebulaAsset>(
    "/nebula/assets",
    fd,
    buildUploadConfig(file.size, onProgress, signal),
  );
  return data;
}

export async function listNebulaCommentsApi(deckId: string): Promise<NebulaComment[]> {
  const { data } = await api.get<NebulaComment[]>(`/nebula/decks/${deckId}/comments`);
  return data;
}

export async function createNebulaCommentApi(
  deckId: string,
  payload: { slide_id: string; body: string },
): Promise<NebulaComment> {
  const { data } = await api.post<NebulaComment>(`/nebula/decks/${deckId}/comments`, payload);
  return data;
}

export async function updateNebulaCommentApi(
  commentId: string,
  is_resolved: boolean,
): Promise<NebulaComment> {
  const { data } = await api.patch<NebulaComment>(`/nebula/comments/${commentId}`, { is_resolved });
  return data;
}

export async function listCohortPresentationsApi(
  cohortId: string,
): Promise<NebulaAttachmentDetail[]> {
  const { data } = await api.get<NebulaAttachmentDetail[]>(
    `/nebula/cohorts/${cohortId}/presentations`,
  );
  return data;
}

export async function listSessionPresentationsApi(
  sessionId: string,
): Promise<NebulaAttachmentDetail[]> {
  const { data } = await api.get<NebulaAttachmentDetail[]>(
    `/nebula/sessions/${sessionId}/presentations`,
  );
  return data;
}

export async function attachNebulaDeckApi(payload: {
  deck_id: string;
  scope_type: ScopeType;
  program_id?: string | null;
  cohort_id?: string | null;
  session_id?: string | null;
  instructor_access?: InstructorAccess;
  sort_order?: number;
}): Promise<NebulaAttachmentDetail> {
  const { data } = await api.post<NebulaAttachmentDetail>("/nebula/attachments", payload);
  return data;
}

export async function updateNebulaAttachmentApi(
  attachmentId: string,
  payload: { instructor_access?: InstructorAccess; sort_order?: number },
): Promise<NebulaAttachmentDetail> {
  const { data } = await api.patch<NebulaAttachmentDetail>(
    `/nebula/attachments/${attachmentId}`,
    payload,
  );
  return data;
}

export async function deleteNebulaAttachmentApi(attachmentId: string): Promise<void> {
  await api.delete(`/nebula/attachments/${attachmentId}`);
}

export async function listNebulaEmbeddablesApi(): Promise<NebulaEmbeddables> {
  const { data } = await api.get<NebulaEmbeddables>("/nebula/embeddables");
  return data;
}

export async function createNebulaLiveGameRunApi(payload: {
  game_id: string;
  session_id?: string | null;
  deck_id?: string | null;
}): Promise<NebulaEmbedGameRun> {
  const { data } = await api.post<NebulaEmbedGameRun>("/nebula/live-game/runs", payload);
  return data;
}

export async function listNebulaLayoutsApi(format?: DeckFormat): Promise<NebulaLayout[]> {
  const { data } = await api.get<NebulaLayout[]>("/nebula/layouts", {
    params: format ? { format } : undefined,
  });
  return data;
}

export async function createNebulaLayoutApi(payload: {
  name: string;
  format: DeckFormat;
  category: string;
  elements_json: NebulaCanvasElement[];
  bg?: string | null;
}): Promise<NebulaLayout> {
  const { data } = await api.post<NebulaLayout>("/nebula/layouts", payload);
  return data;
}

export async function updateNebulaLayoutApi(
  layoutId: string,
  payload: {
    name?: string;
    format?: DeckFormat;
    category?: string;
    elements_json?: NebulaCanvasElement[];
    bg?: string | null;
  },
): Promise<NebulaLayout> {
  const { data } = await api.patch<NebulaLayout>(`/nebula/layouts/${layoutId}`, payload);
  return data;
}

export async function deleteNebulaLayoutApi(layoutId: string): Promise<void> {
  await api.delete(`/nebula/layouts/${layoutId}`);
}

export async function importNebulaPptxApi(payload: {
  file: File;
  title?: string;
  folder_id?: string | null;
  deck_id?: string | null;
  mode?: "editable" | "visual";
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<NebulaDeckDetail> {
  const fd = new FormData();
  fd.append("file", payload.file);
  if (payload.title) fd.append("title", payload.title);
  if (payload.folder_id) fd.append("folder_id", payload.folder_id);
  if (payload.deck_id) fd.append("deck_id", payload.deck_id);
  fd.append("mode", payload.mode || "editable");
  const { data } = await api.post<NebulaDeckDetail>(
    "/nebula/decks/import-pptx",
    fd,
    buildUploadConfig(payload.file.size, payload.onProgress, payload.signal),
  );
  return data;
}

export async function importNebulaPdfApi(payload: {
  file: File;
  title?: string;
  folder_id?: string | null;
  deck_id?: string | null;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<NebulaDeckDetail> {
  const fd = new FormData();
  fd.append("file", payload.file);
  if (payload.title) fd.append("title", payload.title);
  if (payload.folder_id) fd.append("folder_id", payload.folder_id);
  if (payload.deck_id) fd.append("deck_id", payload.deck_id);
  const { data } = await api.post<NebulaDeckDetail>(
    "/nebula/decks/import-pdf",
    fd,
    buildUploadConfig(payload.file.size, payload.onProgress, payload.signal),
  );
  return data;
}

export async function startNebulaPollApi(
  deckId: string,
  payload: { slide_id: string; reset?: boolean },
): Promise<NebulaPoll> {
  const { data } = await api.post<NebulaPoll>(`/nebula/decks/${deckId}/polls`, payload);
  return data;
}

export async function updateNebulaPollApi(
  pollId: string,
  payload: { status?: NebulaPollStatus; clear_votes?: boolean },
): Promise<NebulaPoll> {
  const { data } = await api.patch<NebulaPoll>(`/nebula/polls/${pollId}`, payload);
  return data;
}

export async function getNebulaPollResultsApi(pollId: string): Promise<NebulaPoll> {
  const { data } = await api.get<NebulaPoll>(`/nebula/polls/${pollId}/results`);
  return data;
}

export async function getNebulaPublicPollApi(joinCode: string): Promise<NebulaPublicPoll> {
  const { data } = await axios.get<NebulaPublicPoll>(`${apiBaseUrl}/nebula/polls/code/${joinCode}`);
  return data;
}

export async function submitNebulaPublicVoteApi(
  joinCode: string,
  payload: { voter_key: string; voter_name?: string; answer: Record<string, unknown> },
): Promise<{ ok: boolean; total_votes: number }> {
  const { data } = await axios.post<{ ok: boolean; total_votes: number }>(
    `${apiBaseUrl}/nebula/polls/code/${joinCode}/vote`,
    payload,
  );
  return data;
}
