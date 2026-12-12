"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Coins,
  Download,
  Eye,
  Hourglass,
  IndianRupee,
  RefreshCw,
} from "lucide-react";
import Typography from "@/components/ui/Typography";
import { ADMIN_FINANCE_HREF } from "@/lib/adminDashboard";
import { REFUND_CASES } from "../data/mockFinanceData";
import type { RefundCaseRecord, RefundPriority, RefundStatus } from "../types/finance";
import { exportFinanceCsv, formatExactInrFromPaise } from "../utils/formatters";
import FinanceFilterBar from "../shared/FinanceFilterBar";
import FinanceMetricGrid, { type FinanceMetricItem } from "../shared/FinanceMetricGrid";
import { FinanceConfirmationModal, FinanceModal } from "../shared/FinanceModal";
import FinancePageHeader from "../shared/FinancePageHeader";
import FinancePagination from "../shared/FinancePagination";
import FinanceStatusBadge, { type FinanceBadgeTone } from "../shared/FinanceStatusBadge";
import styles from "../shared/FinanceShared.module.css";

const TYPE_OPTIONS = [
  { value: "all", label: "All Types" },
  { value: "bank_refund", label: "Bank Refund" },
  { value: "jatayu_credit", label: "Jatayu Credit" },
] as const;

const REASON_OPTIONS = [
  { value: "all", label: "All Reasons" },
  { value: "Expert No-Show", label: "Expert No-Show" },
  { value: "Poor Quality", label: "Poor Quality" },
  { value: "Satisfaction Assurance", label: "Satisfaction Assurance" },
  { value: "Disputed Transaction", label: "Disputed Transaction" },
  { value: "User Cancellation", label: "User Cancellation" },
  { value: "Technical Issue", label: "Technical Issue" },
] as const;

const PRIORITY_OPTIONS = [
  { value: "all", label: "All Priority" },
  { value: "critical", label: "Critical" },
  { value: "high", label: "High" },
  { value: "normal", label: "Normal" },
] as const;

const SORT_OPTIONS = [
  { value: "default", label: "Sort: Default" },
  { value: "amount_desc", label: "Amount: High to Low" },
  { value: "priority_desc", label: "Priority: Critical First" },
] as const;

const PAGE_SIZE = 6;

const PRIORITY_RANK: Record<RefundPriority, number> = {
  critical: 3,
  high: 2,
  normal: 1,
};

function getRefundStatusTone(status: RefundStatus): FinanceBadgeTone {
  switch (status) {
    case "pending":
      return "warning";
    case "approved":
      return "success";
    case "rejected":
      return "danger";
    case "escalated":
      return "info";
  }
}

function getPriorityTone(priority: RefundPriority): FinanceBadgeTone {
  switch (priority) {
    case "critical":
      return "danger";
    case "high":
      return "warning";
    case "normal":
      return "neutral";
  }
}

export default function RefundManagement() {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [reasonFilter, setReasonFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [sortBy, setSortBy] = useState("default");
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [reviewCase, setReviewCase] = useState<RefundCaseRecord | null>(null);
  const [reviewNotes, setReviewNotes] = useState("");
  const [confirmDecision, setConfirmDecision] = useState<{
    action: "Approve" | "Reject" | "Escalate";
    caseId: string;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const metrics: FinanceMetricItem[] = [
    {
      id: "pending_review",
      label: "Pending Review",
      value: "6",
      subtext: "2 SLA breached",
      icon: Hourglass,
      badgeText: "Urgent",
      badgeTone: "warning",
    },
    {
      id: "refunds_today",
      label: "Refunds Today",
      value: "₹1.2L",
      subtext: "Across bank & wallet",
      icon: IndianRupee,
      badgeText: "Today",
      badgeTone: "danger",
    },
    {
      id: "credits_issued",
      label: "Credits Issued",
      value: "₹8.4L",
      subtext: "Jatayu wallet credits",
      icon: Coins,
      badgeText: "MTD",
      badgeTone: "purple",
    },
    {
      id: "approval_rate",
      label: "Approval Rate",
      value: "84%",
      subtext: "Last 30 days",
      icon: CheckCircle2,
      badgeText: "Rate",
      badgeTone: "success",
    },
    {
      id: "resolution_time",
      label: "Resolution Time",
      value: "3.2h",
      subtext: "Median SLA turnaround",
      icon: Clock,
      badgeText: "Avg",
      badgeTone: "info",
    },
  ];

  const statusCounts = useMemo(() => {
    const counts = { all: REFUND_CASES.length, pending: 0, approved: 0, rejected: 0, escalated: 0 };
    for (const item of REFUND_CASES) {
      counts[item.status] += 1;
    }
    return counts;
  }, []);

  const filteredCases = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = REFUND_CASES.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (typeFilter !== "all" && item.refundMethod !== typeFilter) return false;
      if (reasonFilter !== "all" && item.reason !== reasonFilter) return false;
      if (priorityFilter !== "all" && item.priority !== priorityFilter) return false;
      if (q) {
        const hay = `${item.id} ${item.bookingId} ${item.bookingTitle} ${item.transactionId} ${item.userName} ${item.expertName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === "amount_desc") {
      return [...list].sort((a, b) => b.amountPaise - a.amountPaise);
    }
    if (sortBy === "priority_desc") {
      return [...list].sort((a, b) => PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority]);
    }
    return list;
  }, [search, statusFilter, typeFilter, reasonFilter, priorityFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredCases.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedCases = filteredCases.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const allVisibleSelected =
    paginatedCases.length > 0 && paginatedCases.every((c) => selectedIds.includes(c.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(paginatedCases.map((c) => c.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const next = new Set(selectedIds);
      paginatedCases.forEach((c) => next.add(c.id));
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
    reasonFilter !== "all" ||
    priorityFilter !== "all" ||
    sortBy !== "default";

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setTypeFilter("all");
    setReasonFilter("all");
    setPriorityFilter("all");
    setSortBy("default");
    setPage(1);
  };

  const handleOpenReview = (record: RefundCaseRecord) => {
    setReviewCase(record);
    setReviewNotes(record.reviewNotes ?? "");
  };

  const handleExportCases = () => {
    exportFinanceCsv(
      "jatayu-refund-cases.csv",
      ["Case ID", "Booking ID", "User", "Expert", "Amount (INR)", "Refund Type", "Reason", "Status", "Outcome"],
      filteredCases.map((c) => [
        c.id,
        c.bookingId,
        c.userName,
        c.expertName,
        formatExactInrFromPaise(c.amountPaise),
        c.refundMethod === "bank_refund" ? "Bank Refund" : "Jatayu Credit",
        c.reason,
        c.status.toUpperCase(),
        c.outcomeDetail,
      ]),
    );
    setNotice("Exported refund cases CSV.");
  };

  return (
    <div className={styles.page}>
      <div className="container">
        <div className={styles.pageInner}>
          <FinancePageHeader
            breadcrumbs={[
              { label: "Finance & Payouts", href: ADMIN_FINANCE_HREF },
              { label: "Refund Management" },
            ]}
            titleAccent="Refund"
            title="Management"
            subtitle="Process refund requests with booking context, dispute notes, approval steps, and refund outcomes."
            badges={
              <>
                <FinanceStatusBadge label="6 PENDING REVIEW" tone="warning" showDot />
                <FinanceStatusBadge label="2 SLA Breached" tone="danger" showDot />
              </>
            }
            actions={
              <>
                <button
                  type="button"
                  className={`${styles.btnSecondary} type-button`}
                  onClick={() => setNotice("Refund queue refreshed.")}
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  className={`${styles.btnDark} type-button`}
                  onClick={handleExportCases}
                >
                  <Download size={15} aria-hidden="true" />
                  <span>Export Cases</span>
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

          <FinanceFilterBar
            searchValue={search}
            onSearchChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            searchPlaceholder="Search case ID, booking ID, user..."
            searchAriaLabel="Search refund cases"
            statusPills={[
              { value: "all", label: "All", count: statusCounts.all },
              { value: "pending", label: "Pending", count: statusCounts.pending },
              { value: "approved", label: "Approved", count: statusCounts.approved },
              { value: "rejected", label: "Rejected", count: statusCounts.rejected },
              { value: "escalated", label: "Escalated", count: statusCounts.escalated },
            ]}
            activeStatus={statusFilter}
            onStatusChange={(s) => {
              setStatusFilter(s);
              setPage(1);
            }}
            dropdowns={[
              {
                id: "refund-type-filter",
                ariaLabel: "Filter by refund type",
                placeholder: "All Types",
                options: TYPE_OPTIONS,
                value: typeFilter,
                onChange: (v) => {
                  setTypeFilter(v);
                  setPage(1);
                },
              },
              {
                id: "refund-reason-filter",
                ariaLabel: "Filter by refund reason",
                placeholder: "All Reasons",
                options: REASON_OPTIONS,
                value: reasonFilter,
                onChange: (v) => {
                  setReasonFilter(v);
                  setPage(1);
                },
              },
              {
                id: "refund-priority-filter",
                ariaLabel: "Filter by priority",
                placeholder: "All Priority",
                options: PRIORITY_OPTIONS,
                value: priorityFilter,
                onChange: (v) => {
                  setPriorityFilter(v);
                  setPage(1);
                },
              },
              {
                id: "refund-sort",
                ariaLabel: "Sort refund cases",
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
                        aria-label="Select all visible refund cases"
                      />
                    </th>
                    <th className="type-label">Case / Booking</th>
                    <th className="type-label">User / Expert</th>
                    <th className="type-label">Amount</th>
                    <th className="type-label">Refund Type</th>
                    <th className="type-label">Reason</th>
                    <th className="type-label">Status / SLA</th>
                    <th className="type-label">Outcome</th>
                    <th className="type-label">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedCases.length === 0 ? (
                    <tr>
                      <td colSpan={9}>
                        <div className={styles.emptyState}>
                          <Typography as="p" variant="body">
                            No refund cases match the current filters.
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
                    paginatedCases.map((rc) => (
                      <tr key={rc.id}>
                        <td className={styles.checkboxCol}>
                          <input
                            type="checkbox"
                            className={styles.checkboxInput}
                            checked={selectedIds.includes(rc.id)}
                            onChange={() => toggleRow(rc.id)}
                            aria-label={`Select refund case ${rc.id}`}
                          />
                        </td>
                        <td>
                          <div className={styles.cellStack}>
                            <div className={styles.cellInline}>
                              <Typography as="span" variant="mono">{rc.id}</Typography>
                              <FinanceStatusBadge
                                label={rc.priority.toUpperCase()}
                                tone={getPriorityTone(rc.priority)}
                              />
                              {rc.slaBreached && (
                                <FinanceStatusBadge label="SLA BREACHED" tone="danger" />
                              )}
                            </div>
                            <Typography as="span" variant="button">
                              {rc.bookingTitle}
                            </Typography>
                            <Typography as="span" variant="mono" className={styles.mutedText}>
                              {rc.bookingId} · {rc.transactionId}
                            </Typography>
                          </div>
                        </td>
                        <td>
                          <div className={styles.cellStack}>
                            <Typography as="span" variant="body">
                              {rc.userName}{" "}
                              <Typography as="span" variant="caption" className={styles.mutedText}>
                                ({rc.userRole})
                              </Typography>
                            </Typography>
                            <Typography as="span" variant="bodySm" className={styles.mutedText}>
                              Expert: {rc.expertName}
                            </Typography>
                          </div>
                        </td>
                        <td>
                          <div className={styles.cellStack}>
                            <Typography as="span" variant="numeric">
                              {formatExactInrFromPaise(rc.amountPaise)}
                            </Typography>
                            <Typography as="span" variant="caption" className={styles.mutedText}>
                              + {formatExactInrFromPaise(rc.gstPaise)} GST
                            </Typography>
                          </div>
                        </td>
                        <td>
                          <FinanceStatusBadge
                            label={rc.refundMethod === "bank_refund" ? "Bank Refund" : "Jatayu Credit"}
                            tone={rc.refundMethod === "bank_refund" ? "purple" : "success"}
                          />
                        </td>
                        <td>
                          <div className={styles.cellStack}>
                            <Typography as="span" variant="body">{rc.reason}</Typography>
                            <Typography as="span" variant="bodySm" className={styles.mutedText}>
                              {rc.reasonDetail}
                            </Typography>
                          </div>
                        </td>
                        <td>
                          <div className={styles.cellStack}>
                            <FinanceStatusBadge
                              label={rc.status.toUpperCase()}
                              tone={getRefundStatusTone(rc.status)}
                              showDot
                            />
                            <Typography
                              as="span"
                              variant="caption"
                              className={rc.slaBreached ? styles.dangerText : styles.mutedText}
                            >
                              {rc.slaText}
                            </Typography>
                          </div>
                        </td>
                        <td>
                          <Typography as="span" variant="bodySm" className={styles.mutedText}>
                            {rc.outcomeDetail}
                          </Typography>
                        </td>
                        <td>
                          <div className={styles.actionsCell}>
                            {rc.status === "pending" ? (
                              <button
                                type="button"
                                className={`${styles.btnDark} ${styles.btnCompact} type-button`}
                                onClick={() => handleOpenReview(rc)}
                              >
                                Review
                              </button>
                            ) : (
                              <button
                                type="button"
                                className={styles.btnIconOnly}
                                onClick={() => handleOpenReview(rc)}
                                aria-label={`View details for ${rc.id}`}
                              >
                                <Eye size={15} aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <FinancePagination
              page={safePage}
              totalPages={totalPages}
              totalItems={filteredCases.length}
              shownCount={paginatedCases.length}
              itemLabel="refund cases"
              onPageChange={setPage}
            />
          </div>

          <FinanceModal
            isOpen={Boolean(reviewCase)}
            onClose={() => setReviewCase(null)}
            title={reviewCase ? `Refund Review — ${reviewCase.id}` : "Refund Review"}
            subtitle="Inspect booking, transaction, and SLA context before recording a review decision."
            footer={
              reviewCase && (
                <>
                  <button
                    type="button"
                    className={`${styles.btnSecondary} type-button`}
                    onClick={() => setReviewCase(null)}
                  >
                    Close
                  </button>
                  {reviewCase.status === "pending" && (
                    <>
                      <button
                        type="button"
                        className={`${styles.btnSecondary} type-button`}
                        onClick={() => setConfirmDecision({ action: "Escalate", caseId: reviewCase.id })}
                      >
                        Escalate
                      </button>
                      <button
                        type="button"
                        className={`${styles.btnDanger} type-button`}
                        onClick={() => setConfirmDecision({ action: "Reject", caseId: reviewCase.id })}
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        className={`${styles.btnSuccess} type-button`}
                        onClick={() => setConfirmDecision({ action: "Approve", caseId: reviewCase.id })}
                      >
                        Approve Refund
                      </button>
                    </>
                  )}
                </>
              )
            }
          >
            {reviewCase && (
              <>
                <div className={styles.detailGrid}>
                  <div className={styles.detailItem}>
                    <Typography as="span" variant="label">Booking</Typography>
                    <Typography as="span" variant="body">{reviewCase.bookingTitle}</Typography>
                    <Typography as="span" variant="mono" className={styles.mutedText}>
                      {reviewCase.bookingId} · {reviewCase.transactionId}
                    </Typography>
                  </div>
                  <div className={styles.detailItem}>
                    <Typography as="span" variant="label">Participants</Typography>
                    <Typography as="span" variant="body">User: {reviewCase.userName}</Typography>
                    <Typography as="span" variant="bodySm" className={styles.mutedText}>
                      Expert: {reviewCase.expertName}
                    </Typography>
                  </div>
                  <div className={styles.detailItem}>
                    <Typography as="span" variant="label">Requested Amount</Typography>
                    <Typography as="span" variant="numeric">
                      {formatExactInrFromPaise(reviewCase.amountPaise)}
                    </Typography>
                    <Typography as="span" variant="caption" className={styles.mutedText}>
                      + {formatExactInrFromPaise(reviewCase.gstPaise)} GST ·{" "}
                      {reviewCase.refundMethod === "bank_refund" ? "Bank Refund" : "Jatayu Credit"}
                    </Typography>
                  </div>
                  <div className={styles.detailItem}>
                    <Typography as="span" variant="label">SLA &amp; Status</Typography>
                    <div className={styles.cellInline}>
                      <FinanceStatusBadge
                        label={reviewCase.status.toUpperCase()}
                        tone={getRefundStatusTone(reviewCase.status)}
                      />
                      <Typography as="span" variant="caption" className={reviewCase.slaBreached ? styles.dangerText : styles.mutedText}>
                        {reviewCase.slaText}
                      </Typography>
                    </div>
                  </div>
                </div>

                <div>
                  <Typography as="label" variant="label" htmlFor="refund-review-notes">
                    Review Notes
                  </Typography>
                  <textarea
                    id="refund-review-notes"
                    className={`type-body ${styles.notesTextarea}`}
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    placeholder="Add internal audit notes for this refund case..."
                  />
                </div>
              </>
            )}
          </FinanceModal>

          <FinanceConfirmationModal
            isOpen={Boolean(confirmDecision)}
            onClose={() => setConfirmDecision(null)}
            onConfirm={() => {
              if (confirmDecision) {
                setNotice(
                  `Recorded "${confirmDecision.action}" decision for ${confirmDecision.caseId}.`,
                );
                setReviewCase(null);
              }
            }}
            title={
              confirmDecision
                ? `${confirmDecision.action} Refund Case ${confirmDecision.caseId}`
                : ""
            }
            message={`Confirm ${confirmDecision?.action.toLowerCase() ?? "updating"} refund case ${confirmDecision?.caseId ?? ""}.`}
            confirmLabel={confirmDecision ? `Confirm ${confirmDecision.action}` : "Confirm"}
            confirmTone={confirmDecision?.action === "Reject" ? "danger" : "primary"}
          />
        </div>
      </div>
    </div>
  );
}
