import { useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import {
  createCommissionFromReceiptApi,
  listAdminAssignmentsPagedApi,
  listAdminCommissionsPagedApi,
  listSalesReceiptsApi,
  updateAdminCommissionApi,
} from "@/api/sales";
import { PaginationBar } from "@/components/ui/PaginationBar";
import { EmptyState, Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { DEFAULT_PAGE_SIZE } from "@/types/pagination";
import { getErrorMessage } from "@/lib/utils";
import { formatAed, formatShortDate, SalesBadge } from "./common";

export function TeamCommissionsTab() {
  const toast = useToast();
  const qc = useQueryClient();

  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [asgId, setAsgId] = useState("");
  const [receiptId, setReceiptId] = useState("");
  const [notes, setNotes] = useState("");

  const listQuery = useQuery({
    queryKey: ["sales", "admin", "commissions", statusFilter, page, pageSize],
    queryFn: () =>
      listAdminCommissionsPagedApi({
        status: statusFilter === "all" ? undefined : statusFilter,
        page,
        page_size: pageSize,
      }),
    placeholderData: keepPreviousData,
  });

  const receiptsQuery = useQuery({
    queryKey: ["sales", "admin", "receipts"],
    queryFn: listSalesReceiptsApi,
    enabled: showReceiptModal,
  });

  const assignmentsQuery = useQuery({
    queryKey: ["sales", "admin", "assignments", "for-receipt"],
    queryFn: () => listAdminAssignmentsPagedApi({ page: 1, page_size: 100 }),
    enabled: showReceiptModal,
  });

  const updateMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "approved" | "paid" | "voided" }) =>
      updateAdminCommissionApi(id, { status }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["sales"] });
      toast.success("Commission updated");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const createFromReceiptMut = useMutation({
    mutationFn: () =>
      createCommissionFromReceiptApi({
        assignment_id: asgId,
        commercial_document_id: receiptId,
        notes: notes || undefined,
      }),
    onSuccess: async () => {
      setShowReceiptModal(false);
      setAsgId("");
      setReceiptId("");
      setNotes("");
      await qc.invalidateQueries({ queryKey: ["sales"] });
      toast.success("Commission created from receipt");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="inline-flex rounded-[10px] border border-border bg-card p-1 gap-1">
          {(["all", "pending_approval", "approved", "paid"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setStatusFilter(st);
                setPage(1);
              }}
              className={`h-8 px-3 rounded-[10px] text-xs font-semibold cursor-pointer ${
                statusFilter === st ? "bg-secondary text-foreground" : "text-muted-foreground"
              }`}
            >
              {st === "all" ? "All" : st.replace("_", " ")}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowReceiptModal(true)}
          className="h-9 px-4 inline-flex items-center gap-1.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
        >
          <Plus size={14} />
          <span>Record from Receipt</span>
        </button>
      </div>

      {listQuery.isLoading ? (
        <Spinner />
      ) : (listQuery.data?.items.length ?? 0) === 0 ? (
        <div className="rounded-[10px] border border-border bg-card">
          <EmptyState title="No commissions recorded yet" />
        </div>
      ) : (
        <>
          <div className="rounded-[10px] border border-border bg-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-secondary border-b border-border text-xs uppercase text-muted-foreground">
                  <th className="text-left px-4 py-3 font-bold">Partner</th>
                  <th className="text-left px-4 py-3 font-bold">Deal</th>
                  <th className="text-left px-4 py-3 font-bold">Receipt Ref</th>
                  <th className="text-left px-4 py-3 font-bold">Collected (ex. VAT)</th>
                  <th className="text-left px-4 py-3 font-bold">Rate</th>
                  <th className="text-left px-4 py-3 font-bold">Commission</th>
                  <th className="text-left px-4 py-3 font-bold">Status</th>
                  <th className="text-left px-4 py-3 font-bold">Action</th>
                </tr>
              </thead>
              <tbody>
                {listQuery.data!.items.map((c) => (
                  <tr key={c.id} className="border-b border-border last:border-b-0">
                    <td className="px-4 py-3.5 font-semibold">{c.partner_name}</td>
                    <td className="px-4 py-3.5">{c.org_name}</td>
                    <td className="px-4 py-3.5 tabular-nums">{c.receipt_number}</td>
                    <td className="px-4 py-3.5 tabular-nums">
                      {formatAed(c.eligible_collected_aed)}
                    </td>
                    <td className="px-4 py-3.5 tabular-nums">{c.rate_pct}%</td>
                    <td className="px-4 py-3.5 font-bold tabular-nums">
                      {formatAed(c.commission_aed)}
                    </td>
                    <td className="px-4 py-3.5">
                      <SalesBadge
                        tone={
                          c.status === "paid"
                            ? "green"
                            : c.status === "approved"
                              ? "purple"
                              : c.status === "voided"
                                ? "rose"
                                : "neutral"
                        }
                      >
                        {c.status.replace("_", " ")}
                      </SalesBadge>
                    </td>
                    <td className="px-4 py-3.5">
                      {c.status === "pending_approval" ? (
                        <button
                          type="button"
                          disabled={updateMut.isPending}
                          onClick={() => updateMut.mutate({ id: c.id, status: "approved" })}
                          className="h-8 px-3 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                        >
                          Approve
                        </button>
                      ) : c.status === "approved" ? (
                        <button
                          type="button"
                          disabled={updateMut.isPending}
                          onClick={() => updateMut.mutate({ id: c.id, status: "paid" })}
                          className="h-8 px-3 rounded-[10px] border border-green-300 dark:border-green-800 bg-green-100 dark:bg-green-950/50 text-green-800 dark:text-green-400 text-xs font-semibold cursor-pointer"
                        >
                          Mark Paid
                        </button>
                      ) : (
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {c.paid_at ? `Paid ${formatShortDate(c.paid_at)}` : "—"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={page}
            pageSize={pageSize}
            total={listQuery.data!.total}
            totalPages={listQuery.data!.total_pages}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            isFetching={listQuery.isFetching}
          />
        </>
      )}

      {showReceiptModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setShowReceiptModal(false)}
        >
          <div
            className="w-full max-w-md rounded-[10px] border border-border bg-card p-6 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Record Commission from Receipt</h3>
              <button
                type="button"
                onClick={() => setShowReceiptModal(false)}
                className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] border border-border cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                createFromReceiptMut.mutate();
              }}
              className="flex flex-col gap-3"
            >
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Partner Assignment</span>
                <select
                  required
                  value={asgId}
                  onChange={(e) => setAsgId(e.target.value)}
                  className="h-10 px-3 rounded-[10px] border border-border bg-background text-foreground"
                >
                  <option value="">Select assignment</option>
                  {(assignmentsQuery.data?.items || []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.display_org_name} ({a.partner_name} / {a.commission_rate_pct}%)
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Collected Receipt</span>
                <select
                  required
                  value={receiptId}
                  onChange={(e) => setReceiptId(e.target.value)}
                  className="h-10 px-3 rounded-[10px] border border-border bg-background text-foreground"
                >
                  <option value="">Select receipt</option>
                  {(receiptsQuery.data || []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.doc_number} — {r.client_organization_name || r.client_name} (AED {r.subtotal_aed})
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Notes</span>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="p-2.5 rounded-[10px] border border-border bg-background text-foreground"
                />
              </label>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowReceiptModal(false)}
                  className="h-9 px-4 rounded-[10px] border border-border bg-card text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createFromReceiptMut.isPending}
                  className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                >
                  Create Commission
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
