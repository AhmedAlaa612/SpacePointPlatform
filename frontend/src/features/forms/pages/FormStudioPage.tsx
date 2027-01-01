import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Columns2, Eye, X } from "lucide-react";
import { Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { AnalyticsTab } from "../analytics/AnalyticsTab";
import { useFormDetail, usePublishForm, useUnpublishForm, useUpdateForm } from "../api/formsApi";
import { BrandingThemePanel } from "../builder/branding/BrandingThemePanel";
import { InlineFormCanvas } from "../builder/inline/InlineFormCanvas";
import { BulkOptionsModal } from "../builder/shared/BulkOptionsModal";
import { ImportQuestionsModal } from "../builder/shared/ImportQuestionsModal";
import { TranslatorTab } from "../builder/translate/TranslatorTab";
import { FormPreviewModal } from "../components/FormPreviewModal";
import { PreviewCheckoutModal } from "../components/PreviewCheckoutModal";
import { PublishSharePopover } from "../components/PublishSharePopover";
import { StudioSettingsTab } from "../components/StudioSettingsTab";
import { StudioSyncStatus } from "../components/StudioSyncStatus";
import { resolveText, setLocalizedText } from "../engine/bilingual";
import { computeFormPayment } from "../engine/payment";
import { normalizeRedirectUrl } from "../engine/redirect";
import { useFormAutoSaveSync } from "../hooks/useFormAutoSaveSync";
import { ClassicFormRenderer } from "../renderer/ClassicFormRenderer";
import { FocusedFormRenderer } from "../renderer/FocusedFormRenderer";
import { FormThemeProvider } from "../renderer/FormThemeProvider";
import { ResponsesTab } from "../responses/ResponsesTab";
import { OPTION_BLOCK_TYPES, createDefaultBlock, makeBlockId } from "../schema/registry";
import type {
  BlockType,
  FormBlock,
  FormLang,
  FormRecord,
  FormSettings,
  FormTheme,
  PresentationStyle,
  PublicSubmitResponse,
} from "../schema/types";
import { SaveAsTemplateModal } from "../templates/SaveAsTemplateModal";

type StudioTab = "questions" | "responses" | "settings";
type ResponsesView = "summary" | "table";

function pinPaymentLast(list: FormBlock[]): FormBlock[] {
  const nonPayment = list.filter((b) => b.type !== "payment");
  const payment = list.filter((b) => b.type === "payment");
  return [...nonPayment, ...payment];
}

export function FormStudioPage({ formId }: { formId: string }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { data: serverForm, isLoading, isError } = useFormDetail(formId);
  const updateMutation = useUpdateForm();
  const publishMutation = usePublishForm();
  const unpublishMutation = useUnpublishForm();

  const [tab, setTab] = useState<StudioTab>("questions");
  const [responsesView, setResponsesView] = useState<ResponsesView>("summary");
  const [draft, setDraft] = useState<FormRecord | null>(null);
  const draftRef = useRef<FormRecord | null>(null);
  draftRef.current = draft;

  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [previewLang, setPreviewLang] = useState<FormLang>("en");
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, unknown>>({});
  const [previewThankYou, setPreviewThankYou] = useState(false);

  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [splitPreviewOpen, setSplitPreviewOpen] = useState(false);
  const [splitLayout, setSplitLayout] = useState<PresentationStyle>("classic");

  const [themeDrawerOpen, setThemeDrawerOpen] = useState(false);
  const [translatorOpen, setTranslatorOpen] = useState(false);
  const [bulkOptionsBlockId, setBulkOptionsBlockId] = useState<string | null>(null);
  const [importQuestionsOpen, setImportQuestionsOpen] = useState(false);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);

  const [previewCheckoutOpen, setPreviewCheckoutOpen] = useState(false);
  const [previewPaymentCancelled, setPreviewPaymentCancelled] = useState(false);
  const [previewSimulatedSub, setPreviewSimulatedSub] = useState<PublicSubmitResponse | null>(null);
  const [reopening, setReopening] = useState(false);

  const performSaveRequest = useCallback(
    async (snapshot: FormRecord): Promise<FormRecord> => {
      return updateMutation.mutateAsync({
        formId: snapshot.id,
        title: snapshot.title,
        description: snapshot.description,
        presentation_style: snapshot.presentation_style,
        language_mode: snapshot.language_mode,
        default_language: snapshot.default_language,
        draft_schema: snapshot.draft_schema,
        theme: snapshot.theme,
        settings: snapshot.settings,
      });
    },
    [updateMutation.mutateAsync]
  );

  const {
    status: syncStatus,
    dirty,
    lastSavedAt,
    errorMessage: syncErrorMessage,
    hasUnpublishedChanges,
    remoteUpdateAvailable,
    markDirty,
    flushSave,
    retrySave,
    acceptRemoteUpdate,
    notifyPublished,
  } = useFormAutoSaveSync({
    formId,
    serverForm,
    draft,
    setDraft,
    onSaveRequest: performSaveRequest,
  });

  useEffect(() => {
    if (draft && draft.language_mode !== "both" && translatorOpen) {
      setTranslatorOpen(false);
    }
  }, [draft?.language_mode, translatorOpen]);

  useEffect(() => {
    if (serverForm && !draftRef.current) {
      draftRef.current = serverForm;
      setDraft(serverForm);
      setPreviewLang(serverForm.default_language);
      setSplitLayout(serverForm.presentation_style);
      if (!selectedBlockId && serverForm.draft_schema?.blocks?.length) {
        setSelectedBlockId(serverForm.draft_schema.blocks[0].id);
      }
    }
  }, [serverForm]);

  const blocks = draft?.draft_schema?.blocks ?? [];
  const bulkOptionsBlock = useMemo(
    () => (bulkOptionsBlockId ? blocks.find((b) => b.id === bulkOptionsBlockId) ?? null : null),
    [blocks, bulkOptionsBlockId]
  );

  const previewPaymentSummary = useMemo(
    () =>
      draft
        ? computeFormPayment(
            draft.draft_schema,
            draft.settings,
            previewAnswers,
            draft.title,
            previewLang
          )
        : null,
    [draft, previewAnswers, previewLang]
  );

  const studioTabs: { key: StudioTab; label: string }[] = useMemo(
    () => [
      { key: "questions", label: "Questions" },
      {
        key: "responses",
        label:
          draft && draft.submission_count > 0
            ? `Responses (${draft.submission_count})`
            : "Responses",
      },
      { key: "settings", label: "Settings" },
    ],
    [draft?.submission_count]
  );

  if (isLoading || (!draft && !isError)) {
    return (
      <div className="flex items-center justify-center py-24">
        <Spinner />
      </div>
    );
  }

  if (isError || !draft) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 px-6 py-24 text-foreground">
        <p className="text-lg font-bold">Form not found</p>
        <button
          type="button"
          onClick={() => navigate({ to: "/forms" })}
          className="h-10 rounded-[10px] border border-border bg-card px-4 text-sm font-medium hover:border-foreground/30"
        >
          Back to Forms
        </button>
      </div>
    );
  }

  const mutateDraft = (updater: (prev: FormRecord) => FormRecord) => {
    const base = draftRef.current;
    if (!base) return;
    const next = updater(base);
    draftRef.current = next;
    setDraft(next);
    markDirty(next);
  };

  const updateBlocks = (updater: (prev: FormBlock[]) => FormBlock[]) => {
    mutateDraft((prev) => ({
      ...prev,
      draft_schema: {
        schema_version: prev.draft_schema?.schema_version ?? 1,
        blocks: pinPaymentLast(updater(prev.draft_schema?.blocks ?? [])),
      },
    }));
  };

  const updateSettings = (patch: Partial<FormSettings>) => {
    mutateDraft((prev) => ({
      ...prev,
      settings: { ...(prev.settings ?? {}), ...patch },
    }));
  };

  const updateTheme = (patch: Partial<FormTheme>) => {
    mutateDraft((prev) => ({
      ...prev,
      theme: { ...(prev.theme ?? {}), ...patch },
    }));
  };

  const addBlock = (type: BlockType) => {
    if (type === "payment") {
      const existing = (draftRef.current?.draft_schema?.blocks ?? []).find(
        (b) => b.type === "payment"
      );
      if (existing) {
        setSelectedBlockId(existing.id);
        toast.info("This form already has a Stripe Payment block");
        return;
      }
      const newBlock = createDefaultBlock(type);
      mutateDraft((prev) => ({
        ...prev,
        draft_schema: {
          schema_version: prev.draft_schema?.schema_version ?? 1,
          blocks: pinPaymentLast([...(prev.draft_schema?.blocks ?? []), newBlock]),
        },
        settings: {
          ...(prev.settings ?? {}),
          payment_enabled: true,
          payment_currency: prev.settings?.payment_currency ?? "AED",
        },
      }));
      setSelectedBlockId(newBlock.id);
      return;
    }
    const newBlock = createDefaultBlock(type);
    updateBlocks((prev) => [...prev, newBlock]);
    setSelectedBlockId(newBlock.id);
  };

  const updateBlock = (id: string, patch: Partial<FormBlock>) => {
    updateBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const moveBlockToPosition = (id: string, targetPos: number) => {
    if (!Number.isFinite(targetPos)) return;
    updateBlocks((prev) => {
      const from = prev.findIndex((b) => b.id === id);
      if (from < 0 || prev[from].type === "payment") return prev;
      const nonPaymentCount = prev.filter((b) => b.type !== "payment").length;
      const clamped = Math.min(Math.max(Math.round(targetPos), 1), nonPaymentCount);
      if (clamped - 1 === from) return prev;
      const copy = [...prev];
      const [item] = copy.splice(from, 1);
      copy.splice(clamped - 1, 0, item);
      return copy;
    });
  };

  const reorderBlocks = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    updateBlocks((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length
      ) {
        return prev;
      }
      if (prev[fromIndex].type === "payment" || prev[toIndex].type === "payment") {
        return prev;
      }
      const copy = [...prev];
      const [item] = copy.splice(fromIndex, 1);
      copy.splice(toIndex, 0, item);
      return copy;
    });
  };

  const duplicateBlock = (block: FormBlock) => {
    if (block.type === "payment") return;
    const clone: FormBlock = {
      ...block,
      id: makeBlockId("blk"),
      options: block.options.map((o) => ({ ...o, id: makeBlockId("opt") })),
    };
    updateBlocks((prev) => {
      const idx = prev.findIndex((b) => b.id === block.id);
      const copy = [...prev];
      copy.splice(idx + 1, 0, clone);
      return copy;
    });
    setSelectedBlockId(clone.id);
  };

  const deleteBlock = (id: string) => {
    mutateDraft((prev) => {
      const remaining = (prev.draft_schema?.blocks ?? []).filter((b) => b.id !== id);
      const deletedWasPayment = (prev.draft_schema?.blocks ?? []).some(
        (b) => b.id === id && b.type === "payment"
      );
      const stillHasPayment = remaining.some((b) => b.type === "payment");
      return {
        ...prev,
        draft_schema: {
          schema_version: prev.draft_schema?.schema_version ?? 1,
          blocks: remaining,
        },
        settings:
          deletedWasPayment && !stillHasPayment
            ? { ...(prev.settings ?? {}), payment_enabled: false }
            : prev.settings,
      };
    });
    if (selectedBlockId === id) setSelectedBlockId(null);
  };

  const handleSave = async (): Promise<boolean> => {
    const ok = await flushSave();
    if (ok) toast.success("Saved");
    else toast.error("Save failed");
    return ok;
  };

  const handlePublish = async () => {
    if (dirty) {
      const ok = await flushSave();
      if (!ok) {
        toast.error("Save failed");
        return;
      }
    }
    const isUpdate = Boolean(draft.published_version_id);
    publishMutation.mutate(draft.id, {
      onSuccess: (res) => {
        draftRef.current = res.form;
        setDraft(res.form);
        notifyPublished(res.form);
        toast.success(isUpdate ? "Changes applied" : "Form published");
      },
      onError: () => toast.error("Publish failed"),
    });
  };

  const handleUnpublish = async () => {
    if (dirty) {
      const ok = await flushSave();
      if (!ok) {
        toast.error("Save failed");
        return;
      }
    }
    try {
      const res = await unpublishMutation.mutateAsync(draft.id);
      draftRef.current = res;
      setDraft(res);
      notifyPublished(res);
      toast.success("Form unpublished");
    } catch {
      toast.error("Unpublish failed");
    }
  };

  const handleReopen = async () => {
    setReopening(true);
    try {
      mutateDraft((prev) => ({
        ...prev,
        settings: { ...(prev.settings ?? {}), close_at: null },
      }));
      const ok = await flushSave();
      if (!ok) {
        toast.error("Save failed");
        return;
      }
      const res = await publishMutation.mutateAsync(draft.id);
      draftRef.current = res.form;
      setDraft(res.form);
      notifyPublished(res.form);
      toast.success("Form reopened");
    } catch {
      toast.error("Reopen failed");
    } finally {
      setReopening(false);
    }
  };

  const handleExportJson = () => {
    const blob = new Blob(
      [
        JSON.stringify(
          {
            title: draft.title,
            description: draft.description,
            presentation_style: draft.presentation_style,
            language_mode: draft.language_mode,
            default_language: draft.default_language,
            schema: draft.draft_schema,
            theme: draft.theme,
            settings: draft.settings,
          },
          null,
          2
        ),
      ],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${draft.slug}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handlePreviewSubmit = () => {
    if (previewPaymentSummary && previewPaymentSummary.totalAmount > 0) {
      setPreviewCheckoutOpen(true);
    } else {
      toast.info("Preview submission only");
    }
  };

  const syntheticThankYou: PublicSubmitResponse | null = previewThankYou
    ? {
        submission_id: "preview",
        submitted_at: new Date().toISOString(),
        submitted_language: previewLang,
        thank_you_title: draft.settings?.thank_you_title ?? {
          en: "Thank you",
          ar: "شكرًا لك",
        },
        thank_you_message: draft.settings?.thank_you_message ?? {
          en: "Your response has been recorded.",
          ar: "تم تسجيل إجابتك بنجاح.",
        },
        redirect_url: normalizeRedirectUrl(draft.settings?.redirect_url),
      }
    : null;

  const activePreviewSubmitted = previewSimulatedSub ?? syntheticThankYou;

  return (
    <div className="space-y-4 text-foreground">
      {/* SpacePoint studio header — matches the shared cohort page header */}
      <header className="sp-wireframe-header relative -mx-4 -mt-4 overflow-hidden bg-[#231134] px-4 pt-5 text-white sm:-mx-6 sm:-mt-6 sm:px-6 lg:-mx-10 lg:-mt-10 lg:px-10">
        <img
          src="/space-logo-white.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 right-6 w-48 select-none opacity-10 sm:w-64"
        />
        <div className="relative z-10">
          <div className="flex flex-col gap-4 pb-4 md:flex-row md:items-center md:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => navigate({ to: "/forms" })}
                aria-label="Back to Forms"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center text-white/75 transition-colors hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div className="min-w-0 flex-1">
                <input
                  type="text"
                  dir={previewLang === "ar" ? "rtl" : "ltr"}
                  value={resolveText(draft.title, previewLang)}
                  onChange={(e) =>
                    mutateDraft((prev) => ({
                      ...prev,
                      title: setLocalizedText(prev.title, previewLang, e.target.value),
                    }))
                  }
                  placeholder={previewLang === "ar" ? "عنوان النموذج" : "Form title"}
                  className="sp-bare-input w-full max-w-md text-xl font-bold tracking-tight text-white placeholder:text-white/40 sm:text-2xl"
                />
                <StudioSyncStatus
                  status={syncStatus}
                  lastSavedAt={lastSavedAt}
                  errorMessage={syncErrorMessage}
                  onRetry={retrySave}
                  remoteUpdateAvailable={remoteUpdateAvailable}
                  onAcceptRemote={acceptRemoteUpdate}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {tab === "questions" && (
                <button
                  type="button"
                  onClick={() => setSplitPreviewOpen((prev) => !prev)}
                  className={`hidden h-9 items-center gap-1.5 rounded-[10px] border-2 px-3 text-xs font-semibold text-white transition-colors xl:inline-flex ${
                    splitPreviewOpen
                      ? "border-primary bg-primary/10"
                      : "border-[#D7D2CB] bg-transparent hover:bg-white/10"
                  }`}
                >
                  <Columns2 className="h-3.5 w-3.5" />
                  <span>Side-by-side</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setPreviewModalOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border-2 border-[#D7D2CB] bg-transparent px-3.5 text-sm font-medium text-white transition-colors hover:bg-white/10"
              >
                <Eye className="h-4 w-4" />
                <span>Preview</span>
              </button>

              <PublishSharePopover
                form={draft}
                isPublishing={publishMutation.isPending}
                isUnpublishing={unpublishMutation.isPending}
                isReopening={reopening}
                hasUnpublishedChanges={hasUnpublishedChanges}
                onPublish={handlePublish}
                onUnpublish={handleUnpublish}
                onReopen={handleReopen}
              />
            </div>
          </div>

          <div
            className="flex items-center gap-1 overflow-x-auto border-b border-white/15"
            role="tablist"
          >
            {studioTabs.map((st) => {
              const isActive = tab === st.key;
              return (
                <button
                  key={st.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setTab(st.key)}
                  className={`-mb-px h-9 shrink-0 cursor-pointer whitespace-nowrap border-b-2 px-3 text-sm font-medium transition-colors ${
                    isActive
                      ? "border-[#D7D2CB] text-white"
                      : "border-transparent text-white/70 hover:text-white"
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Questions Tab — Option A Inline Google-Forms Canvas */}
      {tab === "questions" && (
        <div className="flex items-start gap-5">
          <div className="min-w-0 flex-1 overflow-hidden rounded-[10px] border border-border">
            <InlineFormCanvas
              draft={draft}
              selectedBlockId={selectedBlockId}
              previewLang={previewLang}
              paymentSummary={previewPaymentSummary}
              onSelectBlock={setSelectedBlockId}
              onPreviewLangChange={setPreviewLang}
              onUpdateTitle={(title) => mutateDraft((prev) => ({ ...prev, title }))}
              onUpdateDescription={(description) =>
                mutateDraft((prev) => ({ ...prev, description }))
              }
              onUpdateBlock={updateBlock}
              onAddBlock={addBlock}
              onDuplicateBlock={duplicateBlock}
              onDeleteBlock={deleteBlock}
              onReorderBlocks={reorderBlocks}
              onMoveBlockToPosition={moveBlockToPosition}
              onUpdateSettings={updateSettings}
              onOpenBulkOptions={(blockId) => {
                setSelectedBlockId(blockId);
                setBulkOptionsBlockId(blockId);
              }}
              onOpenImportQuestions={() => setImportQuestionsOpen(true)}
              onOpenTheme={() => setThemeDrawerOpen((prev) => !prev)}
              onOpenTranslator={() => setTranslatorOpen(true)}
              onOpenPreviewCheckout={() => setPreviewCheckoutOpen(true)}
            />
          </div>

          {/* Optional Desktop Side-by-Side Live Preview */}
          {splitPreviewOpen && (
            <aside className="sticky top-4 hidden max-h-[calc(100vh-3rem)] w-[44%] max-w-[560px] shrink-0 flex-col overflow-hidden rounded-[10px] border border-border bg-card xl:flex">
              <div className="flex items-center justify-between gap-2 border-b border-border bg-transparent px-4 py-2.5">
                <div className="flex items-center gap-1 rounded-[10px] border border-border bg-background p-0.5">
                  {(["classic", "focused"] as const).map((style) => (
                    <button
                      key={style}
                      type="button"
                      onClick={() => setSplitLayout(style)}
                      className={`rounded-[8px] px-2.5 py-1 text-xs font-semibold capitalize ${
                        splitLayout === style
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {style}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setSplitPreviewOpen(false)}
                  aria-label="Close side-by-side preview"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-[10px] border border-border bg-transparent text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto bg-background p-4">
                <div className="overflow-hidden rounded-[10px] border border-border">
                  <FormThemeProvider theme={draft.theme} lang={previewLang}>
                    {splitLayout === "focused" ? (
                      <FocusedFormRenderer
                        title={draft.title}
                        description={draft.description}
                        schema={draft.draft_schema}
                        theme={draft.theme}
                        settings={draft.settings}
                        languageMode={draft.language_mode}
                        lang={previewLang}
                        onLanguageChange={setPreviewLang}
                        answers={previewAnswers}
                        onAnswerChange={(bid, val) =>
                          setPreviewAnswers((prev) => ({ ...prev, [bid]: val }))
                        }
                        onSubmit={handlePreviewSubmit}
                        submitted={activePreviewSubmitted}
                        previewMode
                        activeBlockId={selectedBlockId}
                      />
                    ) : (
                      <ClassicFormRenderer
                        title={draft.title}
                        description={draft.description}
                        schema={draft.draft_schema}
                        theme={draft.theme}
                        settings={draft.settings}
                        languageMode={draft.language_mode}
                        lang={previewLang}
                        onLanguageChange={setPreviewLang}
                        answers={previewAnswers}
                        onAnswerChange={(bid, val) =>
                          setPreviewAnswers((prev) => ({ ...prev, [bid]: val }))
                        }
                        onSubmit={handlePreviewSubmit}
                        submitted={activePreviewSubmitted}
                        previewMode
                        activeBlockId={selectedBlockId}
                      />
                    )}
                  </FormThemeProvider>
                </div>
              </div>
            </aside>
          )}

          {/* Theme Slide-Over Drawer */}
          {themeDrawerOpen && (
            <div
              className="fixed inset-0 z-40 flex justify-end bg-black/40"
              onClick={() => setThemeDrawerOpen(false)}
            >
              <aside
                onClick={(e) => e.stopPropagation()}
                className="flex h-full w-full max-w-[380px] flex-col border-s border-border bg-background"
              >
                <div className="flex items-center justify-between border-b border-border px-4 py-3">
                  <span className="text-sm font-bold text-foreground">Theme & Branding</span>
                  <button
                    type="button"
                    onClick={() => setThemeDrawerOpen(false)}
                    aria-label="Close theme panel"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-border bg-transparent text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-4">
                  <BrandingThemePanel
                    formId={draft.id}
                    theme={draft.theme ?? {}}
                    settings={draft.settings ?? {}}
                    previewLang={previewLang}
                    onThemeChange={updateTheme}
                    onSettingsChange={updateSettings}
                    previewThankYou={previewThankYou}
                    onTogglePreviewThankYou={() => {
                      setPreviewSimulatedSub(null);
                      setPreviewThankYou((prev) => !prev);
                      setPreviewModalOpen(true);
                    }}
                  />
                </div>
              </aside>
            </div>
          )}
        </div>
      )}

      {/* Responses Tab (Summary Analytics + Individual Table) */}
      {tab === "responses" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 rounded-[10px] border border-border bg-card p-1">
              <button
                type="button"
                onClick={() => setResponsesView("summary")}
                className={`rounded-[8px] px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  responsesView === "summary"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Summary
              </button>
              <button
                type="button"
                onClick={() => setResponsesView("table")}
                className={`rounded-[8px] px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  responsesView === "table"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Individual Table
              </button>
            </div>
          </div>
          {responsesView === "summary" ? (
            <AnalyticsTab form={draft} previewLang={previewLang} />
          ) : (
            <ResponsesTab form={draft} previewLang={previewLang} />
          )}
        </div>
      )}

      {/* Settings Tab (General, Schedule, Quiz, Notifications & Webhooks) */}
      {tab === "settings" && (
        <StudioSettingsTab
          form={draft}
          previewLang={previewLang}
          onUpdateForm={mutateDraft}
          onUpdateSettings={updateSettings}
          onOpenSaveTemplate={() => setSaveTemplateOpen(true)}
          onExportJson={handleExportJson}
          onReopen={handleReopen}
          isReopening={reopening}
        />
      )}

      {/* Unified Preview Modal */}
      <FormPreviewModal
        open={previewModalOpen}
        onClose={() => setPreviewModalOpen(false)}
        form={draft}
        lang={previewLang}
        onLangChange={setPreviewLang}
        answers={previewAnswers}
        onAnswerChange={(bid, val) =>
          setPreviewAnswers((prev) => ({ ...prev, [bid]: val }))
        }
        submitted={activePreviewSubmitted}
        previewThankYou={previewThankYou}
        onToggleThankYou={() => {
          setPreviewSimulatedSub(null);
          setPreviewThankYou((prev) => !prev);
        }}
        onResetPreview={() => {
          setPreviewSimulatedSub(null);
          setPreviewThankYou(false);
          setPreviewPaymentCancelled(false);
        }}
        paymentCancelledBanner={previewPaymentCancelled}
        onDismissCancelledBanner={() => setPreviewPaymentCancelled(false)}
        onSubmitAttempt={handlePreviewSubmit}
      />

      {/* Bilingual EN/AR Translator Modal */}
      {translatorOpen && draft.language_mode === "both" && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6"
          onClick={() => setTranslatorOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="EN / AR Translator"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-[10px] border border-border bg-card"
          >
            <div className="flex items-center justify-between border-b border-border bg-transparent px-5 py-3.5">
              <span className="text-sm font-bold text-foreground">EN / AR Translator</span>
              <button
                type="button"
                onClick={() => setTranslatorOpen(false)}
                aria-label="Close translator"
                className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-border bg-transparent text-muted-foreground hover:border-foreground/30 hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto bg-background">
              <TranslatorTab form={draft} onUpdateForm={mutateDraft} />
            </div>
          </div>
        </div>
      )}

      {/* Import Questions Modal */}
      <ImportQuestionsModal
        open={importQuestionsOpen}
        onClose={() => setImportQuestionsOpen(false)}
        currentFormId={draft.id}
        currentStyle={draft.presentation_style}
        previewLang={previewLang}
        onImport={(importedBlocks) => {
          updateBlocks((prev) => [...prev, ...importedBlocks]);
          if (importedBlocks[0]) setSelectedBlockId(importedBlocks[0].id);
          toast.success(
            `Imported ${importedBlocks.length} ${importedBlocks.length === 1 ? "question" : "questions"}`
          );
        }}
      />

      {/* Save as Template Modal */}
      <SaveAsTemplateModal
        open={saveTemplateOpen}
        onClose={() => setSaveTemplateOpen(false)}
        form={draft}
        onBeforeSave={dirty ? handleSave : undefined}
      />

      {/* Bulk Options Upload Modal */}
      {bulkOptionsBlock &&
        OPTION_BLOCK_TYPES.has(bulkOptionsBlock.type) &&
        bulkOptionsBlock.type !== "picture_choice" && (
          <BulkOptionsModal
            open={Boolean(bulkOptionsBlockId)}
            onClose={() => setBulkOptionsBlockId(null)}
            languageMode={draft.language_mode}
            previewLang={previewLang}
            existingCount={bulkOptionsBlock.options.length}
            onApply={(newOpts, applyMode) =>
              updateBlock(bulkOptionsBlock.id, {
                options:
                  applyMode === "replace"
                    ? newOpts
                    : [...bulkOptionsBlock.options, ...newOpts],
              })
            }
          />
        )}

      {/* Interactive Stripe Checkout Preview Modal */}
      {previewPaymentSummary && (
        <PreviewCheckoutModal
          open={previewCheckoutOpen}
          onClose={() => setPreviewCheckoutOpen(false)}
          formTitle={resolveText(draft.title, previewLang)}
          summary={previewPaymentSummary}
          allowPromoCodes={Boolean(draft.settings?.payment_allow_promo_codes)}
          lang={previewLang}
          onSimulateCancel={() => {
            setPreviewCheckoutOpen(false);
            setPreviewSimulatedSub(null);
            setPreviewPaymentCancelled(true);
            setPreviewModalOpen(true);
          }}
          onSimulateSuccess={() => {
            setPreviewCheckoutOpen(false);
            setPreviewPaymentCancelled(false);
            setPreviewSimulatedSub({
              submission_id: "preview",
              submitted_at: new Date().toISOString(),
              submitted_language: previewLang,
              thank_you_title: draft.settings?.thank_you_title ?? {
                en: "Thank you",
                ar: "شكرًا لك",
              },
              thank_you_message: draft.settings?.thank_you_message ?? {
                en: "Your response has been recorded.",
                ar: "تم تسجيل إجابتك بنجاح.",
              },
              redirect_url: normalizeRedirectUrl(draft.settings?.redirect_url),
              payment_status: "paid",
              computed: {
                payment: {
                  status: "paid",
                  subtotal: previewPaymentSummary.subtotal,
                  tax_mode: previewPaymentSummary.taxMode,
                  tax_rate: previewPaymentSummary.taxRate,
                  tax_label: previewPaymentSummary.taxLabel,
                  tax_amount: previewPaymentSummary.taxAmount,
                  amount: previewPaymentSummary.totalAmount,
                  currency: previewPaymentSummary.currency,
                  payment_intent_id: "pi_preview_test_4242",
                },
              },
            });
            setPreviewModalOpen(true);
          }}
        />
      )}
    </div>
  );
}
