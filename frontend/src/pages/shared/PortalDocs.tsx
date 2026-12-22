import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CornerDownLeft,
  Download,
  Eye,
  FileText,
  FolderPlus,
  Pencil,
  Plus,
  Search,
  Share2,
  Trash2,
  Upload,
  Video,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ui/toast";
import { Spinner } from "@/components/ui/primitives";
import { SplitSelectButton } from "@/components/ui/SplitButton";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { InlineMediaPreview } from "@/components/dev/InlineMediaPreview";
import {
  UploadingFilesList,
  type ActiveUploadItem,
} from "@/components/dev/PendingFilesList";
import { isUploadAborted } from "@/components/dev/fileInputUtils";
import {
  extractEmbeddedMediaRefs,
  PendingFilePreview,
  PortalDocContent,
} from "@/components/dev/PortalDocContent";
import {
  createPortalDocsArticleApi,
  createPortalDocsCategoryApi,
  deletePortalDocsArticleApi,
  deletePortalDocsMediaApi,
  downloadPortalDocsMediaApi,
  fetchPortalDocsMediaBlobUrlApi,
  getPortalDocsArticleApi,
  getPortalDocsArticlesApi,
  getPortalDocsCategoriesApi,
  updatePortalDocsArticleApi,
  uploadPortalDocsMediaApi,
} from "@/api/portalDocs";
import type {
  PortalDocStatus,
  PortalDocsArticleDetail,
  PortalDocsCategory,
  PortalDocsMedia,
} from "@/types/portalDocs";
import {
  formatBytes,
  formatTicketDate,
  isPreviewableMime,
  isVideoMime,
  roleLabel,
  ticketErrorDetail,
} from "@/components/dev/ticketUtils";

const ROLE_OPTIONS = [
  "admin",
  "operations",
  "developer",
  "instructor",
  "facilitator",
  "intern",
  "leader",
  "ambassador",
  "teacher",
  "student",
  "mentor",
  "organization",
  "coo",
  "storekeeper",
  "judge",
  "lms_author",
  "bd_partner",
] as const;

const STRUCTURED_TEMPLATE = `## What Changed
- 

## How to Use
1. 

## Notes
- `;

const INPUT_CLASS =
  "h-10 w-full rounded-[10px] border-2 border-border bg-transparent px-3 text-sm text-foreground outline-none focus:border-affair dark:focus:border-primary";
const LABEL_CLASS =
  "text-xs font-bold uppercase tracking-wider text-muted-foreground";

interface ParsedMarkdown {
  title?: string;
  summary?: string;
  category?: string;
  roles?: string[];
  body: string;
}

/** Parses optional YAML-like frontmatter block and returns metadata + markdown body. */
function parseMarkdownImport(raw: string): ParsedMarkdown {
  const normalized = raw.replace(/\r\n/g, "\n");
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) return { body: normalized.trim() };

  const header = match[1];
  const body = (match[2] ?? "").trim();
  const out: ParsedMarkdown = { body };

  for (const line of header.split("\n")) {
    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;
    const key = line.slice(0, colonIdx).trim().toLowerCase();
    const val = line.slice(colonIdx + 1).trim();
    if (!val) continue;
    if (key === "title") out.title = val.replace(/^["']|["']$/g, "");
    else if (key === "summary") out.summary = val.replace(/^["']|["']$/g, "");
    else if (key === "category") out.category = val.replace(/^["']|["']$/g, "");
    else if (key === "roles") {
      const cleaned = val.replace(/^\[|\]$/g, "");
      out.roles = cleaned
        .split(",")
        .map((r) => r.trim().replace(/^["']|["']$/g, "").toLowerCase())
        .filter(Boolean);
    }
  }
  return out;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function MediaBlock({
  media,
  canEdit,
  onDelete,
  deleting,
  onInsert,
}: {
  media: PortalDocsMedia;
  canEdit: boolean;
  onDelete: () => void;
  deleting: boolean;
  onInsert?: () => void;
}) {
  const toast = useToast();
  const previewable = isPreviewableMime(media.content_type);
  const loadBlobUrl = useCallback(
    () => fetchPortalDocsMediaBlobUrlApi(media.article_id, media.id),
    [media.article_id, media.id],
  );

  const handleDownload = async () => {
    try {
      await downloadPortalDocsMediaApi(media.article_id, media.id, media.file_name);
    } catch (e) {
      toast.error(ticketErrorDetail(e, "Download failed"));
    }
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-[10px] border border-border bg-[var(--sp-card-bg)] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          {isVideoMime(media.content_type) ? (
            <Video size={14} className="shrink-0 text-affair dark:text-primary" />
          ) : (
            <FileText size={14} className="shrink-0 text-affair dark:text-primary" />
          )}
          <span className="break-words font-semibold text-foreground">{media.file_name}</span>
          <span className="tabular-nums text-muted-foreground">
            {formatBytes(media.size_bytes)}
          </span>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {onInsert && (
            <button
              type="button"
              onClick={onInsert}
              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-primary px-2.5 text-xs font-semibold text-primary hover:bg-primary/10"
            >
              <CornerDownLeft size={13} /> Insert in article
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleDownload()}
            className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border px-2.5 text-xs font-medium text-foreground hover:border-primary"
          >
            <Download size={13} /> Download
          </button>
          {canEdit && (
            <button
              type="button"
              disabled={deleting}
              onClick={onDelete}
              aria-label={`Remove ${media.file_name}`}
              className="inline-flex h-8 items-center rounded-[10px] border border-rose-500/60 px-2 text-xs text-rose-600 hover:bg-rose-500/10 disabled:opacity-50 dark:text-rose-400"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>
      {previewable && !onInsert && (
        <InlineMediaPreview
          fileName={media.file_name}
          contentType={media.content_type}
          loadBlobUrl={loadBlobUrl}
        />
      )}
    </div>
  );
}

export default function PortalDocs() {
  const { roles } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as {
    slug?: string;
    create?: string;
    ticketId?: string;
    ticketNumber?: string;
  };

  const canAuthor = roles.some((r) => r === "developer" || r === "admin");

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("");
  const [searchText, setSearchText] = useState("");
  const debouncedSearch = useDebouncedValue(searchText, 250);
  const [mode, setMode] = useState<"reader" | "create" | "edit">(
    search.create === "1" && canAuthor ? "create" : "reader",
  );
  const [selectedSlug, setSelectedSlug] = useState<string | null>(search.slug ?? null);

  // Category creation
  const [addingCategory, setAddingCategory] = useState(false);
  const [addingEditorCategory, setAddingEditorCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const newEditorCatInputRef = useRef<HTMLInputElement>(null);

  // Editor form fields (direct on background)
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [docStatus, setDocStatus] = useState<PortalDocStatus>("published");
  const [isAllRoles, setIsAllRoles] = useState(false);
  const [visibleRoles, setVisibleRoles] = useState<string[]>([
    "operations",
    "admin",
    "developer",
  ]);
  const [contentMd, setContentMd] = useState("");
  const [linkedTicketIds, setLinkedTicketIds] = useState<string[]>(
    search.ticketId ? [search.ticketId] : [],
  );
  const [linkedTicketLabel, setLinkedTicketLabel] = useState<string>(
    search.ticketNumber ?? "",
  );
  const [pendingMediaFiles, setPendingMediaFiles] = useState<File[]>([]);
  const [pendingMediaProgress, setPendingMediaProgress] = useState<Record<number, number>>({});
  const [pendingMediaCanceled, setPendingMediaCanceled] = useState<Record<number, boolean>>({});
  const pendingCanceledRef = useRef<Set<number>>(new Set());
  const [activeMediaUploads, setActiveMediaUploads] = useState<ActiveUploadItem[]>([]);
  const mediaControllersRef = useRef<Map<string, AbortController>>(new Map());
  const pendingControllersRef = useRef<Map<number, AbortController>>(new Map());

  const cancelActiveMediaUpload = (id: string) => {
    mediaControllersRef.current.get(id)?.abort();
    mediaControllersRef.current.delete(id);
    setActiveMediaUploads((prev) =>
      prev.map((row) => (row.id === id ? { ...row, status: "canceled" } : row)),
    );
    window.setTimeout(() => {
      setActiveMediaUploads((prev) => prev.filter((row) => row.id !== id));
    }, 1500);
  };

  // Import Markdown modal
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const mdFileInputRef = useRef<HTMLInputElement>(null);
  const bodyTextareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const handleShareDoc = async (slug: string) => {
    const url = `${window.location.origin}/docs?slug=${encodeURIComponent(slug)}`;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      const ta = document.createElement("textarea");
      ta.value = url;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        copied = document.execCommand("copy");
      } catch {
        copied = false;
      }
      ta.remove();
    }
    if (copied) {
      setCopiedSlug(slug);
      if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => {
        setCopiedSlug((cur) => (cur === slug ? null : cur));
      }, 2000);
      toast.success("Link copied");
    } else {
      toast.error("Could not copy link");
    }
  };

  useEffect(() => {
    if (search.slug) {
      setSelectedSlug(search.slug);
      setMode("reader");
    } else if (search.create === "1" && canAuthor) {
      setMode("create");
      if (search.ticketId) setLinkedTicketIds([search.ticketId]);
      if (search.ticketNumber) setLinkedTicketLabel(search.ticketNumber);
    }
  }, [search.slug, search.create, search.ticketId, search.ticketNumber, canAuthor]);

  const { data: categories = [] } = useQuery({
    queryKey: ["portal-docs", "categories"],
    queryFn: getPortalDocsCategoriesApi,
  });

  const { data: articles = [], isLoading: articlesLoading } = useQuery({
    queryKey: ["portal-docs", "articles", selectedCategoryId, debouncedSearch],
    queryFn: () =>
      getPortalDocsArticlesApi({
        category_id: selectedCategoryId || undefined,
        q: debouncedSearch.trim() || undefined,
      }),
  });

  const effectiveSlug = selectedSlug ?? articles[0]?.slug ?? null;

  const { data: activeArticle, isLoading: detailLoading } = useQuery({
    queryKey: ["portal-docs", "detail", effectiveSlug ?? "none"],
    queryFn: () => getPortalDocsArticleApi(effectiveSlug!),
    enabled: !!effectiveSlug && mode !== "create",
  });

  const invalidateDocs = () => {
    void qc.invalidateQueries({ queryKey: ["portal-docs"] });
    void qc.invalidateQueries({ queryKey: ["dev-tickets"] });
  };

  const createCategoryMut = useMutation({
    mutationFn: (name: string) => createPortalDocsCategoryApi({ name }),
    onSuccess: (cat: PortalDocsCategory) => {
      invalidateDocs();
      setNewCategoryName("");
      setAddingCategory(false);
      setAddingEditorCategory(false);
      setCategoryId(cat.id);
      toast.success("Category created");
    },
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not create category")),
  });

  const saveArticleMut = useMutation({
    mutationFn: async () => {
      const payload = {
        title: title.trim(),
        summary: summary.trim() || null,
        category_id: categoryId || null,
        status: docStatus,
        is_all_roles: isAllRoles,
        visible_roles: isAllRoles ? [] : visibleRoles,
        content_md: contentMd,
        ticket_ids: linkedTicketIds,
      };
      const filesToUpload = [...pendingMediaFiles];
      if (filesToUpload.length > 0) {
        const init: Record<number, number> = {};
        filesToUpload.forEach((_, idx) => {
          init[idx] = 0;
        });
        setPendingMediaProgress(init);
        setPendingMediaCanceled({});
        pendingCanceledRef.current.clear();
      }
      const saved: PortalDocsArticleDetail =
        mode === "edit" && activeArticle
          ? await updatePortalDocsArticleApi(activeArticle.id, payload)
          : await createPortalDocsArticleApi(payload);

      const failedMedia: string[] = [];
      let canceledCount = 0;
      let rewrittenMd = contentMd;
      let changedMd = false;

      for (let idx = 0; idx < filesToUpload.length; idx += 1) {
        if (pendingCanceledRef.current.has(idx)) {
          canceledCount += 1;
          continue;
        }
        const file = filesToUpload[idx];
        const ctrl = new AbortController();
        pendingControllersRef.current.set(idx, ctrl);
        try {
          const uploaded = await uploadPortalDocsMediaApi(
            saved.id,
            file,
            (pct) => setPendingMediaProgress((prev) => ({ ...prev, [idx]: pct })),
            ctrl.signal,
          );
          const tokenRe = new RegExp(
            `(\\]\\()pending:${escapeRegExp(file.name)}(\\))`,
            "g",
          );
          if (tokenRe.test(rewrittenMd)) {
            rewrittenMd = rewrittenMd.replace(tokenRe, `$1media:${uploaded.id}$2`);
            changedMd = true;
          }
        } catch (err) {
          if (isUploadAborted(err)) {
            canceledCount += 1;
          } else {
            failedMedia.push(file.name);
          }
        } finally {
          pendingControllersRef.current.delete(idx);
        }
      }

      if (changedMd) {
        await updatePortalDocsArticleApi(saved.id, { content_md: rewrittenMd });
      }
      return { saved, failedMedia, canceledCount };
    },
    onSuccess: ({ saved, failedMedia, canceledCount }) => {
      invalidateDocs();
      setPendingMediaFiles([]);
      setPendingMediaProgress({});
      setPendingMediaCanceled({});
      setSelectedSlug(saved.slug);
      setMode("reader");
      void navigate({
        to: "/docs",
        search: { slug: saved.slug } as never,
        replace: true,
      });
      if (failedMedia.length > 0) {
        toast.error(`Saved, but failed media uploads: ${failedMedia.join(", ")}`);
      } else if (canceledCount > 0) {
        toast.success(`Saved (${canceledCount} upload canceled)`);
      } else {
        toast.success(docStatus === "published" ? "Published" : "Draft saved");
      }
    },
    onError: (e) => {
      setPendingMediaProgress({});
      setPendingMediaCanceled({});
      toast.error(ticketErrorDetail(e, "Could not save document"));
    },
  });

  const deleteArticleMut = useMutation({
    mutationFn: (id: string) => deletePortalDocsArticleApi(id),
    onSuccess: () => {
      invalidateDocs();
      setSelectedSlug(null);
      setMode("reader");
      void navigate({ to: "/docs", search: {} as never, replace: true });
      toast.success("Document deleted");
    },
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not delete document")),
  });

  const uploadMediaNowMut = useMutation({
    mutationFn: async ({ articleId, files }: { articleId: string; files: File[] }) => {
      const batch = files.map((file, idx) => ({
        file,
        item: {
          id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          size: file.size,
          percent: 0,
          status: "uploading" as const,
        },
      }));
      setActiveMediaUploads((prev) => [...prev, ...batch.map((b) => b.item)]);

      const failed: string[] = [];
      let canceledCount = 0;
      for (const { file, item } of batch) {
        const ctrl = new AbortController();
        mediaControllersRef.current.set(item.id, ctrl);
        try {
          await uploadPortalDocsMediaApi(
            articleId,
            file,
            (pct) => {
              setActiveMediaUploads((prev) =>
                prev.map((row) =>
                  row.id === item.id
                    ? { ...row, percent: pct, status: pct >= 100 ? "saving" : "uploading" }
                    : row,
                ),
              );
            },
            ctrl.signal,
          );
          setActiveMediaUploads((prev) => prev.filter((row) => row.id !== item.id));
        } catch (err) {
          if (isUploadAborted(err)) {
            canceledCount += 1;
          } else {
            failed.push(file.name);
            setActiveMediaUploads((prev) =>
              prev.map((row) => (row.id === item.id ? { ...row, status: "error" } : row)),
            );
            window.setTimeout(() => {
              setActiveMediaUploads((prev) => prev.filter((row) => row.id !== item.id));
            }, 2500);
          }
        } finally {
          mediaControllersRef.current.delete(item.id);
        }
      }
      return { failed, canceledCount };
    },
    onSuccess: ({ failed, canceledCount }) => {
      invalidateDocs();
      if (failed.length > 0) toast.error(`Failed uploads: ${failed.join(", ")}`);
      else if (canceledCount > 0) toast.success("Upload canceled");
      else toast.success("Media uploaded");
    },
    onError: (e) => toast.error(ticketErrorDetail(e, "Upload failed")),
  });

  const deleteMediaMut = useMutation({
    mutationFn: ({ articleId, mediaId }: { articleId: string; mediaId: string }) =>
      deletePortalDocsMediaApi(articleId, mediaId),
    onSuccess: () => {
      invalidateDocs();
      toast.success("Media removed");
    },
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not remove media")),
  });

  const insertEmbedAtCursor = (alt: string, token: string) => {
    const snippet = `\n![${alt}](${token})\n`;
    const ta = bodyTextareaRef.current;
    if (!ta) {
      setContentMd((prev) => `${prev}${prev.endsWith("\n") || !prev ? "" : "\n"}${snippet}`);
      return;
    }
    const start = ta.selectionStart ?? contentMd.length;
    const end = ta.selectionEnd ?? contentMd.length;
    const next = `${contentMd.slice(0, start)}${snippet}${contentMd.slice(end)}`;
    setContentMd(next);
    requestAnimationFrame(() => {
      ta.focus();
      const pos = start + snippet.length;
      ta.setSelectionRange(pos, pos);
    });
  };

  const startCreate = () => {
    setTitle("");
    setSummary("");
    setCategoryId(selectedCategoryId || categories[0]?.id || "");
    setDocStatus("published");
    setIsAllRoles(false);
    setVisibleRoles(["operations", "admin", "developer"]);
    setContentMd("");
    setLinkedTicketIds([]);
    setLinkedTicketLabel("");
    setPendingMediaFiles([]);
    setMode("create");
  };

  const startEdit = (article: PortalDocsArticleDetail) => {
    setTitle(article.title);
    setSummary(article.summary ?? "");
    setCategoryId(article.category_id ?? "");
    setDocStatus(article.status);
    setIsAllRoles(article.is_all_roles);
    setVisibleRoles(article.visible_roles ?? []);
    setContentMd(article.content_md ?? "");
    setLinkedTicketIds(article.linked_tickets.map((t) => t.id));
    setLinkedTicketLabel(
      article.linked_tickets.map((t) => t.ticket_number).join(", "),
    );
    setPendingMediaFiles([]);
    setMode("edit");
  };

  const applyImportedMarkdown = () => {
    if (!importText.trim()) return;
    const parsed = parseMarkdownImport(importText);
    if (parsed.title) setTitle(parsed.title);
    if (parsed.summary) setSummary(parsed.summary);
    if (parsed.category) {
      const match = categories.find(
        (c) =>
          c.name.toLowerCase() === parsed.category!.toLowerCase() ||
          c.slug.toLowerCase() === parsed.category!.toLowerCase(),
      );
      if (match) setCategoryId(match.id);
    }
    if (parsed.roles && parsed.roles.length > 0) {
      if (parsed.roles.includes("all")) {
        setIsAllRoles(true);
      } else {
        setIsAllRoles(false);
        setVisibleRoles(parsed.roles);
      }
    }
    setContentMd(parsed.body);
    setImportText("");
    setImportOpen(false);
    toast.success("Markdown imported");
  };

  const toggleRole = (role: string) => {
    setVisibleRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role],
    );
  };

  const groupedArticles = useMemo(() => {
    const groups = new Map<string, { name: string; items: typeof articles }>();
    for (const a of articles) {
      const key = a.category_id ?? "uncategorized";
      const name = a.category_name ?? "General";
      if (!groups.has(key)) groups.set(key, { name, items: [] });
      groups.get(key)!.items.push(a);
    }
    return Array.from(groups.values());
  }, [articles]);

  // Reader unembedded media (avoid duplicating anything embedded inline)
  const readerRefs = useMemo(
    () => extractEmbeddedMediaRefs(activeArticle?.content_md ?? ""),
    [activeArticle?.content_md],
  );
  const readerVideos = (activeArticle?.media ?? []).filter(
    (m) => isVideoMime(m.content_type) && !readerRefs.mediaIds.has(m.id),
  );
  const readerOtherMedia = (activeArticle?.media ?? []).filter(
    (m) => !isVideoMime(m.content_type) && !readerRefs.mediaIds.has(m.id),
  );

  // Live preview unembedded media
  const editorRefs = useMemo(() => extractEmbeddedMediaRefs(contentMd), [contentMd]);
  const savedEditorMedia = mode === "edit" && activeArticle ? activeArticle.media : [];
  const previewVideos = savedEditorMedia.filter(
    (m) => isVideoMime(m.content_type) && !editorRefs.mediaIds.has(m.id),
  );
  const previewOtherMedia = savedEditorMedia.filter(
    (m) => !isVideoMime(m.content_type) && !editorRefs.mediaIds.has(m.id),
  );
  const previewPendingVideos = pendingMediaFiles.filter(
    (f) => isVideoMime(f.type) && !editorRefs.pendingNames.has(f.name),
  );
  const previewPendingOther = pendingMediaFiles.filter(
    (f) => !isVideoMime(f.type) && !editorRefs.pendingNames.has(f.name),
  );
  const selectedCategoryName = categories.find((c) => c.id === categoryId)?.name ?? null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
          Documentation
        </h1>
        {canAuthor && (
          <div className="flex items-center gap-2">
            {mode !== "reader" && (
              <button
                type="button"
                onClick={() => setMode("reader")}
                className="inline-flex h-9 items-center rounded-[10px] border border-border px-3 text-xs font-semibold text-foreground hover:border-primary"
              >
                Back to Reader
              </button>
            )}
            <button
              type="button"
              onClick={startCreate}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-primary px-3.5 text-xs font-bold text-primary-foreground transition-opacity hover:opacity-90"
            >
              <Plus size={14} /> New Doc
            </button>
          </div>
        )}
      </div>

      {mode === "reader" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[270px_1fr]">
          {/* Left Navigation Sidebar */}
          <aside className="flex flex-col gap-4 rounded-[10px] border border-border bg-[var(--sp-card-bg)] p-4">
            <div className="relative">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search documentation"
                aria-label="Search documentation"
                className="h-9 w-full rounded-[10px] border-2 border-border bg-transparent pl-8 pr-3 text-xs text-foreground outline-none focus:border-affair dark:focus:border-primary"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className={LABEL_CLASS}>Categories</span>
                {canAuthor && (
                  <button
                    type="button"
                    onClick={() => setAddingCategory((v) => !v)}
                    aria-label="New category"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-affair hover:underline dark:text-primary"
                  >
                    <FolderPlus size={13} /> Add
                  </button>
                )}
              </div>
              {addingCategory && (
                <div className="flex items-center gap-1.5 py-1">
                  <input
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && newCategoryName.trim()) {
                        createCategoryMut.mutate(newCategoryName.trim());
                      }
                    }}
                    placeholder="Category name"
                    className="h-8 min-w-0 flex-1 rounded-[10px] border-2 border-border bg-transparent px-2 text-xs text-foreground outline-none focus:border-affair dark:focus:border-primary"
                  />
                  <button
                    type="button"
                    disabled={createCategoryMut.isPending || !newCategoryName.trim()}
                    onClick={() => createCategoryMut.mutate(newCategoryName.trim())}
                    className="h-8 rounded-[10px] bg-primary px-2.5 text-xs font-bold text-primary-foreground disabled:opacity-50"
                  >
                    Save
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => setSelectedCategoryId("")}
                className={cn(
                  "flex items-center justify-between rounded-[10px] px-2.5 py-1.5 text-left text-xs font-semibold transition-colors",
                  selectedCategoryId === ""
                    ? "border border-primary text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span>All Docs</span>
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={cn(
                    "flex items-center justify-between rounded-[10px] px-2.5 py-1.5 text-left text-xs font-semibold transition-colors",
                    selectedCategoryId === cat.id
                      ? "border border-primary text-primary"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span>{cat.name}</span>
                  <span className="tabular-nums text-muted-foreground">{cat.article_count}</span>
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-3 border-t border-border pt-3">
              {articlesLoading ? (
                <Spinner size="sm" className="py-6" />
              ) : groupedArticles.length === 0 ? (
                <p className="text-xs text-muted-foreground">No docs yet.</p>
              ) : (
                groupedArticles.map((group) => (
                  <div key={group.name} className="flex flex-col gap-1">
                    <span className={LABEL_CLASS}>{group.name}</span>
                    {group.items.map((a) => {
                      const active = a.slug === effectiveSlug;
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => {
                            setSelectedSlug(a.slug);
                            setMode("reader");
                            void navigate({
                              to: "/docs",
                              search: { slug: a.slug } as never,
                              replace: true,
                            });
                          }}
                          className={cn(
                            "flex flex-col gap-0.5 rounded-[10px] px-2.5 py-2 text-left text-xs transition-colors",
                            active
                              ? "border border-primary font-bold text-primary"
                              : "text-foreground hover:bg-muted",
                          )}
                        >
                          <span>{a.title}</span>
                          <span className="flex flex-wrap items-center gap-2 text-xs font-normal text-muted-foreground">
                            {a.status === "draft" && <span>Draft</span>}
                            {a.has_video && (
                              <span className="inline-flex items-center gap-1">
                                <Video size={11} /> Video
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </aside>

          {/* Right Reader Pane */}
          <div className="min-w-0">
            {detailLoading && <Spinner className="py-20" />}
            {!detailLoading && !activeArticle && (
              <div className="rounded-[10px] border border-border bg-[var(--sp-card-bg)] px-6 py-16 text-center">
                <p className="text-sm text-muted-foreground">
                  {canAuthor
                    ? "Select a document or create the first one."
                    : "No documents available for your role yet."}
                </p>
              </div>
            )}
            {!detailLoading && activeArticle && (
              <article className="flex flex-col gap-6 rounded-[10px] border border-border bg-[var(--sp-card-bg)] p-6">
                <header className="flex flex-col gap-3 border-b border-border pb-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-3">
                      {activeArticle.category_name && (
                        <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          {activeArticle.category_name}
                        </span>
                      )}
                      {activeArticle.status === "draft" && (
                        <span className="rounded-[10px] bg-affair px-2.5 py-0.5 text-xs font-semibold text-white">
                          Draft
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleShareDoc(activeArticle.slug)}
                        aria-label="Copy link to document"
                        title="Copy share link"
                        className={cn(
                          "inline-flex h-8 w-8 items-center justify-center rounded-[10px] border transition-colors",
                          copiedSlug === activeArticle.slug
                            ? "border-green-600/60 text-green-700 dark:text-green-400"
                            : "border-border text-muted-foreground hover:border-primary hover:text-foreground",
                        )}
                      >
                        {copiedSlug === activeArticle.slug ? (
                          <Check size={13} />
                        ) : (
                          <Share2 size={13} />
                        )}
                      </button>
                      {activeArticle.can_edit && (
                        <>
                          <button
                            type="button"
                            onClick={() => startEdit(activeArticle)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border px-2.5 text-xs font-semibold text-foreground hover:border-primary"
                          >
                            <Pencil size={12} /> Edit
                          </button>
                          <button
                            type="button"
                            disabled={deleteArticleMut.isPending}
                            onClick={() => {
                              if (window.confirm(`Delete "${activeArticle.title}"?`)) {
                                deleteArticleMut.mutate(activeArticle.id);
                              }
                            }}
                            className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-rose-500/60 px-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <h2 className="font-display text-2xl font-bold tracking-tight text-foreground">
                    {activeArticle.title}
                  </h2>

                  {activeArticle.summary && (
                    <p className="text-sm text-muted-foreground">{activeArticle.summary}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs tabular-nums text-muted-foreground">
                    <span>Updated {formatTicketDate(activeArticle.updated_at)}</span>
                    <span className="inline-flex items-center gap-1.5">
                      <Eye size={13} />
                      <span>
                        {activeArticle.is_all_roles
                          ? "All Roles"
                          : activeArticle.visible_roles.length > 0
                            ? activeArticle.visible_roles.map(roleLabel).join(", ")
                            : "Internal"}
                      </span>
                    </span>
                    {activeArticle.linked_tickets.map((t) => (
                      <Link
                        key={t.id}
                        to={canAuthor ? "/dev/backlog" : "/my-tickets"}
                        search={{ ticket: t.id } as never}
                        className="font-mono font-bold text-affair hover:underline dark:text-primary"
                      >
                        {t.ticket_number}
                      </Link>
                    ))}
                  </div>
                </header>

                {readerVideos.length > 0 && (
                  <div className="flex flex-col gap-3">
                    {readerVideos.map((m) => (
                      <MediaBlock
                        key={m.id}
                        media={m}
                        canEdit={activeArticle.can_edit}
                        deleting={deleteMediaMut.isPending}
                        onDelete={() => {
                          if (window.confirm(`Remove "${m.file_name}"?`)) {
                            deleteMediaMut.mutate({
                              articleId: activeArticle.id,
                              mediaId: m.id,
                            });
                          }
                        }}
                      />
                    ))}
                  </div>
                )}

                {activeArticle.content_md.trim() && (
                  <PortalDocContent
                    content={activeArticle.content_md}
                    media={activeArticle.media}
                  />
                )}

                {readerOtherMedia.length > 0 && (
                  <div className="flex flex-col gap-3 border-t border-border pt-4">
                    <h3 className={LABEL_CLASS}>Files</h3>
                    {readerOtherMedia.map((m) => (
                      <MediaBlock
                        key={m.id}
                        media={m}
                        canEdit={activeArticle.can_edit}
                        deleting={deleteMediaMut.isPending}
                        onDelete={() => {
                          if (window.confirm(`Remove "${m.file_name}"?`)) {
                            deleteMediaMut.mutate({
                              articleId: activeArticle.id,
                              mediaId: m.id,
                            });
                          }
                        }}
                      />
                    ))}
                  </div>
                )}
              </article>
            )}
          </div>
        </div>
      ) : (
        /* Full-width Side-by-Side Editor + Live Preview */
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
          {/* Left: Direct-on-background authoring form */}
          <div className="flex min-w-0 flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <h2 className="font-display text-lg font-bold text-foreground">
                {mode === "edit" ? "Edit Document" : "New Document"}
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setContentMd((prev) =>
                      prev.trim()
                        ? `${prev}\n\n${STRUCTURED_TEMPLATE}`
                        : STRUCTURED_TEMPLATE,
                    )
                  }
                  className="h-9 rounded-[10px] border border-border px-3 text-xs font-semibold text-foreground hover:border-primary"
                >
                  Insert structure
                </button>
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border px-3 text-xs font-semibold text-foreground hover:border-primary"
                >
                  <Upload size={13} /> Import Markdown
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label className={LABEL_CLASS} htmlFor="doc-title">
                  Title
                </label>
                <input
                  id="doc-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Document title"
                  className={INPUT_CLASS}
                />
              </div>

              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label className={LABEL_CLASS} htmlFor="doc-summary">
                  Summary
                </label>
                <input
                  id="doc-summary"
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Short one-line summary"
                  className={INPUT_CLASS}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className={LABEL_CLASS} htmlFor="doc-category">
                  Category
                </label>
                <SplitSelectButton
                  id="doc-category"
                  ariaLabel="Category"
                  value={categoryId}
                  onChange={setCategoryId}
                  options={[
                    { value: "", label: "Uncategorized" },
                    ...categories.map((c) => ({
                      value: c.id,
                      label: c.name,
                      meta: c.article_count,
                    })),
                  ]}
                  actionLabel={
                    <>
                      <Plus size={13} /> New
                    </>
                  }
                  onAction={() => {
                    setAddingEditorCategory(true);
                    requestAnimationFrame(() => newEditorCatInputRef.current?.focus());
                  }}
                />
                {addingEditorCategory && (
                  <div className="flex items-center gap-1.5 pt-1">
                    <input
                      ref={newEditorCatInputRef}
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && newCategoryName.trim()) {
                          e.preventDefault();
                          createCategoryMut.mutate(newCategoryName.trim());
                        } else if (e.key === "Escape") {
                          setAddingEditorCategory(false);
                          setNewCategoryName("");
                        }
                      }}
                      placeholder="New category name"
                      aria-label="New category name"
                      className="h-9 min-w-0 flex-1 rounded-[10px] border-2 border-border bg-transparent px-3 text-xs text-foreground outline-none focus:border-affair dark:focus:border-primary"
                    />
                    <button
                      type="button"
                      disabled={createCategoryMut.isPending || !newCategoryName.trim()}
                      onClick={() => createCategoryMut.mutate(newCategoryName.trim())}
                      className="h-9 shrink-0 rounded-[10px] bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50"
                    >
                      {createCategoryMut.isPending ? "Adding..." : "Add"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingEditorCategory(false);
                        setNewCategoryName("");
                      }}
                      className="h-9 shrink-0 rounded-[10px] border border-border px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label className={LABEL_CLASS} htmlFor="doc-status">
                  Status
                </label>
                <select
                  id="doc-status"
                  value={docStatus}
                  onChange={(e) => setDocStatus(e.target.value as PortalDocStatus)}
                  className={INPUT_CLASS}
                >
                  <option value="published">Published</option>
                  <option value="draft">Draft</option>
                </select>
              </div>

              {linkedTicketLabel && (
                <div className="flex items-center gap-2 sm:col-span-2">
                  <span className={LABEL_CLASS}>Linked Ticket</span>
                  <span className="rounded-[10px] border border-primary px-2 py-0.5 font-mono text-xs font-bold text-primary">
                    {linkedTicketLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setLinkedTicketIds([]);
                      setLinkedTicketLabel("");
                    }}
                    className="text-xs text-muted-foreground hover:text-rose-500"
                  >
                    Unlink
                  </button>
                </div>
              )}

              <div className="flex flex-col gap-2 sm:col-span-2">
                <span className={LABEL_CLASS}>Visible Roles</span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsAllRoles((v) => !v)}
                    className={cn(
                      "rounded-[10px] border px-2.5 py-1 text-xs font-semibold transition-colors",
                      isAllRoles
                        ? "border-affair bg-affair text-white"
                        : "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground",
                    )}
                  >
                    All Roles
                  </button>
                  {!isAllRoles &&
                    ROLE_OPTIONS.map((r) => {
                      const active = visibleRoles.includes(r);
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => toggleRole(r)}
                          className={cn(
                            "rounded-[10px] border px-2.5 py-1 text-xs font-semibold transition-colors",
                            active
                              ? "border-affair bg-affair text-white"
                              : "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground",
                          )}
                        >
                          {roleLabel(r)}
                        </button>
                      );
                    })}
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:col-span-2">
                <span className={LABEL_CLASS}>Video, Images &amp; PDFs</span>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={uploadMediaNowMut.isPending}
                    onClick={() => mediaInputRef.current?.click()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border px-3 text-xs font-semibold text-foreground hover:border-primary"
                  >
                    <Video size={14} />
                    {uploadMediaNowMut.isPending ? "Uploading..." : "Upload media"}
                  </button>
                  <input
                    ref={mediaInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? []);
                      e.target.value = "";
                      if (files.length === 0) return;
                      if (mode === "edit" && activeArticle) {
                        uploadMediaNowMut.mutate({ articleId: activeArticle.id, files });
                      } else {
                        setPendingMediaFiles((prev) => [...prev, ...files]);
                      }
                    }}
                  />
                </div>

                {pendingMediaFiles.length > 0 && (
                  <div className="flex flex-col gap-2">
                    {pendingMediaFiles.map((file, idx) => {
                      const pct = saveArticleMut.isPending ? pendingMediaProgress[idx] : undefined;
                      const isCanceled = Boolean(pendingMediaCanceled[idx]);
                      const hasProgress = typeof pct === "number";
                      return (
                        <div
                          key={`${file.name}-${file.lastModified}-${idx}`}
                          className={cn(
                            "flex flex-col gap-2 rounded-[10px] border bg-[var(--sp-card-bg)] p-2.5 text-xs",
                            hasProgress && !isCanceled ? "border-primary/40" : "border-border",
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex min-w-0 items-center gap-2 font-semibold text-foreground">
                              {isVideoMime(file.type) ? (
                                <Video size={13} className="shrink-0 text-affair dark:text-primary" />
                              ) : (
                                <FileText size={13} className="shrink-0 text-affair dark:text-primary" />
                              )}
                              <span className="break-words">{file.name}</span>
                              <span className="tabular-nums text-muted-foreground">
                                {formatBytes(file.size)}
                              </span>
                            </span>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {hasProgress &&
                                (isCanceled ? (
                                  <span className="text-muted-foreground">Canceled</span>
                                ) : (
                                  <>
                                    <span className="tabular-nums font-semibold text-primary">
                                      {pct >= 100 ? "Saving..." : `${pct}%`}
                                    </span>
                                    <button
                                      type="button"
                                      aria-label={`Cancel upload of ${file.name}`}
                                      onClick={() => {
                                        pendingCanceledRef.current.add(idx);
                                        pendingControllersRef.current.get(idx)?.abort();
                                        setPendingMediaCanceled((prev) => ({ ...prev, [idx]: true }));
                                      }}
                                      className="inline-flex items-center gap-1 rounded-[8px] border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:border-rose-500 hover:text-rose-600 dark:hover:text-rose-400"
                                    >
                                      <X size={11} /> Cancel
                                    </button>
                                  </>
                                ))}
                              {!hasProgress && (
                                <>
                                  <button
                                    type="button"
                                    disabled={saveArticleMut.isPending}
                                    onClick={() =>
                                      insertEmbedAtCursor(file.name, `pending:${file.name}`)
                                    }
                                    className="inline-flex h-7 items-center gap-1 rounded-[10px] border border-primary px-2 text-xs font-semibold text-primary hover:bg-primary/10 disabled:opacity-40"
                                  >
                                    <CornerDownLeft size={12} /> Insert in article
                                  </button>
                                  <button
                                    type="button"
                                    disabled={saveArticleMut.isPending}
                                    onClick={() =>
                                      setPendingMediaFiles((prev) =>
                                        prev.filter((_, i) => i !== idx),
                                      )
                                    }
                                    aria-label={`Remove ${file.name}`}
                                    className="rounded-[10px] p-1 text-muted-foreground hover:text-rose-500 disabled:opacity-40"
                                  >
                                    <X size={13} />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                          {hasProgress && !isCanceled && (
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-border">
                              <div
                                className="h-full rounded-full bg-primary transition-[width] duration-150"
                                style={{ width: `${Math.max(4, Math.min(100, pct))}%` }}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {activeMediaUploads.length > 0 && (
                  <UploadingFilesList
                    items={activeMediaUploads}
                    onCancel={cancelActiveMediaUpload}
                  />
                )}

                {mode === "edit" && activeArticle && activeArticle.media.length > 0 && (
                  <div className="flex flex-col gap-2">
                    {activeArticle.media.map((m) => (
                      <MediaBlock
                        key={m.id}
                        media={m}
                        canEdit
                        deleting={deleteMediaMut.isPending}
                        onInsert={() => insertEmbedAtCursor(m.file_name, `media:${m.id}`)}
                        onDelete={() => {
                          if (window.confirm(`Remove "${m.file_name}"?`)) {
                            deleteMediaMut.mutate({
                              articleId: activeArticle.id,
                              mediaId: m.id,
                            });
                          }
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label className={LABEL_CLASS} htmlFor="doc-body">
                  Content (Markdown)
                </label>
                <textarea
                  ref={bodyTextareaRef}
                  id="doc-body"
                  rows={16}
                  value={contentMd}
                  onChange={(e) => setContentMd(e.target.value)}
                  placeholder={STRUCTURED_TEMPLATE}
                  className="w-full rounded-[10px] border-2 border-border bg-transparent p-3 font-mono text-xs text-foreground outline-none focus:border-affair dark:focus:border-primary"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={saveArticleMut.isPending || title.trim().length < 2}
                onClick={() => saveArticleMut.mutate()}
                className="inline-flex h-10 items-center rounded-[10px] bg-primary px-5 text-xs font-bold text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {saveArticleMut.isPending
                  ? "Saving..."
                  : docStatus === "published"
                    ? "Save & Publish"
                    : "Save Draft"}
              </button>
              <button
                type="button"
                onClick={() => setMode("reader")}
                className="inline-flex h-10 items-center rounded-[10px] border border-border px-4 text-xs font-semibold text-foreground hover:border-primary"
              >
                Cancel
              </button>
            </div>
          </div>

          {/* Right: Live Side-by-Side Preview */}
          <div className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-6">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <span className={LABEL_CLASS}>Preview</span>
              <span className="rounded-[10px] border border-border px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                {docStatus === "published" ? "Published" : "Draft"}
              </span>
            </div>

            <article className="flex flex-col gap-6 rounded-[10px] border border-border bg-[var(--sp-card-bg)] p-6">
              <header className="flex flex-col gap-3 border-b border-border pb-4">
                {selectedCategoryName && (
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    {selectedCategoryName}
                  </span>
                )}
                <h2 className="font-display text-2xl font-bold tracking-tight text-foreground">
                  {title.trim() || "Untitled document"}
                </h2>
                {summary.trim() && (
                  <p className="text-sm text-muted-foreground">{summary.trim()}</p>
                )}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs tabular-nums text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <Eye size={13} />
                    <span>
                      {isAllRoles
                        ? "All Roles"
                        : visibleRoles.length > 0
                          ? visibleRoles.map(roleLabel).join(", ")
                          : "Internal"}
                    </span>
                  </span>
                  {linkedTicketLabel && (
                    <span className="font-mono font-bold text-affair dark:text-primary">
                      {linkedTicketLabel}
                    </span>
                  )}
                </div>
              </header>

              {(previewVideos.length > 0 || previewPendingVideos.length > 0) && (
                <div className="flex flex-col gap-3">
                  {previewVideos.map((m) => (
                    <MediaBlock
                      key={m.id}
                      media={m}
                      canEdit={false}
                      deleting={false}
                      onDelete={() => {}}
                    />
                  ))}
                  {previewPendingVideos.map((file, idx) => (
                    <PendingFilePreview
                      key={`${file.name}-${file.lastModified}-${idx}`}
                      file={file}
                    />
                  ))}
                </div>
              )}

              {contentMd.trim() ? (
                <PortalDocContent
                  content={contentMd}
                  media={savedEditorMedia}
                  pendingFiles={pendingMediaFiles}
                />
              ) : (
                <p className="text-sm text-muted-foreground">Start writing to preview.</p>
              )}

              {(previewOtherMedia.length > 0 || previewPendingOther.length > 0) && (
                <div className="flex flex-col gap-3 border-t border-border pt-4">
                  <h3 className={LABEL_CLASS}>Files</h3>
                  {previewOtherMedia.map((m) => (
                    <MediaBlock
                      key={m.id}
                      media={m}
                      canEdit={false}
                      deleting={false}
                      onDelete={() => {}}
                    />
                  ))}
                  {previewPendingOther.map((file, idx) => (
                    <PendingFilePreview
                      key={`${file.name}-${file.lastModified}-${idx}`}
                      file={file}
                    />
                  ))}
                </div>
              )}
            </article>
          </div>
        </div>
      )}

      {/* Subtle Import Markdown Modal */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Import Markdown"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setImportOpen(false);
          }}
        >
          <div className="flex w-full max-w-2xl flex-col gap-4 rounded-[10px] border border-border bg-background p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-foreground">
                Import Markdown
              </h3>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="rounded-[10px] p-1 text-muted-foreground hover:text-foreground"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => mdFileInputRef.current?.click()}
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border px-3 text-xs font-semibold text-foreground hover:border-primary"
              >
                <Upload size={13} /> Choose .md file
              </button>
              <input
                ref={mdFileInputRef}
                type="file"
                accept=".md,.markdown,.txt"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  const text = await file.text();
                  setImportText(text);
                }}
              />
            </div>
            <textarea
              rows={12}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={`---\ntitle: Feature Title\ncategory: Operations\nroles: [operations, admin, developer]\nsummary: Short summary\n---\n\n## What Changed\n- ...`}
              className="w-full rounded-[10px] border-2 border-border bg-transparent p-3 font-mono text-xs text-foreground outline-none focus:border-affair dark:focus:border-primary"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="h-9 rounded-[10px] border border-border px-4 text-xs font-semibold text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!importText.trim()}
                onClick={applyImportedMarkdown}
                className="h-9 rounded-[10px] bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-50"
              >
                Apply to Editor
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
