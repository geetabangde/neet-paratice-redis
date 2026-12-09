"use client";

import { History } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/common/page-header";
import { ListCard } from "@/components/common/list-card";
import { Avatar } from "@/components/ui/avatar";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/form-controls";
import { Pagination } from "@/components/ui/pagination";
import { SearchInput } from "@/components/ui/search-input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { ACTIVITY_ACTIONS, ACTIVITY_ENTITIES, fetchActivityPage, type ActivityAction, type ActivityItem, type ActivityListParams, type ActivityPage } from "@/lib/activity-api";

const PAGE_SIZE = 20;

const ACTION_TONE: Record<ActivityAction, BadgeTone> = {
  created: "green",
  updated: "blue",
  deleted: "red",
  published: "indigo",
  unpublished: "amber",
  reordered: "slate",
  imported: "violet",
};

const entityLabel = (entity: string) => ACTIVITY_ENTITIES.find((e) => e.value === entity)?.label ?? entity;
const actionLabel = (action: string) => ACTIVITY_ACTIONS.find((a) => a.value === action)?.label ?? action;

// "9 Dec 2026, 6:42 PM" in the time of whoever is looking
const whenFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

// The log of what the admins changed: who did what to what, and when. Newest first. Search, filters and pages run on the server.
export function ActivityView() {
  const [query, setQuery] = useState("");
  const [entity, setEntity] = useState("all");
  const [action, setAction] = useState("all");
  const [adminId, setAdminId] = useState("all");
  const [page, setPage] = useState(1);

  const searchWords = useDebouncedValue(query.trim(), 300);
  const [reloadKey, setReloadKey] = useState(0);
  const params = useMemo<ActivityListParams>(
    () => ({ page, pageSize: PAGE_SIZE, search: searchWords, entity, action, adminId }),
    [page, searchWords, entity, action, adminId],
  );
  // Names the request that was made: the answer is kept with it, so "loading" is "the answer is for another request"
  const requestKey = `${reloadKey}|${JSON.stringify(params)}`;
  // The newest page that arrived stays on screen (dimmed) while the next one loads
  const [loaded, setLoaded] = useState<{ key: string; failed: boolean; data: ActivityPage | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchActivityPage(params).then((result) => {
      if (cancelled) return;
      setLoaded((previous) => ({ key: requestKey, failed: !result.ok, data: result.ok ? result.data : (previous?.data ?? null) }));
    });
    return () => {
      cancelled = true;
    };
  }, [params, requestKey]);

  const data = loaded?.data ?? null;
  const loading = loaded?.key !== requestKey;
  const failed = loaded?.key === requestKey && loaded.failed;
  const total = data?.total ?? 0;
  const shownPage = data?.page ?? page;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtered = Boolean(searchWords) || entity !== "all" || action !== "all" || adminId !== "all";

  const clearFilters = () => {
    setQuery("");
    setEntity("all");
    setAction("all");
    setAdminId("all");
    setPage(1);
  };

  const columns: Column<ActivityItem>[] = [
    {
      key: "when",
      header: "When",
      cell: (item) => <span className="whitespace-nowrap text-slate-700">{whenFormat.format(new Date(item.at))}</span>,
    },
    {
      key: "who",
      header: "Who",
      cell: (item) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <Avatar name={item.adminName} size="sm" />
          <span className="min-w-0">
            <span className="block truncate font-medium text-slate-900">{item.adminName}</span>
            <span className="block truncate text-xs text-slate-500">{item.adminEmail}</span>
          </span>
        </span>
      ),
    },
    {
      key: "what",
      header: "What",
      primary: true,
      className: "max-w-sm",
      cell: (item) => (
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge tone={ACTION_TONE[item.action]}>{actionLabel(item.action)}</Badge>
          <span className="text-slate-500">{entityLabel(item.entity)}</span>
          {item.label ? <span className="min-w-0 truncate font-medium text-slate-900">{item.label}</span> : null}
        </span>
      ),
    },
    {
      key: "details",
      header: "Details",
      hideBelow: "lg",
      className: "max-w-xs",
      cell: (item) => <span className="block truncate text-xs text-slate-500">{item.details || "-"}</span>,
    },
  ];

  return (
    <>
      <PageHeader title="Activity log" description="Who changed what in the admin panel, newest first." />

      {failed ? (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          Could not load the activity log from the server.
          <Button size="sm" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>
            Try again
          </Button>
        </div>
      ) : null}

      <ListCard
        toolbar={
          <div className="grid w-full gap-3 sm:grid-cols-2 xl:grid-cols-[1.6fr_1fr_1fr_1fr]">
            <SearchInput
              value={query}
              onChange={(value) => {
                setQuery(value);
                setPage(1);
              }}
              placeholder="Search an admin, a name or the details"
              className="sm:col-span-2 xl:col-span-1"
            />
            <Select
              aria-label="Filter by kind of item"
              value={entity}
              onChange={(e) => {
                setEntity(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All kinds of items</option>
              {ACTIVITY_ENTITIES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter by action"
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All actions</option>
              {ACTIVITY_ACTIONS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter by admin"
              value={adminId}
              onChange={(e) => {
                setAdminId(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All admins</option>
              {(data?.admins ?? []).map((admin) => (
                <option key={admin.id ?? "removed"} value={admin.id === null ? "removed" : String(admin.id)}>
                  {admin.id === null ? "Removed admins" : admin.name}
                </option>
              ))}
            </Select>
          </div>
        }
        footer={
          <Pagination
            page={shownPage}
            pageCount={pageCount}
            onPageChange={setPage}
            from={total === 0 ? 0 : (shownPage - 1) * PAGE_SIZE + 1}
            to={Math.min(shownPage * PAGE_SIZE, total)}
            total={total}
            noun="entries"
          />
        }
      >
        {data === null && !failed ? (
          <p role="status" className="py-16 text-center text-sm text-slate-500">
            Loading the activity log…
          </p>
        ) : (
          <div aria-busy={loading} className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
            <DataTable
              caption="Activity log"
              columns={columns}
              rows={data?.items ?? []}
              getRowId={(item) => String(item.id)}
              empty={
                <EmptyState
                  icon={History}
                  title={filtered ? "No entries found" : "Nothing yet"}
                  description={filtered ? "No entry matches these filters." : "Every change an admin makes in the panel will be listed here."}
                  action={
                    filtered ? (
                      <Button variant="outline" onClick={clearFilters}>
                        Clear filters
                      </Button>
                    ) : undefined
                  }
                />
              }
            />
          </div>
        )}
      </ListCard>
    </>
  );
}
