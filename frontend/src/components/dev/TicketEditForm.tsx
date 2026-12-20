import { useState } from "react";
import type { DevTicketDetail, DevTicketUpdatePayload } from "@/types/devTickets";

export function TicketEditForm({
  ticket,
  pending,
  onSave,
  onCancel,
}: {
  ticket: DevTicketDetail;
  pending: boolean;
  onSave: (payload: DevTicketUpdatePayload) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(ticket.title);
  const [description, setDescription] = useState(ticket.description);
  const [neededByDate, setNeededByDate] = useState(ticket.needed_by_date ?? "");

  return (
    <form
      className="flex flex-col gap-3 border-t border-border pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({
          title: title.trim(),
          description: description.trim(),
          needed_by_date: neededByDate || null,
        });
      }}
    >
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        Edit ticket
      </h3>
      <label className="flex flex-col gap-1 text-xs font-medium text-foreground">
        Title
        <input
          required
          minLength={3}
          maxLength={200}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className="h-10 rounded-[10px] border border-border bg-background px-3 text-sm outline-none focus:border-primary"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-foreground">
        Description
        <textarea
          required
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={5}
          className="rounded-[10px] border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-foreground">
        Needed by
        <input
          type="date"
          value={neededByDate}
          onChange={(event) => setNeededByDate(event.target.value)}
          className="h-10 rounded-[10px] border border-border bg-background px-3 text-sm outline-none focus:border-primary"
        />
      </label>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          className="h-9 rounded-[10px] border border-border px-3 text-xs font-medium text-foreground disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={pending || title.trim().length < 3 || !description.trim()}
          className="h-9 rounded-[10px] bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50"
        >
          {pending ? "Saving..." : "Save changes"}
        </button>
      </div>
    </form>
  );
}
