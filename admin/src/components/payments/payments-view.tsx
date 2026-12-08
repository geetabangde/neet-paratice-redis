"use client";

import { Clock, Eye, IndianRupee, Receipt, XCircle } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "@/components/common/page-header";
import { ListCard } from "@/components/common/list-card";
import { RowActions } from "@/components/common/row-actions";
import { PaymentStatusBadge, paymentMethodLabels } from "@/components/common/status-badges";
import { StatCard } from "@/components/common/stat-card";
import { useAdminStore } from "@/components/providers/admin-store-provider";
import { useToast } from "@/components/providers/toast-provider";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/form-controls";
import { Pagination } from "@/components/ui/pagination";
import { SearchInput } from "@/components/ui/search-input";
import { usePagination } from "@/hooks/use-pagination";
import { formatCompact, formatCurrency, formatDate } from "@/lib/format";
import { indexById } from "@/lib/selectors";
import type { Payment } from "@/types";
import { PaymentDetailsModal } from "./payment-details-modal";

const PAGE_SIZE = 10;

export function PaymentsView() {
  const { payments, paymentTotals, plans, students, contentStatus, reloadContent } = useAdminStore();
  const toast = useToast();

  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [method, setMethod] = useState("all");
  const [planFilter, setPlanFilter] = useState("all");
  const [viewing, setViewing] = useState<Payment | null>(null);

  const studentById = indexById(students.items);
  const planById = indexById(plans.items);
  const studentNameOf = (payment: Payment) => studentById.get(payment.studentId)?.name ?? payment.studentName ?? "Deleted student";
  const studentEmailOf = (payment: Payment) => studentById.get(payment.studentId)?.email ?? payment.studentEmail ?? "";
  const planNameOf = (payment: Payment) => planById.get(payment.planId)?.name ?? payment.planName ?? "Deleted plan";
  const term = query.trim().toLowerCase();

  const filtered = [...payments]
    .filter((payment) => {
      if (status !== "all" && payment.status !== status) return false;
      if (method !== "all" && payment.method !== method) return false;
      if (planFilter !== "all" && payment.planId !== planFilter) return false;
      if (!term) return true;
      return (
        payment.id.toLowerCase().includes(term) ||
        studentNameOf(payment).toLowerCase().includes(term) ||
        studentEmailOf(payment).toLowerCase().includes(term) ||
        (payment.testTitle ?? "").toLowerCase().includes(term) ||
        payment.gatewayRef.toLowerCase().includes(term)
      );
    })
    .sort((a, b) => b.paidAt.localeCompare(a.paidAt) || b.id.localeCompare(a.id));
  const pagination = usePagination(filtered, PAGE_SIZE);

  const exportCsv = () => {
    const cell = (value: string | number) => {
      const text = String(value);
      const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const header = ["Transaction ID", "Student", "Email", "Plan", "Test", "Amount (INR)", "Method", "Date", "Status", "Gateway Ref"];
    const rows = filtered.map((payment) => [
      payment.id,
      studentNameOf(payment),
      studentEmailOf(payment),
      planNameOf(payment),
      payment.testTitle ?? "",
      payment.amount,
      paymentMethodLabels[payment.method],
      payment.paidAt,
      payment.status,
      payment.gatewayRef,
    ]);
    const csv = [header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "payments.csv";
    link.click();
    URL.revokeObjectURL(url);
    toast({ title: "Payments exported", description: `${rows.length} ${rows.length === 1 ? "transaction" : "transactions"} saved as payments.csv.` });
  };

  const columns: Column<Payment>[] = [
    {
      key: "id",
      header: "Transaction ID",
      primary: true,
      cell: (payment) => <span className="whitespace-nowrap font-medium text-slate-900">{payment.id}</span>,
    },
    {
      key: "student",
      header: "Student",
      cell: (payment) => {
        const name = studentNameOf(payment);
        return (
          <span className="flex items-center gap-2.5">
            <Avatar name={name === "Deleted student" ? "?" : name} size="sm" />
            <span className="truncate">{name}</span>
          </span>
        );
      },
    },
    {
      key: "plan",
      header: "Plan",
      hideBelow: "lg",
      cell: (payment) => (
        <div className="min-w-0">
          <p className="truncate">{planNameOf(payment)}</p>
          {payment.testTitle ? <p className="truncate text-xs text-slate-500">{payment.testTitle}</p> : null}
        </div>
      ),
    },
    { key: "amount", header: "Amount", align: "right", cell: (payment) => <span className="font-medium text-slate-900">{formatCurrency(payment.amount)}</span> },
    { key: "method", header: "Method", hideBelow: "xl", cell: (payment) => paymentMethodLabels[payment.method] },
    { key: "date", header: "Date", cell: (payment) => <span className="whitespace-nowrap">{formatDate(payment.paidAt)}</span> },
    { key: "status", header: "Status", cell: (payment) => <PaymentStatusBadge status={payment.status} /> },
  ];

  const clearFilters = () => {
    setQuery("");
    setStatus("all");
    setMethod("all");
    setPlanFilter("all");
  };

  return (
    <>
      <PageHeader
        title="Payments"
        description={
          paymentTotals.transactions > payments.length
            ? `The latest ${payments.length} of ${paymentTotals.transactions} transactions. The totals below count all of them.`
            : "Every transaction made by students."
        }
        actions={
          <Button variant="outline" onClick={exportCsv} disabled={filtered.length === 0}>
            Export payments
          </Button>
        }
      />

      <section aria-label="Payment totals" className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Collected" value={`₹${formatCompact(paymentTotals.collected)}`} icon={IndianRupee} tone="emerald" />
        <StatCard label="Pending" value={`₹${formatCompact(paymentTotals.pending)}`} icon={Clock} tone="amber" />
        <StatCard label="Failed" value={String(paymentTotals.failed)} icon={XCircle} tone="rose" />
      </section>

      {contentStatus === "error" ? (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          Could not load payments from the server.
          <Button size="sm" variant="outline" onClick={reloadContent}>
            Try again
          </Button>
        </div>
      ) : contentStatus === "loading" ? (
        <p role="status" className="mb-5 rounded-lg bg-white px-4 py-3 text-sm text-slate-600">
          Loading payments...
        </p>
      ) : null}

      <ListCard
        toolbar={
          <div className="grid w-full gap-3 sm:grid-cols-2 xl:grid-cols-[1.6fr_1fr_1fr_1fr]">
            <SearchInput value={query} onChange={setQuery} placeholder="Search transaction ID or student" />
            <Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">All statuses</option>
              <option value="success">Success</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
            </Select>
            <Select aria-label="Filter by payment method" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="all">All methods</option>
              {Object.entries(paymentMethodLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
            <Select aria-label="Filter by plan" value={planFilter} onChange={(e) => setPlanFilter(e.target.value)}>
              <option value="all">All plans</option>
              {plans.items.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                </option>
              ))}
            </Select>
          </div>
        }
        footer={
          <Pagination
            page={pagination.page}
            pageCount={pagination.pageCount}
            onPageChange={pagination.setPage}
            from={pagination.from}
            to={pagination.to}
            total={pagination.total}
            noun="transactions"
          />
        }
      >
        <DataTable
          caption="Payments"
          columns={columns}
          rows={pagination.pageItems}
          getRowId={(payment) => payment.id}
          empty={
            <EmptyState
              icon={Receipt}
              title="No transactions found"
              description="No payment matches these filters."
              action={
                <Button variant="outline" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            />
          }
          actions={(payment) => (
            <RowActions actions={[{ label: `View ${payment.id}`, icon: Eye, onClick: () => setViewing(payment) }]} />
          )}
        />
      </ListCard>

      <PaymentDetailsModal payment={viewing} onClose={() => setViewing(null)} />
    </>
  );
}
