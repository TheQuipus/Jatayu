"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Eye, ShieldAlert, UserCheck, Users } from "lucide-react";
import {
  formatDisputeStatus,
  getAdminDisputeReviewHref,
  listAdminDisputes,
  type AdminDisputeCounts,
  type AdminDisputeItem,
} from "@/lib/adminDisputeApi";
import { formatUtcToLocalDate, formatUtcToLocalTime, parseUtcDate } from "@/lib/dateTimeUtils";
import styles from "./AdminDisputesPanel.module.css";

const FALLBACK_AVATAR = "/assets/img/profile-placeholder.svg";

const STATUS_TABS = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "dismissed", label: "Dismissed" },
  { id: "warned", label: "Warned" },
  { id: "suspended", label: "Suspended" },
] as const;

type StatusTabId = (typeof STATUS_TABS)[number]["id"];

export interface AdminDisputesPanelProps {
  searchQuery: string;
  onOpenCountSync?: (openCount: number) => void;
}

function formatDateTimeLabel(iso?: string | null): string {
  if (!iso) return "—";
  const parsed = parseUtcDate(iso);
  if (!parsed || Number.isNaN(parsed.getTime())) return "—";
  return `${formatUtcToLocalDate(parsed, { day: "numeric", month: "short", year: "numeric" })} • ${formatUtcToLocalTime(parsed)}`;
}

function getDisputeStatusClass(
  tone: "open" | "dismissed" | "warned" | "suspended" | "resolved",
): string {
  switch (tone) {
    case "open":
      return styles.statusOpen;
    case "warned":
      return styles.statusWarned;
    case "suspended":
      return styles.statusSuspended;
    case "resolved":
      return styles.statusResolved;
    case "dismissed":
    default:
      return styles.statusDismissed;
  }
}

function DisputeSectionTable({
  title,
  subtitle,
  icon,
  items,
  loading,
  emptyMessage,
}: {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  items: AdminDisputeItem[];
  loading: boolean;
  emptyMessage: string;
}) {
  return (
    <section className={styles.sectionBlock} aria-label={title}>
      <div className={styles.sectionHeader}>
        <div className={styles.sectionTitleRow}>
          <span className={styles.sectionIconBox} aria-hidden="true">
            {icon}
          </span>
          <div>
            <h2 className={styles.sectionTitle}>{title}</h2>
            <p className={styles.sectionSubtitle}>{subtitle}</p>
          </div>
        </div>
        <span className={styles.sectionCountBadge}>
          {loading ? "…" : `${items.length} ${items.length === 1 ? "Entry" : "Entries"}`}
        </span>
      </div>

      <div className={styles.tablePanel}>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th className={styles.colNum}>#</th>
                <th className={styles.colDispute}>Dispute</th>
                <th className={styles.colParticipant}>Complainer</th>
                <th className={styles.colParticipant}>Complainee</th>
                <th className={styles.colSession}>Session ID</th>
                <th className={styles.colStatus}>Status</th>
                <th className={styles.colActions}>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={`skeleton-${idx}`}>
                    <td className={styles.rowNum}>
                      <div className={styles.skeletonBox} style={{ width: 18, height: 14, margin: "0 auto" }} />
                    </td>
                    <td>
                      <div className={styles.skeletonBox} style={{ width: 90, height: 14, marginBottom: 6 }} />
                      <div className={styles.skeletonBox} style={{ width: 120, height: 11 }} />
                    </td>
                    <td>
                      <div className={styles.participantCell}>
                        <div className={`${styles.skeletonBox} ${styles.skeletonAvatar}`} />
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          <div className={styles.skeletonBox} style={{ width: 120, height: 14 }} />
                          <div className={styles.skeletonBox} style={{ width: 85, height: 11 }} />
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className={styles.participantCell}>
                        <div className={`${styles.skeletonBox} ${styles.skeletonAvatar}`} />
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          <div className={styles.skeletonBox} style={{ width: 120, height: 14 }} />
                          <div className={styles.skeletonBox} style={{ width: 85, height: 11 }} />
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className={styles.skeletonBox} style={{ width: 105, height: 14, marginBottom: 6 }} />
                      <div className={styles.skeletonBox} style={{ width: 130, height: 11 }} />
                    </td>
                    <td>
                      <div className={styles.skeletonBox} style={{ width: 90, height: 24, borderRadius: 999 }} />
                    </td>
                    <td>
                      <div className={styles.skeletonBox} style={{ width: 78, height: 30, borderRadius: 8 }} />
                    </td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <div className={styles.emptyState}>{emptyMessage}</div>
                  </td>
                </tr>
              ) : (
                items.map((item, idx) => {
                  const statusMeta = formatDisputeStatus(item.status, item.complainee?.role);
                  const reasonSummary =
                    item.reasonLabels?.length > 0
                      ? item.reasonLabels[0] + (item.reasonLabels.length > 1 ? ` +${item.reasonLabels.length - 1}` : "")
                      : item.reasonCode.replace(/_/g, " ");

                  return (
                    <tr key={item.id}>
                      <td className={styles.rowNum}>{idx + 1}</td>
                      <td>
                        <div className={styles.disputeNumber}>{item.disputeNumber}</div>
                        <div className={styles.disputeReasonMeta} title={item.reasonLabels?.join(", ") || item.reasonCode}>
                          {reasonSummary}
                        </div>
                      </td>
                      <td>
                        <div className={styles.participantCell}>
                          <Image
                            src={item.complainer?.avatar || FALLBACK_AVATAR}
                            alt=""
                            width={34}
                            height={34}
                            className={styles.participantAvatar}
                          />
                          <div>
                            <div className={styles.participantName}>
                              {item.complainer?.name || "User"}
                              <span className={styles.roleTag}>{item.complainer?.roleLabel}</span>
                            </div>
                            <div className={styles.participantMeta}>
                              {item.complainer?.email || "—"}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className={styles.participantCell}>
                          <Image
                            src={item.complainee?.avatar || FALLBACK_AVATAR}
                            alt=""
                            width={34}
                            height={34}
                            className={styles.participantAvatar}
                          />
                          <div>
                            <div className={styles.participantName}>
                              {item.complainee?.name || "User"}
                              <span className={styles.roleTag}>{item.complainee?.roleLabel}</span>
                            </div>
                            <div className={styles.participantMeta}>
                              {item.complainee?.email || "—"}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className={styles.sessionRef}>{item.sessionReferenceId}</div>
                        <div className={styles.sessionMeta}>
                          {formatDateTimeLabel(item.session?.scheduledStartAt || item.createdAt)}
                        </div>
                      </td>
                      <td>
                        <span className={`${styles.statusBadge} ${getDisputeStatusClass(statusMeta.tone)}`}>
                          {statusMeta.label}
                        </span>
                      </td>
                      <td>
                        <Link href={getAdminDisputeReviewHref(item.id)} className={styles.reviewLink}>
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
      </div>
    </section>
  );
}

export default function AdminDisputesPanel({
  searchQuery,
  onOpenCountSync,
}: AdminDisputesPanelProps) {
  const [statusTab, setStatusTab] = useState<StatusTabId>("all");
  const [expertDisputes, setExpertDisputes] = useState<AdminDisputeItem[]>([]);
  const [seekerDisputes, setSeekerDisputes] = useState<AdminDisputeItem[]>([]);
  const [counts, setCounts] = useState<AdminDisputeCounts>({
    total: 0,
    open: 0,
    dismissed: 0,
    warned: 0,
    suspended: 0,
    blacklisted: 0,
    resolved: 0,
    byExperts: 0,
    bySeekers: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    const seq = ++requestSeqRef.current;
    const controller = new AbortController();

    Promise.all([
      listAdminDisputes({
        status: statusTab,
        raisedByRole: "expert",
        search: searchQuery,
        limit: 50,
        signal: controller.signal,
      }),
      listAdminDisputes({
        status: statusTab,
        raisedByRole: "seeker",
        search: searchQuery,
        limit: 50,
        signal: controller.signal,
      }),
    ])
      .then(([expertRes, seekerRes]) => {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        setExpertDisputes(Array.isArray(expertRes.items) ? expertRes.items : []);
        setSeekerDisputes(Array.isArray(seekerRes.items) ? seekerRes.items : []);

        const mergedCounts: AdminDisputeCounts = {
          total: (expertRes.counts?.total ?? 0) + (seekerRes.counts?.total ?? 0),
          open: (expertRes.counts?.open ?? 0) + (seekerRes.counts?.open ?? 0),
          dismissed: (expertRes.counts?.dismissed ?? 0) + (seekerRes.counts?.dismissed ?? 0),
          warned: (expertRes.counts?.warned ?? 0) + (seekerRes.counts?.warned ?? 0),
          suspended: (expertRes.counts?.suspended ?? 0) + (seekerRes.counts?.suspended ?? 0),
          blacklisted: (expertRes.counts?.blacklisted ?? 0) + (seekerRes.counts?.blacklisted ?? 0),
          resolved: (expertRes.counts?.resolved ?? 0) + (seekerRes.counts?.resolved ?? 0),
          byExperts: expertRes.counts?.total ?? 0,
          bySeekers: seekerRes.counts?.total ?? 0,
        };
        setCounts(mergedCounts);
        if (onOpenCountSync && !searchQuery) {
          onOpenCountSync(mergedCounts.open);
        }
        setError("");
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Unable to load session disputes.");
        setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [statusTab, searchQuery, reloadTick, onOpenCountSync]);

  const tabCountFor = (id: StatusTabId): number => {
    switch (id) {
      case "all":
        return counts.total;
      case "open":
        return counts.open;
      case "dismissed":
        return counts.dismissed;
      case "warned":
        return counts.warned;
      case "suspended":
        return counts.suspended;
      default:
        return 0;
    }
  };

  return (
    <div className={styles.panelRoot}>
      <div className={styles.subFilterBar} role="tablist" aria-label="Filter disputes by status">
        {STATUS_TABS.map((tab) => {
          const isActive = statusTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`${styles.subFilterPill} ${isActive ? styles.subFilterPillActive : ""}`}
              onClick={() => {
                if (tab.id !== statusTab) {
                  setLoading(true);
                  setStatusTab(tab.id);
                }
              }}
            >
              <span>{tab.label}</span>
              <span className={styles.subFilterCount}>{tabCountFor(tab.id)}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className={styles.errorBanner} role="alert">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <ShieldAlert size={16} aria-hidden="true" />
            {error}
          </span>
          <button
            type="button"
            className={styles.retryBtn}
            onClick={() => {
              setLoading(true);
              setError("");
              setReloadTick((t) => t + 1);
            }}
          >
            Retry
          </button>
        </div>
      )}

      <DisputeSectionTable
        title="By Experts"
        subtitle="Disputes and client issues reported by experts"
        icon={<UserCheck size={17} />}
        items={expertDisputes}
        loading={loading}
        emptyMessage="No expert-reported client disputes match your current filter."
      />

      <DisputeSectionTable
        title="By Seekers"
        subtitle="Disputes and expert issues reported by seekers"
        icon={<Users size={17} />}
        items={seekerDisputes}
        loading={loading}
        emptyMessage="No seeker-reported expert disputes match your current filter."
      />
    </div>
  );
}

