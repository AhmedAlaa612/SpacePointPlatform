import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Plus, Trash2 } from "lucide-react";
import {
  createBdInvitationApi,
  deleteBdInvitationApi,
  listBdInvitationsApi,
  updateBdInvitationApi,
  type BdInvitationCode,
} from "@/api/sales";
import { EmptyState, Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { SalesBadge } from "./common";

export function TeamInvitationsTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const [code, setCode] = useState("");
  const [maxUses, setMaxUses] = useState(20);

  const { data: invitations, isLoading } = useQuery({
    queryKey: ["sales", "admin", "invitations"],
    queryFn: listBdInvitationsApi,
  });

  const createMut = useMutation({
    mutationFn: () => createBdInvitationApi({ code, max_uses: maxUses }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sales", "admin", "invitations"] });
      toast.success("Invitation code created");
      setCode("");
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || "Failed to create invitation code");
    },
  });

  const updateMut = useMutation({
    mutationFn: (params: { id: string; is_active?: boolean; max_uses?: number }) =>
      updateBdInvitationApi(params.id, {
        is_active: params.is_active,
        max_uses: params.max_uses,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sales", "admin", "invitations"] });
      toast.success("Invitation updated");
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteBdInvitationApi(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sales", "admin", "invitations"] });
      toast.success("Invitation deleted");
    },
  });

  if (isLoading) return <Spinner />;

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-[10px] border border-border bg-card p-5 flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h3 className="text-sm font-semibold">Create BD Partner Invite Code</h3>
          <p className="text-xs text-muted-foreground">
            Generate access or batch codes for Business Development Partner applications at{" "}
            <code className="text-foreground">/apply/bd-partner</code>.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            className="input flex-1"
            placeholder="Invitation code (e.g. BD-FALL-2026)"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <input
            className="input w-full sm:w-32 tabular-nums"
            type="number"
            min={1}
            placeholder="Max uses"
            value={maxUses}
            onChange={(e) => setMaxUses(Math.max(1, Number(e.target.value) || 1))}
          />
          <button
            type="button"
            onClick={() => createMut.mutate()}
            disabled={!code.trim() || createMut.isPending}
            className="h-10 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Plus size={14} />
            <span>Create</span>
          </button>
        </div>
      </div>

      {(invitations ?? []).length === 0 ? (
        <EmptyState title="No BD invitation codes yet" />
      ) : (
        <div className="flex flex-col gap-2.5">
          {invitations!.map((inv) => (
            <InvitationRow
              key={inv.id}
              invitation={inv}
              onToggleActive={() =>
                updateMut.mutate({ id: inv.id, is_active: !inv.is_active })
              }
              onUpdateLimit={(limit) =>
                updateMut.mutate({ id: inv.id, max_uses: limit })
              }
              onDelete={() => deleteMut.mutate(inv.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function InvitationRow({
  invitation,
  onToggleActive,
  onUpdateLimit,
  onDelete,
}: {
  invitation: BdInvitationCode;
  onToggleActive: () => void;
  onUpdateLimit: (limit: number) => void;
  onDelete: () => void;
}) {
  const toast = useToast();
  const [limit, setLimit] = useState(invitation.max_uses);
  const [copied, setCopied] = useState(false);

  const copyApplyLink = async () => {
    const url = `${window.location.origin}/apply/bd-partner/${encodeURIComponent(invitation.code)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Copied apply link");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy link");
    }
  };

  return (
    <div className="rounded-[10px] border border-border bg-card px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="text-sm font-mono font-bold text-foreground">
          {invitation.code}
        </span>
        <SalesBadge tone={invitation.is_active ? "green" : "neutral"}>
          {invitation.is_active ? "Active" : "Inactive"}
        </SalesBadge>
        <span className="text-xs text-muted-foreground tabular-nums">
          {invitation.used_count} / {invitation.max_uses} used
        </span>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={copyApplyLink}
          className="h-8 px-2.5 rounded-[10px] border border-border bg-transparent hover:border-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          {copied ? <Check size={12} className="text-green-600" /> : <Copy size={12} />}
          <span>Copy Link</span>
        </button>

        <div className="flex items-center gap-1.5">
          <input
            type="number"
            min={1}
            value={limit}
            onChange={(e) => setLimit(Math.max(1, Number(e.target.value) || 1))}
            className="input w-20 h-8 text-xs tabular-nums"
          />
          {limit !== invitation.max_uses && (
            <button
              type="button"
              onClick={() => onUpdateLimit(limit)}
              className="h-8 px-2.5 rounded-[10px] border border-border bg-transparent hover:border-primary text-xs font-semibold cursor-pointer"
            >
              Save
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleActive}
          className="h-8 px-2.5 rounded-[10px] border border-border bg-transparent hover:border-primary text-xs font-semibold cursor-pointer"
        >
          {invitation.is_active ? "Disable" : "Enable"}
        </button>

        <button
          type="button"
          onClick={onDelete}
          aria-label="Delete invitation code"
          className="h-8 w-8 rounded-[10px] border border-border bg-transparent hover:border-rose-500/60 hover:text-rose-500 inline-flex items-center justify-center cursor-pointer"
        >
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  );
}
