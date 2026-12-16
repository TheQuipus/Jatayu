"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Hourglass,
  IndianRupee,
  Lock,
  PauseCircle,
  Percent,
  RefreshCw,
  Send,
  ShieldAlert,
} from "lucide-react";
import DateRangeCalendar, {
  formatDateRangeLabel,
  type DateRangeValue,
} from "@/components/ui/DateRangeCalendar";
import Typography from "@/components/ui/Typography";
import {
  ADMIN_FINANCE_PAYOUTS_HREF,
  ADMIN_FINANCE_REFUNDS_HREF,
  ADMIN_FINANCE_TRANSACTIONS_HREF,
} from "@/lib/adminDashboard";
import {
  OVERVIEW_EXPERT_PAYOUTS,
  PAYMENT_TRANSACTIONS,
  REFUND_CASES,
  SETTLEMENT_SUMMARY_CARDS,
} from "../data/mockFinanceData";
import type { PayoutBatchRecord, PayoutBatchStatus } from "../types/finance";
import {
  exportFinanceCsv,
  formatCompactInrFromPaise,
  formatExactInrFromPaise,
} from "../utils/formatters";
import {
  computeOverviewSnapshotForRange,
  DEFAULT_OVERVIEW_RANGE,
  isIsoWithinRange,
} from "../utils/overviewRange";
import {
  CommissionCategoryChart,
  GmvCommissionTrendChart,
} from "../shared/FinanceCharts";
import CategoryBreakdownModal from "./CategoryBreakdownModal";
import FinanceFilterBar from "../shared/FinanceFilterBar";
import FinanceMetricGrid, { type FinanceMetricItem } from "../shared/FinanceMetricGrid";
import { FinanceConfirmationModal, FinanceModal } from "../shared/FinanceModal";
import FinancePageHeader from "../shared/FinancePageHeader";
import FinancePagination from "../shared/FinancePagination";
import FinanceStatusBadge, { type FinanceBadgeTone } from "../shared/FinanceStatusBadge";
import FinanceTabs, { type FinanceTabItem } from "../shared/FinanceTabs";
import styles from "../shared/FinanceShared.module.css";

type ActivityTabId = "payout_batches" | "transactions" | "refunds" | "settlement";

const STATUS_OPTIONS = [
  { value: "all", label: "All Status" },
  { value: "pending", label: "Pending" },
  { value: "on_hold", label: "Flagged / On Hold" },
  { value: "processed", label: "Completed" },
  { value: "processing", label: "Processing" },
  { value: "failed", label: "Failed" },
] as const;

const CATEGORY_OPTIONS = [
  { value: "all", label: "All Categories" },
  { value: "Legal", label: "Legal" },
  { value: "Tech", label: "Tech" },
  { value: "Wellness", label: "Wellness" },
  { value: "Finance", label: "Finance" },
  { value: "Career", label: "Career" },
  { value: "Business", label: "Business" },
] as const;

const METHOD_OPTIONS = [
  { value: "all", label: "All Methods" },
  { value: "UPI", label: "UPI" },
  { value: "Bank Transfer", label: "Bank Transfer" },
] as const;

const PAGE_SIZE = 5;

function getPayoutStatusMeta(status: PayoutBatchStatus): { label: string; tone: FinanceBadgeTone } {
  switch (status) {
    case "processed":
      return { label: "Completed", tone: "success" };
    case "pending":
      return { label: "Pending", tone: "warning" };
    case "on_hold":
      return { label: "Flagged", tone: "danger" };
    case "processing":
      return { label: "Processing", tone: "info" };
    case "failed":
    case "partial_fail":
      return { label: "Failed", tone: "danger" };
  }
}

export default function FinanceOverview() {
  const [overviewRange, setOverviewRange] = useState<DateRangeValue>(DEFAULT_OVERVIEW_RANGE);
  const [tableRange, setTableRange] = useState<DateRangeValue>(DEFAULT_OVERVIEW_RANGE);
  const [activeTab, setActiveTab] = useState<ActivityTabId>("payout_batches");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [methodFilter, setMethodFilter] = useState("all");
  const [page, setPage] = useState(1);

  const [selectedPayout, setSelectedPayout] = useState<PayoutBatchRecord | null>(null);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    tone: "primary" | "danger" | "dark";
  } | null>(null);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);

  const overviewSnapshot = useMemo(
    () => computeOverviewSnapshotForRange(overviewRange),
    [overviewRange],
  );
  const overviewRangeLabel = useMemo(
    () => formatDateRangeLabel(overviewRange),
    [overviewRange],
  );

  const metrics: FinanceMetricItem[] = [
    {
      id: "gmv",
      label: "Total GMV",
      value: formatCompactInrFromPaise(overviewSnapshot.totalGmvPaise),
      subtext: overviewRangeLabel,
      icon: IndianRupee,
      badgeText: "+18.4%",
      badgeTone: "success",
    },
    {
      id: "commission",
      label: "Commission",
      value: formatCompactInrFromPaise(overviewSnapshot.commissionPaise),
      subtext: "15% avg rate",
      icon: Percent,
      badgeText: "+12.1%",
      badgeTone: "purple",
    },
    {
      id: "settled",
      label: "Settled",
      value: formatCompactInrFromPaise(overviewSnapshot.settledPaise),
      subtext: "Expert payouts",
      icon: CheckCircle2,
      badgeText: "+8.3%",
      badgeTone: "success",
    },
    {
      id: "pending",
      label: "Pending",
      value: formatCompactInrFromPaise(overviewSnapshot.pendingPaise),
      subtext: "Pending amount",
      icon: Clock,
      badgeText: "Amount",
      badgeTone: "warning",
    },
    {
      id: "pending_payouts",
      label: `Pending Payouts (${overviewSnapshot.pendingPayoutCount})`,
      value: formatCompactInrFromPaise(overviewSnapshot.pendingPayoutAmountPaise),
      subtext: "Awaiting approval",
      icon: Hourglass,
      badgeText: "Batches",
      badgeTone: "warning",
    },
    {
      id: "refunds",
      label: "Refunds",
      value: formatCompactInrFromPaise(overviewSnapshot.refundsPaise),
      subtext: "1.1% refund rate",
      icon: RefreshCw,
      badgeText: `${overviewSnapshot.openRefundCount} Open`,
      badgeTone: "danger",
    },
    {
      id: "escrow",
      label: "In Escrow",
      value: formatCompactInrFromPaise(overviewSnapshot.inEscrowPaise),
      subtext: "Current dispute reserve",
      icon: Lock,
      badgeText: "Held",
      badgeTone: "info",
    },
  ];

  const filteredPayouts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return OVERVIEW_EXPERT_PAYOUTS.filter((row) => {
      if (!isIsoWithinRange(row.scheduledDateIso, tableRange)) return false;
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (categoryFilter !== "all" && row.expertCategory !== categoryFilter) return false;
      if (methodFilter !== "all" && row.method !== methodFilter) return false;
      if (q) {
        const hay = `${row.id} ${row.expertName ?? ""} ${row.expertCategory ?? ""} ${row.methodDetail ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [search, statusFilter, categoryFilter, methodFilter, tableRange]);

  const filteredTransactions = useMemo(
    () => PAYMENT_TRANSACTIONS.filter((txn) => isIsoWithinRange(txn.dateKey, tableRange)),
    [tableRange],
  );

  const filteredRefunds = useMemo(
    () => REFUND_CASES.filter((rc) => isIsoWithinRange(rc.requestedDateIso, tableRange)),
    [tableRange],
  );

  const tabs: FinanceTabItem<ActivityTabId>[] = [
    { id: "payout_batches", label: "Payout Batches", count: filteredPayouts.length },
    { id: "transactions", label: "Transactions", count: filteredTransactions.length },
    { id: "refunds", label: "Refunds", count: filteredRefunds.length },
    { id: "settlement", label: "Settlement Status", count: SETTLEMENT_SUMMARY_CARDS.length },
  ];

  const totalPages = Math.max(1, Math.ceil(filteredPayouts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedPayouts = filteredPayouts.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const openRefundCases = useMemo(
    () => REFUND_CASES.filter((c) => c.status === "pending" || c.status === "escalated"),
    [],
  );

  const hasActiveFilters =
    Boolean(search) ||
    statusFilter !== "all" ||
    categoryFilter !== "all" ||
    methodFilter !== "all" ||
    tableRange.start !== DEFAULT_OVERVIEW_RANGE.start ||
    tableRange.end !== DEFAULT_OVERVIEW_RANGE.end;

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setCategoryFilter("all");
    setMethodFilter("all");
    setTableRange(DEFAULT_OVERVIEW_RANGE);
    setPage(1);
  };

  const handleExportReport = () => {
    exportFinanceCsv(
      `jatayu-finance-overview-${overviewRange.start}-to-${overviewRange.end}.csv`,
      ["Reporting Period", "Batch ID", "Expert", "Category", "Method", "Net Amount (INR)", "Commission (INR)", "Schedule", "Status"],
      filteredPayouts.map((row) => [
        overviewRangeLabel,
        row.id,
        row.expertName ?? row.title,
        row.expertCategory ?? "Mixed",
        row.method,
        formatExactInrFromPaise(row.totalAmountPaise),
        formatExactInrFromPaise(row.commissionPaise),
        row.scheduledDate,
        getPayoutStatusMeta(row.status).label,
      ]),
    );
    setPreviewNotice(`Downloaded finance overview CSV report (${overviewRangeLabel}).`);
  };

  return (
    <div className={styles.page}>
      <div className="container">
        <div className={styles.pageInner}>
          <FinancePageHeader
            title="Finance &"
            titleAccent="Payouts"
            accentPosition="end"
            badges={<FinanceStatusBadge label="LIVE DATA" tone="success" showDot />}
            actions={
              <>
                <DateRangeCalendar
                  value={overviewRange}
                  defaultValue={DEFAULT_OVERVIEW_RANGE}
                  onChange={setOverviewRange}
                  align="right"
                  ariaLabel="Select financial reporting period"
                />
                <button
                  type="button"
                  className={`${styles.btnSecondary} type-button`}
                  onClick={handleExportReport}
                  aria-label="Download financial report"
                  title="Download Report"
                >
                  <Download size={15} aria-hidden="true" />
                  <span>Download Report</span>
                </button>
                <button
                  type="button"
                  className={`${styles.btnDark} type-button`}
                  onClick={() =>
                    setConfirmAction({
                      title: "Approve Pending Payout Batch",
                      message:
                        "Reviewing 3 pending payout batches. Confirm to proceed with batch approval.",
                      confirmLabel: "Approve Batch",
                      tone: "dark",
                    })
                  }
                >
                  <Send size={15} aria-hidden="true" />
                  <span>Approve Batch</span>
                </button>
              </>
            }
          />

          {previewNotice && (
            <div className={styles.mockNoticeBar} role="status">
              <Typography as="span" variant="bodySm">
                {previewNotice}
              </Typography>
            </div>
          )}

          <FinanceMetricGrid items={metrics} columns={7} />

          <div className={styles.chartsRow}>
            <GmvCommissionTrendChart
              data={overviewSnapshot.trendPoints}
              subtitle={overviewSnapshot.trendSubtitle}
            />
            <CommissionCategoryChart
              categories={overviewSnapshot.categories}
              onViewAllCategories={() => setCategoryModalOpen(true)}
            />
          </div>

          <section className={styles.panel} aria-label="Finance Activity">
            <div className={styles.panelHeader}>
              <FinanceTabs
                tabs={tabs}
                activeTab={activeTab}
                onChange={(t) => {
                  setActiveTab(t);
                  setPage(1);
                }}
                ariaLabel="Finance activity views"
              />
            </div>

            {activeTab === "payout_batches" && (
              <div className={styles.pageInner}>
                <FinanceFilterBar
                  searchValue={search}
                  onSearchChange={(v) => {
                    setSearch(v);
                    setPage(1);
                  }}
                  searchPlaceholder="Search expert, batch ID, UPI..."
                  searchAriaLabel="Search payout batches"
                  dropdowns={[
                    {
                      id: "overview-status",
                      ariaLabel: "Filter by status",
                      placeholder: "All Status",
                      options: STATUS_OPTIONS,
                      value: statusFilter,
                      onChange: (v) => {
                        setStatusFilter(v);
                        setPage(1);
                      },
                    },
                    {
                      id: "overview-category",
                      ariaLabel: "Filter by category",
                      placeholder: "All Categories",
                      options: CATEGORY_OPTIONS,
                      value: categoryFilter,
                      onChange: (v) => {
                        setCategoryFilter(v);
                        setPage(1);
                      },
                    },
                    {
                      id: "overview-method",
                      ariaLabel: "Filter by payout method",
                      placeholder: "All Methods",
                      options: METHOD_OPTIONS,
                      value: methodFilter,
                      onChange: (v) => {
                        setMethodFilter(v);
                        setPage(1);
                      },
                    },
                  ]}
                  trailingControl={
                    <DateRangeCalendar
                      value={tableRange}
                      defaultValue={DEFAULT_OVERVIEW_RANGE}
                      onChange={(next) => {
                        setTableRange(next);
                        setPage(1);
                      }}
                      align="left"
                      triggerPrefix="Date"
                      ariaLabel="Filter activity table by date range"
                    />
                  }
                  onReset={resetFilters}
                  hasActiveFilters={hasActiveFilters}
                />

                <div className={styles.tablePanel}>
                  <div className={styles.tableScroll}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th className="type-label">Batch / Expert</th>
                          <th className="type-label">Payout Method</th>
                          <th className="type-label">Amount</th>
                          <th className="type-label">Commission</th>
                          <th className="type-label">Schedule</th>
                          <th className="type-label">Status</th>
                          <th className="type-label">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedPayouts.length === 0 ? (
                          <tr>
                            <td colSpan={7}>
                              <div className={styles.emptyState}>
                                <Typography as="p" variant="body">
                                  No payout records match the selected filters.
                                </Typography>
                                <button
                                  type="button"
                                  className={`${styles.btnSecondary} type-button`}
                                  onClick={resetFilters}
                                >
                                  Reset Filters
                                </button>
                              </div>
                            </td>
                          </tr>
                        ) : (
                          paginatedPayouts.map((row) => {
                            const statusMeta = getPayoutStatusMeta(row.status);
                            const initials = (row.expertName ?? row.title)
                              .split(" ")
                              .map((part) => part[0])
                              .slice(0, 2)
                              .join("");

                            return (
                              <tr key={row.id}>
                                <td>
                                  <div className={styles.personCell}>
                                    <span className={`${styles.avatarCircle} type-caption`} aria-hidden="true">
                                      {initials}
                                    </span>
                                    <div className={styles.cellStack}>
                                      <div className={styles.cellInline}>
                                        <Typography as="span" variant="button">
                                          {row.expertName ?? row.title}
                                        </Typography>
                                        {row.kycVerified ? (
                                          <FinanceStatusBadge label="KYC" tone="success" />
                                        ) : (
                                          <FinanceStatusBadge label="Risk" tone="danger" />
                                        )}
                                      </div>
                                      <Typography as="span" variant="bodySm" className={styles.mutedText}>
                                        {row.expertCategory} · {row.createdLabel}
                                      </Typography>
                                      <Typography as="span" variant="mono" className={styles.mutedText}>
                                        {row.id}
                                      </Typography>
                                    </div>
                                  </div>
                                </td>
                                <td>
                                  <div className={styles.cellStack}>
                                    <Typography as="span" variant="body">
                                      {row.method}
                                    </Typography>
                                    <Typography as="span" variant="mono" className={styles.mutedText}>
                                      {row.methodDetail}
                                    </Typography>
                                  </div>
                                </td>
                                <td>
                                  <div className={styles.cellStack}>
                                    <Typography as="span" variant="numeric">
                                      {formatExactInrFromPaise(row.totalAmountPaise)}
                                    </Typography>
                                    <Typography
                                      as="span"
                                      variant="caption"
                                      className={row.status === "on_hold" || row.status === "failed" ? styles.dangerText : styles.mutedText}
                                    >
                                      {row.amountSubLabel}
                                    </Typography>
                                  </div>
                                </td>
                                <td>
                                  <div className={styles.cellStack}>
                                    <Typography as="span" variant="numeric">
                                      {formatExactInrFromPaise(row.commissionPaise)}
                                    </Typography>
                                    <Typography as="span" variant="caption" className={styles.mutedText}>
                                      15% platform fee
                                    </Typography>
                                  </div>
                                </td>
                                <td>
                                  <div className={styles.cellStack}>
                                    <Typography as="span" variant="body">
                                      {row.scheduledDate}
                                    </Typography>
                                    <Typography as="span" variant="caption" className={styles.mutedText}>
                                      {row.scheduleLabel}
                                    </Typography>
                                  </div>
                                </td>
                                <td>
                                  <FinanceStatusBadge label={statusMeta.label} tone={statusMeta.tone} showDot />
                                </td>
                                <td>
                                  <div className={styles.actionsCell}>
                                    {row.status === "pending" && (
                                      <>
                                        <button
                                          type="button"
                                          className={`${styles.btnSuccess} ${styles.btnCompact} type-button`}
                                          onClick={() =>
                                            setConfirmAction({
                                              title: `Approve ${row.id}`,
                                              message: `Confirm payout approval for ${row.expertName ?? row.title} (${formatExactInrFromPaise(row.totalAmountPaise)}).`,
                                              confirmLabel: "Confirm Approval",
                                              tone: "primary",
                                            })
                                          }
                                        >
                                          Approve
                                        </button>
                                        <button
                                          type="button"
                                          className={`${styles.btnSecondary} ${styles.btnCompact} type-button`}
                                          onClick={() =>
                                            setConfirmAction({
                                              title: `Place ${row.id} on Hold`,
                                              message: `Confirm placing ${row.id} on compliance hold in this preview.`,
                                              confirmLabel: "Hold Batch",
                                              tone: "danger",
                                            })
                                          }
                                        >
                                          <PauseCircle size={13} aria-hidden="true" />
                                          <span>Hold</span>
                                        </button>
                                      </>
                                    )}
                                    {row.status === "on_hold" && (
                                      <button
                                        type="button"
                                        className={`${styles.btnSecondary} ${styles.btnCompact} type-button`}
                                        onClick={() => setSelectedPayout(row)}
                                      >
                                        <ShieldAlert size={13} aria-hidden="true" />
                                        <span>Review</span>
                                      </button>
                                    )}
                                    {row.status === "failed" && (
                                      <button
                                        type="button"
                                        className={`${styles.btnDanger} ${styles.btnCompact} type-button`}
                                        onClick={() =>
                                          setConfirmAction({
                                            title: `Retry ${row.id}`,
                                            message: `Queue retry preview for ${row.expertName ?? row.title}. No live gateway call is made.`,
                                            confirmLabel: "Queue Retry",
                                            tone: "danger",
                                          })
                                        }
                                      >
                                        <RefreshCw size={13} aria-hidden="true" />
                                        <span>Retry</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      className={styles.btnIconOnly}
                                      onClick={() => setSelectedPayout(row)}
                                      aria-label={`View details for ${row.id}`}
                                    >
                                      <Eye size={15} aria-hidden="true" />
                                    </button>
                                  </div>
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
                    totalItems={filteredPayouts.length}
                    shownCount={paginatedPayouts.length}
                    itemLabel="payout batches"
                    onPageChange={setPage}
                  />
                </div>
              </div>
            )}

            {activeTab === "transactions" && (
              <div className={styles.pageInner}>
                <div className={styles.headerRow}>
                  <Typography as="p" variant="bodySm" className={styles.mutedText}>
                    Showing recent gateway transactions. Open Payment Transactions for full reconciliation controls.
                  </Typography>
                  <Link href={ADMIN_FINANCE_TRANSACTIONS_HREF} className="type-action-link">
                    Open Payment Transactions <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
                <div className={styles.tablePanel}>
                  <div className={styles.tableScroll}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th className="type-label">Transaction / Booking</th>
                          <th className="type-label">User</th>
                          <th className="type-label">Amount</th>
                          <th className="type-label">Gateway</th>
                          <th className="type-label">Settlement</th>
                          <th className="type-label">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredTransactions.length === 0 ? (
                          <tr>
                            <td colSpan={6}>
                              <div className={styles.emptyState}>
                                <Typography as="p" variant="body">
                                  No transactions recorded in the selected date range.
                                </Typography>
                              </div>
                            </td>
                          </tr>
                        ) : (
                          filteredTransactions.map((txn) => (
                          <tr key={txn.id}>
                            <td>
                              <div className={styles.cellStack}>
                                <Typography as="span" variant="mono">{txn.id}</Typography>
                                <Typography as="span" variant="bodySm">{txn.bookingTitle}</Typography>
                              </div>
                            </td>
                            <td>
                              <Typography as="span" variant="body">{txn.userName}</Typography>
                            </td>
                            <td>
                              <Typography as="span" variant="numeric">
                                {formatExactInrFromPaise(txn.amountPaise)}
                              </Typography>
                            </td>
                            <td>
                              <Typography as="span" variant="body">{txn.gateway}</Typography>
                            </td>
                            <td>
                              <FinanceStatusBadge
                                label={txn.settlementStatus.replace("_", " ")}
                                tone={txn.settlementStatus === "settled" ? "success" : txn.settlementStatus === "in_escrow" ? "warning" : "neutral"}
                              />
                            </td>
                            <td>
                              <FinanceStatusBadge
                                label={txn.status.toUpperCase()}
                                tone={txn.status === "success" ? "success" : txn.status === "failed" ? "danger" : txn.status === "pending" ? "warning" : "info"}
                              />
                            </td>
                          </tr>
                        )))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {activeTab === "refunds" && (
              <div className={styles.pageInner}>
                <div className={styles.headerRow}>
                  <Typography as="p" variant="bodySm" className={styles.mutedText}>
                    Showing recent refund requests. Open Refund Management to review SLA deadlines and outcomes.
                  </Typography>
                  <Link href={ADMIN_FINANCE_REFUNDS_HREF} className="type-action-link">
                    Open Refund Management <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
                <div className={styles.tablePanel}>
                  <div className={styles.tableScroll}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th className="type-label">Case ID</th>
                          <th className="type-label">User / Expert</th>
                          <th className="type-label">Amount</th>
                          <th className="type-label">Reason</th>
                          <th className="type-label">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredRefunds.length === 0 ? (
                          <tr>
                            <td colSpan={5}>
                              <div className={styles.emptyState}>
                                <Typography as="p" variant="body">
                                  No refund cases recorded in the selected date range.
                                </Typography>
                              </div>
                            </td>
                          </tr>
                        ) : (
                          filteredRefunds.map((rc) => (
                          <tr key={rc.id}>
                            <td>
                              <div className={styles.cellStack}>
                                <Typography as="span" variant="mono">{rc.id}</Typography>
                                <Typography as="span" variant="bodySm">{rc.bookingTitle}</Typography>
                              </div>
                            </td>
                            <td>
                              <Typography as="span" variant="body">{rc.userName} → {rc.expertName}</Typography>
                            </td>
                            <td>
                              <Typography as="span" variant="numeric">
                                {formatExactInrFromPaise(rc.amountPaise)}
                              </Typography>
                            </td>
                            <td>
                              <Typography as="span" variant="bodySm">{rc.reason}</Typography>
                            </td>
                            <td>
                              <FinanceStatusBadge
                                label={rc.status.toUpperCase()}
                                tone={rc.status === "approved" ? "success" : rc.status === "pending" ? "warning" : rc.status === "escalated" ? "info" : "danger"}
                              />
                            </td>
                          </tr>
                        )))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {activeTab === "settlement" && (
              <div className={styles.pageInner}>
                <div className={styles.headerRow}>
                  <Typography as="p" variant="bodySm" className={styles.mutedText}>
                    Current cycle settlement distribution across gateway and escrow accounts.
                  </Typography>
                  <Link href={ADMIN_FINANCE_PAYOUTS_HREF} className="type-action-link">
                    Open Payout Management <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
                <div className={`${styles.metricGrid} ${styles.metricGridCols4}`}>
                  {SETTLEMENT_SUMMARY_CARDS.map((card) => (
                    <div key={card.id} className={styles.detailItem}>
                      <div className={styles.metricCardHeader}>
                        <Typography as="span" variant="label">{card.label}</Typography>
                        <FinanceStatusBadge label={card.statusLabel} tone={card.tone} />
                      </div>
                      <Typography as="p" variant="metric">
                        {formatCompactInrFromPaise(card.amountPaise)}
                      </Typography>
                      <Typography as="span" variant="bodySm" className={styles.mutedText}>
                        {card.count} transactions
                      </Typography>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className={styles.panel} aria-label="Open Refund Cases">
            <div className={styles.panelHeader}>
              <div>
                <Typography as="h2" variant="sectionTitle" className={styles.panelTitle}>
                  Open Refund Cases
                </Typography>
                <Typography as="p" variant="bodySm" className={styles.panelSubtitle}>
                  {openRefundCases.length} active cases requiring review or escalation
                </Typography>
              </div>
              <Link href={ADMIN_FINANCE_REFUNDS_HREF} className={`${styles.btnDark} type-button`}>
                <span>View All</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>

            <div className={styles.tablePanel}>
              <div className={styles.tableScroll}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th className="type-label">Case</th>
                      <th className="type-label">Priority</th>
                      <th className="type-label">User / Expert</th>
                      <th className="type-label">Amount</th>
                      <th className="type-label">Time Pending</th>
                      <th className="type-label">Status</th>
                      <th className="type-label">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {openRefundCases.map((rc) => (
                      <tr key={rc.id}>
                        <td>
                          <div className={styles.cellStack}>
                            <Typography as="span" variant="mono">{rc.id}</Typography>
                            <Typography as="span" variant="bodySm">{rc.bookingTitle}</Typography>
                          </div>
                        </td>
                        <td>
                          <FinanceStatusBadge
                            label={rc.priority.toUpperCase()}
                            tone={rc.priority === "critical" ? "danger" : rc.priority === "high" ? "warning" : "neutral"}
                          />
                        </td>
                        <td>
                          <div className={styles.cellStack}>
                            <Typography as="span" variant="body">{rc.userName}</Typography>
                            <Typography as="span" variant="bodySm" className={styles.mutedText}>
                              Expert: {rc.expertName}
                            </Typography>
                          </div>
                        </td>
                        <td>
                          <Typography as="span" variant="numeric">
                            {formatExactInrFromPaise(rc.amountPaise)}
                          </Typography>
                        </td>
                        <td>
                          <Typography
                            as="span"
                            variant="bodySm"
                            className={rc.slaBreached ? styles.dangerText : styles.mutedText}
                          >
                            {rc.slaText}
                          </Typography>
                        </td>
                        <td>
                          <FinanceStatusBadge
                            label={rc.status.toUpperCase()}
                            tone={rc.status === "escalated" ? "info" : "warning"}
                            showDot
                          />
                        </td>
                        <td>
                          <Link
                            href={ADMIN_FINANCE_REFUNDS_HREF}
                            className={`${styles.btnSecondary} ${styles.btnCompact} type-button`}
                          >
                            Review
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <FinanceModal
            isOpen={Boolean(selectedPayout)}
            onClose={() => setSelectedPayout(null)}
            title={selectedPayout ? `Payout Details — ${selectedPayout.id}` : "Payout Details"}
            subtitle="Payout schedule, method, and commission breakdown"
            footer={
              <button
                type="button"
                className={`${styles.btnDark} type-button`}
                onClick={() => setSelectedPayout(null)}
              >
                Close
              </button>
            }
          >
            {selectedPayout && (
              <div className={styles.detailGrid}>
                <div className={styles.detailItem}>
                  <Typography as="span" variant="label">Expert / Batch</Typography>
                  <Typography as="span" variant="body">{selectedPayout.expertName ?? selectedPayout.title}</Typography>
                </div>
                <div className={styles.detailItem}>
                  <Typography as="span" variant="label">Payout Method</Typography>
                  <Typography as="span" variant="body">{selectedPayout.method} ({selectedPayout.methodDetail})</Typography>
                </div>
                <div className={styles.detailItem}>
                  <Typography as="span" variant="label">Net Amount</Typography>
                  <Typography as="span" variant="numeric">{formatExactInrFromPaise(selectedPayout.totalAmountPaise)}</Typography>
                </div>
                <div className={styles.detailItem}>
                  <Typography as="span" variant="label">Platform Commission</Typography>
                  <Typography as="span" variant="numeric">{formatExactInrFromPaise(selectedPayout.commissionPaise)}</Typography>
                </div>
                <div className={styles.detailItem}>
                  <Typography as="span" variant="label">Schedule</Typography>
                  <Typography as="span" variant="body">{selectedPayout.scheduledDate}</Typography>
                </div>
                <div className={styles.detailItem}>
                  <Typography as="span" variant="label">Status</Typography>
                  <FinanceStatusBadge
                    label={getPayoutStatusMeta(selectedPayout.status).label}
                    tone={getPayoutStatusMeta(selectedPayout.status).tone}
                  />
                </div>
              </div>
            )}
          </FinanceModal>

          <CategoryBreakdownModal
            isOpen={categoryModalOpen}
            onClose={() => setCategoryModalOpen(false)}
            categories={overviewSnapshot.categories}
          />

          <FinanceConfirmationModal
            isOpen={Boolean(confirmAction)}
            onClose={() => setConfirmAction(null)}
            onConfirm={() => {
              if (confirmAction) {
                setPreviewNotice(`Action "${confirmAction.title}" recorded.`);
              }
            }}
            title={confirmAction?.title ?? ""}
            message={confirmAction?.message ?? ""}
            confirmLabel={confirmAction?.confirmLabel ?? "Confirm"}
            confirmTone={confirmAction?.tone ?? "dark"}
          />
        </div>
      </div>
    </div>
  );
}
