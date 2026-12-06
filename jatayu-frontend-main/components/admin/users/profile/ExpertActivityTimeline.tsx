"use client";

import { useMemo } from "react";
import { AlertTriangle, Clock } from "lucide-react";
import type {
  ExpertTimelineEvent,
  ExpertTimelineFilterCategory,
  ExpertTimelineResponse,
} from "@/lib/adminExpertApi";
import {
  TIMELINE_FILTER_TABS,
  filterAndSortTimelineEvents,
  formatActorLine,
  formatTimelineAmount,
  formatTimelineTimestamp,
} from "@/lib/expertTimelineUtils";
import styles from "./ExpertActivityTimeline.module.css";

type ExpertActivityTimelineProps = {
  timeline?: ExpertTimelineResponse;
  activeFilter: ExpertTimelineFilterCategory;
  onFilterChange: (filter: ExpertTimelineFilterCategory) => void;
  subtitle?: string;
  filterTabs?: Array<{ id: ExpertTimelineFilterCategory; label: string }>;
  highlightEventTypes?: string[];
  loading?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onSelectEvent?: (event: ExpertTimelineEvent) => void;
};

function getToneKey(eventType: string): string {
  switch (eventType) {
    case "approve":
    case "approved":
    case "application_approved":
    case "onboarding_completed":
    case "session_accepted":
    case "account_reactivated":
      return "Approve";
    case "wallet_credited":
    case "wallet_refunded":
      return "Wallet";
    case "wallet_debited":
    case "wallet_reversed":
    case "clarification":
    case "account_flagged":
    case "session_expired":
      return "Clarification";
    case "reject":
    case "rejected":
    case "session_rejected":
    case "session_payment_failed":
    case "account_suspended":
    case "account_blacklisted":
    case "dropout":
      return "Reject";
    case "on_hold":
    case "account_on_hold":
      return "Hold";
    case "clarification_response":
    case "session_requested":
    case "session_booked":
    case "session_extended":
    case "review_received":
    case "review_submitted":
    case "review_replied":
    case "payment_captured":
      return "Response";
    case "account_verified":
    case "kyc_verified":
    case "session_completed":
      return "Verified";
    case "account_registered":
    case "section_submitted":
    case "calendar_connected":
      return "Submitted";
    case "section_skipped":
      return "Skipped";
    case "dropout_followup_sent":
    case "application_submitted":
    case "support_ticket_opened":
    case "support_ticket_closed":
      return "AppSubmitted";
    default:
      return "Default";
  }
}

export default function ExpertActivityTimeline({
  timeline,
  activeFilter,
  onFilterChange,
  subtitle = "Onboarding, approval & live activity rail",
  filterTabs = TIMELINE_FILTER_TABS,
  highlightEventTypes = ["application_approved"],
  loading = false,
  loadingMore = false,
  onLoadMore,
  onSelectEvent,
}: ExpertActivityTimelineProps) {
  const items = useMemo(
    () => filterAndSortTimelineEvents(timeline?.items || [], activeFilter),
    [timeline?.items, activeFilter],
  );

  const counts = timeline?.counts;
  const totalCount = counts?.[activeFilter] ?? items.length;

  return (
    <section className={styles.timelineCard} aria-label="Expert Activity Timeline">
      <div className={styles.timelineHeader}>
        <div className={styles.timelineTitleRow}>
          <h3 className={styles.timelineTitle}>Timeline</h3>
          <span className={styles.timelineCountBadge}>
            {totalCount} {totalCount === 1 ? "entry" : "entries"}
          </span>
        </div>
        <p className={styles.timelineSubtitle}>
          {subtitle}
        </p>

        <div className={styles.filterPills} role="tablist" aria-label="Filter timeline events">
          {filterTabs.map((tab) => {
            const count = counts?.[tab.id];
            const isActive = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`${styles.filterPill} ${isActive ? styles.filterPillActive : ""}`}
                onClick={() => onFilterChange(tab.id)}
              >
                <span>{tab.label}</span>
                {typeof count === "number" && (
                  <span className={styles.filterCount}>{count}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {timeline?.warnings && timeline.warnings.length > 0 && (
        <div className={styles.warningBanner} role="status">
          <AlertTriangle size={13} aria-hidden="true" />
          <span>{timeline.warnings[0]}</span>
        </div>
      )}

      <div className={styles.timelineScrollContainer}>
        {loading && items.length === 0 ? (
          <div className={styles.emptyState}>
            <Clock size={18} className={styles.emptyStateIcon} aria-hidden="true" />
            <p>Loading timeline activity...</p>
          </div>
        ) : items.length === 0 ? (
          <div className={styles.emptyState}>
            <Clock size={18} className={styles.emptyStateIcon} aria-hidden="true" />
            <p>No activity recorded for this filter yet.</p>
          </div>
        ) : (
          <ul className={styles.timelineList} role="list">
            {items.map((entry, index) => {
              const isLast = index === items.length - 1;
              const tone = getToneKey(entry.eventType);
              const isApproval = highlightEventTypes.includes(entry.eventType);
              const isInteractive = Boolean(
                onSelectEvent &&
                (entry.filterGroup === "wallet" ||
                  entry.filterGroup === "sessions" ||
                  entry.bookingId),
              );
              const amountLabel = entry.amountDisplay || formatTimelineAmount(entry.amountPaise);
              const amountToneClass = entry.amountTone
                ? (entry.amountTone === "positive"
                    ? styles.amountPositive
                    : entry.amountTone === "negative"
                      ? styles.amountNegative
                      : styles.amountNeutral)
                : ((entry.amountPaise || 0) >= 0 ? styles.amountPositive : styles.amountNegative);

              return (
                <li key={entry.id} className={styles.timelineItem} role="listitem">
                  {!isLast && <div className={styles.timelineRailLine} aria-hidden="true" />}
                  <div
                    className={`${styles.timelineBullet} ${styles[`bullet${tone}`] || styles.bulletDefault}`}
                    aria-hidden="true"
                  />

                  <div
                    className={`${styles.itemCard} ${isApproval ? styles.itemCardApproval : ""} ${isInteractive ? styles.itemCardInteractive : ""}`}
                    role={isInteractive ? "button" : undefined}
                    tabIndex={isInteractive ? 0 : undefined}
                    onClick={() => {
                      if (isInteractive && onSelectEvent) onSelectEvent(entry);
                    }}
                    onKeyDown={(e) => {
                      if (isInteractive && onSelectEvent && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault();
                        onSelectEvent(entry);
                      }
                    }}
                    title={
                      isInteractive
                        ? entry.filterGroup === "wallet"
                          ? "View Wallet & Credits"
                          : "View in Session History"
                        : undefined
                    }
                  >
                    <div className={styles.itemHeaderRow}>
                      <h4 className={styles.itemTitle}>{entry.title}</h4>
                      <span className={`${styles.itemBadge} ${styles[`badge${tone}`] || styles.badgeDefault}`}>
                        {entry.badgeLabel}
                      </span>
                    </div>

                    <div className={styles.itemMetaRow}>
                      <span>{formatTimelineTimestamp(entry.timestamp, entry.category)}</span>
                      {amountLabel && (
                        <span className={`${styles.amountPill} ${amountToneClass}`}>
                          {amountLabel}
                        </span>
                      )}
                    </div>

                    <div className={styles.itemActorRow}>
                      <span>{formatActorLine(entry)}</span>
                    </div>

                    {entry.description && (
                      <p className={styles.itemBody}>{entry.description}</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {timeline?.hasMore && onLoadMore && (
          <div className={styles.loadMoreWrap}>
            <button
              type="button"
              className={styles.loadMoreBtn}
              disabled={loadingMore}
              onClick={onLoadMore}
            >
              {loadingMore ? "Loading..." : "Load older activity"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

