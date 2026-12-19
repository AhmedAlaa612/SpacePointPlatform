import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Building2, Clock, Columns3, List, Shield } from "lucide-react";
import {
  listAdminAssignmentsPagedApi,
  type AssignmentRow,
  type SalesFullConfig,
} from "@/api/sales";
import { PaginationBar } from "@/components/ui/PaginationBar";
import { EmptyState, Spinner } from "@/components/ui/primitives";
import { AssignmentDetailDrawer } from "./AssignmentDetailDrawer";
import { formatAed, outcomeTone, SalesBadge } from "./common";

export function TeamAssignmentsTab({ config }: { config: SalesFullConfig }) {
  const [viewMode, setViewMode] = useState<"board" | "table">("board");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ["sales", "admin", "assignments", page, pageSize],
    queryFn: () => listAdminAssignmentsPagedApi({ page, page_size: pageSize }),
    placeholderData: keepPreviousData,
  });

  const rows = listQuery.data?.items ?? [];
  const reqs = rows.filter((a) => a.status === "requested");
  const ongoing = rows.filter((a) => a.status === "ongoing");
  const closed = rows.filter((a) => a.status === "closed");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="inline-flex rounded-[10px] border border-border bg-card p-1 gap-1">
          <button
            type="button"
            onClick={() => setViewMode("board")}
            className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-[10px] text-xs font-semibold cursor-pointer ${
              viewMode === "board" ? "bg-secondary text-foreground" : "text-muted-foreground"
            }`}
          >
            <Columns3 size={14} />
            <span>Board</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("table")}
            className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-[10px] text-xs font-semibold cursor-pointer ${
              viewMode === "table" ? "bg-secondary text-foreground" : "text-muted-foreground"
            }`}
          >
            <List size={14} />
            <span>Table</span>
          </button>
        </div>

        <div className="flex items-center flex-wrap gap-4 text-xs text-muted-foreground tabular-nums">
          <span className="inline-flex items-center gap-1">
            <Clock size={13} />
            <span>Outreach SLA {config.time_limits.first_outreach_days}d</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock size={13} />
            <span>Update SLA {config.time_limits.update_interval_days}d</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <Shield size={13} />
            <span>Protection {config.time_limits.initial_protection_days}d</span>
          </span>
        </div>
      </div>

      {listQuery.isLoading ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <div className="rounded-[10px] border border-border bg-card">
          <EmptyState title="No partner assignments yet" />
        </div>
      ) : viewMode === "table" ? (
        <>
          <div className="rounded-[10px] border border-border bg-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-secondary border-b border-border text-xs uppercase text-muted-foreground">
                  <th className="text-left px-4 py-3 font-bold">Lead</th>
                  <th className="text-left px-4 py-3 font-bold">Assignee</th>
                  <th className="text-left px-4 py-3 font-bold">Status</th>
                  <th className="text-left px-4 py-3 font-bold">Track</th>
                  <th className="text-left px-4 py-3 font-bold">Stage</th>
                  <th className="text-left px-4 py-3 font-bold">Limit to Close</th>
                  <th className="text-left px-4 py-3 font-bold">State</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr
                    key={a.id}
                    onClick={() => setSelectedId(a.id)}
                    className="border-b border-border last:border-b-0 hover:bg-secondary/60 cursor-pointer"
                  >
                    <td className="px-4 py-3.5 font-semibold">{a.display_org_name}</td>
                    <td className="px-4 py-3.5">{a.partner_name}</td>
                    <td className="px-4 py-3.5">
                      <SalesBadge tone={a.status === "ongoing" ? "purple" : "neutral"}>
                        {a.status}
                      </SalesBadge>
                    </td>
                    <td className="px-4 py-3.5">{a.track_label}</td>
                    <td className="px-4 py-3.5">{a.stage_label}</td>
                    <td className="px-4 py-3.5 tabular-nums">
                      {a.status === "ongoing" && a.days_remaining != null ? `${a.days_remaining}d` : "—"}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap gap-1.5">
                        {a.status === "ongoing" ? (
                          a.sla_badges.map((b, i) => (
                            <SalesBadge key={i} tone={b.tone}>
                              {b.label}
                            </SalesBadge>
                          ))
                        ) : (
                          <SalesBadge tone={outcomeTone(a.close_outcome)}>
                            {a.close_outcome || a.status}
                          </SalesBadge>
                        )}
                      </div>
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
            pageSizeOptions={[20, 50, 100]}
            isFetching={listQuery.isFetching}
          />
        </>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {[
            {
              id: "requests",
              title: "Requests",
              items: reqs,
              empty: "No pending requests",
            },
            {
              id: "ongoing",
              title: "Ongoing",
              items: ongoing,
              empty: "No ongoing assignments",
            },
            {
              id: "closed",
              title: "Closed",
              items: closed,
              empty: "No closed assignments",
            },
          ].map((col) => (
            <div
              key={col.id}
              className="rounded-[10px] border border-border bg-card/60 p-3 flex flex-col gap-3 min-h-[320px]"
            >
              <div className="flex items-center justify-between px-1 pb-2 border-b border-border">
                <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                  {col.title}
                </h3>
                <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-[11px] font-bold text-muted-foreground tabular-nums">
                  {col.items.length}
                </span>
              </div>

              {col.items.length === 0 ? (
                <div className="flex-1 flex items-center justify-center py-10 text-xs text-muted-foreground">
                  {col.empty}
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {col.items.map((a: AssignmentRow) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setSelectedId(a.id)}
                      className="w-full text-left rounded-[10px] border border-border bg-transparent hover:border-primary p-3.5 flex flex-col gap-2.5 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span className="font-mono text-xs font-bold text-foreground">
                          {a.track_label} ({a.commission_rate_pct}%)
                        </span>
                        <span className="font-bold text-xs text-foreground tabular-nums">
                          {formatAed(a.estimated_value_aed)}
                        </span>
                      </div>

                      <div className="space-y-0.5 w-full">
                        <div className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                          <Building2 size={12} className="text-primary shrink-0" />
                          <span>{a.display_org_name}</span>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {a.partner_name}
                          {a.country ? ` — ${a.country}` : ""}
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs pt-1 border-t border-border text-muted-foreground w-full">
                        <span>{a.stage_label}</span>
                        {a.status === "ongoing" && a.days_remaining != null && (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock size={11} /> {a.days_remaining}d left
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] w-full">
                        {a.status === "requested" && (
                          <SalesBadge tone="purple">
                            {a.intake_source === "curated_pool"
                              ? "Pool Request"
                              : "Self-Submitted"}
                          </SalesBadge>
                        )}
                        {a.status === "ongoing" &&
                          a.sla_badges.map((b, i) => (
                            <SalesBadge key={i} tone={b.tone}>
                              {b.label}
                            </SalesBadge>
                          ))}
                        {a.status === "closed" && (
                          <SalesBadge tone={outcomeTone(a.close_outcome)}>
                            {a.close_outcome || "closed"}
                          </SalesBadge>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {selectedId && (
        <AssignmentDetailDrawer
          assignmentId={selectedId}
          mode="admin"
          stages={config.stages}
          offerings={config.offerings}
          shopProducts={config.shop_products}
          rules={config.rules}
          timeLimits={config.time_limits}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}
