import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, Copy, Pencil, X } from "lucide-react";
import { Spinner } from "@/components/ui/primitives";
import {
  getPublicDraftApi,
  recordPublicFormEventApi,
  savePublicDraftApi,
  uploadPublicFormFileApi,
  usePublicForm,
  useSubmitPublicForm,
  verifyPublicPaymentApi,
} from "../api/formsApi";
import { buildPublicFormPath, resolveEffectiveLanguage, resolveText } from "../engine/bilingual";
import { extractPrefillAndAttribution, getOrCreateSessionKey } from "../engine/prefill";
import { normalizeRedirectUrl } from "../engine/redirect";
import { ClassicFormRenderer } from "../renderer/ClassicFormRenderer";
import { FocusedFormRenderer } from "../renderer/FocusedFormRenderer";
import { FormThemeProvider } from "../renderer/FormThemeProvider";
import type { FormLang, PublicSubmitResponse } from "../schema/types";

export interface PublicFormPageProps {
  slug: string;
  forcedLang?: FormLang;
}

export function PublicFormPage({ slug, forcedLang }: PublicFormPageProps) {
  const searchStr = typeof window !== "undefined" ? window.location.search : "";
  const urlParams = useMemo(() => new URLSearchParams(searchStr), [searchStr]);
  const queryLang = urlParams.get("lang");
  const isEmbed = urlParams.get("embed") === "1";
  const isTransparent = isEmbed && urlParams.get("transparent") === "1";
  const hideHeader = isEmbed && urlParams.get("hide_header") === "1";
  const lockLang = isEmbed && urlParams.get("lock_lang") === "1";
  const layoutParam = urlParams.get("layout");
  const resumeTokenParam = urlParams.get("resume");
  const editTokenParam = urlParams.get("edit");
  const paymentParam = urlParams.get("payment");
  const sessionIdParam = urlParams.get("session_id");
  const initialRequestedLang: FormLang | undefined =
    forcedLang ?? (queryLang === "ar" || queryLang === "en" ? queryLang : undefined);

  const { data: form, isLoading, isError } = usePublicForm(slug, initialRequestedLang);
  const submitMutation = useSubmitPublicForm(slug);

  const [activeLang, setActiveLang] = useState<FormLang>(forcedLang ?? "en");
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [prefillData, setPrefillData] = useState<Record<string, unknown>>({});
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState<PublicSubmitResponse | null>(null);
  const [submitBannerError, setSubmitBannerError] = useState<string | null>(null);
  const [activeToken, setActiveToken] = useState<string | null>(
    resumeTokenParam ?? editTokenParam ?? null
  );
  const [isEditingCompleted, setIsEditingCompleted] = useState(false);
  const [liveOptionUsage, setLiveOptionUsage] = useState<Record<string, Record<string, number>>>({});
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [resumeBannerUrl, setResumeBannerUrl] = useState<string | null>(null);
  const [draftLoadError, setDraftLoadError] = useState<string | null>(null);
  const [copiedResume, setCopiedResume] = useState(false);
  const [isRedirectingToCheckout, setIsRedirectingToCheckout] = useState(false);
  const [isVerifyingPayment, setIsVerifyingPayment] = useState(
    Boolean(paymentParam === "success" && sessionIdParam)
  );
  const [paymentVerifyError, setPaymentVerifyError] = useState<string | null>(null);
  const [paymentCancelledBanner, setPaymentCancelledBanner] = useState(
    paymentParam === "cancelled"
  );
  const [verifyAttempt, setVerifyAttempt] = useState(0);
  const [verifyResumeToken, setVerifyResumeToken] = useState<string | null>(null);
  const pendingStorageKey = `sp_form_pending_resume_${slug}`;

  const rootRef = useRef<HTMLDivElement>(null);
  const lastPostedHeightRef = useRef<number>(0);
  const sessionKeyRef = useRef<string>("");
  const startedAtRef = useRef<number>(Date.now());
  const viewSentRef = useRef<boolean>(false);
  const startSentRef = useRef<boolean>(false);
  const prefillAppliedRef = useRef<boolean>(false);
  const draftLoadedRef = useRef<string | null>(null);
  const verifiedKeyRef = useRef<string | null>(null);

  const attribution = useMemo(
    () => extractPrefillAndAttribution([], searchStr, false).attribution,
    [searchStr]
  );

  useEffect(() => {
    if (!form) return;
    const eff = resolveEffectiveLanguage(
      form.language_mode,
      form.default_language,
      initialRequestedLang
    );
    setActiveLang(eff);

    if (!sessionKeyRef.current) {
      sessionKeyRef.current = getOrCreateSessionKey(form.slug);
    }

    if (form.option_usage) {
      setLiveOptionUsage(form.option_usage);
    }

    if (!prefillAppliedRef.current) {
      prefillAppliedRef.current = true;
      if (!resumeTokenParam && !editTokenParam) {
        const { answers: prefilled } = extractPrefillAndAttribution(
          form.schema_snapshot?.blocks ?? [],
          searchStr,
          form.settings?.allow_prefill !== false
        );
        if (Object.keys(prefilled).length > 0) {
          setAnswers(prefilled);
          setPrefillData(prefilled);
        }
      }
    }

    const tokenToLoad = resumeTokenParam || editTokenParam;
    let storedPendingToken: string | null = null;
    if (!tokenToLoad && paymentParam !== "success") {
      try {
        storedPendingToken = window.sessionStorage.getItem(pendingStorageKey);
      } catch {
        storedPendingToken = null;
      }
    }
    if (!viewSentRef.current && form.availability === "open") {
      viewSentRef.current = true;
      recordPublicFormEventApi(form.slug, {
        session_key: sessionKeyRef.current,
        event_type: "view",
        language: eff,
        utm_source: attribution.utm_source,
        utm_medium: attribution.utm_medium,
        utm_campaign: attribution.utm_campaign,
        referrer: attribution.referrer,
      });
    }

    if (tokenToLoad && draftLoadedRef.current !== tokenToLoad) {
      draftLoadedRef.current = tokenToLoad;
      let cancelled = false;
      getPublicDraftApi(form.slug, tokenToLoad)
        .then((res) => {
          if (cancelled) return;
          setAnswers(res.answers ?? {});
          if (res.submitted_language === "en" || res.submitted_language === "ar") {
            setActiveLang(res.submitted_language);
          }
          setActiveToken(res.resume_token);
          setIsEditingCompleted(res.status === "completed");
          setDraftLoadError(null);
        })
        .catch(() => {
          if (cancelled) return;
          setActiveToken(null);
          setIsEditingCompleted(false);
          setDraftLoadError(
            eff === "ar"
              ? "هذا الرابط غير صالح أو منتهي الصلاحية."
              : "This link is invalid or has expired."
          );
        });
      return () => {
        cancelled = true;
        draftLoadedRef.current = null;
      };
    }

    if (storedPendingToken && draftLoadedRef.current !== storedPendingToken) {
      draftLoadedRef.current = storedPendingToken;
      let cancelled = false;
      getPublicDraftApi(form.slug, storedPendingToken)
        .then((res) => {
          if (cancelled) return;
          if (res.status === "pending_payment") {
            setAnswers(res.answers ?? {});
            if (res.submitted_language === "en" || res.submitted_language === "ar") {
              setActiveLang(res.submitted_language);
            }
            setActiveToken(res.resume_token);
            setPaymentCancelledBanner(true);
          } else {
            try {
              window.sessionStorage.removeItem(pendingStorageKey);
            } catch {
              // Ignore storage errors.
            }
          }
        })
        .catch(() => {
          if (cancelled) return;
          try {
            window.sessionStorage.removeItem(pendingStorageKey);
          } catch {
            // Ignore storage errors.
          }
        });
      return () => {
        cancelled = true;
        draftLoadedRef.current = null;
      };
    }
  }, [
    form,
    initialRequestedLang,
    searchStr,
    attribution,
    resumeTokenParam,
    editTokenParam,
    paymentParam,
    pendingStorageKey,
  ]);

  useEffect(() => {
    if (!form || paymentParam !== "success" || !sessionIdParam) return;
    const verifyKey = `${sessionIdParam}:${verifyAttempt}`;
    if (verifiedKeyRef.current === verifyKey) return;
    verifiedKeyRef.current = verifyKey;

    const eff = resolveEffectiveLanguage(
      form.language_mode,
      form.default_language,
      initialRequestedLang
    );
    let cancelled = false;
    setIsVerifyingPayment(true);
    setPaymentVerifyError(null);

    verifyPublicPaymentApi(form.slug, sessionIdParam)
      .then((res) => {
        if (cancelled) return;
        if (res.payment_status === "paid") {
          try {
            window.sessionStorage.removeItem(pendingStorageKey);
          } catch {
            // Ignore storage errors.
          }
          setSubmitted(res);
          setPaymentVerifyError(null);
          setResumeBannerUrl(null);
          if (isEmbed && typeof window !== "undefined" && window.parent !== window) {
            window.parent.postMessage(
              { type: "sp-form:submitted", slug: form.slug, submissionId: res.submission_id },
              "*"
            );
          }
          const redirectUrl = normalizeRedirectUrl(res.redirect_url);
          if (redirectUrl) {
            window.setTimeout(() => {
              window.location.href = redirectUrl;
            }, 1400);
          }
        } else {
          if (res.resume_token) {
            setVerifyResumeToken(res.resume_token);
            try {
              window.sessionStorage.setItem(pendingStorageKey, res.resume_token);
            } catch {
              // Ignore storage errors.
            }
          }
          setPaymentVerifyError(
            eff === "ar"
              ? "لم يتم تأكيد الدفع بعد. يرجى التحقق مرة أخرى بعد لحظات."
              : "Payment has not been confirmed yet. Please check again in a moment."
          );
        }
      })
      .catch(() => {
        if (cancelled) return;
        try {
          const fallback = window.sessionStorage.getItem(pendingStorageKey);
          if (fallback) setVerifyResumeToken(fallback);
        } catch {
          // Ignore storage errors.
        }
        setPaymentVerifyError(
          eff === "ar"
            ? "تعذر التحقق من حالة الدفع. يرجى إعادة المحاولة."
            : "Could not verify payment status. Please check again."
        );
      })
      .finally(() => {
        if (cancelled) return;
        setIsVerifyingPayment(false);
      });

    return () => {
      cancelled = true;
      verifiedKeyRef.current = null;
    };
  }, [
    form,
    paymentParam,
    sessionIdParam,
    verifyAttempt,
    initialRequestedLang,
    isEmbed,
    pendingStorageKey,
  ]);

  useEffect(() => {
    if (!isEmbed || typeof window === "undefined" || window.parent === window) return;
    const el = rootRef.current;
    if (!el || !form) return;

    let rafId: number | null = null;
    const measureAndPost = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        const node = rootRef.current;
        if (!node) return;
        const height = Math.ceil(node.getBoundingClientRect().height);
        if (height > 0 && Math.abs(height - lastPostedHeightRef.current) > 2) {
          lastPostedHeightRef.current = height;
          window.parent.postMessage(
            { type: "sp-form:resize", slug: form.slug, height },
            "*"
          );
        }
      });
    };

    measureAndPost();

    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(measureAndPost) : null;
    observer?.observe(el);

    return () => {
      observer?.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [
    isEmbed,
    form,
    activeLang,
    submitted,
    form?.availability,
    submitBannerError,
    resumeBannerUrl,
    draftLoadError,
    isEditingCompleted,
    isRedirectingToCheckout,
    isVerifyingPayment,
    paymentVerifyError,
    paymentCancelledBanner,
  ]);

  if (isLoading) {
    return (
      <div
        className={`flex items-center justify-center ${
          isEmbed ? "min-h-[240px]" : "min-h-screen"
        } ${isTransparent ? "bg-transparent" : "bg-background"}`}
      >
        <Spinner />
      </div>
    );
  }

  if (isError || !form) {
    const isAr = activeLang === "ar";
    return (
      <div
        dir={isAr ? "rtl" : "ltr"}
        className={`flex flex-col items-center justify-center px-6 text-center text-foreground ${
          isEmbed ? "min-h-[240px] py-12" : "min-h-screen"
        } ${isTransparent ? "bg-transparent" : "bg-background"}`}
      >
        <AlertCircle className="mb-4 h-10 w-10 text-muted-foreground" />
        <h1 className="text-2xl font-bold tracking-tight">
          {isAr ? "النموذج غير متوفر" : "Form not found"}
        </h1>
      </div>
    );
  }

  const effectiveTheme = isTransparent ? { ...form.theme, bg_color: "transparent" } : form.theme;

  if (isRedirectingToCheckout) {
    return (
      <div ref={rootRef} className="w-full">
        <FormThemeProvider
          theme={effectiveTheme}
          lang={activeLang}
          className={isEmbed ? "min-h-[240px] py-12" : "flex min-h-screen items-center justify-center px-6 py-16"}
        >
          <div className="mx-auto flex max-w-md flex-col items-center gap-4 text-center">
            <Spinner />
            <p className="text-sm font-medium" style={{ color: "var(--sp-form-text)" }}>
              {activeLang === "ar"
                ? "جارٍ التحويل إلى صفحة الدفع الآمنة..."
                : "Redirecting to Stripe Checkout..."}
            </p>
          </div>
        </FormThemeProvider>
      </div>
    );
  }

  if (isVerifyingPayment) {
    return (
      <div ref={rootRef} className="w-full">
        <FormThemeProvider
          theme={effectiveTheme}
          lang={activeLang}
          className={isEmbed ? "min-h-[240px] py-12" : "flex min-h-screen items-center justify-center px-6 py-16"}
        >
          <div className="mx-auto flex max-w-md flex-col items-center gap-4 text-center">
            <Spinner />
            <p className="text-sm font-medium" style={{ color: "var(--sp-form-text)" }}>
              {activeLang === "ar" ? "جارٍ تأكيد الدفع..." : "Confirming payment..."}
            </p>
          </div>
        </FormThemeProvider>
      </div>
    );
  }

  if (paymentVerifyError && !submitted) {
    let returnToken = verifyResumeToken;
    if (!returnToken) {
      try {
        returnToken = window.sessionStorage.getItem(pendingStorageKey);
      } catch {
        returnToken = null;
      }
    }
    const returnUrl = `${buildPublicFormPath(form.slug, activeLang)}?payment=cancelled${
      returnToken ? `&resume=${encodeURIComponent(returnToken)}` : ""
    }`;

    return (
      <div ref={rootRef} className="w-full">
        <FormThemeProvider
          theme={effectiveTheme}
          lang={activeLang}
          className={isEmbed ? "min-h-[240px] py-12" : "flex min-h-screen items-center justify-center px-6 py-16"}
        >
          <div className="mx-auto flex max-w-md flex-col items-center gap-4 text-center">
            <AlertCircle className="h-10 w-10 text-rose-500" />
            <p className="text-sm font-medium leading-relaxed" style={{ color: "var(--sp-form-text)" }}>
              {paymentVerifyError}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setPaymentVerifyError(null);
                  setIsVerifyingPayment(true);
                  setVerifyAttempt((prev) => prev + 1);
                }}
                style={{
                  borderColor: "var(--sp-form-border)",
                  color: "var(--sp-form-text)",
                }}
                className="inline-flex h-10 items-center justify-center rounded-[10px] border bg-transparent px-4 text-sm font-medium transition-opacity hover:opacity-80"
              >
                {activeLang === "ar" ? "إعادة التحقق" : "Check again"}
              </button>
              <button
                type="button"
                onClick={() => {
                  window.location.href = returnUrl;
                }}
                style={{
                  backgroundColor: "var(--sp-form-accent)",
                  color: "var(--sp-form-accent-fg)",
                  borderRadius: "var(--sp-form-radius, 10px)",
                }}
                className="inline-flex h-10 items-center justify-center px-4 text-sm font-semibold transition-opacity hover:opacity-90"
              >
                {activeLang === "ar" ? "العودة إلى النموذج" : "Return to form"}
              </button>
            </div>
          </div>
        </FormThemeProvider>
      </div>
    );
  }

  if (form.availability !== "open" && !submitted && !isEditingCompleted) {
    const msg =
      form.availability === "not_open_yet"
        ? activeLang === "ar"
          ? "هذا النموذج لم يُفتح بعد."
          : "This form is not open yet."
        : form.availability === "limit_reached"
          ? activeLang === "ar"
            ? "تم الوصول إلى الحد الأقصى لعدد الإجابات."
            : "This form has reached its response limit."
          : resolveText(form.settings?.closed_message, activeLang) ||
            (activeLang === "ar"
              ? "هذا النموذج لم يعد يستقبل إجابات جديدة."
              : "This form is no longer accepting responses.");

    return (
      <div ref={rootRef} className="w-full">
        <FormThemeProvider
          theme={effectiveTheme}
          lang={activeLang}
          className={isEmbed ? "min-h-full py-12" : "flex min-h-screen items-center justify-center px-6 py-16"}
        >
          <div className="mx-auto max-w-md text-center">
            <AlertCircle className="mx-auto mb-4 h-10 w-10 opacity-60" />
            <h1 className="text-2xl font-bold tracking-tight">
              {resolveText(form.title, activeLang)}
            </h1>
            <p style={{ color: "var(--sp-form-muted)" }} className="mt-3 text-sm leading-relaxed">
              {msg}
            </p>
          </div>
        </FormThemeProvider>
      </div>
    );
  }

  const handleAnswerChange = (blockId: string, val: unknown) => {
    setAnswers((prev) => ({ ...prev, [blockId]: val }));
    setServerErrors((prev) => {
      if (!prev[blockId]) return prev;
      const next = { ...prev };
      delete next[blockId];
      return next;
    });
    setSubmitBannerError(null);
    if (!startSentRef.current && sessionKeyRef.current) {
      startSentRef.current = true;
      recordPublicFormEventApi(form.slug, {
        session_key: sessionKeyRef.current,
        event_type: "start",
        block_id: blockId,
        language: activeLang,
        utm_source: attribution.utm_source,
        utm_medium: attribution.utm_medium,
        utm_campaign: attribution.utm_campaign,
        referrer: attribution.referrer,
      });
    }
  };

  const handleStepView = (blockId: string) => {
    if (!sessionKeyRef.current) return;
    recordPublicFormEventApi(form.slug, {
      session_key: sessionKeyRef.current,
      event_type: "step_view",
      block_id: blockId,
      language: activeLang,
      utm_source: attribution.utm_source,
      utm_medium: attribution.utm_medium,
      utm_campaign: attribution.utm_campaign,
      referrer: attribution.referrer,
    });
  };

  const handleSaveDraft = async () => {
    setSubmitBannerError(null);
    setIsSavingDraft(true);
    try {
      const res = await savePublicDraftApi(form.slug, {
        answers,
        language: activeLang,
        session_key: sessionKeyRef.current || undefined,
        resume_token: activeToken ?? undefined,
        utm_source: attribution.utm_source,
        utm_medium: attribution.utm_medium,
        utm_campaign: attribution.utm_campaign,
        referrer: attribution.referrer,
        prefill: prefillData,
      });
      setActiveToken(res.resume_token);
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      setResumeBannerUrl(
        `${origin}${buildPublicFormPath(form.slug)}?resume=${encodeURIComponent(res.resume_token)}`
      );
      setCopiedResume(false);
    } catch {
      setSubmitBannerError(
        activeLang === "ar"
          ? "تعذر حفظ تقدمك. حاول مرة أخرى."
          : "Could not save your progress. Please try again."
      );
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleCopyResume = async () => {
    if (!resumeBannerUrl) return;
    try {
      await navigator.clipboard.writeText(resumeBannerUrl);
      setCopiedResume(true);
      window.setTimeout(() => setCopiedResume(false), 2000);
    } catch {
      // Ignore clipboard failure in restricted iframes.
    }
  };

  const handleSubmit = () => {
    setSubmitBannerError(null);
    setServerErrors({});
    submitMutation.mutate(
      {
        answers,
        language: activeLang,
        session_key: sessionKeyRef.current || undefined,
        duration_ms: Math.max(0, Date.now() - startedAtRef.current),
        utm_source: attribution.utm_source,
        utm_medium: attribution.utm_medium,
        utm_campaign: attribution.utm_campaign,
        referrer: attribution.referrer,
        prefill: prefillData,
        resume_token: activeToken ?? undefined,
      },
      {
        onSuccess: (res) => {
          if (res.checkout_url) {
            if (res.resume_token) {
              try {
                window.sessionStorage.setItem(pendingStorageKey, res.resume_token);
              } catch {
                // Ignore storage errors.
              }
            }
            setIsRedirectingToCheckout(true);
            try {
              if (window.top && window.top !== window.self) {
                window.top.location.href = res.checkout_url;
                return;
              }
            } catch {
              // Ignore cross-origin frame access error and fall back to self navigation.
            }
            window.location.href = res.checkout_url;
            return;
          }
          try {
            window.sessionStorage.removeItem(pendingStorageKey);
          } catch {
            // Ignore storage errors.
          }
          setSubmitted(res);
          setResumeBannerUrl(null);
          if (isEmbed && typeof window !== "undefined" && window.parent !== window) {
            window.parent.postMessage(
              { type: "sp-form:submitted", slug: form.slug, submissionId: res.submission_id },
              "*"
            );
          }
          const redirectUrl = normalizeRedirectUrl(res.redirect_url);
          if (redirectUrl) {
            window.setTimeout(() => {
              window.location.href = redirectUrl;
            }, 1400);
          }
        },
        onError: (err: unknown) => {
          const resp = (
            err as { response?: { status?: number; data?: { detail?: unknown } } }
          )?.response;
          const status = resp?.status;
          const detail = resp?.data?.detail;
          if (detail && typeof detail === "object") {
            const obj = detail as {
              option_usage?: Record<string, Record<string, number>>;
              field_errors?: Record<string, string>;
            };
            if (obj.option_usage && typeof obj.option_usage === "object") {
              setLiveOptionUsage(obj.option_usage);
            }
            if (obj.field_errors && typeof obj.field_errors === "object") {
              setServerErrors(obj.field_errors);
            }
            if (status === 409) {
              setSubmitBannerError(
                activeLang === "ar"
                  ? "أحد الخيارات التي اخترتها اكتمل للتو. يرجى اختيار خيار آخر."
                  : "One of your selected options just filled up. Please choose another."
              );
              return;
            }
            if (obj.field_errors) return;
          }
          setSubmitBannerError(
            status === 409
              ? activeLang === "ar"
                ? "أحد الخيارات التي اخترتها اكتمل للتو. يرجى اختيار خيار آخر."
                : "One of your selected options just filled up. Please choose another."
              : activeLang === "ar"
                ? "تعذر إرسال النموذج. حاول مرة أخرى."
                : "Could not submit form. Please try again."
          );
        },
      }
    );
  };

  const rendererProps = {
    title: hideHeader ? "" : form.title,
    description: hideHeader ? "" : form.description,
    schema: form.schema_snapshot,
    theme: form.theme,
    settings: form.settings,
    languageMode: form.language_mode,
    lang: activeLang,
    onLanguageChange: lockLang ? undefined : (next: FormLang) => setActiveLang(next),
    answers,
    onAnswerChange: handleAnswerChange,
    onSubmit: handleSubmit,
    onStepView: handleStepView,
    isSubmitting: submitMutation.isPending,
    serverErrors,
    submitted,
    onUploadFile: (file: File) => uploadPublicFormFileApi(form.slug, file),
    slug: form.slug,
    optionUsage: liveOptionUsage,
    canSaveResume: Boolean(form.settings?.allow_save_resume) && !isEditingCompleted,
    onSaveDraft: handleSaveDraft,
    isSavingDraft,
    resumeLinkUrl: resumeBannerUrl,
  };

  return (
    <div ref={rootRef} className={`w-full ${hideHeader ? "sp-form-embed-hide-header" : ""}`.trim()}>
      {hideHeader && (
        <style>{`
          .sp-form-embed-hide-header h1 { display: none; }
          .sp-form-embed-hide-header .mb-8 { margin-bottom: 1rem; }
        `}</style>
      )}
      <FormThemeProvider
        theme={effectiveTheme}
        lang={activeLang}
        className={isEmbed ? "min-h-full" : "min-h-screen"}
      >
        {paymentCancelledBanner && !submitted && (
          <div className="mx-auto max-w-2xl px-5 pt-4">
            <div
              style={{
                borderColor: "var(--sp-form-border)",
                backgroundColor: "var(--sp-form-surface)",
                color: "var(--sp-form-text)",
              }}
              className="flex items-start justify-between gap-3 rounded-[10px] border px-4 py-3 text-sm font-medium"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--sp-form-muted)" }} />
                <span>
                  {activeLang === "ar"
                    ? "تم إلغاء عملية الدفع. إجاباتك لا تزال محفوظة — يمكنك إعادة المحاولة في أي وقت."
                    : "Payment was cancelled. Your answers are still here — submit again whenever you're ready."}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPaymentCancelledBanner(false)}
                aria-label={activeLang === "ar" ? "إغلاق" : "Dismiss"}
                style={{ color: "var(--sp-form-muted)" }}
                className="shrink-0 p-0.5 opacity-75 transition-opacity hover:opacity-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
        {draftLoadError && (
          <div className="mx-auto max-w-2xl px-5 pt-4">
            <div className="flex items-center justify-between gap-3 rounded-[10px] border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm font-medium text-rose-600 dark:text-rose-400">
              <span>{draftLoadError}</span>
              <button
                type="button"
                onClick={() => setDraftLoadError(null)}
                aria-label={activeLang === "ar" ? "إغلاق" : "Dismiss"}
                className="shrink-0 opacity-75 transition-opacity hover:opacity-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
        {isEditingCompleted && !submitted && (
          <div className="mx-auto max-w-2xl px-5 pt-4">
            <div
              style={{
                borderColor: "var(--sp-form-border)",
                backgroundColor: "var(--sp-form-surface)",
                color: "var(--sp-form-text)",
              }}
              className="flex items-center gap-2 rounded-[10px] border px-4 py-2.5 text-sm font-medium"
            >
              <Pencil className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--sp-form-muted)" }} />
              <span>
                {activeLang === "ar"
                  ? "أنت تقوم بتعديل إجابتك المرسلة"
                  : "Editing your submitted response"}
              </span>
            </div>
          </div>
        )}
        {resumeBannerUrl && !submitted && (
          <div className="mx-auto max-w-2xl px-5 pt-4">
            <div
              style={{
                borderColor: "var(--sp-form-border)",
                backgroundColor: "var(--sp-form-surface)",
                color: "var(--sp-form-text)",
              }}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border px-4 py-3"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs font-semibold">
                  {activeLang === "ar"
                    ? "تم حفظ تقدمك. استخدم هذا الرابط للمتابعة لاحقًا:"
                    : "Progress saved. Use this link to resume later:"}
                </p>
                <input
                  type="text"
                  readOnly
                  value={resumeBannerUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  style={{
                    borderColor: "var(--sp-form-border)",
                    color: "var(--sp-form-muted)",
                  }}
                  className="w-full rounded-[10px] border bg-transparent px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyResume}
                  style={{
                    borderColor: "var(--sp-form-border)",
                    color: "var(--sp-form-text)",
                  }}
                  className="inline-flex items-center gap-1.5 rounded-[10px] border bg-transparent px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-80"
                >
                  {copiedResume ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>
                    {copiedResume
                      ? activeLang === "ar"
                        ? "تم النسخ"
                        : "Copied"
                      : activeLang === "ar"
                        ? "نسخ"
                        : "Copy"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setResumeBannerUrl(null)}
                  aria-label={activeLang === "ar" ? "إغلاق" : "Dismiss"}
                  style={{ color: "var(--sp-form-muted)" }}
                  className="p-1 opacity-75 transition-opacity hover:opacity-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}
        {submitBannerError && (
          <div className="mx-auto max-w-2xl px-5 pt-4">
            <div className="rounded-[10px] border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm font-medium text-rose-600 dark:text-rose-400">
              {submitBannerError}
            </div>
          </div>
        )}
        {(layoutParam === "focused" || layoutParam === "classic"
          ? layoutParam
          : form.presentation_style) === "focused" ? (
          <FocusedFormRenderer {...rendererProps} />
        ) : (
          <ClassicFormRenderer {...rendererProps} />
        )}
      </FormThemeProvider>
    </div>
  );
}
