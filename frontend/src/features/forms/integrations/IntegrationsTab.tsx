import { useMemo, useState } from "react";
import {
  Check,
  Copy,
  FileText,
  KeyRound,
  Mail,
  Plus,
  RefreshCw,
  RotateCcw,
  Webhook,
  X,
} from "lucide-react";
import { SearchableSelect, type SearchableSelectOption } from "@/components/ui/SearchableSelect";
import { Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { useFormDeliveries, useRetryDeliveryJob } from "../api/formsApi";
import { getAllowedLanguages, resolveText, setLocalizedText } from "../engine/bilingual";
import { LocalizedSettingFields } from "../components/LocalizedSettingFields";
import type {
  FormDeliveryJob,
  FormLang,
  FormRecord,
  FormSettings,
} from "../schema/types";

const TIME_FMT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function generateHexSecret(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function formatJobType(jobType: string): string {
  if (jobType === "email_staff") return "Team Email";
  if (jobType === "email_respondent") return "Confirmation";
  if (jobType === "webhook") return "Webhook";
  return jobType;
}

function formatJobTarget(payload: Record<string, unknown> | null | undefined): string {
  if (!payload) return "—";
  const to = payload.to;
  if (typeof to === "string" && to.trim()) return to.trim();
  if (Array.isArray(to)) {
    const joined = to
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .join(", ");
    if (joined) return joined;
  }
  const url = payload.url;
  if (typeof url === "string" && url.trim()) return url.trim();
  return "—";
}

function formatJobTime(job: FormDeliveryJob): string {
  const raw = job.completed_at || job.created_at;
  if (!raw) return "—";
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return "—";
  return TIME_FMT.format(dt);
}

function getStatusPillClass(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized === "sent") {
    return "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400";
  }
  if (normalized === "failed") {
    return "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400";
  }
  return "border-border bg-transparent text-muted-foreground";
}

function formatStatusLabel(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized === "sent") return "Sent";
  if (normalized === "failed") return "Failed";
  if (normalized === "pending") return "Pending";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object") {
    const maybe = error as {
      response?: { data?: { detail?: unknown; message?: unknown } };
      message?: unknown;
    };
    const detail = maybe.response?.data?.detail;
    if (typeof detail === "string" && detail.trim()) return detail;
    const msg = maybe.response?.data?.message;
    if (typeof msg === "string" && msg.trim()) return msg;
    if (typeof maybe.message === "string" && maybe.message.trim()) return maybe.message;
  }
  return fallback;
}

export function IntegrationsTab({
  form,
  previewLang,
  onUpdateSettings,
}: {
  form: FormRecord;
  previewLang: FormLang;
  onUpdateSettings: (patch: Partial<FormSettings>) => void;
}) {
  const toast = useToast();
  const settings = form.settings ?? {};
  const notifyEmails = Array.isArray(settings.notify_emails) ? settings.notify_emails : [];
  const sendConfirmation = Boolean(settings.send_respondent_confirmation);
  const enablePdfReceipt = Boolean(settings.enable_pdf_receipt);
  const languages = getAllowedLanguages(form.language_mode);

  const [emailInput, setEmailInput] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [secretCopied, setSecretCopied] = useState(false);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);

  const {
    data: deliveries = [],
    isLoading: deliveriesLoading,
    isFetching: deliveriesFetching,
    isError: deliveriesError,
    refetch: refetchDeliveries,
  } = useFormDeliveries(form.id);

  const retryMutation = useRetryDeliveryJob(form.id);

  const emailFieldOptions = useMemo<SearchableSelectOption[]>(() => {
    const blocks = form.draft_schema?.blocks ?? [];
    const emailBlocks = blocks.filter((block) => block.type === "email");
    return [
      { value: "", label: "Auto-detect first email field" },
      ...emailBlocks.map((block) => ({
        value: block.id,
        label: resolveText(block.label, previewLang) || block.key || block.id,
        sublabel: block.key || undefined,
      })),
    ];
  }, [form.draft_schema?.blocks, previewLang]);

  const handleAddEmail = () => {
    const trimmed = emailInput.trim();
    if (!trimmed) return;
    if (!trimmed.includes("@") || /\s/.test(trimmed)) {
      setEmailError("Enter a valid email address containing @");
      return;
    }
    const exists = notifyEmails.some((e) => e.toLowerCase() === trimmed.toLowerCase());
    if (exists) {
      setEmailError("Recipient is already added");
      return;
    }
    setEmailError(null);
    setEmailInput("");
    onUpdateSettings({ notify_emails: [...notifyEmails, trimmed] });
  };

  const handleRemoveEmail = (target: string) => {
    onUpdateSettings({
      notify_emails: notifyEmails.filter((e) => e !== target),
    });
  };

  const handleGenerateSecret = () => {
    const nextSecret = generateHexSecret(16);
    onUpdateSettings({ webhook_secret: nextSecret });
    setSecretCopied(false);
    toast.success("Signing secret generated");
  };

  const handleCopySecret = async () => {
    const secret = settings.webhook_secret?.trim();
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      setSecretCopied(true);
      toast.success("Signing secret copied");
      window.setTimeout(() => setSecretCopied(false), 1800);
    } catch {
      toast.error("Could not copy signing secret");
    }
  };

  const handleRetryJob = async (jobId: string) => {
    setRetryingJobId(jobId);
    try {
      await retryMutation.mutateAsync(jobId);
      toast.success("Delivery job queued for retry");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to retry delivery job"));
    } finally {
      setRetryingJobId(null);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-6">
      {/* Section 1: Email Notifications */}
      <section className="overflow-hidden rounded-[10px] border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-transparent px-5 py-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Mail className="h-4 w-4 text-primary" />
            <span>Email Notifications</span>
          </div>
          {notifyEmails.length > 0 && (
            <span className="inline-flex items-center rounded-[10px] border border-border bg-transparent px-2.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
              {notifyEmails.length} {notifyEmails.length === 1 ? "recipient" : "recipients"}
            </span>
          )}
        </div>

        {/* Team Alert Recipients */}
        <div className="flex flex-col gap-3 bg-transparent px-5 py-5">
          <div>
            <label
              htmlFor="sp-notify-email-input"
              className="mb-2 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Team Alert Recipients
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="sp-notify-email-input"
                type="email"
                dir="ltr"
                value={emailInput}
                onChange={(e) => {
                  setEmailInput(e.target.value);
                  if (emailError) setEmailError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddEmail();
                  }
                }}
                placeholder="ops@spacepoint.io"
                className="h-10 min-w-[220px] flex-1 rounded-[10px] border border-border bg-transparent px-3.5 text-start text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
              />
              <button
                type="button"
                onClick={handleAddEmail}
                className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-[10px] bg-affair px-4 text-sm font-medium text-white transition-opacity hover:opacity-90"
              >
                <Plus className="h-4 w-4" />
                <span>Add</span>
              </button>
            </div>
            {emailError && (
              <p className="mt-1.5 text-xs text-rose-500">{emailError}</p>
            )}
          </div>

          {notifyEmails.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {notifyEmails.map((email) => (
                <span
                  key={email}
                  className="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-transparent ps-2.5 pe-1.5 py-1 text-xs font-medium text-foreground"
                >
                  <span dir="ltr" className="break-all">
                    {email}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemoveEmail(email)}
                    aria-label={`Remove ${email}`}
                    className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-[10px] text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Respondent Confirmation */}
        <div className="border-t border-border bg-transparent px-5 py-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-medium text-foreground">
              <input
                type="checkbox"
                checked={sendConfirmation}
                onChange={(e) =>
                  onUpdateSettings({ send_respondent_confirmation: e.target.checked })
                }
                className="h-4 w-4 rounded-[10px] accent-primary"
              />
              <span>Send confirmation email to respondent</span>
            </label>

            {enablePdfReceipt && (
              <span className="inline-flex items-center gap-1.5 rounded-[10px] border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span>PDF receipt attached automatically</span>
              </span>
            )}
          </div>

          {sendConfirmation && (
            <div className="mt-5 grid grid-cols-1 gap-4 border-t border-border bg-transparent pt-5">
              <div>
                <label
                  htmlFor="sp-respondent-email-field"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                >
                  Email field
                </label>
                <SearchableSelect
                  id="sp-respondent-email-field"
                  value={settings.respondent_email_block_id ?? ""}
                  onChange={(value) =>
                    onUpdateSettings({ respondent_email_block_id: value || null })
                  }
                  options={emailFieldOptions}
                  placeholder="Auto-detect first email field"
                  searchPlaceholder="Search email fields..."
                  emptyText="No email fields found"
                  className="w-full bg-transparent"
                />
              </div>

              <LocalizedSettingFields
                id="sp-confirmation-subject"
                label="Subject"
                value={settings.confirmation_subject}
                languages={languages}
                placeholder={(lang) =>
                  lang === "ar"
                    ? "تم استلام ردك بنجاح"
                    : "We received your submission"
                }
                onChange={(lang, value) =>
                  onUpdateSettings({
                    confirmation_subject: setLocalizedText(
                      settings.confirmation_subject,
                      lang,
                      value
                    ),
                  })
                }
              />

              <LocalizedSettingFields
                id="sp-confirmation-body"
                label="Message"
                value={settings.confirmation_body}
                languages={languages}
                multiline
                rows={3}
                placeholder={(lang) =>
                  lang === "ar"
                    ? "شكراً لتواصلك معنا. تم تسجيل إجابتك."
                    : "Thank you for submitting. Your response has been recorded."
                }
                onChange={(lang, value) =>
                  onUpdateSettings({
                    confirmation_body: setLocalizedText(
                      settings.confirmation_body,
                      lang,
                      value
                    ),
                  })
                }
              />
            </div>
          )}
        </div>
      </section>

      {/* Section 2: Webhook */}
      <section className="overflow-hidden rounded-[10px] border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-transparent px-5 py-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Webhook className="h-4 w-4 text-primary" />
            <span>Webhook</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-[10px] border border-border bg-transparent px-2.5 py-0.5 font-mono text-xs text-foreground">
              X-SpacePoint-Signature
            </span>
            <span className="inline-flex items-center rounded-[10px] border border-border bg-transparent px-2 py-0.5 text-xs font-medium text-muted-foreground">
              HMAC-SHA256
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-5 bg-transparent px-5 py-5">
          <div>
            <label
              htmlFor="sp-webhook-url"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Endpoint URL
            </label>
            <input
              id="sp-webhook-url"
              type="url"
              dir="ltr"
              value={settings.webhook_url ?? ""}
              onChange={(e) =>
                onUpdateSettings({ webhook_url: e.target.value.trim() ? e.target.value : null })
              }
              placeholder="https://..."
              className="h-10 w-full rounded-[10px] border border-border bg-transparent px-3.5 text-start font-mono text-xs text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
            />
          </div>

          <div>
            <label
              htmlFor="sp-webhook-secret"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Signing secret
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="sp-webhook-secret"
                type="text"
                dir="ltr"
                value={settings.webhook_secret ?? ""}
                onChange={(e) =>
                  onUpdateSettings({
                    webhook_secret: e.target.value ? e.target.value : null,
                  })
                }
                placeholder="Generate or paste a signing secret"
                className="h-10 min-w-[220px] flex-1 rounded-[10px] border border-border bg-transparent px-3.5 text-start font-mono text-xs text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
              />
              <button
                type="button"
                onClick={handleGenerateSecret}
                style={{ border: "1px solid hsl(var(--border))" }}
                className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-[10px] bg-transparent px-3.5 text-sm font-medium text-foreground transition-colors hover:border-foreground/30 hover:bg-secondary/40"
              >
                <KeyRound className="h-4 w-4" />
                <span>Generate</span>
              </button>
              <button
                type="button"
                disabled={!settings.webhook_secret?.trim()}
                onClick={handleCopySecret}
                style={{ border: "1px solid hsl(var(--border))" }}
                className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-[10px] bg-transparent px-3.5 text-sm font-medium text-foreground transition-colors hover:border-foreground/30 hover:bg-secondary/40 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {secretCopied ? (
                  <Check className="h-4 w-4 text-emerald-500" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                <span>{secretCopied ? "Copied" : "Copy"}</span>
              </button>
            </div>
          </div>
        </div>

        <div className="border-t border-border bg-transparent px-5 py-3">
          <p className="text-xs text-muted-foreground">
            Google Sheets direct OAuth is deferred until portal OAuth is added.
          </p>
        </div>
      </section>

      {/* Section 3: Delivery Log */}
      <section className="overflow-hidden rounded-[10px] border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-transparent px-5 py-4">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-semibold text-foreground">Delivery Log</h2>
            <span className="inline-flex items-center rounded-[10px] border border-border bg-transparent px-2.5 py-0.5 text-xs font-medium text-foreground tabular-nums">
              {deliveries.length}
            </span>
          </div>
          <button
            type="button"
            onClick={() => refetchDeliveries()}
            disabled={deliveriesFetching}
            style={{ border: "1px solid hsl(var(--border))" }}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[10px] bg-transparent px-3 text-xs font-medium text-foreground transition-colors hover:border-foreground/30 hover:bg-secondary/40 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${deliveriesFetching ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>

        {deliveriesLoading ? (
          <div className="bg-transparent">
            <Spinner className="py-14" />
          </div>
        ) : deliveriesError ? (
          <div className="flex flex-col items-center justify-center gap-3 bg-transparent px-5 py-12 text-center">
            <p className="text-sm text-rose-500">Could not load delivery log.</p>
            <button
              type="button"
              onClick={() => refetchDeliveries()}
              style={{ border: "1px solid hsl(var(--border))" }}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[10px] bg-transparent px-3.5 text-xs font-medium text-foreground transition-colors hover:border-foreground/30 hover:bg-secondary/40"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : deliveries.length === 0 ? (
          <div className="flex flex-col items-center justify-center bg-transparent px-5 py-12 text-center">
            <p className="text-sm font-medium text-foreground">No delivery jobs yet</p>
          </div>
        ) : (
          <div className="w-full overflow-x-auto bg-transparent">
            <table className="w-full border-collapse text-start text-sm">
              <thead>
                <tr className="border-b border-border bg-transparent text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="px-5 py-3 text-start whitespace-nowrap">Type</th>
                  <th className="px-4 py-3 text-start whitespace-nowrap">Target</th>
                  <th className="px-4 py-3 text-start whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 text-end whitespace-nowrap">Attempts</th>
                  <th className="px-4 py-3 text-start whitespace-nowrap">Time</th>
                  <th className="px-4 py-3 text-start">Error</th>
                  <th className="px-5 py-3 text-end whitespace-nowrap">Retry</th>
                </tr>
              </thead>
              <tbody>
                {deliveries.map((job) => {
                  const statusLower = job.status.toLowerCase();
                  const canRetry = statusLower === "failed" || statusLower === "pending";
                  const isRetryingThis = retryingJobId === job.id && retryMutation.isPending;
                  return (
                    <tr
                      key={job.id}
                      className="border-b border-border bg-transparent last:border-b-0 transition-colors hover:bg-secondary/20"
                    >
                      <td className="px-5 py-3.5 align-top font-medium text-foreground whitespace-nowrap">
                        {formatJobType(job.job_type)}
                      </td>
                      <td className="max-w-[220px] px-4 py-3.5 align-top font-mono text-xs text-foreground break-all">
                        <span dir="ltr">{formatJobTarget(job.payload)}</span>
                      </td>
                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-[10px] border px-2.5 py-0.5 text-xs font-medium ${getStatusPillClass(
                            job.status
                          )}`}
                        >
                          {formatStatusLabel(job.status)}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-end align-top text-xs text-foreground tabular-nums whitespace-nowrap">
                        {job.attempts}
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                        {formatJobTime(job)}
                      </td>
                      <td className="min-w-[160px] max-w-[260px] px-4 py-3.5 align-top text-xs text-muted-foreground break-words">
                        {job.last_error ? (
                          <span className="text-rose-500">{job.last_error}</span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-end align-top whitespace-nowrap">
                        <button
                          type="button"
                          disabled={!canRetry || isRetryingThis}
                          onClick={() => handleRetryJob(job.id)}
                          style={{ border: "1px solid hsl(var(--border))" }}
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[10px] bg-transparent px-3 text-xs font-medium text-foreground transition-colors hover:border-foreground/30 hover:bg-secondary/40 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {isRetryingThis ? (
                            <Spinner size="sm" className="py-0" />
                          ) : (
                            <RotateCcw className="h-3.5 w-3.5" />
                          )}
                          <span>Retry</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
