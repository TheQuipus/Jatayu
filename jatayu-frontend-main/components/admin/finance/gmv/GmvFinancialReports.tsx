"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft,
  BadgePercent,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  IndianRupee,
  Landmark,
  Receipt,
  RefreshCw,
  Scale,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from "lucide-react";
import Typography from "@/components/ui/Typography";
import { ADMIN_FINANCE_HREF } from "@/lib/adminDashboard";
import { ApiError } from "@/lib/api";
import {
  downloadGmvExport,
  fetchBookingFinancialDetails,
  fetchFinancialAuditLogs,
  fetchGmvBreakdown,
  fetchGmvSummary,
  fetchGmvTransactions,
  fetchReconciliationExceptions,
  resolveReconciliationException,
  runReconciliationCheck,
  type FinancialAuditLogRow,
  type GmvBreakdownResponse,
  type GmvFilterParams,
  type GmvSummary,
  type GmvTransactionRow,
  type ReconciliationExceptionRow,
} from "@/lib/adminGmvApi";
import FinanceAlertBanner from "../shared/FinanceAlertBanner";
import FinanceFilterBar from "../shared/FinanceFilterBar";
import FinanceMetricGrid, { type FinanceMetricItem } from "../shared/FinanceMetricGrid";
import { FinanceModal } from "../shared/FinanceModal";
import FinancePageHeader from "../shared/FinancePageHeader";
import FinancePagination from "../shared/FinancePagination";
import FinanceStatusBadge, { type FinanceBadgeTone } from "../shared/FinanceStatusBadge";
import FinanceTabs, { type FinanceTabItem } from "../shared/FinanceTabs";
import { formatExactInrFromPaise } from "../utils/formatters";
import sharedStyles from "../shared/FinanceShared.module.css";
import styles from "./GmvFinancialReports.module.css";

type ActiveTab = "transactions" | "reconciliation" | "audit";

const PAYMENT_MODEL_OPTIONS = [
  { value: "all", label: "All Payment Models" },
  { value: "single", label: "Single Payment" },
  { value: "multi_stage", label: "Multi-Stage" },
] as const;

const PAYMENT_STATUS_OPTIONS = [
  { value: "all", label: "All Payment Statuses" },
  { value: "paid", label: "Paid" },
  { value: "paid_with_credits", label: "Paid with Credits" },
  { value: "pending", label: "Pending" },
  { value: "failed", label: "Failed" },
  { value: "refunded", label: "Refunded" },
  { value: "partially_refunded", label: "Partially Refunded" },
] as const;

const REFUND_STATUS_OPTIONS = [
  { value: "all", label: "All Refund Statuses" },
  { value: "none", label: "No Refund" },
  { value: "success", label: "Refunded" },
  { value: "processing", label: "Processing" },
  { value: "failed", label: "Failed" },
] as const;

const PAYOUT_STATUS_OPTIONS = [
  { value: "all", label: "All Payout Statuses" },
  { value: "queued", label: "Queued" },
  { value: "on_hold", label: "On Hold" },
  { value: "processing", label: "Processing" },
  { value: "paid", label: "Paid" },
  { value: "failed", label: "Failed" },
] as const;

const SORT_OPTIONS = [
  { value: "finalizedAt:desc", label: "Newest First" },
  { value: "finalizedAt:asc", label: "Oldest First" },
  { value: "grossGmvPaise:desc", label: "Gross GMV: High–Low" },
  { value: "netGmvPaise:desc", label: "Net GMV: High–Low" },
  { value: "totalCollectedPaise:desc", label: "Collected: High–Low" },
] as const;

const RECON_STATUS_OPTIONS = [
  { value: "open", label: "Open Exceptions" },
  { value: "resolved", label: "Resolved" },
  { value: "ignored", label: "Ignored" },
  { value: "all", label: "All Exceptions" },
] as const;

function formatMoney(paise: number, currency = "INR"): string {
  if (!currency || currency === "INR") {
    return formatExactInrFromPaise(paise);
  }
  const amount = Number(paise || 0) / 100;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return formatExactInrFromPaise(paise);
  }
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getStatusTone(status: string): FinanceBadgeTone {
  const s = String(status || "").toLowerCase();
  if (["paid", "paid_with_credits", "success", "resolved", "recognised"].includes(s)) return "success";
  if (["failed", "refund_failed", "open", "high"].includes(s)) return "danger";
  if (["pending", "processing", "on_hold", "partially_refunded", "partially_adjusted", "queued"].includes(s)) {
    return "warning";
  }
  return "neutral";
}

export default function GmvFinancialReports() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("transactions");

  // Filters
  const [search, setSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [paymentModel, setPaymentModel] = useState("all");
  const [paymentStatus, setPaymentStatus] = useState("all");
  const [refundStatus, setRefundStatus] = useState("all");
  const [payoutStatus, setPayoutStatus] = useState("all");
  const [sortValue, setSortValue] = useState("finalizedAt:desc");
  const [page, setPage] = useState(1);

  // Data states
  const [summary, setSummary] = useState<GmvSummary | null>(null);
  const [transactions, setTransactions] = useState<GmvTransactionRow[]>([]);
  const [totalTxns, setTotalTxns] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [breakdown, setBreakdown] = useState<GmvBreakdownResponse["breakdown"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);
  const [exporting, setExporting] = useState<"csv" | "excel" | null>(null);

  // Detail modal
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<Awaited<ReturnType<typeof fetchBookingFinancialDetails>> | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Reconciliation & Audit
  const [exceptions, setExceptions] = useState<ReconciliationExceptionRow[]>([]);
  const [exceptionsTotal, setExceptionsTotal] = useState(0);
  const [reconStatusFilter, setReconStatusFilter] = useState("open");
  const [reconSearch, setReconSearch] = useState("");
  const [reconPage, setReconPage] = useState(1);
  const [reconTotalPages, setReconTotalPages] = useState(1);
  const [reconLoading, setReconLoading] = useState(false);
  const [reconFeedback, setReconFeedback] = useState<string | null>(null);

  const [auditLogs, setAuditLogs] = useState<FinancialAuditLogRow[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditSearch, setAuditSearch] = useState("");
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotalPages, setAuditTotalPages] = useState(1);
  const [auditLoading, setAuditLoading] = useState(false);

  const buildFilterParams = useCallback((): GmvFilterParams => {
    const [sortBy, sortOrder] = sortValue.split(":");
    return {
      search: search.trim() || undefined,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      paymentModel,
      paymentStatus,
      refundStatus,
      payoutStatus,
      sortBy: sortBy || "finalizedAt",
      sortOrder: (sortOrder as "asc" | "desc") || "desc",
      page,
      limit: 20,
    };
  }, [search, startDate, endDate, paymentModel, paymentStatus, refundStatus, payoutStatus, sortValue, page]);

  const loadGmvData = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError(null);
    setUnauthorized(false);
    const params = buildFilterParams();
    try {
      const [sumRes, txnRes, brkRes] = await Promise.all([
        fetchGmvSummary(params),
        fetchGmvTransactions(params),
        fetchGmvBreakdown(params),
      ]);
      setSummary(sumRes.summary);
      setTransactions(txnRes.transactions);
      setTotalTxns(txnRes.total);
      setTotalPages(txnRes.totalPages);
      setBreakdown(brkRes.breakdown);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setUnauthorized(true);
      } else {
        setError(err instanceof Error ? err.message : "Unable to load GMV financial reports.");
      }
    } finally {
      setLoading(false);
    }
  }, [buildFilterParams]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadGmvData();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadGmvData]);

  const loadReconciliation = useCallback(async () => {
    await Promise.resolve();
    setReconLoading(true);
    try {
      const res = await fetchReconciliationExceptions(reconStatusFilter, reconPage);
      setExceptions(res.exceptions);
      setExceptionsTotal(res.total);
      setReconTotalPages(res.totalPages);
    } catch (err) {
      setReconFeedback(err instanceof Error ? err.message : "Failed to load reconciliation exceptions.");
    } finally {
      setReconLoading(false);
    }
  }, [reconStatusFilter, reconPage]);

  const loadAuditLogs = useCallback(async () => {
    await Promise.resolve();
    setAuditLoading(true);
    try {
      const res = await fetchFinancialAuditLogs(auditPage, "all");
      setAuditLogs(res.logs);
      setAuditTotal(res.total);
      setAuditTotalPages(res.totalPages);
    } finally {
      setAuditLoading(false);
    }
  }, [auditPage]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      if (activeTab === "reconciliation") void loadReconciliation();
      if (activeTab === "audit") void loadAuditLogs();
    }, 0);
    return () => window.clearTimeout(id);
  }, [activeTab, loadReconciliation, loadAuditLogs]);

  const handleExport = async (format: "csv" | "excel") => {
    setExporting(format);
    try {
      await downloadGmvExport(buildFilterParams(), format);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    } finally {
      setExporting(null);
    }
  };

  const openTransactionDetail = async (bookingId: string) => {
    setSelectedBookingId(bookingId);
    setDetailData(null);
    setDetailLoading(true);
    try {
      const res = await fetchBookingFinancialDetails(bookingId);
      setDetailData(res);
    } catch {
      setDetailData(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleRunReconciliation = async () => {
    setReconLoading(true);
    setReconFeedback(null);
    try {
      const res = await runReconciliationCheck();
      setReconFeedback(
        `Checked ${res.summary.checkedSnapshots} snapshots and ${res.summary.checkedPaidBookings} paid bookings. Created ${res.summary.newExceptionsCreated} new exception(s).`,
      );
      await loadReconciliation();
    } catch (err) {
      setReconFeedback(err instanceof Error ? err.message : "Reconciliation run failed.");
    } finally {
      setReconLoading(false);
    }
  };

  const handleResolveException = async (exceptionId: string, status: "resolved" | "ignored") => {
    const notes = window.prompt(`Enter ${status} notes:`) || `Marked ${status} by Admin`;
    await resolveReconciliationException(exceptionId, { status, resolutionNotes: notes });
    await loadReconciliation();
  };

  const resetTransactionFilters = () => {
    setSearch("");
    setStartDate("");
    setEndDate("");
    setPaymentModel("all");
    setPaymentStatus("all");
    setRefundStatus("all");
    setPayoutStatus("all");
    setSortValue("finalizedAt:desc");
    setPage(1);
  };

  const hasActiveTxnFilters = Boolean(
    search.trim()
    || startDate
    || endDate
    || paymentModel !== "all"
    || paymentStatus !== "all"
    || refundStatus !== "all"
    || payoutStatus !== "all"
    || sortValue !== "finalizedAt:desc",
  );

  const kpiItems: FinanceMetricItem[] = useMemo(() => {
    const c = summary?.currency || "INR";
    return [
      {
        id: "gross-gmv",
        label: "Gross GMV",
        value: summary ? formatMoney(summary.grossGmvPaise, c) : "—",
        subtext: `${summary?.recognisedCount ?? 0} recognised bookings`,
        icon: TrendingUp,
      },
      {
        id: "net-gmv",
        label: "Net GMV",
        value: summary ? formatMoney(summary.netGmvPaise, c) : "—",
        subtext: "After discounts & service refunds",
        icon: Scale,
      },
      {
        id: "total-collection",
        label: "Total Collection",
        value: summary ? formatMoney(summary.totalCollectionPaise, c) : "—",
        subtext: `Net collected ${summary ? formatMoney(summary.netCollectionPaise, c) : "—"}`,
        icon: IndianRupee,
      },
      {
        id: "discounts",
        label: "Discounts",
        value: summary ? formatMoney(summary.totalDiscountsPaise, c) : "—",
        subtext: summary
          ? `Quipus ${formatMoney(summary.quipusDiscountsPaise, c)} · Expert ${formatMoney(summary.expertDiscountsPaise, c)}`
          : "Quipus & Expert split",
        icon: BadgePercent,
      },
      {
        id: "customer-tax",
        label: "Customer Tax",
        value: summary ? formatMoney(summary.customerTaxPaise, c) : "—",
        subtext: "Collected GST / customer tax",
        icon: Receipt,
      },
      {
        id: "platform-commission",
        label: "Platform Commission",
        value: summary ? formatMoney(summary.platformCommissionPaise, c) : "—",
        subtext: "Earned platform commission",
        icon: Landmark,
      },
      {
        id: "commission-gst",
        label: "Commission GST",
        value: summary ? formatMoney(summary.commissionGstPaise, c) : "—",
        subtext: "Tracked separately from revenue",
        icon: FileText,
      },
      {
        id: "expert-payable",
        label: "Expert Payable",
        value: summary ? formatMoney(summary.expertPayablePaise, c) : "—",
        subtext: "Contractual expert allocation",
        icon: Wallet,
      },
      {
        id: "refunds",
        label: "Refunds",
        value: summary ? formatMoney(summary.refundsPaise, c) : "—",
        subtext: summary
          ? `Service ${formatMoney(summary.refundedServiceValuePaise, c)} · Tax ${formatMoney(summary.refundedCustomerTaxPaise, c)}`
          : "Processed customer refunds",
        icon: ArrowDownLeft,
      },
      {
        id: "pending-payouts",
        label: "Pending Payouts",
        value: summary ? formatMoney(summary.pendingPayoutsPaise, c) : "—",
        subtext: "Queued, held, or processing",
        icon: Clock,
      },
      {
        id: "completed-payouts",
        label: "Completed Payouts",
        value: summary ? formatMoney(summary.completedPayoutsPaise, c) : "—",
        subtext: "Settled expert transfers",
        icon: CheckCircle2,
      },
    ];
  }, [summary]);

  const tabs: FinanceTabItem<ActiveTab>[] = [
    { id: "transactions", label: "Transactions & Breakdown", count: totalTxns },
    { id: "reconciliation", label: "Reconciliation Exceptions", count: exceptionsTotal },
    { id: "audit", label: "Financial Audit Logs", count: auditTotal },
  ];

  const filteredExceptions = useMemo(() => {
    const q = reconSearch.trim().toLowerCase();
    if (!q) return exceptions;
    return exceptions.filter((ex) =>
      [ex.exceptionType, ex.bookingId || "", ex.description, ex.status, ex.severity]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [exceptions, reconSearch]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter((log) =>
      [log.entityType, log.eventType, log.actorRole, log.bookingId || "", log.reason || "", log.transactionReference || ""]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [auditLogs, auditSearch]);

  if (unauthorized) {
    return (
      <div className={sharedStyles.page}>
        <div className="container">
          <div className={sharedStyles.pageInner}>
            <FinanceAlertBanner
              variant="danger"
              title="Unauthorized"
              description="You do not have permission to view GMV & Financial Reports."
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={sharedStyles.page}>
      <div className="container">
        <div className={sharedStyles.pageInner}>
        <FinancePageHeader
          breadcrumbs={[
            { label: "Finance & Payouts", href: ADMIN_FINANCE_HREF },
            { label: "GMV & Financial Reports" },
          ]}
          title="GMV &"
          titleAccent="Financial Reports"
          accentPosition="end"
          actions={
            <>
              <button
                type="button"
                className={`${sharedStyles.btnSecondary} type-button`}
                onClick={() => void handleExport("csv")}
                disabled={exporting !== null}
              >
                <Download size={15} aria-hidden="true" />
                <span>{exporting === "csv" ? "Downloading..." : "Download CSV"}</span>
              </button>
              <button
                type="button"
                className={`${sharedStyles.btnPrimary} type-button`}
                onClick={() => void handleExport("excel")}
                disabled={exporting !== null}
              >
                <Download size={15} aria-hidden="true" />
                <span>{exporting === "excel" ? "Downloading..." : "Download Excel"}</span>
              </button>
            </>
          }
        />

        {error && (
          <FinanceAlertBanner
            variant="danger"
            title="Unable to load GMV reports"
            description={error}
            action={
              <button
                type="button"
                className={`${sharedStyles.btnSecondary} type-button`}
                onClick={() => void loadGmvData()}
              >
                Retry
              </button>
            }
          />
        )}

        {summary?.multiCurrencyWarning && (
          <FinanceAlertBanner
            variant="warning"
            title="Multiple currencies detected"
            description={`Records include ${summary.currenciesDetected.join(", ")}. Totals are not FX-converted.`}
          />
        )}

        {loading && !summary ? (
          <section aria-label="Loading financial metrics" className={`${sharedStyles.metricGrid} ${sharedStyles.metricGridCols6}`}>
            {Array.from({ length: 11 }).map((_, idx) => (
              <div key={idx} className={styles.skeletonCard} />
            ))}
          </section>
        ) : (
          <FinanceMetricGrid items={kpiItems} columns={6} />
        )}

        <FinanceTabs
          tabs={tabs}
          activeTab={activeTab}
          onChange={setActiveTab}
          ariaLabel="GMV reporting sections"
        />

        {activeTab === "transactions" && (
          <>
            <FinanceFilterBar
              searchValue={search}
              onSearchChange={(val) => {
                setSearch(val);
                setPage(1);
              }}
              searchPlaceholder="Search booking ID, seeker, expert, discount..."
              searchAriaLabel="Search GMV transactions"
              dropdowns={[
                {
                  id: "gmv-payment-model",
                  ariaLabel: "Payment model",
                  placeholder: "Payment Model",
                  options: PAYMENT_MODEL_OPTIONS,
                  value: paymentModel,
                  onChange: (val) => { setPaymentModel(val); setPage(1); },
                },
                {
                  id: "gmv-payment-status",
                  ariaLabel: "Payment status",
                  placeholder: "Payment Status",
                  options: PAYMENT_STATUS_OPTIONS,
                  value: paymentStatus,
                  onChange: (val) => { setPaymentStatus(val); setPage(1); },
                },
                {
                  id: "gmv-refund-status",
                  ariaLabel: "Refund status",
                  placeholder: "Refund Status",
                  options: REFUND_STATUS_OPTIONS,
                  value: refundStatus,
                  onChange: (val) => { setRefundStatus(val); setPage(1); },
                },
                {
                  id: "gmv-payout-status",
                  ariaLabel: "Payout status",
                  placeholder: "Payout Status",
                  options: PAYOUT_STATUS_OPTIONS,
                  value: payoutStatus,
                  onChange: (val) => { setPayoutStatus(val); setPage(1); },
                },
                {
                  id: "gmv-sort",
                  ariaLabel: "Sort transactions",
                  placeholder: "Sort",
                  options: SORT_OPTIONS,
                  value: sortValue,
                  onChange: (val) => { setSortValue(val); setPage(1); },
                },
              ]}
              trailingControl={
                <div className={styles.dateRangeWrap} aria-label="Date range filter">
                  <Calendar size={14} aria-hidden="true" />
                  <input
                    type="date"
                    aria-label="Start date"
                    className={styles.dateInput}
                    value={startDate}
                    onChange={(e) => { setStartDate(e.target.value); setPage(1); }}
                  />
                  <span className={styles.dateSep}>–</span>
                  <input
                    type="date"
                    aria-label="End date"
                    className={styles.dateInput}
                    value={endDate}
                    onChange={(e) => { setEndDate(e.target.value); setPage(1); }}
                  />
                </div>
              }
              onReset={resetTransactionFilters}
              hasActiveFilters={hasActiveTxnFilters}
            />

            <div className={sharedStyles.tablePanel}>
              <div className={sharedStyles.tableScroll}>
                <table className={sharedStyles.table}>
                  <thead>
                    <tr>
                      <th className="type-label">Booking ID</th>
                      <th className="type-label">Seeker</th>
                      <th className="type-label">Expert</th>
                      <th className="type-label">Category</th>
                      <th className="type-label">Session Type</th>
                      <th className={`type-label ${styles.numCell}`}>Original Value</th>
                      <th className="type-label">Discount</th>
                      <th className={`type-label ${styles.numCell}`}>Quipus Disc.</th>
                      <th className={`type-label ${styles.numCell}`}>Expert Disc.</th>
                      <th className={`type-label ${styles.numCell}`}>Total Disc.</th>
                      <th className={`type-label ${styles.numCell}`}>Taxable</th>
                      <th className={`type-label ${styles.numCell}`}>Cust. Tax</th>
                      <th className={`type-label ${styles.numCell}`}>Paid</th>
                      <th className={`type-label ${styles.numCell}`}>Commission</th>
                      <th className={`type-label ${styles.numCell}`}>Comm. GST</th>
                      <th className={`type-label ${styles.numCell}`}>Expert Payable</th>
                      <th className={`type-label ${styles.numCell}`}>Refund</th>
                      <th className={`type-label ${styles.numCell}`}>Net GMV</th>
                      <th className="type-label">Payment</th>
                      <th className="type-label">Refund</th>
                      <th className="type-label">Payout</th>
                      <th className="type-label">Finalized</th>
                      <th className="type-label">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr>
                        <td colSpan={23}>
                          <div className={sharedStyles.emptyState}>
                            <Typography as="p" variant="body">Loading GMV financial transactions...</Typography>
                          </div>
                        </td>
                      </tr>
                    ) : transactions.length === 0 ? (
                      <tr>
                        <td colSpan={23}>
                          <div className={sharedStyles.emptyState}>
                            <Typography as="p" variant="body">
                              No matching financial transactions found.
                            </Typography>
                            {hasActiveTxnFilters && (
                              <button
                                type="button"
                                className={`${sharedStyles.btnSecondary} type-button`}
                                onClick={resetTransactionFilters}
                              >
                                Clear Filters
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ) : (
                      transactions.map((row) => (
                        <tr key={row.snapshotId}>
                          <td>
                            <Typography as="span" variant="mono">{row.bookingId.slice(0, 8)}…</Typography>
                          </td>
                          <td>
                            <Typography as="span" variant="body">{row.seekerName}</Typography>
                          </td>
                          <td>
                            <Typography as="span" variant="body">{row.expertName}</Typography>
                          </td>
                          <td>
                            <Typography as="span" variant="bodySm">{row.categoryName}</Typography>
                          </td>
                          <td>
                            <Typography as="span" variant="bodySm">{row.sessionTypeName}</Typography>
                          </td>
                          <td className={styles.numCell}>
                            <Typography as="span" variant="numeric">{formatMoney(row.grossGmvPaise, row.currency)}</Typography>
                          </td>
                          <td>
                            <Typography as="span" variant="bodySm">{row.selectedDiscountName || "—"}</Typography>
                          </td>
                          <td className={styles.numCell}>
                            <Typography as="span" variant="numeric">{formatMoney(row.quipusDiscountPaise, row.currency)}</Typography>
                          </td>
                          <td className={styles.numCell}>
                            <Typography as="span" variant="numeric">{formatMoney(row.expertDiscountPaise, row.currency)}</Typography>
                          </td>
                          <td className={styles.numCell}>
                            <Typography as="span" variant="numeric">{formatMoney(row.totalDiscountPaise, row.currency)}</Typography>
                          </td>
                          <td className={styles.numCell}>
                            <Typography as="span" variant="numeric">{formatMoney(row.taxableAmountPaise, row.currency)}</Typography>
                          </td>
                          <td className={styles.numCell}>
                            <Typography as="span" variant="numeric">{formatMoney(row.customerTaxPaise, row.currency)}</Typography>
                          </td>
                          <td className={styles.numCell}>
                            <Typography as="span" variant="numeric">{formatMoney(row.totalCollectedPaise, row.currency)}</Typography>
                          </td>
                          <td className={styles.numCell}>
                            <Typography as="span" variant="numeric">{formatMoney(row.platformCommissionPaise, row.currency)}</Typography>
                          </td>
                          <td className={styles.numCell}>
                            <Typography as="span" variant="numeric">{formatMoney(row.commissionGstPaise, row.currency)}</Typography>
                          </td>
                          <td className={styles.numCell}>
                            <Typography as="span" variant="numeric">{formatMoney(row.expertPayablePaise, row.currency)}</Typography>
                          </td>
                          <td className={styles.numCell}>
                            <Typography as="span" variant="numeric">{formatMoney(row.totalRefundedPaise, row.currency)}</Typography>
                          </td>
                          <td className={styles.numCell}>
                            <Typography as="span" variant="numeric"><strong>{formatMoney(row.netGmvPaise, row.currency)}</strong></Typography>
                          </td>
                          <td>
                            <FinanceStatusBadge label={row.paymentStatus} tone={getStatusTone(row.paymentStatus)} showDot />
                          </td>
                          <td>
                            <FinanceStatusBadge label={row.refundStatus} tone={getStatusTone(row.refundStatus)} />
                          </td>
                          <td>
                            <FinanceStatusBadge label={row.payoutStatus} tone={getStatusTone(row.payoutStatus)} />
                          </td>
                          <td>
                            <Typography as="span" variant="caption" className={sharedStyles.mutedText}>
                              {formatDate(row.finalizedAt)}
                            </Typography>
                          </td>
                          <td>
                            <button
                              type="button"
                              className={sharedStyles.btnIconOnly}
                              onClick={() => void openTransactionDetail(row.bookingId)}
                              aria-label={`View financial breakdown for ${row.bookingId}`}
                            >
                              <Eye size={15} aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <FinancePagination
                page={page}
                totalPages={totalPages}
                totalItems={totalTxns}
                shownCount={transactions.length}
                itemLabel="transactions"
                onPageChange={setPage}
              />
            </div>

            {breakdown && (
              <div className={sharedStyles.chartsRow}>
                <section className={sharedStyles.panel}>
                  <div className={sharedStyles.panelHeader}>
                    <div>
                      <Typography as="h2" variant="cardTitle" className={sharedStyles.panelTitle}>
                        GMV by Category
                      </Typography>
                      <Typography as="p" variant="caption" className={sharedStyles.panelSubtitle}>
                        Net GMV grouped by professional category
                      </Typography>
                    </div>
                  </div>
                  <div className={styles.breakdownList}>
                    {breakdown.byCategory.length === 0 ? (
                      <Typography as="p" variant="bodySm" className={sharedStyles.mutedText}>
                        No category data for selected filters.
                      </Typography>
                    ) : (
                      breakdown.byCategory.map((item) => (
                        <div key={item.key} className={styles.breakdownRow}>
                          <div className={sharedStyles.cellStack}>
                            <Typography as="span" variant="button">{item.label}</Typography>
                            <Typography as="span" variant="caption" className={sharedStyles.mutedText}>
                              {item.bookings.toLocaleString("en-IN")} booking(s)
                            </Typography>
                          </div>
                          <Typography as="span" variant="numeric">
                            {formatExactInrFromPaise(item.netGmvPaise)}
                          </Typography>
                        </div>
                      ))
                    )}
                  </div>
                </section>

                <section className={sharedStyles.panel}>
                  <div className={sharedStyles.panelHeader}>
                    <div>
                      <Typography as="h2" variant="cardTitle" className={sharedStyles.panelTitle}>
                        GMV by Session Type
                      </Typography>
                      <Typography as="p" variant="caption" className={sharedStyles.panelSubtitle}>
                        Net GMV grouped by consultation format
                      </Typography>
                    </div>
                  </div>
                  <div className={styles.breakdownList}>
                    {breakdown.bySessionType.length === 0 ? (
                      <Typography as="p" variant="bodySm" className={sharedStyles.mutedText}>
                        No session type data for selected filters.
                      </Typography>
                    ) : (
                      breakdown.bySessionType.map((item) => (
                        <div key={item.key} className={styles.breakdownRow}>
                          <div className={sharedStyles.cellStack}>
                            <Typography as="span" variant="button">{item.label}</Typography>
                            <Typography as="span" variant="caption" className={sharedStyles.mutedText}>
                              {item.bookings.toLocaleString("en-IN")} booking(s)
                            </Typography>
                          </div>
                          <Typography as="span" variant="numeric">
                            {formatExactInrFromPaise(item.netGmvPaise)}
                          </Typography>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            )}
          </>
        )}

        {activeTab === "reconciliation" && (
          <>
            {reconFeedback && (
              <FinanceAlertBanner
                variant="warning"
                title="Reconciliation Status"
                description={reconFeedback}
                onDismiss={() => setReconFeedback(null)}
              />
            )}

            <FinanceFilterBar
              searchValue={reconSearch}
              onSearchChange={setReconSearch}
              searchPlaceholder="Search exception type, booking ID, description..."
              searchAriaLabel="Search reconciliation exceptions"
              dropdowns={[
                {
                  id: "recon-status-filter",
                  ariaLabel: "Reconciliation status",
                  placeholder: "Status",
                  options: RECON_STATUS_OPTIONS,
                  value: reconStatusFilter,
                  onChange: (val) => { setReconStatusFilter(val); setReconPage(1); },
                },
              ]}
              trailingControl={
                <button
                  type="button"
                  className={`${sharedStyles.btnPrimary} type-button`}
                  onClick={() => void handleRunReconciliation()}
                  disabled={reconLoading}
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  <span>Run Reconciliation Check</span>
                </button>
              }
            />

            <div className={sharedStyles.tablePanel}>
              <div className={sharedStyles.tableScroll}>
                <table className={sharedStyles.table}>
                  <thead>
                    <tr>
                      <th className="type-label">Type</th>
                      <th className="type-label">Severity</th>
                      <th className="type-label">Booking</th>
                      <th className="type-label">Description</th>
                      <th className={`type-label ${styles.numCell}`}>Expected</th>
                      <th className={`type-label ${styles.numCell}`}>Actual</th>
                      <th className="type-label">Status</th>
                      <th className="type-label">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reconLoading ? (
                      <tr>
                        <td colSpan={8}>
                          <div className={sharedStyles.emptyState}>
                            <Typography as="p" variant="body">Loading reconciliation exceptions...</Typography>
                          </div>
                        </td>
                      </tr>
                    ) : filteredExceptions.length === 0 ? (
                      <tr>
                        <td colSpan={8}>
                          <div className={sharedStyles.emptyState}>
                            <ShieldCheck size={22} aria-hidden="true" />
                            <Typography as="p" variant="body">No reconciliation exceptions found.</Typography>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredExceptions.map((ex) => (
                        <tr key={ex.id}>
                          <td><Typography as="span" variant="mono">{ex.exceptionType}</Typography></td>
                          <td><FinanceStatusBadge label={ex.severity} tone={getStatusTone(ex.severity)} /></td>
                          <td><Typography as="span" variant="mono">{ex.bookingId ? `${ex.bookingId.slice(0, 8)}…` : "—"}</Typography></td>
                          <td><Typography as="span" variant="bodySm">{ex.description}</Typography></td>
                          <td className={styles.numCell}>
                            <Typography as="span" variant="numeric">
                              {ex.expectedAmountPaise !== null ? formatExactInrFromPaise(ex.expectedAmountPaise) : "—"}
                            </Typography>
                          </td>
                          <td className={styles.numCell}>
                            <Typography as="span" variant="numeric">
                              {ex.actualAmountPaise !== null ? formatExactInrFromPaise(ex.actualAmountPaise) : "—"}
                            </Typography>
                          </td>
                          <td><FinanceStatusBadge label={ex.status} tone={getStatusTone(ex.status)} /></td>
                          <td>
                            {ex.status === "open" ? (
                              <div className={styles.actionGroup}>
                                <button
                                  type="button"
                                  className={`${sharedStyles.btnSecondary} ${sharedStyles.btnCompact} type-button`}
                                  onClick={() => void handleResolveException(ex.id, "resolved")}
                                >
                                  Resolve
                                </button>
                                <button
                                  type="button"
                                  className={`${sharedStyles.btnSecondary} ${sharedStyles.btnCompact} type-button`}
                                  onClick={() => void handleResolveException(ex.id, "ignored")}
                                >
                                  Ignore
                                </button>
                              </div>
                            ) : (
                              <Typography as="span" variant="caption" className={sharedStyles.mutedText}>
                                {ex.resolutionNotes || "—"}
                              </Typography>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <FinancePagination
                page={reconPage}
                totalPages={reconTotalPages}
                totalItems={exceptionsTotal}
                shownCount={filteredExceptions.length}
                itemLabel="exceptions"
                onPageChange={setReconPage}
              />
            </div>
          </>
        )}

        {activeTab === "audit" && (
          <>
            <FinanceFilterBar
              searchValue={auditSearch}
              onSearchChange={setAuditSearch}
              searchPlaceholder="Search event, entity, booking ID, actor, reference..."
              searchAriaLabel="Search financial audit logs"
            />

            <div className={sharedStyles.tablePanel}>
              <div className={sharedStyles.tableScroll}>
                <table className={sharedStyles.table}>
                  <thead>
                    <tr>
                      <th className="type-label">Timestamp</th>
                      <th className="type-label">Entity</th>
                      <th className="type-label">Event</th>
                      <th className="type-label">Actor</th>
                      <th className="type-label">Booking</th>
                      <th className="type-label">Reason</th>
                      <th className="type-label">Reference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLoading ? (
                      <tr>
                        <td colSpan={7}>
                          <div className={sharedStyles.emptyState}>
                            <Typography as="p" variant="body">Loading financial audit logs...</Typography>
                          </div>
                        </td>
                      </tr>
                    ) : filteredAuditLogs.length === 0 ? (
                      <tr>
                        <td colSpan={7}>
                          <div className={sharedStyles.emptyState}>
                            <Typography as="p" variant="body">No financial audit logs recorded yet.</Typography>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredAuditLogs.map((log) => (
                        <tr key={log.id}>
                          <td>
                            <Typography as="span" variant="caption" className={sharedStyles.mutedText}>
                              {formatDate(log.occurredAt)}
                            </Typography>
                          </td>
                          <td><Typography as="span" variant="mono">{log.entityType}</Typography></td>
                          <td><FinanceStatusBadge label={log.eventType} tone="info" /></td>
                          <td><Typography as="span" variant="bodySm">{log.actorRole}</Typography></td>
                          <td><Typography as="span" variant="mono">{log.bookingId ? `${log.bookingId.slice(0, 8)}…` : "—"}</Typography></td>
                          <td><Typography as="span" variant="bodySm">{log.reason || "—"}</Typography></td>
                          <td><Typography as="span" variant="mono">{log.transactionReference || "—"}</Typography></td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <FinancePagination
                page={auditPage}
                totalPages={auditTotalPages}
                totalItems={auditTotal}
                shownCount={filteredAuditLogs.length}
                itemLabel="audit logs"
                onPageChange={setAuditPage}
              />
            </div>
          </>
        )}

        {selectedBookingId && (
          <FinanceModal
            isOpen={Boolean(selectedBookingId)}
            onClose={() => setSelectedBookingId(null)}
            title="Booking Financial Breakdown"
          >
            {detailLoading ? (
              <Typography variant="bodySm" as="p">Loading financial snapshot...</Typography>
            ) : !detailData?.snapshot ? (
              <Typography variant="bodySm" as="p">No immutable snapshot recorded for this booking.</Typography>
            ) : (
              <div>
                <div className={styles.detailGrid}>
                  <div className={styles.detailItem}>
                    <Typography variant="caption" as="span" className={sharedStyles.mutedText}>Booking ID</Typography>
                    <Typography variant="mono" as="span">{detailData.bookingId}</Typography>
                  </div>
                  <div className={styles.detailItem}>
                    <Typography variant="caption" as="span" className={sharedStyles.mutedText}>Gross GMV</Typography>
                    <Typography variant="numeric" as="span">
                      {formatMoney(detailData.snapshot.grossGmvPaise, detailData.snapshot.currency)}
                    </Typography>
                  </div>
                  <div className={styles.detailItem}>
                    <Typography variant="caption" as="span" className={sharedStyles.mutedText}>Net GMV</Typography>
                    <Typography variant="numeric" as="span">
                      {formatMoney(detailData.snapshot.netGmvPaise, detailData.snapshot.currency)}
                    </Typography>
                  </div>
                  <div className={styles.detailItem}>
                    <Typography variant="caption" as="span" className={sharedStyles.mutedText}>Rule / Calc Version</Typography>
                    <Typography variant="mono" as="span">
                      {detailData.snapshot.calculationVersion} / {detailData.snapshot.commercialRuleVersion}
                    </Typography>
                  </div>
                </div>
                {detailData.stages.length > 0 && (
                  <div style={{ marginBottom: 14 }}>
                    <Typography variant="label" as="h4" style={{ marginBottom: 6 }}>Payment Stages</Typography>
                    {detailData.stages.map((st) => (
                      <div key={st.id} className={styles.breakdownRow}>
                        <Typography as="span" variant="bodySm">
                          Stage {st.stageNumber}: {st.stageLabel || "Installment"}
                        </Typography>
                        <Typography as="span" variant="numeric">
                          {formatExactInrFromPaise(st.amountPaise)} ({st.status})
                        </Typography>
                      </div>
                    ))}
                  </div>
                )}
                {detailData.refunds.length > 0 && (
                  <div>
                    <Typography variant="label" as="h4" style={{ marginBottom: 6 }}>Refunds</Typography>
                    {detailData.refunds.map((rf) => (
                      <div key={rf.id} className={styles.breakdownRow}>
                        <Typography as="span" variant="bodySm">{rf.refundType} ({rf.status})</Typography>
                        <Typography as="span" variant="numeric">
                          Service: {formatExactInrFromPaise(rf.refundedServiceValuePaise)} | Tax: {formatExactInrFromPaise(rf.refundedCustomerTaxPaise)}
                        </Typography>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </FinanceModal>
        )}
        </div>
      </div>
    </div>
  );
}
