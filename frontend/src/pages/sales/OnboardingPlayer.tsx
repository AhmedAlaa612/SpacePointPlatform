import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileText,
  HelpCircle,
  Lock,
  Maximize2,
  RotateCcw,
  ShieldCheck,
  Upload,
  Video,
  XCircle,
} from "lucide-react";
import {
  completeOnboardingItemApi,
  requestOnboardingExtensionApi,
  uploadOnboardingItemApi,
  type OnboardingItem,
  type OnboardingQuizQuestionResult,
  type OnboardingStageProgress,
  type OnboardingState,
  type OnboardingSubmission,
} from "@/api/sales";
import { PdfViewer } from "@/components/documents/PdfViewer";
import { MarkdownContent } from "@/components/lms/MarkdownContent";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/components/ui/toast";
import { VideoPlayer, type VideoPlaybackInfo } from "@/components/video/VideoPlayer";
import { isKnownEmbedHost } from "@/lib/embed";
import { cn, ensureAbsoluteUrl, getErrorMessage } from "@/lib/utils";
import { SalesBadge, type SalesBadgeTone } from "./common";

const DONE_STATUSES = new Set(["completed", "passed", "submitted"]);

function isStepDone(sub?: OnboardingSubmission): boolean {
  return Boolean(sub && DONE_STATUSES.has(sub.status));
}

function readingMinutes(body: string): number {
  const words = body.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

function resolveVideoInfo(item: OnboardingItem): {
  info: VideoPlaybackInfo | null;
  rawUrl: string | null;
} {
  if (item.asset_url) {
    return {
      info: {
        provider: "upload",
        mode: "direct",
        status: "ready",
        url: item.asset_url,
      },
      rawUrl: null,
    };
  }
  const raw = String(item.config?.video_url || "").trim();
  if (!raw) return { info: null, rawUrl: null };

  const abs = ensureAbsoluteUrl(raw);
  if (/\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(abs)) {
    return {
      info: {
        provider: "upload",
        mode: "direct",
        status: "ready",
        url: abs,
      },
      rawUrl: abs,
    };
  }
  if (/vimeo\.com/i.test(abs)) {
    return {
      info: { provider: "vimeo", embed_url: abs },
      rawUrl: abs,
    };
  }
  if (/youtu\.be|youtube\.com/i.test(abs)) {
    return {
      info: { provider: "youtube", embed_url: abs },
      rawUrl: abs,
    };
  }
  // Always embed any video link inline (Loom, Drive, Wistia, custom iframe URLs, etc.)
  return {
    info: {
      provider: isKnownEmbedHost(abs) ? "embed" : "embed",
      embed_url: abs,
    },
    rawUrl: abs,
  };
}

function formatRemainingDuration(diffMs: number): string {
  const totalMinutes = Math.max(1, Math.floor(diffMs / 60_000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${minutes}m left`;
  return `${minutes}m left`;
}

export function OnboardingDeadlineBadge({
  deadline,
  status,
  extensionUsed,
  emptyFallback = false,
}: {
  deadline?: string | null;
  status: string;
  extensionUsed?: boolean;
  emptyFallback?: boolean;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const active = Boolean(deadline && status === "in_progress");

  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [active]);

  if (!deadline || status === "approved") {
    return emptyFallback ? <span className="text-muted-foreground">—</span> : null;
  }
  const dueDate = new Date(deadline);
  const targetMs = dueDate.getTime();
  if (Number.isNaN(targetMs)) {
    return emptyFallback ? <span className="text-muted-foreground">—</span> : null;
  }

  const diffMs = targetMs - nowMs;
  const isExpired = diffMs <= 0;
  const isUrgent = !isExpired && diffMs < 24 * 60 * 60 * 1000;

  const label =
    status === "under_review"
      ? "Submitted"
      : status === "rejected"
        ? "Closed"
        : isExpired
          ? "Expired"
          : formatRemainingDuration(diffMs);

  const tone: SalesBadgeTone =
    status === "under_review"
      ? "purple"
      : status === "rejected"
        ? "neutral"
        : isExpired || isUrgent
          ? "rose"
          : "neutral";

  const dueText = dueDate.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const dueTime = dueDate.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-1.5 flex-wrap">
        <SalesBadge tone={tone}>
          <Clock size={11} className="mr-1" />
          <span className="tabular-nums">{label}</span>
        </SalesBadge>
        {extensionUsed && <SalesBadge tone="purple">Extended</SalesBadge>}
      </div>
      <span className="text-[11px] text-muted-foreground tabular-nums">
        Due {dueText}, {dueTime}
      </span>
    </div>
  );
}

function ScoreRing({ percent }: { percent: number }) {
  const safe = Math.min(100, Math.max(0, percent));
  const r = 34;
  const c = 2 * Math.PI * r;
  const dash = (safe / 100) * c;
  return (
    <div className="relative size-20 shrink-0 flex items-center justify-center">
      <svg width="80" height="80" viewBox="0 0 80 80" style={{ transform: "rotate(-90deg)" }}>
        <circle
          cx="40"
          cy="40"
          r={r}
          fill="none"
          stroke="currentColor"
          className="text-muted"
          strokeWidth="6"
        />
        <circle
          cx="40"
          cy="40"
          r={r}
          fill="none"
          stroke="currentColor"
          className={safe >= 70 ? "text-green-600" : "text-rose-600"}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c}`}
        />
      </svg>
      <span className="absolute font-display text-lg font-bold tabular-nums">{safe}%</span>
    </div>
  );
}

function StepTypeIcon({ type, size = 15 }: { type: OnboardingItem["item_type"]; size?: number }) {
  if (type === "video") return <Video size={size} />;
  if (type === "quiz") return <HelpCircle size={size} />;
  if (type === "upload") return <Upload size={size} />;
  return <FileText size={size} />;
}

export interface OnboardingPlayerProps {
  onboarding: OnboardingState;
  previewMode?: boolean;
  onResetPreview?: () => void;
  onNavigatePartnerPortal?: () => void;
  onNavigateDocuments?: () => void;
}

export function OnboardingPlayer({
  onboarding,
  previewMode = false,
  onResetPreview,
  onNavigatePartnerPortal,
  onNavigateDocuments,
}: OnboardingPlayerProps) {
  const toast = useToast();
  const qc = useQueryClient();

  // Simulation state in previewMode
  const [simSubs, setSimSubs] = useState<Record<string, OnboardingSubmission>>({});
  const [simStageApprovals, setSimStageApprovals] = useState<
    Record<string, OnboardingStageProgress["status"]>
  >({});
  const [simStatus, setSimStatus] = useState<OnboardingState["onboarding_status"]>("in_progress");
  const [unlockAllPreview, setUnlockAllPreview] = useState(false);

  const effectiveSubmissions = (previewMode ? simSubs : onboarding.submissions) ?? {};
  const effectiveStatus = previewMode ? simStatus : onboarding.onboarding_status;

  // Build effective stage list (computes live stage status cleanly in previewMode or reads backend stages)
  const effectiveStages: OnboardingStageProgress[] = useMemo(() => {
    const rawStages: OnboardingStageProgress[] =
      onboarding.stages && onboarding.stages.length > 0
        ? onboarding.stages
        : [
            {
              stage_id: "__default_stage__",
              sort_order: 1,
              title: "Onboarding Curriculum",
              description: null,
              requires_approval: false,
              deadline_days: null,
              status: "in_progress",
              completed_required: onboarding.completed_required ?? 0,
              total_required: onboarding.total_required ?? 0,
              items: onboarding.items ?? [],
            },
          ];

    if (!previewMode) return rawStages;

    let prevCleared = true;
    return rawStages.map((st) => {
      const sortedStageItems = [...(st.items ?? [])].sort((a, b) => a.sort_order - b.sort_order);
      const req = sortedStageItems.filter((i) => i.is_required);
      const doneCount = req.filter((i) => isStepDone(effectiveSubmissions[i.id])).length;

      let status: OnboardingStageProgress["status"];
      let cleared: boolean;
      if (effectiveStatus === "approved") {
        status = st.requires_approval ? "approved" : "completed";
        cleared = true;
      } else if (!prevCleared && !unlockAllPreview) {
        status = "locked";
        cleared = false;
      } else if (st.requires_approval) {
        const cur = simStageApprovals[st.stage_id] ?? "in_progress";
        status = cur;
        cleared = cur === "approved" || unlockAllPreview;
      } else {
        const allDone = doneCount >= req.length;
        status = allDone ? "completed" : "in_progress";
        cleared = allDone || unlockAllPreview;
      }
      prevCleared = cleared;
      return {
        ...st,
        status,
        completed_required: doneCount,
        total_required: req.length,
        items: sortedStageItems,
      };
    });
  }, [
    onboarding.stages,
    onboarding.items,
    onboarding.completed_required,
    onboarding.total_required,
    previewMode,
    effectiveSubmissions,
    effectiveStatus,
    simStageApprovals,
    unlockAllPreview,
  ]);

  const firstActiveStageIdx = useMemo(() => {
    const idx = effectiveStages.findIndex(
      (s) => s.status !== "completed" && s.status !== "approved",
    );
    return idx === -1 ? Math.max(0, effectiveStages.length - 1) : idx;
  }, [effectiveStages]);

  const [activeStageIdx, setActiveStageIdx] = useState<number>(() => firstActiveStageIdx);
  const [selectedItemIdByStage, setSelectedItemIdByStage] = useState<Record<string, string>>({});

  useEffect(() => {
    setActiveStageIdx((prev) =>
      effectiveStages.length === 0 ? 0 : Math.min(prev, effectiveStages.length - 1),
    );
  }, [effectiveStages.length]);

  const activeStage =
    activeStageIdx < effectiveStages.length ? effectiveStages[activeStageIdx] : null;
  const stageItems = activeStage ? activeStage.items : [];

  const activeItem: OnboardingItem | null = useMemo(() => {
    if (!activeStage || stageItems.length === 0) return null;
    const savedId = selectedItemIdByStage[activeStage.stage_id];
    const found = savedId ? stageItems.find((i) => i.id === savedId) : null;
    if (found) return found;
    return stageItems.find((i) => i.is_required && !isStepDone(effectiveSubmissions[i.id])) ?? stageItems[0];
  }, [activeStage, stageItems, selectedItemIdByStage, effectiveSubmissions]);

  const activeItemIdx = activeItem ? stageItems.findIndex((i) => i.id === activeItem.id) : -1;

  const setSelectedItem = (stageId: string, itemId: string) => {
    setSelectedItemIdByStage((prev) => ({ ...prev, [stageId]: itemId }));
  };

  const handlePreviewStageCompletion = (completedItemId: string) => {
    if (!previewMode || !activeStage) return;
    const remainingIncomplete = stageItems.filter(
      (i) => i.id !== completedItemId && i.is_required && !isStepDone(effectiveSubmissions[i.id]),
    );
    if (remainingIncomplete.length > 0) return;

    const isLastStage = activeStageIdx >= effectiveStages.length - 1;
    if (activeStage.requires_approval) {
      setSimStageApprovals((p) => ({
        ...p,
        [activeStage.stage_id]: "pending_approval",
      }));
      if (isLastStage) {
        setSimStatus("under_review");
      }
    } else if (isLastStage) {
      setSimStatus("approved");
    }
  };

  const advanceWithinOrBeyondStage = (completedItemId: string) => {
    if (!activeStage) return;
    handlePreviewStageCompletion(completedItemId);
    const idx = stageItems.findIndex((i) => i.id === completedItemId);
    if (idx >= 0 && idx + 1 < stageItems.length) {
      setSelectedItem(activeStage.stage_id, stageItems[idx + 1].id);
      return;
    }
    if (!activeStage.requires_approval && activeStageIdx + 1 < effectiveStages.length) {
      const remainingIncomplete = stageItems.filter(
        (i) => i.id !== completedItemId && i.is_required && !isStepDone(effectiveSubmissions[i.id]),
      );
      if (remainingIncomplete.length === 0) {
        setActiveStageIdx(activeStageIdx + 1);
      }
    }
  };

  const completeMut = useMutation({
    mutationFn: ({
      itemId,
      body,
    }: {
      itemId: string;
      body: { answers?: Record<string, number>; url?: string; notes?: string };
    }) => completeOnboardingItemApi(itemId, body),
    onSuccess: async (res, vars) => {
      await qc.invalidateQueries({ queryKey: ["sales", "onboarding", "me"] });
      if (res.status === "failed") {
        toast.error(`Quiz score ${res.score_pct ?? 0}% — review your answers and retry`);
      } else {
        const it = stageItems.find((i) => i.id === vars.itemId);
        if (it?.item_type !== "quiz") {
          advanceWithinOrBeyondStage(vars.itemId);
        }
        toast.success("Item completed");
      }
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const uploadMut = useMutation({
    mutationFn: ({ itemId, formData }: { itemId: string; formData: FormData }) =>
      uploadOnboardingItemApi(itemId, formData),
    onSuccess: async (_, vars) => {
      await qc.invalidateQueries({ queryKey: ["sales", "onboarding", "me"] });
      advanceWithinOrBeyondStage(vars.itemId);
      toast.success("Submission uploaded");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const extendMut = useMutation({
    mutationFn: requestOnboardingExtensionApi,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["sales", "onboarding", "me"] });
      toast.success("Deadline extended");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const allItemsFlat = useMemo(() => effectiveStages.flatMap((s) => s.items), [effectiveStages]);
  const requiredItems = allItemsFlat.filter((i) => i.is_required);
  const completedRequiredCount = requiredItems.filter((i) =>
    isStepDone(effectiveSubmissions[i.id]),
  ).length;
  const totalRequiredCount = requiredItems.length;
  const pct =
    totalRequiredCount > 0 ? Math.round((completedRequiredCount / totalRequiredCount) * 100) : 100;

  const canSelfExtend = useMemo(() => {
    if (previewMode || effectiveStatus !== "in_progress") return false;
    if (!onboarding.onboarding_deadline || onboarding.onboarding_extension_used) return false;
    const diff = new Date(onboarding.onboarding_deadline).getTime() - Date.now();
    return diff <= 24 * 60 * 60 * 1000;
  }, [
    previewMode,
    effectiveStatus,
    onboarding.onboarding_deadline,
    onboarding.onboarding_extension_used,
  ]);

  const handleCompleteStep = (
    item: OnboardingItem,
    body: { answers?: Record<string, number>; url?: string; notes?: string },
  ) => {
    if (!previewMode) {
      completeMut.mutate({ itemId: item.id, body });
      return;
    }

    if (item.item_type === "quiz") {
      const questions = item.config?.questions || [];
      const passScore = Number(item.config?.pass_score ?? 70);
      const ans = body.answers || {};
      let correctCount = 0;
      const questionResults: OnboardingQuizQuestionResult[] = questions.map((q) => {
        const expected = typeof q.correct === "number" ? q.correct : 0;
        const selected = ans[q.id];
        const ok = selected !== undefined && selected === expected;
        if (ok) correctCount += 1;
        return {
          id: q.id,
          selected,
          correct_index: expected,
          is_correct: ok,
          explanation: q.explanation || null,
        };
      });
      const score = questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 100;
      const passed = score >= passScore;
      setSimSubs((prev) => ({
        ...prev,
        [item.id]: {
          item_id: item.id,
          status: passed ? "passed" : "failed",
          score_pct: score,
          response: { answers: ans, question_results: questionResults },
          updated_at: new Date().toISOString(),
        },
      }));
      if (!passed) toast.error(`Preview score ${score}% — pass score is ${passScore}%`);
      else {
        toast.success(`Preview quiz passed (${score}%)`);
        handlePreviewStageCompletion(item.id);
      }
      return;
    }

    setSimSubs((prev) => ({
      ...prev,
      [item.id]: {
        item_id: item.id,
        status: item.item_type === "upload" ? "submitted" : "completed",
        score_pct: null,
        response:
          item.item_type === "upload"
            ? { url: body.url || null, notes: body.notes || null, filename: "preview-file" }
            : { acknowledged_at: new Date().toISOString() },
        updated_at: new Date().toISOString(),
      },
    }));
    advanceWithinOrBeyondStage(item.id);
  };

  const handleUploadStep = (
    item: OnboardingItem,
    url: string,
    notes: string,
    file: File | null,
  ) => {
    if (previewMode) {
      handleCompleteStep(item, { url: url || (file ? file.name : ""), notes });
      return;
    }
    if (file) {
      const fd = new FormData();
      if (url.trim()) fd.append("url", url.trim());
      if (notes.trim()) fd.append("notes", notes.trim());
      fd.append("file", file);
      uploadMut.mutate({ itemId: item.id, formData: fd });
    } else {
      completeMut.mutate({
        itemId: item.id,
        body: { url: url.trim() || undefined, notes: notes.trim() || undefined },
      });
    }
  };

  const handleResetPreview = () => {
    setSimSubs({});
    setSimStageApprovals({});
    setSimStatus("in_progress");
    setActiveStageIdx(0);
    setSelectedItemIdByStage({});
    onResetPreview?.();
  };

  return (
    <div className="w-full flex flex-col gap-6">
      {/* Preview Observer Toolbar */}
      {previewMode && (
        <div className="rounded-[10px] border border-primary/40 bg-card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-medium text-muted-foreground">
              Interactive simulation of stages, items, and approval gates
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {activeStage && activeStage.requires_approval && activeStage.status === "pending_approval" && (
              <button
                type="button"
                onClick={() => {
                  setSimStageApprovals((p) => ({ ...p, [activeStage.stage_id]: "approved" }));
                  toast.success(`Simulated approval for "${activeStage.title}"`);
                  if (activeStageIdx < effectiveStages.length) {
                    setActiveStageIdx(activeStageIdx + 1);
                  }
                }}
                className="h-8 px-3 rounded-[10px] bg-green-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 size={13} />
                <span>Simulate Approve Stage</span>
              </button>
            )}
            <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={unlockAllPreview}
                onChange={(e) => setUnlockAllPreview(e.target.checked)}
                className="accent-primary"
              />
              <span>Unlock All Stages</span>
            </label>
            <button
              type="button"
              onClick={handleResetPreview}
              className="h-8 px-3 rounded-[10px] border border-border bg-background hover:bg-secondary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Reset Preview</span>
            </button>
          </div>
        </div>
      )}

      {/* Top Header + Progress + Deadline */}
      <div className="flex flex-col gap-4 border-b border-border pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="font-display text-2xl font-bold tracking-tight">
                BD Partner Onboarding
              </h1>
            </div>
            <p className="text-sm text-muted-foreground">{onboarding.full_name}</p>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            {onboarding.onboarding_deadline && (
              <OnboardingDeadlineBadge
                deadline={onboarding.onboarding_deadline}
                status={effectiveStatus}
                extensionUsed={onboarding.onboarding_extension_used}
              />
            )}
            {canSelfExtend && (
              <button
                type="button"
                disabled={extendMut.isPending}
                onClick={() => extendMut.mutate()}
                className="h-9 px-3.5 rounded-[10px] border border-border bg-card hover:border-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {extendMut.isPending
                  ? "Extending..."
                  : `Request +${onboarding.onboarding_extension_days ?? 1}d Extension`}
              </button>
            )}
          </div>
        </div>

        {onboarding.admin_notes && (
          <div
            className={cn(
              "rounded-[10px] border px-4 py-3 text-sm",
              effectiveStatus === "rejected"
                ? "border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200"
                : "border-primary/40 bg-primary/10 text-foreground",
            )}
          >
            <strong className="font-semibold">Team Feedback: </strong>
            <span>{onboarding.admin_notes}</span>
          </div>
        )}

        {/* Stage Tickers */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {effectiveStages.map((st, idx) => {
            const locked = st.status === "locked";
            const active = activeStageIdx === idx;
            const done = st.status === "completed" || st.status === "approved";
            const pendingApr = st.status === "pending_approval";
            const revReq = st.status === "revision_requested";
            return (
              <button
                key={st.stage_id}
                type="button"
                disabled={locked}
                onClick={() => setActiveStageIdx(idx)}
                className={cn(
                  "flex items-center gap-2.5 px-3.5 py-2 rounded-[10px] border text-xs font-semibold transition-colors shrink-0",
                  locked
                    ? "border-border bg-muted/40 text-muted-foreground opacity-55 cursor-not-allowed"
                    : active
                      ? "border-primary bg-primary text-primary-foreground cursor-pointer"
                      : done
                        ? "border-green-500/40 bg-green-500/10 text-green-700 dark:text-green-400 cursor-pointer"
                        : revReq
                          ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-400 cursor-pointer"
                          : pendingApr
                            ? "border-primary/40 bg-primary/10 text-primary cursor-pointer"
                            : "border-border bg-card text-foreground hover:border-primary/60 cursor-pointer",
                )}
              >
                <span className="tabular-nums font-bold">
                  {locked ? (
                    <Lock size={13} />
                  ) : done && !active ? (
                    <Check size={14} />
                  ) : (
                    `Stage ${idx + 1}`
                  )}
                </span>
                <span className="whitespace-nowrap">{st.title}</span>
                {st.requires_approval && !locked && (
                  <ShieldCheck size={13} className="opacity-80 shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3">
          <Progress value={pct} className="flex-1" />
          <span className="text-xs font-semibold tabular-nums text-muted-foreground shrink-0">
            {completedRequiredCount} / {totalRequiredCount} Required Items ({pct}%)
          </span>
        </div>
      </div>

      {/* Active Stage Container */}
      {activeStage ? (
        <div className="flex flex-col gap-6">
          {/* Stage Header + Item Navigation Strip */}
          <div className="rounded-[10px] border border-border bg-card p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <DotsDashIndicator
                    states={effectiveStages.map((st, idx) =>
                      idx === activeStageIdx
                        ? "active"
                        : st.status === "approved" || st.status === "completed"
                          ? "done"
                          : "pending",
                    )}
                    onSelect={(idx) => {
                      const target = effectiveStages[idx];
                      if (target && target.status !== "locked") {
                        setActiveStageIdx(idx);
                      }
                    }}
                  />
                </div>
                <h2 className="font-display text-xl font-bold mt-1">{activeStage.title}</h2>
                {activeStage.description && (
                  <p className="text-sm text-muted-foreground">{activeStage.description}</p>
                )}
              </div>

              <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                {activeStage.completed_required} / {activeStage.total_required} Items Done
              </span>
            </div>

            {activeStage.reviewer_notes && (
              <div
                className={cn(
                  "rounded-[10px] border px-4 py-3 text-xs",
                  activeStage.status === "revision_requested"
                    ? "border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200"
                    : "border-border bg-secondary text-foreground",
                )}
              >
                <strong className="font-semibold">Stage Feedback: </strong>
                <span>{activeStage.reviewer_notes}</span>
              </div>
            )}

            {/* Stage Items Rail */}
            {stageItems.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pt-1 border-t border-border">
                {stageItems.map((it, idx) => {
                  const done = isStepDone(effectiveSubmissions[it.id]);
                  const selected = activeItem?.id === it.id;
                  return (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => setSelectedItem(activeStage.stage_id, it.id)}
                      className={cn(
                        "flex items-center gap-2 px-3 py-2 rounded-[10px] border text-xs font-semibold shrink-0 cursor-pointer transition-colors",
                        selected
                          ? "border-primary bg-primary/10 text-primary"
                          : done
                            ? "border-green-500/40 bg-green-500/10 text-green-700 dark:text-green-400"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <StepTypeIcon type={it.item_type} size={13} />
                      <span className="tabular-nums">
                        {idx + 1}. {it.title}
                      </span>
                      {done && <Check size={12} className="text-green-600 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Pending Approval Banner if submitted */}
          {activeStage.status === "pending_approval" && (
            <div className="rounded-[10px] border border-primary/40 bg-primary/10 p-5 flex items-center justify-between flex-wrap gap-3">
              <div className="flex flex-col gap-0.5">
                <strong className="text-sm font-semibold">
                  Awaiting Stage Approval
                </strong>
                <span className="text-xs text-muted-foreground">
                  Your submission for this stage has been submitted. The next stage unlocks once approved.
                </span>
              </div>
            </div>
          )}

          {/* Active Item Single Workspace */}
          {activeItem ? (
            <StepWorkspace
              key={activeItem.id}
              item={activeItem}
              itemStates={stageItems.map((it, idx) =>
                idx === activeItemIdx
                  ? "active"
                  : isStepDone(effectiveSubmissions[it.id])
                    ? "done"
                    : "pending",
              )}
              onSelectItem={(idx) => {
                const target = stageItems[idx];
                if (target) setSelectedItem(activeStage.stage_id, target.id);
              }}
              submission={effectiveSubmissions[activeItem.id]}
              readOnly={
                effectiveStatus === "approved" ||
                activeStage.status === "pending_approval"
              }
              isPending={completeMut.isPending || uploadMut.isPending}
              onBack={
                activeItemIdx > 0
                  ? () => setSelectedItem(activeStage.stage_id, stageItems[activeItemIdx - 1].id)
                  : undefined
              }
              onNext={
                activeItemIdx + 1 < stageItems.length
                  ? () => setSelectedItem(activeStage.stage_id, stageItems[activeItemIdx + 1].id)
                  : undefined
              }
              onNextStage={
                activeItemIdx + 1 >= stageItems.length &&
                activeStageIdx + 1 < effectiveStages.length &&
                activeStage.completed_required >= activeStage.total_required &&
                (!activeStage.requires_approval ||
                  activeStage.status === "approved" ||
                  (previewMode && unlockAllPreview))
                  ? () => setActiveStageIdx(activeStageIdx + 1)
                  : undefined
              }
              onComplete={(body) => handleCompleteStep(activeItem, body)}
              onUpload={(url, notes, file) => handleUploadStep(activeItem, url, notes, file)}
            />
          ) : (
            <div className="rounded-[10px] border border-border bg-card p-6 text-sm text-muted-foreground">
              No items configured in this stage yet.
            </div>
          )}

          {/* Onboarding Complete Banner */}
          {effectiveStatus === "approved" && (
            <div className="rounded-[10px] border border-green-500/40 bg-green-500/10 p-5 flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <CheckCircle2 size={20} className="text-green-600 shrink-0" />
                <div className="flex flex-col gap-0.5">
                  <strong className="text-sm font-semibold">
                    Onboarding Complete
                  </strong>
                  <span className="text-xs text-muted-foreground">
                    Your Business Development Partner role is active. Review and sign your Independent Contractor Agreement in My Documents to submit or claim leads.
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {onNavigateDocuments && (
                  <button
                    type="button"
                    onClick={onNavigateDocuments}
                    className="h-9 px-3.5 rounded-[10px] border border-border bg-card hover:border-primary text-xs font-semibold cursor-pointer"
                  >
                    Open My Documents
                  </button>
                )}
                {onNavigatePartnerPortal && (
                  <button
                    type="button"
                    onClick={onNavigatePartnerPortal}
                    className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                  >
                    Go to Partner Portal
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Stage Gate Footer (only when next stage is unlocked) */}
          {activeStage.completed_required >= activeStage.total_required &&
            activeStageIdx + 1 < effectiveStages.length &&
            (!activeStage.requires_approval ||
              activeStage.status === "approved" ||
              (previewMode && unlockAllPreview)) && (
              <div className="rounded-[10px] border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <CheckCircle2 size={16} className="text-green-600 shrink-0" />
                  <span>
                    {activeStage.requires_approval
                      ? "Stage approved — ready for next stage"
                      : "Stage complete"}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveStageIdx(activeStageIdx + 1)}
                  className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Open Next Stage</span>
                  <ChevronRight size={14} />
                </button>
              </div>
            )}
        </div>
      ) : null}
    </div>
  );
}

function DotsDashIndicator({
  states,
  onSelect,
}: {
  states: Array<"active" | "done" | "pending">;
  onSelect?: (index: number) => void;
}) {
  return (
    <div className="inline-flex items-center gap-1.5" role="list">
      {states.map((state, idx) => (
        <button
          key={idx}
          type="button"
          onClick={() => onSelect?.(idx)}
          aria-label={`Step ${idx + 1}`}
          className={cn(
            "h-2 rounded-full transition-all",
            onSelect ? "cursor-pointer" : "cursor-default",
            state === "active"
              ? "w-5 bg-primary"
              : state === "done"
                ? "w-2 bg-green-600"
                : "w-2 bg-muted-foreground/30",
          )}
        />
      ))}
    </div>
  );
}

function StepWorkspace({
  item,
  itemStates,
  onSelectItem,
  submission,
  readOnly,
  isPending,
  onBack,
  onNext,
  onNextStage,
  onComplete,
  onUpload,
}: {
  item: OnboardingItem;
  itemStates: Array<"active" | "done" | "pending">;
  onSelectItem?: (index: number) => void;
  submission?: OnboardingSubmission;
  readOnly: boolean;
  isPending: boolean;
  onBack?: () => void;
  onNext?: () => void;
  onNextStage?: () => void;
  onComplete: (body: { answers?: Record<string, number>; url?: string; notes?: string }) => void;
  onUpload: (url: string, notes: string, file: File | null) => void;
}) {
  const done = isStepDone(submission);
  const [pdfFullscreen, setPdfFullscreen] = useState(false);

  const headerBar = (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2.5 flex-wrap">
          <DotsDashIndicator states={itemStates} onSelect={onSelectItem} />
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <StepTypeIcon type={item.item_type} size={13} />
            {item.item_type}
          </span>
          {item.duration_label && (
            <span className="text-xs text-muted-foreground">{item.duration_label}</span>
          )}
        </div>
        <h3 className="font-display text-2xl font-bold tracking-tight mt-1">{item.title}</h3>
        {item.description && (
          <p className="text-sm text-muted-foreground">{item.description}</p>
        )}
      </div>

      {done && (
        <SalesBadge tone="green">
          <CheckCircle2 size={12} className="mr-1" />
          Completed
        </SalesBadge>
      )}
    </div>
  );

  // VIDEO ITEM (Always embeds video URLs inline via VideoPlayer)
  if (item.item_type === "video") {
    const { info, rawUrl } = resolveVideoInfo(item);
    return (
      <div className="flex flex-col gap-6">
        {headerBar}

        <div className="rounded-[10px] border border-border bg-card overflow-hidden">
          {info ? (
            <VideoPlayer
              info={info}
              title={item.title}
              className="aspect-video w-full bg-black"
            />
          ) : (
            <div className="aspect-video flex items-center justify-center text-sm text-muted-foreground bg-secondary">
              No video URL or file configured yet.
            </div>
          )}
          {rawUrl && (
            <div className="px-4 py-2 border-t border-border flex items-center justify-end">
              <a
                href={rawUrl}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-semibold text-muted-foreground hover:text-primary inline-flex items-center gap-1"
              >
                <span>Open in new tab</span>
                <ExternalLink size={12} />
              </a>
            </div>
          )}
        </div>

        <StepFooter
          onBack={onBack}
          onNext={onNext}
          onNextStage={onNextStage}
          primaryLabel="Mark Watched & Continue"
          disabled={readOnly || isPending}
          onPrimary={() => onComplete({})}
          hidePrimaryIfDone={done}
        />
      </div>
    );
  }

  // TEXT ITEM
  if (item.item_type === "text") {
    const bodyMd = String(
      item.config?.body_markdown || item.config?.summary || item.description || "",
    );
    return (
      <div className="flex flex-col gap-6">
        {headerBar}
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary">
          <span>Reading</span>
          <span className="tabular-nums">{readingMinutes(bodyMd)} min</span>
        </div>
        <div className="rounded-[10px] border border-border bg-card p-6 sm:p-8">
          <MarkdownContent content={bodyMd} />
        </div>
        <StepFooter
          onBack={onBack}
          onNext={onNext}
          onNextStage={onNextStage}
          primaryLabel="Mark Read & Continue"
          disabled={readOnly || isPending}
          onPrimary={() => onComplete({})}
          hidePrimaryIfDone={done}
        />
      </div>
    );
  }

  // PDF / DOCUMENT ITEM
  if (item.item_type === "pdf" || item.item_type === "document") {
    const pdfUrl =
      item.asset_url ||
      (typeof item.config?.document_url === "string" && item.config.document_url) ||
      (typeof item.config?.external_url === "string" && item.config.external_url) ||
      null;
    const extraBody = String(item.config?.body_markdown || item.config?.summary || "").trim();

    return (
      <div className="flex flex-col gap-6">
        {headerBar}

        {pdfUrl ? (
          <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-semibold text-muted-foreground">
                {String(item.config?.asset_filename || "Onboarding Document")}
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={pdfUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="h-8 px-3 rounded-[10px] border border-border bg-background text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Download size={13} />
                  <span>Open File</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPdfFullscreen(true)}
                  className="h-8 px-3 rounded-[10px] border border-border bg-background text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Maximize2 size={13} />
                  <span>Expand</span>
                </button>
              </div>
            </div>
            <div className="h-[64vh] flex flex-col">
              <PdfViewer url={pdfUrl} className="flex flex-col gap-3 flex-1 min-h-0" />
            </div>
          </div>
        ) : null}

        {extraBody && (
          <div className="rounded-[10px] border border-border bg-card p-6 sm:p-8">
            <MarkdownContent content={extraBody} />
          </div>
        )}

        {pdfUrl && (
          <Dialog open={pdfFullscreen} onOpenChange={setPdfFullscreen}>
            <DialogContent className="sm:max-w-[95vw] max-w-[95vw] w-[95vw] h-[92vh] max-h-[92vh] flex flex-col rounded-[10px]">
              <DialogHeader>
                <DialogTitle>{item.title}</DialogTitle>
              </DialogHeader>
              <PdfViewer url={pdfUrl} className="flex flex-col gap-3 flex-1 min-h-0" />
            </DialogContent>
          </Dialog>
        )}

        <StepFooter
          onBack={onBack}
          onNext={onNext}
          onNextStage={onNextStage}
          primaryLabel="Acknowledge & Continue"
          disabled={readOnly || isPending}
          onPrimary={() => onComplete({})}
          hidePrimaryIfDone={done}
        />
      </div>
    );
  }

  // QUIZ ITEM
  if (item.item_type === "quiz") {
    return (
      <div className="flex flex-col gap-6">
        {headerBar}
        <QuizStepFlow
          item={item}
          submission={submission}
          readOnly={readOnly}
          isPending={isPending}
          onBackStep={onBack}
          onNextStep={onNext}
          onNextStage={onNextStage}
          onSubmitQuiz={(answers) => onComplete({ answers })}
        />
      </div>
    );
  }

  // UPLOAD ITEM
  return (
    <div className="flex flex-col gap-6">
      {headerBar}
      <UploadStepFlow
        item={item}
        submission={submission}
        readOnly={readOnly}
        isPending={isPending}
        onBackStep={onBack}
        onNextStep={onNext}
        onNextStage={onNextStage}
        onUpload={onUpload}
      />
    </div>
  );
}

function QuizStepFlow({
  item,
  submission,
  readOnly,
  isPending,
  onBackStep,
  onNextStep,
  onNextStage,
  onSubmitQuiz,
}: {
  item: OnboardingItem;
  submission?: OnboardingSubmission;
  readOnly: boolean;
  isPending: boolean;
  onBackStep?: () => void;
  onNextStep?: () => void;
  onNextStage?: () => void;
  onSubmitQuiz: (answers: Record<string, number>) => void;
}) {
  const questions = item.config?.questions || [];
  const passScore = Number(item.config?.pass_score ?? 70);

  const [qIndex, setQIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>(
    () => submission?.response?.answers ?? {},
  );
  const [retaking, setRetaking] = useState(false);

  const hasResult = Boolean(submission && submission.score_pct != null && !retaking);
  const passed = submission?.status === "passed";

  if (questions.length === 0) {
    return (
      <div className="rounded-[10px] border border-border bg-card p-6 flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">No questions configured for this quiz yet.</p>
        <StepFooter
          onBack={onBackStep}
          onNext={onNextStep}
          primaryLabel="Complete Item"
          disabled={readOnly || isPending}
          onPrimary={() => onSubmitQuiz({})}
        />
      </div>
    );
  }

  if (hasResult && submission) {
    const qResults = submission.response?.question_results || [];
    return (
      <div className="flex flex-col gap-5">
        <div className="rounded-[10px] border border-border bg-card p-6 flex flex-wrap items-center justify-between gap-5">
          <div className="flex items-center gap-5">
            <ScoreRing percent={submission.score_pct ?? 0} />
            <div className="flex flex-col gap-1">
              <SalesBadge tone={passed ? "green" : "rose"}>
                {passed ? "Passed" : "Not Passed"}
              </SalesBadge>
              <h3 className="font-display text-xl font-bold mt-1">
                {passed ? "Qualification check complete" : "Review and retry to continue"}
              </h3>
              <p className="text-xs text-muted-foreground tabular-nums">
                Passing score required: {passScore}%
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!readOnly && (
              <button
                type="button"
                onClick={() => {
                  setRetaking(true);
                  setQIndex(0);
                }}
                className="h-10 px-4 rounded-[10px] border border-border bg-background hover:bg-secondary text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw size={14} />
                <span>{passed ? "Retake Quiz" : "Retry Quiz"}</span>
              </button>
            )}
            {passed && (onNextStep || onNextStage) && (
              <button
                type="button"
                onClick={onNextStep ?? onNextStage}
                className="h-10 px-5 rounded-[10px] bg-primary text-primary-foreground text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>{onNextStep ? "Next Item" : "Open Next Stage"}</span>
                <ChevronRight size={15} />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-3">
          {questions.map((q, idx) => {
            const qr = qResults.find((r) => r.id === q.id);
            const selectedIdx = answers[q.id] ?? qr?.selected;
            return (
              <div key={q.id} className="rounded-[10px] border border-border bg-card p-5 flex flex-col gap-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="font-semibold text-sm">
                    <span className="tabular-nums text-muted-foreground mr-1.5">{idx + 1}.</span>
                    {q.prompt}
                  </div>
                  {qr && (
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 text-xs font-semibold shrink-0",
                        qr.is_correct ? "text-green-600" : "text-rose-600",
                      )}
                    >
                      {qr.is_correct ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                      {qr.is_correct ? "Correct" : "Incorrect"}
                    </span>
                  )}
                </div>
                {typeof selectedIdx === "number" && q.options[selectedIdx] && (
                  <p className="text-xs text-muted-foreground">
                    Your answer: <span className="font-medium text-foreground">{q.options[selectedIdx]}</span>
                  </p>
                )}
                {qr && !qr.is_correct && typeof qr.correct_index === "number" && q.options[qr.correct_index] && (
                  <p className="text-xs text-green-600">
                    Correct answer: <span className="font-semibold">{q.options[qr.correct_index]}</span>
                  </p>
                )}
                {qr?.explanation && (
                  <p className="text-xs text-muted-foreground pt-1 border-t border-border/60">
                    {qr.explanation}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {onBackStep && (
          <div>
            <button
              type="button"
              onClick={onBackStep}
              className="h-9 px-4 rounded-[10px] border border-border bg-card text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ChevronLeft size={14} />
              <span>Previous Item</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  const currentQ = questions[Math.min(qIndex, questions.length - 1)];
  const selected = answers[currentQ.id];
  const isLast = qIndex === questions.length - 1;
  const allAnswered = questions.every((q) => typeof answers[q.id] === "number");

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-1 min-w-[220px]">
          <span className="text-xs font-mono font-semibold text-muted-foreground tabular-nums whitespace-nowrap">
            Question {String(qIndex + 1).padStart(2, "0")} / {String(questions.length).padStart(2, "0")}
          </span>
          <Progress value={((qIndex + 1) / questions.length) * 100} className="flex-1" />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {questions.map((q, idx) => {
            const answered = typeof answers[q.id] === "number";
            const isCurr = idx === qIndex;
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => setQIndex(idx)}
                aria-label={`Go to question ${idx + 1}`}
                className={cn(
                  "h-7 min-w-7 px-2 rounded-[10px] border text-xs font-bold tabular-nums cursor-pointer transition-colors",
                  isCurr
                    ? "border-primary bg-primary text-primary-foreground"
                    : answered
                      ? "border-primary/40 bg-primary/10 text-primary"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                {idx + 1}
              </button>
            );
          })}
          <SalesBadge tone="neutral">
            <span className="tabular-nums">Pass {passScore}%</span>
          </SalesBadge>
        </div>
      </div>

      <div className="rounded-[10px] border border-border bg-card p-6 sm:p-8 flex flex-col gap-5">
        <h3 className="font-display text-xl font-bold leading-snug">{currentQ.prompt}</h3>

        <div className="flex flex-col gap-2.5">
          {currentQ.options.map((opt, oi) => {
            const isSel = selected === oi;
            return (
              <button
                key={oi}
                type="button"
                disabled={readOnly}
                onClick={() => setAnswers((prev) => ({ ...prev, [currentQ.id]: oi }))}
                className={cn(
                  "flex items-center gap-3.5 px-4 py-3.5 rounded-[10px] border text-left text-sm transition-colors cursor-pointer disabled:cursor-not-allowed",
                  isSel
                    ? "border-primary bg-primary/10 font-semibold text-foreground"
                    : "border-border bg-background hover:bg-secondary/60 text-foreground",
                )}
              >
                <span
                  className={cn(
                    "size-7 rounded-[10px] flex items-center justify-center text-xs font-bold shrink-0 tabular-nums",
                    isSel
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-muted-foreground",
                  )}
                >
                  {String.fromCharCode(65 + oi)}
                </span>
                <span className="flex-1">{opt}</span>
              </button>
            );
          })}
        </div>

        <div className="pt-4 border-t border-border flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            {qIndex > 0 ? (
              <button
                type="button"
                onClick={() => setQIndex((i) => i - 1)}
                className="h-10 px-4 rounded-[10px] border border-border bg-background text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ChevronLeft size={15} />
                <span>Previous Question</span>
              </button>
            ) : onBackStep ? (
              <button
                type="button"
                onClick={onBackStep}
                className="h-10 px-4 rounded-[10px] border border-border bg-background text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ChevronLeft size={15} />
                <span>Previous Item</span>
              </button>
            ) : null}
          </div>

          {!isLast ? (
            <button
              type="button"
              disabled={typeof selected !== "number"}
              onClick={() => setQIndex((i) => i + 1)}
              className="h-10 px-5 rounded-[10px] bg-primary text-primary-foreground text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <span>Next Question</span>
              <ChevronRight size={15} />
            </button>
          ) : (
            <button
              type="button"
              disabled={!allAnswered || readOnly || isPending}
              onClick={() => {
                setRetaking(false);
                onSubmitQuiz(answers);
              }}
              className="h-10 px-5 rounded-[10px] bg-primary text-primary-foreground text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <span>{isPending ? "Grading..." : "Submit Quiz"}</span>
              <ChevronRight size={15} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function UploadStepFlow({
  item,
  submission,
  readOnly,
  isPending,
  onBackStep,
  onNextStep,
  onNextStage,
  onUpload,
}: {
  item: OnboardingItem;
  submission?: OnboardingSubmission;
  readOnly: boolean;
  isPending: boolean;
  onBackStep?: () => void;
  onNextStep?: () => void;
  onNextStage?: () => void;
  onUpload: (url: string, notes: string, file: File | null) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(() => submission?.response?.url ?? "");
  const [notes, setNotes] = useState(() => submission?.response?.notes ?? "");
  const [file, setFile] = useState<File | null>(null);

  const acceptUrl = item.config?.accept_url !== false;
  const acceptFile = item.config?.accept_file !== false;
  const hasExisting = Boolean(submission?.signed_upload_url || submission?.response?.url);
  const canSave = Boolean(url.trim() || file || submission?.signed_upload_url);

  return (
    <div className="rounded-[10px] border border-border bg-card p-6 sm:p-8 flex flex-col gap-5">
      {acceptFile && (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Upload File
          </span>
          <input
            ref={fileRef}
            type="file"
            disabled={readOnly}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="hidden"
          />
          <button
            type="button"
            disabled={readOnly}
            onClick={() => fileRef.current?.click()}
            className="rounded-[10px] border border-dashed border-border bg-background hover:border-primary p-6 flex flex-col items-center justify-center gap-2 text-center cursor-pointer disabled:opacity-50"
          >
            <Upload size={22} className="text-primary" />
            <span className="text-sm font-semibold">
              {file ? file.name : submission?.response?.filename || "Choose file to upload"}
            </span>
            <span className="text-xs text-muted-foreground">
              Click to browse or replace your file submission
            </span>
          </button>
          {submission?.signed_upload_url && (
            <a
              href={submission.signed_upload_url}
              target="_blank"
              rel="noreferrer"
              className="text-xs font-semibold text-primary underline inline-flex items-center gap-1 self-start"
            >
              <Download size={12} />
              <span>Open Uploaded File ({submission.response?.filename || "attachment"})</span>
            </a>
          )}
        </div>
      )}

      {acceptUrl && (
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          <span>Submission Link (Loom, YouTube Unlisted, Google Drive)</span>
          <input
            value={url}
            disabled={readOnly}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://..."
            className="h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-normal"
          />
        </label>
      )}

      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        <span>Notes for Reviewer (Optional)</span>
        <textarea
          rows={3}
          disabled={readOnly}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Add any context or links for the SpacePoint team..."
          className="p-3 rounded-[10px] border border-border bg-background text-sm font-normal"
        />
      </label>

      <StepFooter
        onBack={onBackStep}
        onNext={hasExisting && onNextStep ? onNextStep : undefined}
        onNextStage={hasExisting ? onNextStage : undefined}
        primaryLabel={hasExisting ? "Update Submission" : "Upload & Save"}
        disabled={readOnly || isPending || !canSave}
        onPrimary={() => onUpload(url, notes, file)}
      />
    </div>
  );
}

function StepFooter({
  onBack,
  onNext,
  onNextStage,
  primaryLabel,
  disabled,
  onPrimary,
  hidePrimaryIfDone = false,
}: {
  onBack?: () => void;
  onNext?: () => void;
  onNextStage?: () => void;
  primaryLabel: string;
  disabled: boolean;
  onPrimary: () => void;
  hidePrimaryIfDone?: boolean;
}) {
  const nextAction = onNext ?? onNextStage;
  const nextLabel = onNext ? "Next Item" : "Open Next Stage";
  return (
    <div className="flex items-center justify-between gap-3 flex-wrap pt-2">
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          className="h-10 px-4 rounded-[10px] border border-border bg-card text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ChevronLeft size={15} />
          <span>Previous Item</span>
        </button>
      ) : (
        <span />
      )}

      <div className="flex items-center gap-2.5">
        {(!hidePrimaryIfDone || !nextAction) && (
          <button
            type="button"
            disabled={disabled}
            onClick={onPrimary}
            className="h-10 px-5 rounded-[10px] bg-primary text-primary-foreground text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <span>{primaryLabel}</span>
            <ChevronRight size={15} />
          </button>
        )}
        {nextAction && (
          <button
            type="button"
            onClick={nextAction}
            className={cn(
              "h-10 px-5 rounded-[10px] text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer",
              hidePrimaryIfDone
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            <span>{nextLabel}</span>
            <ChevronRight size={15} />
          </button>
        )}
      </div>
    </div>
  );
}
