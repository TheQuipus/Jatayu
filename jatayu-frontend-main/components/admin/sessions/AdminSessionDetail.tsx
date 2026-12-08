"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Ban, CalendarClock, Info, X } from "lucide-react";
import { ADMIN_SESSIONS_HREF } from "@/lib/adminDashboard";
import {
  formatAdminPaymentStatus,
  formatAdminSessionStatus,
  formatConsultationTypeLabel,
  formatDurationMinutesLabel,
  formatPaiseToRupees,
  getAdminBookingDetail,
  type AdminBookingDetailResponse,
} from "@/lib/adminSessionApi";
import { formatUtcToLocalDate, formatUtcToLocalTime, parseUtcDate } from "@/lib/dateTimeUtils";
import AdminCancelBookingModal from "./AdminCancelBookingModal";
import SessionAuditTimeline from "./SessionAuditTimeline";
import styles from "./AdminSessionDetail.module.css";

const FALLBACK_AVATAR = "/assets/img/profile-placeholder.svg";

export interface AdminSessionDetailProps {
  bookingId?: string;
}

function formatDateTimeRange(startIso: string, endIso: string): { date: string; timeRange: string } {
  const start = parseUtcDate(startIso);
  const end = parseUtcDate(endIso);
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

function formatCancelledActor(role?: string | null): string {
  const normalized = String(role || "").trim().toLowerCase();
  if (normalized === "admin") return "Platform Admin";
  if (normalized === "expert") return "Expert";
  if (normalized === "seeker") return "Customer (Seeker)";
  return "System";
}

function getStatusPillClass(tone: "confirmed" | "pending" | "completed" | "cancelled" | "neutral"): string {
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

export default function AdminSessionDetail({ bookingId }: AdminSessionDetailProps = {}) {
  const searchParams = useSearchParams();
  const resolvedBookingId = (bookingId ?? searchParams.get("bookingId") ?? "").trim();

  const [detail, setDetail] = useState<AdminBookingDetailResponse | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const [loadError, setLoadError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showRescheduleNotice, setShowRescheduleNotice] = useState(false);

  const requestKey = `${resolvedBookingId}:${reloadTick}`;
  const loading = Boolean(resolvedBookingId) && loadedKey !== requestKey;

  useEffect(() => {
    if (!resolvedBookingId) return;
    let active = true;
    const keyForRun = `${resolvedBookingId}:${reloadTick}`;

    getAdminBookingDetail(resolvedBookingId)
      .then((res) => {
        if (!active) return;
        setDetail(res);
        setLoadError("");
        setLoadedKey(keyForRun);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(
          err instanceof Error ? err.message : "Unable to load session details.",
        );
        setLoadedKey(keyForRun);
      });

    return () => {
      active = false;
    };
  }, [resolvedBookingId, reloadTick]);

  const handleRetry = () => {
    setLoadError("");
    setReloadTick((t) => t + 1);
  };

  if (!resolvedBookingId) {
    return (
      <section className={styles.page}>
        <div className={`container ${styles.pageInner}`}>
          <div className={styles.topBar}>
            <Link href={ADMIN_SESSIONS_HREF} className={styles.backLink}>
              <ArrowLeft size={15} aria-hidden="true" />
              Back to Sessions
            </Link>
          </div>
          <div className={styles.stateBox}>
            <p>No session ID was specified. Select a session from the Sessions list to review.</p>
          </div>
        </div>
      </section>
    );
  }

  const activeDetail = detail && detail.booking.id === resolvedBookingId ? detail : null;

  if (loading && !activeDetail) {
    return (
      <section className={styles.page}>
        <div className={`container ${styles.pageInner}`}>
          <div className={styles.topBar}>
            <Link href={ADMIN_SESSIONS_HREF} className={styles.backLink}>
              <ArrowLeft size={15} aria-hidden="true" />
              Back to Sessions
            </Link>
          </div>
          <div className={styles.stateBox}>Loading session details...</div>
        </div>
      </section>
    );
  }

  if (loadError || !activeDetail) {
    return (
      <section className={styles.page}>
        <div className={`container ${styles.pageInner}`}>
          <div className={styles.topBar}>
            <Link href={ADMIN_SESSIONS_HREF} className={styles.backLink}>
              <ArrowLeft size={15} aria-hidden="true" />
              Back to Sessions
            </Link>
          </div>
          <div className={styles.stateBox} role="alert">
            <p>{loadError || "Session not found."}</p>
            <button type="button" className={styles.rescheduleBtn} onClick={handleRetry}>
              Retry
            </button>
          </div>
        </div>
      </section>
    );
  }

  const { booking, seeker, expert, payments, timeline, cancellationPolicy } = activeDetail;
  const statusMeta = formatAdminSessionStatus(booking.status);
  const paymentMeta = formatAdminPaymentStatus(
    booking.paymentStatus,
    booking.refundReviewStatus,
    booking.refundPercentage,
  );
  const schedule = formatDateTimeRange(booking.scheduledStartAt, booking.scheduledEndAt);
  const primaryPayment = payments[0] || null;
  const customerName = seeker?.fullName || "Customer";
  const expertName = expert?.fullName || booking.expertName || "Expert";
  const canAdminCancel =
    (booking.status === "confirmed" || booking.status === "awaiting_expert") &&
    Boolean(cancellationPolicy?.eligible);
  const canPlaceholderReschedule =
    booking.status === "confirmed" || booking.status === "awaiting_expert";

  const cancelledAtDate = booking.cancelledAt ? parseUtcDate(booking.cancelledAt) : null;
  const cancelledOnText =
    cancelledAtDate && !Number.isNaN(cancelledAtDate.getTime())
      ? `${formatUtcToLocalDate(cancelledAtDate, {
          day: "numeric",
          month: "short",
          year: "numeric",
        })} at ${formatUtcToLocalTime(cancelledAtDate)}`
      : null;

  return (
    <section className={styles.page}>
      <div className={`container ${styles.pageInner}`}>
        <div className={styles.topBar}>
          <div className={styles.topLeft}>
            <Link href={ADMIN_SESSIONS_HREF} className={styles.backLink}>
              <ArrowLeft size={15} aria-hidden="true" />
              Back to Sessions
            </Link>
            <span className={styles.refBadge}>{booking.referenceId}</span>
            <span className={`${styles.statusPill} ${getStatusPillClass(statusMeta.tone)}`}>
              {statusMeta.label}
            </span>
          </div>

          <div className={styles.topActions}>
            <button
              type="button"
              className={styles.rescheduleBtn}
              disabled={!canPlaceholderReschedule}
              onClick={() => setShowRescheduleNotice(true)}
            >
              <CalendarClock size={15} aria-hidden="true" />
              Reschedule Session
            </button>
            <button
              type="button"
              className={styles.cancelBtn}
              disabled={!canAdminCancel}
              onClick={() => setShowCancelModal(true)}
            >
              <Ban size={15} aria-hidden="true" />
              Cancel Booking
            </button>
          </div>
        </div>

        {showRescheduleNotice && (
          <div className={styles.infoBanner} role="status">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Info size={16} aria-hidden="true" />
              Admin-initiated session rescheduling is coming soon. No changes were made to this
              booking.
            </span>
            <button
              type="button"
              className={styles.infoCloseBtn}
              onClick={() => setShowRescheduleNotice(false)}
              aria-label="Dismiss reschedule notice"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        )}

        <div className={styles.gridLayout}>
          <aside className={styles.leftCol}>
            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Participants</h2>
              </div>

              <div className={styles.participantSection}>
                <span className={styles.roleEyebrow}>Expert</span>
                <div className={styles.participantRow}>
                  <Image
                    src={expert?.profilePhotoSrc || booking.expertProfilePhotoSrc || FALLBACK_AVATAR}
                    alt=""
                    width={44}
                    height={44}
                    className={styles.avatar}
                  />
                  <div className={styles.participantInfo}>
                    <p className={styles.participantName}>{expertName}</p>
                    <p className={styles.participantSub}>
                      {expert?.professionalTitle ||
                        booking.expertProfessionalTitle ||
                        expert?.category ||
                        "Verified Expert"}
                    </p>
                    {expert?.email && (
                      <p className={styles.participantSub}>{expert.email}</p>
                    )}
                  </div>
                </div>
              </div>

              <div className={styles.participantDivider} />

              <div className={styles.participantSection}>
                <span className={styles.roleEyebrow}>Customer (Seeker)</span>
                <div className={styles.participantRow}>
                  <Image
                    src={seeker?.profilePhotoSrc || FALLBACK_AVATAR}
                    alt=""
                    width={44}
                    height={44}
                    className={styles.avatar}
                  />
                  <div className={styles.participantInfo}>
                    <p className={styles.participantName}>{customerName}</p>
                    {seeker?.email && (
                      <p className={styles.participantSub}>{seeker.email}</p>
                    )}
                    {seeker?.location && (
                      <p className={styles.participantSub}>{seeker.location}</p>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <SessionAuditTimeline events={timeline} />
          </aside>

          <main className={styles.mainCol}>
            {booking.status === "cancelled" && (
              <article className={`${styles.card} ${styles.cardRedBorder}`}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>Cancellation Summary</h2>
                  <span
                    className={`${styles.paymentBadge} ${
                      paymentMeta.tone === "held"
                        ? styles.paymentBadgeHeld
                        : paymentMeta.tone === "failed"
                          ? styles.paymentBadgeFailed
                          : paymentMeta.tone === "paid"
                            ? styles.paymentBadgePaid
                            : styles.paymentBadgePending
                    }`}
                  >
                    {paymentMeta.label}
                  </span>
                </div>

                <div className={styles.metaGrid}>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Cancelled By</span>
                    <span className={styles.metaValue}>
                      {formatCancelledActor(booking.cancelledByRole)}
                    </span>
                    {cancelledOnText && (
                      <span className={styles.metaHint}>{cancelledOnText}</span>
                    )}
                  </div>

                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Reason</span>
                    <span className={styles.metaValue}>
                      {booking.cancellationReasonLabel ||
                        booking.cancellationReasonCode ||
                        "Cancelled"}
                    </span>
                    <span className={styles.metaHint}>
                      {booking.paymentStatus === "refund_held" || booking.holdSettlementForReview
                        ? "Automatic refund & credit restoration paused for review"
                        : `Refund Amount: ${formatPaiseToRupees(booking.refundCashAmount)}${
                            booking.refundCreditsAmount > 0
                              ? ` + ${booking.refundCreditsAmount} credits`
                              : ""
                          }`}
                    </span>
                  </div>
                </div>

                <div className={styles.cancelGrid}>
                  {booking.cancellationNotes && (
                    <div className={styles.noteCard}>
                      <span className={styles.noteCardTitle}>Seeker-Facing Note</span>
                      <p className={styles.noteCardBody}>{booking.cancellationNotes}</p>
                    </div>
                  )}

                  {booking.expertCancellationNotes && (
                    <div className={styles.noteCard}>
                      <span className={styles.noteCardTitle}>Expert-Facing Note</span>
                      <p className={styles.noteCardBody}>{booking.expertCancellationNotes}</p>
                    </div>
                  )}
                </div>
              </article>
            )}

            <article className={styles.card}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Consultation Details</h2>
              </div>

              <div className={styles.metaGrid}>
                <div className={styles.metaItem}>
                  <span className={styles.metaLabel}>Scheduled Date & Time</span>
                  <span className={styles.metaValue}>{schedule.date}</span>
                  <span className={styles.metaHint}>
                    {schedule.timeRange} ({booking.timezone || "Asia/Kolkata"})
                  </span>
                </div>

                <div className={styles.metaItem}>
                  <span className={styles.metaLabel}>Session Length & Format</span>
                  <span className={styles.metaValue}>
                    {formatDurationMinutesLabel(booking.durationMinutes)}
                  </span>
                  <span className={styles.metaHint}>
                    {formatConsultationTypeLabel(booking.consultationType)}
                  </span>
                </div>
              </div>

              <div className={styles.queryBox}>
                <span className={styles.metaLabel}>Subject & Question Context</span>
                <h3 className={styles.querySubject}>
                  {booking.subject || "Consultation Session"}
                </h3>
                <p className={styles.queryContext}>
                  {booking.context || "No additional context submitted."}
                </p>
              </div>
            </article>

            <article className={styles.card}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Payment & Settlement Summary</h2>
                <span
                  className={`${styles.paymentBadge} ${
                    paymentMeta.tone === "paid"
                      ? styles.paymentBadgePaid
                      : paymentMeta.tone === "held"
                        ? styles.paymentBadgeHeld
                        : paymentMeta.tone === "failed"
                          ? styles.paymentBadgeFailed
                          : styles.paymentBadgePending
                  }`}
                >
                  {paymentMeta.label}
                </span>
              </div>

              <div className={styles.priceRows}>
                <div className={styles.priceRow}>
                  <span>Consultation Fee</span>
                  <strong>{formatPaiseToRupees(booking.consultationFee)}</strong>
                </div>
                <div className={styles.priceRow}>
                  <span>Platform Fee</span>
                  <strong>{formatPaiseToRupees(booking.platformFee)}</strong>
                </div>
                <div className={styles.priceRow}>
                  <span>GST (18%)</span>
                  <strong>{formatPaiseToRupees(booking.gst)}</strong>
                </div>
                <div className={styles.priceRow}>
                  <span>Credits Applied</span>
                  <strong>
                    {booking.creditAmount > 0
                      ? `− ${formatPaiseToRupees(booking.creditAmount)} (${booking.creditsUsed} credits)`
                      : "₹0"}
                  </strong>
                </div>
                <div className={styles.priceTotalRow}>
                  <span>Payable Amount</span>
                  <span>{formatPaiseToRupees(booking.payableAmount)}</span>
                </div>
              </div>

              {primaryPayment && (
                <div className={styles.gatewayMeta}>
                  {primaryPayment.razorpayOrderId && (
                    <span>Order: {primaryPayment.razorpayOrderId}</span>
                  )}
                  {primaryPayment.razorpayPaymentId && (
                    <span>Payment: {primaryPayment.razorpayPaymentId}</span>
                  )}
                  {primaryPayment.razorpayRefundId && (
                    <span>Refund: {primaryPayment.razorpayRefundId}</span>
                  )}
                </div>
              )}
            </article>
          </main>
        </div>
      </div>

      {showCancelModal && (
        <AdminCancelBookingModal
          key={booking.id}
          booking={booking}
          customerName={customerName}
          expertName={expertName}
          isOpen={showCancelModal}
          onClose={() => setShowCancelModal(false)}
          onCancelled={() => {
            setReloadTick((t) => t + 1);
          }}
        />
      )}
    </section>
  );
}
