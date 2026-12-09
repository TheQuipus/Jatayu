"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Flag,
  ShieldAlert,
  UserX,
  XCircle,
} from "lucide-react";
import ConfirmModal from "@/components/ui/ConfirmModal";
import {
  formatDisputeStatus,
  getAdminDisputeDetail,
  resolveAdminDispute,
  type AdminDisputeDetailResponse,
  type DisputeModerationAction,
} from "@/lib/adminDisputeApi";
import {
  formatAdminPaymentStatus,
  formatAdminSessionStatus,
  formatConsultationTypeLabel,
  formatDurationMinutesLabel,
  formatPaiseToRupees,
  getAdminSessionReviewHref,
} from "@/lib/adminSessionApi";
import { formatUtcToLocalDate, formatUtcToLocalTime, parseUtcDate } from "@/lib/dateTimeUtils";
import SessionAuditTimeline from "./SessionAuditTimeline";
import styles from "./AdminDisputeDetail.module.css";

const FALLBACK_AVATAR = "/assets/img/profile-placeholder.svg";

export interface AdminDisputeDetailProps {
  disputeId?: string;
}

function formatDateTimeRange(startIso?: string | null, endIso?: string | null): { date: string; timeRange: string } {
  if (!startIso) return { date: "—", timeRange: "—" };
  const start = parseUtcDate(startIso);
  const end = endIso ? parseUtcDate(endIso) : null;
  if (!start || Number.isNaN(start.getTime())) {
    return { date: "—", timeRange: "—" };
  }
  const date = formatUtcToLocalDate(start, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const startTime = formatUtcToLocalTime(start);
  const endTime = end && !Number.isNaN(end.getTime()) ? formatUtcToLocalTime(end) : "";
  return {
    date,
    timeRange: endTime ? `${startTime} – ${endTime}` : startTime,
  };
}

function formatTimestamp(iso?: string | null): string {
  if (!iso) return "—";
  const parsed = parseUtcDate(iso);
  if (!parsed || Number.isNaN(parsed.getTime())) return "—";
  return `${formatUtcToLocalDate(parsed, { day: "numeric", month: "short", year: "numeric" })} at ${formatUtcToLocalTime(parsed)}`;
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

function getAccountStatusBadgeClass(status?: string | null, isBlacklisted?: boolean): string {
  if (isBlacklisted || status === "blacklisted") return styles.accountBlacklisted;
  if (status === "suspended") return styles.accountSuspended;
  return styles.accountActive;
}

function formatAccountStatusLabel(status?: string | null, isBlacklisted?: boolean): string {
  if (isBlacklisted || status === "blacklisted") return "Blacklisted";
  if (status === "suspended") return "Suspended";
  if (status === "on_hold") return "On Hold";
  if (status === "flagged") return "Flagged";
  return "Active";
}

function getActionLabel(action: DisputeModerationAction, targetLabel: string): string {
  switch (action) {
    case "dismiss":
      return "Dismiss";
    case "warn":
      return "Warn";
    case "suspend":
      return `Suspend ${targetLabel}`;
  }
}

export default function AdminDisputeDetail({ disputeId }: AdminDisputeDetailProps = {}) {
  const searchParams = useSearchParams();
  const resolvedDisputeId = (disputeId ?? searchParams.get("disputeId") ?? "").trim();

  const [detail, setDetail] = useState<AdminDisputeDetailResponse | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionSuccess, setActionSuccess] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const [pendingAction, setPendingAction] = useState<DisputeModerationAction | null>(null);
  const [actionNotes, setActionNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const requestSeqRef = useRef(0);

  const requestKey = `${resolvedDisputeId}:${reloadTick}`;
  const loading = Boolean(resolvedDisputeId) && loadedKey !== requestKey;

  useEffect(() => {
    if (!resolvedDisputeId) return;
    const seq = ++requestSeqRef.current;
    const controller = new AbortController();
    const keyForRun = `${resolvedDisputeId}:${reloadTick}`;

    getAdminDisputeDetail(resolvedDisputeId, controller.signal)
      .then((res) => {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        setDetail(res);
        setLoadError("");
        setLoadedKey(keyForRun);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setLoadError(err instanceof Error ? err.message : "Unable to load dispute details.");
        setLoadedKey(keyForRun);
      });

    return () => {
      controller.abort();
    };
  }, [resolvedDisputeId, reloadTick]);

  const handleOpenAction = (action: DisputeModerationAction) => {
    setActionError("");
    setActionSuccess("");
    setActionNotes("");
    setPendingAction(action);
  };

  const handleConfirmModeration = useCallback(async () => {
    if (!pendingAction || !detail?.dispute?.id || isSubmitting) return;
    const actionToExecute = pendingAction;
    const trimmedNotes = actionNotes.trim();
    if (actionToExecute !== "dismiss" && trimmedNotes.length < 5) {
      setActionError("Please enter at least 5 characters explaining this moderation action.");
      return;
    }

    setIsSubmitting(true);
    setActionError("");
    try {
      const response = await resolveAdminDispute(detail.dispute.id, {
        action: actionToExecute,
        resolutionNotes: trimmedNotes || undefined,
        warningMessage: actionToExecute === "warn" ? trimmedNotes : undefined,
      });
      setDetail((prev) => (prev ? { ...prev, dispute: response.dispute } : prev));
      setActionSuccess(`Complaint ${detail.dispute.disputeNumber} updated to "${response.dispute.status}".`);
      setReloadTick((t) => t + 1);
    } catch (err: unknown) {
      const apiErr = err as { code?: string; message?: string };
      setActionError(apiErr?.message || "Unable to update dispute status.");
      if (apiErr?.code === "DISPUTE_ALREADY_CLOSED") {
        setReloadTick((t) => t + 1);
      }
    } finally {
      setIsSubmitting(false);
      setPendingAction(null);
    }
  }, [pendingAction, actionNotes, detail, isSubmitting]);

  const backHref = "/admin/sessions?status=disputed";

  if (!resolvedDisputeId) {
    return (
      <section className={styles.page}>
        <div className={`container ${styles.pageInner}`}>
          <div className={styles.topBar}>
            <Link href={backHref} className={styles.backLink}>
              <ArrowLeft size={15} aria-hidden="true" />
              Back to Disputes
            </Link>
          </div>
          <div className={styles.stateBox}>
            <p>No dispute ID was specified. Select a complaint from the Disputes tab to review.</p>
          </div>
        </div>
      </section>
    );
  }

  const activeDetail = detail && (detail.dispute.id === resolvedDisputeId || detail.dispute.disputeNumber === resolvedDisputeId) ? detail : null;

  if (loading && !activeDetail) {
    return (
      <section className={styles.page}>
        <div className={`container ${styles.pageInner}`}>
          <div className={styles.topBar}>
            <Link href={backHref} className={styles.backLink}>
              <ArrowLeft size={15} aria-hidden="true" />
              Back to Disputes
            </Link>
          </div>
          <div className={styles.stateBox}>Loading dispute details...</div>
        </div>
      </section>
    );
  }

  if (loadError || !activeDetail) {
    return (
      <section className={styles.page}>
        <div className={`container ${styles.pageInner}`}>
          <div className={styles.topBar}>
            <Link href={backHref} className={styles.backLink}>
              <ArrowLeft size={15} aria-hidden="true" />
              Back to Disputes
            </Link>
          </div>
          <div className={styles.stateBox} role="alert">
            <p>{loadError || "Dispute not found."}</p>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => {
                setLoadError("");
                setReloadTick((t) => t + 1);
              }}
            >
              Retry
            </button>
          </div>
        </div>
      </section>
    );
  }

  const { dispute, booking, payout, timeline } = activeDetail;
  const statusMeta = formatDisputeStatus(dispute.status, dispute.complainee?.role);
  const isOpen = dispute.status === "open" || dispute.status === "under_review";
  const complaineeIsSeeker = dispute.complainee?.role === "seeker";
  const targetLabel = complaineeIsSeeker ? "Client" : "Expert";
  const suspendLabel = `Suspend ${targetLabel}`;

  const schedule = formatDateTimeRange(booking?.scheduledStartAt, booking?.scheduledEndAt);
  const bookingStatusMeta = booking ? formatAdminSessionStatus(booking.status) : null;
  const paymentMeta = booking
    ? formatAdminPaymentStatus(booking.paymentStatus, null, null)
    : null;

  const complainerProfileHref =
    dispute.complainer?.role === "expert" && dispute.complainer?.id
      ? `/admin/users/expert/${encodeURIComponent(dispute.complainer.id)}`
      : dispute.complainer?.id
        ? `/admin/users/seeker/${encodeURIComponent(dispute.complainer.id)}`
        : null;

  const complaineeProfileHref =
    dispute.complainee?.role === "expert" && dispute.complainee?.id
      ? `/admin/users/expert/${encodeURIComponent(dispute.complainee.id)}`
      : dispute.complainee?.id
        ? `/admin/users/seeker/${encodeURIComponent(dispute.complainee.id)}`
        : null;

  const modalRequiresNotes = pendingAction !== null && pendingAction !== "dismiss";
  const modalConfirmDisabled =
    isSubmitting || (modalRequiresNotes && actionNotes.trim().length < 5);

  const mappedTimelineEvents = timeline.map((ev) => ({
    id: ev.id,
    action: ev.action,
    title: ev.title,
    timestamp: ev.timestamp,
    actorRole: ev.actorRole,
    actorId: null,
    reasonCode: null,
    reasonLabel: null,
    notes: ev.notes,
    metadata: null,
  }));

  return (
    <section className={styles.page}>
      <div className={`container ${styles.pageInner}`}>
        <div className={styles.topBar}>
          <div className={styles.topLeft}>
            <Link href={backHref} className={styles.backLink}>
              <ArrowLeft size={15} aria-hidden="true" />
              Back to Disputes
            </Link>
            <span className={styles.refBadge}>{dispute.disputeNumber}</span>
            <span className={`${styles.statusPill} ${getDisputeStatusClass(statusMeta.tone)}`}>
              {statusMeta.label}
            </span>
          </div>

          {booking?.id && (
            <div className={styles.topActions}>
              <Link href={getAdminSessionReviewHref(booking.id)} className={styles.secondaryBtn}>
                <ExternalLink size={14} aria-hidden="true" />
                View Session ({dispute.sessionReferenceId})
              </Link>
            </div>
          )}
        </div>

        {actionError && (
          <div className={styles.errorBanner} role="alert">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <ShieldAlert size={16} aria-hidden="true" />
              {actionError}
            </span>
          </div>
        )}

        {actionSuccess && (
          <div className={styles.successBanner} role="status">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <CheckCircle2 size={16} aria-hidden="true" />
              {actionSuccess}
            </span>
          </div>
        )}

        <div className={styles.gridLayout}>
          <aside className={styles.leftCol}>
            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Parties Involved</h2>
              </div>

              <div className={styles.participantSection}>
                <span className={styles.roleLabel}>
                  Complainer ({dispute.complainer?.roleLabel || "Reporter"})
                </span>
                <div className={styles.participantRow}>
                  <Image
                    src={dispute.complainer?.avatar || FALLBACK_AVATAR}
                    alt=""
                    width={44}
                    height={44}
                    className={styles.avatar}
                  />
                  <div className={styles.participantInfo}>
                    <p className={styles.participantName}>{dispute.complainer?.name || "User"}</p>
                    {dispute.complainer?.email && (
                      <p className={styles.participantSub}>{dispute.complainer.email}</p>
                    )}
                    {complainerProfileHref && (
                      <Link href={complainerProfileHref} className={styles.profileInlineLink}>
                        Open User Profile
                      </Link>
                    )}
                  </div>
                </div>
              </div>

              <div className={styles.participantDivider} />

              <div className={styles.participantSection}>
                <div className={styles.roleHeaderRow}>
                  <span className={styles.roleLabel}>
                    Complainee ({dispute.complainee?.roleLabel || "Reported"})
                  </span>
                  <span
                    className={`${styles.accountBadge} ${getAccountStatusBadgeClass(
                      dispute.complainee?.accountStatus,
                      dispute.complainee?.isBlacklisted,
                    )}`}
                  >
                    {formatAccountStatusLabel(
                      dispute.complainee?.accountStatus,
                      dispute.complainee?.isBlacklisted,
                    )}
                  </span>
                </div>
                <div className={styles.participantRow}>
                  <Image
                    src={dispute.complainee?.avatar || FALLBACK_AVATAR}
                    alt=""
                    width={44}
                    height={44}
                    className={styles.avatar}
                  />
                  <div className={styles.participantInfo}>
                    <p className={styles.participantName}>{dispute.complainee?.name || "User"}</p>
                    {dispute.complainee?.email && (
                      <p className={styles.participantSub}>{dispute.complainee.email}</p>
                    )}
                    {complaineeProfileHref && (
                      <Link href={complaineeProfileHref} className={styles.profileInlineLink}>
                        Open User Profile
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <SessionAuditTimeline events={mappedTimelineEvents} />
          </aside>

          <main className={styles.mainCol}>
            <article className={styles.card}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Status &amp; Moderation</h2>
                <span className={`${styles.statusPill} ${getDisputeStatusClass(statusMeta.tone)}`}>
                  {statusMeta.label}
                </span>
              </div>

              {isOpen ? (
                <>
                  <p className={styles.moderationLead}>
                    Review the complaint evidence and session details below, then choose an enforcement action for{" "}
                    <strong>{dispute.complainee?.name}</strong> ({targetLabel}).
                  </p>
                  <div className={styles.moderationActionsGrid}>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => handleOpenAction("dismiss")}
                      className={`${styles.actionBtn} ${styles.actionDismiss}`}
                    >
                      <XCircle size={16} aria-hidden="true" />
                      <span>Dismiss</span>
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => handleOpenAction("warn")}
                      className={`${styles.actionBtn} ${styles.actionWarn}`}
                    >
                      <AlertTriangle size={16} aria-hidden="true" />
                      <span>Warn</span>
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => handleOpenAction("suspend")}
                      className={`${styles.actionBtn} ${styles.actionSuspend}`}
                    >
                      <UserX size={16} aria-hidden="true" />
                      <span>{suspendLabel}</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className={styles.resolvedSummaryBox}>
                  <div className={styles.metaGrid}>
                    <div className={styles.metaItem}>
                      <span className={styles.metaLabel}>Action Taken</span>
                      <span className={styles.metaValue}>{statusMeta.label}</span>
                      <span className={styles.metaHint}>
                        Updated on {formatTimestamp(dispute.resolvedAt)}
                      </span>
                    </div>
                    <div className={styles.metaItem}>
                      <span className={styles.metaLabel}>Reviewed By</span>
                      <span className={styles.metaValue}>
                        {dispute.resolvedByAdmin?.fullName || "Platform Admin"}
                      </span>
                      {dispute.resolvedByAdmin?.email && (
                        <span className={styles.metaHint}>{dispute.resolvedByAdmin.email}</span>
                      )}
                    </div>
                  </div>
                  {(dispute.warningMessage || dispute.resolutionNotes) && (
                    <div className={styles.noteBox}>
                      <span className={styles.metaLabel}>
                        {dispute.status === "warned" ? "Warning Issued" : "Admin Review Notes"}
                      </span>
                      <p className={styles.noteBody}>
                        {dispute.warningMessage || dispute.resolutionNotes}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </article>

            <article className={styles.card}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Complaint Details</h2>
                <span className={styles.metaTimestamp}>
                  Filed {formatTimestamp(dispute.createdAt)}
                </span>
              </div>

              <div className={styles.reasonsWrap}>
                <span className={styles.metaLabel}>Reported Reasons</span>
                <div className={styles.reasonPills}>
                  {(dispute.reasonLabels?.length ? dispute.reasonLabels : [dispute.reasonCode.replace(/_/g, " ")]).map(
                    (label) => (
                      <span key={label} className={styles.reasonPill}>
                        <Flag size={12} aria-hidden="true" />
                        {label}
                      </span>
                    ),
                  )}
                </div>
              </div>

              <div className={styles.queryBox}>
                <span className={styles.metaLabel}>Detailed Explanation</span>
                <p className={styles.queryContext}>{dispute.description}</p>
              </div>
            </article>

            {booking && (
              <article className={styles.card}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>Session Details</h2>
                  {bookingStatusMeta && (
                    <span className={styles.sessionStatusBadge}>{bookingStatusMeta.label}</span>
                  )}
                </div>

                <div className={styles.metaGrid}>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Session ID</span>
                    <span className={styles.metaValueMono}>{dispute.sessionReferenceId}</span>
                    <span className={styles.metaHint}>Booking UUID: {booking.id}</span>
                  </div>

                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Scheduled Date &amp; Time</span>
                    <span className={styles.metaValue}>{schedule.date}</span>
                    <span className={styles.metaHint}>
                      {schedule.timeRange} ({booking.timezone || "Asia/Kolkata"})
                    </span>
                  </div>

                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Length &amp; Format</span>
                    <span className={styles.metaValue}>
                      {formatDurationMinutesLabel(booking.durationMinutes)}
                    </span>
                    <span className={styles.metaHint}>
                      {formatConsultationTypeLabel(booking.consultationType)}
                    </span>
                  </div>

                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Payment &amp; Payout</span>
                    <span className={styles.metaValue}>
                      {formatPaiseToRupees(booking.totalAmount)} ({paymentMeta?.label || booking.paymentStatus})
                    </span>
                    <span className={styles.metaHint}>
                      {payout
                        ? `Expert Payout: ${payout.status.replace(/_/g, " ")}`
                        : "No payout record queued"}
                    </span>
                  </div>
                </div>

                <div className={styles.queryBox}>
                  <span className={styles.metaLabel}>Session Subject &amp; Context</span>
                  <h3 className={styles.querySubject}>
                    {booking.subject || "Consultation Session"}
                  </h3>
                  <p className={styles.queryContext}>
                    {booking.context || "No additional context submitted."}
                  </p>
                </div>
              </article>
            )}
          </main>
        </div>
      </div>

      {pendingAction && (
        <ConfirmModal
          isOpen={true}
          onClose={() => {
            if (!isSubmitting) setPendingAction(null);
          }}
          onConfirm={() => {
            void handleConfirmModeration();
          }}
          confirmDisabled={modalConfirmDisabled}
          title={
            pendingAction === "dismiss"
              ? "Dismiss Complaint"
              : pendingAction === "warn"
                ? `Warn ${targetLabel}`
                : suspendLabel
          }
          confirmText={`Confirm ${getActionLabel(pendingAction, targetLabel)}`}
          cancelText="Cancel"
          variant={pendingAction === "warn" ? "warning" : pendingAction === "dismiss" ? "default" : "danger"}
          icon={
            pendingAction === "warn" ? (
              <AlertTriangle size={32} style={{ color: "#d97706" }} />
            ) : (
              <AlertTriangle size={32} style={{ color: pendingAction === "dismiss" ? "var(--ink)" : "var(--pomegranate)" }} />
            )
          }
          message={
            <div className={styles.confirmModalBody}>
              <p className={styles.confirmModalText}>
                {pendingAction === "dismiss" && (
                  <>
                    You are dismissing complaint <strong>{dispute.disputeNumber}</strong> against{" "}
                    <strong>{dispute.complainee?.name}</strong>. No account penalty will be applied.
                  </>
                )}
                {pendingAction === "warn" && (
                  <>
                    You are issuing an official conduct warning to{" "}
                    <strong>{dispute.complainee?.name}</strong> ({targetLabel}) for{" "}
                    <strong>{dispute.disputeNumber}</strong>. They will be notified in-app and via email.
                  </>
                )}
                {pendingAction === "suspend" && (
                  <>
                    You are suspending <strong>{dispute.complainee?.name}</strong> ({targetLabel}). All active
                    sessions will be terminated and login blocked until an administrator reactivates the account.
                  </>
                )}
              </p>

              <div className={styles.confirmNotesGroup}>
                <label htmlFor="moderation-notes" className={styles.confirmNotesLabel}>
                  {pendingAction === "warn"
                    ? "Official Warning Message *"
                    : pendingAction === "dismiss"
                      ? "Dismissal Reason (Optional)"
                      : "Enforcement Reason *"}
                </label>
                <textarea
                  id="moderation-notes"
                  className={styles.confirmNotesInput}
                  rows={3}
                  value={actionNotes}
                  onChange={(e) => setActionNotes(e.target.value)}
                  placeholder={
                    pendingAction === "warn"
                      ? "Write the official warning message that will be sent to the user..."
                      : pendingAction === "dismiss"
                        ? "Optional internal note explaining why this complaint is being dismissed..."
                        : "Provide a clear reason for this enforcement action (minimum 5 characters)..."
                  }
                />
                {modalRequiresNotes && actionNotes.trim().length > 0 && actionNotes.trim().length < 5 && (
                  <span className={styles.confirmNotesHint}>Please enter at least 5 characters.</span>
                )}
              </div>
            </div>
          }
        />
      )}
    </section>
  );
}

