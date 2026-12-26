import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  BarChart3,
  Bold,
  BookOpen,
  Braces,
  CheckSquare,
  Copy,
  Cpu,
  Download,
  Eye,
  EyeOff,
  Gamepad2,
  GripVertical,
  Home,
  Image as ImageIcon,
  Italic,
  LayoutGrid,
  LayoutTemplate,
  Lock,
  MessageSquare,
  Minus,
  PanelRight,
  Play,
  Plus,
  QrCode,
  Redo2,
  Share2,
  Shapes,
  Square,
  Table2,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Upload,
  Video,
  X,
} from "lucide-react";
import {
  createNebulaCommentApi,
  createNebulaDeckApi,
  createNebulaLayoutApi,
  deleteNebulaLayoutApi,
  duplicateNebulaDeckApi,
  getNebulaDeckApi,
  importNebulaJsonApi,
  importNebulaPdfApi,
  importNebulaPptxApi,
  listNebulaBrandKitsApi,
  listNebulaCommentsApi,
  listNebulaEmbeddablesApi,
  listNebulaLayoutsApi,
  listNebulaThemesApi,
  updateNebulaBrandKitApi,
  updateNebulaCommentApi,
  updateNebulaDeckApi,
  uploadNebulaAssetApi,
} from "@/api/nebula";
import { FabricCanvasStage, type FabricStageHandle } from "@/features/nebula/FabricCanvasStage";
import { BUILTIN_LAYOUTS, cloneLayoutElements, type NebulaLayoutPreset } from "@/features/nebula/layouts";
import { QrBuilderModal } from "@/features/nebula/QrBuilderModal";
import { BookPickerModal } from "@/features/nebula/BookPickerModal";
import { SimulatorPickerModal } from "@/features/nebula/SimulatorPickerModal";
import { LiveGamePickerModal } from "@/features/nebula/LiveGamePickerModal";
import { EmbeddedLiveGameSlide } from "@/features/nebula/EmbeddedLiveGameSlide";
import { ShareDeckModal } from "@/features/nebula/ShareDeckModal";
import { BrandKitModal } from "@/features/nebula/BrandKitModal";
import { IconPickerModal, type PickedIconPayload } from "@/features/nebula/IconPickerModal";
import { applyThemeToSlide } from "@/features/nebula/iconUtils";
import { CHART_PALETTE, CHART_TYPES } from "@/features/nebula/chartUtils";
import { UploadProgressBar, isUploadCanceled } from "@/components/ui/UploadProgressBar";
import { ScaledSlideBox } from "@/features/nebula/SlideRenderer";
import { exportDeckPdf, exportDeckPptx, exportSlideImage } from "@/features/nebula/exporters";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/context/AuthContext";
import {
  NEBULA_FORMATS,
  NEBULA_THEMES,
  type DeckFormat,
  type DeckStatus,
  type NebulaBrandKit,
  type NebulaCanvasElement,
  type NebulaLayout,
  type NebulaSlide,
} from "@/types/nebula";
import { getErrorMessage } from "@/lib/utils";

const HISTORY_LIMIT = 80;
const COLOR_SWATCHES = ["#FFFFFF", "#D6C7E1", "#A880FF", "#653F84", "#2D203C", "#231134", "#1A0F26", "#140D21"];

function uid(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

interface SortableSlideItemProps {
  slide: NebulaSlide;
  idx: number;
  activeIdx: number;
  format: DeckFormat;
  themeKey: string;
  brandKit: NebulaBrandKit | null;
  showLogo: boolean;
  canEdit: boolean;
  pickMode: boolean;
  picked: boolean;
  totalSlides: number;
  onSelect: () => void;
  onTogglePick: () => void;
  onToggleHidden: () => void;
  onRename: (newTitle: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

function SortableSlideItem({
  slide,
  idx,
  activeIdx,
  format,
  themeKey,
  brandKit,
  showLogo,
  canEdit,
  pickMode,
  picked,
  totalSlides,
  onSelect,
  onTogglePick,
  onToggleHidden,
  onRename,
  onDuplicate,
  onDelete,
}: SortableSlideItemProps) {
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(slide.title);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: slide.id,
    disabled: !canEdit || pickMode,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} className="flex items-start gap-1.5">
      <div className="w-6 pt-1 flex flex-col items-center gap-1 shrink-0">
        <span
          className={`text-xs font-mono tabular-nums ${
            idx === activeIdx ? "text-primary font-bold" : "text-muted-foreground"
          }`}
        >
          {idx + 1}
        </span>
        {pickMode ? (
          <input
            type="checkbox"
            checked={picked}
            onChange={onTogglePick}
            className="w-3.5 h-3.5 accent-primary cursor-pointer"
            aria-label={`Select slide ${idx + 1}`}
          />
        ) : (
          canEdit && (
            <button
              type="button"
              {...attributes}
              {...listeners}
              className="p-0.5 rounded-[10px] text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing"
              aria-label="Drag to reorder"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </button>
          )
        )}
      </div>

      <div className="flex-1 min-w-0 space-y-1">
        <div
          onClick={() => (pickMode ? onTogglePick() : onSelect())}
          className={`rounded-[10px] border-2 overflow-hidden cursor-pointer ${
            pickMode && picked
              ? "border-primary"
              : idx === activeIdx
                ? "border-primary"
                : "border-border hover:border-affair"
          } ${slide.hidden ? "opacity-45" : ""}`}
          style={{
            aspectRatio: `${NEBULA_FORMATS[format].w}/${NEBULA_FORMATS[format].h}`,
            maxHeight: 132,
          }}
        >
          <ScaledSlideBox
            slide={slide}
            format={format}
            themeKey={themeKey}
            brandKit={brandKit}
            showLogo={showLogo}
            className="w-full h-full"
          />
        </div>

        <div className="flex items-center justify-between gap-1 text-xs">
          {renaming && canEdit ? (
            <input
              type="text"
              autoFocus
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={() => {
                setRenaming(false);
                if (draftName.trim() && draftName.trim() !== slide.title) {
                  onRename(draftName.trim());
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  (e.target as HTMLInputElement).blur();
                } else if (e.key === "Escape") {
                  setDraftName(slide.title);
                  setRenaming(false);
                }
              }}
              className="flex-1 min-w-0 h-7 px-2 text-xs"
            />
          ) : (
            <span
              onDoubleClick={() => {
                if (!canEdit) return;
                setDraftName(slide.title);
                setRenaming(true);
              }}
              title={canEdit ? "Double-click to rename" : undefined}
              className="text-muted-foreground leading-tight break-words cursor-text flex-1 min-w-0"
            >
              {slide.title}
            </span>
          )}
          {idx === activeIdx && canEdit && !pickMode && !renaming && (
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={onToggleHidden}
                className="p-1 rounded-[10px] hover:bg-secondary"
                title={slide.hidden ? "Show when presenting" : "Hide when presenting"}
              >
                {slide.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              </button>
              <button
                type="button"
                onClick={onDuplicate}
                className="p-1 rounded-[10px] hover:bg-secondary"
                title="Duplicate"
              >
                <Copy className="w-3 h-3" />
              </button>
              {totalSlides > 1 && (
                <button
                  type="button"
                  onClick={onDelete}
                  className="p-1 rounded-[10px] text-rose-500 hover:bg-secondary"
                  title="Delete"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function NebulaEditor() {
  const { deckId } = useParams({ strict: false }) as { deckId: string };
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { activeRole, user } = useAuth();
  const fabricRef = useRef<FabricStageHandle | null>(null);
  const imageUploadRef = useRef<HTMLInputElement | null>(null);
  const replaceImageUploadRef = useRef<HTMLInputElement | null>(null);
  const videoUploadRef = useRef<HTMLInputElement | null>(null);

  const deckQuery = useQuery({
    queryKey: ["nebula-deck", deckId],
    queryFn: () => getNebulaDeckApi(deckId),
  });
  const embedQuery = useQuery({
    queryKey: ["nebula-embeddables"],
    queryFn: listNebulaEmbeddablesApi,
  });
  const commentsQuery = useQuery({
    queryKey: ["nebula-comments", deckId],
    queryFn: () => listNebulaCommentsApi(deckId),
  });
  const brandsQuery = useQuery({
    queryKey: ["nebula-brand-kits"],
    queryFn: listNebulaBrandKitsApi,
  });
  const layoutsQuery = useQuery({
    queryKey: ["nebula-layouts"],
    queryFn: () => listNebulaLayoutsApi(),
  });
  const themesQuery = useQuery({
    queryKey: ["nebula-themes"],
    queryFn: listNebulaThemesApi,
  });

  const [title, setTitle] = useState("");
  const [editingDeckTitle, setEditingDeckTitle] = useState(false);
  const [slides, setSlides] = useState<NebulaSlide[]>([]);
  const [history, setHistory] = useState<NebulaSlide[][]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);

  const [activeIdx, setActiveIdx] = useState(0);
  const [selectedElId, setSelectedElId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [rightTab, setRightTab] = useState<"slide" | "comments">("slide");

  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [designOpen, setDesignOpen] = useState(false);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);
  const [alignMenuOpen, setAlignMenuOpen] = useState(false);
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);

  const [gridOpen, setGridOpen] = useState(false);
  const [pickMode, setPickMode] = useState(false);
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrEditTarget, setQrEditTarget] = useState<NebulaCanvasElement | null>(null);
  const [bookPickerOpen, setBookPickerOpen] = useState(false);
  const [bookPickerMode, setBookPickerMode] = useState<"insert" | "edit">("insert");
  const [simPickerOpen, setSimPickerOpen] = useState(false);
  const [simPickerMode, setSimPickerMode] = useState<"insert" | "edit">("insert");
  const [liveGamePickerOpen, setLiveGamePickerOpen] = useState(false);
  const [liveGamePickerMode, setLiveGamePickerMode] = useState<"insert" | "edit">("insert");
  const [layoutsOpen, setLayoutsOpen] = useState(false);
  const [layoutsTab, setLayoutsTab] = useState<"builtin" | "saved">("builtin");
  const [showAllFormats, setShowAllFormats] = useState(false);
  const [newLayoutName, setNewLayoutName] = useState("");
  const [newLayoutCategory, setNewLayoutCategory] = useState("Custom");

  const [jsonModalOpen, setJsonModalOpen] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [importFileOpen, setImportFileOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPptxMode, setImportPptxMode] = useState<"editable" | "visual">("editable");
  const [exporting, setExporting] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ label: string; percent: number } | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  const [commentText, setCommentText] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [iconPickerTargetId, setIconPickerTargetId] = useState<string | null>(null);
  const [brandKitOpen, setBrandKitOpen] = useState(false);
  const [selectedThemeOption, setSelectedThemeOption] = useState<{
    id: string;
    name: string;
    tokens: {
      name: string;
      bg: string;
      panel: string;
      deep: string;
      ink: string;
      muted: string;
      accent: string;
      cta: string;
      border: string;
    };
    bgImage: string | null;
    key?: string;
    brandKitId?: string | null;
  } | null>(null);
  const [saveState, setSaveState] = useState<"saved" | "dirty" | "saving" | "error">("saved");
  const saveInFlightRef = useRef(false);
  const [version, setVersion] = useState<number>(1);
  const [themeKey, setThemeKey] = useState("workshop");
  const [format, setFormat] = useState<DeckFormat>("16:9");
  const [status, setStatus] = useState<DeckStatus>("draft");
  const [showLogo, setShowLogo] = useState(true);
  const [brandKitId, setBrandKitId] = useState<string | null>(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  useEffect(() => {
    const d = deckQuery.data;
    if (!d) return;
    const initial = d.slides_json ?? [];
    setTitle(d.title);
    setSlides(initial);
    setHistory([JSON.parse(JSON.stringify(initial))]);
    setHistoryIdx(0);
    setVersion(d.version);
    setThemeKey(d.theme_key);
    setFormat(d.format);
    setStatus(d.status);
    setShowLogo(d.show_logo);
    setBrandKitId(d.brand_kit_id);
    setSaveState("saved");
  }, [deckQuery.data?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close any open dropdown/popover when clicking outside or pressing Escape
  useEffect(() => {
    const anyOpen =
      fileMenuOpen || designOpen || addMenuOpen || shapeMenuOpen || alignMenuOpen || layerMenuOpen;
    if (!anyOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const hit = (e.target as HTMLElement | null)
        ?.closest("[data-nebula-popover]")
        ?.getAttribute("data-nebula-popover");
      if (hit !== "file") setFileMenuOpen(false);
      if (hit !== "design") setDesignOpen(false);
      if (hit !== "add") setAddMenuOpen(false);
      if (hit !== "shape") setShapeMenuOpen(false);
      if (hit !== "align") setAlignMenuOpen(false);
      if (hit !== "layer") setLayerMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFileMenuOpen(false);
        setDesignOpen(false);
        setAddMenuOpen(false);
        setShapeMenuOpen(false);
        setAlignMenuOpen(false);
        setLayerMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [fileMenuOpen, designOpen, addMenuOpen, shapeMenuOpen, alignMenuOpen, layerMenuOpen]);

  const canEdit = Boolean(deckQuery.data?.can_edit);
  const canManageLayouts = Boolean(
    activeRole === "admin" ||
      activeRole === "operations" ||
      user?.org_role === "owner" ||
      user?.org_role === "coordinator" ||
      user?.org_roles?.includes("owner") ||
      user?.org_roles?.includes("coordinator"),
  );
  const activeSlide = slides[activeIdx] ?? null;
  const activeBrandKit =
    (brandsQuery.data ?? []).find((k) => k.id === brandKitId) ?? deckQuery.data?.brand_kit ?? null;
  const fmtSpec = NEBULA_FORMATS[format] ?? NEBULA_FORMATS["16:9"];
  const selectedEl =
    activeSlide?.type === "canvas"
      ? (activeSlide.els ?? []).find((e) => e.id === selectedElId) ?? null
      : null;

  const commitSlides = (next: NebulaSlide[]) => {
    const snapshot = JSON.parse(JSON.stringify(next)) as NebulaSlide[];
    setSlides(next);
    setSaveState("dirty");
    setHistory((prev) => {
      const sliced = prev.slice(0, historyIdx + 1);
      const updated = [...sliced, snapshot];
      return updated.length > HISTORY_LIMIT ? updated.slice(updated.length - HISTORY_LIMIT) : updated;
    });
    setHistoryIdx((prev) => Math.min(HISTORY_LIMIT - 1, prev + 1));
  };

  const undo = () => {
    if (historyIdx <= 0) return;
    const targetIdx = historyIdx - 1;
    const snap = history[targetIdx];
    if (!snap) return;
    setHistoryIdx(targetIdx);
    setSlides(JSON.parse(JSON.stringify(snap)));
    setSaveState("dirty");
  };

  const redo = () => {
    if (historyIdx >= history.length - 1) return;
    const targetIdx = historyIdx + 1;
    const snap = history[targetIdx];
    if (!snap) return;
    setHistoryIdx(targetIdx);
    setSlides(JSON.parse(JSON.stringify(snap)));
    setSaveState("dirty");
  };

  const saveMut = useMutation({
    mutationFn: async () => {
      const payload = {
        title,
        slides_json: slides,
        theme_key: themeKey,
        format,
        status,
        show_logo: showLogo,
        brand_kit_id: brandKitId,
      };
      try {
        return await updateNebulaDeckApi(deckId, { ...payload, expected_version: version });
      } catch (err) {
        const msg = getErrorMessage(err);
        const isConflict =
          msg.toLowerCase().includes("updated by someone else") || msg.includes("409");
        if (!isConflict) throw err;
        const fresh = await getNebulaDeckApi(deckId);
        setVersion(fresh.version);
        return updateNebulaDeckApi(deckId, { ...payload, expected_version: fresh.version });
      }
    },
    onMutate: () => {
      saveInFlightRef.current = true;
      setSaveState("saving");
    },
    onSuccess: (updated) => {
      setVersion(updated.version);
      setSaveState("saved");
      qc.invalidateQueries({ queryKey: ["nebula-decks"] });
    },
    onError: (err) => {
      setSaveState("error");
      toast.error(getErrorMessage(err));
    },
    onSettled: () => {
      saveInFlightRef.current = false;
    },
  });

  // Auto-save debounced 1.2s after any change (paused on error until next edit or manual save)
  useEffect(() => {
    if (!canEdit || saveState !== "dirty" || saveMut.isPending || saveInFlightRef.current) return;
    const timer = setTimeout(() => {
      if (!saveInFlightRef.current) saveMut.mutate();
    }, 1200);
    return () => clearTimeout(timer);
  }, [canEdit, saveState, slides, title, format, themeKey, showLogo, brandKitId]); // eslint-disable-line react-hooks/exhaustive-deps

  const duplicateMut = useMutation({
    mutationFn: () => duplicateNebulaDeckApi(deckId, { title: `${title} (My Copy)` }),
    onSuccess: (copy) => {
      toast.success("Created editable copy");
      navigate({ to: "/nebula/$deckId/edit", params: { deckId: copy.id } });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const appendJsonMut = useMutation({
    mutationFn: () => importNebulaJsonApi({ deck_id: deckId, payload: jsonText }),
    onSuccess: (updated) => {
      setJsonModalOpen(false);
      setJsonText("");
      setVersion(updated.version);
      commitSlides(updated.slides_json ?? []);
      setSaveState("saved");
      toast.success("Appended imported slides");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const appendFileMut = useMutation({
    mutationFn: async () => {
      if (!importFile) throw new Error("Choose a .pptx or .pdf file first.");
      const ctrl = new AbortController();
      uploadAbortRef.current = ctrl;
      setUploadProgress({ label: importFile.name, percent: 0 });
      const isPdf = importFile.name.toLowerCase().endsWith(".pdf");
      if (isPdf) {
        return importNebulaPdfApi({
          file: importFile,
          deck_id: deckId,
          onProgress: (percent) => setUploadProgress({ label: importFile.name, percent }),
          signal: ctrl.signal,
        });
      }
      return importNebulaPptxApi({
        file: importFile,
        deck_id: deckId,
        mode: importPptxMode,
        onProgress: (percent) => setUploadProgress({ label: importFile.name, percent }),
        signal: ctrl.signal,
      });
    },
    onSuccess: (updated) => {
      setImportFileOpen(false);
      setImportFile(null);
      setVersion(updated.version);
      commitSlides(updated.slides_json ?? []);
      setSaveState("saved");
      toast.success("Appended imported slides");
    },
    onError: (err) => {
      if (!isUploadCanceled(err)) toast.error(getErrorMessage(err));
    },
    onSettled: () => {
      uploadAbortRef.current = null;
      setUploadProgress(null);
    },
  });

  const createFromPickedMut = useMutation({
    mutationFn: () => {
      const pickedSlides = pickedIds
        .map((id) => slides.find((s) => s.id === id))
        .filter((s): s is NebulaSlide => Boolean(s))
        .map((s) => ({ ...JSON.parse(JSON.stringify(s)), id: uid("s") }));
      return createNebulaDeckApi({
        title: `${title} (Selection)`,
        format,
        theme_key: themeKey,
        brand_kit_id: brandKitId,
        show_logo: showLogo,
        slides_json: pickedSlides,
      });
    },
    onSuccess: (created) => {
      toast.success("Created new deck from picked slides");
      navigate({ to: "/nebula/$deckId/edit", params: { deckId: created.id } });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const saveLayoutMut = useMutation({
    mutationFn: () =>
      createNebulaLayoutApi({
        name: newLayoutName.trim(),
        format,
        category: newLayoutCategory.trim() || "Custom",
        elements_json: (activeSlide?.els ?? []).map((e) => ({ ...e })),
        bg: activeSlide?.bg || null,
      }),
    onSuccess: () => {
      setNewLayoutName("");
      qc.invalidateQueries({ queryKey: ["nebula-layouts"] });
      toast.success("Saved layout preset");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const deleteLayoutMut = useMutation({
    mutationFn: (id: string) => deleteNebulaLayoutApi(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["nebula-layouts"] });
      toast.success("Layout deleted");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const commentMut = useMutation({
    mutationFn: () =>
      createNebulaCommentApi(deckId, {
        slide_id: activeSlide?.id || "deck",
        body: commentText.trim(),
      }),
    onSuccess: () => {
      setCommentText("");
      qc.invalidateQueries({ queryKey: ["nebula-comments", deckId] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const patchSlide = (patch: Partial<NebulaSlide>) => {
    if (!activeSlide || !canEdit) return;
    commitSlides(slides.map((s, i) => (i === activeIdx ? { ...s, ...patch } : s)));
  };

  const patchEl = (elId: string, patch: Partial<NebulaCanvasElement>) => {
    if (!activeSlide || activeSlide.type !== "canvas" || !canEdit) return;
    const nextEls = (activeSlide.els ?? []).map((e) => (e.id === elId ? { ...e, ...patch } : e));
    patchSlide({ els: nextEls });
  };

  const insertCanvasElement = (newEl: NebulaCanvasElement) => {
    if (!activeSlide || activeSlide.type !== "canvas" || !canEdit) return;
    patchSlide({ els: [...(activeSlide.els ?? []), newEl] });
    setSelectedElId(newEl.id);
  };

  const addElement = (k: NebulaCanvasElement["k"], shapeVariant?: NebulaCanvasElement["shape"]) => {
    if (!activeSlide || activeSlide.type !== "canvas" || !canEdit) return;
    const id = uid("el");
    let el: NebulaCanvasElement;
    if (k === "text") {
      el = { id, k: "text", x: 140, y: 180, w: 680, h: 120, text: "Double-click to edit", size: 48, b: true, color: "#FFFFFF", al: "l" };
    } else if (k === "badge") {
      el = { id, k: "badge", x: 140, y: 120, w: 220, h: 48, text: "KEY IDEA", fill: "#653F84", color: "#FFFFFF", size: 20, b: true, al: "c" };
    } else if (k === "metric") {
      el = { id, k: "metric", x: 180, y: 200, w: 360, h: 240, text: "98%", sub: "Metric label", fill: "#1A0F26", color: "#A880FF", size: 56 };
    } else if (k === "table") {
      el = {
        id,
        k: "table",
        x: 140,
        y: 220,
        w: 960,
        h: 320,
        headerBg: "#653F84",
        fill: "#1A0F26",
        color: "#FFFFFF",
        stroke: "#653F84",
        size: 22,
        rows: [
          ["Column 1", "Column 2", "Column 3"],
          ["Item A", "Value", "Notes"],
          ["Item B", "Value", "Notes"],
        ],
      };
    } else if (k === "shape") {
      const sv = shapeVariant || "round";
      el =
        sv === "line"
          ? { id, k: "shape", shape: "line", x: 200, y: 300, w: 420, h: 12, stroke: "#A880FF", sw: 5 }
          : sv === "arrow"
            ? { id, k: "shape", shape: "arrow", x: 200, y: 280, w: 360, h: 64, stroke: "#A880FF", sw: 5 }
            : sv === "circle"
              ? { id, k: "shape", shape: "circle", x: 240, y: 200, w: 240, h: 240, fill: "#2D203C", stroke: "#A880FF", sw: 3 }
              : sv === "triangle" || sv === "polygon"
                ? { id, k: "shape", shape: "polygon", sides: 3, x: 240, y: 200, w: 260, h: 240, fill: "#2D203C", stroke: "#A880FF", sw: 3, radius: 0 }
                : { id, k: "shape", shape: sv, x: 220, y: 220, w: 380, h: 220, fill: "#2D203C", stroke: "#A880FF", sw: 3, radius: sv === "rect" ? 0 : 16 };
    } else if (k === "qr") {
      el = { id, k: "qr", x: 260, y: 220, w: 240, h: 240, data: "https://spacepoint.ae", color: "#140D21", bg: "#FFFFFF", ecl: "M" };
    } else if (k === "chart") {
      el = {
        id,
        k: "chart",
        x: Math.round((fmtSpec.w - 680) / 2),
        y: Math.round((fmtSpec.h - 400) / 2),
        w: 680,
        h: 400,
        chartType: "bar",
        chartTitle: "Mission Metrics",
        chartLabels: ["Q1", "Q2", "Q3", "Q4"],
        chartValues: [32, 48, 41, 67],
        chartUnit: "",
        color: "#A880FF",
      };
    } else {
      el = { id, k: "image", x: 220, y: 180, w: 560, h: 360, label: "Upload image", fit: "cover", radius: 12 };
    }
    insertCanvasElement(el);
    setShapeMenuOpen(false);
  };

  const handleVideoFile = async (file: File) => {
    if (!canEdit) return;
    const ctrl = new AbortController();
    uploadAbortRef.current = ctrl;
    setUploadingVideo(true);
    setUploadProgress({ label: file.name, percent: 0 });
    try {
      const asset = await uploadNebulaAssetApi(
        file,
        deckId,
        (percent) => setUploadProgress({ label: file.name, percent }),
        ctrl.signal,
      );
      patchSlide({ media_kind: "video", media_url: asset.url ?? undefined });
      toast.success("Video uploaded");
    } catch (err) {
      if (!isUploadCanceled(err)) toast.error(getErrorMessage(err));
    } finally {
      uploadAbortRef.current = null;
      setUploadProgress(null);
      setUploadingVideo(false);
    }
  };

  const readImageSize = (file: File): Promise<{ w: number; h: number } | null> =>
    new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new window.Image();
      img.onload = () => {
        const res =
          img.naturalWidth > 0 && img.naturalHeight > 0
            ? { w: img.naturalWidth, h: img.naturalHeight }
            : null;
        URL.revokeObjectURL(url);
        resolve(res);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    });

  const handleImageFile = async (file: File, replaceElId?: string) => {
    if (!canEdit) return;
    const ext = (file.type.split("/")[1] || "png").replace("jpeg", "jpg").replace(/[^a-z0-9]/gi, "");
    const uploadFile = file.name
      ? file
      : new File([file], `pasted-image-${Date.now()}.${ext || "png"}`, {
          type: file.type || "image/png",
        });
    const ctrl = new AbortController();
    uploadAbortRef.current = ctrl;
    setUploadingImage(true);
    setUploadProgress({ label: uploadFile.name, percent: 0 });
    try {
      const [asset, naturalSize] = await Promise.all([
        uploadNebulaAssetApi(
          uploadFile,
          deckId,
          (percent) => setUploadProgress({ label: uploadFile.name, percent }),
          ctrl.signal,
        ),
        replaceElId ? Promise.resolve(null) : readImageSize(uploadFile),
      ]);
      if (!asset.url) {
        toast.error("Image uploaded without a public URL");
        return;
      }
      if (replaceElId) {
        patchEl(replaceElId, { src: asset.url, label: uploadFile.name });
      } else {
        const maxW = Math.min(860, Math.round(fmtSpec.w * 0.52));
        const maxH = Math.min(540, Math.round(fmtSpec.h * 0.55));
        let elW = Math.min(820, Math.round(fmtSpec.w * 0.5));
        let elH = Math.min(520, Math.round(fmtSpec.h * 0.5));
        if (naturalSize) {
          const scale = Math.min(maxW / naturalSize.w, maxH / naturalSize.h, 1);
          elW = Math.max(80, Math.round(naturalSize.w * scale));
          elH = Math.max(80, Math.round(naturalSize.h * scale));
        }
        insertCanvasElement({
          id: uid("el"),
          k: "image",
          x: Math.round((fmtSpec.w - elW) / 2),
          y: Math.round((fmtSpec.h - elH) / 2),
          w: elW,
          h: elH,
          src: asset.url,
          label: uploadFile.name,
          fit: "cover",
          radius: 12,
        });
      }
      toast.success("Image added to slide");
    } catch (err) {
      if (!isUploadCanceled(err)) toast.error(getErrorMessage(err));
    } finally {
      uploadAbortRef.current = null;
      setUploadProgress(null);
      setUploadingImage(false);
    }
  };

  const handleImageFileRef = useRef(handleImageFile);
  handleImageFileRef.current = handleImageFile;

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!canEdit || !activeSlide || activeSlide.type !== "canvas" || uploadingImage) return;
      const items = e.clipboardData?.items;
      let imageFile: File | null = null;
      if (items) {
        for (const item of Array.from(items)) {
          if (item.kind === "file" && item.type.startsWith("image/")) {
            imageFile = item.getAsFile();
            if (imageFile) break;
          }
        }
      }
      if (!imageFile && e.clipboardData?.files) {
        for (const file of Array.from(e.clipboardData.files)) {
          if (file.type.startsWith("image/")) {
            imageFile = file;
            break;
          }
        }
      }
      if (!imageFile) return;
      e.preventDefault();
      void handleImageFileRef.current(imageFile);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [canEdit, activeSlide?.id, activeSlide?.type, uploadingImage]);

  const alignSelected = (mode: "left" | "centerX" | "right" | "top" | "centerY" | "bottom") => {
    if (!selectedEl) return;
    if (mode === "left") patchEl(selectedEl.id, { x: 96 });
    if (mode === "centerX") patchEl(selectedEl.id, { x: Math.round((fmtSpec.w - selectedEl.w) / 2) });
    if (mode === "right") patchEl(selectedEl.id, { x: Math.round(fmtSpec.w - selectedEl.w - 96) });
    if (mode === "top") patchEl(selectedEl.id, { y: 96 });
    if (mode === "centerY") patchEl(selectedEl.id, { y: Math.round((fmtSpec.h - selectedEl.h) / 2) });
    if (mode === "bottom") patchEl(selectedEl.id, { y: Math.round(fmtSpec.h - selectedEl.h - 96) });
    setAlignMenuOpen(false);
  };

  const reorderLayer = (dir: "front" | "back" | "up" | "down") => {
    if (!selectedEl || !activeSlide || activeSlide.type !== "canvas") return;
    const list = [...(activeSlide.els ?? [])];
    const i = list.findIndex((e) => e.id === selectedEl.id);
    if (i < 0) return;
    const [item] = list.splice(i, 1);
    if (dir === "front") list.push(item);
    else if (dir === "back") list.unshift(item);
    else if (dir === "up") list.splice(Math.min(list.length, i + 1), 0, item);
    else list.splice(Math.max(0, i - 1), 0, item);
    patchSlide({ els: list });
    setLayerMenuOpen(false);
  };

  const duplicateSelectedEl = () => {
    if (!selectedEl || !activeSlide || activeSlide.type !== "canvas") return;
    const copy: NebulaCanvasElement = {
      ...(JSON.parse(JSON.stringify(selectedEl)) as NebulaCanvasElement),
      id: uid("el"),
      x: selectedEl.x + 28,
      y: selectedEl.y + 28,
    };
    insertCanvasElement(copy);
  };

  const deleteSelectedEl = () => {
    if (!selectedEl || !activeSlide || activeSlide.type !== "canvas") return;
    patchSlide({ els: (activeSlide.els ?? []).filter((e) => e.id !== selectedEl.id) });
    setSelectedElId(null);
  };

  const addSlideOfType = (type: NebulaSlide["type"]) => {
    if (!canEdit) return;
    let ns: NebulaSlide;
    if (type === "canvas") {
      ns = {
        id: uid("s"),
        type: "canvas",
        title: "New Design Slide",
        els: [
          {
            id: uid("e"),
            k: "text",
            x: 96,
            y: 140,
            w: 1000,
            h: 120,
            text: "New Slide Title",
            size: 64,
            b: true,
            color: "#FFFFFF",
            al: "l",
          },
        ],
      };
    } else if (type === "book") {
      const firstBook = embedQuery.data?.books[0];
      const firstCh = firstBook?.chapters[0];
      ns = {
        id: uid("s"),
        type: "book",
        title: firstCh?.title_en || "Book Chapter",
        book_id: firstBook?.id,
        book_title: firstBook?.title,
        chapter_key: firstCh?.key,
        chapter_title: firstCh?.title_en,
        spreads: firstCh?.spreads ?? [],
        show_qr: true,
      };
    } else if (type === "simulation") {
      const firstSim = embedQuery.data?.simulations[0];
      ns = {
        id: uid("s"),
        type: "simulation",
        title: firstSim?.title || "Portal Simulation",
        provider: firstSim?.provider || "satkit",
        target_id: firstSim?.key || "satkit-assembly",
        sim_title: firstSim?.title,
      };
    } else if (type === "live_game") {
      const firstRun = embedQuery.data?.game_runs?.[0];
      ns = {
        id: uid("s"),
        type: "live_game",
        title: firstRun?.game_title || "Live Quiz Game",
        game_id: firstRun?.game_id,
        run_id: firstRun?.run_id,
        game_title: firstRun?.game_title,
      };
    } else if (type === "question") {
      ns = {
        id: uid("s"),
        type: "question",
        kind: "choice",
        badge: "QUICK CHECK",
        title: "Which statement is correct?",
        options: [
          { text: "Option A", correct: true },
          { text: "Option B", correct: false },
        ],
      };
    } else {
      ns = {
        id: uid("s"),
        type: "media",
        media_kind: "video",
        title: "Video Slide",
        media_url: "",
      };
    }
    const next = [...slides];
    next.splice(activeIdx + 1, 0, ns);
    commitSlides(next);
    setActiveIdx(activeIdx + 1);
    setSelectedElId(null);
    setAddMenuOpen(false);
  };

  const applyLayout = (preset: NebulaLayoutPreset | NebulaLayout, mode: "insert" | "replace") => {
    if (!canEdit) return;
    const cloned = cloneLayoutElements(preset.elements_json);
    if (mode === "replace" && activeSlide?.type === "canvas") {
      patchSlide({ els: cloned, bg: preset.bg || activeSlide.bg });
      setSelectedElId(null);
    } else {
      const ns: NebulaSlide = {
        id: uid("s"),
        type: "canvas",
        title: preset.name,
        bg: preset.bg || undefined,
        els: cloned,
      };
      const next = [...slides];
      next.splice(activeIdx + 1, 0, ns);
      commitSlides(next);
      setActiveIdx(activeIdx + 1);
      setSelectedElId(null);
    }
    setLayoutsOpen(false);
    toast.success(`Applied "${preset.name}"`);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = slides.findIndex((s) => s.id === active.id);
    const newIndex = slides.findIndex((s) => s.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const activeSlideId = slides[activeIdx]?.id;
    const reordered = arrayMove(slides, oldIndex, newIndex);
    commitSlides(reordered);
    if (activeSlideId) {
      const nextActive = reordered.findIndex((s) => s.id === activeSlideId);
      if (nextActive >= 0) setActiveIdx(nextActive);
    }
  };

  const runExport = async (kind: "png" | "jpeg" | "pdf" | "pptx") => {
    setFileMenuOpen(false);
    setExporting(kind.toUpperCase());
    try {
      if (kind === "png" || kind === "jpeg") {
        if (!activeSlide) return;
        const fabricUrl =
          activeSlide.type === "canvas" ? fabricRef.current?.exportDataUrl(kind, 2) : null;
        await exportSlideImage({
          title,
          slide: activeSlide,
          format,
          themeKey,
          brandKit: activeBrandKit,
          showLogo,
          logoPos: deckQuery.data?.logo_pos || "bl",
          imgFormat: kind,
          fabricDataUrl: fabricUrl,
        });
      } else if (kind === "pdf") {
        await exportDeckPdf({
          title,
          slides,
          format,
          themeKey,
          brandKit: activeBrandKit,
          showLogo,
          logoPos: deckQuery.data?.logo_pos || "bl",
        });
      } else {
        await exportDeckPptx({
          title,
          slides,
          format,
          themeKey,
          brandKit: activeBrandKit,
        });
      }
      toast.success(`Exported ${kind.toUpperCase()}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setExporting(null);
    }
  };

  const filteredBuiltinLayouts = useMemo(
    () =>
      showAllFormats
        ? BUILTIN_LAYOUTS
        : [...BUILTIN_LAYOUTS.filter((l) => l.format === format), ...BUILTIN_LAYOUTS.filter((l) => l.format !== format)],
    [showAllFormats, format],
  );

  const savedLayouts = layoutsQuery.data ?? [];

  if (deckQuery.isLoading) {
    return (
      <div className="h-screen flex items-center justify-center bg-background text-sm text-muted-foreground">
        Loading presentation
      </div>
    );
  }

  if (deckQuery.isError || !deckQuery.data) {
    return (
      <div className="h-screen flex flex-col items-center justify-center gap-3 bg-background text-foreground p-6">
        <p className="text-sm font-medium">{getErrorMessage(deckQuery.error)}</p>
        <button
          type="button"
          onClick={() => navigate({ to: "/nebula" })}
          className="h-9 px-4 rounded-[10px] bg-affair text-white text-xs font-semibold"
        >
          Back to Nebula
        </button>
      </div>
    );
  }

  const allComments = commentsQuery.data ?? [];
  const slideComments = allComments.filter((c) => c.slide_id === activeSlide?.id);

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-background text-foreground">
      {/* Hidden image upload inputs */}
      <input
        ref={imageUploadRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleImageFile(f);
          e.target.value = "";
        }}
      />
      <input
        ref={replaceImageUploadRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && selectedEl) handleImageFile(f, selectedEl.id);
          e.target.value = "";
        }}
      />
      <input
        ref={videoUploadRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleVideoFile(f);
          e.target.value = "";
        }}
      />

      {/* 56px Top Bar */}
      <header className="h-14 shrink-0 px-3 bg-card border-b border-border flex items-center justify-between gap-2 relative z-40">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => navigate({ to: "/nebula" })}
            className="h-9 w-9 inline-flex items-center justify-center rounded-[10px] hover:bg-secondary"
            aria-label="Back to Nebula Home"
          >
            <Home className="w-4 h-4" />
          </button>

          {/* File / Export Menu */}
          <div className="relative" data-nebula-popover="file">
            <button
              type="button"
              onClick={() => {
                setFileMenuOpen((v) => !v);
                setDesignOpen(false);
              }}
              className="h-9 px-2.5 rounded-[10px] text-xs font-medium hover:bg-secondary inline-flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" />
              <span>File</span>
            </button>
            {fileMenuOpen && (
              <div className="absolute left-0 top-11 w-56 p-1.5 rounded-[10px] bg-card border border-border z-50 space-y-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => runExport("png")}
                  className="w-full text-left px-2.5 py-2 rounded-[10px] hover:bg-secondary"
                >
                  Export Slide (PNG)
                </button>
                <button
                  type="button"
                  onClick={() => runExport("jpeg")}
                  className="w-full text-left px-2.5 py-2 rounded-[10px] hover:bg-secondary"
                >
                  Export Slide (JPG)
                </button>
                <button
                  type="button"
                  onClick={() => runExport("pdf")}
                  className="w-full text-left px-2.5 py-2 rounded-[10px] hover:bg-secondary"
                >
                  Export Deck (PDF)
                </button>
                <button
                  type="button"
                  onClick={() => runExport("pptx")}
                  className="w-full text-left px-2.5 py-2 rounded-[10px] hover:bg-secondary"
                >
                  Export Editable PPTX
                </button>
                {canEdit && (
                  <>
                    <div className="h-px bg-border my-1" />
                    <button
                      type="button"
                      onClick={() => {
                        setFileMenuOpen(false);
                        setJsonModalOpen(true);
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-[10px] hover:bg-secondary flex items-center gap-2"
                    >
                      <Braces className="w-3.5 h-3.5" /> Import AI JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFileMenuOpen(false);
                        setImportFileOpen(true);
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-[10px] hover:bg-secondary flex items-center gap-2"
                    >
                      <Upload className="w-3.5 h-3.5" /> Import PPTX / PDF
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Design Menu */}
          <div className="relative" data-nebula-popover="design">
            <button
              type="button"
              onClick={() => {
                setDesignOpen((v) => !v);
                setFileMenuOpen(false);
              }}
              className="h-9 px-2.5 rounded-[10px] text-xs font-medium hover:bg-secondary"
            >
              Design
            </button>
            {designOpen && (
              <div className="absolute left-0 top-11 w-80 max-h-[80vh] overflow-y-auto p-3 rounded-[10px] bg-card border border-border z-50 space-y-3 text-xs">
                {/* Slide Themes (DB + Brand Kits + Built-in) */}
                {canEdit && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground font-medium">Slide Themes</span>
                      <button
                        type="button"
                        onClick={() => {
                          setDesignOpen(false);
                          setBrandKitOpen(true);
                        }}
                        className="text-primary font-medium hover:underline"
                      >
                        Manage Brand Kit
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(themesQuery.data ?? []).map((t) => {
                        const tok = {
                          name: t.name,
                          bg: t.tokens_json?.bg || "#231134",
                          panel: t.tokens_json?.panel || "#2D203C",
                          deep: t.tokens_json?.deep || t.tokens_json?.panel || "#1A0F26",
                          ink: t.tokens_json?.ink || "#FFFFFF",
                          muted: t.tokens_json?.muted || "#D6C7E1",
                          accent: t.tokens_json?.accent || "#A880FF",
                          cta: t.tokens_json?.cta || "#653F84",
                          border: t.tokens_json?.border || "#653F84",
                        };
                        const optId = `db:${t.id}`;
                        const active = selectedThemeOption?.id === optId || activeSlide?.themeId === t.id;
                        return (
                          <button
                            key={optId}
                            type="button"
                            onClick={() =>
                              setSelectedThemeOption({
                                id: optId,
                                name: t.name,
                                tokens: tok,
                                bgImage: t.bg_image_url || null,
                              })
                            }
                            className={`p-1.5 rounded-[8px] border text-left space-y-1 ${
                              active ? "border-foreground bg-secondary" : "border-border bg-background hover:border-foreground/50"
                            }`}
                          >
                            <div
                              className="h-7 rounded-[6px] flex items-center px-1.5"
                              style={{
                                backgroundColor: tok.bg,
                                backgroundImage: t.bg_image_url ? `url(${t.bg_image_url})` : undefined,
                                backgroundSize: "cover",
                                backgroundPosition: "center",
                              }}
                            >
                              <span className="text-[10px] font-bold" style={{ color: tok.ink }}>
                                Aa
                              </span>
                              <span className="ml-auto w-2.5 h-2.5 rounded-full" style={{ backgroundColor: tok.accent }} />
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10px] font-medium break-words">{t.name}</span>
                              <span className="text-[9px] text-muted-foreground">
                                {t.scope === "organization" ? "Org" : "SP"}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                      {(brandsQuery.data ?? [])
                        .filter((k) => Boolean(k.tokens_json?.bg))
                        .map((k) => {
                          const tok = {
                            name: k.name,
                            bg: String(k.tokens_json?.bg || "#231134"),
                            panel: String(k.tokens_json?.panel || "#2D203C"),
                            deep: String(k.tokens_json?.deep || "#1A0F26"),
                            ink: String(k.tokens_json?.ink || "#FFFFFF"),
                            muted: String(k.tokens_json?.muted || "#D6C7E1"),
                            accent: String(k.tokens_json?.accent || "#A880FF"),
                            cta: String(k.tokens_json?.cta || "#653F84"),
                            border: String(k.tokens_json?.border || "#653F84"),
                          };
                          const optId = `kit:${k.id}`;
                          const active = selectedThemeOption?.id === optId;
                          return (
                            <button
                              key={optId}
                              type="button"
                              onClick={() =>
                                setSelectedThemeOption({
                                  id: optId,
                                  name: k.name,
                                  tokens: tok,
                                  bgImage: null,
                                  brandKitId: k.id,
                                })
                              }
                              className={`p-1.5 rounded-[8px] border text-left space-y-1 ${
                                active ? "border-foreground bg-secondary" : "border-border bg-background hover:border-foreground/50"
                              }`}
                            >
                              <div
                                className="h-7 rounded-[6px] flex items-center px-1.5"
                                style={{ backgroundColor: tok.bg }}
                              >
                                <span className="text-[10px] font-bold" style={{ color: tok.ink }}>
                                  Aa
                                </span>
                                <span className="ml-auto w-2.5 h-2.5 rounded-full" style={{ backgroundColor: tok.accent }} />
                              </div>
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[10px] font-medium break-words">{k.name}</span>
                                <span className="text-[9px] text-muted-foreground">Kit</span>
                              </div>
                            </button>
                          );
                        })}
                      {(["workshop", "night", "mission", "day"] as const).map((k) => {
                        const tok = NEBULA_THEMES[k];
                        const optId = `builtin:${k}`;
                        const active = selectedThemeOption?.id === optId;
                        return (
                          <button
                            key={optId}
                            type="button"
                            onClick={() =>
                              setSelectedThemeOption({
                                id: optId,
                                name: tok.name,
                                tokens: tok,
                                bgImage: tok.bgImage || null,
                                key: k,
                              })
                            }
                            className={`p-1.5 rounded-[8px] border text-left space-y-1 ${
                              active ? "border-foreground bg-secondary" : "border-border bg-background hover:border-foreground/50"
                            }`}
                          >
                            <div
                              className="h-7 rounded-[6px] flex items-center px-1.5 border border-black/10"
                              style={{
                                backgroundColor: tok.bg,
                                backgroundImage: tok.bgImage ? `url(${tok.bgImage})` : undefined,
                                backgroundSize: tok.bgImage ? "cover" : undefined,
                                backgroundPosition: tok.bgImage ? "center" : undefined,
                              }}
                            >
                              <span className="text-[10px] font-bold" style={{ color: tok.ink }}>
                                Aa
                              </span>
                              <span className="ml-auto w-2.5 h-2.5 rounded-full" style={{ backgroundColor: tok.accent }} />
                            </div>
                            <span className="text-[10px] font-medium block">{tok.name}</span>
                          </button>
                        );
                      })}
                    </div>
                    {selectedThemeOption && (
                      <div className="flex items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (!activeSlide) return;
                            const prevTok = NEBULA_THEMES[themeKey] ?? NEBULA_THEMES.workshop;
                            patchSlide(
                              applyThemeToSlide(
                                activeSlide,
                                selectedThemeOption.tokens,
                                selectedThemeOption.bgImage,
                                prevTok,
                                selectedThemeOption.id.startsWith("db:") ? selectedThemeOption.id.slice(3) : null,
                              ),
                            );
                            toast.success(`Applied "${selectedThemeOption.name}" to slide`);
                          }}
                          className="flex-1 h-7 rounded-[8px] border border-border bg-secondary text-[11px] font-semibold hover:border-foreground/50"
                        >
                          Apply to slide
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const prevTok = NEBULA_THEMES[themeKey] ?? NEBULA_THEMES.workshop;
                            const tid = selectedThemeOption.id.startsWith("db:") ? selectedThemeOption.id.slice(3) : null;
                            commitSlides(
                              slides.map((s) =>
                                applyThemeToSlide(
                                  s,
                                  selectedThemeOption.tokens,
                                  selectedThemeOption.bgImage,
                                  prevTok,
                                  tid,
                                ),
                              ),
                            );
                            if (selectedThemeOption.key) setThemeKey(selectedThemeOption.key);
                            if (selectedThemeOption.brandKitId) {
                              setBrandKitId(selectedThemeOption.brandKitId);
                              setShowLogo(true);
                            }
                            setSaveState("dirty");
                            toast.success(`Applied "${selectedThemeOption.name}" to all slides`);
                          }}
                          className="flex-1 h-7 rounded-[8px] bg-affair text-white text-[11px] font-semibold"
                        >
                          Apply to all
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {activeSlide?.type === "canvas" && canEdit && (
                  <div className="space-y-1.5 pt-2 border-t border-border">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground font-medium block">Slide Background</span>
                      {activeSlide.bgImage && (
                        <button
                          type="button"
                          onClick={() => patchSlide({ bgImage: null })}
                          className="text-[10px] text-rose-400 hover:underline"
                        >
                          Clear image
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {COLOR_SWATCHES.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => patchSlide({ bg: c })}
                          className={`w-6 h-6 rounded-[10px] border ${
                            (activeSlide.bg || NEBULA_THEMES[themeKey]?.bg) === c
                              ? "border-foreground ring-2 ring-primary/40"
                              : "border-border"
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                      <input
                        type="color"
                        value={activeSlide.bg || NEBULA_THEMES[themeKey]?.bg || "#231134"}
                        onChange={(e) => patchSlide({ bg: e.target.value })}
                        className="w-7 h-6 rounded-[10px] border border-border cursor-pointer bg-transparent"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const bg = activeSlide.bg || NEBULA_THEMES[themeKey]?.bg || "#231134";
                        commitSlides(slides.map((s) => ({ ...s, bg })));
                        toast.success("Applied background to all slides");
                      }}
                      className="text-primary font-medium hover:underline"
                    >
                      Apply background to all slides
                    </button>
                  </div>
                )}

                <label className="block space-y-1">
                  <span className="text-muted-foreground font-medium">Branding</span>
                  <select
                    disabled={!canEdit}
                    value={
                      !showLogo
                        ? "none"
                        : brandKitId
                          ? brandKitId
                          : "00000000-0000-0000-0000-000000005001"
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "none") {
                        setShowLogo(false);
                        setBrandKitId(null);
                      } else {
                        setShowLogo(true);
                        setBrandKitId(val);
                      }
                      setSaveState("dirty");
                    }}
                    className="w-full h-8 px-2 text-xs"
                  >
                    <option value="00000000-0000-0000-0000-000000005001">SpacePoint Original</option>
                    <option value="00000000-0000-0000-0000-000000005002">SpacePoint Light</option>
                    <option value="00000000-0000-0000-0000-000000005003">SpacePoint Dark</option>
                    <option value="none">None</option>
                    {(brandsQuery.data ?? [])
                      .filter(
                        (k) =>
                          !Boolean(k.tokens_json?.builtin_sp) &&
                          k.id !== "00000000-0000-0000-0000-000000005001" &&
                          k.id !== "00000000-0000-0000-0000-000000005002" &&
                          k.id !== "00000000-0000-0000-0000-000000005003",
                      )
                      .map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.name}
                        </option>
                      ))}
                  </select>
                </label>

                {showLogo && activeBrandKit && activeBrandKit.can_manage !== false && (
                  <label className="block space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground font-medium">Logo size</span>
                      <span className="font-mono tabular-nums text-[11px] text-muted-foreground">
                        {Math.max(16, Math.min(140, Number(activeBrandKit.tokens_json?.logo_size) || 42))}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={140}
                      step={2}
                      disabled={!canEdit}
                      value={Math.max(20, Math.min(140, Number(activeBrandKit.tokens_json?.logo_size) || 42))}
                      onChange={(e) => {
                        const nextSize = Number(e.target.value);
                        qc.setQueryData<NebulaBrandKit[]>(["nebula-brand-kits"], (old) =>
                          (old ?? []).map((k) =>
                            k.id === activeBrandKit.id
                              ? { ...k, tokens_json: { ...(k.tokens_json || {}), logo_size: nextSize } }
                              : k,
                          ),
                        );
                      }}
                      onMouseUp={(e) => {
                        const nextSize = Number((e.target as HTMLInputElement).value);
                        void updateNebulaBrandKitApi(activeBrandKit.id, {
                          tokens_json: { ...(activeBrandKit.tokens_json || {}), logo_size: nextSize },
                        })
                          .then(() => qc.invalidateQueries({ queryKey: ["nebula-brand-kits"] }))
                          .catch((err) => toast.error(getErrorMessage(err)));
                      }}
                      onTouchEnd={(e) => {
                        const nextSize = Number((e.target as HTMLInputElement).value);
                        void updateNebulaBrandKitApi(activeBrandKit.id, {
                          tokens_json: { ...(activeBrandKit.tokens_json || {}), logo_size: nextSize },
                        })
                          .then(() => qc.invalidateQueries({ queryKey: ["nebula-brand-kits"] }))
                          .catch((err) => toast.error(getErrorMessage(err)));
                      }}
                      className="w-full accent-primary"
                    />
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="text-muted-foreground font-medium">Format</span>
                  <select
                    disabled={!canEdit}
                    value={format}
                    onChange={(e) => {
                      setFormat(e.target.value as DeckFormat);
                      setSaveState("dirty");
                    }}
                    className="w-full h-8 px-2 text-xs"
                  >
                    {Object.entries(NEBULA_FORMATS).map(([k, f]) => (
                      <option key={k} value={k}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>

          {canEdit && (
            <>
              <button
                type="button"
                disabled={historyIdx <= 0}
                onClick={undo}
                className="h-9 w-8 inline-flex items-center justify-center rounded-[10px] hover:bg-secondary disabled:opacity-35"
                title="Undo (Ctrl+Z)"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={historyIdx >= history.length - 1}
                onClick={redo}
                className="h-9 w-8 inline-flex items-center justify-center rounded-[10px] hover:bg-secondary disabled:opacity-35"
                title="Redo (Ctrl+Y)"
              >
                <Redo2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>

        <div className="flex-1 min-w-0 flex items-center justify-center gap-2">
          {editingDeckTitle && canEdit ? (
            <input
              type="text"
              autoFocus
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setSaveState("dirty");
              }}
              onBlur={() => setEditingDeckTitle(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === "Escape") setEditingDeckTitle(false);
              }}
              className="h-8 px-3 text-xs font-semibold text-center w-52 sm:w-72"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                if (canEdit) setEditingDeckTitle(true);
              }}
              title={canEdit ? "Click to rename presentation" : undefined}
              className="h-8 px-3 rounded-[10px] text-xs font-semibold text-foreground hover:bg-secondary"
            >
              {title || "Untitled"}
            </button>
          )}
          <span
            className={`text-xs font-medium hidden md:inline ${
              saveState === "saved"
                ? "text-green-600"
                : saveState === "error"
                  ? "text-rose-500"
                  : "text-muted-foreground"
            }`}
          >
            {exporting
              ? `Exporting ${exporting}`
              : saveState === "saving"
                ? "Saving"
                : saveState === "dirty"
                  ? "Saving soon"
                  : saveState === "error"
                    ? "Save failed"
                    : "Saved"}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {canEdit ? (
            <button
              type="button"
              disabled={saveMut.isPending}
              onClick={() => saveMut.mutate()}
              className="h-9 px-3 rounded-[10px] border border-border bg-background text-xs font-medium hover:border-primary"
            >
              Save
            </button>
          ) : (
            <button
              type="button"
              onClick={() => duplicateMut.mutate()}
              className="h-9 px-3 inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-background text-xs font-medium hover:border-primary"
            >
              <Copy className="w-3.5 h-3.5" /> Duplicate &amp; Edit
            </button>
          )}
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="h-9 px-3 inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-background text-xs font-medium hover:border-primary"
            title="Share presentation"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Share</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (panelOpen && rightTab === "comments") setPanelOpen(false);
              else {
                setPanelOpen(true);
                setRightTab("comments");
              }
            }}
            className="h-9 w-9 inline-flex items-center justify-center rounded-[10px] hover:bg-secondary"
            aria-label="Comments"
          >
            <MessageSquare className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setPanelOpen((v) => !v)}
            className="h-9 w-9 inline-flex items-center justify-center rounded-[10px] hover:bg-secondary"
            aria-label="Toggle panel"
          >
            <PanelRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => navigate({ to: "/nebula/$deckId/present", params: { deckId } })}
            className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-[10px] bg-affair text-white text-xs font-semibold hover:opacity-90"
          >
            <Play className="w-3.5 h-3.5" /> Present
          </button>
        </div>
      </header>

      {/* Fixed / Read-only Banner */}
      {!canEdit && (
        <div className="shrink-0 px-4 py-2 bg-card border-b border-affair flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-primary" />
            <span>
              This presentation is fixed for your role. You can present it as-is or duplicate it to
              customize.
            </span>
          </div>
          <button
            type="button"
            onClick={() => duplicateMut.mutate()}
            className="h-8 px-3 rounded-[10px] bg-primary text-[#140D21] font-semibold"
          >
            Duplicate &amp; Customize
          </button>
        </div>
      )}

      {/* Pick Slides Action Bar */}
      {pickMode && pickedIds.length > 0 && (
        <div className="shrink-0 px-4 py-2 bg-card border-b border-primary flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold tabular-nums">{pickedIds.length} slides selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                window.location.assign(
                  `/nebula/${deckId}/present?slides=${encodeURIComponent(pickedIds.join(","))}`,
                );
              }}
              className="h-8 px-3 rounded-[10px] bg-affair text-white font-semibold inline-flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" /> Present picked
            </button>
            <button
              type="button"
              disabled={createFromPickedMut.isPending}
              onClick={() => createFromPickedMut.mutate()}
              className="h-8 px-3 rounded-[10px] border border-border bg-background font-medium hover:border-primary"
            >
              New deck from picked
            </button>
            <button
              type="button"
              onClick={() => {
                setPickedIds([]);
                setPickMode(false);
              }}
              className="h-8 px-2.5 rounded-[10px] text-muted-foreground hover:text-foreground"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* 3-Pane Workspace */}
      <div
        className={`flex-1 min-h-0 grid grid-cols-1 ${
          panelOpen
            ? "lg:grid-cols-[248px_minmax(0,1fr)_328px]"
            : "lg:grid-cols-[248px_minmax(0,1fr)]"
        }`}
      >
        {/* Left Slide Rail */}
        <aside className="hidden lg:flex flex-col min-h-0 bg-card border-r border-border">
          <div className="p-2.5 border-b border-border space-y-2 relative" data-nebula-popover="add">
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => setAddMenuOpen((v) => !v)}
              className="w-full h-9 rounded-[10px] bg-primary text-[#140D21] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <Plus className="w-4 h-4" /> Add slide
            </button>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setGridOpen(true)}
                className="h-8 px-2 rounded-[10px] border border-border bg-background text-xs font-medium inline-flex items-center justify-center gap-1 hover:border-primary"
              >
                <LayoutGrid className="w-3.5 h-3.5" /> Grid
              </button>
              <button
                type="button"
                onClick={() => {
                  setPickMode((v) => !v);
                  if (pickMode) setPickedIds([]);
                }}
                className={`h-8 px-2 rounded-[10px] border text-xs font-medium inline-flex items-center justify-center gap-1 ${
                  pickMode
                    ? "border-primary bg-secondary text-foreground"
                    : "border-border bg-background hover:border-primary"
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" /> Pick
              </button>
            </div>

            {addMenuOpen && (
              <div className="absolute left-2.5 right-2.5 top-12 p-1.5 rounded-[10px] bg-card border border-border z-50 space-y-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => addSlideOfType("canvas")}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-[10px] hover:bg-secondary text-left"
                >
                  <Square className="w-3.5 h-3.5" /> Blank Design
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddMenuOpen(false);
                    setLayoutsOpen(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-[10px] hover:bg-secondary text-left"
                >
                  <LayoutTemplate className="w-3.5 h-3.5" /> From Layout
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddMenuOpen(false);
                    setBookPickerMode("insert");
                    setBookPickerOpen(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-[10px] hover:bg-secondary text-left"
                >
                  <BookOpen className="w-3.5 h-3.5" /> Book / Lesson
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddMenuOpen(false);
                    setSimPickerMode("insert");
                    setSimPickerOpen(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-[10px] hover:bg-secondary text-left"
                >
                  <Cpu className="w-3.5 h-3.5" /> Simulation
                </button>
                <button
                  type="button"
                  onClick={() => addSlideOfType("question")}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-[10px] hover:bg-secondary text-left"
                >
                  <MessageSquare className="w-3.5 h-3.5" /> Quick Question
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddMenuOpen(false);
                    setLiveGamePickerMode("insert");
                    setLiveGamePickerOpen(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-[10px] hover:bg-secondary text-left"
                >
                  <Gamepad2 className="w-3.5 h-3.5" /> Live Quiz Game
                </button>
                <button
                  type="button"
                  onClick={() => addSlideOfType("media")}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-[10px] hover:bg-secondary text-left"
                >
                  <Video className="w-3.5 h-3.5" /> Video / Media
                </button>
              </div>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2.5">
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={slides.map((s) => s.id)} strategy={verticalListSortingStrategy}>
                {slides.map((s, idx) => (
                  <SortableSlideItem
                    key={s.id}
                    slide={s}
                    idx={idx}
                    activeIdx={activeIdx}
                    format={format}
                    themeKey={themeKey}
                    brandKit={activeBrandKit}
                    showLogo={showLogo}
                    canEdit={canEdit}
                    pickMode={pickMode}
                    picked={pickedIds.includes(s.id)}
                    totalSlides={slides.length}
                    onSelect={() => {
                      setActiveIdx(idx);
                      setSelectedElId(null);
                    }}
                    onTogglePick={() =>
                      setPickedIds((prev) =>
                        prev.includes(s.id) ? prev.filter((id) => id !== s.id) : [...prev, s.id],
                      )
                    }
                    onToggleHidden={() => {
                      const next = slides.map((x, i) => (i === idx ? { ...x, hidden: !x.hidden } : x));
                      commitSlides(next);
                    }}
                    onRename={(newTitle) => {
                      const next = slides.map((x, i) => (i === idx ? { ...x, title: newTitle } : x));
                      commitSlides(next);
                    }}
                    onDuplicate={() => {
                      const copy = { ...(JSON.parse(JSON.stringify(s)) as NebulaSlide), id: uid("s") };
                      const next = [...slides];
                      next.splice(idx + 1, 0, copy);
                      commitSlides(next);
                      setActiveIdx(idx + 1);
                    }}
                    onDelete={() => {
                      const next = slides.filter((_, i) => i !== idx);
                      commitSlides(next);
                      setActiveIdx(Math.max(0, idx - 1));
                    }}
                  />
                ))}
              </SortableContext>
            </DndContext>
          </div>
        </aside>

        {/* Center Stage */}
        <main className="min-w-0 min-h-0 flex flex-col overflow-hidden p-3 gap-2.5">
          {/* Normal Flat Editor Toolbar (no curved pill outlines) */}
          {canEdit && activeSlide?.type === "canvas" && (
            <div className="shrink-0 flex flex-wrap items-center gap-1 px-2.5 py-1.5 rounded-[10px] bg-card border border-border text-xs relative z-30">
              <button
                type="button"
                onClick={() => addElement("text")}
                className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-[8px] hover:bg-secondary"
              >
                <Type className="w-3.5 h-3.5" /> Text
              </button>

              {/* Shape dropdown */}
              <div className="relative" data-nebula-popover="shape">
                <button
                  type="button"
                  onClick={() => {
                    setShapeMenuOpen((v) => !v);
                    setAlignMenuOpen(false);
                    setLayerMenuOpen(false);
                  }}
                  className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-[8px] hover:bg-secondary"
                >
                  <Square className="w-3.5 h-3.5" /> Shape
                </button>
                {shapeMenuOpen && (
                  <div className="absolute left-0 top-9 w-36 p-1 rounded-[10px] bg-card border border-border z-50 space-y-0.5">
                    {(
                      [
                        ["rect", "Rectangle"],
                        ["circle", "Circle"],
                        ["polygon", "Polygon"],
                        ["line", "Line"],
                        ["arrow", "Arrow"],
                      ] as const
                    ).map(([v, lbl]) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => addElement("shape", v)}
                        className="w-full text-left px-2.5 py-1.5 rounded-[8px] hover:bg-secondary"
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setIconPickerTargetId(null);
                  setIconPickerOpen(true);
                }}
                className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-[8px] hover:bg-secondary"
              >
                <Shapes className="w-3.5 h-3.5" /> Icons
              </button>

              <button
                type="button"
                onClick={() => addElement("chart")}
                className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-[8px] hover:bg-secondary"
              >
                <BarChart3 className="w-3.5 h-3.5" /> Chart
              </button>

              <button
                type="button"
                disabled={uploadingImage}
                onClick={() => imageUploadRef.current?.click()}
                className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-[8px] hover:bg-secondary disabled:opacity-50"
              >
                <ImageIcon className="w-3.5 h-3.5" /> {uploadingImage ? "Uploading" : "Image"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setQrEditTarget(null);
                  setQrOpen(true);
                }}
                className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-[8px] hover:bg-secondary"
              >
                <QrCode className="w-3.5 h-3.5" /> QR
              </button>
              <button
                type="button"
                onClick={() => addElement("table")}
                className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-[8px] hover:bg-secondary"
              >
                <Table2 className="w-3.5 h-3.5" /> Table
              </button>
              <button
                type="button"
                onClick={() => setLayoutsOpen(true)}
                className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-[8px] hover:bg-secondary"
              >
                <LayoutTemplate className="w-3.5 h-3.5" /> Layout
              </button>

              {selectedEl && (
                <>
                  <span className="w-px h-5 bg-border mx-1" />

                  {(selectedEl.k === "text" || selectedEl.k === "badge" || selectedEl.k === "metric") && (
                    <>
                      <div className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            patchEl(selectedEl.id, { size: Math.max(12, (selectedEl.size || 36) - 2) })
                          }
                          className="h-8 w-7 inline-flex items-center justify-center rounded-[8px] hover:bg-secondary"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          type="number"
                          value={selectedEl.size || 36}
                          onChange={(e) =>
                            patchEl(selectedEl.id, { size: Math.max(10, Number(e.target.value) || 12) })
                          }
                          className="w-12 h-7 text-center font-mono tabular-nums text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => patchEl(selectedEl.id, { size: (selectedEl.size || 36) + 2 })}
                          className="h-8 w-7 inline-flex items-center justify-center rounded-[8px] hover:bg-secondary"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => patchEl(selectedEl.id, { b: !selectedEl.b })}
                        className={`h-8 w-8 inline-flex items-center justify-center rounded-[8px] ${
                          selectedEl.b ? "bg-affair text-white" : "hover:bg-secondary"
                        }`}
                        title="Bold"
                      >
                        <Bold className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => patchEl(selectedEl.id, { italic: !selectedEl.italic })}
                        className={`h-8 w-8 inline-flex items-center justify-center rounded-[8px] ${
                          selectedEl.italic ? "bg-affair text-white" : "hover:bg-secondary"
                        }`}
                        title="Italic"
                      >
                        <Italic className="w-3.5 h-3.5" />
                      </button>
                      <div className="inline-flex items-center gap-0.5">
                        {(
                          [
                            ["l", AlignLeft],
                            ["c", AlignCenter],
                            ["r", AlignRight],
                          ] as const
                        ).map(([al, Icon]) => (
                          <button
                            key={al}
                            type="button"
                            onClick={() => patchEl(selectedEl.id, { al })}
                            className={`h-8 w-7 inline-flex items-center justify-center rounded-[8px] ${
                              selectedEl.al === al ? "bg-affair text-white" : "hover:bg-secondary"
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const nextDir = selectedEl.dir === "rtl" ? "ltr" : "rtl";
                          const nextAl =
                            selectedEl.al === "c" ? "c" : nextDir === "rtl" ? "r" : "l";
                          patchEl(selectedEl.id, { dir: nextDir, al: nextAl });
                        }}
                        className={`h-8 px-2 rounded-[8px] font-mono ${
                          selectedEl.dir === "rtl"
                            ? "bg-affair text-white font-bold"
                            : "hover:bg-secondary"
                        }`}
                        title="Toggle RTL direction"
                      >
                        RTL
                      </button>
                    </>
                  )}

                  {/* Align dropdown */}
                  <div className="relative" data-nebula-popover="align">
                    <button
                      type="button"
                      onClick={() => {
                        setAlignMenuOpen((v) => !v);
                        setLayerMenuOpen(false);
                        setShapeMenuOpen(false);
                      }}
                      className="h-8 px-2 rounded-[8px] hover:bg-secondary"
                    >
                      Align
                    </button>
                    {alignMenuOpen && (
                      <div className="absolute left-0 top-9 w-36 p-1 rounded-[10px] bg-card border border-border z-50 space-y-0.5">
                        <button type="button" onClick={() => alignSelected("left")} className="w-full text-left px-2.5 py-1.5 rounded-[8px] hover:bg-secondary">Align Left</button>
                        <button type="button" onClick={() => alignSelected("centerX")} className="w-full text-left px-2.5 py-1.5 rounded-[8px] hover:bg-secondary">Center H</button>
                        <button type="button" onClick={() => alignSelected("right")} className="w-full text-left px-2.5 py-1.5 rounded-[8px] hover:bg-secondary">Align Right</button>
                        <button type="button" onClick={() => alignSelected("top")} className="w-full text-left px-2.5 py-1.5 rounded-[8px] hover:bg-secondary">Align Top</button>
                        <button type="button" onClick={() => alignSelected("centerY")} className="w-full text-left px-2.5 py-1.5 rounded-[8px] hover:bg-secondary">Center V</button>
                        <button type="button" onClick={() => alignSelected("bottom")} className="w-full text-left px-2.5 py-1.5 rounded-[8px] hover:bg-secondary">Align Bottom</button>
                      </div>
                    )}
                  </div>

                  {/* Layer dropdown */}
                  <div className="relative" data-nebula-popover="layer">
                    <button
                      type="button"
                      onClick={() => {
                        setLayerMenuOpen((v) => !v);
                        setAlignMenuOpen(false);
                        setShapeMenuOpen(false);
                      }}
                      className="h-8 px-2 rounded-[8px] hover:bg-secondary"
                    >
                      Order
                    </button>
                    {layerMenuOpen && (
                      <div className="absolute left-0 top-9 w-36 p-1 rounded-[10px] bg-card border border-border z-50 space-y-0.5">
                        <button type="button" onClick={() => reorderLayer("front")} className="w-full text-left px-2.5 py-1.5 rounded-[8px] hover:bg-secondary">Bring to Front</button>
                        <button type="button" onClick={() => reorderLayer("up")} className="w-full text-left px-2.5 py-1.5 rounded-[8px] hover:bg-secondary">Bring Forward</button>
                        <button type="button" onClick={() => reorderLayer("down")} className="w-full text-left px-2.5 py-1.5 rounded-[8px] hover:bg-secondary">Send Backward</button>
                        <button type="button" onClick={() => reorderLayer("back")} className="w-full text-left px-2.5 py-1.5 rounded-[8px] hover:bg-secondary">Send to Back</button>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => patchEl(selectedEl.id, { lock: !selectedEl.lock })}
                    className={`h-8 w-8 inline-flex items-center justify-center rounded-[8px] ${
                      selectedEl.lock ? "bg-affair text-white" : "hover:bg-secondary"
                    }`}
                    title={selectedEl.lock ? "Unlock element" : "Lock element"}
                  >
                    {selectedEl.lock ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={duplicateSelectedEl}
                    className="h-8 w-8 inline-flex items-center justify-center rounded-[8px] hover:bg-secondary"
                    title="Duplicate element (Ctrl+D)"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={deleteSelectedEl}
                    className="h-8 w-8 inline-flex items-center justify-center rounded-[8px] text-rose-500 hover:bg-rose-500/10"
                    title="Delete element"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          )}

          {uploadProgress && uploadingImage && (
            <div className="shrink-0">
              <UploadProgressBar
                label={uploadProgress.label}
                percent={uploadProgress.percent}
                onCancel={() => uploadAbortRef.current?.abort()}
              />
            </div>
          )}

          {/* Stage: Fabric.js v6 for canvas slides, ScaledSlideBox for structured slides */}
          <div className="flex-1 min-h-0 rounded-[10px] border border-border overflow-hidden">
            {activeSlide && activeSlide.type === "canvas" ? (
              <FabricCanvasStage
                ref={fabricRef}
                slide={activeSlide}
                format={format}
                themeKey={themeKey}
                brandKit={activeBrandKit}
                showLogo={showLogo}
                logoPos={deckQuery.data.logo_pos}
                canEdit={canEdit}
                selectedElId={selectedElId}
                onSelectEl={setSelectedElId}
                onChangeEls={(nextEls) => patchSlide({ els: nextEls })}
                onUndo={undo}
                onRedo={redo}
                onDuplicateSelected={duplicateSelectedEl}
                onDeleteSelected={deleteSelectedEl}
              />
            ) : activeSlide && activeSlide.type === "live_game" ? (
              <EmbeddedLiveGameSlide
                slide={activeSlide}
                onRunUpdated={(newRunId) => patchSlide({ run_id: newRunId })}
              />
            ) : (
              activeSlide && (
                <ScaledSlideBox
                  slide={activeSlide}
                  format={format}
                  themeKey={themeKey}
                  brandKit={activeBrandKit}
                  showLogo={showLogo}
                  logoPos={deckQuery.data.logo_pos}
                  interactive
                  className="w-full h-full"
                />
              )
            )}
          </div>
        </main>

        {/* Collapsible Right Inspector */}
        {panelOpen && (
          <aside className="hidden lg:flex flex-col min-h-0 bg-card border-l border-border">
            <div className="px-3 pt-2 border-b border-border flex items-center justify-between">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setRightTab("slide")}
                  className={`px-3 py-2 text-xs font-semibold border-b-2 ${
                    rightTab === "slide"
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground"
                  }`}
                >
                  Slide
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab("comments")}
                  className={`px-3 py-2 text-xs font-semibold border-b-2 tabular-nums ${
                    rightTab === "comments"
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground"
                  }`}
                >
                  Comments ({slideComments.length})
                </button>
              </div>
              <button
                type="button"
                onClick={() => setPanelOpen(false)}
                className="p-1.5 rounded-[10px] hover:bg-secondary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-4 text-xs">
              {rightTab === "slide" && activeSlide && (
                <>
                  {selectedEl ? (
                    <div className="space-y-3">
                      <div className="font-semibold uppercase tracking-wider text-muted-foreground">
                        {selectedEl.k} element
                      </div>

                      {/* Geometry */}
                      <div className="grid grid-cols-2 gap-2">
                        {(["x", "y", "w", "h"] as const).map((k) => (
                          <label key={k} className="space-y-1">
                            <span className="text-muted-foreground uppercase">{k}</span>
                            <input
                              type="number"
                              value={Math.round(selectedEl[k])}
                              onChange={(e) =>
                                patchEl(selectedEl.id, { [k]: Number(e.target.value) || 0 })
                              }
                              className="w-full h-8 px-2 rounded-[10px] border border-border bg-background font-mono tabular-nums"
                            />
                          </label>
                        ))}
                        <label className="space-y-1">
                          <span className="text-muted-foreground uppercase">Angle</span>
                          <input
                            type="number"
                            value={Math.round(selectedEl.angle || 0)}
                            onChange={(e) =>
                              patchEl(selectedEl.id, { angle: Number(e.target.value) || 0 })
                            }
                            className="w-full h-8 px-2 rounded-[10px] border border-border bg-background font-mono tabular-nums"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-muted-foreground uppercase">Opacity</span>
                          <input
                            type="number"
                            min={0.1}
                            max={1}
                            step={0.1}
                            value={selectedEl.opacity ?? 1}
                            onChange={(e) =>
                              patchEl(selectedEl.id, {
                                opacity: Math.min(1, Math.max(0.1, Number(e.target.value) || 1)),
                              })
                            }
                            className="w-full h-8 px-2 rounded-[10px] border border-border bg-background font-mono tabular-nums"
                          />
                        </label>
                      </div>

                      {/* Text / Badge / Metric */}
                      {(selectedEl.k === "text" ||
                        selectedEl.k === "badge" ||
                        selectedEl.k === "metric") && (
                        <>
                          <label className="block space-y-1">
                            <span className="text-muted-foreground">
                              {selectedEl.k === "metric" ? "Value" : "Text"}
                            </span>
                            <textarea
                              rows={selectedEl.k === "text" ? 3 : 2}
                              value={selectedEl.text || ""}
                              onChange={(e) => patchEl(selectedEl.id, { text: e.target.value })}
                              className="w-full p-2 rounded-[10px] border border-border bg-background"
                            />
                          </label>
                          {selectedEl.k === "metric" && (
                            <label className="block space-y-1">
                              <span className="text-muted-foreground">Caption</span>
                              <input
                                type="text"
                                value={selectedEl.sub || ""}
                                onChange={(e) => patchEl(selectedEl.id, { sub: e.target.value })}
                                className="w-full h-8 px-2 rounded-[10px] border border-border bg-background"
                              />
                            </label>
                          )}
                          <div className="space-y-1.5">
                            <span className="text-muted-foreground block">Text color</span>
                            <div className="flex flex-wrap gap-1.5">
                              {COLOR_SWATCHES.map((c) => (
                                <button
                                  key={c}
                                  type="button"
                                  onClick={() => patchEl(selectedEl.id, { color: c })}
                                  className={`w-6 h-6 rounded-[10px] border ${
                                    selectedEl.color === c ? "border-primary ring-2 ring-primary/40" : "border-border"
                                  }`}
                                  style={{ backgroundColor: c }}
                                />
                              ))}
                              <input
                                type="color"
                                value={selectedEl.color || "#FFFFFF"}
                                onChange={(e) => patchEl(selectedEl.id, { color: e.target.value })}
                                className="w-7 h-6 rounded-[10px] border border-border cursor-pointer bg-transparent"
                              />
                            </div>
                          </div>
                        </>
                      )}

                      {/* Fill for badge / metric / shape (includes No fill) */}
                      {(selectedEl.k === "badge" ||
                        selectedEl.k === "metric" ||
                        selectedEl.k === "shape") && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-muted-foreground">Fill color</span>
                            <button
                              type="button"
                              onClick={() => patchEl(selectedEl.id, { fill: "transparent" })}
                              className={`px-2 py-0.5 rounded-[8px] text-xs ${
                                selectedEl.fill === "transparent"
                                  ? "bg-affair text-white font-semibold"
                                  : "text-muted-foreground hover:bg-secondary"
                              }`}
                            >
                              No fill
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {COLOR_SWATCHES.map((c) => (
                              <button
                                key={c}
                                type="button"
                                onClick={() => patchEl(selectedEl.id, { fill: c })}
                                className={`w-6 h-6 rounded-[10px] border ${
                                  selectedEl.fill === c ? "border-primary ring-2 ring-primary/40" : "border-border"
                                }`}
                                style={{ backgroundColor: c }}
                              />
                            ))}
                            <input
                              type="color"
                              value={
                                selectedEl.fill && selectedEl.fill !== "transparent"
                                  ? selectedEl.fill
                                  : "#2D203C"
                              }
                              onChange={(e) => patchEl(selectedEl.id, { fill: e.target.value })}
                              className="w-7 h-6 rounded-[10px] border border-border cursor-pointer bg-transparent"
                            />
                          </div>
                        </div>
                      )}

                      {/* Shape specifics */}
                      {selectedEl.k === "shape" && (
                        <div className="space-y-2.5">
                          <label className="block space-y-1">
                            <span className="text-muted-foreground">Shape variant</span>
                            <select
                              value={selectedEl.shape || "round"}
                              onChange={(e) =>
                                patchEl(selectedEl.id, {
                                  shape: e.target.value as NebulaCanvasElement["shape"],
                                })
                              }
                              className="w-full h-8 px-2 rounded-[10px] border border-border bg-background"
                            >
                              <option value="round">Rounded</option>
                              <option value="rect">Rectangle</option>
                              <option value="circle">Circle</option>
                              <option value="line">Line</option>
                              <option value="arrow">Arrow</option>
                            </select>
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <label className="space-y-1">
                              <span className="text-muted-foreground">Stroke</span>
                              <input
                                type="color"
                                value={selectedEl.stroke || "#A880FF"}
                                onChange={(e) => patchEl(selectedEl.id, { stroke: e.target.value })}
                                className="w-full h-8 rounded-[10px] border border-border bg-background cursor-pointer"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="text-muted-foreground">Width</span>
                              <input
                                type="number"
                                min={0}
                                value={selectedEl.sw ?? 2}
                                onChange={(e) =>
                                  patchEl(selectedEl.id, { sw: Math.max(0, Number(e.target.value) || 0) })
                                }
                                className="w-full h-8 px-2 rounded-[10px] border border-border bg-background font-mono tabular-nums"
                              />
                            </label>
                          </div>
                          {(selectedEl.shape === "triangle" || selectedEl.shape === "polygon") && (
                            <label className="block space-y-1">
                              <div className="flex items-center justify-between">
                                <span className="text-muted-foreground">Sides</span>
                                <span className="font-mono tabular-nums text-[11px] text-muted-foreground">
                                  {Math.max(3, Math.min(12, Math.round(selectedEl.sides ?? 3)))}
                                </span>
                              </div>
                              <input
                                type="range"
                                min={3}
                                max={12}
                                step={1}
                                value={Math.max(3, Math.min(12, Math.round(selectedEl.sides ?? 3)))}
                                onChange={(e) =>
                                  patchEl(selectedEl.id, {
                                    shape: "polygon",
                                    sides: Number(e.target.value),
                                  })
                                }
                                className="w-full accent-primary"
                              />
                            </label>
                          )}
                          {selectedEl.shape !== "line" && selectedEl.shape !== "arrow" && selectedEl.shape !== "circle" && (
                            <label className="block space-y-1">
                              <span className="text-muted-foreground">Corner radius</span>
                              <input
                                type="number"
                                min={0}
                                value={
                                  selectedEl.radius ??
                                  (selectedEl.shape === "rect" ||
                                  selectedEl.shape === "triangle" ||
                                  selectedEl.shape === "polygon"
                                    ? 0
                                    : 16)
                                }
                                onChange={(e) =>
                                  patchEl(selectedEl.id, { radius: Math.max(0, Number(e.target.value) || 0) })
                                }
                                className="w-full h-8 px-2 rounded-[10px] border border-border bg-background font-mono tabular-nums"
                              />
                            </label>
                          )}
                        </div>
                      )}

                      {/* Chart specifics */}
                      {selectedEl.k === "chart" && (
                        <div className="space-y-3">
                          <label className="block space-y-1">
                            <span className="text-muted-foreground">Chart title</span>
                            <input
                              type="text"
                              value={selectedEl.chartTitle ?? ""}
                              onChange={(e) => patchEl(selectedEl.id, { chartTitle: e.target.value })}
                              placeholder="Optional title"
                              className="w-full h-8 px-2 rounded-[8px] border border-border bg-background"
                            />
                          </label>
                          <div className="space-y-1">
                            <span className="text-muted-foreground">Type</span>
                            <div className="grid grid-cols-3 gap-1.5">
                              {CHART_TYPES.map((ct) => (
                                <button
                                  key={ct.id}
                                  type="button"
                                  onClick={() => patchEl(selectedEl.id, { chartType: ct.id })}
                                  className={`h-8 px-2 rounded-[8px] border text-[11px] font-medium ${
                                    (selectedEl.chartType || "bar") === ct.id
                                      ? "bg-affair text-white border-affair"
                                      : "bg-background text-muted-foreground border-border hover:text-foreground"
                                  }`}
                                >
                                  {ct.label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <label className="block space-y-1">
                              <span className="text-muted-foreground">Unit</span>
                              <input
                                type="text"
                                value={selectedEl.chartUnit ?? ""}
                                onChange={(e) => patchEl(selectedEl.id, { chartUnit: e.target.value })}
                                placeholder="e.g. %, km"
                                className="w-full h-8 px-2 rounded-[8px] border border-border bg-background"
                              />
                            </label>
                            {selectedEl.chartType !== "pie" && selectedEl.chartType !== "donut" && (
                              <label className="block space-y-1">
                                <span className="text-muted-foreground">Color</span>
                                <input
                                  type="color"
                                  value={selectedEl.color || "#A880FF"}
                                  onChange={(e) => patchEl(selectedEl.id, { color: e.target.value })}
                                  className="w-full h-8 p-0.5 rounded-[8px] border border-border bg-background cursor-pointer"
                                />
                              </label>
                            )}
                          </div>
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-muted-foreground">Data rows</span>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextLabels = [...(selectedEl.chartLabels ?? ["Q1", "Q2", "Q3", "Q4"]), `Item ${(selectedEl.chartLabels?.length ?? 4) + 1}`];
                                  const nextVals = [...(selectedEl.chartValues ?? [32, 48, 41, 67]), 25];
                                  const nextColors = [...(selectedEl.chartColors ?? CHART_PALETTE.slice(0, (selectedEl.chartLabels?.length ?? 4))), CHART_PALETTE[(selectedEl.chartLabels?.length ?? 4) % CHART_PALETTE.length]];
                                  patchEl(selectedEl.id, { chartLabels: nextLabels, chartValues: nextVals, chartColors: nextColors });
                                }}
                                className="text-[11px] font-medium text-primary hover:underline"
                              >
                                + Add row
                              </button>
                            </div>
                            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                              {(selectedEl.chartLabels ?? ["Q1", "Q2", "Q3", "Q4"]).map((lbl, idx) => {
                                const vals = selectedEl.chartValues ?? [32, 48, 41, 67];
                                const isMulti = selectedEl.chartType === "pie" || selectedEl.chartType === "donut";
                                const sliceColor = selectedEl.chartColors?.[idx] || CHART_PALETTE[idx % CHART_PALETTE.length];
                                return (
                                  <div key={idx} className="flex items-center gap-1.5">
                                    {isMulti && (
                                      <input
                                        type="color"
                                        value={sliceColor}
                                        onChange={(e) => {
                                          const len = (selectedEl.chartLabels ?? ["Q1", "Q2", "Q3", "Q4"]).length;
                                          const nextColors = Array.from({ length: len }, (_, i) => selectedEl.chartColors?.[i] || CHART_PALETTE[i % CHART_PALETTE.length]);
                                          nextColors[idx] = e.target.value;
                                          patchEl(selectedEl.id, { chartColors: nextColors });
                                        }}
                                        className="w-7 h-8 p-0.5 rounded-[6px] border border-border bg-background cursor-pointer shrink-0"
                                        aria-label={`Color for ${lbl}`}
                                      />
                                    )}
                                    <input
                                      type="text"
                                      value={lbl}
                                      onChange={(e) => {
                                        const nextLabels = [...(selectedEl.chartLabels ?? ["Q1", "Q2", "Q3", "Q4"])];
                                        nextLabels[idx] = e.target.value;
                                        patchEl(selectedEl.id, { chartLabels: nextLabels });
                                      }}
                                      className="flex-1 min-w-0 h-8 px-2 rounded-[8px] border border-border bg-background text-xs"
                                    />
                                    <input
                                      type="number"
                                      value={vals[idx] ?? 0}
                                      onChange={(e) => {
                                        const nextVals = [...vals];
                                        nextVals[idx] = Number(e.target.value) || 0;
                                        patchEl(selectedEl.id, { chartValues: nextVals });
                                      }}
                                      className="w-16 h-8 px-2 rounded-[8px] border border-border bg-background text-xs font-mono tabular-nums"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const nextLabels = (selectedEl.chartLabels ?? ["Q1", "Q2", "Q3", "Q4"]).filter((_, i) => i !== idx);
                                        const nextVals = vals.filter((_, i) => i !== idx);
                                        const nextColors = (selectedEl.chartColors ?? []).filter((_, i) => i !== idx);
                                        patchEl(selectedEl.id, { chartLabels: nextLabels, chartValues: nextVals, chartColors: nextColors });
                                      }}
                                      className="h-8 w-7 inline-flex items-center justify-center rounded-[8px] border border-border text-rose-500 hover:border-rose-500 shrink-0"
                                      aria-label="Remove row"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Icon specifics */}
                      {selectedEl.k === "icon" && (
                        <div className="space-y-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              setIconPickerTargetId(selectedEl.id);
                              setIconPickerOpen(true);
                            }}
                            className="w-full h-9 inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-border bg-background hover:border-foreground/50 font-semibold"
                          >
                            <Shapes className="w-3.5 h-3.5" /> Change icon
                          </button>
                          {selectedEl.svg && selectedEl.colorable !== false && (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between">
                                <span className="text-muted-foreground">Icon color</span>
                                <button
                                  type="button"
                                  onClick={() => patchEl(selectedEl.id, { color: undefined })}
                                  className="text-[10px] text-primary hover:underline"
                                >
                                  Original
                                </button>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {COLOR_SWATCHES.map((c) => (
                                  <button
                                    key={c}
                                    type="button"
                                    onClick={() => patchEl(selectedEl.id, { color: c })}
                                    className={`w-6 h-6 rounded-[8px] border ${
                                      selectedEl.color === c ? "border-foreground ring-2 ring-primary/40" : "border-border"
                                    }`}
                                    style={{ backgroundColor: c }}
                                  />
                                ))}
                                <input
                                  type="color"
                                  value={selectedEl.color || "#FFFFFF"}
                                  onChange={(e) => patchEl(selectedEl.id, { color: e.target.value })}
                                  className="w-7 h-6 rounded-[8px] border border-border cursor-pointer bg-transparent"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Image specifics */}
                      {selectedEl.k === "image" && (
                        <div className="space-y-2.5">
                          <button
                            type="button"
                            disabled={uploadingImage}
                            onClick={() => replaceImageUploadRef.current?.click()}
                            className="w-full h-9 inline-flex items-center justify-center gap-1.5 rounded-[10px] bg-primary text-[#140D21] font-semibold"
                          >
                            <Upload className="w-3.5 h-3.5" /> {uploadingImage ? "Uploading" : "Upload image"}
                          </button>
                          <label className="block space-y-1">
                            <span className="text-muted-foreground">Image URL</span>
                            <input
                              type="text"
                              value={selectedEl.src || ""}
                              onChange={(e) => patchEl(selectedEl.id, { src: e.target.value })}
                              placeholder="https://..."
                              className="w-full h-8 px-2 rounded-[10px] border border-border bg-background font-mono"
                            />
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <label className="space-y-1">
                              <span className="text-muted-foreground">Fit</span>
                              <select
                                value={selectedEl.fit || "cover"}
                                onChange={(e) =>
                                  patchEl(selectedEl.id, { fit: e.target.value as "cover" | "contain" })
                                }
                                className="w-full h-8 px-2 rounded-[10px] border border-border bg-background"
                              >
                                <option value="cover">Cover</option>
                                <option value="contain">Contain</option>
                              </select>
                            </label>
                            <label className="space-y-1">
                              <span className="text-muted-foreground">Radius</span>
                              <input
                                type="number"
                                min={0}
                                value={selectedEl.radius ?? 12}
                                onChange={(e) =>
                                  patchEl(selectedEl.id, { radius: Math.max(0, Number(e.target.value) || 0) })
                                }
                                className="w-full h-8 px-2 rounded-[10px] border border-border bg-background font-mono tabular-nums"
                              />
                            </label>
                          </div>
                        </div>
                      )}

                      {/* QR specifics */}
                      {selectedEl.k === "qr" && (
                        <div className="space-y-2.5">
                          <div className="p-2 rounded-[10px] border border-border bg-background font-mono break-all text-muted-foreground">
                            {selectedEl.data || "https://spacepoint.ae"}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setQrEditTarget(selectedEl);
                              setQrOpen(true);
                            }}
                            className="w-full h-9 inline-flex items-center justify-center gap-1.5 rounded-[10px] bg-affair text-white font-semibold"
                          >
                            <QrCode className="w-3.5 h-3.5" /> Open QR Builder
                          </button>
                        </div>
                      )}

                      {/* Table specifics */}
                      {selectedEl.k === "table" && (
                        <div className="space-y-2.5">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const rows = selectedEl.rows ? selectedEl.rows.map((r) => [...r]) : [["A", "B"]];
                                const cols = rows[0]?.length || 2;
                                rows.push(Array(cols).fill("Cell"));
                                patchEl(selectedEl.id, { rows });
                              }}
                              className="flex-1 h-8 rounded-[10px] border border-border bg-background hover:border-primary"
                            >
                              + Row
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const rows = selectedEl.rows ? selectedEl.rows.map((r) => [...r, "Col"]) : [["A", "B"]];
                                patchEl(selectedEl.id, { rows });
                              }}
                              className="flex-1 h-8 rounded-[10px] border border-border bg-background hover:border-primary"
                            >
                              + Col
                            </button>
                          </div>
                          <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                            {(selectedEl.rows ?? []).map((row, ri) => (
                              <div key={ri} className="flex items-center gap-1">
                                {row.map((cell, ci) => (
                                  <input
                                    key={ci}
                                    type="text"
                                    value={cell}
                                    onChange={(e) => {
                                      const nextRows = (selectedEl.rows ?? []).map((r, rIdx) =>
                                        rIdx === ri ? r.map((c, cIdx) => (cIdx === ci ? e.target.value : c)) : r,
                                      );
                                      patchEl(selectedEl.id, { rows: nextRows });
                                    }}
                                    className="min-w-0 flex-1 h-7 px-1.5 rounded-[10px] border border-border bg-background text-xs"
                                  />
                                ))}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={deleteSelectedEl}
                        className="w-full h-8 rounded-[10px] border border-rose-500/40 text-rose-500 font-medium"
                      >
                        Delete element
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <label className="block space-y-1">
                        <span className="text-muted-foreground font-medium">Slide Title</span>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={activeSlide.title}
                          onChange={(e) => patchSlide({ title: e.target.value })}
                          className="w-full h-9 px-3 rounded-[10px] border border-border bg-background"
                        />
                      </label>

                      {activeSlide.type === "canvas" && canEdit && (
                        <div className="space-y-1.5 pt-2 border-t border-border">
                          <div className="flex items-center justify-between">
                            <span className="text-muted-foreground font-medium">Background</span>
                            {activeSlide.bg && (
                              <button
                                type="button"
                                onClick={() => patchSlide({ bg: undefined })}
                                className="text-primary font-medium"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {COLOR_SWATCHES.map((c) => (
                              <button
                                key={c}
                                type="button"
                                onClick={() => patchSlide({ bg: c })}
                                className={`w-6 h-6 rounded-[10px] border ${
                                  activeSlide.bg === c ? "border-primary ring-2 ring-primary/40" : "border-border"
                                }`}
                                style={{ backgroundColor: c }}
                              />
                            ))}
                            <input
                              type="color"
                              value={activeSlide.bg || NEBULA_THEMES[themeKey]?.bg || "#231134"}
                              onChange={(e) => patchSlide({ bg: e.target.value })}
                              className="w-7 h-6 rounded-[10px] border border-border cursor-pointer bg-transparent"
                            />
                          </div>
                        </div>
                      )}

                      {activeSlide.type === "book" && (
                        <div className="space-y-2 pt-2 border-t border-border">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setBookPickerMode("edit");
                                setBookPickerOpen(true);
                              }}
                              className="w-full h-9 px-3 rounded-[10px] bg-affair text-white text-xs font-semibold hover:opacity-90"
                            >
                              Choose Book / Chapters / Lessons
                            </button>
                          )}
                          <div className="text-xs text-muted-foreground space-y-1">
                            <div>
                              <span className="font-medium text-foreground">Book: </span>
                              {activeSlide.book_title || "None"}
                            </div>
                            <div>
                              <span className="font-medium text-foreground">Chapter: </span>
                              {activeSlide.chapter_title || "None"}
                            </div>
                            <div>
                              <span className="font-medium text-foreground">Selected: </span>
                              {(activeSlide.spreads ?? []).length} lesson{(activeSlide.spreads ?? []).length === 1 ? "" : "s"}
                            </div>
                          </div>
                        </div>
                      )}

                      {activeSlide.type === "simulation" && (
                        <div className="space-y-2 pt-2 border-t border-border">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setSimPickerMode("edit");
                                setSimPickerOpen(true);
                              }}
                              className="w-full h-9 px-3 rounded-[10px] bg-affair text-white text-xs font-semibold hover:opacity-90"
                            >
                              Choose Simulation
                            </button>
                          )}
                          <div className="text-xs text-muted-foreground">
                            <span className="font-medium text-foreground">Selected: </span>
                            {activeSlide.sim_title || activeSlide.title}
                          </div>
                        </div>
                      )}

                      {activeSlide.type === "live_game" && (
                        <div className="space-y-2 pt-2 border-t border-border">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setLiveGamePickerMode("edit");
                                setLiveGamePickerOpen(true);
                              }}
                              className="w-full h-9 px-3 rounded-[10px] bg-affair text-white text-xs font-semibold hover:opacity-90"
                            >
                              Pick Template / Create Quiz
                            </button>
                          )}
                          <div className="text-xs text-muted-foreground space-y-1">
                            <div>
                              <span className="font-medium text-foreground">Quiz: </span>
                              {activeSlide.game_title || "None"}
                            </div>
                            {activeSlide.run_id && (
                              <div className="font-mono text-[11px]">Run attached</div>
                            )}
                          </div>
                        </div>
                      )}

                      {activeSlide.type === "question" && (
                        <div className="space-y-2.5 pt-2 border-t border-border">
                          <label className="block space-y-1">
                            <span className="text-muted-foreground font-medium">Question Kind</span>
                            <select
                              disabled={!canEdit}
                              value={activeSlide.kind || "choice"}
                              onChange={(e) => {
                                const nextKind = e.target.value as NonNullable<NebulaSlide["kind"]>;
                                const curOpts = activeSlide.options ?? [];
                                if (nextKind === "thisorthat" && curOpts.length !== 2) {
                                  patchSlide({
                                    kind: nextKind,
                                    options: [
                                      { text: curOpts[0]?.text || "This", correct: Boolean(curOpts[0]?.correct) },
                                      { text: curOpts[1]?.text || "That", correct: Boolean(curOpts[1]?.correct) },
                                    ],
                                  });
                                } else if (nextKind === "match" && !curOpts.some((o) => o.pair)) {
                                  patchSlide({
                                    kind: nextKind,
                                    options: [
                                      { text: "Sun", pair: "Star", correct: false },
                                      { text: "Moon", pair: "Natural satellite", correct: false },
                                      { text: "Mars", pair: "Planet", correct: false },
                                    ],
                                  });
                                } else if (nextKind === "order" && curOpts.length < 3) {
                                  patchSlide({
                                    kind: nextKind,
                                    options: [
                                      { text: "Mercury", correct: false },
                                      { text: "Venus", correct: false },
                                      { text: "Earth", correct: false },
                                      { text: "Mars", correct: false },
                                    ],
                                  });
                                } else {
                                  patchSlide({ kind: nextKind });
                                }
                              }}
                              className="w-full h-9 px-2 rounded-[10px] border border-border bg-background"
                            >
                              <option value="choice">Multiple Choice</option>
                              <option value="thisorthat">This or That</option>
                              <option value="number">Number Estimate</option>
                              <option value="match">Match Pairs</option>
                              <option value="order">Put in Order</option>
                              <option value="words">Word Cloud</option>
                              <option value="rating">1-5 Rating</option>
                              <option value="open">Open Answer</option>
                            </select>
                          </label>
                          <label className="block space-y-1">
                            <span className="text-muted-foreground">Badge</span>
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={activeSlide.badge || ""}
                              onChange={(e) => patchSlide({ badge: e.target.value })}
                              placeholder="QUICK CHECK"
                              className="w-full h-8 px-2.5 rounded-[10px] border border-border bg-background"
                            />
                          </label>

                          {(activeSlide.kind === "choice" ||
                            activeSlide.kind === "thisorthat" ||
                            !activeSlide.kind) && (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between">
                                <span className="text-muted-foreground font-medium">Options</span>
                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      patchSlide({
                                        options: [
                                          ...(activeSlide.options ?? []),
                                          { text: `Option ${(activeSlide.options?.length ?? 0) + 1}`, correct: false },
                                        ],
                                      })
                                    }
                                    className="text-primary font-medium"
                                  >
                                    + Add
                                  </button>
                                )}
                              </div>
                              {(activeSlide.options ?? []).map((opt, oi) => (
                                <div key={oi} className="flex items-center gap-1.5">
                                  <input
                                    type="checkbox"
                                    disabled={!canEdit}
                                    checked={Boolean(opt.correct)}
                                    onChange={(e) => {
                                      const next = (activeSlide.options ?? []).map((o, idx) =>
                                        idx === oi ? { ...o, correct: e.target.checked } : o,
                                      );
                                      patchSlide({ options: next });
                                    }}
                                    className="accent-green-500"
                                    title="Mark correct"
                                  />
                                  <input
                                    type="text"
                                    disabled={!canEdit}
                                    value={opt.text}
                                    onChange={(e) => {
                                      const next = (activeSlide.options ?? []).map((o, idx) =>
                                        idx === oi ? { ...o, text: e.target.value } : o,
                                      );
                                      patchSlide({ options: next });
                                    }}
                                    className="flex-1 min-w-0 h-8 px-2 rounded-[10px] border border-border bg-background"
                                  />
                                  {canEdit && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        patchSlide({
                                          options: (activeSlide.options ?? []).filter((_, idx) => idx !== oi),
                                        })
                                      }
                                      className="p-1 text-rose-500"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {activeSlide.kind === "match" && (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between">
                                <span className="text-muted-foreground font-medium">Match Pairs</span>
                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      patchSlide({
                                        options: [
                                          ...(activeSlide.options ?? []),
                                          { text: "Term", pair: "Definition" },
                                        ],
                                      })
                                    }
                                    className="text-primary font-medium"
                                  >
                                    + Pair
                                  </button>
                                )}
                              </div>
                              {(activeSlide.options ?? []).map((opt, oi) => (
                                <div key={oi} className="flex items-center gap-1">
                                  <input
                                    type="text"
                                    disabled={!canEdit}
                                    value={opt.text}
                                    placeholder="Left"
                                    onChange={(e) => {
                                      const next = (activeSlide.options ?? []).map((o, idx) =>
                                        idx === oi ? { ...o, text: e.target.value } : o,
                                      );
                                      patchSlide({ options: next });
                                    }}
                                    className="flex-1 min-w-0 h-8 px-2 rounded-[10px] border border-border bg-background"
                                  />
                                  <input
                                    type="text"
                                    disabled={!canEdit}
                                    value={opt.pair || ""}
                                    placeholder="Right"
                                    onChange={(e) => {
                                      const next = (activeSlide.options ?? []).map((o, idx) =>
                                        idx === oi ? { ...o, pair: e.target.value } : o,
                                      );
                                      patchSlide({ options: next });
                                    }}
                                    className="flex-1 min-w-0 h-8 px-2 rounded-[10px] border border-border bg-background"
                                  />
                                </div>
                              ))}
                            </div>
                          )}

                          {activeSlide.kind === "order" && (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between">
                                <span className="text-muted-foreground font-medium">Correct Order</span>
                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      patchSlide({
                                        options: [
                                          ...(activeSlide.options ?? []),
                                          { text: `Step ${(activeSlide.options?.length ?? 0) + 1}` },
                                        ],
                                      })
                                    }
                                    className="text-primary font-medium"
                                  >
                                    + Step
                                  </button>
                                )}
                              </div>
                              {(activeSlide.options ?? []).map((opt, oi) => (
                                <div key={oi} className="flex items-center gap-1.5">
                                  <span className="font-mono tabular-nums text-muted-foreground">{oi + 1}.</span>
                                  <input
                                    type="text"
                                    disabled={!canEdit}
                                    value={opt.text}
                                    onChange={(e) => {
                                      const next = (activeSlide.options ?? []).map((o, idx) =>
                                        idx === oi ? { ...o, text: e.target.value } : o,
                                      );
                                      patchSlide({ options: next });
                                    }}
                                    className="flex-1 min-w-0 h-8 px-2 rounded-[10px] border border-border bg-background"
                                  />
                                </div>
                              ))}
                            </div>
                          )}

                          {activeSlide.kind === "number" && (
                            <div className="grid grid-cols-3 gap-1.5">
                              <label className="space-y-1">
                                <span className="text-muted-foreground">Answer</span>
                                <input
                                  type="number"
                                  disabled={!canEdit}
                                  value={activeSlide.answer ?? ""}
                                  onChange={(e) =>
                                    patchSlide({ answer: e.target.value === "" ? undefined : Number(e.target.value) })
                                  }
                                  className="w-full h-8 px-2 rounded-[10px] border border-border bg-background font-mono tabular-nums"
                                />
                              </label>
                              <label className="space-y-1">
                                <span className="text-muted-foreground">Unit</span>
                                <input
                                  type="text"
                                  disabled={!canEdit}
                                  value={activeSlide.unit || ""}
                                  onChange={(e) => patchSlide({ unit: e.target.value })}
                                  className="w-full h-8 px-2 rounded-[10px] border border-border bg-background"
                                />
                              </label>
                              <label className="space-y-1">
                                <span className="text-muted-foreground">Tol</span>
                                <input
                                  type="number"
                                  disabled={!canEdit}
                                  value={activeSlide.tolerance ?? 0}
                                  onChange={(e) => patchSlide({ tolerance: Number(e.target.value) || 0 })}
                                  className="w-full h-8 px-2 rounded-[10px] border border-border bg-background font-mono tabular-nums"
                                />
                              </label>
                            </div>
                          )}

                          <label className="block space-y-1">
                            <span className="text-muted-foreground">Explanation (on reveal)</span>
                            <textarea
                              rows={2}
                              disabled={!canEdit}
                              value={activeSlide.explain || ""}
                              onChange={(e) => patchSlide({ explain: e.target.value })}
                              className="w-full p-2 rounded-[10px] border border-border bg-background"
                            />
                          </label>
                        </div>
                      )}

                      {activeSlide.type === "media" && (
                        <div className="space-y-2 pt-2 border-t border-border">
                          {canEdit && (
                            <button
                              type="button"
                              disabled={uploadingVideo}
                              onClick={() => videoUploadRef.current?.click()}
                              className="w-full h-9 px-3 rounded-[10px] bg-affair text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                            >
                              <Upload className="w-3.5 h-3.5" />
                              {uploadingVideo ? "Uploading video..." : "Upload Video"}
                            </button>
                          )}
                          {uploadProgress && uploadingVideo && (
                            <UploadProgressBar
                              label={uploadProgress.label}
                              percent={uploadProgress.percent}
                              onCancel={() => uploadAbortRef.current?.abort()}
                            />
                          )}
                          <label className="block space-y-1">
                            <span className="text-muted-foreground">Video URL</span>
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={activeSlide.media_url || ""}
                              onChange={(e) => patchSlide({ media_kind: "video", media_url: e.target.value })}
                              placeholder="https://... or upload above"
                              className="w-full h-9 px-2.5 rounded-[10px] border border-border bg-background font-mono"
                            />
                          </label>
                        </div>
                      )}

                      <label className="block space-y-1 pt-2 border-t border-border">
                        <span className="text-muted-foreground font-medium">Speaker Notes</span>
                        <textarea
                          rows={4}
                          disabled={!canEdit}
                          value={activeSlide.notes || ""}
                          onChange={(e) => patchSlide({ notes: e.target.value })}
                          className="w-full p-2.5 rounded-[10px] border border-border bg-background"
                        />
                      </label>
                    </div>
                  )}
                </>
              )}

              {rightTab === "comments" && (
                <div className="space-y-3">
                  {slideComments.length === 0 ? (
                    <p className="text-muted-foreground">No comments on this slide yet.</p>
                  ) : (
                    slideComments.map((c) => (
                      <div
                        key={c.id}
                        className={`p-3 rounded-[10px] border border-border bg-background space-y-1 ${
                          c.is_resolved ? "opacity-60" : ""
                        }`}
                      >
                        <div className="font-semibold">{c.author_name || "Team"}</div>
                        <p className="leading-relaxed">{c.body}</p>
                        <button
                          type="button"
                          onClick={async () => {
                            await updateNebulaCommentApi(c.id, !c.is_resolved);
                            qc.invalidateQueries({ queryKey: ["nebula-comments", deckId] });
                          }}
                          className="text-primary font-medium"
                        >
                          {c.is_resolved ? "Reopen" : "Resolve"}
                        </button>
                      </div>
                    ))
                  )}
                  <div className="pt-2 border-t border-border space-y-2">
                    <textarea
                      rows={2}
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Add a comment on this slide"
                      className="w-full p-2 rounded-[10px] border border-border bg-background"
                    />
                    <button
                      type="button"
                      disabled={!commentText.trim() || commentMut.isPending}
                      onClick={() => commentMut.mutate()}
                      className="w-full h-9 rounded-[10px] bg-affair text-white font-semibold disabled:opacity-40"
                    >
                      Post Comment
                    </button>
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Grid View Light-Table Modal */}
      {gridOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-6xl max-h-[90vh] flex flex-col rounded-[10px] bg-card border border-border overflow-hidden">
            <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <LayoutGrid className="w-4 h-4 text-primary" />
                <h2 className="text-sm font-semibold tabular-nums">
                  All Slides ({slides.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setGridOpen(false)}
                className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] hover:bg-secondary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {slides.map((s, idx) => (
                <div
                  key={s.id}
                  className={`rounded-[10px] border-2 overflow-hidden bg-background flex flex-col ${
                    idx === activeIdx ? "border-primary" : "border-border hover:border-affair"
                  } ${s.hidden ? "opacity-55" : ""}`}
                >
                  <div
                    onClick={() => {
                      setActiveIdx(idx);
                      setSelectedElId(null);
                      setGridOpen(false);
                    }}
                    className="cursor-pointer"
                    style={{ aspectRatio: `${fmtSpec.w}/${fmtSpec.h}` }}
                  >
                    <ScaledSlideBox
                      slide={s}
                      format={format}
                      themeKey={themeKey}
                      brandKit={activeBrandKit}
                      showLogo={showLogo}
                      className="w-full h-full"
                    />
                  </div>
                  <div className="px-2.5 py-2 border-t border-border flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono tabular-nums text-muted-foreground shrink-0">
                      {idx + 1}
                    </span>
                    <span className="flex-1 min-w-0 break-words">{s.title}</span>
                    {canEdit && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            commitSlides(
                              slides.map((x, i) => (i === idx ? { ...x, hidden: !x.hidden } : x)),
                            );
                          }}
                          className="p-1 rounded-[10px] hover:bg-secondary"
                        >
                          {s.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const copy = { ...(JSON.parse(JSON.stringify(s)) as NebulaSlide), id: uid("s") };
                            const next = [...slides];
                            next.splice(idx + 1, 0, copy);
                            commitSlides(next);
                          }}
                          className="p-1 rounded-[10px] hover:bg-secondary"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {slides.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = slides.filter((_, i) => i !== idx);
                              commitSlides(next);
                              setActiveIdx(Math.max(0, Math.min(activeIdx, next.length - 1)));
                            }}
                            className="p-1 rounded-[10px] text-rose-500 hover:bg-secondary"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Layouts Picker Modal */}
      {layoutsOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-[10px] bg-card border border-border overflow-hidden">
            <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <LayoutTemplate className="w-4 h-4 text-primary" />
                <h2 className="text-sm font-semibold">Slide Layouts</h2>
                <div className="flex items-center gap-1 ml-3">
                  <button
                    type="button"
                    onClick={() => setLayoutsTab("builtin")}
                    className={`h-8 px-3 rounded-[10px] border text-xs font-medium ${
                      layoutsTab === "builtin"
                        ? "bg-affair text-white border-affair"
                        : "bg-background border-border"
                    }`}
                  >
                    Built-in ({BUILTIN_LAYOUTS.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLayoutsTab("saved")}
                    className={`h-8 px-3 rounded-[10px] border text-xs font-medium ${
                      layoutsTab === "saved"
                        ? "bg-affair text-white border-affair"
                        : "bg-background border-border"
                    }`}
                  >
                    Saved ({savedLayouts.length})
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {layoutsTab === "builtin" && (
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showAllFormats}
                      onChange={(e) => setShowAllFormats(e.target.checked)}
                      className="accent-primary"
                    />
                    <span>All formats</span>
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => setLayoutsOpen(false)}
                  className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] hover:bg-secondary"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {layoutsTab === "saved" && canManageLayouts && activeSlide?.type === "canvas" && (
                <div className="p-3.5 rounded-[10px] border border-border bg-background flex flex-wrap items-end gap-2.5 text-xs">
                  <label className="flex-1 min-w-[180px] space-y-1">
                    <span className="text-muted-foreground font-medium">Save current slide as layout</span>
                    <input
                      type="text"
                      value={newLayoutName}
                      onChange={(e) => setNewLayoutName(e.target.value)}
                      placeholder="Layout name"
                      className="w-full h-9 px-3 rounded-[10px] border border-border bg-card"
                    />
                  </label>
                  <label className="w-40 space-y-1">
                    <span className="text-muted-foreground font-medium">Category</span>
                    <input
                      type="text"
                      value={newLayoutCategory}
                      onChange={(e) => setNewLayoutCategory(e.target.value)}
                      placeholder="Custom"
                      className="w-full h-9 px-3 rounded-[10px] border border-border bg-card"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!newLayoutName.trim() || saveLayoutMut.isPending}
                    onClick={() => saveLayoutMut.mutate()}
                    className="h-9 px-4 rounded-[10px] bg-primary text-[#140D21] font-semibold disabled:opacity-40"
                  >
                    Save Layout
                  </button>
                </div>
              )}

              {layoutsTab === "builtin" ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredBuiltinLayouts.map((preset) => (
                    <div
                      key={preset.id}
                      className="rounded-[10px] border border-border bg-background overflow-hidden flex flex-col"
                    >
                      <div style={{ aspectRatio: `${NEBULA_FORMATS[preset.format].w}/${NEBULA_FORMATS[preset.format].h}`, maxHeight: 190 }}>
                        <ScaledSlideBox
                          slide={{
                            id: preset.id,
                            type: "canvas",
                            title: preset.name,
                            bg: preset.bg,
                            els: cloneLayoutElements(preset.elements_json),
                          }}
                          format={preset.format}
                          themeKey={themeKey}
                          brandKit={activeBrandKit}
                          showLogo={false}
                          className="w-full h-full"
                        />
                      </div>
                      <div className="p-3 border-t border-border space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">{preset.name}</span>
                          <span className="px-2 py-0.5 rounded-[10px] border border-border bg-card font-mono tabular-nums text-muted-foreground">
                            {NEBULA_FORMATS[preset.format].short}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => applyLayout(preset, "insert")}
                            className="flex-1 h-8 rounded-[10px] bg-affair text-white font-semibold"
                          >
                            Insert slide
                          </button>
                          {activeSlide?.type === "canvas" && (
                            <button
                              type="button"
                              onClick={() => applyLayout(preset, "replace")}
                              className="flex-1 h-8 rounded-[10px] border border-border bg-card font-medium hover:border-primary"
                            >
                              Replace current
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : savedLayouts.length === 0 ? (
                <div className="p-10 rounded-[10px] border border-dashed border-border text-center text-xs text-muted-foreground">
                  No saved custom layouts yet. Save your current canvas slide above to reuse it across decks.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {savedLayouts.map((preset) => (
                    <div
                      key={preset.id}
                      className="rounded-[10px] border border-border bg-background overflow-hidden flex flex-col"
                    >
                      <div style={{ aspectRatio: `${NEBULA_FORMATS[preset.format].w}/${NEBULA_FORMATS[preset.format].h}`, maxHeight: 190 }}>
                        <ScaledSlideBox
                          slide={{
                            id: preset.id,
                            type: "canvas",
                            title: preset.name,
                            bg: preset.bg || undefined,
                            els: preset.elements_json,
                          }}
                          format={preset.format}
                          themeKey={themeKey}
                          brandKit={activeBrandKit}
                          showLogo={false}
                          className="w-full h-full"
                        />
                      </div>
                      <div className="p-3 border-t border-border space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">{preset.name}</span>
                          <span className="text-muted-foreground">{preset.category}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => applyLayout(preset, "insert")}
                            className="flex-1 h-8 rounded-[10px] bg-affair text-white font-semibold"
                          >
                            Insert slide
                          </button>
                          {activeSlide?.type === "canvas" && (
                            <button
                              type="button"
                              onClick={() => applyLayout(preset, "replace")}
                              className="flex-1 h-8 rounded-[10px] border border-border bg-card font-medium hover:border-primary"
                            >
                              Replace
                            </button>
                          )}
                          {preset.can_manage && (
                            <button
                              type="button"
                              onClick={() => deleteLayoutMut.mutate(preset.id)}
                              className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] border border-border text-rose-500 hover:border-rose-500"
                              aria-label="Delete layout"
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
            </div>
          </div>
        </div>
      )}

      {/* AI JSON Append Modal */}
      {jsonModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-[10px] bg-card border border-border p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Append Slides from AI JSON</h2>
              <button type="button" onClick={() => setJsonModalOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={10}
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              placeholder='Paste JSON starting with { "slides": [...] }'
              className="w-full p-3 rounded-[10px] border border-border bg-background font-mono text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setJsonModalOpen(false)}
                className="h-9 px-3 rounded-[10px] border border-border text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!jsonText.trim() || appendJsonMut.isPending}
                onClick={() => appendJsonMut.mutate()}
                className="h-9 px-4 rounded-[10px] bg-affair text-white text-xs font-semibold disabled:opacity-40"
              >
                Append Slides
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PPTX / PDF Append Import Modal */}
      {importFileOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-[10px] bg-card border border-border p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Append Slides from PPTX or PDF</h2>
              <button type="button" onClick={() => setImportFileOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="file"
              accept=".pptx,.ppt,.pdf"
              onChange={(e) => setImportFile(e.target.files?.[0] || null)}
              className="w-full p-2.5 rounded-[10px] border border-border bg-background"
            />
            {importFile && !importFile.name.toLowerCase().endsWith(".pdf") && (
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
            )}
            {uploadProgress && appendFileMut.isPending && (
              <UploadProgressBar
                label={uploadProgress.label}
                percent={uploadProgress.percent}
                onCancel={() => uploadAbortRef.current?.abort()}
              />
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  uploadAbortRef.current?.abort();
                  setImportFileOpen(false);
                }}
                className="h-9 px-3 rounded-[10px] border border-border font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!importFile || appendFileMut.isPending}
                onClick={() => appendFileMut.mutate()}
                className="h-9 px-4 rounded-[10px] bg-affair text-white font-semibold disabled:opacity-40"
              >
                {appendFileMut.isPending ? "Importing" : "Append Slides"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-Slide QR Code Builder */}
      <QrBuilderModal
        open={qrOpen}
        onClose={() => {
          setQrOpen(false);
          setQrEditTarget(null);
        }}
        initialElement={qrEditTarget}
        onInsert={(qr) => {
          if (qrEditTarget) {
            patchEl(qrEditTarget.id, {
              data: qr.data,
              color: qr.color,
              bg: qr.bg,
              ecl: qr.ecl,
            });
          } else {
            insertCanvasElement({
              id: uid("el"),
              k: "qr",
              x: 240,
              y: 220,
              w: 240,
              h: 240,
              data: qr.data,
              color: qr.color,
              bg: qr.bg,
              ecl: qr.ecl,
            });
          }
        }}
      />
      <BookPickerModal
        open={bookPickerOpen}
        books={embedQuery.data?.books ?? []}
        initialBookId={bookPickerMode === "edit" ? activeSlide?.book_id : undefined}
        initialChapterKey={bookPickerMode === "edit" ? activeSlide?.chapter_key : undefined}
        initialSpreads={bookPickerMode === "edit" ? activeSlide?.spreads : undefined}
        onClose={() => setBookPickerOpen(false)}
        onConfirm={(sel) => {
          setBookPickerOpen(false);
          if (bookPickerMode === "edit" && activeSlide?.type === "book") {
            patchSlide({
              title: sel.spreads[0]?.title_en || sel.chapter_title || sel.book_title,
              book_id: sel.book_id,
              book_title: sel.book_title,
              chapter_key: sel.chapter_key,
              chapter_title: sel.chapter_title,
              spreads: sel.spreads,
            });
          } else {
            const ns: NebulaSlide = {
              id: uid("s"),
              type: "book",
              title: sel.spreads[0]?.title_en || sel.chapter_title || sel.book_title,
              book_id: sel.book_id,
              book_title: sel.book_title,
              chapter_key: sel.chapter_key,
              chapter_title: sel.chapter_title,
              spreads: sel.spreads,
              show_qr: true,
            };
            const next = [...slides];
            next.splice(activeIdx + 1, 0, ns);
            commitSlides(next);
            setActiveIdx(activeIdx + 1);
            setSelectedElId(null);
          }
        }}
      />

      <SimulatorPickerModal
        open={simPickerOpen}
        simulations={embedQuery.data?.simulations ?? []}
        selectedProvider={simPickerMode === "edit" ? activeSlide?.provider : undefined}
        selectedKey={simPickerMode === "edit" ? activeSlide?.target_id : undefined}
        onClose={() => setSimPickerOpen(false)}
        onSelect={(sim) => {
          setSimPickerOpen(false);
          if (simPickerMode === "edit" && activeSlide?.type === "simulation") {
            patchSlide({
              provider: sim.provider,
              target_id: sim.key,
              sim_title: sim.title,
              title: sim.title,
            });
          } else {
            const ns: NebulaSlide = {
              id: uid("s"),
              type: "simulation",
              title: sim.title,
              provider: sim.provider,
              target_id: sim.key,
              sim_title: sim.title,
              show_qr: true,
            };
            const next = [...slides];
            next.splice(activeIdx + 1, 0, ns);
            commitSlides(next);
            setActiveIdx(activeIdx + 1);
            setSelectedElId(null);
          }
        }}
      />

      <LiveGamePickerModal
        open={liveGamePickerOpen}
        deckId={deckId}
        templates={embedQuery.data?.game_templates ?? []}
        runs={embedQuery.data?.game_runs ?? []}
        sessions={embedQuery.data?.sessions ?? []}
        onClose={() => setLiveGamePickerOpen(false)}
        onTemplateCreated={() => qc.invalidateQueries({ queryKey: ["nebula-embeddables"] })}
        onAttachRun={(run) => {
          setLiveGamePickerOpen(false);
          qc.invalidateQueries({ queryKey: ["nebula-embeddables"] });
          if (liveGamePickerMode === "edit" && activeSlide?.type === "live_game") {
            patchSlide({
              run_id: run.run_id,
              game_id: run.game_id,
              game_title: run.game_title,
              title: run.game_title,
            });
          } else {
            const ns: NebulaSlide = {
              id: uid("s"),
              type: "live_game",
              title: run.game_title,
              run_id: run.run_id,
              game_id: run.game_id,
              game_title: run.game_title,
            };
            const next = [...slides];
            next.splice(activeIdx + 1, 0, ns);
            commitSlides(next);
            setActiveIdx(activeIdx + 1);
            setSelectedElId(null);
          }
        }}
      />
      <ShareDeckModal
        deck={shareOpen && deckQuery.data ? deckQuery.data : null}
        onClose={() => setShareOpen(false)}
        onUpdated={(updated) => {
          qc.setQueryData(["nebula-deck", deckId], (prev: typeof deckQuery.data) =>
            prev ? { ...prev, ...updated } : prev,
          );
        }}
      />
      <IconPickerModal
        open={iconPickerOpen}
        onClose={() => {
          setIconPickerOpen(false);
          setIconPickerTargetId(null);
        }}
        isOrgUser={activeRole === "organization"}
        onPick={(picked: PickedIconPayload) => {
          if (!activeSlide || activeSlide.type !== "canvas") return;
          if (iconPickerTargetId) {
            patchEl(iconPickerTargetId, {
              iconName: picked.iconName || picked.name,
              iconId: picked.iconId,
              svg: picked.svg,
              src: picked.src,
              colorable: picked.colorable,
            });
            return;
          }
          const aspect = (picked.width || 1) / Math.max(1, picked.height || 1);
          const base = 180;
          const w = aspect >= 1 ? base : Math.round(base * aspect);
          const h = aspect >= 1 ? Math.round(base / aspect) : base;
          insertCanvasElement({
            id: uid("el"),
            k: "icon",
            x: Math.round((fmtSpec.w - w) / 2),
            y: Math.round((fmtSpec.h - h) / 2),
            w: Math.max(48, w),
            h: Math.max(48, h),
            iconName: picked.iconName || picked.name,
            iconId: picked.iconId,
            svg: picked.svg,
            src: picked.src,
            colorable: picked.colorable,
            color: picked.colorable ? (NEBULA_THEMES[themeKey]?.accent || "#A880FF") : undefined,
          });
        }}
      />
      <BrandKitModal
        open={brandKitOpen}
        onClose={() => setBrandKitOpen(false)}
        initialTab="themes"
        scopeLabel={activeRole === "organization" ? "Organization Kit" : "SpacePoint Global"}
      />
    </div>
  );
}
