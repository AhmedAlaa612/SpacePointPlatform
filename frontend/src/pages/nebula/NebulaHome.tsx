import { useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Braces,
  Copy,
  FileText,
  FolderPlus,
  Image as ImageIcon,
  LayoutTemplate,
  Lock,
  Palette,
  Play,
  Plus,
  Presentation,
  QrCode,
  Search,
  Share2,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  createNebulaBrandKitApi,
  createNebulaDeckApi,
  createNebulaFolderApi,
  deleteNebulaBrandKitApi,
  deleteNebulaDeckApi,
  duplicateNebulaDeckApi,
  importNebulaJsonApi,
  importNebulaPdfApi,
  importNebulaPptxApi,
  listNebulaBrandKitsApi,
  listNebulaDecksPagedApi,
  listNebulaFoldersApi,
  uploadNebulaBrandKitLogoApi,
} from "@/api/nebula";
import { PaginationBar } from "@/components/ui/PaginationBar";
import { BUILTIN_LAYOUTS, cloneLayoutElements } from "@/features/nebula/layouts";
import { QrBuilderModal } from "@/features/nebula/QrBuilderModal";
import { ShareDeckModal } from "@/features/nebula/ShareDeckModal";
import { ScaledSlideBox } from "@/features/nebula/SlideRenderer";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/context/AuthContext";
import { DEFAULT_PAGE_SIZE } from "@/types/pagination";
import {
  NEBULA_FORMATS,
  type DeckFormat,
  type NebulaBrandKit,
  type NebulaDeckSummary,
} from "@/types/nebula";
import { getErrorMessage } from "@/lib/utils";
import { UploadProgressBar, isUploadCanceled } from "@/components/ui/UploadProgressBar";

const AI_PROMPT = `# Nebula by SpacePoint: slide builder prompt

Return ONE JSON object and nothing else:
{
  "format": "spacepoint-nebula",
  "version": 2,
  "title": "Lesson Title",
  "size": "16:9",
  "slides": [
    {
      "type": "canvas",
      "title": "Slide Title",
      "notes": "Instructor speaker notes",
      "els": [
        { "k": "badge", "text": "KEY IDEA", "x": 96, "y": 80, "w": 220, "h": 46, "fill": "#653F84", "color": "#FFFFFF", "size": 22, "b": true, "al": "c" },
        { "k": "text", "text": "Clear main idea", "x": 96, "y": 160, "w": 1200, "h": 120, "size": 64, "b": true, "color": "#FFFFFF", "al": "l" }
      ]
    },
    { "type": "question", "kind": "choice", "title": "Quick check?", "options": [{"text": "A", "correct": true}, {"text": "B", "correct": false}] }
  ]
}`;

type PresModalStep = "choose" | "template" | "ai" | "import";

function StatusBadge({ status }: { status: string }) {
  if (status === "approved") {
    return (
      <span className="px-2 py-0.5 text-xs font-medium rounded-[10px] border border-green-600/30 bg-green-500/15 text-green-600">
        Approved
      </span>
    );
  }
  if (status === "in_review") {
    return (
      <span className="px-2 py-0.5 text-xs font-medium rounded-[10px] border border-affair/40 bg-affair/15 text-primary">
        In review
      </span>
    );
  }
  return (
    <span className="px-2 py-0.5 text-xs font-medium rounded-[10px] border border-border bg-secondary text-muted-foreground">
      Draft
    </span>
  );
}

export default function NebulaHome() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { activeRole, user } = useAuth();

  const canManageBrandKits = Boolean(
    activeRole === "admin" ||
      activeRole === "operations" ||
      (activeRole === "organization" &&
        (user?.org_role === "owner" ||
          user?.org_role === "coordinator" ||
          user?.org_roles?.includes("owner") ||
          user?.org_roles?.includes("coordinator"))),
  );

  const [scope, setScope] = useState<"all" | "mine" | "assigned" | "templates">("all");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [folderId, setFolderId] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  // Create Presentation multi-step modal
  const [presModalOpen, setPresModalOpen] = useState(false);
  const [presStep, setPresStep] = useState<PresModalStep>("choose");

  // Other modals
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [jsonTitle, setJsonTitle] = useState("");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importTitle, setImportTitle] = useState("");
  const [importPptxMode, setImportPptxMode] = useState<"editable" | "visual">("editable");
  const [importUploadPct, setImportUploadPct] = useState<number | null>(null);
  const importAbortRef = useRef<AbortController | null>(null);
  const [brandModalOpen, setBrandModalOpen] = useState(false);
  const [newBrandName, setNewBrandName] = useState("");
  const [newBrandBg, setNewBrandBg] = useState("#231134");
  const [newBrandAccent, setNewBrandAccent] = useState("#A880FF");
  const [newBrandDefault, setNewBrandDefault] = useState(false);
  const [shareDeck, setShareDeck] = useState<NebulaDeckSummary | null>(null);
  const [dupTarget, setDupTarget] = useState<NebulaDeckSummary | null>(null);
  const [dupTitle, setDupTitle] = useState("");
  const [dupBrandId, setDupBrandId] = useState("");

  const decksQuery = useQuery({
    queryKey: ["nebula-decks", scope, debouncedSearch, folderId, statusFilter, page, pageSize],
    queryFn: () =>
      listNebulaDecksPagedApi({
        scope,
        q: debouncedSearch || undefined,
        folder_id: folderId || undefined,
        status: statusFilter,
        page,
        page_size: pageSize,
      }),
    placeholderData: keepPreviousData,
  });

  const templatesQuery = useQuery({
    queryKey: ["nebula-decks-templates-picker"],
    queryFn: () => listNebulaDecksPagedApi({ scope: "templates", page: 1, page_size: 24 }),
    enabled: presModalOpen && presStep === "template",
  });

  const foldersQuery = useQuery({
    queryKey: ["nebula-folders"],
    queryFn: listNebulaFoldersApi,
  });

  const brandsQuery = useQuery({
    queryKey: ["nebula-brand-kits"],
    queryFn: listNebulaBrandKitsApi,
    enabled: canManageBrandKits || Boolean(dupTarget),
  });

  const createMut = useMutation({
    mutationFn: (payload: {
      title: string;
      format: DeckFormat;
      is_template?: boolean;
      slides_json?: Parameters<typeof createNebulaDeckApi>[0]["slides_json"];
    }) =>
      createNebulaDeckApi({
        title: payload.title,
        format: payload.format,
        folder_id: folderId || null,
        is_template: payload.is_template,
        slides_json: payload.slides_json,
      }),
    onSuccess: (created) => {
      setPresModalOpen(false);
      qc.invalidateQueries({ queryKey: ["nebula-decks"] });
      qc.invalidateQueries({ queryKey: ["nebula-folders"] });
      navigate({ to: "/nebula/$deckId/edit", params: { deckId: created.id } });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const importMut = useMutation({
    mutationFn: () =>
      importNebulaJsonApi({
        title: jsonTitle.trim() || undefined,
        payload: jsonText,
        folder_id: folderId || null,
      }),
    onSuccess: (created) => {
      setPresModalOpen(false);
      setJsonText("");
      setJsonTitle("");
      qc.invalidateQueries({ queryKey: ["nebula-decks"] });
      navigate({ to: "/nebula/$deckId/edit", params: { deckId: created.id } });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const importFileMut = useMutation({
    mutationFn: async () => {
      if (!importFile) throw new Error("Choose a .pptx or .pdf file first.");
      const ctrl = new AbortController();
      importAbortRef.current = ctrl;
      setImportUploadPct(0);
      const isPdf = importFile.name.toLowerCase().endsWith(".pdf");
      if (isPdf) {
        return importNebulaPdfApi({
          file: importFile,
          title: importTitle.trim() || undefined,
          folder_id: folderId || null,
          onProgress: (pct) => setImportUploadPct(pct),
          signal: ctrl.signal,
        });
      }
      return importNebulaPptxApi({
        file: importFile,
        title: importTitle.trim() || undefined,
        folder_id: folderId || null,
        mode: importPptxMode,
        onProgress: (pct) => setImportUploadPct(pct),
        signal: ctrl.signal,
      });
    },
    onSuccess: (created) => {
      setPresModalOpen(false);
      setImportFile(null);
      setImportTitle("");
      qc.invalidateQueries({ queryKey: ["nebula-decks"] });
      toast.success("Imported file into Nebula");
      navigate({ to: "/nebula/$deckId/edit", params: { deckId: created.id } });
    },
    onError: (err) => {
      if (!isUploadCanceled(err)) toast.error(getErrorMessage(err));
    },
    onSettled: () => {
      importAbortRef.current = null;
      setImportUploadPct(null);
    },
  });

  const dupMut = useMutation({
    mutationFn: (opts?: { deckId: string; title?: string; brandId?: string | null }) =>
      duplicateNebulaDeckApi(opts?.deckId ?? dupTarget!.id, {
        title: (opts?.title ?? dupTitle.trim()) || undefined,
        apply_brand_kit_id: opts?.brandId !== undefined ? opts.brandId : dupBrandId || null,
        folder_id: folderId || null,
      }),
    onSuccess: (copy) => {
      setDupTarget(null);
      setPresModalOpen(false);
      qc.invalidateQueries({ queryKey: ["nebula-decks"] });
      toast.success("Created editable copy");
      navigate({ to: "/nebula/$deckId/edit", params: { deckId: copy.id } });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteNebulaDeckApi(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["nebula-decks"] });
      qc.invalidateQueries({ queryKey: ["nebula-folders"] });
      toast.success("Presentation deleted");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const folderMut = useMutation({
    mutationFn: () => createNebulaFolderApi({ name: folderName.trim() }),
    onSuccess: () => {
      setFolderModalOpen(false);
      setFolderName("");
      qc.invalidateQueries({ queryKey: ["nebula-folders"] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const brandCreateMut = useMutation({
    mutationFn: () =>
      createNebulaBrandKitApi({
        name: newBrandName.trim(),
        is_default: newBrandDefault,
        tokens_json: {
          bg: newBrandBg,
          panel: "#2D203C",
          deep: "#1A0F26",
          ink: "#FFFFFF",
          muted: "#D6C7E1",
          accent: newBrandAccent,
          cta: "#653F84",
          border: "#653F84",
        },
      }),
    onSuccess: () => {
      setNewBrandName("");
      setNewBrandDefault(false);
      qc.invalidateQueries({ queryKey: ["nebula-brand-kits"] });
      toast.success("Brand kit saved");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const items = decksQuery.data?.items ?? [];
  const folders = foldersQuery.data ?? [];
  const brandKits = brandsQuery.data ?? [];
  const starterSlides16x9 = BUILTIN_LAYOUTS.filter((l) => l.format === "16:9");
  const savedTemplates = templatesQuery.data?.items ?? [];

  const openPresentationModal = () => {
    setPresStep("choose");
    setPresModalOpen(true);
  };

  return (
    <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Quick Create (4 core options) */}
      <section className="relative overflow-hidden p-6 pb-20 rounded-[10px] bg-[#231134] text-white space-y-4">
        <img
          src="/space-logo-white.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none absolute bottom-0 right-6 w-48 sm:w-64 opacity-10"
        />
        <div className="relative z-10 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-xl font-bold tracking-tight">What will you design today?</h1>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={openPresentationModal}
              className="flex flex-col items-start gap-1.5 p-4 rounded-[10px] bg-primary text-[#140D21] text-left hover:opacity-90"
            >
              <Presentation className="w-5 h-5" />
              <span className="text-sm font-bold">Presentation</span>
              <span className="text-xs opacity-80">Blank, template, AI, or import</span>
            </button>
            <button
              type="button"
              onClick={() => createMut.mutate({ title: "Untitled Social Post", format: "1:1" })}
              disabled={createMut.isPending}
              className="flex flex-col items-start gap-1.5 p-4 rounded-[10px] bg-[#2D203C] border border-affair text-white text-left hover:border-primary"
            >
              <ImageIcon className="w-5 h-5" />
              <span className="text-sm font-semibold">Social</span>
              <span className="text-xs text-[#D6C7E1] tabular-nums">1:1 post</span>
            </button>
            <button
              type="button"
              onClick={() => createMut.mutate({ title: "Untitled A4 Flyer", format: "a4" })}
              disabled={createMut.isPending}
              className="flex flex-col items-start gap-1.5 p-4 rounded-[10px] bg-[#2D203C] border border-affair text-white text-left hover:border-primary"
            >
              <FileText className="w-5 h-5" />
              <span className="text-sm font-semibold">Flyer</span>
              <span className="text-xs text-[#D6C7E1] tabular-nums">A4 print poster</span>
            </button>
            <button
              type="button"
              onClick={() => setQrModalOpen(true)}
              className="flex flex-col items-start gap-1.5 p-4 rounded-[10px] bg-[#2D203C] border border-affair text-white text-left hover:border-primary"
            >
              <QrCode className="w-5 h-5" />
              <span className="text-sm font-semibold">QR Code</span>
              <span className="text-xs text-[#D6C7E1]">Link, book, or game</span>
            </button>
          </div>
        </div>
      </section>

      {/* Search + Scope Tabs + Filters (never nested inside empty state) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", "All Designs"],
                ["assigned", "Assigned to My Sessions"],
                ["mine", "My Drafts"],
                ["templates", "Templates"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setScope(k);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-[10px] border text-xs font-medium transition-colors ${
                  scope === k
                    ? "bg-affair text-white border-affair"
                    : "bg-card text-foreground border-border hover:border-primary"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial justify-end">
            <div className="relative flex-1 min-w-[220px] max-w-xs">
              <Search className="w-4 h-4 text-muted-foreground pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search presentations, flyers"
                className="w-full h-9 pl-9 pr-3 text-sm"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by status"
              className="h-9 w-auto px-3 text-xs"
            >
              <option value="all">Any status</option>
              <option value="draft">Draft</option>
              <option value="in_review">In review</option>
              <option value="approved">Approved</option>
            </select>

            <button
              type="button"
              onClick={() => setFolderModalOpen(true)}
              className="h-9 px-3 inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-card text-xs font-medium hover:border-primary"
            >
              <FolderPlus className="w-4 h-4" />
              <span>Folder</span>
            </button>

            {canManageBrandKits && (
              <button
                type="button"
                onClick={() => setBrandModalOpen(true)}
                className="h-9 px-3 inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-card text-xs font-medium hover:border-primary"
              >
                <Palette className="w-4 h-4" />
                <span>Brand Kits</span>
              </button>
            )}
          </div>
        </div>

        {folders.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setFolderId("");
                setPage(1);
              }}
              className={`px-2.5 py-1 rounded-[10px] border text-xs ${
                folderId === ""
                  ? "bg-secondary border-primary font-medium"
                  : "bg-card border-border text-muted-foreground hover:border-primary"
              }`}
            >
              All folders
            </button>
            {folders.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setFolderId(f.id);
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-[10px] border text-xs tabular-nums ${
                  folderId === f.id
                    ? "bg-secondary border-primary font-medium"
                    : "bg-card border-border text-muted-foreground hover:border-primary"
                }`}
              >
                {f.name} ({f.deck_count})
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Deck Grid */}
      {decksQuery.isLoading ? (
        <div className="p-12 text-center text-xs text-muted-foreground">Loading designs</div>
      ) : items.length === 0 ? (
        <div className="p-12 rounded-[10px] border border-dashed border-border bg-card text-center space-y-3">
          <p className="text-sm font-medium">No designs found</p>
          <button
            type="button"
            onClick={openPresentationModal}
            className="h-9 px-4 rounded-[10px] bg-affair text-white text-xs font-semibold"
          >
            Create presentation
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((deck) => (
            <div
              key={deck.id}
              className="rounded-[10px] border border-border bg-card hover:border-primary transition-colors overflow-hidden flex flex-col"
            >
              <div
                onClick={() =>
                  deck.can_edit
                    ? navigate({ to: "/nebula/$deckId/edit", params: { deckId: deck.id } })
                    : navigate({ to: "/nebula/$deckId/present", params: { deckId: deck.id } })
                }
                className="aspect-video bg-[#231134] border-b border-border p-4 flex flex-col justify-between cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded-[10px] bg-[#2D203C] border border-affair text-[#D6C7E1] text-xs font-mono tabular-nums">
                    {NEBULA_FORMATS[deck.format]?.short ?? deck.format}
                  </span>
                  <span className="px-2 py-0.5 rounded-[10px] bg-[#140D21] text-[#D6C7E1] text-xs tabular-nums">
                    {deck.slide_count} {deck.slide_count === 1 ? "slide" : "slides"}
                  </span>
                </div>
                <div className="text-white text-base font-bold leading-snug">{deck.title}</div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {deck.is_locked && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] bg-rose-500/20 text-rose-300 border border-rose-500/40">
                      <Lock className="w-3 h-3" /> Locked
                    </span>
                  )}
                  {!deck.can_edit && (
                    <span className="px-2 py-0.5 rounded-[10px] bg-[#2D203C] text-[#D6C7E1] border border-affair">
                      Fixed (Present only)
                    </span>
                  )}
                  {deck.organization_name && deck.organization_name !== "SpacePoint" && (
                    <span className="px-2 py-0.5 rounded-[10px] bg-[#2D203C] text-primary border border-affair">
                      {deck.organization_name}
                    </span>
                  )}
                </div>
              </div>

              <div className="p-3.5 space-y-3 flex-1 flex flex-col justify-between">
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={deck.status} />
                  {deck.brand_kit_name && (
                    <span className="px-2 py-0.5 rounded-[10px] border border-border bg-secondary text-xs text-muted-foreground">
                      {deck.brand_kit_name}
                    </span>
                  )}
                  {deck.attachments.slice(0, 2).map((a) => (
                    <span
                      key={a.id}
                      className="px-2 py-0.5 rounded-[10px] border border-border bg-background text-xs text-muted-foreground"
                    >
                      {a.scope_label}
                    </span>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border">
                  <button
                    type="button"
                    onClick={() =>
                      navigate({ to: "/nebula/$deckId/present", params: { deckId: deck.id } })
                    }
                    className="h-8 px-2.5 inline-flex items-center gap-1 rounded-[10px] bg-affair text-white text-xs font-medium hover:opacity-90"
                  >
                    <Play className="w-3.5 h-3.5" /> Present
                  </button>
                  {deck.can_edit ? (
                    <button
                      type="button"
                      onClick={() =>
                        navigate({ to: "/nebula/$deckId/edit", params: { deckId: deck.id } })
                      }
                      className="h-8 px-2.5 rounded-[10px] border border-border bg-background text-xs font-medium hover:border-primary"
                    >
                      Edit
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setDupTarget(deck);
                        setDupTitle(`${deck.title} (My Copy)`);
                        setDupBrandId("");
                      }}
                      className="h-8 px-2.5 inline-flex items-center gap-1 rounded-[10px] border border-border bg-background text-xs font-medium hover:border-primary"
                    >
                      <Copy className="w-3.5 h-3.5" /> Duplicate &amp; Edit
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShareDeck(deck)}
                    className="h-8 px-2 inline-flex items-center rounded-[10px] border border-border bg-background hover:border-primary"
                    aria-label="Share"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                  </button>
                  {deck.can_delete && (
                    <button
                      type="button"
                      onClick={() => deleteMut.mutate(deck.id)}
                      className="h-8 px-2 ml-auto inline-flex items-center rounded-[10px] border border-border bg-background text-rose-500 hover:border-rose-500"
                      aria-label="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {decksQuery.data && (
        <PaginationBar
          page={decksQuery.data.page}
          pageSize={decksQuery.data.page_size}
          total={decksQuery.data.total}
          totalPages={decksQuery.data.total_pages}
          onPageChange={setPage}
          onPageSizeChange={(sz) => {
            setPageSize(sz);
            setPage(1);
          }}
        />
      )}

      {/* Create Presentation Modal (Blank / Template / Use AI / Import) */}
      {presModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-[10px] bg-card border border-border p-5 space-y-5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {presStep !== "choose" && (
                  <button
                    type="button"
                    onClick={() => setPresStep("choose")}
                    className="h-8 px-2.5 rounded-[10px] border border-border bg-background font-medium hover:border-primary"
                  >
                    Back
                  </button>
                )}
                <h2 className="text-base font-semibold">
                  {presStep === "choose" && "New Presentation"}
                  {presStep === "template" && "Start from a Template"}
                  {presStep === "ai" && "Create with AI JSON"}
                  {presStep === "import" && "Import PPTX or PDF"}
                </h2>
              </div>
              <button type="button" onClick={() => setPresModalOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>

            {presStep === "choose" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={createMut.isPending}
                  onClick={() => createMut.mutate({ title: "Untitled Presentation", format: "16:9" })}
                  className="p-4 rounded-[10px] border border-border bg-background hover:border-primary text-left space-y-1.5"
                >
                  <Plus className="w-5 h-5 text-primary" />
                  <div className="text-sm font-semibold">Blank Presentation</div>
                  <p className="text-muted-foreground">Start with a clean 16:9 canvas and add slides as you go.</p>
                </button>
                <button
                  type="button"
                  onClick={() => setPresStep("template")}
                  className="p-4 rounded-[10px] border border-border bg-background hover:border-primary text-left space-y-1.5"
                >
                  <LayoutTemplate className="w-5 h-5 text-primary" />
                  <div className="text-sm font-semibold">From Template</div>
                  <p className="text-muted-foreground">Pick a saved team template or a SpacePoint starter layout.</p>
                </button>
                <button
                  type="button"
                  onClick={() => setPresStep("ai")}
                  className="p-4 rounded-[10px] border border-border bg-background hover:border-primary text-left space-y-1.5"
                >
                  <Braces className="w-5 h-5 text-primary" />
                  <div className="text-sm font-semibold">Use AI (JSON)</div>
                  <p className="text-muted-foreground">Copy our prompt, generate slides externally, and paste the JSON.</p>
                </button>
                <button
                  type="button"
                  onClick={() => setPresStep("import")}
                  className="p-4 rounded-[10px] border border-border bg-background hover:border-primary text-left space-y-1.5"
                >
                  <Upload className="w-5 h-5 text-primary" />
                  <div className="text-sm font-semibold">Import PPTX / PDF</div>
                  <p className="text-muted-foreground">Bring in an existing PowerPoint deck or PDF slides.</p>
                </button>
              </div>
            )}

            {presStep === "template" && (
              <div className="space-y-4">
                {savedTemplates.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-semibold text-muted-foreground uppercase tracking-wider">
                      Team Templates
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {savedTemplates.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => dupMut.mutate({ deckId: tpl.id, title: tpl.title, brandId: null })}
                          className="p-3.5 rounded-[10px] border border-border bg-background hover:border-primary text-left space-y-1"
                        >
                          <div className="text-sm font-semibold">{tpl.title}</div>
                          <div className="text-muted-foreground tabular-nums">
                            {tpl.slide_count} slides
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="font-semibold text-muted-foreground uppercase tracking-wider">
                    Starter Layouts (16:9)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {starterSlides16x9.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={createMut.isPending}
                        onClick={() =>
                          createMut.mutate({
                            title: preset.name,
                            format: "16:9",
                            slides_json: [
                              {
                                id: `s_${Math.random().toString(36).slice(2, 9)}`,
                                type: "canvas",
                                title: preset.name,
                                bg: preset.bg,
                                els: cloneLayoutElements(preset.elements_json),
                              },
                            ],
                          })
                        }
                        className="rounded-[10px] border border-border bg-background hover:border-primary overflow-hidden text-left"
                      >
                        <div className="aspect-video w-full">
                          <ScaledSlideBox
                            slide={{
                              id: preset.id,
                              type: "canvas",
                              title: preset.name,
                              bg: preset.bg,
                              els: cloneLayoutElements(preset.elements_json),
                            }}
                            format="16:9"
                            themeKey="workshop"
                            showLogo={false}
                            className="w-full h-full"
                          />
                        </div>
                        <div className="p-2.5 border-t border-border font-semibold">{preset.name}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {presStep === "ai" && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    value={jsonTitle}
                    onChange={(e) => setJsonTitle(e.target.value)}
                    placeholder="Optional deck title override"
                    className="flex-1 min-w-[200px] h-9 px-3 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(AI_PROMPT);
                      toast.success("Copied AI slide builder prompt");
                    }}
                    className="h-9 px-3 rounded-[10px] bg-primary text-[#140D21] font-semibold"
                  >
                    Copy Prompt
                  </button>
                </div>
                <textarea
                  rows={10}
                  value={jsonText}
                  onChange={(e) => setJsonText(e.target.value)}
                  placeholder='Paste JSON starting with { "slides": [...] }'
                  className="w-full p-3 font-mono text-xs"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPresModalOpen(false)}
                    className="h-9 px-3 rounded-[10px] border border-border font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!jsonText.trim() || importMut.isPending}
                    onClick={() => importMut.mutate()}
                    className="h-9 px-4 rounded-[10px] bg-affair text-white font-semibold disabled:opacity-40"
                  >
                    {importMut.isPending ? "Importing" : "Import Deck"}
                  </button>
                </div>
              </div>
            )}

            {presStep === "import" && (
              <div className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-muted-foreground font-medium">File (.pptx or .pdf)</span>
                  <input
                    type="file"
                    accept=".pptx,.ppt,.pdf"
                    onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                    className="w-full p-2.5"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-muted-foreground font-medium">Title override (optional)</span>
                  <input
                    type="text"
                    value={importTitle}
                    onChange={(e) => setImportTitle(e.target.value)}
                    placeholder="Defaults to filename"
                    className="w-full h-9 px-3"
                  />
                </label>
                {importFile && !importFile.name.toLowerCase().endsWith(".pdf") && (
                  <div className="space-y-1.5">
                    <span className="text-muted-foreground font-medium block">PPTX import mode</span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setImportPptxMode("editable")}
                        className={`h-9 px-3 rounded-[10px] border font-medium ${
                          importPptxMode === "editable"
                            ? "border-primary bg-secondary text-foreground"
                            : "border-border bg-background text-muted-foreground"
                        }`}
                      >
                        Editable (python-pptx)
                      </button>
                      <button
                        type="button"
                        onClick={() => setImportPptxMode("visual")}
                        className={`h-9 px-3 rounded-[10px] border font-medium ${
                          importPptxMode === "visual"
                            ? "border-primary bg-secondary text-foreground"
                            : "border-border bg-background text-muted-foreground"
                        }`}
                      >
                        Exact Visual (LibreOffice)
                      </button>
                    </div>
                  </div>
                )}
                {importUploadPct !== null && importFile && (
                  <UploadProgressBar
                    label={importFile.name}
                    percent={importUploadPct}
                    onCancel={() => importAbortRef.current?.abort()}
                  />
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      importAbortRef.current?.abort();
                      setPresModalOpen(false);
                    }}
                    className="h-9 px-3 rounded-[10px] border border-border font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!importFile || importFileMut.isPending}
                    onClick={() => importFileMut.mutate()}
                    className="h-9 px-4 rounded-[10px] bg-affair text-white font-semibold disabled:opacity-40"
                  >
                    {importFileMut.isPending ? "Importing" : "Import Deck"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Folder Modal */}
      {folderModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-[10px] bg-card border border-border p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">New Folder</h2>
              <button type="button" onClick={() => setFolderModalOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              placeholder="Folder name"
              className="w-full h-10 px-3 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFolderModalOpen(false)}
                className="h-9 px-3 rounded-[10px] border border-border text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!folderName.trim() || folderMut.isPending}
                onClick={() => folderMut.mutate()}
                className="h-9 px-4 rounded-[10px] bg-affair text-white text-xs font-semibold disabled:opacity-40"
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Brand Kits Modal (Ops/Admin/Org Managers only) */}
      {brandModalOpen && canManageBrandKits && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-xl max-h-[85vh] overflow-y-auto rounded-[10px] bg-card border border-border p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Brand Kits</h2>
              <button type="button" onClick={() => setBrandModalOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              {brandKits.map((kit: NebulaBrandKit) => (
                <div
                  key={kit.id}
                  className="p-3.5 rounded-[10px] border border-border bg-background flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3">
                    {kit.logo_url ? (
                      <img src={kit.logo_url} alt={kit.name} className="h-8 w-auto object-contain" />
                    ) : (
                      <div
                        className="w-8 h-8 rounded-[10px] border border-border"
                        style={{ backgroundColor: kit.tokens_json?.bg || "#231134" }}
                      />
                    )}
                    <div>
                      <div className="text-xs font-semibold">{kit.name}</div>
                      {kit.is_default && (
                        <span className="text-xs text-green-600 font-medium">Default</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="h-8 px-2.5 inline-flex items-center rounded-[10px] border border-border bg-card text-xs cursor-pointer hover:border-primary">
                      Upload Logo
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          try {
                            await uploadNebulaBrandKitLogoApi(kit.id, f);
                            qc.invalidateQueries({ queryKey: ["nebula-brand-kits"] });
                            toast.success("Logo updated");
                          } catch (err) {
                            toast.error(getErrorMessage(err));
                          }
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await deleteNebulaBrandKitApi(kit.id);
                          qc.invalidateQueries({ queryKey: ["nebula-brand-kits"] });
                        } catch (err) {
                          toast.error(getErrorMessage(err));
                        }
                      }}
                      className="h-8 px-2 rounded-[10px] border border-border text-rose-500 hover:border-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-4 border-t border-border space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Add Brand Kit
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newBrandName}
                  onChange={(e) => setNewBrandName(e.target.value)}
                  placeholder="Kit name"
                  className="sm:col-span-3 h-9 px-3 text-xs"
                />
                <label className="flex items-center gap-2 text-xs">
                  <span className="text-muted-foreground">Background</span>
                  <input
                    type="color"
                    value={newBrandBg}
                    onChange={(e) => setNewBrandBg(e.target.value)}
                    className="w-9 h-8 rounded-[10px] border border-border cursor-pointer"
                  />
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <span className="text-muted-foreground">Accent</span>
                  <input
                    type="color"
                    value={newBrandAccent}
                    onChange={(e) => setNewBrandAccent(e.target.value)}
                    className="w-9 h-8 rounded-[10px] border border-border cursor-pointer"
                  />
                </label>
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newBrandDefault}
                    onChange={(e) => setNewBrandDefault(e.target.checked)}
                    className="accent-primary"
                  />
                  <span>Default</span>
                </label>
              </div>
              <button
                type="button"
                disabled={!newBrandName.trim() || brandCreateMut.isPending}
                onClick={() => brandCreateMut.mutate()}
                className="h-9 px-4 rounded-[10px] bg-affair text-white text-xs font-semibold disabled:opacity-40"
              >
                Save Brand Kit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Duplicate Modal */}
      {dupTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-[10px] bg-card border border-border p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Duplicate &amp; Customize</h2>
              <button type="button" onClick={() => setDupTarget(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="text-muted-foreground font-medium">New Title</span>
              <input
                type="text"
                value={dupTitle}
                onChange={(e) => setDupTitle(e.target.value)}
                className="w-full h-9 px-3"
              />
            </label>
            {brandKits.length > 0 && (
              <label className="block space-y-1 text-xs">
                <span className="text-muted-foreground font-medium">Apply Brand Kit</span>
                <select
                  value={dupBrandId}
                  onChange={(e) => setDupBrandId(e.target.value)}
                  className="w-full h-9 px-3"
                >
                  <option value="">Keep original theme</option>
                  {brandKits.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDupTarget(null)}
                className="h-9 px-3 rounded-[10px] border border-border text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={dupMut.isPending}
                onClick={() => dupMut.mutate(undefined)}
                className="h-9 px-4 rounded-[10px] bg-affair text-white text-xs font-semibold"
              >
                Create Copy
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4-Mode Share Modal */}
      <ShareDeckModal
        deck={shareDeck}
        onClose={() => setShareDeck(null)}
        onUpdated={(updated) => setShareDeck(updated)}
      />

      <QrBuilderModal open={qrModalOpen} onClose={() => setQrModalOpen(false)} />
    </div>
  );
}
