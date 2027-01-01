import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Copy,
  ExternalLink,
  FileJson,
  FileText,
  LayoutTemplate,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/ui/primitives";
import { PaginationBar } from "@/components/ui/PaginationBar";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  useCreateForm,
  useDeleteForm,
  useDuplicateForm,
  useFormsPaged,
  useImportFormJson,
} from "../api/formsApi";
import { buildPublicFormPath, resolveText } from "../engine/bilingual";
import { DEFAULT_SPACEPOINT_LOGO_URL } from "../builder/branding/themePresets";
import { TemplatesGalleryModal } from "../templates/TemplatesGalleryModal";
import { buildAiFormPrompt } from "../schema/registry";
import type { FormLang, LanguageMode } from "../schema/types";

const STATUS_BADGE: Record<string, string> = {
  published: "border-green-600/30 bg-green-500/15 text-green-700 dark:text-green-400",
  draft: "border-border bg-secondary text-muted-foreground",
  closed: "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400",
  archived: "border-border bg-secondary text-muted-foreground",
};

export function FormsHubPage() {
  const navigate = useNavigate();
  const toast = useToast();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);

  // Create form state
  const [titleEn, setTitleEn] = useState("");
  const [titleAr, setTitleAr] = useState("");
  const [newLangMode, setNewLangMode] = useState<LanguageMode>("both");
  const [newDefaultLang, setNewDefaultLang] = useState<FormLang>("en");

  // Import JSON state
  const [jsonText, setJsonText] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);

  const debouncedSearch = useDebouncedValue(search, 250);
  const { data, isLoading, isFetching } = useFormsPaged({
    page,
    page_size: pageSize,
    search: debouncedSearch,
    status: statusFilter || undefined,
  });

  const createMutation = useCreateForm();
  const duplicateMutation = useDuplicateForm();
  const deleteMutation = useDeleteForm();
  const importMutation = useImportFormJson();

  const resetCreateModal = () => {
    setTitleEn("");
    setTitleAr("");
    setNewLangMode("both");
    setNewDefaultLang("en");
    setCreateOpen(false);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const en = newLangMode !== "ar" ? titleEn.trim() : "";
    const ar = newLangMode !== "en" ? titleAr.trim() : "";
    if (!en && !ar) {
      toast.error("Enter a form title");
      return;
    }
    createMutation.mutate(
      {
        title: { ...(en ? { en } : {}), ...(ar ? { ar } : {}) },
        presentation_style: "classic",
        language_mode: newLangMode,
        default_language: newLangMode === "ar" ? "ar" : newLangMode === "en" ? "en" : newDefaultLang,
        draft_schema: { schema_version: 1, blocks: [] },
        theme: {
          logo_url: DEFAULT_SPACEPOINT_LOGO_URL,
          arabic_font_family: "thmanyah",
        },
      },
      {
        onSuccess: (form) => {
          resetCreateModal();
          navigate({ to: "/forms/$formId/edit", params: { formId: form.id } });
        },
        onError: () => toast.error("Could not create form"),
      }
    );
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(buildAiFormPrompt());
      toast.success("AI prompt copied");
    } catch {
      toast.error("Copy failed");
    }
  };

  const handleImportJson = (e: React.FormEvent) => {
    e.preventDefault();
    setJsonError(null);
    let parsed: Record<string, unknown>;
    try {
      const raw = JSON.parse(jsonText);
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        setJsonError("JSON root must be an object");
        return;
      }
      parsed = raw as Record<string, unknown>;
    } catch {
      setJsonError("Invalid JSON syntax");
      return;
    }
    importMutation.mutate(parsed, {
      onSuccess: (form) => {
        setImportOpen(false);
        setJsonText("");
        navigate({ to: "/forms/$formId/edit", params: { formId: form.id } });
      },
      onError: (err: unknown) => {
        const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
        setJsonError(typeof detail === "string" ? detail : "Import failed");
      },
    });
  };

  const copyPublicLink = async (slug: string) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${buildPublicFormPath(slug)}`);
      toast.success("Public link copied");
    } catch {
      toast.error("Copy failed");
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Forms"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setTemplatesOpen(true)}
              className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:border-foreground/30"
            >
              <LayoutTemplate className="h-4 w-4" />
              <span>Templates</span>
            </button>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:border-foreground/30"
            >
              <FileJson className="h-4 w-4" />
              <span>Import JSON</span>
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              <span>New Form</span>
            </button>
          </div>
        }
      />

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search forms..."
            className="h-10 w-full rounded-[10px] border border-border bg-card ps-9 pe-3 text-sm outline-none focus:border-primary"
          />
        </div>
        <div className="w-40">
          <SearchableSelect
            value={statusFilter}
            onChange={(v) => {
              setStatusFilter(v);
              setPage(1);
            }}
            options={[
              { value: "", label: "All statuses" },
              { value: "published", label: "Published" },
              { value: "draft", label: "Draft" },
              { value: "closed", label: "Closed" },
            ]}
            placeholder="All statuses"
            ariaLabel="Filter by status"
          />
        </div>
      </div>

      {/* Forms List */}
      {isLoading ? (
        <div className="flex items-center justify-center py-24">
          <Spinner />
        </div>
      ) : !data || data.items.length === 0 ? (
        <div className="rounded-[10px] border border-border bg-card px-6 py-20 text-center">
          <FileText className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <p className="text-base font-semibold text-foreground">No forms yet</p>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="mt-5 inline-flex h-10 items-center gap-2 rounded-[10px] bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
            <span>Create Form</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.items.map((form) => {
            const title = resolveText(form.title, "en", "ar") || form.slug;
            const statusCls = STATUS_BADGE[form.status] ?? STATUS_BADGE.draft;
            return (
              <div
                key={form.id}
                className="flex flex-col justify-between gap-5 rounded-[10px] border border-border bg-card p-5 transition-colors hover:border-foreground/30"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex rounded-[10px] border px-2.5 py-0.5 text-xs font-semibold capitalize ${statusCls}`}
                    >
                      {form.status}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-[10px] border border-border bg-background px-2 py-0.5 text-xs font-semibold uppercase text-muted-foreground">
                        {form.language_mode === "both" ? "EN / AR" : form.language_mode}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate({ to: "/forms/$formId/edit", params: { formId: form.id } })}
                    className="block w-full text-start text-lg font-bold tracking-tight text-foreground hover:text-primary break-words"
                  >
                    {title}
                  </button>

                  <div className="flex flex-wrap items-center gap-5 pt-1 text-xs font-medium text-muted-foreground">
                    <span className="tabular-nums">
                      <strong className="text-sm font-bold text-foreground">
                        {form.submission_count}
                      </strong>{" "}
                      responses
                    </span>
                    <span className="tabular-nums">
                      <strong className="text-sm font-bold text-foreground">
                        {form.view_count}
                      </strong>{" "}
                      views
                    </span>
                    <span className="tabular-nums">
                      <strong className="text-sm font-bold text-foreground">
                        {form.block_count}
                      </strong>{" "}
                      blocks
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3.5">
                  <button
                    type="button"
                    onClick={() => navigate({ to: "/forms/$formId/edit", params: { formId: form.id } })}
                    className="inline-flex h-9 items-center rounded-[10px] bg-affair px-4 text-xs font-semibold text-white hover:opacity-90"
                  >
                    Open Studio
                  </button>

                  <div className="flex items-center gap-1.5">
                    {form.published_version_id && (
                      <button
                        type="button"
                        onClick={() => copyPublicLink(form.slug)}
                        aria-label="Copy public link"
                        title="Copy public link"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-border bg-background text-foreground hover:border-foreground/30"
                      >
                        <ExternalLink className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        duplicateMutation.mutate(form.id, {
                          onSuccess: () => toast.success("Form duplicated"),
                          onError: () => toast.error("Duplicate failed"),
                        })
                      }
                      aria-label="Duplicate form"
                      title="Duplicate"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-border bg-background text-foreground hover:border-foreground/30"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!window.confirm("Archive and delete this form?")) return;
                        deleteMutation.mutate(form.id, {
                          onSuccess: () => toast.success("Form deleted"),
                          onError: () => toast.error("Delete failed"),
                        });
                      }}
                      aria-label="Delete form"
                      title="Delete"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-border bg-background text-rose-500 hover:border-rose-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {data && (
        <PaginationBar
          page={data.page}
          pageSize={data.page_size}
          total={data.total}
          totalPages={data.total_pages}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
          itemLabel="forms"
          isFetching={isFetching}
        />
      )}

      {/* Create Form Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-lg rounded-[10px] border border-border bg-background p-6">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-lg font-bold text-foreground">New Form</h2>
              <button
                type="button"
                onClick={resetCreateModal}
                aria-label="Close"
                className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-border hover:border-foreground/30"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4">
              {newLangMode !== "ar" && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-muted-foreground">
                    {newLangMode === "both" ? "Title (English)" : "Title"}
                  </label>
                  <input
                    type="text"
                    value={titleEn}
                    onChange={(e) => setTitleEn(e.target.value)}
                    placeholder="Program Registration"
                    className="h-10 w-full rounded-[10px] border border-border bg-card px-3 text-sm outline-none focus:border-primary"
                  />
                </div>
              )}

              {newLangMode !== "en" && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-muted-foreground">
                    {newLangMode === "both" ? "Title (Arabic)" : "Title"}
                  </label>
                  <input
                    type="text"
                    dir="rtl"
                    value={titleAr}
                    onChange={(e) => setTitleAr(e.target.value)}
                    placeholder="تسجيل البرنامج"
                    className="h-10 w-full rounded-[10px] border border-border bg-card px-3 text-sm outline-none focus:border-primary"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-muted-foreground">Languages</label>
                <SearchableSelect
                  value={newLangMode}
                  onChange={(v) => setNewLangMode(v as LanguageMode)}
                  className="w-full"
                  options={[
                    { value: "both", label: "English & Arabic" },
                    { value: "en", label: "English only" },
                    { value: "ar", label: "Arabic only" },
                  ]}
                />
              </div>

              {newLangMode === "both" && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-muted-foreground">Default Language</label>
                  <SearchableSelect
                    value={newDefaultLang}
                    onChange={(v) => setNewDefaultLang(v as FormLang)}
                    className="w-full"
                    options={[
                      { value: "en", label: "English" },
                      { value: "ar", label: "Arabic" },
                    ]}
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={resetCreateModal}
                  className="h-10 rounded-[10px] border border-border bg-card px-4 text-sm font-medium hover:border-foreground/30"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="h-10 rounded-[10px] bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
                >
                  {createMutation.isPending ? "Creating..." : "Create & Open Studio"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Import JSON / AI Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-2xl rounded-[10px] border border-border bg-background p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-foreground">Import Form JSON</h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-xs font-semibold hover:border-foreground/30"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy AI Prompt</span>
                </button>
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  aria-label="Close"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-border hover:border-foreground/30"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <form onSubmit={handleImportJson} className="space-y-4">
              <textarea
                rows={12}
                value={jsonText}
                onChange={(e) => {
                  setJsonText(e.target.value);
                  setJsonError(null);
                }}
                placeholder='{"title":{"en":"My Form","ar":"نموذجي"},"blocks":[]}'
                className="w-full rounded-[10px] border border-border bg-card p-3.5 font-mono text-xs text-foreground outline-none focus:border-primary"
              />
              {jsonError && <p className="text-xs font-semibold text-rose-500">{jsonError}</p>}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="h-10 rounded-[10px] border border-border bg-card px-4 text-sm font-medium hover:border-foreground/30"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={importMutation.isPending}
                  className="h-10 rounded-[10px] bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
                >
                  {importMutation.isPending ? "Importing..." : "Import Form"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <TemplatesGalleryModal
        open={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        onCreated={(formId) => {
          setTemplatesOpen(false);
          navigate({ to: "/forms/$formId/edit", params: { formId } });
        }}
      />
    </div>
  );
}
