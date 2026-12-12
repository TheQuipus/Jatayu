"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Hourglass,
  IndianRupee,
  Lock,
  Receipt,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import Typography from "@/components/ui/Typography";
import { ADMIN_FINANCE_HREF } from "@/lib/adminDashboard";
import {
  PAYMENT_TRANSACTIONS,
  SETTLEMENT_SUMMARY_CARDS,
  TRANSACTION_VOLUME_SERIES,
} from "../data/mockFinanceData";
import type {
  PaymentTransactionRecord,
  PaymentType,
  ReconciliationStatus,
  SettlementStatus,
  TransactionStatus,
} from "../types/finance";
import {
  exportFinanceCsv,
  formatCompactInrFromPaise,
  formatExactInrFromPaise,
} from "../utils/formatters";
import { TransactionVolumeChart } from "../shared/FinanceCharts";
import FinanceFilterBar from "../shared/FinanceFilterBar";
import FinanceMetricGrid, { type FinanceMetricItem } from "../shared/FinanceMetricGrid";
import { FinanceConfirmationModal, FinanceModal } from "../shared/FinanceModal";
import FinancePageHeader from "../shared/FinancePageHeader";
import FinancePagination from "../shared/FinancePagination";
import FinanceStatusBadge, { type FinanceBadgeTone } from "../shared/FinanceStatusBadge";
import styles from "../shared/FinanceShared.module.css";

const PAYMENT_TYPE_OPTIONS = [
  { value: "all", label: "All Payment Types" },
  { value: "upi", label: "UPI" },
  { value: "card", label: "Card" },
  { value: "netbanking", label: "Net Banking" },
  { value: "wallet", label: "Wallet" },
] as const;

const GATEWAY_OPTIONS = [
  { value: "all", label: "All Gateways" },
  { value: "Razorpay", label: "Razorpay" },
  { value: "PhonePe", label: "PhonePe" },
  { value: "Cashfree", label: "Cashfree" },
  { value: "PayU", label: "PayU" },
] as const;

const DATE_RANGE_OPTIONS = [
  { value: "all", label: "06/01/2025 – 06/14/2025" },
  { value: "2025-06-12", label: "Jun 12, 2025" },
  { value: "2025-06-11", label: "Jun 11, 2025" },
  { value: "2025-06-10", label: "Jun 10, 2025" },
] as const;

const SORT_OPTIONS = [
  { value: "newest", label: "Sort: Newest" },
  { value: "amount_desc", label: "Amount: High to Low" },
  { value: "amount_asc", label: "Amount: Low to High" },
] as const;

const PAYMENT_TYPE_LABEL: Record<PaymentType, string> = {
  upi: "UPI",
  card: "Card",
  netbanking: "NetBanking",
  wallet: "Wallet",
};

const PAGE_SIZE = 6;

function getTxnStatusMeta(status: TransactionStatus): { label: string; tone: FinanceBadgeTone } {
  switch (status) {
    case "success":
      return { label: "SUCCESS", tone: "success" };
    case "failed":
      return { label: "FAILED", tone: "danger" };
    case "pending":
      return { label: "PENDING", tone: "warning" };
    case "refunded":
      return { label: "REFUNDED", tone: "purple" };
  }
}

function getSettlementMeta(status: SettlementStatus): { label: string; tone: FinanceBadgeTone } {
  switch (status) {
    case "settled":
      return { label: "SETTLED", tone: "success" };
    case "in_escrow":
      return { label: "IN ESCROW", tone: "warning" };
    case "held_disputed":
      return { label: "HELD", tone: "danger" };
    case "reversed":
      return { label: "REVERSED", tone: "purple" };
    case "awaiting":
      return { label: "AWAITING", tone: "info" };
    case "not_settled":
      return { label: "NOT SETTLED", tone: "neutral" };
  }
}

function getReconMeta(status: ReconciliationStatus): { label: string; tone: FinanceBadgeTone } {
  switch (status) {
    case "matched":
      return { label: "Matched", tone: "success" };
    case "mismatch":
      return { label: "Mismatch", tone: "danger" };
    case "in_progress":
      return { label: "In Progress", tone: "warning" };
  }
}

export default function PaymentTransactions() {
  const [chartPeriod, setChartPeriod] = useState<"14D" | "30D" | "90D">("14D");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [gatewayFilter, setGatewayFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("all");
  const [sortBy, setSortBy] = useState("newest");
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [selectedTxn, setSelectedTxn] = useState<PaymentTransactionRecord | null>(null);
  const [confirmReconcile, setConfirmReconcile] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const metrics: FinanceMetricItem[] = [
    {
      id: "gmv_today",
      label: "GMV Today",
      value: "₹8.4L",
      subtext: "+12.4% vs yesterday",
      icon: IndianRupee,
      badgeText: "Today",
      badgeTone: "success",
    },
    {
      id: "transactions",
      label: "Transactions",
      value: "1,284",
      subtext: "All gateways active",
      icon: Receipt,
      badgeText: "Today",
      badgeTone: "info",
    },
    {
      id: "success_rate",
      label: "Success Rate",
      value: "98.1%",
      subtext: "Gateway capture rate",
      icon: CheckCircle2,
      badgeText: "Rate",
      badgeTone: "success",
    },
    {
      id: "escrow_hold",
      label: "Escrow Hold",
      value: "₹62K",
      subtext: "12 disputed holds",
      icon: Hourglass,
      badgeText: "Pending",
      badgeTone: "warning",
    },
    {
      id: "recon_errors",
      label: "Recon Errors",
      value: "3",
      subtext: "Requires ledger check",
      icon: AlertTriangle,
      badgeText: "Alert",
      badgeTone: "danger",
    },
  ];

  const statusCounts = useMemo(() => {
    const counts = { all: PAYMENT_TRANSACTIONS.length, success: 0, failed: 0, pending: 0, recon_error: 0 };
    for (const t of PAYMENT_TRANSACTIONS) {
      if (t.status === "success") counts.success += 1;
      if (t.status === "failed") counts.failed += 1;
      if (t.status === "pending") counts.pending += 1;
      if (t.reconciliationStatus === "mismatch") counts.recon_error += 1;
    }
    return counts;
  }, []);

  const filteredTxns = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = PAYMENT_TRANSACTIONS.filter((t) => {
      if (statusFilter === "recon_error") {
        if (t.reconciliationStatus !== "mismatch") return false;
      } else if (statusFilter !== "all" && t.status !== statusFilter) {
        return false;
      }
      if (typeFilter !== "all" && t.paymentType !== typeFilter) return false;
      if (gatewayFilter !== "all" && t.gateway !== gatewayFilter) return false;
      if (dateFilter !== "all" && t.dateKey !== dateFilter) return false;
      if (q) {
        const hay = `${t.id} ${t.bookingId} ${t.bookingTitle} ${t.gatewayRef} ${t.userName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === "amount_desc") {
      return [...list].sort((a, b) => b.amountPaise - a.amountPaise);
    }
    if (sortBy === "amount_asc") {
      return [...list].sort((a, b) => a.amountPaise - b.amountPaise);
    }
    return list;
  }, [search, statusFilter, typeFilter, gatewayFilter, dateFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredTxns.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedTxns = filteredTxns.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const allVisibleSelected =
    paginatedTxns.length > 0 && paginatedTxns.every((t) => selectedIds.includes(t.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(paginatedTxns.map((t) => t.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const next = new Set(selectedIds);
      paginatedTxns.forEach((t) => next.add(t.id));
      setSelectedIds(Array.from(next));
    }
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const hasActiveFilters =
    Boolean(search) ||
    statusFilter !== "all" ||
    typeFilter !== "all" ||
    gatewayFilter !== "all" ||
    dateFilter !== "all" ||
    sortBy !== "newest";

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setTypeFilter("all");
    setGatewayFilter("all");
    setDateFilter("all");
    setSortBy("newest");
    setPage(1);
  };

  const handleExport = () => {
    exportFinanceCsv(
      "jatayu-payment-transactions.csv",
      ["Transaction ID", "Booking", "User", "Amount (INR)", "Type", "Gateway", "Gateway Ref", "Settlement", "Status", "Reconciliation"],
      filteredTxns.map((t) => [
        t.id,
        t.bookingId,
        t.userName,
        formatExactInrFromPaise(t.amountPaise),
        PAYMENT_TYPE_LABEL[t.paymentType],
        t.gateway,
        t.gatewayRef,
        getSettlementMeta(t.settlementStatus).label,
        getTxnStatusMeta(t.status).label,
        getReconMeta(t.reconciliationStatus).label,
      ]),
    );
    setNotice("Exported payment transactions CSV.");
  };

  const settlementIcons = {
    settled: CheckCircle2,
    in_escrow: Clock,
    held_disputed: Lock,
    failed_refunded: XCircle,
  } as const;

  return (
    <div className={styles.page}>
      <div className="container">
        <div className={styles.pageInner}>
          <FinancePageHeader
            breadcrumbs={[
              { label: "Finance & Payouts", href: ADMIN_FINANCE_HREF },
              { label: "Payment Transactions" },
            ]}
            titleAccent="Payment"
            title="Transactions"
            subtitle="View, filter, and export all payment transactions with separate settlement and reconciliation status tracking."
            badges={
              <>
                <FinanceStatusBadge label="LIVE" tone="success" showDot />
                <FinanceStatusBadge label="3 Reconciliation Issues" tone="warning" showDot />
              </>
            }
            actions={
              <>
                <button
                  type="button"
                  className={`${styles.btnSecondary} type-button`}
                  onClick={() => setConfirmReconcile(true)}
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  <span>Reconcile</span>
                </button>
                <button
                  type="button"
                  className={`${styles.btnDark} type-button`}
                  onClick={handleExport}
                >
                  <Download size={15} aria-hidden="true" />
                  <span>Export</span>
                </button>
              </>
            }
          />

          {notice && (
            <div className={styles.mockNoticeBar} role="status">
              <Typography as="span" variant="bodySm">
                {notice}
              </Typography>
            </div>
          )}

          <FinanceMetricGrid items={metrics} columns={5} />

          <div className={styles.chartsRow}>
            <TransactionVolumeChart
              data={TRANSACTION_VOLUME_SERIES[chartPeriod]}
              period={chartPeriod}
              onPeriodChange={setChartPeriod}
            />

            <section className={styles.panel} aria-label="Settlement Summary">
              <div className={styles.panelHeader}>
                <div>
                  <Typography as="h2" variant="cardTitle" className={styles.panelTitle}>
                    Settlement Summary
                  </Typography>
                  <Typography as="p" variant="bodySm" className={styles.panelSubtitle}>
                    Current cycle breakdown
                  </Typography>
                </div>
              </div>

              <div className={styles.categoryRows}>
                {SETTLEMENT_SUMMARY_CARDS.map((item) => {
                  const Icon = settlementIcons[item.id as keyof typeof settlementIcons] ?? CheckCircle2;
                  return (
                    <div key={item.id} className={styles.detailItem}>
                      <div className={styles.categoryRow}>
                        <div className={styles.cellInline}>
                          <Icon size={16} aria-hidden="true" />
                          <div className={styles.cellStack}>
                            <Typography as="span" variant="button">{item.label}</Typography>
                            <Typography as="span" variant="caption" className={styles.mutedText}>
                              {item.count} txns
                            </Typography>
                          </div>
                        </div>
                        <div className={styles.cellStack} style={{ alignItems: "flex-end" }}>
                          <Typography as="span" variant="numeric">
                            {formatCompactInrFromPaise(item.amountPaise)}
                          </Typography>
                          <FinanceStatusBadge label={item.statusLabel} tone={item.tone} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          <FinanceFilterBar
            searchValue={search}
            onSearchChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            searchPlaceholder="Search TXN ID, gateway ref, user..."
            searchAriaLabel="Search payment transactions"
            statusPills={[
              { value: "all", label: "All", count: statusCounts.all },
              { value: "success", label: "Success", count: statusCounts.success },
              { value: "failed", label: "Failed", count: statusCounts.failed },
              { value: "pending", label: "Pending", count: statusCounts.pending },
              { value: "recon_error", label: "Recon Error", count: statusCounts.recon_error },
            ]}
            activeStatus={statusFilter}
            onStatusChange={(s) => {
              setStatusFilter(s);
              setPage(1);
            }}
            dropdowns={[
              {
                id: "txn-type-filter",
                ariaLabel: "Filter by payment type",
                placeholder: "All Payment Types",
                options: PAYMENT_TYPE_OPTIONS,
                value: typeFilter,
                onChange: (v) => {
                  setTypeFilter(v);
                  setPage(1);
                },
              },
              {
                id: "txn-gateway-filter",
                ariaLabel: "Filter by payment gateway",
                placeholder: "All Gateways",
                options: GATEWAY_OPTIONS,
                value: gatewayFilter,
                onChange: (v) => {
                  setGatewayFilter(v);
                  setPage(1);
                },
              },
              {
                id: "txn-date-filter",
                ariaLabel: "Filter by date range",
                placeholder: "Date Range",
                options: DATE_RANGE_OPTIONS,
                value: dateFilter,
                onChange: (v) => {
                  setDateFilter(v);
                  setPage(1);
                },
              },
              {
                id: "txn-sort",
                ariaLabel: "Sort transactions",
                placeholder: "Sort",
                options: SORT_OPTIONS,
                value: sortBy,
                onChange: setSortBy,
              },
            ]}
            onReset={resetFilters}
            hasActiveFilters={hasActiveFilters}
          />

          <div className={styles.tablePanel}>
            <div className={styles.tableScroll}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th className={styles.checkboxCol}>
                      <input
                        type="checkbox"
                        className={styles.checkboxInput}
                        checked={allVisibleSelected}
                        onChange={toggleSelectAll}
                        aria-label="Select all visible transactions"
                      />
                    </th>
                    <th className="type-label">Transaction / Booking</th>
                    <th className="type-label">User</th>
                    <th className="type-label">Amount</th>
                    <th className="type-label">Type</th>
                    <th className="type-label">Gateway</th>
                    <th className="type-label">Settlement</th>
                    <th className="type-label">Status</th>
                    <th className="type-label">Reconciliation</th>
                    <th className="type-label">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedTxns.length === 0 ? (
                    <tr>
                      <td colSpan={10}>
                        <div className={styles.emptyState}>
                          <Typography as="p" variant="body">
                            No transactions match the selected filters.
                          </Typography>
                          <button
                            type="button"
                            className={`${styles.btnSecondary} type-button`}
                            onClick={resetFilters}
                          >
                            Clear Filters
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    paginatedTxns.map((txn) => {
                      const settlementMeta = getSettlementMeta(txn.settlementStatus);
                      const statusMeta = getTxnStatusMeta(txn.status);
                      const reconMeta = getReconMeta(txn.reconciliationStatus);
                      const initials = txn.userName
                        .split(" ")
                        .map((p) => p[0])
                        .slice(0, 2)
                        .join("");

                      return (
                        <tr key={txn.id}>
                          <td className={styles.checkboxCol}>
                            <input
                              type="checkbox"
                              className={styles.checkboxInput}
                              checked={selectedIds.includes(txn.id)}
                              onChange={() => toggleRow(txn.id)}
                              aria-label={`Select transaction ${txn.id}`}
                            />
                          </td>
                          <td>
                            <div className={styles.cellStack}>
                              <div className={styles.cellInline}>
                                <Typography as="span" variant="mono">{txn.id}</Typography>
                                {txn.reconciliationStatus === "mismatch" && (
                                  <FinanceStatusBadge label="RECON ERROR" tone="danger" />
                                )}
                              </div>
                              <Typography as="span" variant="button">
                                {txn.bookingTitle}
                              </Typography>
                              <Typography as="span" variant="mono" className={styles.mutedText}>
                                {txn.bookingId} · {txn.gatewayRef}
                              </Typography>
                            </div>
                          </td>
                          <td>
                            <div className={styles.personCell}>
                              <span className={`${styles.avatarCircle} type-caption`} aria-hidden="true">
                                {initials}
                              </span>
                              <div className={styles.cellStack}>
                                <Typography as="span" variant="body">{txn.userName}</Typography>
                                <Typography as="span" variant="caption" className={styles.mutedText}>
                                  {txn.userRole}
                                </Typography>
                              </div>
                            </div>
                          </td>
                          <td>
                            <div className={styles.cellStack}>
                              <Typography as="span" variant="numeric">
                                {formatExactInrFromPaise(txn.amountPaise)}
                              </Typography>
                              <Typography as="span" variant="caption" className={styles.mutedText}>
                                + {formatExactInrFromPaise(txn.gstPaise)} GST
                              </Typography>
                            </div>
                          </td>
                          <td>
                            <FinanceStatusBadge label={PAYMENT_TYPE_LABEL[txn.paymentType]} tone="info" />
                          </td>
                          <td>
                            <div className={styles.cellStack}>
                              <Typography as="span" variant="body">{txn.gateway}</Typography>
                              <Typography as="span" variant="mono" className={styles.mutedText}>
                                {txn.gatewaySubId}
                              </Typography>
                            </div>
                          </td>
                          <td>
                            <div className={styles.cellStack}>
                              <FinanceStatusBadge label={settlementMeta.label} tone={settlementMeta.tone} />
                              <Typography as="span" variant="caption" className={styles.mutedText}>
                                {txn.settlementDetail}
                              </Typography>
                            </div>
                          </td>
                          <td>
                            <FinanceStatusBadge label={statusMeta.label} tone={statusMeta.tone} showDot />
                          </td>
                          <td>
                            <div className={styles.cellStack}>
                              <FinanceStatusBadge label={reconMeta.label} tone={reconMeta.tone} />
                              {txn.reconciliationDetail && (
                                <Typography as="span" variant="caption" className={styles.dangerText}>
                                  {txn.reconciliationDetail}
                                </Typography>
                              )}
                            </div>
                          </td>
                          <td>
                            <button
                              type="button"
                              className={styles.btnIconOnly}
                              onClick={() => setSelectedTxn(txn)}
                              aria-label={`View transaction ${txn.id}`}
                            >
                              <Eye size={15} aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <FinancePagination
              page={safePage}
              totalPages={totalPages}
              totalItems={filteredTxns.length}
              shownCount={paginatedTxns.length}
              itemLabel="transactions"
              onPageChange={setPage}
            />
          </div>

          <FinanceModal
            isOpen={Boolean(selectedTxn)}
            onClose={() => setSelectedTxn(null)}
            title={selectedTxn ? `Transaction Details — ${selectedTxn.id}` : "Transaction Details"}
            subtitle="Gateway, settlement, and reconciliation breakdown"
            footer={
              <button
                type="button"
                className={`${styles.btnDark} type-button`}
                onClick={() => setSelectedTxn(null)}
              >
                Close
              </button>
            }
          >
            {selectedTxn && (
              <div className={styles.detailGrid}>
                <div className={styles.detailItem}>
                  <Typography as="span" variant="label">Booking</Typography>
                  <Typography as="span" variant="body">{selectedTxn.bookingTitle}</Typography>
                  <Typography as="span" variant="mono" className={styles.mutedText}>
                    {selectedTxn.bookingId}
                  </Typography>
                </div>
                <div className={styles.detailItem}>
                  <Typography as="span" variant="label">User</Typography>
                  <Typography as="span" variant="body">{selectedTxn.userName}</Typography>
                  <Typography as="span" variant="caption" className={styles.mutedText}>
                    {selectedTxn.createdAt}
                  </Typography>
                </div>
                <div className={styles.detailItem}>
                  <Typography as="span" variant="label">Payment Method &amp; Gateway</Typography>
                  <Typography as="span" variant="body">
                    {PAYMENT_TYPE_LABEL[selectedTxn.paymentType]} via {selectedTxn.gateway}
                  </Typography>
                  <Typography as="span" variant="mono" className={styles.mutedText}>
                    {selectedTxn.gatewayRef}
                  </Typography>
                </div>
                <div className={styles.detailItem}>
                  <Typography as="span" variant="label">Amount Breakdown</Typography>
                  <Typography as="span" variant="numeric">
                    {formatExactInrFromPaise(selectedTxn.amountPaise)}
                  </Typography>
                  <Typography as="span" variant="caption" className={styles.mutedText}>
                    GST: {formatExactInrFromPaise(selectedTxn.gstPaise)}
                  </Typography>
                </div>
                <div className={styles.detailItem}>
                  <Typography as="span" variant="label">Transaction &amp; Settlement</Typography>
                  <div className={styles.cellInline}>
                    <FinanceStatusBadge
                      label={getTxnStatusMeta(selectedTxn.status).label}
                      tone={getTxnStatusMeta(selectedTxn.status).tone}
                    />
                    <FinanceStatusBadge
                      label={getSettlementMeta(selectedTxn.settlementStatus).label}
                      tone={getSettlementMeta(selectedTxn.settlementStatus).tone}
                    />
                  </div>
                  <Typography as="span" variant="caption" className={styles.mutedText}>
                    {selectedTxn.settlementDetail}
                  </Typography>
                </div>
                <div className={styles.detailItem}>
                  <Typography as="span" variant="label">Reconciliation</Typography>
                  <FinanceStatusBadge
                    label={getReconMeta(selectedTxn.reconciliationStatus).label}
                    tone={getReconMeta(selectedTxn.reconciliationStatus).tone}
                  />
                  {selectedTxn.reconciliationDetail && (
                    <Typography as="span" variant="caption" className={styles.dangerText}>
                      <ShieldAlert size={12} aria-hidden="true" /> {selectedTxn.reconciliationDetail}
                    </Typography>
                  )}
                </div>
              </div>
            )}
          </FinanceModal>

          <FinanceConfirmationModal
            isOpen={confirmReconcile}
            onClose={() => setConfirmReconcile(false)}
            onConfirm={() =>
              setNotice("Reconciliation check queued for 3 mismatched records.")
            }
            title="Run Gateway Reconciliation"
            message="This will run a reconciliation check across 3 mismatched transaction records."
            confirmLabel="Run Reconcile"
            confirmTone="dark"
          />
        </div>
      </div>
    </div>
  );
}
