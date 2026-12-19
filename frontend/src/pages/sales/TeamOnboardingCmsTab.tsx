import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Clock,
  Eye,
  FileText,
  HelpCircle,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  Video,
} from "lucide-react";
import {
  createOnboardingItemApi,
  createOnboardingStageApi,
  deleteOnboardingItemApi,
  deleteOnboardingStageApi,
  updateOnboardingItemApi,
  updateOnboardingStageApi,
  updateSalesTimeLimitsApi,
  uploadOnboardingItemAssetApi,
  type OnboardingItem,
  type OnboardingItemType,
  type OnboardingQuizQuestion,
  type OnboardingStage,
  type OnboardingStageProgress,
  type OnboardingState,
  type SalesFullConfig,
} from "@/api/sales";
import { MarkdownContent } from "@/components/lms/MarkdownContent";
import { MarkdownToolbar } from "@/components/lms/MarkdownToolbar";
import { VideoPlayer } from "@/components/video/VideoPlayer";
import { useToast } from "@/components/ui/toast";
import { cn, ensureAbsoluteUrl, getErrorMessage } from "@/lib/utils";
import { SalesBadge } from "./common";
import { OnboardingPlayer } from "./OnboardingPlayer";

const TYPE_META: Record<
  OnboardingItemType,
  { label: string; icon: typeof Video }
> = {
  video: { label: "Video", icon: Video },
  text: { label: "Text", icon: FileText },
  pdf: { label: "PDF", icon: FileText },
  document: { label: "Document", icon: FileText },
  quiz: { label: "Quiz", icon: HelpCircle },
  upload: { label: "Upload", icon: Upload },
};

const EDITABLE_TYPES: OnboardingItemType[] = ["video", "text", "pdf", "quiz", "upload"];

export function TeamOnboardingCmsTab({ config }: { config: SalesFullConfig }) {
  const toast = useToast();
  const qc = useQueryClient();
  const mdRef = useRef<HTMLTextAreaElement>(null);
  const assetFileRef = useRef<HTMLInputElement>(null);

  const sortedStages = useMemo(
    () =>
      [...(config.onboarding_stages || [])]
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((st) => ({
          ...st,
          items: [...(st.items || [])].sort((a, b) => a.sort_order - b.sort_order),
        })),
    [config.onboarding_stages],
  );

  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [deadlineDays, setDeadlineDays] = useState(config.time_limits.onboarding_deadline_days ?? 7);
  const [extDays, setExtDays] = useState(config.time_limits.onboarding_extension_days ?? 1);

  // Selected entity in CMS: either a stage or an item
  const [editKind, setEditKind] = useState<"stage" | "item">(() =>
    sortedStages[0]?.items[0] ? "item" : "stage",
  );
  const [editingStageId, setEditingStageId] = useState<string | "new" | null>(
    sortedStages[0]?.id ?? null,
  );
  const [editingItemId, setEditingItemId] = useState<string | "new" | null>(
    sortedStages[0]?.items[0]?.id ?? null,
  );

  // Stage form fields
  const [stageTitle, setStageTitle] = useState("");
  const [stageDesc, setStageDesc] = useState("");
  const [stageRequiresApproval, setStageRequiresApproval] = useState(false);
  const [stageDeadlineDays, setStageDeadlineDays] = useState<string>("");

  // Item form fields
  const [itemStageId, setItemStageId] = useState<string>("");
  const [itemType, setItemType] = useState<OnboardingItemType>("video");
  const [title, setTitle] = useState("");
  const [durationLabel, setDurationLabel] = useState("5 min");
  const [description, setDescription] = useState("");
  const [isRequired, setIsRequired] = useState(true);
  const [videoUrl, setVideoUrl] = useState("");
  const [bodyMarkdown, setBodyMarkdown] = useState("");
  const [showMdPreview, setShowMdPreview] = useState(false);
  const [pdfExternalUrl, setPdfExternalUrl] = useState("");
  const [assetUrlPreview, setAssetUrlPreview] = useState<string | null>(null);
  const [assetFilename, setAssetFilename] = useState<string | null>(null);
  const [passScore, setPassScore] = useState(100);
  const [questions, setQuestions] = useState<OnboardingQuizQuestion[]>([]);
  const [acceptUrl, setAcceptUrl] = useState(true);
  const [acceptFile, setAcceptFile] = useState(true);

  const loadStageIntoForm = (st: OnboardingStage) => {
    setEditKind("stage");
    setEditingStageId(st.id);
    setStageTitle(st.title);
    setStageDesc(st.description || "");
    setStageRequiresApproval(st.requires_approval);
    setStageDeadlineDays(st.deadline_days != null ? String(st.deadline_days) : "");
  };

  const loadItemIntoForm = (it: OnboardingItem) => {
    setEditKind("item");
    setEditingItemId(it.id);
    setItemStageId(it.stage_id || sortedStages[0]?.id || "");
    setItemType(it.item_type === "document" ? "pdf" : it.item_type);
    setTitle(it.title);
    setDurationLabel(it.duration_label || "");
    setDescription(it.description || "");
    setIsRequired(it.is_required);
    const cfg = it.config || {};
    setVideoUrl(String(cfg.video_url || ""));
    setBodyMarkdown(String(cfg.body_markdown || cfg.summary || ""));
    setPdfExternalUrl(String(cfg.document_url || cfg.external_url || ""));
    setAssetUrlPreview(it.asset_url ?? null);
    setAssetFilename(cfg.asset_filename ? String(cfg.asset_filename) : null);
    setPassScore(Number(cfg.pass_score ?? 100));
    setQuestions(
      Array.isArray(cfg.questions)
        ? cfg.questions.map((q, idx) => ({
            id: q.id || `q${idx + 1}`,
            prompt: q.prompt || "",
            options:
              Array.isArray(q.options) && q.options.length > 0
                ? q.options
                : ["Option A", "Option B"],
            correct: typeof q.correct === "number" ? q.correct : 0,
            explanation: q.explanation || "",
          }))
        : [],
    );
    setAcceptUrl(cfg.accept_url !== false);
    setAcceptFile(cfg.accept_file !== false);
    setShowMdPreview(false);
  };

  useEffect(() => {
    setDeadlineDays(config.time_limits.onboarding_deadline_days ?? 7);
    setExtDays(config.time_limits.onboarding_extension_days ?? 1);
  }, [
    config.time_limits.onboarding_deadline_days,
    config.time_limits.onboarding_extension_days,
  ]);

  useEffect(() => {
    if (editKind === "item" && editingItemId && editingItemId !== "new") {
      const found = (config.onboarding_items || []).find((x) => x.id === editingItemId);
      if (found) loadItemIntoForm(found);
    } else if (editKind === "stage" && editingStageId && editingStageId !== "new") {
      const found = sortedStages.find((x) => x.id === editingStageId);
      if (found) loadStageIntoForm(found);
    } else if (!editingItemId && !editingStageId && sortedStages[0]) {
      if (sortedStages[0].items[0]) loadItemIntoForm(sortedStages[0].items[0]);
      else loadStageIntoForm(sortedStages[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.onboarding_stages?.length ?? 0, config.onboarding_items?.length ?? 0]);

  const startNewStage = () => {
    setMode("edit");
    setEditKind("stage");
    setEditingStageId("new");
    setStageTitle("");
    setStageDesc("");
    setStageRequiresApproval(false);
    setStageDeadlineDays("");
  };

  const startNewItem = (targetStageId?: string) => {
    setMode("edit");
    setEditKind("item");
    setEditingItemId("new");
    setItemStageId(targetStageId || sortedStages[0]?.id || "");
    setItemType("video");
    setTitle("");
    setDurationLabel("5 min");
    setDescription("");
    setIsRequired(true);
    setVideoUrl("");
    setBodyMarkdown("");
    setPdfExternalUrl("");
    setAssetUrlPreview(null);
    setAssetFilename(null);
    setPassScore(100);
    setQuestions([
      {
        id: "q1",
        prompt: "",
        options: ["", "", ""],
        correct: 0,
        explanation: "",
      },
    ]);
    setAcceptUrl(true);
    setAcceptFile(true);
    setShowMdPreview(false);
  };

  const buildConfigPayload = (): Record<string, unknown> => {
    if (itemType === "video") {
      return {
        video_url: videoUrl.trim(),
        ...(assetFilename === null ? { clear_asset: true } : {}),
      };
    }
    if (itemType === "text") {
      return { body_markdown: bodyMarkdown };
    }
    if (itemType === "pdf" || itemType === "document") {
      return {
        ...(pdfExternalUrl.trim()
          ? { document_url: pdfExternalUrl.trim(), external_url: pdfExternalUrl.trim() }
          : {}),
        ...(bodyMarkdown.trim() ? { body_markdown: bodyMarkdown } : {}),
        ...(assetFilename === null ? { clear_asset: true } : {}),
      };
    }
    if (itemType === "quiz") {
      return {
        pass_score: passScore,
        questions: questions.map((q, idx) => ({
          id: q.id || `q${idx + 1}`,
          prompt: q.prompt.trim(),
          options: q.options.map((o) => o.trim()),
          correct: q.correct ?? 0,
          ...(q.explanation?.trim() ? { explanation: q.explanation.trim() } : {}),
        })),
      };
    }
    return { accept_url: acceptUrl, accept_file: acceptFile };
  };

  const insertMarkdownAtCursor = (prefix: string, suffix = "", placeholder = "text") => {
    const el = mdRef.current;
    if (!el) {
      setBodyMarkdown((prev) => `${prev}${prefix}${placeholder}${suffix}`);
      return;
    }
    const start = el.selectionStart ?? bodyMarkdown.length;
    const end = el.selectionEnd ?? bodyMarkdown.length;
    const selected = bodyMarkdown.slice(start, end) || placeholder;
    const next = `${bodyMarkdown.slice(0, start)}${prefix}${selected}${suffix}${bodyMarkdown.slice(end)}`;
    setBodyMarkdown(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const cursorStart = start + prefix.length;
      el.setSelectionRange(cursorStart, cursorStart + selected.length);
    });
  };

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["sales"] });
  };

  const saveTimeLimitMut = useMutation({
    mutationFn: () =>
      updateSalesTimeLimitsApi({
        ...config.time_limits,
        onboarding_deadline_days: deadlineDays,
        onboarding_extension_days: extDays,
      }),
    onSuccess: async () => {
      await refresh();
      toast.success("Onboarding time limits saved");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const saveStageMut = useMutation({
    mutationFn: async () => {
      const parsedDays = stageDeadlineDays.trim() ? Number(stageDeadlineDays) : null;
      if (editingStageId === "new") {
        return createOnboardingStageApi({
          sort_order: sortedStages.length + 1,
          title: stageTitle.trim() || "New Stage",
          description: stageDesc.trim() || undefined,
          requires_approval: stageRequiresApproval,
          deadline_days: parsedDays ?? undefined,
        });
      }
      return updateOnboardingStageApi(editingStageId!, {
        title: stageTitle.trim(),
        description: stageDesc.trim(),
        requires_approval: stageRequiresApproval,
        deadline_days: parsedDays ?? undefined,
        clear_deadline_days: parsedDays === null,
      });
    },
    onSuccess: async (saved) => {
      await refresh();
      loadStageIntoForm(saved);
      toast.success("Onboarding stage saved");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const deleteStageMut = useMutation({
    mutationFn: deleteOnboardingStageApi,
    onSuccess: async () => {
      await refresh();
      setEditingStageId(null);
      setEditingItemId(null);
      toast.success("Onboarding stage removed");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const reorderStageMut = useMutation({
    mutationFn: async ({ idx, dir }: { idx: number; dir: -1 | 1 }) => {
      const target = idx + dir;
      if (target < 0 || target >= sortedStages.length) return;
      const a = sortedStages[idx];
      const b = sortedStages[target];
      await Promise.all([
        updateOnboardingStageApi(a.id, { sort_order: b.sort_order }),
        updateOnboardingStageApi(b.id, { sort_order: a.sort_order }),
      ]);
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Stage order updated");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const saveItemMut = useMutation({
    mutationFn: async () => {
      const payloadConfig = buildConfigPayload();
      const targetStage = sortedStages.find((s) => s.id === itemStageId);
      if (editingItemId === "new") {
        return createOnboardingItemApi({
          stage_id: itemStageId || undefined,
          sort_order: (targetStage?.items.length ?? 0) + 1,
          item_type: itemType,
          title: title.trim() || "Untitled Item",
          duration_label: durationLabel.trim() || undefined,
          description: description.trim() || undefined,
          config: payloadConfig,
          is_required: isRequired,
        });
      }
      return updateOnboardingItemApi(editingItemId!, {
        stage_id: itemStageId || undefined,
        item_type: itemType,
        title: title.trim(),
        duration_label: durationLabel.trim(),
        description: description.trim(),
        config: payloadConfig,
        is_required: isRequired,
      });
    },
    onSuccess: async (saved) => {
      await refresh();
      loadItemIntoForm(saved);
      toast.success("Onboarding item saved");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const uploadAssetMut = useMutation({
    mutationFn: async (file: File) => {
      let targetId = editingItemId;
      if (!targetId || targetId === "new") {
        const targetStage = sortedStages.find((s) => s.id === itemStageId);
        const created = await createOnboardingItemApi({
          stage_id: itemStageId || undefined,
          sort_order: (targetStage?.items.length ?? 0) + 1,
          item_type: itemType,
          title: title.trim() || file.name.replace(/\.[^.]+$/, ""),
          duration_label: durationLabel.trim() || undefined,
          description: description.trim() || undefined,
          config: buildConfigPayload(),
          is_required: isRequired,
        });
        targetId = created.id;
      }
      return uploadOnboardingItemAssetApi(targetId, file);
    },
    onSuccess: async (saved) => {
      await refresh();
      loadItemIntoForm(saved);
      toast.success("Asset uploaded");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const deleteItemMut = useMutation({
    mutationFn: deleteOnboardingItemApi,
    onSuccess: async () => {
      await refresh();
      setEditingItemId(null);
      toast.success("Onboarding item removed");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const reorderItemMut = useMutation({
    mutationFn: async ({
      stageItems,
      idx,
      dir,
    }: {
      stageItems: OnboardingItem[];
      idx: number;
      dir: -1 | 1;
    }) => {
      const targetIdx = idx + dir;
      if (targetIdx < 0 || targetIdx >= stageItems.length) return;
      const a = stageItems[idx];
      const b = stageItems[targetIdx];
      await Promise.all([
        updateOnboardingItemApi(a.id, { sort_order: b.sort_order }),
        updateOnboardingItemApi(b.id, { sort_order: a.sort_order }),
      ]);
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Item order updated");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  // Inline video preview config for CMS video editor
  const liveVideoPreviewUrl = useMemo(() => {
    if (assetUrlPreview) return { provider: "upload" as const, mode: "direct" as const, status: "ready", url: assetUrlPreview };
    const clean = videoUrl.trim();
    if (!clean) return null;
    const abs = ensureAbsoluteUrl(clean);
    if (/\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(abs)) {
      return { provider: "upload" as const, mode: "direct" as const, status: "ready", url: abs };
    }
    return { provider: "embed" as const, embed_url: abs };
  }, [assetUrlPreview, videoUrl]);

  // Build simulated OnboardingState for Applicant Preview
  const previewOnboardingState: OnboardingState = useMemo(() => {
    const draftItem: OnboardingItem | null =
      editKind === "item" && editingItemId
        ? {
            id: editingItemId === "new" ? "__draft_item__" : editingItemId,
            stage_id: itemStageId || sortedStages[0]?.id || null,
            sort_order:
              editingItemId === "new"
                ? 999
                : config.onboarding_items.find((x) => x.id === editingItemId)?.sort_order ?? 1,
            item_type: itemType,
            title: title || "Untitled Item",
            duration_label: durationLabel || null,
            description: description || null,
            asset_url: assetUrlPreview,
            config: buildConfigPayload() as OnboardingItem["config"],
            is_required: isRequired,
            is_active: true,
          }
        : null;

    const stageProgresses: OnboardingStageProgress[] = sortedStages.map((st, sIdx) => {
      const mergedItems = st.items
        .map((it) => (draftItem && it.id === editingItemId && draftItem.stage_id === st.id ? draftItem : it))
        .concat(
          draftItem &&
            draftItem.stage_id === st.id &&
            (editingItemId === "new" || !st.items.some((x) => x.id === editingItemId))
            ? [draftItem]
            : [],
        );
      const isEditingThisStage = editKind === "stage" && editingStageId === st.id;
      return {
        stage_id: st.id,
        sort_order: st.sort_order,
        title: isEditingThisStage ? stageTitle || st.title : st.title,
        description: isEditingThisStage ? stageDesc || null : st.description ?? null,
        requires_approval: isEditingThisStage ? stageRequiresApproval : st.requires_approval,
        deadline_days: isEditingThisStage
          ? stageDeadlineDays.trim()
            ? Number(stageDeadlineDays)
            : null
          : st.deadline_days ?? null,
        status: sIdx === 0 ? "in_progress" : "locked",
        completed_required: 0,
        total_required: mergedItems.filter((i) => i.is_required).length,
        items: mergedItems,
      };
    });

    if (editKind === "stage" && editingStageId === "new") {
      stageProgresses.push({
        stage_id: "__draft_stage__",
        sort_order: stageProgresses.length + 1,
        title: stageTitle || "New Stage",
        description: stageDesc || null,
        requires_approval: stageRequiresApproval,
        deadline_days: stageDeadlineDays.trim() ? Number(stageDeadlineDays) : null,
        status: stageProgresses.length === 0 ? "in_progress" : "locked",
        completed_required: 0,
        total_required: 0,
        items: [],
      });
    }

    const flatItems = stageProgresses.flatMap((s) => s.items);
    const futureDue = new Date(Date.now() + deadlineDays * 24 * 60 * 60 * 1000).toISOString();

    return {
      user_id: "preview-user",
      full_name: "Applicant Preview",
      email: "applicant@spacepoint.ae",
      onboarding_status: "in_progress",
      partner_status: "active",
      onboarding_started_at: new Date().toISOString(),
      onboarding_deadline: futureDue,
      onboarding_extension_used: false,
      onboarding_extension_days: extDays,
      stages: stageProgresses,
      items: flatItems,
      submissions: {},
      completed_required: 0,
      total_required: flatItems.filter((i) => i.is_required).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    sortedStages,
    config.onboarding_items,
    editKind,
    editingStageId,
    editingItemId,
    stageTitle,
    stageDesc,
    stageRequiresApproval,
    stageDeadlineDays,
    itemStageId,
    itemType,
    title,
    durationLabel,
    description,
    assetUrlPreview,
    videoUrl,
    bodyMarkdown,
    pdfExternalUrl,
    passScore,
    questions,
    acceptUrl,
    acceptFile,
    isRequired,
    deadlineDays,
    extDays,
  ]);

  return (
    <div className="flex flex-col gap-6">
      {/* Top Bar: Mode Switcher + Default Time Limits */}
      <div className="rounded-[10px] border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMode("edit")}
            className={cn(
              "h-9 px-4 rounded-[10px] border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer",
              mode === "edit"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background text-foreground hover:bg-secondary",
            )}
          >
            <Pencil size={13} />
            <span>Edit Stages &amp; Items ({sortedStages.length} Stages)</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("preview")}
            className={cn(
              "h-9 px-4 rounded-[10px] border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer",
              mode === "preview"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background text-foreground hover:bg-secondary",
            )}
          >
            <Eye size={14} />
            <span>Applicant Preview</span>
          </button>
        </div>

        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            saveTimeLimitMut.mutate();
          }}
          className="flex items-center gap-3 flex-wrap"
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <Clock size={14} />
            <span>Default Limit:</span>
          </div>
          <label className="flex items-center gap-1.5 text-xs font-semibold">
            <input
              type="number"
              min={1}
              max={90}
              value={deadlineDays}
              onChange={(e) => setDeadlineDays(Number(e.target.value) || 7)}
              className="h-8 w-16 px-2 rounded-[10px] border border-border bg-background text-xs font-semibold tabular-nums"
            />
            <span className="text-muted-foreground">days</span>
          </label>
          <label className="flex items-center gap-1.5 text-xs font-semibold">
            <span className="text-muted-foreground">Ext:</span>
            <input
              type="number"
              min={1}
              max={30}
              value={extDays}
              onChange={(e) => setExtDays(Number(e.target.value) || 1)}
              className="h-8 w-14 px-2 rounded-[10px] border border-border bg-background text-xs font-semibold tabular-nums"
            />
            <span className="text-muted-foreground">d</span>
          </label>
          <button
            type="submit"
            disabled={saveTimeLimitMut.isPending}
            className="h-8 px-3 rounded-[10px] border border-border bg-background hover:border-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {saveTimeLimitMut.isPending ? "Saving..." : "Save Limit"}
          </button>
        </form>
      </div>

      {mode === "preview" ? (
        <OnboardingPlayer previewMode onboarding={previewOnboardingState} />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Stages -> Items Tree */}
          <div className="xl:col-span-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold">
                Onboarding Stages ({sortedStages.length})
              </h2>
              <button
                type="button"
                onClick={startNewStage}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
              >
                <Plus size={14} />
                <span>Add Stage</span>
              </button>
            </div>

            <div className="flex flex-col gap-3">
              {sortedStages.map((st, sIdx) => {
                const isStageSel = editKind === "stage" && editingStageId === st.id;
                return (
                  <div
                    key={st.id}
                    className={cn(
                      "rounded-[10px] border bg-card overflow-hidden",
                      isStageSel ? "border-primary" : "border-border",
                    )}
                  >
                    {/* Stage Header */}
                    <div
                      className={cn(
                        "px-3.5 py-3 flex items-center justify-between gap-2 border-b border-border",
                        isStageSel ? "bg-primary/10" : "bg-secondary/60",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => loadStageIntoForm(st)}
                        className="flex items-center gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-sm">
                            Stage {sIdx + 1}: {st.title}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            {st.requires_approval && (
                              <SalesBadge tone="purple">
                                <ShieldCheck size={11} className="mr-1" />
                                Approval Gate
                              </SalesBadge>
                            )}
                            {st.deadline_days && (
                              <SalesBadge tone="neutral">
                                <span className="tabular-nums">{st.deadline_days}d limit</span>
                              </SalesBadge>
                            )}
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {st.items.length} item{st.items.length === 1 ? "" : "s"}
                            </span>
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={sIdx === 0 || reorderStageMut.isPending}
                          onClick={() => reorderStageMut.mutate({ idx: sIdx, dir: -1 })}
                          className="h-7 w-7 inline-flex items-center justify-center rounded-[10px] border border-border bg-background disabled:opacity-40 cursor-pointer"
                          aria-label="Move stage up"
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          disabled={sIdx === sortedStages.length - 1 || reorderStageMut.isPending}
                          onClick={() => reorderStageMut.mutate({ idx: sIdx, dir: 1 })}
                          className="h-7 w-7 inline-flex items-center justify-center rounded-[10px] border border-border bg-background disabled:opacity-40 cursor-pointer"
                          aria-label="Move stage down"
                        >
                          <ArrowDown size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => startNewItem(st.id)}
                          className="h-7 px-2 inline-flex items-center gap-1 rounded-[10px] border border-border bg-background hover:border-primary text-[11px] font-semibold cursor-pointer"
                          title="Add item to stage"
                        >
                          <Plus size={11} />
                          <span>Item</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteStageMut.mutate(st.id)}
                          className="h-7 w-7 inline-flex items-center justify-center rounded-[10px] border border-rose-300 dark:border-rose-800 bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400 cursor-pointer"
                          aria-label="Delete stage"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>

                    {/* Items in this Stage */}
                    {st.items.length === 0 ? (
                      <div className="px-4 py-3 text-xs text-muted-foreground">
                        No items yet — click + Item above.
                      </div>
                    ) : (
                      <div className="divide-y divide-border">
                        {st.items.map((it, idx) => {
                          const meta = TYPE_META[it.item_type] ?? TYPE_META.document;
                          const Icon = meta.icon;
                          const isItemSel = editKind === "item" && editingItemId === it.id;
                          return (
                            <div
                              key={it.id}
                              className={cn(
                                "px-3.5 py-2.5 flex items-center justify-between gap-2",
                                isItemSel && "bg-primary/10",
                              )}
                            >
                              <button
                                type="button"
                                onClick={() => loadItemIntoForm(it)}
                                className="flex items-center gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                              >
                                <span className="text-[11px] font-bold tabular-nums text-muted-foreground shrink-0">
                                  {idx + 1}.
                                </span>
                                <Icon size={14} className="text-primary shrink-0" />
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-semibold">{it.title}</div>
                                  <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                    <SalesBadge tone="purple">{meta.label}</SalesBadge>
                                    {it.duration_label && (
                                      <span className="text-[11px] text-muted-foreground">
                                        {it.duration_label}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </button>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={idx === 0 || reorderItemMut.isPending}
                                  onClick={() =>
                                    reorderItemMut.mutate({ stageItems: st.items, idx, dir: -1 })
                                  }
                                  className="h-7 w-7 inline-flex items-center justify-center rounded-[10px] border border-border bg-background disabled:opacity-40 cursor-pointer"
                                  aria-label="Move item up"
                                >
                                  <ArrowUp size={11} />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === st.items.length - 1 || reorderItemMut.isPending}
                                  onClick={() =>
                                    reorderItemMut.mutate({ stageItems: st.items, idx, dir: 1 })
                                  }
                                  className="h-7 w-7 inline-flex items-center justify-center rounded-[10px] border border-border bg-background disabled:opacity-40 cursor-pointer"
                                  aria-label="Move item down"
                                >
                                  <ArrowDown size={11} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteItemMut.mutate(it.id)}
                                  className="h-7 w-7 inline-flex items-center justify-center rounded-[10px] border border-rose-300 dark:border-rose-800 bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400 cursor-pointer"
                                  aria-label="Delete item"
                                >
                                  <Trash2 size={11} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Selected Stage OR Item Editor */}
          <div className="xl:col-span-7">
            {editKind === "stage" && editingStageId && (
              <form
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  saveStageMut.mutate();
                }}
                className="rounded-[10px] border border-border bg-card p-5 flex flex-col gap-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="font-display text-base">
                    {editingStageId === "new" ? "Create Onboarding Stage" : "Edit Stage Settings"}
                  </strong>
                  <SalesBadge tone="purple">Stage Gate</SalesBadge>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="flex flex-col gap-1 text-xs font-semibold sm:col-span-2">
                    <span>Stage Title</span>
                    <input
                      required
                      value={stageTitle}
                      onChange={(e) => setStageTitle(e.target.value)}
                      placeholder="e.g. Stage 2: Pitch Submission & Review"
                      className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-normal"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold">
                    <span>Stage Deadline (Days)</span>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={stageDeadlineDays}
                      onChange={(e) => setStageDeadlineDays(e.target.value)}
                      placeholder="Optional"
                      className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-normal tabular-nums"
                    />
                  </label>
                </div>

                <label className="flex flex-col gap-1 text-xs font-semibold">
                  <span>Description</span>
                  <textarea
                    rows={3}
                    value={stageDesc}
                    onChange={(e) => setStageDesc(e.target.value)}
                    className="p-3 rounded-[10px] border border-border bg-background text-sm font-normal"
                  />
                </label>

                <label className="inline-flex items-center gap-2.5 text-sm font-medium cursor-pointer rounded-[10px] border border-border bg-background p-3.5">
                  <input
                    type="checkbox"
                    checked={stageRequiresApproval}
                    onChange={(e) => setStageRequiresApproval(e.target.checked)}
                    className="accent-primary"
                  />
                  <div>
                    <div className="font-semibold text-sm">Require Team Approval to Proceed</div>
                    <div className="text-xs text-muted-foreground">
                      When enabled, applicants must submit this stage and receive Admin approval before the next stage unlocks.
                    </div>
                  </div>
                </label>

                <div className="flex justify-end border-t border-border pt-3">
                  <button
                    type="submit"
                    disabled={saveStageMut.isPending}
                    className="h-9 px-5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {saveStageMut.isPending ? "Saving..." : "Save Stage"}
                  </button>
                </div>
              </form>
            )}

            {editKind === "item" && editingItemId && (
              <form
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  saveItemMut.mutate();
                }}
                className="rounded-[10px] border border-border bg-card p-5 flex flex-col gap-5"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <strong className="font-display text-base">
                    {editingItemId === "new" ? "Add Item to Stage" : "Edit Item Content"}
                  </strong>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {EDITABLE_TYPES.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setItemType(t)}
                        className={cn(
                          "h-8 px-3 rounded-[10px] border text-xs font-semibold cursor-pointer transition-colors",
                          itemType === t
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {TYPE_META[t].label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="flex flex-col gap-1 text-xs font-semibold">
                    <span>Stage</span>
                    <select
                      value={itemStageId}
                      onChange={(e) => setItemStageId(e.target.value)}
                      className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-normal"
                    >
                      {sortedStages.map((st, idx) => (
                        <option key={st.id} value={st.id}>
                          Stage {idx + 1}: {st.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold">
                    <span>Item Title</span>
                    <input
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-normal"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold">
                    <span>Duration / Label</span>
                    <input
                      value={durationLabel}
                      onChange={(e) => setDurationLabel(e.target.value)}
                      placeholder="e.g. 8 min"
                      className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-normal"
                    />
                  </label>
                </div>

                <label className="flex flex-col gap-1 text-xs font-semibold">
                  <span>Short Subtitle (Shown above item content)</span>
                  <input
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-normal"
                  />
                </label>

                {/* VIDEO EDITOR + INLINE EMBED PREVIEW */}
                {itemType === "video" && (
                  <div className="flex flex-col gap-3 border-t border-border pt-4">
                    <label className="flex flex-col gap-1 text-xs font-semibold">
                      <span>Video Link (YouTube, Vimeo, Loom, Google Drive, or MP4 — embeds inline)</span>
                      <input
                        type="url"
                        value={videoUrl}
                        onChange={(e) => setVideoUrl(e.target.value)}
                        placeholder="https://www.youtube.com/watch?v=... or https://www.loom.com/share/..."
                        className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-normal"
                      />
                    </label>
                    <AssetUploadBox
                      accept="video/*"
                      buttonLabel="Or Upload Video File"
                      filename={assetFilename}
                      isPending={uploadAssetMut.isPending}
                      fileRef={assetFileRef}
                      onPickFile={(f) => uploadAssetMut.mutate(f)}
                      onClear={() => {
                        setAssetFilename(null);
                        setAssetUrlPreview(null);
                      }}
                    />
                    {liveVideoPreviewUrl && (
                      <div className="rounded-[10px] border border-border overflow-hidden bg-black">
                        <VideoPlayer
                          info={liveVideoPreviewUrl}
                          title={title || "Video Preview"}
                          className="aspect-video w-full bg-black"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* TEXT EDITOR (LMS MarkdownToolbar + MarkdownContent) */}
                {itemType === "text" && (
                  <div className="flex flex-col gap-2.5 border-t border-border pt-4">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-semibold">Markdown Content</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setShowMdPreview(false)}
                          className={cn(
                            "h-7 px-2.5 rounded-[10px] border text-xs font-semibold cursor-pointer",
                            !showMdPreview
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-background",
                          )}
                        >
                          Write
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowMdPreview(true)}
                          className={cn(
                            "h-7 px-2.5 rounded-[10px] border text-xs font-semibold cursor-pointer",
                            showMdPreview
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-background",
                          )}
                        >
                          Preview
                        </button>
                      </div>
                    </div>
                    {!showMdPreview ? (
                      <>
                        <MarkdownToolbar onInsert={insertMarkdownAtCursor} />
                        <textarea
                          ref={mdRef}
                          rows={10}
                          value={bodyMarkdown}
                          onChange={(e) => setBodyMarkdown(e.target.value)}
                          placeholder="## Heading&#10;&#10;Write rich onboarding guidance..."
                          className="p-3 rounded-[10px] border border-border bg-background text-sm font-mono"
                        />
                      </>
                    ) : (
                      <div className="rounded-[10px] border border-border bg-background p-5 min-h-[200px]">
                        <MarkdownContent content={bodyMarkdown || "*No content yet.*"} />
                      </div>
                    )}
                  </div>
                )}

                {/* PDF EDITOR */}
                {(itemType === "pdf" || itemType === "document") && (
                  <div className="flex flex-col gap-3 border-t border-border pt-4">
                    <AssetUploadBox
                      accept="application/pdf"
                      buttonLabel="Upload PDF Document"
                      filename={assetFilename}
                      isPending={uploadAssetMut.isPending}
                      fileRef={assetFileRef}
                      onPickFile={(f) => uploadAssetMut.mutate(f)}
                      onClear={() => {
                        setAssetFilename(null);
                        setAssetUrlPreview(null);
                      }}
                    />
                    <label className="flex flex-col gap-1 text-xs font-semibold">
                      <span>Or External PDF URL</span>
                      <input
                        type="url"
                        value={pdfExternalUrl}
                        onChange={(e) => setPdfExternalUrl(e.target.value)}
                        placeholder="https://.../guide.pdf"
                        className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-normal"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-semibold">
                      <span>Optional Notes / Summary</span>
                      <textarea
                        rows={4}
                        value={bodyMarkdown}
                        onChange={(e) => setBodyMarkdown(e.target.value)}
                        className="p-3 rounded-[10px] border border-border bg-background text-sm font-normal"
                      />
                    </label>
                  </div>
                )}

                {/* QUIZ EDITOR */}
                {itemType === "quiz" && (
                  <div className="flex flex-col gap-3 border-t border-border pt-4">
                    <div className="flex items-center justify-between gap-3">
                      <label className="flex items-center gap-2 text-xs font-semibold">
                        <span>Pass Score (%)</span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={passScore}
                          onChange={(e) => setPassScore(Number(e.target.value) || 70)}
                          className="h-8 w-20 px-2 rounded-[10px] border border-border bg-background tabular-nums"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setQuestions((prev) => [
                            ...prev,
                            {
                              id: `q${prev.length + 1}`,
                              prompt: "",
                              options: ["", ""],
                              correct: 0,
                              explanation: "",
                            },
                          ])
                        }
                        className="h-8 px-3 rounded-[10px] border border-border bg-background text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus size={12} />
                        <span>Add Question</span>
                      </button>
                    </div>

                    {questions.map((q, qIdx) => (
                      <div
                        key={q.id + qIdx}
                        className="rounded-[10px] border border-border bg-background p-4 flex flex-col gap-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-primary tabular-nums">
                            Question {qIdx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setQuestions((prev) => prev.filter((_, i) => i !== qIdx))
                            }
                            className="text-xs text-rose-600 dark:text-rose-400 font-semibold cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                        <input
                          required
                          value={q.prompt}
                          onChange={(e) =>
                            setQuestions((prev) =>
                              prev.map((row, i) =>
                                i === qIdx ? { ...row, prompt: e.target.value } : row,
                              ),
                            )
                          }
                          placeholder="Question prompt"
                          className="h-9 px-3 rounded-[10px] border border-border bg-card text-sm"
                        />
                        <div className="flex flex-col gap-1.5">
                          {q.options.map((opt, oIdx) => (
                            <div key={oIdx} className="flex items-center gap-2">
                              <input
                                type="radio"
                                name={`correct-${qIdx}`}
                                checked={(q.correct ?? 0) === oIdx}
                                onChange={() =>
                                  setQuestions((prev) =>
                                    prev.map((row, i) =>
                                      i === qIdx ? { ...row, correct: oIdx } : row,
                                    ),
                                  )
                                }
                                className="accent-primary"
                                title="Mark correct answer"
                              />
                              <input
                                required
                                value={opt}
                                onChange={(e) =>
                                  setQuestions((prev) =>
                                    prev.map((row, i) =>
                                      i === qIdx
                                        ? {
                                            ...row,
                                            options: row.options.map((val, j) =>
                                              j === oIdx ? e.target.value : val,
                                            ),
                                          }
                                        : row,
                                    ),
                                  )
                                }
                                placeholder={`Option ${String.fromCharCode(65 + oIdx)}`}
                                className="h-8 px-2.5 rounded-[10px] border border-border bg-card text-xs flex-1"
                              />
                              {q.options.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setQuestions((prev) =>
                                      prev.map((row, i) =>
                                        i === qIdx
                                          ? {
                                              ...row,
                                              options: row.options.filter((_, j) => j !== oIdx),
                                              correct:
                                                (row.correct ?? 0) >= oIdx && (row.correct ?? 0) > 0
                                                  ? (row.correct ?? 0) - 1
                                                  : row.correct,
                                            }
                                          : row,
                                      ),
                                    )
                                  }
                                  className="text-xs text-muted-foreground hover:text-rose-600 cursor-pointer px-1"
                                  aria-label="Remove option"
                                >
                                  <Trash2 size={12} />
                                </button>
                              )}
                            </div>
                          ))}
                          <div className="flex gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                setQuestions((prev) =>
                                  prev.map((row, i) =>
                                    i === qIdx
                                      ? { ...row, options: [...row.options, ""] }
                                      : row,
                                  ),
                                )
                              }
                              className="text-xs font-semibold text-primary cursor-pointer"
                            >
                              + Add Option
                            </button>
                          </div>
                        </div>
                        <input
                          value={q.explanation || ""}
                          onChange={(e) =>
                            setQuestions((prev) =>
                              prev.map((row, i) =>
                                i === qIdx ? { ...row, explanation: e.target.value } : row,
                              ),
                            )
                          }
                          placeholder="Explanation shown after answering (optional)"
                          className="h-8 px-2.5 rounded-[10px] border border-border bg-card text-xs"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {/* UPLOAD EDITOR */}
                {itemType === "upload" && (
                  <div className="flex flex-wrap gap-4 border-t border-border pt-4 text-sm">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acceptUrl}
                        onChange={(e) => setAcceptUrl(e.target.checked)}
                        className="accent-primary"
                      />
                      <span>Accept Link / URL</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acceptFile}
                        onChange={(e) => setAcceptFile(e.target.checked)}
                        className="accent-primary"
                      />
                      <span>Accept File Upload</span>
                    </label>
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-border pt-3">
                  <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isRequired}
                      onChange={(e) => setIsRequired(e.target.checked)}
                      className="accent-primary"
                    />
                    <span>Required in Stage</span>
                  </label>
                  <button
                    type="submit"
                    disabled={saveItemMut.isPending}
                    className="h-9 px-5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {saveItemMut.isPending ? "Saving..." : "Save Item"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function AssetUploadBox({
  accept,
  buttonLabel,
  filename,
  isPending,
  fileRef,
  onPickFile,
  onClear,
}: {
  accept: string;
  buttonLabel: string;
  filename: string | null;
  isPending: boolean;
  fileRef: React.RefObject<HTMLInputElement | null>;
  onPickFile: (f: File) => void;
  onClear: () => void;
}) {
  return (
    <div className="rounded-[10px] border border-dashed border-border bg-background p-3.5 flex items-center justify-between flex-wrap gap-3">
      <input
        ref={fileRef}
        type="file"
        accept={accept}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onPickFile(file);
          e.target.value = "";
        }}
        className="hidden"
      />
      <div className="flex items-center gap-2 text-xs">
        <Upload size={14} className="text-primary shrink-0" />
        <span className="font-medium">
          {filename ? `Uploaded: ${filename}` : "No file uploaded"}
        </span>
      </div>
      <div className="flex items-center gap-2">
        {filename && (
          <button
            type="button"
            onClick={onClear}
            className="h-8 px-2.5 rounded-[10px] border border-border text-xs font-semibold text-rose-600 cursor-pointer"
          >
            Remove File
          </button>
        )}
        <button
          type="button"
          disabled={isPending}
          onClick={() => fileRef.current?.click()}
          className="h-8 px-3 rounded-[10px] border border-border bg-card hover:border-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
        >
          {isPending ? "Uploading..." : buttonLabel}
        </button>
      </div>
    </div>
  );
}
