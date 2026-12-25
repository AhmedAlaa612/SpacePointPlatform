import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import {
  deleteDevStickyNoteApi,
  getDevStickyNotesApi,
  updateDevStickyNoteApi,
} from "@/api/devTickets";
import type { DevStickyNote, StickyNoteColor } from "@/types/devTickets";
import { ticketErrorDetail } from "@/components/dev/ticketUtils";

export const STICKY_NOTE_COLORS: Record<
  StickyNoteColor,
  { label: string; bg: string; ink: string; clip: string }
> = {
  lime: { label: "Lime", bg: "#DCFF3F", ink: "#202411", clip: "#26291A" },
  green: { label: "Light green", bg: "#C8F5C8", ink: "#17301A", clip: "#223624" },
  red: { label: "Very light red", bg: "#FFDAD8", ink: "#3A1718", clip: "#3D2223" },
  blue: { label: "Light blue", bg: "#CBEBFF", ink: "#122638", clip: "#1F3040" },
};

export const STICKY_COLOR_ORDER: StickyNoteColor[] = ["lime", "green", "red", "blue"];

const NOTE_TILTS = [-2.2, 1.8, -1.4, 2.3, -1.9, 1.5];

function PaperclipMark({ color }: { color: string }) {
  return (
    <svg
      viewBox="0 0 28 52"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="pointer-events-none h-10 w-5 select-none drop-shadow-sm"
      aria-hidden="true"
    >
      <path
        d="M21.5 11.5V35.5C21.5 41.0228 17.0228 45.5 11.5 45.5C5.97715 45.5 1.5 41.0228 1.5 35.5V9.5C1.5 5.08172 5.08172 1.5 9.5 1.5C13.9183 1.5 17.5 5.08172 17.5 9.5V34.5C17.5 37.8137 14.8137 40.5 11.5 40.5C8.18629 40.5 5.5 37.8137 5.5 34.5V12.5"
        stroke={color}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function StickyNoteCard({
  note,
  index,
  autoFocus,
  onFocused,
  onPatch,
  onDelete,
  deleting,
}: {
  note: DevStickyNote;
  index: number;
  autoFocus: boolean;
  onFocused: () => void;
  onPatch: (id: string, payload: { body?: string; color?: StickyNoteColor }) => void;
  onDelete: (id: string) => void;
  deleting: boolean;
}) {
  const [draft, setDraft] = useState(note.body);
  const draftRef = useRef(draft);
  const focusedRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  draftRef.current = draft;

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(note.body);
    }
  }, [note.body]);

  useEffect(() => {
    if (autoFocus) {
      textareaRef.current?.focus();
      onFocused();
    }
  }, [autoFocus, onFocused]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const commitIfDirty = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (draftRef.current !== note.body) {
      onPatch(note.id, { body: draftRef.current });
    }
  };

  const handleChange = (value: string) => {
    setDraft(value);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      onPatch(note.id, { body: value });
    }, 450);
  };

  const palette = STICKY_NOTE_COLORS[note.color] ?? STICKY_NOTE_COLORS.lime;
  const tilt = NOTE_TILTS[index % NOTE_TILTS.length];

  return (
    <div
      className="group relative flex min-h-[126px] w-[176px] shrink-0 flex-col justify-between rounded-[2px] px-3.5 pb-2.5 pt-6 transition-transform duration-150 focus-within:z-20 focus-within:!rotate-0 focus-within:-translate-y-0.5 hover:z-20 hover:!rotate-0 hover:-translate-y-0.5"
      style={{
        backgroundColor: palette.bg,
        color: palette.ink,
        transform: `rotate(${tilt}deg)`,
        boxShadow: "0 6px 14px rgba(0, 0, 0, 0.22), 0 1px 3px rgba(0, 0, 0, 0.14)",
      }}
    >
      <div className="pointer-events-none absolute -top-6 right-5">
        <PaperclipMark color={palette.clip} />
      </div>

      <textarea
        ref={textareaRef}
        rows={4}
        maxLength={500}
        value={draft}
        aria-label="Sticky note text"
        placeholder="Write a note..."
        onFocus={() => {
          focusedRef.current = true;
        }}
        onBlur={() => {
          focusedRef.current = false;
          commitIfDirty();
        }}
        onChange={(e) => handleChange(e.target.value)}
        className="sp-sticky-note-textarea"
        style={{
          color: palette.ink,
          fontFamily: '"Caveat", cursive',
          fontWeight: 600,
          fontStyle: "normal",
          fontSize: "26px",
          lineHeight: 1.08,
          letterSpacing: "0.01em",
          background: "transparent",
          border: 0,
          outline: "none",
          resize: "none",
          padding: 0,
        }}
      />

      <div
        className="mt-1.5 flex items-center justify-between gap-2 border-t pt-1.5 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
        style={{ borderColor: "rgba(0, 0, 0, 0.15)" }}
      >
        <div className="flex items-center gap-1">
          {STICKY_COLOR_ORDER.map((colorKey) => {
            const swatch = STICKY_NOTE_COLORS[colorKey];
            const active = colorKey === note.color;
            return (
              <button
                key={colorKey}
                type="button"
                aria-label={`Change note color to ${swatch.label}`}
                title={swatch.label}
                onClick={() => {
                  if (colorKey !== note.color) {
                    onPatch(note.id, { color: colorKey });
                  }
                }}
                className="transition-transform"
                style={{
                  width: "14px",
                  height: "14px",
                  minWidth: "14px",
                  minHeight: "14px",
                  padding: 0,
                  borderRadius: "9999px",
                  backgroundColor: swatch.bg,
                  border: active ? "2px solid rgba(0, 0, 0, 0.65)" : "1px solid rgba(0, 0, 0, 0.25)",
                  transform: active ? "scale(1.1)" : "scale(1)",
                  opacity: active ? 1 : 0.85,
                }}
              />
            );
          })}
        </div>
        <button
          type="button"
          disabled={deleting}
          aria-label="Remove sticky note"
          title="Remove note"
          onClick={() => onDelete(note.id)}
          className="text-xs font-bold leading-none opacity-65 transition-opacity hover:opacity-100 disabled:opacity-30"
          style={{
            color: palette.ink,
            background: "transparent",
            border: 0,
            padding: "0 4px",
            minWidth: 0,
            minHeight: 0,
          }}
        >
          <X size={13} />
        </button>
      </div>
    </div>
  );
}

/**
 * Shared paperclipped sticky notes clipped beneath the Dev Backlog SubNavTabs divider.
 * Persisted in Postgres via `/dev-tickets/sticky-notes` (accessible to developer & admin).
 */
export function DevStickyNotesStrip({
  focusNoteId,
  onFocusedNote,
}: {
  focusNoteId: string | null;
  onFocusedNote: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();

  const { data: notes = [] } = useQuery({
    queryKey: ["dev-tickets", "sticky-notes"],
    queryFn: getDevStickyNotesApi,
    staleTime: 30_000,
  });

  const patchMut = useMutation({
    mutationFn: (vars: {
      id: string;
      payload: { body?: string; color?: StickyNoteColor };
    }) => updateDevStickyNoteApi(vars.id, vars.payload),
    onSuccess: (updated) => {
      qc.setQueryData<DevStickyNote[]>(["dev-tickets", "sticky-notes"], (prev = []) =>
        prev.map((n) => (n.id === updated.id ? updated : n)),
      );
    },
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not save sticky note")),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteDevStickyNoteApi(id),
    onSuccess: (_data, id) => {
      qc.setQueryData<DevStickyNote[]>(["dev-tickets", "sticky-notes"], (prev = []) =>
        prev.filter((n) => n.id !== id),
      );
    },
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not remove sticky note")),
  });

  if (notes.length === 0) return null;

  return (
    <div className="flex flex-wrap items-start gap-4 px-1 pb-2 pt-4">
      {notes.map((note, idx) => (
        <StickyNoteCard
          key={note.id}
          note={note}
          index={idx}
          autoFocus={focusNoteId === note.id}
          onFocused={onFocusedNote}
          onPatch={(id, payload) => patchMut.mutate({ id, payload })}
          onDelete={(id) => deleteMut.mutate(id)}
          deleting={deleteMut.isPending}
        />
      ))}
    </div>
  );
}
