import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { formsKeys } from "../api/formsApi";
import type { FormRecord } from "../schema/types";

export type SyncStatus = "idle" | "dirty" | "saving" | "saved" | "error";

export interface UseFormAutoSaveSyncOptions {
  formId: string;
  serverForm: FormRecord | undefined;
  draft: FormRecord | null;
  setDraft: React.Dispatch<React.SetStateAction<FormRecord | null>>;
  onSaveRequest: (snapshot: FormRecord) => Promise<FormRecord>;
  debounceMs?: number;
}

export interface UseFormAutoSaveSyncReturn {
  status: SyncStatus;
  dirty: boolean;
  lastSavedAt: Date | null;
  errorMessage: string | null;
  hasUnpublishedChanges: boolean;
  remoteUpdateAvailable: boolean;
  markDirty: (nextDraft: FormRecord) => void;
  flushSave: () => Promise<boolean>;
  retrySave: () => Promise<boolean>;
  acceptRemoteUpdate: () => void;
  notifyPublished: (publishedForm: FormRecord) => void;
}

const BROADCAST_CHANNEL_NAME = "sp-forms-sync";
const DEFAULT_DEBOUNCE_MS = 1200;
const VISIBILITY_SYNC_THROTTLE_MS = 5000;
const UNPUBLISHED_GRACE_MS = 2000;

interface SyncBroadcastMessage {
  type: "saved" | "published";
  formId: string;
  updatedAt: string;
  tabId: string;
}

function createTabId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `tab_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function extractErrorMessage(err: unknown): string {
  if (err && typeof err === "object") {
    const record = err as {
      response?: { data?: { detail?: unknown } };
      message?: unknown;
    };
    const detail = record.response?.data?.detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail.trim();
    }
    if (typeof record.message === "string" && record.message.trim()) {
      return record.message.trim();
    }
  }
  return "Save failed";
}

function parseIsoTime(value: string | null | undefined): number {
  if (!value) return Number.NaN;
  return Date.parse(value);
}

function isStrictlyNewer(candidateIso: string | undefined, baselineIso: string | null): boolean {
  if (!candidateIso || !baselineIso) return false;
  const candidateMs = parseIsoTime(candidateIso);
  const baselineMs = parseIsoTime(baselineIso);
  if (Number.isFinite(candidateMs) && Number.isFinite(baselineMs)) {
    return candidateMs > baselineMs;
  }
  return candidateIso !== baselineIso && candidateIso > baselineIso;
}

function isSyncBroadcastMessage(data: unknown): data is SyncBroadcastMessage {
  if (!data || typeof data !== "object") return false;
  const msg = data as Partial<SyncBroadcastMessage>;
  return (
    (msg.type === "saved" || msg.type === "published") &&
    typeof msg.formId === "string" &&
    typeof msg.updatedAt === "string" &&
    typeof msg.tabId === "string"
  );
}

export function useFormAutoSaveSync({
  formId,
  serverForm,
  draft,
  setDraft,
  onSaveRequest,
  debounceMs = DEFAULT_DEBOUNCE_MS,
}: UseFormAutoSaveSyncOptions): UseFormAutoSaveSyncReturn {
  const queryClient = useQueryClient();

  const [status, setStatus] = useState<SyncStatus>("idle");
  const [hasUnsaved, setHasUnsaved] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [remoteUpdateAvailable, setRemoteUpdateAvailable] = useState(false);

  const editRevRef = useRef(0);
  const savedRevRef = useRef(0);
  const inFlightPromiseRef = useRef<Promise<boolean> | null>(null);
  const latestDraftRef = useRef<FormRecord | null>(draft);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabIdRef = useRef<string>(createTabId());
  const channelRef = useRef<BroadcastChannel | null>(null);
  const lastKnownServerUpdatedAtRef = useRef<string | null>(null);
  const lastVisibilitySyncRef = useRef(0);
  const mountedRef = useRef(true);
  const prevFormIdRef = useRef(formId);

  const formIdRef = useRef(formId);
  formIdRef.current = formId;

  const onSaveRequestRef = useRef(onSaveRequest);
  onSaveRequestRef.current = onSaveRequest;

  const serverFormRef = useRef(serverForm);
  serverFormRef.current = serverForm;

  const setDraftRef = useRef(setDraft);
  setDraftRef.current = setDraft;

  const dirty =
    status === "dirty" ||
    status === "saving" ||
    status === "error" ||
    hasUnsaved ||
    editRevRef.current > savedRevRef.current;

  // Keep latestDraftRef synchronized on passive updates when no local edits are pending
  useEffect(() => {
    if (draft && !hasUnsaved && editRevRef.current === savedRevRef.current) {
      latestDraftRef.current = draft;
    }
  }, [draft, hasUnsaved]);

  // Track mount status and clear pending debounce timer on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const clearDebounceTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Reset revision queue if formId changes without unmounting
  useEffect(() => {
    if (prevFormIdRef.current === formId) return;
    prevFormIdRef.current = formId;
    clearDebounceTimer();
    editRevRef.current = 0;
    savedRevRef.current = 0;
    inFlightPromiseRef.current = null;
    latestDraftRef.current = null;
    lastKnownServerUpdatedAtRef.current = null;
    setStatus("idle");
    setHasUnsaved(false);
    setErrorMessage(null);
    setRemoteUpdateAvailable(false);
    setLastSavedAt(null);
  }, [formId, clearDebounceTimer]);

  const postBroadcast = useCallback(
    (type: "saved" | "published", targetFormId: string, updatedAt: string) => {
      if (typeof BroadcastChannel === "undefined") return;
      const channel = channelRef.current;
      if (!channel) return;
      try {
        const message: SyncBroadcastMessage = {
          type,
          formId: targetFormId,
          updatedAt,
          tabId: tabIdRef.current,
        };
        channel.postMessage(message);
      } catch {
        // Ignore broadcast errors on closed channels
      }
    },
    []
  );

  const runSave = useCallback(async (): Promise<boolean> => {
    if (inFlightPromiseRef.current) {
      const ok = await inFlightPromiseRef.current;
      if (ok && editRevRef.current > savedRevRef.current) {
        return runSave();
      }
      return ok;
    }

    if (editRevRef.current <= savedRevRef.current || !latestDraftRef.current) {
      return true;
    }

    clearDebounceTimer();

    const saveTask = (async (): Promise<boolean> => {
      while (editRevRef.current > savedRevRef.current) {
        const snapshot = latestDraftRef.current;
        if (!snapshot) return true;

        const requestFormId = formIdRef.current;
        const savingRev = editRevRef.current;

        if (mountedRef.current) {
          setStatus("saving");
          setErrorMessage(null);
        }

        try {
          const updated = await onSaveRequestRef.current(snapshot);

          // Discard stale response if user navigated to another form mid-flight
          if (formIdRef.current !== requestFormId) {
            return true;
          }

          savedRevRef.current = Math.max(savedRevRef.current, savingRev);
          lastKnownServerUpdatedAtRef.current = updated.updated_at;
          postBroadcast("saved", requestFormId, updated.updated_at);

          if (editRevRef.current === savingRev) {
            latestDraftRef.current = updated;
            if (mountedRef.current) {
              setDraftRef.current(updated);
              setHasUnsaved(false);
              setStatus("saved");
              setErrorMessage(null);
              setLastSavedAt(new Date());
              setRemoteUpdateAvailable(false);
            }
            return true;
          }

          // Newer edits arrived while saving: preserve local draft and continue loop
          if (mountedRef.current) {
            setHasUnsaved(true);
          }
        } catch (err) {
          if (formIdRef.current !== requestFormId) {
            return false;
          }
          const message = extractErrorMessage(err);
          if (mountedRef.current) {
            setStatus("error");
            setErrorMessage(message);
            setHasUnsaved(true);
          }
          return false;
        }
      }

      return true;
    })();

    inFlightPromiseRef.current = saveTask;
    try {
      return await saveTask;
    } finally {
      if (inFlightPromiseRef.current === saveTask) {
        inFlightPromiseRef.current = null;
      }
    }
  }, [clearDebounceTimer, postBroadcast]);

  const scheduleAutoSave = useCallback(() => {
    clearDebounceTimer();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (editRevRef.current <= savedRevRef.current) return;
      void runSave();
    }, debounceMs);
  }, [clearDebounceTimer, debounceMs, runSave]);

  const markDirty = useCallback(
    (nextDraft: FormRecord) => {
      editRevRef.current += 1;
      latestDraftRef.current = nextDraft;
      setHasUnsaved(true);
      setStatus("dirty");
      setErrorMessage(null);
      scheduleAutoSave();
    },
    [scheduleAutoSave]
  );

  const flushSave = useCallback(async (): Promise<boolean> => {
    clearDebounceTimer();
    return runSave();
  }, [clearDebounceTimer, runSave]);

  const retrySave = useCallback(async (): Promise<boolean> => {
    return flushSave();
  }, [flushSave]);

  const acceptRemoteUpdate = useCallback(() => {
    const remote = serverFormRef.current;
    if (!remote) return;

    clearDebounceTimer();
    savedRevRef.current = editRevRef.current;
    lastKnownServerUpdatedAtRef.current = remote.updated_at;
    latestDraftRef.current = remote;

    setDraftRef.current(remote);
    setHasUnsaved(false);
    setRemoteUpdateAvailable(false);
    setErrorMessage(null);
    setStatus("saved");

    const parsed = parseIsoTime(remote.updated_at);
    setLastSavedAt(Number.isFinite(parsed) ? new Date(parsed) : new Date());
  }, [clearDebounceTimer]);

  const notifyPublished = useCallback(
    (publishedForm: FormRecord) => {
      lastKnownServerUpdatedAtRef.current = publishedForm.updated_at;
      latestDraftRef.current = publishedForm;
      savedRevRef.current = editRevRef.current;

      setDraftRef.current(publishedForm);
      setHasUnsaved(false);
      setErrorMessage(null);
      setRemoteUpdateAvailable(false);
      setStatus("saved");
      setLastSavedAt(new Date());

      postBroadcast("published", publishedForm.id, publishedForm.updated_at);
    },
    [postBroadcast]
  );

  // Detect newer server snapshots (silent sync when clean, non-destructive notice when dirty)
  useEffect(() => {
    if (!serverForm) return;

    if (lastKnownServerUpdatedAtRef.current === null) {
      lastKnownServerUpdatedAtRef.current = serverForm.updated_at;
      const parsed = parseIsoTime(serverForm.updated_at);
      if (Number.isFinite(parsed)) {
        setLastSavedAt((prev) => prev ?? new Date(parsed));
      }
      return;
    }

    if (!isStrictlyNewer(serverForm.updated_at, lastKnownServerUpdatedAtRef.current)) {
      return;
    }

    const busy =
      hasUnsaved ||
      editRevRef.current > savedRevRef.current ||
      inFlightPromiseRef.current !== null;

    if (busy) {
      setRemoteUpdateAvailable(true);
      return;
    }

    lastKnownServerUpdatedAtRef.current = serverForm.updated_at;
    latestDraftRef.current = serverForm;
    setDraftRef.current(serverForm);

    const parsed = parseIsoTime(serverForm.updated_at);
    if (Number.isFinite(parsed)) {
      setLastSavedAt(new Date(parsed));
    }
    setRemoteUpdateAvailable(false);
  }, [serverForm, hasUnsaved]);

  // Global Cmd/Ctrl + S shortcut
  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void flushSave();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [flushSave]);

  // Warn before unloading tab while edits are unsaved
  useEffect(() => {
    if (!dirty || typeof window === "undefined") return;

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [dirty]);

  // Cross-tab BroadcastChannel sync
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;

    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channelRef.current = channel;
    } catch {
      return;
    }

    const handleMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!isSyncBroadcastMessage(data)) return;
      if (data.formId !== formId || data.tabId === tabIdRef.current) return;
      void queryClient.invalidateQueries({ queryKey: formsKeys.detail(formId) });
    };

    channel.addEventListener("message", handleMessage);
    return () => {
      channel?.removeEventListener("message", handleMessage);
      channel?.close();
      if (channelRef.current === channel) {
        channelRef.current = null;
      }
    };
  }, [formId, queryClient]);

  // Focus & visibilitychange auto-sync (throttled to at most once every 5s)
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const triggerSync = () => {
      const now = Date.now();
      if (now - lastVisibilitySyncRef.current < VISIBILITY_SYNC_THROTTLE_MS) {
        return;
      }
      lastVisibilitySyncRef.current = now;
      void queryClient.invalidateQueries({ queryKey: formsKeys.detail(formId) });
    };

    const handleFocus = () => {
      triggerSync();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        triggerSync();
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [formId, queryClient]);

  const hasUnpublishedChanges = useMemo(() => {
    if (!draft?.published_version_id) return false;
    if (dirty) return true;
    const updatedMs = parseIsoTime(draft.updated_at);
    const publishedMs = parseIsoTime(draft.published_at);
    if (!Number.isFinite(updatedMs) || !Number.isFinite(publishedMs)) return false;
    return updatedMs > publishedMs + UNPUBLISHED_GRACE_MS;
  }, [draft?.published_version_id, draft?.updated_at, draft?.published_at, dirty]);

  return {
    status,
    dirty,
    lastSavedAt,
    errorMessage,
    hasUnpublishedChanges,
    remoteUpdateAvailable,
    markDirty,
    flushSave,
    retrySave,
    acceptRemoteUpdate,
    notifyPublished,
  };
}
