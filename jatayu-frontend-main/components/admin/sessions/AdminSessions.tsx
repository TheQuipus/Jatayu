"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Ban,
  CalendarCheck,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  Layers,
  Search,
  X,
} from "lucide-react";
import ChamferCardBorder from "@/components/ui/ChamferCardBorder";
import DropdownFilter, { type DropdownFilterOption } from "@/components/ui/DropdownFilter";
import AdminDisputesPanel from "./AdminDisputesPanel";
import {
  formatAdminSessionStatus,
  formatConsultationTypeLabel,
  formatDurationMinutesLabel,
  getAdminSessionReviewHref,
  listAdminBookings,
  type AdminBookingKpis,
  type AdminBookingListItem,
  type AdminSessionStatusFilter,
} from "@/lib/adminSessionApi";
import { formatUtcToLocalDate, formatUtcToLocalTime, parseUtcDate } from "@/lib/dateTimeUtils";
import styles from "./AdminSessions.module.css";

const PAGE_SIZE = 20;
const FALLBACK_AVATAR = "/assets/img/profile-placeholder.svg";

const INITIAL_KPIS: AdminBookingKpis = {
  total: 0,
  confirmed: 0,
  awaiting_expert: 0,
  completed: 0,
  cancelled: 0,
  payment_failed: 0,
  disputed: 0,
};

type KpiCardDef = {
  id: AdminSessionStatusFilter;
  kpiKey: keyof AdminBookingKpis;
  label: string;
  Icon: typeof Layers;
};

const KPI_CARDS: readonly KpiCardDef[] = [
  { id: "all", kpiKey: "total", label: "Total", Icon: Layers },
  { id: "confirmed", kpiKey: "confirmed", label: "Confirmed", Icon: CalendarCheck },
  { id: "awaiting_expert", kpiKey: "awaiting_expert", label: "Awaiting Expert", Icon: Clock },
  { id: "completed", kpiKey: "completed", label: "Completed", Icon: CheckCircle2 },
  { id: "cancelled", kpiKey: "cancelled", label: "Cancelled", Icon: Ban },
  { id: "payment_failed", kpiKey: "payment_failed", label: "Payment Failed", Icon: CreditCard },
  { id: "disputed", kpiKey: "disputed", label: "Dispute", Icon: AlertTriangle },
];

const STATUS_FILTER_OPTIONS: readonly DropdownFilterOption[] = [
  { value: "all", label: "All Statuses" },
  { value: "confirmed", label: "Confirmed" },
  { value: "awaiting_expert", label: "Awaiting Expert" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "payment_failed", label: "Payment Failed" },
  { value: "expired", label: "Expired" },
  { value: "declined", label: "Declined" },
  { value: "payment_pending", label: "Payment Pending" },
  { value: "disputed", label: "Dispute" },
];

function formatScheduledLabel(isoString: string): string {
  const parsed = parseUtcDate(isoString);
  if (!parsed || Number.isNaN(parsed.getTime())) return "—";
  return `${formatUtcToLocalDate(parsed, { day: "numeric", month: "short", year: "numeric" })} • ${formatUtcToLocalTime(parsed)}`;
}

function getStatusBadgeClass(
  tone: "confirmed" | "pending" | "completed" | "cancelled" | "neutral",
  rawStatus?: string | null,
): string {
  if (String(rawStatus || "").trim().toLowerCase() === "disputed") {
    return styles.statusDisputed;
  }
  switch (tone) {
    case "confirmed":
      return styles.statusConfirmed;
    case "pending":
      return styles.statusPending;
    case "completed":
      return styles.statusCompleted;
    case "cancelled":
      return styles.statusCancelled;
    default:
      return styles.statusNeutral;
  }
}

export default function AdminSessions() {
  const [items, setItems] = useState<AdminBookingListItem[]>([]);
  const [kpis, setKpis] = useState<AdminBookingKpis>(INITIAL_KPIS);
  const [activeFilter, setActiveFilter] = useState<AdminSessionStatusFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const initialStatus = String(params.get("status") || "").trim().toLowerCase();
    if (
      initialStatus &&
      STATUS_FILTER_OPTIONS.some((opt) => opt.value === initialStatus) &&
      initialStatus !== "all"
    ) {
      setActiveFilter(initialStatus as AdminSessionStatusFilter);
    }
  }, []);

  const handleOpenCountSync = useCallback((openCount: number) => {
    setKpis((prev) => (prev.disputed === openCount ? prev : { ...prev, disputed: openCount }));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch((prev) => {
        const next = searchInput.trim();
        if (prev !== next) {
          setPage(1);
          setLoading(true);
        }
        return next;
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const requestSeq = ++requestSeqRef.current;
    const controller = new AbortController();

    listAdminBookings({
      page,
      limit: PAGE_SIZE,
      status: activeFilter,
      search: debouncedSearch,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted || requestSeq !== requestSeqRef.current) return;
        setItems(Array.isArray(res.items) ? res.items : []);
        setTotal(Number(res.total ?? 0));
        setTotalPages(Math.max(1, Number(res.totalPages ?? 1)));
        if (res.kpis) {
          setKpis(res.kpis);
        }
        setLoadError("");
        setLoading(false);
        setHasLoadedOnce(true);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || requestSeq !== requestSeqRef.current) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setLoadError(
          err instanceof Error ? err.message : "Unable to load platform sessions.",
        );
        setLoading(false);
        setHasLoadedOnce(true);
      });

    return () => {
      controller.abort();
    };
  }, [page, activeFilter, debouncedSearch, reloadTick]);

  const handleSelectKpi = (filter: AdminSessionStatusFilter) => {
    if (filter === activeFilter) return;
    setActiveFilter(filter);
    setPage(1);
    setLoading(true);
  };

  const handleChangePage = (nextPage: number) => {
    setPage(nextPage);
    setLoading(true);
  };

  const handleRetry = () => {
    setLoading(true);
    setLoadError("");
    setReloadTick((t) => t + 1);
  };

  return (
    <section className={styles.dashboard}>
      <div className={`container ${styles.dashboardInner}`}>
        <header className={styles.pageHeader}>
          <div className={styles.pageHeaderText}>
            <h1 className={styles.pageTitle}>
              Platform <span className={styles.accentWord}>Sessions</span>
            </h1>
            <p className={styles.pageSubtitle}>
              Monitor consultation bookings, audit session activity, and manage cancellations
            </p>
          </div>
        </header>

        <div className={styles.kpiRow} role="group" aria-label="Filter sessions by status">
          {KPI_CARDS.map((card) => {
            const Icon = card.Icon;
            const isActive = activeFilter === card.id;
            const countValue = kpis[card.kpiKey] ?? 0;

            return (
              <button
                key={card.id}
                id={`session-kpi-card-${card.id}`}
                type="button"
                className={`${styles.kpiCard} ${isActive ? styles.kpiCardActive : ""}`}
                onClick={() => handleSelectKpi(card.id)}
                aria-pressed={isActive}
              >
                <ChamferCardBorder />
                <div className={styles.kpiHeader}>
                  <span className={styles.kpiLabel}>{card.label}</span>
                  <span className={styles.kpiIconBox}>
                    <Icon size={20} aria-hidden="true" />
                  </span>
                </div>
                <p className={styles.kpiValue}>
                  {!hasLoadedOnce && loading ? (
                    <span
                      className={styles.skeletonBox}
                      style={{ display: "inline-block", width: 38, height: 30, borderRadius: 4 }}
                    />
                  ) : (
                    String(countValue).padStart(2, "0")
                  )}
                </p>
              </button>
            );
          })}
        </div>

        <div className={styles.filtersCard}>
          <div className={styles.searchWrap}>
            <Search className={styles.searchIcon} size={16} aria-hidden="true" />
            <input
              type="text"
              className={styles.searchInput}
              placeholder={
                activeFilter === "disputed"
                  ? "Search by dispute ID, complainer, complainee, reason, or session ID..."
                  : "Search by customer, expert, email, category, or session ID..."
              }
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label="Search sessions"
            />
            {searchInput && (
              <button
                type="button"
                className={styles.clearSearchBtn}
                onClick={() => {
                  setSearchInput("");
                  setDebouncedSearch("");
                  setPage(1);
                  setLoading(true);
                }}
                aria-label="Clear search"
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>
          <div className={styles.statusFilterWrap}>
            <DropdownFilter
              id="admin-sessions-status-filter"
              aria-label="Filter sessions by status"
              variant="light"
              isSearchable={false}
              isClearable={false}
              sortAlphabetically={false}
              allowCustomOption={false}
              options={STATUS_FILTER_OPTIONS}
              value={activeFilter}
              onChange={(val) => handleSelectKpi((val as AdminSessionStatusFilter) || "all")}
            />
          </div>
        </div>

        {activeFilter === "disputed" ? (
          <AdminDisputesPanel
            searchQuery={debouncedSearch}
            onOpenCountSync={handleOpenCountSync}
          />
        ) : (
        <>
        {loadError && (
          <div className={styles.errorBanner} role="alert">
            <span>{loadError}</span>
            <button type="button" className={styles.retryBtn} onClick={handleRetry}>
              Retry
            </button>
          </div>
        )}

        <div className={styles.tablePanel}>
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.colNum}>#</th>
                  <th className={styles.colParticipant}>Customer</th>
                  <th className={styles.colParticipant}>Expert</th>
                  <th className={styles.colLength}>Session Length</th>
                  <th className={styles.colStatus}>Status</th>
                  <th className={styles.colActions}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  Array.from({ length: 6 }).map((_, index) => (
                    <tr key={`skeleton-${index}`}>
                      <td className={styles.rowNum}>
                        <div className={styles.skeletonBox} style={{ width: 18, height: 14, margin: "0 auto" }} />
                      </td>
                      <td>
                        <div className={styles.participantCell}>
                          <div className={`${styles.skeletonBox} ${styles.skeletonAvatar}`} />
                          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                            <div className={styles.skeletonBox} style={{ width: 125, height: 14 }} />
                            <div className={styles.skeletonBox} style={{ width: 95, height: 11 }} />
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className={styles.participantCell}>
                          <div className={`${styles.skeletonBox} ${styles.skeletonAvatar}`} />
                          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                            <div className={styles.skeletonBox} style={{ width: 125, height: 14 }} />
                            <div className={styles.skeletonBox} style={{ width: 85, height: 11 }} />
                          </div>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          <div className={styles.skeletonBox} style={{ width: 115, height: 14 }} />
                          <div className={styles.skeletonBox} style={{ width: 135, height: 11 }} />
                        </div>
                      </td>
                      <td>
                        <div className={styles.skeletonBox} style={{ width: 88, height: 24, borderRadius: 999 }} />
                      </td>
                      <td>
                        <div className={styles.skeletonBox} style={{ width: 74, height: 30, borderRadius: 8 }} />
                      </td>
                    </tr>
                  ))
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={6}>
                      <div className={styles.emptyState}>
                        No consultation sessions match your current filters.
                      </div>
                    </td>
                  </tr>
                ) : (
                  items.map((item, index) => {
                    const statusMeta = formatAdminSessionStatus(item.status);
                    const isSettlementHeld =
                      item.paymentStatus === "refund_held" || item.holdSettlementForReview;

                    return (
                      <tr key={item.id}>
                        <td className={styles.rowNum}>
                          {(page - 1) * PAGE_SIZE + index + 1}
                        </td>
                        <td>
                          <div className={styles.participantCell}>
                            <Image
                              src={item.customerAvatar || FALLBACK_AVATAR}
                              alt=""
                              width={36}
                              height={36}
                              className={styles.participantAvatar}
                            />
                            <div>
                              <div className={styles.participantName}>{item.customerName}</div>
                              <div className={styles.participantMeta}>
                                {item.customerEmail || item.referenceId}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className={styles.participantCell}>
                            <Image
                              src={item.expertAvatar || FALLBACK_AVATAR}
                              alt=""
                              width={36}
                              height={36}
                              className={styles.participantAvatar}
                            />
                            <div>
                              <div className={styles.participantName}>{item.expertName}</div>
                              <div className={styles.participantMeta}>
                                {item.expertCategory || item.expertEmail || "Verified Expert"}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className={styles.lengthPrimary}>
                            <span>{formatDurationMinutesLabel(item.durationMinutes)}</span>
                            <span className={styles.formatPill}>
                              {formatConsultationTypeLabel(item.consultationType)}
                            </span>
                          </div>
                          <div className={styles.scheduleMeta}>
                            {formatScheduledLabel(item.scheduledStartAt)}
                          </div>
                        </td>
                        <td>
                          <div className={styles.statusStack}>
                            <span
                              className={`${styles.statusBadge} ${getStatusBadgeClass(statusMeta.tone, item.status)}`}
                            >
                              {statusMeta.label}
                            </span>
                            {isSettlementHeld && (
                              <span className={styles.heldSubBadge}>Settlement Held</span>
                            )}
                          </div>
                        </td>
                        <td>
                          <Link
                            href={getAdminSessionReviewHref(item.id)}
                            className={styles.reviewLink}
                          >
                            <Eye size={14} aria-hidden="true" />
                            Review
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className={styles.pagination}>
            <span className={styles.paginationSummary}>
              {loading
                ? "Loading sessions..."
                : total === 0
                  ? "No sessions"
                  : `Showing ${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} of ${total}`}
            </span>
            <div className={styles.paginationActions}>
              <button
                type="button"
                className={styles.paginationButton}
                disabled={loading || page <= 1}
                onClick={() => handleChangePage(Math.max(1, page - 1))}
              >
                Previous
              </button>
              <span className={styles.paginationPage}>
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                className={styles.paginationButton}
                disabled={loading || page >= totalPages}
                onClick={() => handleChangePage(page + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </div>
        </>
        )}
      </div>
    </section>
  );
}
