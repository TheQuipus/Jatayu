"use client";

import { useMemo } from "react";
import { Clock } from "lucide-react";
import type { AdminBookingTimelineEvent } from "@/lib/adminSessionApi";
import { formatUtcToLocalDate, formatUtcToLocalTime, parseUtcDate } from "@/lib/dateTimeUtils";
import styles from "./SessionAuditTimeline.module.css";

export interface SessionAuditTimelineProps {
  events?: AdminBookingTimelineEvent[];
  className?: string;
}

function formatTimelineTimestamp(isoString: string): string {
  if (!isoString) return "";
  const parsed = parseUtcDate(isoString);
  if (!parsed || Number.isNaN(parsed.getTime())) return isoString;
  return `${formatUtcToLocalDate(parsed, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })} • ${formatUtcToLocalTime(parsed)}`;
}

function formatActorLabel(actorRole: string): string {
  const normalized = String(actorRole || "system").trim().toLowerCase();
  if (normalized === "admin") return "Action by Platform Admin";
  if (normalized === "expert") return "Action by Expert";
  if (normalized === "seeker") return "Action by Customer (Seeker)";
  return "Recorded by System";
}

function getToneForAction(
  action: string,
  settlementHeld: boolean,
): "green" | "amber" | "red" | "blue" | "neutral" {
  const normalized = String(action || "").toLowerCase();
  if (settlementHeld) return "amber";
  if (normalized.includes("cancelled") || normalized.includes("declined") || normalized.includes("failed")) {
    return "red";
  }
  if (
    normalized.includes("confirmed") ||
    normalized.includes("accepted") ||
    normalized.includes("captured") ||
    normalized.includes("credits") ||
    normalized.includes("refund.completed")
  ) {
    return "green";
  }
  if (normalized.includes("completed") || normalized.includes("reviewed")) {
    return "blue";
  }
  if (normalized.includes("poked") || normalized.includes("pending")) {
    return "amber";
  }
  return "neutral";
}

function getBadgeLabel(action: string): string {
  const normalized = String(action || "").toLowerCase();
  if (normalized === "booking.created") return "CREATED";
  if (normalized === "payment.captured" || normalized === "payment.credits") return "PAID";
  if (normalized === "booking.confirmed" || normalized === "booking.accepted") return "CONFIRMED";
  if (normalized === "booking.declined") return "DECLINED";
  if (normalized === "booking.poked") return "REMINDER";
  if (normalized === "booking.cancelled") return "CANCELLED";
  if (normalized === "booking.completed") return "COMPLETED";
  if (normalized === "booking.reviewed") return "REVIEWED";
  if (normalized === "refund.completed") return "REFUNDED";
  if (normalized === "refund.failed") return "REFUND ISSUE";
  return normalized.replaceAll(".", " ").toUpperCase() || "EVENT";
}

export default function SessionAuditTimeline({
  events = [],
  className,
}: SessionAuditTimelineProps) {
  const orderedEvents = useMemo(() => {
    return [...events].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    );
  }, [events]);

  return (
    <div className={`${styles.timelineCard} ${className || ""}`.trim()}>
      <div className={styles.timelineHeader}>
        <div className={styles.timelineTitleRow}>
          <h3 className={styles.timelineTitle}>Timeline</h3>
          {orderedEvents.length > 0 && (
            <span className={styles.timelineCountBadge}>
              {orderedEvents.length} {orderedEvents.length === 1 ? "entry" : "entries"}
            </span>
          )}
        </div>
        <p className={styles.timelineSubtitle}>Session lifecycle & audit activity rail</p>
      </div>

      <div className={styles.timelineScrollContainer}>
        {orderedEvents.length === 0 ? (
          <div className={styles.emptyState}>
            <Clock size={20} className={styles.emptyStateIcon} aria-hidden="true" />
            <p>No session activity recorded yet.</p>
          </div>
        ) : (
          <ul className={styles.timelineList} role="list">
            {orderedEvents.map((entry, index) => {
              const isLast = index === orderedEvents.length - 1;
              const settlementHeld = Boolean(entry.metadata?.holdSettlementForReview);
              const expertNotes =
                typeof entry.metadata?.expertNotes === "string" && entry.metadata.expertNotes.trim()
                  ? entry.metadata.expertNotes.trim()
                  : null;
              const tone = getToneForAction(entry.action, settlementHeld);
              const bulletClass =
                tone === "green"
                  ? styles.bulletGreen
                  : tone === "amber"
                    ? styles.bulletAmber
                    : tone === "red"
                      ? styles.bulletRed
                      : tone === "blue"
                        ? styles.bulletBlue
                        : styles.bulletNeutral;
              const badgeClass =
                tone === "green"
                  ? styles.badgeGreen
                  : tone === "amber"
                    ? styles.badgeAmber
                    : tone === "red"
                      ? styles.badgeRed
                      : tone === "blue"
                        ? styles.badgeBlue
                        : styles.badgeNeutral;

              return (
                <li
                  key={entry.id || `${entry.action}-${entry.timestamp}-${index}`}
                  className={styles.timelineItem}
                  role="listitem"
                >
                  {!isLast && <div className={styles.timelineRailLine} aria-hidden="true" />}
                  <div className={`${styles.timelineBullet} ${bulletClass}`} aria-hidden="true" />

                  <div className={styles.itemCard}>
                    <div className={styles.itemHeaderRow}>
                      <h4 className={styles.itemTitle}>{entry.title}</h4>
                      <div className={styles.badgeGroup}>
                        <span className={`${styles.itemBadge} ${badgeClass}`}>
                          {getBadgeLabel(entry.action)}
                        </span>
                        {settlementHeld && (
                          <span className={`${styles.itemBadge} ${styles.badgeAmber}`}>
                            SETTLEMENT HELD
                          </span>
                        )}
                      </div>
                    </div>

                    <div className={styles.itemMetaRow}>
                      <span>{formatTimelineTimestamp(entry.timestamp)}</span>
                    </div>

                    <div className={styles.itemActorRow}>
                      <span>{formatActorLabel(entry.actorRole)}</span>
                    </div>

                    {entry.reasonLabel && (
                      <p className={styles.itemBody}>
                        <strong>Reason:</strong> {entry.reasonLabel}
                      </p>
                    )}

                    {entry.notes && entry.notes !== entry.reasonLabel && (
                      entry.actorRole === "admin" && entry.action === "booking.cancelled" ? (
                        <div className={styles.expertNoteSubBox}>
                          <strong>Seeker Note:</strong> {entry.notes}
                        </div>
                      ) : (
                        <p className={styles.itemBody}>{entry.notes}</p>
                      )
                    )}

                    {expertNotes && (
                      <div className={styles.expertNoteSubBox}>
                        <strong>Expert Note:</strong> {expertNotes}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
