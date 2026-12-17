"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Hourglass,
  IndianRupee,
  Lock,
  Percent,
  RefreshCw,
  Send,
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
import { ApiError } from "@/lib/api";
import {
  downloadGmvExport,
  fetchFinanceOverview,
} from "@/lib/adminGmvApi";
import {
  formatCompactInrFromPaise,
  formatExactInrFromPaise,
} from "../utils/formatters";
import { isIsoWithinRange } from "../utils/overviewRange";
import {
  CommissionCategoryChart,
  GmvCommissionTrendChart,
} from "../shared/FinanceCharts";
import CategoryBreakdownModal from "./CategoryBreakdownModal";
import FinanceAlertBanner from "../shared/FinanceAlertBanner";
import FinanceFilterBar from "../shared/FinanceFilterBar";
import FinanceMetricGrid, { type FinanceMetricItem } from "../shared/FinanceMetricGrid";
import { FinanceConfirmationModal, FinanceModal } from "../shared/FinanceModal";
import FinancePageHeader from "../shared/FinancePageHeader";
import FinancePagination from "../shared/FinancePagination";
import FinanceStatusBadge, { type FinanceBadgeTone } from "../shared/FinanceStatusBadge";
import FinanceTabs, { type FinanceTabItem } from "../shared/FinanceTabs";
import styles from "../shared/FinanceShared.module.css";

type ActivityTabId = "payout_batches" | "transactions" | "refunds" | "settlement";

type LiveOverviewData = Awaited<ReturnType<typeof fetchFinanceOverview>>["overview"];
type LivePayoutRow = LiveOverviewData["payouts"][number];

const STATUS_OPTIONS = [
  { value: "all", label: "All Status" },
  { value: "pending", label: "Pending" },
  { value: "on_hold", label: "Flagged / On Hold" },
  { value: "processed", label: "Completed" },
  { value: "processing", label: "Processing" },
  { value: "failed", label: "Failed" },
] as const;

const METHOD_OPTIONS = [
  { value: "all", label: "All Methods" },
  { value: "Bank Transfer", label: "Bank Transfer" },
  { value: "Razorpay Payout", label: "Razorpay Payout" },
] as const;

const PAGE_SIZE = 5;

function getCurrentDefaultRange(): DateRangeValue {
  const end = new Date();
  const start = new Date(end.getTime() - 29 * 86_400_000);
  const toKey = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  };
  return { start: toKey(start), end: toKey(end) };
}

function formatDeltaBadge(pct: number | null | undefined): string | undefined {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return undefined;
  return `${pct >= 0 ? "+" : ""}${pct}%`;
}

function getPayoutStatusMeta(status: string): { label: string; tone: FinanceBadgeTone } {
  switch (status) {
    case "processed":
    case "paid":
      return { label: "Completed", tone: "success" };
    case "pending":
    case "queued":
      return { label: "Pending", tone: "warning" };
    case "on_hold":
      return { label: "Flagged", tone: "danger" };
    case "processing":
      return { label: "Processing", tone: "info" };
    default:
      return { label: "Failed", tone: "danger" };
  }
}

export default function FinanceOverview() {
  const defaultRange = useMemo(() => getCurrentDefaultRange(), []);
  const [overviewRange, setOverviewRange] = useState<DateRangeValue>(defaultRange);
  const [tableRange, setTableRange] = useState<DateRangeValue>(defaultRange);
  const [activeTab, setActiveTab] = useState<ActivityTabId>("payout_batches");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [methodFilter, setMethodFilter] = useState("all");
  const [page, setPage] = useState(1);

  const [overview, setOverview] = useState<LiveOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const [selectedPayout, setSelectedPayout] = useState<LivePayoutRow | null>(null);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    tone: "primary" | "danger" | "dark";
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError(null);
    try {
      const res = await fetchFinanceOverview({
        startDate: overviewRange.start,
        endDate: overviewRange.end,
      });
      setOverview(res.overview);
    } catch (err) {
      setOverview(null);
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Unable to load live finance overview.",
      );
    } finally {
      setLoading(false);
    }
  }, [overviewRange.start, overviewRange.end]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadOverview();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadOverview]);

  const overviewRangeLabel = useMemo(
    () => formatDateRangeLabel(overviewRange),
    [overviewRange],
  );

  const kpis = overview?.kpis;

  const metrics: FinanceMetricItem[] = [
    {
      id: "gmv",
      label: "Total GMV",
      value: kpis ? formatCompactInrFromPaise(kpis.totalGmvPaise) : "—",
      subtext: overviewRangeLabel,
      icon: IndianRupee,
      badgeText: formatDeltaBadge(kpis?.gmvGrowthPct),
      badgeTone: (kpis?.gmvGrowthPct ?? 0) >= 0 ? "success" : "danger",
    },
    {
      id: "commission",
      label: "Commission",
      value: kpis ? formatCompactInrFromPaise(kpis.commissionPaise) : "—",
      subtext:
        kpis?.avgCommissionRatePct !== null && kpis?.avgCommissionRatePct !== undefined
          ? `${kpis.avgCommissionRatePct}% avg rate`
          : "Rate unavailable",
      icon: Percent,
      badgeText: formatDeltaBadge(kpis?.commissionGrowthPct),
      badgeTone: "purple",
    },
    {
      id: "settled",
      label: "Settled",
      value: kpis ? formatCompactInrFromPaise(kpis.settledPaise) : "—",
      subtext: "Completed expert payouts",
      icon: CheckCircle2,
      badgeText: formatDeltaBadge(kpis?.settledGrowthPct),
      badgeTone: "success",
    },
    {
      id: "pending",
      label: "Pending",
      value: kpis ? formatCompactInrFromPaise(kpis.pendingPaise) : "—",
      subtext: "Unpaid customer balance",
      icon: Clock,
      badgeText: "Receivable",
      badgeTone: "warning",
    },
    {
      id: "pending_payouts",
      label: `Pending Payouts (${kpis?.pendingPayoutCount ?? 0})`,
      value: kpis ? formatCompactInrFromPaise(kpis.pendingPayoutAmountPaise) : "—",
      subtext: "Awaiting expert settlement",
      icon: Hourglass,
      badgeText: "Records",
      badgeTone: "warning",
    },
    {
      id: "refunds",
      label: "Refunds",
      value: kpis ? formatCompactInrFromPaise(kpis.refundsPaise) : "—",
      subtext:
        kpis?.refundRatePct !== null && kpis?.refundRatePct !== undefined
          ? `${kpis.refundRatePct}% refund rate`
          : "0% refund rate",
      icon: RefreshCw,
      badgeText: `${kpis?.openRefundCount ?? 0} Open`,
      badgeTone: "danger",
    },
    {
      id: "escrow",
      label: "In Escrow",
      value: kpis
        ? kpis.escrowAvailable
          ? formatCompactInrFromPaise(kpis.inEscrowPaise)
          : "Unavailable"
        : "—",
      subtext: `${kpis?.inEscrowCount ?? 0} held / dispute reserve`,
      icon: Lock,
      badgeText: "Held",
      badgeTone: "info",
    },
  ];

  const categoryOptions = useMemo(() => {
    const names = new Set<string>();
    for (const p of overview?.payouts ?? []) {
      if (p.expertCategory) names.add(p.expertCategory);
    }
    return [
      { value: "all", label: "All Categories" },
      ...[...names].sort().map((name) => ({ value: name, label: name })),
    ];
  }, [overview?.payouts]);

  const filteredPayouts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (overview?.payouts ?? []).filter((row) => {
      if (row.scheduledDateIso && !isIsoWithinRange(row.scheduledDateIso, tableRange)) return false;
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (categoryFilter !== "all" && row.expertCategory !== categoryFilter) return false;
      if (methodFilter !== "all" && row.method !== methodFilter) return false;
      if (q) {
        const hay = `${row.id} ${row.bookingId} ${row.expertName} ${row.expertCategory} ${row.methodDetail}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [overview?.payouts, search, statusFilter, categoryFilter, methodFilter, tableRange]);

  const filteredTransactions = useMemo(
    () =>
      (overview?.transactions ?? []).filter(
        (txn) => !txn.dateKey || isIsoWithinRange(txn.dateKey, tableRange),
      ),
    [overview?.transactions, tableRange],
  );

  const filteredRefunds = useMemo(
    () =>
      (overview?.refunds ?? []).filter(
        (rc) => !rc.requestedDateIso || isIsoWithinRange(rc.requestedDateIso, tableRange),
      ),
    [overview?.refunds, tableRange],
  );

  const settlementCards = overview?.settlementCards ?? [];

  const tabs: FinanceTabItem<ActivityTabId>[] = [
    { id: "payout_batches", label: "Payout Batches", count: filteredPayouts.length },
    { id: "transactions", label: "Transactions", count: filteredTransactions.length },
    { id: "refunds", label: "Refunds", count: filteredRefunds.length },
    { id: "settlement", label: "Settlement Status", count: settlementCards.length },
  ];

  const totalPages = Math.max(1, Math.ceil(filteredPayouts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedPayouts = filteredPayouts.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const openRefundCases = useMemo(
    () =>
      (overview?.refunds ?? []).filter((c) =>
        ["requested", "approved", "processing"].includes(c.status),
      ),
    [overview?.refunds],
  );

  const hasActiveFilters =
    Boolean(search) ||
    statusFilter !== "all" ||
    categoryFilter !== "all" ||
    methodFilter !== "all" ||
    tableRange.start !== defaultRange.start ||
    tableRange.end !== defaultRange.end;

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setCategoryFilter("all");
    setMethodFilter("all");
    setTableRange(defaultRange);
    setPage(1);
  };

  const handleExportReport = async () => {
    setExporting(true);
    try {
      await downloadGmvExport(
        { startDate: overviewRange.start, endDate: overviewRange.end },
        "csv",
      );
      setNotice(`Downloaded GMV financial report (${overviewRangeLabel}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to download financial report.");
    } finally {
      setExporting(false);
    }
  };

  const liveBadge = loading ? (
    <FinanceStatusBadge label="LOADING" tone="warning" showDot />
  ) : error || !overview ? (
    <FinanceStatusBadge label="UNAVAILABLE" tone="danger" />
  ) : (
    <FinanceStatusBadge label="LIVE DATA" tone="success" showDot />
  );

  return (
    <div className={styles.page}>
      <div className="container">
        <div className={styles.pageInner}>
          <FinancePageHeader
            title="Finance &"
            titleAccent="Payouts"
            accentPosition="end"
            badges={liveBadge}
            actions={
              <>
                <DateRangeCalendar
                  value={overviewRange}
                  defaultValue={defaultRange}
                  onChange={(next) => {
                    setOverviewRange(next);
                    setTableRange(next);
                    setPage(1);
                  }}
                  align="right"
                  ariaLabel="Select financial reporting period"
                />
                <button
                  type="button"
                  className={`${styles.btnSecondary} type-button`}
                  onClick={() => void handleExportReport()}
                  disabled={exporting || loading}
                  aria-label="Download financial report"
                  title="Download Report"
                >
                  <Download size={15} aria-hidden="true" />
                  <span>{exporting ? "Downloading..." : "Download Report"}</span>
                </button>
                <Link
                  href={ADMIN_FINANCE_PAYOUTS_HREF}
                  className={`${styles.btnDark} type-button`}
                >
                  <Send size={15} aria-hidden="true" />
                  <span>Manage Payouts</span>
                </Link>
              </>
            }
          />

          {error && (
            <FinanceAlertBanner
              variant="danger"
              title="Unable to load financial data"
              description={error}
              action={
                <button
                  type="button"
                  className={`${styles.btnSecondary} type-button`}
                  onClick={() => void loadOverview()}
                >
                  Retry
                </button>
              }
            />
          )}

          {notice && (
            <div className={styles.mockNoticeBar} role="status">
              <Typography as="span" variant="bodySm">
                {notice}
              </Typography>
            </div>
          )}

          <FinanceMetricGrid items={metrics} columns={7} />

          <section className={styles.chartsRow} aria-label="Financial analytics charts">
            <GmvCommissionTrendChart
              data={overview?.trendSeries ?? []}
              subtitle={`Daily breakdown · ${overviewRangeLabel}`}
            />
            <CommissionCategoryChart
              categories={overview?.categories ?? []}
              onViewAllCategories={() => setCategoryModalOpen(true)}
            />
          </section>

          <section aria-label="Financial activity workspace" className={styles.pageInner}>
            <div className={styles.headerRow}>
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
                  searchPlaceholder="Search expert, booking ID, reference..."
                  searchAriaLabel="Search payout records"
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
                      options: categoryOptions,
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
                      defaultValue={defaultRange}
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
                          <th className="type-label">Expert / Booking</th>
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
                                {hasActiveFilters && (
                                  <button
                                    type="button"
                                    className={`${styles.btnSecondary} type-button`}
                                    onClick={resetFilters}
                                  >
                                    Reset Filters
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ) : (
                          paginatedPayouts.map((row) => {
                            const statusMeta = getPayoutStatusMeta(row.status);
                            const initials = row.expertName
                              .split(" ")
                              .map((part) => part[0])
                              .slice(0, 2)
                              .join("");

                            return (
                              <tr key={row.id}>
                                <td>
                                  <div className={styles.personCell}>
                                    <span className={`${styles.avatarCircle} type-caption`} aria-hidden="true">
                                      {initials || "EX"}
                                    </span>
                                    <div className={styles.cellStack}>
                                      <div className={styles.cellInline}>
                                        <Typography as="span" variant="button">
                                          {row.expertName}
                                        </Typography>
                                        <FinanceStatusBadge
                                          label={row.kycVerified ? "KYC" : "Pending KYC"}
                                          tone={row.kycVerified ? "success" : "warning"}
                                        />
                                      </div>
                                      <Typography as="span" variant="bodySm" className={styles.mutedText}>
                                        {row.expertCategory}
                                      </Typography>
                                      <Typography as="span" variant="mono" className={styles.mutedText}>
                                        {row.bookingId.slice(0, 8)}…
                                      </Typography>
                                    </div>
                                  </div>
                                </td>
                                <td>
                                  <div className={styles.cellStack}>
                                    <Typography as="span" variant="body">{row.method}</Typography>
                                    <Typography as="span" variant="mono" className={styles.mutedText}>
                                      {row.methodDetail}
                                    </Typography>
                                  </div>
                                </td>
                                <td>
                                  <Typography as="span" variant="numeric">
                                    {formatExactInrFromPaise(row.totalAmountPaise)}
                                  </Typography>
                                </td>
                                <td>
                                  <div className={styles.cellStack}>
                                    <Typography as="span" variant="numeric">
                                      {formatExactInrFromPaise(row.commissionPaise)}
                                    </Typography>
                                    <Typography as="span" variant="caption" className={styles.mutedText}>
                                      {row.commissionRate}% platform fee
                                    </Typography>
                                  </div>
                                </td>
                                <td>
                                  <Typography as="span" variant="body">{row.scheduledDate}</Typography>
                                </td>
                                <td>
                                  <FinanceStatusBadge label={statusMeta.label} tone={statusMeta.tone} showDot />
                                </td>
                                <td>
                                  <div className={styles.actionsCell}>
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
                    itemLabel="payout records"
                    onPageChange={setPage}
                  />
                </div>
              </div>
            )}

            {activeTab === "transactions" && (
              <div className={styles.pageInner}>
                <div className={styles.headerRow} style={{ alignItems: "center" }}>
                  <Typography as="p" variant="bodySm" className={styles.mutedText}>
                    Showing recent gateway transactions. Open Payment Transactions for full reconciliation controls.
                  </Typography>
                  <Link
                    href={ADMIN_FINANCE_TRANSACTIONS_HREF}
                    className={`type-action-link ${styles.viewAllActionBtn}`}
                  >
                    <span>Open Payment Transactions</span>
                    <ArrowRight size={14} aria-hidden="true" />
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
                                  tone={txn.settlementStatus === "settled" ? "success" : "warning"}
                                />
                              </td>
                              <td>
                                <FinanceStatusBadge
                                  label={txn.status.toUpperCase()}
                                  tone={txn.status === "success" ? "success" : txn.status === "failed" ? "danger" : "warning"}
                                />
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {activeTab === "refunds" && (
              <div className={styles.pageInner}>
                <div className={styles.headerRow} style={{ alignItems: "center" }}>
                  <Typography as="p" variant="bodySm" className={styles.mutedText}>
                    Showing recent refund records. Open Refund Management to review outcomes.
                  </Typography>
                  <Link
                    href={ADMIN_FINANCE_REFUNDS_HREF}
                    className={`type-action-link ${styles.viewAllActionBtn}`}
                  >
                    <span>Open Refund Management</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
                <div className={styles.tablePanel}>
                  <div className={styles.tableScroll}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th className="type-label">Refund ID</th>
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
                                  No refund records in the selected date range.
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
                                  tone={rc.status === "success" ? "success" : rc.status === "failed" ? "danger" : "warning"}
                                />
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {activeTab === "settlement" && (
              <div className={styles.pageInner}>
                <div className={styles.headerRow} style={{ alignItems: "center" }}>
                  <Typography as="p" variant="bodySm" className={styles.mutedText}>
                    Current settlement distribution across captured collections and expert payouts.
                  </Typography>
                  <Link
                    href={ADMIN_FINANCE_PAYOUTS_HREF}
                    className={`type-action-link ${styles.viewAllActionBtn}`}
                  >
                    <span>Open Payout Management</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
                <div className={`${styles.metricGrid} ${styles.metricGridCols4}`}>
                  {settlementCards.map((card) => (
                    <div key={card.id} className={styles.detailItem}>
                      <div className={styles.metricCardHeader}>
                        <Typography as="span" variant="label">{card.label}</Typography>
                        <FinanceStatusBadge label={card.statusLabel} tone={card.tone} />
                      </div>
                      <Typography as="p" variant="metric">
                        {formatCompactInrFromPaise(card.amountPaise)}
                      </Typography>
                      <Typography as="span" variant="bodySm" className={styles.mutedText}>
                        {card.count} records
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
                  {openRefundCases.length} active refund(s) requiring review or processing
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
                      <th className="type-label">Refund ID</th>
                      <th className="type-label">User / Expert</th>
                      <th className="type-label">Amount</th>
                      <th className="type-label">Reason</th>
                      <th className="type-label">Status</th>
                      <th className="type-label">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {openRefundCases.length === 0 ? (
                      <tr>
                        <td colSpan={6}>
                          <div className={styles.emptyState}>
                            <Typography as="p" variant="body">
                              No open refund cases at this time.
                            </Typography>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      openRefundCases.map((rc) => (
                        <tr key={rc.id}>
                          <td>
                            <div className={styles.cellStack}>
                              <Typography as="span" variant="mono">{rc.id}</Typography>
                              <Typography as="span" variant="bodySm">{rc.bookingTitle}</Typography>
                            </div>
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
                            <Typography as="span" variant="bodySm">{rc.reason}</Typography>
                          </td>
                          <td>
                            <FinanceStatusBadge
                              label={rc.status.toUpperCase()}
                              tone="warning"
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
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <FinanceModal
            isOpen={Boolean(selectedPayout)}
            onClose={() => setSelectedPayout(null)}
            title={selectedPayout ? `Payout Details — ${selectedPayout.id.slice(0, 8)}…` : "Payout Details"}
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
                  <Typography as="span" variant="label">Expert</Typography>
                  <Typography as="span" variant="body">{selectedPayout.expertName}</Typography>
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
            categories={overview?.categories ?? []}
          />

          <FinanceConfirmationModal
            isOpen={Boolean(confirmAction)}
            onClose={() => setConfirmAction(null)}
            onConfirm={() => {
              if (confirmAction) {
                setNotice(`Action "${confirmAction.title}" recorded.`);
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
