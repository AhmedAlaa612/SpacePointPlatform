import { useState } from "react";
import { AttachmentLabelPicker } from "@/components/dev/AttachmentLabelPicker";

export function AttachmentLabelControl({
  value,
  editable,
  disabled = false,
  onSave,
}: {
  value: string | null;
  editable: boolean;
  disabled?: boolean;
  onSave: (value: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");

  if (!editable && !value) return null;

  if (!editing) {
    return (
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {value && (
          <span className="inline-flex w-fit rounded-[10px] border-[3px] border-primary px-2 py-0.5 text-[10px] font-semibold text-primary">
            {value}
          </span>
        )}
        {editable && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setDraft(value ?? "");
              setEditing(true);
            }}
            className="text-[11px] text-muted-foreground underline-offset-2 hover:text-primary hover:underline disabled:opacity-50"
          >
            {value ? "Edit label" : "Add label"}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="mt-2 flex flex-col items-start gap-2">
      <AttachmentLabelPicker value={draft} onChange={setDraft} disabled={disabled} />
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            onSave(draft.trim() || null);
            setEditing(false);
          }}
          className="h-7 rounded-[8px] bg-primary px-2.5 text-[11px] font-semibold text-primary-foreground disabled:opacity-50"
        >
          Save label
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setDraft(value ?? "");
            setEditing(false);
          }}
          className="h-7 rounded-[8px] border border-border px-2.5 text-[11px] font-medium text-muted-foreground disabled:opacity-50"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
