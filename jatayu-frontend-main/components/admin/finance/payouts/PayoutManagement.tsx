"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  Download,
  Eye,
  Hourglass,
  IndianRupee,
  Layers,
  Lock,
  RefreshCw,
  ShieldAlert,
  Users,
  Wallet,
} from "lucide-react";
import Typography from "@/components/ui/Typography";
import { ADMIN_FINANCE_HREF } from "@/lib/adminDashboard";
import {
  EXPERT_BALANCES,
  PAYOUT_BATCHES,
  PAYOUT_EXCEPTIONS,
  SCHEDULED_RELEASES,
} from "../data/mockFinanceData";
import type {
  PayoutBatchRecord,
  PayoutBatchStatus,
  PayoutRiskLevel,
} from "../types/finance";
import { exportFinanceCsv, formatExactInrFromPaise } from "../utils/formatters";
import FinanceAlertBanner from "../shared/FinanceAlertBanner";
import FinanceFilterBar from "../shared/FinanceFilterBar";
import FinanceMetricGrid, { type FinanceMetricItem } from "../shared/FinanceMetricGrid";
import { FinanceConfirmationModal, FinanceModal } from "../shared/FinanceModal";
import FinancePageHeader from "../shared/FinancePageHeader";
import FinancePagination from "../shared/FinancePagination";
import FinanceStatusBadge, { type FinanceBadgeTone } from "../shared/FinanceStatusBadge";
import FinanceTabs, { type FinanceTabItem } from "../shared/FinanceTabs";
import styles from "../shared/FinanceShared.module.css";

type PayoutTabId = "batches" | "balances" | "scheduled" | "exceptions";

const PROVIDER_OPTIONS = [
  { value: "all", label: "All Providers" },
  { value: "Razorpay X", label: "Razorpay X" },
  { value: "Cashfree", label: "Cashfree" },
  { value: "PayU", label: "PayU" },
] as const;

const METHOD_OPTIONS = [
  { value: "all", label: "All Methods" },
  { value: "UPI + IMPS", label: "UPI + IMPS" },
  { value: "UPI", label: "UPI" },
  { value: "NEFT", label: "NEFT" },
] as const;

const DATE_OPTIONS = [
  { value: "this_week", label: "This Week" },
  { value: "today", label: "Today" },
  { value: "this_month", label: "This Month" },
] as const;

const SORT_OPTIONS = [
  { value: "default", label: "Sort: Default" },
  { value: "amount_desc", label: "Amount: High to Low" },
  { value: "experts_desc", label: "Experts: Most First" },
] as const;

const PAGE_SIZE = 6;

function getBatchStatusMeta(status: PayoutBatchStatus): { label: string; tone: FinanceBadgeTone } {
  switch (status) {
    case "pending":
      return { label: "PENDING", tone: "warning" };
    case "processed":
      return { label: "PROCESSED", tone: "success" };
    case "partial_fail":
      return { label: "PARTIAL FAIL", tone: "danger" };
    case "failed":
      return { label: "FAILED", tone: "danger" };
    case "on_hold":
      return { label: "ON HOLD", tone: "purple" };
    case "processing":
      return { label: "PROCESSING", tone: "info" };
  }
}

function getRiskLevelMeta(level: PayoutRiskLevel): { label: string; tone: FinanceBadgeTone } {
  switch (level) {
    case "high":
      return { label: "HIGH RISK", tone: "danger" };
    case "medium":
      return { label: "MEDIUM", tone: "warning" };
    case "normal":
      return { label: "NORMAL", tone: "neutral" };
  }
}

export default function PayoutManagement() {
  const [activeTab, setActiveTab] = useState<PayoutTabId>("batches");
  const [alertDismissed, setAlertDismissed] = useState(false);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [providerFilter, setProviderFilter] = useState("all");
  const [methodFilter, setMethodFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("this_week");
  const [sortBy, setSortBy] = useState("default");
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [reviewBatch, setReviewBatch] = useState<PayoutBatchRecord | null>(null);
  const [reviewNotes, setReviewNotes] = useState("");
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    tone: "primary" | "danger" | "dark";
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const metrics: FinanceMetricItem[] = [
    {
      id: "pending_batches",
      label: "Pending Batches",
      value: "3",
      subtext: "₹4.8L total",
      icon: Hourglass,
      badgeText: "Pending",
      badgeTone: "warning",
    },
    {
      id: "disbursed_today",
      label: "Disbursed Today",
      value: "₹12.4L",
      subtext: "Across active cycles",
      icon: IndianRupee,
      badgeText: "Today",
      badgeTone: "success",
    },
    {
      id: "total_settled",
      label: "Total Settled",
      value: "₹84L",
      subtext: "Month to date",
      icon: Building2,
      badgeText: "MTD",
      badgeTone: "info",
    },
    {
      id: "held_funds",
      label: "Held Funds",
      value: "₹2.1L",
      subtext: "4 experts",
      icon: Lock,
      badgeText: "Held",
      badgeTone: "danger",
    },
    {
      id: "risk_flags",
      label: "Risk Flags",
      value: "2",
      subtext: "Review required",
      icon: AlertTriangle,
      badgeText: "Flags",
      badgeTone: "purple",
    },
    {
      id: "experts_paid",
      label: "Experts Paid",
      value: "312",
      subtext: "↑ 18 from last wk",
      icon: Users,
      badgeText: "Active",
      badgeTone: "success",
    },
  ];

  const tabs: FinanceTabItem<PayoutTabId>[] = [
    { id: "batches", label: "Payout Batches", icon: Layers },
    { id: "balances", label: "Expert Balances", icon: Wallet },
    { id: "scheduled", label: "Scheduled Releases", icon: CalendarClock },
    { id: "exceptions", label: "Exceptions", count: PAYOUT_EXCEPTIONS.length, icon: ShieldAlert },
  ];

  const statusCounts = useMemo(() => {
    const counts = { all: PAYOUT_BATCHES.length, pending: 0, processed: 0, failed: 0, on_hold: 0 };
    for (const b of PAYOUT_BATCHES) {
      if (b.status === "pending") counts.pending += 1;
      if (b.status === "processed") counts.processed += 1;
      if (b.status === "failed" || b.status === "partial_fail") counts.failed += 1;
      if (b.status === "on_hold") counts.on_hold += 1;
    }
    return counts;
  }, []);

  const filteredBatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = PAYOUT_BATCHES.filter((b) => {
      if (statusFilter === "failed") {
        if (b.status !== "failed" && b.status !== "partial_fail") return false;
      } else if (statusFilter !== "all" && b.status !== statusFilter) {
        return false;
      }
      if (providerFilter !== "all" && b.provider !== providerFilter) return false;
      if (methodFilter !== "all" && b.method !== methodFilter) return false;
      if (q) {
        const hay = `${b.id} ${b.title} ${b.provider} ${b.method}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === "amount_desc") {
      return [...list].sort((a, b) => b.totalAmountPaise - a.totalAmountPaise);
    }
    if (sortBy === "experts_desc") {
      return [...list].sort((a, b) => b.expertCount - a.expertCount);
    }
    return list;
  }, [search, statusFilter, providerFilter, methodFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredBatches.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedBatches = filteredBatches.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const allVisibleSelected =
    paginatedBatches.length > 0 && paginatedBatches.every((b) => selectedIds.includes(b.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(paginatedBatches.map((b) => b.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const next = new Set(selectedIds);
      paginatedBatches.forEach((b) => next.add(b.id));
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
    providerFilter !== "all" ||
    methodFilter !== "all" ||
    dateFilter !== "this_week" ||
    sortBy !== "default";

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setProviderFilter("all");
    setMethodFilter("all");
    setDateFilter("this_week");
    setSortBy("default");
    setPage(1);
  };

  const handleOpenReview = (batch: PayoutBatchRecord) => {
    setReviewBatch(batch);
    setReviewNotes("");
  };

  const handleExport = () => {
    exportFinanceCsv(
      "jatayu-payout-batches.csv",
      ["Batch ID", "Title", "Provider", "Experts", "Total Amount (INR)", "Method", "Status", "Risk Flags"],
      filteredBatches.map((b) => [
        b.id,
        b.title,
        b.provider,
        b.expertCount,
        formatExactInrFromPaise(b.totalAmountPaise),
        b.method,
        getBatchStatusMeta(b.status).label,
        b.riskFlags.length ? b.riskFlags.map((f) => f.label).join("; ") : "Clean",
      ]),
    );
    setNotice("Exported payout batches CSV.");
  };

  return (
    <div className={styles.page}>
      <div className="container">
        <div className={styles.pageInner}>
          <FinancePageHeader
            breadcrumbs={[
              { label: "Finance & Payouts", href: ADMIN_FINANCE_HREF },
              { label: "Payout Management" },
            ]}
            titleAccent="Payout"
            title="Management"
            subtitle="Manage payout batches, provider settlements, scheduled releases, and payout exception handling."
            badges={
              <>
                <FinanceStatusBadge label="3 PENDING APPROVAL" tone="warning" showDot />
                <FinanceStatusBadge label="2 Risk Flags" tone="danger" showDot />
              </>
            }
            actions={
              <>
                <button
                  type="button"
                  className={`${styles.btnSecondary} type-button`}
                  onClick={() => setNotice("Payout batch queue refreshed.")}
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  className={`${styles.btnSecondary} type-button`}
                  onClick={handleExport}
                >
                  <Download size={15} aria-hidden="true" />
                  <span>Export</span>
                </button>
                <button
                  type="button"
                  className={`${styles.btnDark} type-button`}
                  onClick={() => handleOpenReview(PAYOUT_BATCHES[0])}
                >
                  <CheckCircle2 size={15} aria-hidden="true" />
                  <span>Approve Batch</span>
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

          <FinanceMetricGrid items={metrics} columns={6} />

          <FinanceTabs
            tabs={tabs}
            activeTab={activeTab}
            onChange={setActiveTab}
            ariaLabel="Payout management views"
          />

          {activeTab === "batches" && (
            <>
              <FinanceFilterBar
                searchValue={search}
                onSearchChange={(v) => {
                  setSearch(v);
                  setPage(1);
                }}
                searchPlaceholder="Search batch ID or expert..."
                searchAriaLabel="Search payout batches"
                statusPills={[
                  { value: "all", label: "All", count: statusCounts.all },
                  { value: "pending", label: "Pending", count: statusCounts.pending },
                  { value: "processed", label: "Processed", count: statusCounts.processed },
                  { value: "failed", label: "Failed", count: statusCounts.failed },
                  { value: "on_hold", label: "On Hold", count: statusCounts.on_hold },
                ]}
                activeStatus={statusFilter}
                onStatusChange={(s) => {
                  setStatusFilter(s);
                  setPage(1);
                }}
                dropdowns={[
                  {
                    id: "payout-provider-filter",
                    ariaLabel: "Filter by provider",
                    placeholder: "All Providers",
                    options: PROVIDER_OPTIONS,
                    value: providerFilter,
                    onChange: (v) => {
                      setProviderFilter(v);
                      setPage(1);
                    },
                  },
                  {
                    id: "payout-method-filter",
                    ariaLabel: "Filter by payout method",
                    placeholder: "All Methods",
                    options: METHOD_OPTIONS,
                    value: methodFilter,
                    onChange: (v) => {
                      setMethodFilter(v);
                      setPage(1);
                    },
                  },
                  {
                    id: "payout-date-filter",
                    ariaLabel: "Filter by date range",
                    placeholder: "This Week",
                    options: DATE_OPTIONS,
                    value: dateFilter,
                    onChange: setDateFilter,
                  },
                  {
                    id: "payout-sort",
                    ariaLabel: "Sort payout batches",
                    placeholder: "Sort",
                    options: SORT_OPTIONS,
                    value: sortBy,
                    onChange: setSortBy,
                  },
                ]}
                onReset={resetFilters}
                hasActiveFilters={hasActiveFilters}
              />

              {!alertDismissed && (
                <FinanceAlertBanner
                  title="3 payout batches awaiting your approval — ₹4,82,400 total"
                  description="Scheduled disbursement: Today 6:00 PM IST via Razorpay X. 2 batches contain risk-flagged experts."
                  action={
                    <button
                      type="button"
                      className={`${styles.btnPrimary} type-button`}
                      onClick={() => handleOpenReview(PAYOUT_BATCHES[0])}
                    >
                      Review &amp; Approve
                    </button>
                  }
                  onDismiss={() => setAlertDismissed(true)}
                />
              )}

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
                            aria-label="Select all visible payout batches"
                          />
                        </th>
                        <th className="type-label">Batch / Schedule</th>
                        <th className="type-label">Provider</th>
                        <th className="type-label">Experts</th>
                        <th className="type-label">Total Amount</th>
                        <th className="type-label">Method</th>
                        <th className="type-label">Status</th>
                        <th className="type-label">Risk Flags</th>
                        <th className="type-label">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedBatches.length === 0 ? (
                        <tr>
                          <td colSpan={9}>
                            <div className={styles.emptyState}>
                              <Typography as="p" variant="body">
                                No payout batches match the selected filters.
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
                        paginatedBatches.map((batch) => {
                          const riskMeta = getRiskLevelMeta(batch.priority);
                          const statusMeta = getBatchStatusMeta(batch.status);
                          return (
                            <tr key={batch.id}>
                              <td className={styles.checkboxCol}>
                                <input
                                  type="checkbox"
                                  className={styles.checkboxInput}
                                  checked={selectedIds.includes(batch.id)}
                                  onChange={() => toggleRow(batch.id)}
                                  aria-label={`Select payout batch ${batch.id}`}
                                />
                              </td>
                              <td>
                                <div className={styles.cellStack}>
                                  <div className={styles.cellInline}>
                                    <Typography as="span" variant="mono">{batch.id}</Typography>
                                    <FinanceStatusBadge label={riskMeta.label} tone={riskMeta.tone} />
                                    {batch.reviewRequired && (
                                      <FinanceStatusBadge label="REVIEW REQUIRED" tone="danger" />
                                    )}
                                  </div>
                                  <Typography as="span" variant="button">{batch.title}</Typography>
                                  <Typography as="span" variant="caption" className={styles.mutedText}>
                                    {batch.scheduleLabel} · {batch.createdLabel}
                                  </Typography>
                                </div>
                              </td>
                              <td>
                                <div className={styles.cellStack}>
                                  <Typography as="span" variant="body">{batch.provider}</Typography>
                                  <Typography as="span" variant="caption" className={styles.mutedText}>
                                    {batch.providerApi}
                                  </Typography>
                                </div>
                              </td>
                              <td>
                                <div className={styles.cellStack}>
                                  <Typography as="span" variant="numeric">{batch.expertCount}</Typography>
                                  <Typography as="span" variant="caption" className={styles.mutedText}>
                                    experts
                                  </Typography>
                                </div>
                              </td>
                              <td>
                                <div className={styles.cellStack}>
                                  <Typography
                                    as="span"
                                    variant="numeric"
                                    className={batch.status === "partial_fail" ? styles.dangerText : undefined}
                                  >
                                    {formatExactInrFromPaise(batch.totalAmountPaise)}
                                  </Typography>
                                  <Typography as="span" variant="caption" className={styles.mutedText}>
                                    {batch.amountSubLabel}
                                  </Typography>
                                </div>
                              </td>
                              <td>
                                <FinanceStatusBadge label={batch.method} tone="info" />
                              </td>
                              <td>
                                <div className={styles.cellStack}>
                                  <FinanceStatusBadge label={statusMeta.label} tone={statusMeta.tone} showDot />
                                  <Typography as="span" variant="caption" className={styles.mutedText}>
                                    {batch.statusDetail}
                                  </Typography>
                                </div>
                              </td>
                              <td>
                                {batch.riskFlags.length === 0 ? (
                                  <FinanceStatusBadge label="No Flags" tone="success" />
                                ) : (
                                  <div className={styles.cellStack}>
                                    {batch.riskFlags.map((flag) => (
                                      <FinanceStatusBadge
                                        key={flag.code}
                                        label={flag.label}
                                        tone={flag.severity}
                                      />
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td>
                                <div className={styles.actionsCell}>
                                  {batch.status === "pending" && (
                                    <button
                                      type="button"
                                      className={`${styles.btnDark} ${styles.btnCompact} type-button`}
                                      onClick={() => handleOpenReview(batch)}
                                    >
                                      Review
                                    </button>
                                  )}
                                  {(batch.status === "failed" || batch.status === "partial_fail") && (
                                    <button
                                      type="button"
                                      className={`${styles.btnPrimary} ${styles.btnCompact} type-button`}
                                      onClick={() =>
                                        setConfirmAction({
                                          title: `Retry Failed Transfers — ${batch.id}`,
                                          message: `Retry failed transfers for ${batch.id}.`,
                                          confirmLabel: "Retry Transfers",
                                          tone: "primary",
                                        })
                                      }
                                    >
                                      Retry
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className={styles.btnIconOnly}
                                    onClick={() => handleOpenReview(batch)}
                                    aria-label={`Inspect batch ${batch.id}`}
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
                  totalItems={filteredBatches.length}
                  shownCount={paginatedBatches.length}
                  itemLabel="payout batches"
                  onPageChange={setPage}
                />
              </div>
            </>
          )}

          {activeTab === "balances" && (
            <div className={styles.tablePanel}>
              <div className={styles.tableScroll}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th className="type-label">Expert</th>
                      <th className="type-label">Available Balance</th>
                      <th className="type-label">In Escrow</th>
                      <th className="type-label">On Hold</th>
                      <th className="type-label">Preferred Method</th>
                      <th className="type-label">KYC Status</th>
                      <th className="type-label">Next Payout</th>
                    </tr>
                  </thead>
                  <tbody>
                    {EXPERT_BALANCES.map((exp) => (
                      <tr key={exp.id}>
                        <td>
                          <div className={styles.cellStack}>
                            <Typography as="span" variant="button">{exp.expertName}</Typography>
                            <Typography as="span" variant="caption" className={styles.mutedText}>
                              {exp.id} · {exp.category}
                            </Typography>
                          </div>
                        </td>
                        <td>
                          <Typography as="span" variant="numeric">
                            {formatExactInrFromPaise(exp.availablePaise)}
                          </Typography>
                        </td>
                        <td>
                          <Typography as="span" variant="numeric">
                            {formatExactInrFromPaise(exp.inEscrowPaise)}
                          </Typography>
                        </td>
                        <td>
                          <Typography
                            as="span"
                            variant="numeric"
                            className={exp.onHoldPaise > 0 ? styles.dangerText : styles.mutedText}
                          >
                            {formatExactInrFromPaise(exp.onHoldPaise)}
                          </Typography>
                        </td>
                        <td>
                          <FinanceStatusBadge label={exp.preferredMethod} tone="info" />
                        </td>
                        <td>
                          <FinanceStatusBadge
                            label={exp.kycStatus.toUpperCase()}
                            tone={exp.kycStatus === "verified" ? "success" : exp.kycStatus === "expired" ? "danger" : "warning"}
                          />
                        </td>
                        <td>
                          <Typography as="span" variant="bodySm">{exp.nextPayoutDate}</Typography>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === "scheduled" && (
            <div className={styles.tablePanel}>
              <div className={styles.tableScroll}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th className="type-label">Cycle</th>
                      <th className="type-label">Release Window</th>
                      <th className="type-label">Provider</th>
                      <th className="type-label">Experts</th>
                      <th className="type-label">Estimated Amount</th>
                      <th className="type-label">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SCHEDULED_RELEASES.map((rel) => (
                      <tr key={rel.id}>
                        <td>
                          <div className={styles.cellStack}>
                            <Typography as="span" variant="button">{rel.cycleName}</Typography>
                            <Typography as="span" variant="mono" className={styles.mutedText}>{rel.id}</Typography>
                          </div>
                        </td>
                        <td><Typography as="span" variant="body">{rel.releaseAt}</Typography></td>
                        <td><Typography as="span" variant="body">{rel.provider}</Typography></td>
                        <td><Typography as="span" variant="numeric">{rel.expertCount}</Typography></td>
                        <td>
                          <Typography as="span" variant="numeric">
                            {formatExactInrFromPaise(rel.estimatedAmountPaise)}
                          </Typography>
                        </td>
                        <td>
                          <FinanceStatusBadge
                            label={rel.status === "ready_for_approval" ? "READY FOR APPROVAL" : "SCHEDULED"}
                            tone={rel.status === "ready_for_approval" ? "warning" : "info"}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === "exceptions" && (
            <div className={styles.tablePanel}>
              <div className={styles.tableScroll}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th className="type-label">Exception / Batch</th>
                      <th className="type-label">Expert</th>
                      <th className="type-label">Reason</th>
                      <th className="type-label">Amount</th>
                      <th className="type-label">Severity</th>
                      <th className="type-label">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PAYOUT_EXCEPTIONS.map((exc) => (
                      <tr key={exc.id}>
                        <td>
                          <div className={styles.cellStack}>
                            <Typography as="span" variant="mono">{exc.id}</Typography>
                            <Typography as="span" variant="caption" className={styles.mutedText}>
                              {exc.batchId} · {exc.provider}
                            </Typography>
                          </div>
                        </td>
                        <td><Typography as="span" variant="button">{exc.expertName}</Typography></td>
                        <td>
                          <div className={styles.cellStack}>
                            <Typography as="span" variant="body">{exc.reason}</Typography>
                            <Typography as="span" variant="caption" className={styles.mutedText}>
                              Flagged {exc.flaggedAt}
                            </Typography>
                          </div>
                        </td>
                        <td>
                          <Typography as="span" variant="numeric">
                            {formatExactInrFromPaise(exc.amountPaise)}
                          </Typography>
                        </td>
                        <td>
                          <FinanceStatusBadge
                            label={exc.severity.toUpperCase()}
                            tone={exc.severity === "high" ? "danger" : "warning"}
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            className={`${styles.btnSecondary} ${styles.btnCompact} type-button`}
                            onClick={() =>
                              setConfirmAction({
                                title: `${exc.actionLabel} — ${exc.id}`,
                                message: `Review exception for ${exc.expertName} (${formatExactInrFromPaise(exc.amountPaise)}).`,
                                confirmLabel: "Confirm Review",
                                tone: "dark",
                              })
                            }
                          >
                            {exc.actionLabel}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <FinanceModal
            isOpen={Boolean(reviewBatch)}
            onClose={() => setReviewBatch(null)}
            title={reviewBatch ? `Payout Batch Review — ${reviewBatch.id}` : "Payout Batch Review"}
            subtitle="Verify provider, TDS deductions, and risk flags before recording approval or hold."
            footer={
              reviewBatch && (
                <>
                  <button
                    type="button"
                    className={`${styles.btnSecondary} type-button`}
                    onClick={() => setReviewBatch(null)}
                  >
                    Close
                  </button>
                  {reviewBatch.status === "pending" && (
                    <>
                      <button
                        type="button"
                        className={`${styles.btnDanger} type-button`}
                        onClick={() =>
                          setConfirmAction({
                            title: `Hold Batch ${reviewBatch.id}`,
                            message: `Confirm placing ${reviewBatch.id} on hold.`,
                            confirmLabel: "Place On Hold",
                            tone: "danger",
                          })
                        }
                      >
                        Place On Hold
                      </button>
                      <button
                        type="button"
                        className={`${styles.btnSuccess} type-button`}
                        onClick={() =>
                          setConfirmAction({
                            title: `Approve Batch ${reviewBatch.id}`,
                            message: `Confirm approval for ${reviewBatch.id} (${formatExactInrFromPaise(reviewBatch.totalAmountPaise)}).`,
                            confirmLabel: "Confirm Approval",
                            tone: "primary",
                          })
                        }
                      >
                        Approve Batch
                      </button>
                    </>
                  )}
                </>
              )
            }
          >
            {reviewBatch && (
              <>
                <div className={styles.detailGrid}>
                  <div className={styles.detailItem}>
                    <Typography as="span" variant="label">Batch &amp; Schedule</Typography>
                    <Typography as="span" variant="body">{reviewBatch.title}</Typography>
                    <Typography as="span" variant="caption" className={styles.mutedText}>
                      {reviewBatch.scheduledDate}
                    </Typography>
                  </div>
                  <div className={styles.detailItem}>
                    <Typography as="span" variant="label">Provider &amp; Method</Typography>
                    <Typography as="span" variant="body">
                      {reviewBatch.provider} · {reviewBatch.method}
                    </Typography>
                    <Typography as="span" variant="caption" className={styles.mutedText}>
                      {reviewBatch.expertCount} experts included
                    </Typography>
                  </div>
                  <div className={styles.detailItem}>
                    <Typography as="span" variant="label">Amount &amp; Deductions</Typography>
                    <Typography as="span" variant="numeric">
                      {formatExactInrFromPaise(reviewBatch.totalAmountPaise)}
                    </Typography>
                    <Typography as="span" variant="caption" className={styles.mutedText}>
                      Commission: {formatExactInrFromPaise(reviewBatch.commissionPaise)} · TDS:{" "}
                      {formatExactInrFromPaise(reviewBatch.tdsPaise)}
                    </Typography>
                  </div>
                  <div className={styles.detailItem}>
                    <Typography as="span" variant="label">Risk Flags</Typography>
                    <div className={styles.cellInline}>
                      {reviewBatch.riskFlags.length === 0 ? (
                        <FinanceStatusBadge label="Clean — No Flags" tone="success" />
                      ) : (
                        reviewBatch.riskFlags.map((flag) => (
                          <FinanceStatusBadge key={flag.code} label={flag.label} tone={flag.severity} />
                        ))
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <Typography as="label" variant="label" htmlFor="payout-review-notes">
                    Review Notes
                  </Typography>
                  <textarea
                    id="payout-review-notes"
                    className={`type-body ${styles.notesTextarea}`}
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    placeholder="Add compliance or disbursement review notes..."
                  />
                </div>
              </>
            )}
          </FinanceModal>

          <FinanceConfirmationModal
            isOpen={Boolean(confirmAction)}
            onClose={() => setConfirmAction(null)}
            onConfirm={() => {
              if (confirmAction) {
                setNotice(`Action "${confirmAction.title}" recorded.`);
                setReviewBatch(null);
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
