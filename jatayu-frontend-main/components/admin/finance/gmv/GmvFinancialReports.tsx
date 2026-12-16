"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw, Search, ShieldCheck } from "lucide-react";
import sharedStyles from "@/components/admin/finance/shared/FinanceShared.module.css";
import FinanceStatusBadge, { type FinanceBadgeTone } from "@/components/admin/finance/shared/FinanceStatusBadge";
import { FinanceModal } from "@/components/admin/finance/shared/FinanceModal";
import Typography from "@/components/ui/Typography";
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
import styles from "./GmvFinancialReports.module.css";

type ActiveTab = "transactions" | "reconciliation" | "audit";

function formatInr(paise: number, currency = "INR"): string {
  const amount = Number(paise || 0) / 100;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency || "INR",
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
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
  const [appliedSearch, setAppliedSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [paymentModel, setPaymentModel] = useState("all");
  const [paymentStatus, setPaymentStatus] = useState("all");
  const [refundStatus, setRefundStatus] = useState("all");
  const [payoutStatus, setPayoutStatus] = useState("all");
  const [sortBy, setSortBy] = useState("finalizedAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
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
  const [reconStatusFilter, setReconStatusFilter] = useState("open");
  const [reconLoading, setReconLoading] = useState(false);
  const [reconFeedback, setReconFeedback] = useState<string | null>(null);
  const [auditLogs, setAuditLogs] = useState<FinancialAuditLogRow[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  const buildFilterParams = useCallback((): GmvFilterParams => ({
    search: appliedSearch || undefined,
    startDate: startDate || undefined,
    endDate: endDate || undefined,
    paymentModel,
    paymentStatus,
    refundStatus,
    payoutStatus,
    sortBy,
    sortOrder,
    page,
    limit: 20,
  }), [appliedSearch, startDate, endDate, paymentModel, paymentStatus, refundStatus, payoutStatus, sortBy, sortOrder, page]);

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
      const res = await fetchReconciliationExceptions(reconStatusFilter, 1);
      setExceptions(res.exceptions);
    } catch (err) {
      setReconFeedback(err instanceof Error ? err.message : "Failed to load reconciliation exceptions.");
    } finally {
      setReconLoading(false);
    }
  }, [reconStatusFilter]);

  const loadAuditLogs = useCallback(async () => {
    await Promise.resolve();
    setAuditLoading(true);
    try {
      const res = await fetchFinancialAuditLogs(1, "all");
      setAuditLogs(res.logs);
    } finally {
      setAuditLoading(false);
    }
  }, []);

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

  if (unauthorized) {
    return (
      <div className={sharedStyles.emptyState}>
        <Typography variant="sectionTitle" as="h2">Unauthorized</Typography>
        <Typography variant="body" as="p">
          You do not have permission to view GMV &amp; Financial Reports.
        </Typography>
      </div>
    );
  }

  return (
    <div className={sharedStyles.pageContainer}>
      <div className={sharedStyles.pageHeader}>
        <div>
          <Typography variant="pageTitle" as="h1">GMV &amp; Financial Reports</Typography>
        </div>
        <div className={sharedStyles.headerActions}>
          <button
            type="button"
            className={sharedStyles.btnSecondary}
            onClick={() => void handleExport("csv")}
            disabled={exporting !== null}
          >
            <Download size={15} />
            {exporting === "csv" ? "Exporting..." : "Export CSV"}
          </button>
          <button
            type="button"
            className={sharedStyles.btnPrimary}
            onClick={() => void handleExport("excel")}
            disabled={exporting !== null}
          >
            <Download size={15} />
            {exporting === "excel" ? "Exporting..." : "Export Excel"}
          </button>
        </div>
      </div>

      {error && (
        <div className={sharedStyles.errorBanner} role="alert">
          <Typography variant="bodySm" as="span">{error}</Typography>
          <button type="button" className={sharedStyles.btnSecondary} onClick={() => void loadGmvData()}>
            Retry
          </button>
        </div>
      )}

      {/* 11 Primary KPI Cards */}
      <div className={styles.kpiGrid11}>
        <div className={sharedStyles.kpiCard}>
          <Typography variant="label" as="span" className={sharedStyles.kpiLabel}>Gross GMV</Typography>
          <Typography variant="metric" as="div" className={sharedStyles.kpiValue}>
            {summary ? formatInr(summary.grossGmvPaise, summary.currency) : "—"}
          </Typography>
        </div>
        <div className={sharedStyles.kpiCard}>
          <Typography variant="label" as="span" className={sharedStyles.kpiLabel}>Net GMV</Typography>
          <Typography variant="metric" as="div" className={sharedStyles.kpiValue}>
            {summary ? formatInr(summary.netGmvPaise, summary.currency) : "—"}
          </Typography>
        </div>
        <div className={sharedStyles.kpiCard}>
          <Typography variant="label" as="span" className={sharedStyles.kpiLabel}>Total Collection</Typography>
          <Typography variant="metric" as="div" className={sharedStyles.kpiValue}>
            {summary ? formatInr(summary.totalCollectionPaise, summary.currency) : "—"}
          </Typography>
        </div>
        <div className={sharedStyles.kpiCard}>
          <Typography variant="label" as="span" className={sharedStyles.kpiLabel}>Discounts</Typography>
          <Typography variant="metric" as="div" className={sharedStyles.kpiValue}>
            {summary ? formatInr(summary.totalDiscountsPaise, summary.currency) : "—"}
          </Typography>
          {summary && (
            <div className={styles.kpiSubSplit}>
              <span>Quipus: {formatInr(summary.quipusDiscountsPaise, summary.currency)}</span>
              <span>Expert: {formatInr(summary.expertDiscountsPaise, summary.currency)}</span>
            </div>
          )}
        </div>
        <div className={sharedStyles.kpiCard}>
          <Typography variant="label" as="span" className={sharedStyles.kpiLabel}>Customer Tax</Typography>
          <Typography variant="metric" as="div" className={sharedStyles.kpiValue}>
            {summary ? formatInr(summary.customerTaxPaise, summary.currency) : "—"}
          </Typography>
        </div>
        <div className={sharedStyles.kpiCard}>
          <Typography variant="label" as="span" className={sharedStyles.kpiLabel}>Platform Commission</Typography>
          <Typography variant="metric" as="div" className={sharedStyles.kpiValue}>
            {summary ? formatInr(summary.platformCommissionPaise, summary.currency) : "—"}
          </Typography>
        </div>
        <div className={sharedStyles.kpiCard}>
          <Typography variant="label" as="span" className={sharedStyles.kpiLabel}>Commission GST</Typography>
          <Typography variant="metric" as="div" className={sharedStyles.kpiValue}>
            {summary ? formatInr(summary.commissionGstPaise, summary.currency) : "—"}
          </Typography>
        </div>
        <div className={sharedStyles.kpiCard}>
          <Typography variant="label" as="span" className={sharedStyles.kpiLabel}>Expert Payable</Typography>
          <Typography variant="metric" as="div" className={sharedStyles.kpiValue}>
            {summary ? formatInr(summary.expertPayablePaise, summary.currency) : "—"}
          </Typography>
        </div>
        <div className={sharedStyles.kpiCard}>
          <Typography variant="label" as="span" className={sharedStyles.kpiLabel}>Refunds</Typography>
          <Typography variant="metric" as="div" className={sharedStyles.kpiValue}>
            {summary ? formatInr(summary.refundsPaise, summary.currency) : "—"}
          </Typography>
        </div>
        <div className={sharedStyles.kpiCard}>
          <Typography variant="label" as="span" className={sharedStyles.kpiLabel}>Pending Payouts</Typography>
          <Typography variant="metric" as="div" className={sharedStyles.kpiValue}>
            {summary ? formatInr(summary.pendingPayoutsPaise, summary.currency) : "—"}
          </Typography>
        </div>
        <div className={sharedStyles.kpiCard}>
          <Typography variant="label" as="span" className={sharedStyles.kpiLabel}>Completed Payouts</Typography>
          <Typography variant="metric" as="div" className={sharedStyles.kpiValue}>
            {summary ? formatInr(summary.completedPayoutsPaise, summary.currency) : "—"}
          </Typography>
        </div>
      </div>

      {/* Tabs */}
      <div className={styles.tabBar}>
        <button
          type="button"
          className={`${styles.tabBtn} ${activeTab === "transactions" ? styles.tabBtnActive : ""}`}
          onClick={() => setActiveTab("transactions")}
        >
          Transactions &amp; Breakdown ({totalTxns})
        </button>
        <button
          type="button"
          className={`${styles.tabBtn} ${activeTab === "reconciliation" ? styles.tabBtnActive : ""}`}
          onClick={() => setActiveTab("reconciliation")}
        >
          Reconciliation Exceptions
        </button>
        <button
          type="button"
          className={`${styles.tabBtn} ${activeTab === "audit" ? styles.tabBtnActive : ""}`}
          onClick={() => setActiveTab("audit")}
        >
          Financial Audit Logs
        </button>
      </div>

      {activeTab === "transactions" && (
        <>
          <div className={styles.filterBar}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPage(1);
                setAppliedSearch(search.trim());
              }}
              style={{ display: "flex", gap: 6, gridColumn: "span 2" }}
            >
              <input
                type="text"
                className={`${sharedStyles.formInput} type-input`}
                placeholder="Search booking ID, seeker, expert, discount..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <button type="submit" className={sharedStyles.btnSecondary} aria-label="Search">
                <Search size={15} />
              </button>
            </form>
            <input
              type="date"
              aria-label="Start date"
              className={`${sharedStyles.formInput} type-input`}
              value={startDate}
              onChange={(e) => { setStartDate(e.target.value); setPage(1); }}
            />
            <input
              type="date"
              aria-label="End date"
              className={`${sharedStyles.formInput} type-input`}
              value={endDate}
              onChange={(e) => { setEndDate(e.target.value); setPage(1); }}
            />
            <select
              aria-label="Payment model"
              className={`${sharedStyles.formSelect} type-input`}
              value={paymentModel}
              onChange={(e) => { setPaymentModel(e.target.value); setPage(1); }}
            >
              <option value="all">All Payment Models</option>
              <option value="single">Single Payment</option>
              <option value="multi_stage">Multi-Stage</option>
            </select>
            <select
              aria-label="Payment status"
              className={`${sharedStyles.formSelect} type-input`}
              value={paymentStatus}
              onChange={(e) => { setPaymentStatus(e.target.value); setPage(1); }}
            >
              <option value="all">All Payment Statuses</option>
              <option value="paid">Paid</option>
              <option value="paid_with_credits">Paid with Credits</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
              <option value="refunded">Refunded</option>
              <option value="partially_refunded">Partially Refunded</option>
            </select>
            <select
              aria-label="Refund status"
              className={`${sharedStyles.formSelect} type-input`}
              value={refundStatus}
              onChange={(e) => { setRefundStatus(e.target.value); setPage(1); }}
            >
              <option value="all">All Refund Statuses</option>
              <option value="none">No Refund</option>
              <option value="success">Refunded</option>
              <option value="processing">Processing</option>
              <option value="failed">Failed</option>
            </select>
            <select
              aria-label="Payout status"
              className={`${sharedStyles.formSelect} type-input`}
              value={payoutStatus}
              onChange={(e) => { setPayoutStatus(e.target.value); setPage(1); }}
            >
              <option value="all">All Payout Statuses</option>
              <option value="queued">Queued</option>
              <option value="on_hold">On Hold</option>
              <option value="processing">Processing</option>
              <option value="paid">Paid</option>
              <option value="failed">Failed</option>
            </select>
            <select
              aria-label="Sort by"
              className={`${sharedStyles.formSelect} type-input`}
              value={`${sortBy}:${sortOrder}`}
              onChange={(e) => {
                const [field, order] = e.target.value.split(":");
                setSortBy(field || "finalizedAt");
                setSortOrder((order as "asc" | "desc") || "desc");
                setPage(1);
              }}
            >
              <option value="finalizedAt:desc">Newest First</option>
              <option value="finalizedAt:asc">Oldest First</option>
              <option value="grossGmvPaise:desc">Gross GMV (High–Low)</option>
              <option value="netGmvPaise:desc">Net GMV (High–Low)</option>
              <option value="totalCollectedPaise:desc">Collected (High–Low)</option>
            </select>
          </div>

          <div className={sharedStyles.tableContainer}>
            {loading ? (
              <div className={sharedStyles.emptyState}>
                <Typography variant="body" as="p">Loading GMV financial transactions...</Typography>
              </div>
            ) : transactions.length === 0 ? (
              <div className={sharedStyles.emptyState}>
                <Typography variant="body" as="p">No matching financial transactions found.</Typography>
              </div>
            ) : (
              <div className={sharedStyles.tableScroll}>
                <table className={sharedStyles.table}>
                  <thead>
                    <tr>
                      <th>Booking ID</th>
                      <th>Seeker</th>
                      <th>Expert</th>
                      <th>Category</th>
                      <th>Session Type</th>
                      <th className={styles.numCell}>Original Value</th>
                      <th>Discount</th>
                      <th className={styles.numCell}>Quipus Disc.</th>
                      <th className={styles.numCell}>Expert Disc.</th>
                      <th className={styles.numCell}>Total Disc.</th>
                      <th className={styles.numCell}>Taxable</th>
                      <th className={styles.numCell}>Cust. Tax</th>
                      <th className={styles.numCell}>Paid</th>
                      <th className={styles.numCell}>Commission</th>
                      <th className={styles.numCell}>Comm. GST</th>
                      <th className={styles.numCell}>Expert Payable</th>
                      <th className={styles.numCell}>Refund</th>
                      <th className={styles.numCell}>Net GMV</th>
                      <th>Payment</th>
                      <th>Refund</th>
                      <th>Payout</th>
                      <th>Finalized</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.map((row) => (
                      <tr
                        key={row.snapshotId}
                        onClick={() => void openTransactionDetail(row.bookingId)}
                        style={{ cursor: "pointer" }}
                      >
                        <td className="type-mono">{row.bookingId.slice(0, 8)}…</td>
                        <td>{row.seekerName}</td>
                        <td>{row.expertName}</td>
                        <td>{row.categoryName}</td>
                        <td>{row.sessionTypeName}</td>
                        <td className={styles.numCell}>{formatInr(row.grossGmvPaise, row.currency)}</td>
                        <td>{row.selectedDiscountName || "—"}</td>
                        <td className={styles.numCell}>{formatInr(row.quipusDiscountPaise, row.currency)}</td>
                        <td className={styles.numCell}>{formatInr(row.expertDiscountPaise, row.currency)}</td>
                        <td className={styles.numCell}>{formatInr(row.totalDiscountPaise, row.currency)}</td>
                        <td className={styles.numCell}>{formatInr(row.taxableAmountPaise, row.currency)}</td>
                        <td className={styles.numCell}>{formatInr(row.customerTaxPaise, row.currency)}</td>
                        <td className={styles.numCell}>{formatInr(row.totalCollectedPaise, row.currency)}</td>
                        <td className={styles.numCell}>{formatInr(row.platformCommissionPaise, row.currency)}</td>
                        <td className={styles.numCell}>{formatInr(row.commissionGstPaise, row.currency)}</td>
                        <td className={styles.numCell}>{formatInr(row.expertPayablePaise, row.currency)}</td>
                        <td className={styles.numCell}>{formatInr(row.totalRefundedPaise, row.currency)}</td>
                        <td className={styles.numCell}><strong>{formatInr(row.netGmvPaise, row.currency)}</strong></td>
                        <td>
                          <FinanceStatusBadge label={row.paymentStatus} tone={getStatusTone(row.paymentStatus)} />
                        </td>
                        <td>
                          <FinanceStatusBadge label={row.refundStatus} tone={getStatusTone(row.refundStatus)} />
                        </td>
                        <td>
                          <FinanceStatusBadge label={row.payoutStatus} tone={getStatusTone(row.payoutStatus)} />
                        </td>
                        <td>{formatDate(row.finalizedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {totalPages > 1 && (
              <div className={sharedStyles.paginationRow}>
                <button
                  type="button"
                  className={sharedStyles.btnSecondary}
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <Typography variant="bodySm" as="span">
                  Page {page} of {totalPages}
                </Typography>
                <button
                  type="button"
                  className={sharedStyles.btnSecondary}
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            )}
          </div>

          {breakdown && (
            <div className={styles.breakdownGrid}>
              <div className={styles.breakdownCard}>
                <Typography variant="cardTitle" as="h3" style={{ marginBottom: 10 }}>
                  GMV by Category
                </Typography>
                {breakdown.byCategory.length === 0 ? (
                  <Typography variant="bodySm" as="p" className={styles.subMeta}>No category data.</Typography>
                ) : (
                  breakdown.byCategory.map((item) => (
                    <div key={item.key} className={styles.breakdownRow}>
                      <span>
                        <Typography variant="bodySm" as="span" style={{ fontWeight: 600 }}>{item.label}</Typography>
                        <Typography variant="caption" as="span" className={styles.subMeta} style={{ display: "block" }}>
                          {item.bookings} booking(s)
                        </Typography>
                      </span>
                      <Typography variant="numeric" as="span">{formatInr(item.netGmvPaise)}</Typography>
                    </div>
                  ))
                )}
              </div>

              <div className={styles.breakdownCard}>
                <Typography variant="cardTitle" as="h3" style={{ marginBottom: 10 }}>
                  GMV by Session Type
                </Typography>
                {breakdown.bySessionType.length === 0 ? (
                  <Typography variant="bodySm" as="p" className={styles.subMeta}>No session type data.</Typography>
                ) : (
                  breakdown.bySessionType.map((item) => (
                    <div key={item.key} className={styles.breakdownRow}>
                      <span>
                        <Typography variant="bodySm" as="span" style={{ fontWeight: 600 }}>{item.label}</Typography>
                        <Typography variant="caption" as="span" className={styles.subMeta} style={{ display: "block" }}>
                          {item.bookings} booking(s)
                        </Typography>
                      </span>
                      <Typography variant="numeric" as="span">{formatInr(item.netGmvPaise)}</Typography>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </>
      )}

      {activeTab === "reconciliation" && (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 12, flexWrap: "wrap" }}>
            <select
              aria-label="Reconciliation status"
              className={`${sharedStyles.formSelect} type-input`}
              style={{ maxWidth: 200 }}
              value={reconStatusFilter}
              onChange={(e) => setReconStatusFilter(e.target.value)}
            >
              <option value="open">Open Exceptions</option>
              <option value="resolved">Resolved</option>
              <option value="ignored">Ignored</option>
              <option value="all">All</option>
            </select>
            <button
              type="button"
              className={sharedStyles.btnPrimary}
              onClick={() => void handleRunReconciliation()}
              disabled={reconLoading}
            >
              <RefreshCw size={15} />
              Run Reconciliation Check
            </button>
          </div>
          {reconFeedback && (
            <div className={sharedStyles.infoBanner} style={{ marginBottom: 12 }}>
              <Typography variant="bodySm" as="span">{reconFeedback}</Typography>
            </div>
          )}
          <div className={sharedStyles.tableContainer}>
            {reconLoading ? (
              <div className={sharedStyles.emptyState}>Loading reconciliation exceptions...</div>
            ) : exceptions.length === 0 ? (
              <div className={sharedStyles.emptyState}>
                <ShieldCheck size={20} style={{ marginBottom: 6 }} />
                <Typography variant="body" as="p">No reconciliation exceptions found.</Typography>
              </div>
            ) : (
              <div className={sharedStyles.tableScroll}>
                <table className={sharedStyles.table}>
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Severity</th>
                      <th>Booking</th>
                      <th>Description</th>
                      <th className={styles.numCell}>Expected</th>
                      <th className={styles.numCell}>Actual</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exceptions.map((ex) => (
                      <tr key={ex.id}>
                        <td className="type-mono">{ex.exceptionType}</td>
                        <td><FinanceStatusBadge label={ex.severity} tone={getStatusTone(ex.severity)} /></td>
                        <td className="type-mono">{ex.bookingId ? `${ex.bookingId.slice(0, 8)}…` : "—"}</td>
                        <td>{ex.description}</td>
                        <td className={styles.numCell}>{ex.expectedAmountPaise !== null ? formatInr(ex.expectedAmountPaise) : "—"}</td>
                        <td className={styles.numCell}>{ex.actualAmountPaise !== null ? formatInr(ex.actualAmountPaise) : "—"}</td>
                        <td><FinanceStatusBadge label={ex.status} tone={getStatusTone(ex.status)} /></td>
                        <td>
                          {ex.status === "open" && (
                            <div style={{ display: "flex", gap: 6 }}>
                              <button
                                type="button"
                                className={sharedStyles.btnSecondary}
                                onClick={() => void handleResolveException(ex.id, "resolved")}
                              >
                                Resolve
                              </button>
                              <button
                                type="button"
                                className={sharedStyles.btnSecondary}
                                onClick={() => void handleResolveException(ex.id, "ignored")}
                              >
                                Ignore
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "audit" && (
        <div className={sharedStyles.tableContainer}>
          {auditLoading ? (
            <div className={sharedStyles.emptyState}>Loading financial audit logs...</div>
          ) : auditLogs.length === 0 ? (
            <div className={sharedStyles.emptyState}>No financial audit logs recorded yet.</div>
          ) : (
            <div className={sharedStyles.tableScroll}>
              <table className={sharedStyles.table}>
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Entity</th>
                    <th>Event</th>
                    <th>Actor</th>
                    <th>Booking</th>
                    <th>Reason</th>
                    <th>Ref</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td>{formatDate(log.occurredAt)}</td>
                      <td className="type-mono">{log.entityType}</td>
                      <td><strong>{log.eventType}</strong></td>
                      <td>{log.actorRole}</td>
                      <td className="type-mono">{log.bookingId ? `${log.bookingId.slice(0, 8)}…` : "—"}</td>
                      <td>{log.reason || "—"}</td>
                      <td className="type-mono">{log.transactionReference || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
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
                  <Typography variant="caption" as="span" className={styles.subMeta}>Booking ID</Typography>
                  <Typography variant="mono" as="span">{detailData.bookingId}</Typography>
                </div>
                <div className={styles.detailItem}>
                  <Typography variant="caption" as="span" className={styles.subMeta}>Gross GMV</Typography>
                  <Typography variant="numeric" as="span">{formatInr(detailData.snapshot.grossGmvPaise, detailData.snapshot.currency)}</Typography>
                </div>
                <div className={styles.detailItem}>
                  <Typography variant="caption" as="span" className={styles.subMeta}>Net GMV</Typography>
                  <Typography variant="numeric" as="span">{formatInr(detailData.snapshot.netGmvPaise, detailData.snapshot.currency)}</Typography>
                </div>
                <div className={styles.detailItem}>
                  <Typography variant="caption" as="span" className={styles.subMeta}>Rule / Calc Version</Typography>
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
                      <span>Stage {st.stageNumber}: {st.stageLabel || "Installment"}</span>
                      <span>{formatInr(st.amountPaise)} ({st.status})</span>
                    </div>
                  ))}
                </div>
              )}
              {detailData.refunds.length > 0 && (
                <div style={{ marginBottom: 14 }}>
                  <Typography variant="label" as="h4" style={{ marginBottom: 6 }}>Refunds</Typography>
                  {detailData.refunds.map((rf) => (
                    <div key={rf.id} className={styles.breakdownRow}>
                      <span>{rf.refundType} ({rf.status})</span>
                      <span>
                        Service: {formatInr(rf.refundedServiceValuePaise)} | Tax: {formatInr(rf.refundedCustomerTaxPaise)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </FinanceModal>
      )}
    </div>
  );
}
