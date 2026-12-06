"use client";

import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Headphones,
  Info,
  Loader2,
  RefreshCw,
  Video,
  X,
} from "lucide-react";
import ContinueButton from "@/components/ui/ContinueButton";
import SecondaryCTA from "@/components/ui/SecondaryCTA";
import { formatCurrency, type BookingDetail } from "@/lib/seekerDashboard";
import {
  BookingApiError,
  cancelSeekerBooking,
  fetchCancellationPreview,
  type CancelBookingResponse,
  type CancellationPreview,
  type CancellationReasonCode,
} from "@/lib/seekerBookingApi";
import { trackEvent } from "@/lib/analytics";
import { generateUUID } from "@/lib/uuid";
import styles from "./SeekerCancelModal.module.css";

const CANCEL_REASONS: Array<{ code: CancellationReasonCode; label: string }> = [
  { code: "schedule_conflict", label: "Schedule conflict" },
  { code: "found_alternative", label: "No longer need this session" },
  { code: "booked_by_mistake", label: "Wrong date or Session type" },
  { code: "expert_unresponsive", label: "Expert hasn't responded yet" },
  { code: "other", label: "Other" },
];

const MAX_NOTES_LENGTH = 1000;

function formatPaise(paise: number): string {
  const rupees = Number(paise || 0) / 100;
  return `₹${rupees.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export interface SeekerCancelModalProps {
  booking: BookingDetail;
  isOpen?: boolean;
  onClose: () => void;
  onCancelled: (response?: CancelBookingResponse) => Promise<void> | void;
}

const emptySubscribe = () => () => {};

export default function SeekerCancelModal({
  booking,
  isOpen = true,
  onClose,
  onCancelled,
}: SeekerCancelModalProps) {
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const [preview, setPreview] = useState<CancellationPreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(true);
  const [previewError, setPreviewError] = useState("");
  const [selectedReason, setSelectedReason] = useState<CancellationReasonCode | "">("");
  const [reasonNotes, setReasonNotes] = useState("");
  const [validationError, setValidationError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [lockedReasonCode, setLockedReasonCode] = useState<string | null>(null);
  const [canRetrySubmit, setCanRetrySubmit] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cancelResult, setCancelResult] = useState<CancelBookingResponse | null>(null);

  const modalRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const didInitialFocusRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const onCancelledRef = useRef(onCancelled);
  const isSubmittingRef = useRef(isSubmitting);
  const idempotencyKeyRef = useRef<string>(`cancel-${generateUUID()}`);
  const startedTrackedRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
    onCancelledRef.current = onCancelled;
  }, [onClose, onCancelled]);

  useEffect(() => {
    isSubmittingRef.current = isSubmitting;
  }, [isSubmitting]);

  useEffect(() => {
    if (!isOpen) return;
    if (!startedTrackedRef.current) {
      startedTrackedRef.current = true;
      trackEvent("booking_cancel_started", {
        bookingId: booking.id,
        status: booking.status,
      });
    }
  }, [isOpen, booking.id, booking.status]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    fetchCancellationPreview(booking.id)
      .then((data) => {
        if (!cancelled) {
          setPreview(data);
          setPreviewError("");
          setLoadingPreview(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPreviewError(
            err instanceof Error ? err.message : "Unable to load cancellation policy details.",
          );
          setLoadingPreview(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, booking.id]);

  const handleRetryPreview = async () => {
    setLoadingPreview(true);
    setPreviewError("");
    try {
      const data = await fetchCancellationPreview(booking.id);
      setPreview(data);
    } catch (err) {
      setPreviewError(
        err instanceof Error ? err.message : "Unable to load cancellation policy details.",
      );
    } finally {
      setLoadingPreview(false);
    }
  };

  useEffect(() => {
    if (!mounted || !isOpen) {
      didInitialFocusRef.current = false;
      return;
    }

    const previousActive = document.activeElement as HTMLElement | null;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }
    document.body.style.overflow = "hidden";

    let focusTimer: number | null = null;
    if (!didInitialFocusRef.current) {
      didInitialFocusRef.current = true;
      focusTimer = window.setTimeout(() => {
        if (closeButtonRef.current) {
          closeButtonRef.current.focus();
        } else {
          modalRef.current?.focus();
        }
      }, 0);
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (!isSubmittingRef.current) onCloseRef.current();
        return;
      }
      if (e.key === "Tab" && modalRef.current) {
        const focusable = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      if (focusTimer !== null) {
        window.clearTimeout(focusTimer);
      }
      document.body.style.overflow = "";
      document.body.style.paddingRight = "";
      window.removeEventListener("keydown", handleKeyDown);
      didInitialFocusRef.current = false;
      if (previousActive && typeof previousActive.focus === "function") {
        previousActive.focus();
      }
    };
  }, [mounted, isOpen]);

  if (!mounted || !isOpen) return null;

  const handleSelectReason = (code: CancellationReasonCode) => {
    setSelectedReason((prev) => (prev === code ? "" : code));
    setValidationError("");
    setSubmitError("");
    trackEvent("booking_cancel_reason_selected", {
      bookingId: booking.id,
      reasonCode: code,
    });
  };

  const executeCancel = async () => {
    if (!selectedReason) {
      setValidationError("Please select a reason for cancelling.");
      return;
    }
    if (selectedReason === "other" && !reasonNotes.trim()) {
      setValidationError("Please provide additional details when selecting Other.");
      return;
    }
    if (reasonNotes.trim().length > MAX_NOTES_LENGTH) {
      setValidationError(`Notes cannot exceed ${MAX_NOTES_LENGTH} characters.`);
      return;
    }

    setValidationError("");
    setSubmitError("");
    setCanRetrySubmit(false);
    setIsSubmitting(true);

    trackEvent("booking_cancel_submitted", {
      bookingId: booking.id,
      reasonCode: selectedReason,
      tier: preview?.tier || null,
    });

    try {
      const result = await cancelSeekerBooking(booking.id, {
        reasonCode: selectedReason,
        reasonNotes: reasonNotes.trim() || undefined,
        idempotencyKey: idempotencyKeyRef.current,
      });

      trackEvent("booking_cancel_succeeded", {
        bookingId: booking.id,
        reasonCode: selectedReason,
        refundOutcome: result.refundOutcome,
        tier: preview?.tier || result.booking.cancellationTier || null,
      });

      setCancelResult(result);
      await onCancelledRef.current(result);
    } catch (err) {
      const apiErr = err instanceof BookingApiError ? err : null;
      trackEvent("booking_cancel_failed", {
        bookingId: booking.id,
        reasonCode: selectedReason,
        status: apiErr?.status ?? null,
        code: apiErr?.code ?? null,
      });

      if (apiErr?.status === 409) {
        if (
          apiErr.code === "BOOKING_SESSION_ACTIVE"
          || apiErr.code === "BOOKING_ALREADY_STARTED"
        ) {
          setLockedReasonCode(apiErr.code);
        }
        setSubmitError(apiErr.message);
        setCanRetrySubmit(false);
        await onCancelledRef.current();
      } else {
        setSubmitError(
          err instanceof Error
            ? err.message
            : "Unable to cancel booking right now. Please try again.",
        );
        setCanRetrySubmit(true);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeCancel();
  };

  const handleDone = () => {
    onCloseRef.current();
  };

  const isReviewRequired = cancelResult?.refundOutcome === "retry_pending";
  const effectiveIneligibleCode = lockedReasonCode
    || (!preview?.eligible ? preview?.ineligibleReasonCode || null : null);
  const isSessionWindowLocked = effectiveIneligibleCode === "BOOKING_SESSION_ACTIVE"
    || effectiveIneligibleCode === "BOOKING_ALREADY_STARTED";

  return createPortal(
    <div
      className={styles.backdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onCloseRef.current();
      }}
    >
      <div
        ref={modalRef}
        className={styles.modalContainer}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-modal-title"
        tabIndex={-1}
      >
        <div className={styles.modalHeader}>
          <div className={styles.modalHeaderLeft}>
            <span id="cancel-modal-title" className={styles.modalHeaderTitle}>
              CANCEL CONSULTATION
            </span>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className={styles.closeBtn}
            onClick={() => onCloseRef.current()}
            disabled={isSubmitting}
            aria-label="Close modal"
          >
            <X size={22} />
          </button>
        </div>

        {cancelResult ? (
          <div className={styles.modalForm}>
            <div className={styles.modalBody}>
              <div className={styles.outcomeCard}>
                {isReviewRequired ? (
                  <AlertTriangle size={44} className={styles.outcomeWarnIcon} aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={44} className={styles.outcomeSuccessIcon} aria-hidden="true" />
                )}
                <h3 className={styles.outcomeTitle}>
                  {isReviewRequired
                    ? "Booking Cancelled — Refund Under Review"
                    : "Booking Cancelled"}
                </h3>
                <p className={styles.outcomeDesc}>
                  {isReviewRequired
                    ? "Your booking has been cancelled and the slot has been released. Any wallet credits used have been restored, and your payment gateway refund has been queued for manual review."
                    : cancelResult.message}
                </p>

                <div className={styles.outcomeBreakdown}>
                  <div className={styles.breakdownRow}>
                    <span>Refund to Payment Method</span>
                    <strong>{formatPaise(cancelResult.booking.refundCashAmount || 0)}</strong>
                  </div>
                  <div className={styles.breakdownRow}>
                    <span>Credits Restored to Wallet</span>
                    <strong>{cancelResult.booking.refundCreditsAmount || 0} credits</strong>
                  </div>
                  <div className={styles.breakdownRow}>
                    <span>Refund Status</span>
                    <strong>
                      {isReviewRequired
                        ? "Pending review"
                        : cancelResult.refundOutcome === "completed"
                          ? "Completed"
                          : cancelResult.refundOutcome === "pending"
                            ? "Processing (5–7 business days)"
                            : "Not applicable"}
                    </strong>
                  </div>
                </div>

                {isReviewRequired && (
                  <Link href="/seeker/support/" className={styles.supportActionLink}>
                    <Headphones size={15} aria-hidden="true" />
                    Contact Support
                  </Link>
                )}
              </div>

              <div className={styles.modalActions}>
                <ContinueButton
                  type="button"
                  label="DONE"
                  showArrow={false}
                  onClick={handleDone}
                  className={styles.confirmBtn}
                />
              </div>
            </div>
            <div className={styles.modalFooter} aria-hidden="true" />
          </div>
        ) : (
          <form className={styles.modalForm} onSubmit={handleSubmit}>
            <div className={styles.modalBody}>
              <div className={styles.modalSummaryBox}>
                <div className={styles.expertInfoRow}>
                  <div className={styles.expertAvatarWrap}>
                    <Image
                      src={booking.expert.image || "/assets/img/avatar1.png"}
                      alt={booking.expert.name}
                      fill
                      className="object-cover"
                      sizes="42px"
                    />
                  </div>
                  <div className={styles.expertMeta}>
                    <h4 className={styles.expertName}>{booking.expert.name}</h4>
                    <p className={styles.expertRole}>
                      {booking.referenceId} • {booking.consultationLabel}
                    </p>
                  </div>
                </div>

                <div className={styles.summaryGrid}>
                  <div className={styles.summaryItem}>
                    <CalendarDays size={14} aria-hidden="true" />
                    <span>{booking.scheduledDateLabel}</span>
                  </div>
                  <div className={styles.summaryItem}>
                    <Clock size={14} aria-hidden="true" />
                    <span>{booking.scheduledTimeLabel}</span>
                  </div>
                  <div className={styles.summaryItem}>
                    <Video size={14} aria-hidden="true" />
                    <span>{booking.durationLabel}</span>
                  </div>
                </div>
              </div>

              {/* Policy Breakdown Panel */}
              <div className={styles.policyPreviewCard}>
                {loadingPreview ? (
                  <div className={styles.previewLoading} aria-live="polite">
                    <Loader2 size={18} className={styles.spinner} aria-hidden="true" />
                    <span>Calculating refund eligibility...</span>
                  </div>
                ) : previewError ? (
                  <div className={styles.previewErrorBox} role="alert">
                    <p>{previewError}</p>
                    <button
                      type="button"
                      className={styles.retryInlineBtn}
                      onClick={() => void handleRetryPreview()}
                    >
                      <RefreshCw size={13} aria-hidden="true" />
                      Retry
                    </button>
                  </div>
                ) : preview ? (
                  <>
                    <div className={styles.policyHeaderRow}>
                      <span className={styles.policySectionLabel}>Refund Breakdown</span>
                      <span
                        className={`${styles.tierBadge} ${
                          !preview.eligible
                            ? styles.tierBadgeIneligible
                            : preview.refundPercentage >= 100
                              ? styles.tierBadgeFree
                              : styles.tierBadgeLate
                        }`}
                      >
                        {!preview.eligible
                          ? "Ineligible"
                          : preview.refundPercentage >= 100
                            ? `Free Cancellation — ${preview.refundPercentage}% Refund`
                            : `Late Cancellation — ${preview.refundPercentage}% Refund`}
                      </span>
                    </div>

                    {!preview.eligible ? (
                      <p className={styles.ineligibleText} role="alert">
                        This booking is no longer eligible for self-service cancellation.
                      </p>
                    ) : (
                      <>
                        <div className={styles.breakdownList}>
                          <div className={styles.breakdownRow}>
                            <span>Paid Amount</span>
                            <strong>{formatPaise(preview.amounts.payableAmount)}</strong>
                          </div>
                          {preview.amounts.creditsUsed > 0 && (
                            <div className={styles.breakdownRow}>
                              <span>Wallet Credits Used</span>
                              <strong>
                                {preview.amounts.creditsUsed} credits (
                                {formatCurrency(preview.amounts.creditAmount / 100)})
                              </strong>
                            </div>
                          )}
                          <div className={styles.breakdownRow}>
                            <span>Cancellation Fee / Deduction</span>
                            <strong>{formatPaise(preview.deductionPaise)}</strong>
                          </div>
                          <div className={`${styles.breakdownRow} ${styles.breakdownTotalRow}`}>
                            <span>Refund Amount</span>
                            <strong>
                              {preview.refundCashPaise > 0 && preview.refundCredits > 0
                                ? `${formatPaise(preview.refundCashPaise)} + ${preview.refundCredits} credits`
                                : preview.refundCashPaise > 0
                                  ? formatPaise(preview.refundCashPaise)
                                  : preview.refundCredits > 0
                                    ? `${preview.refundCredits} credits`
                                    : "₹0"}
                            </strong>
                          </div>
                        </div>

                        <p className={styles.processingNote}>
                          <Info size={13} aria-hidden="true" />
                          <span>{preview.processingEstimate}</span>
                        </p>
                      </>
                    )}
                  </>
                ) : null}
              </div>

              <div className={styles.modalWarningNotice}>
                <AlertTriangle size={16} className={styles.warningIcon} aria-hidden="true" />
                <p>
                  Cancelling this booking immediately releases this time slot so other seekers can
                  book it. This action cannot be undone.
                </p>
              </div>

              <div className={styles.formGroup}>
                <label className={styles.formLabel}>
                  Reason for cancelling <span className={styles.requiredStar}>*</span>
                </label>
                <div className={styles.reasonsRadioList}>
                  {CANCEL_REASONS.map((reason) => {
                    const isSelected = selectedReason === reason.code;
                    return (
                      <button
                        key={reason.code}
                        type="button"
                        aria-pressed={isSelected}
                        disabled={isSubmitting}
                        className={`${styles.reasonRadioCard} ${
                          isSelected ? styles.reasonRadioCardActive : ""
                        }`}
                        onClick={() => handleSelectReason(reason.code)}
                      >
                        <span>{reason.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={styles.formGroup}>
                <div className={styles.labelRow}>
                  <label htmlFor="seeker-cancel-notes" className={styles.formLabel}>
                    Additional notes{" "}
                    {selectedReason === "other" ? (
                      <span className={styles.requiredStar}>*</span>
                    ) : (
                      <span className={styles.optionalText}>(Optional)</span>
                    )}
                  </label>
                  <span className={styles.charCounter}>
                    {reasonNotes.length}/{MAX_NOTES_LENGTH}
                  </span>
                </div>
                <textarea
                  id="seeker-cancel-notes"
                  className={styles.formTextarea}
                  placeholder={
                    selectedReason === "other"
                      ? "Please tell us why you are cancelling..."
                      : "Share any extra context (optional)..."
                  }
                  rows={2}
                  maxLength={MAX_NOTES_LENGTH}
                  disabled={isSubmitting || isSessionWindowLocked}
                  value={reasonNotes}
                  onChange={(e) => {
                    setReasonNotes(e.target.value);
                    setValidationError("");
                  }}
                />
              </div>

              {validationError && (
                <p className={styles.formErrorText} role="alert">
                  {validationError}
                </p>
              )}

              {isSessionWindowLocked ? (
                <div className={styles.windowLockedBanner} role="alert">
                  <div className={styles.windowLockedHeader}>
                    <AlertTriangle size={16} aria-hidden="true" />
                    <strong>Session Join Window Is Now Open</strong>
                  </div>
                  <p className={styles.windowLockedBody}>
                    {submitError
                      || (effectiveIneligibleCode === "BOOKING_ALREADY_STARTED"
                        ? "This session has already started and can no longer be cancelled. Please contact support if you need assistance."
                        : "Self-service cancellation is locked because the session room is ready. You can join the session now or contact support if an urgent issue came up.")}
                  </p>
                  <Link href="/seeker/support/" className={styles.supportActionLink}>
                    <Headphones size={14} aria-hidden="true" />
                    Contact Support
                  </Link>
                </div>
              ) : (
                submitError && (
                  <div className={styles.submitErrorBanner} role="alert">
                    <span>{submitError}</span>
                    {canRetrySubmit && (
                      <button
                        type="button"
                        className={styles.retryInlineBtn}
                        onClick={() => void executeCancel()}
                        disabled={isSubmitting}
                      >
                        <RefreshCw size={13} aria-hidden="true" />
                        Retry
                      </button>
                    )}
                  </div>
                )
              )}

              <div className={styles.modalActions}>
                {isSessionWindowLocked ? (
                  <ContinueButton
                    type="button"
                    label="RETURN TO BOOKING"
                    showArrow={false}
                    onClick={() => onCloseRef.current()}
                    className={styles.confirmBtn}
                  />
                ) : (
                  <>
                    <SecondaryCTA
                      type="button"
                      label="KEEP BOOKING"
                      showArrow={false}
                      disabled={isSubmitting}
                      onClick={() => onCloseRef.current()}
                      className={styles.cancelBtn}
                    />
                    <ContinueButton
                      type="submit"
                      label={isSubmitting ? "CANCELLING..." : "CONFIRM CANCELLATION"}
                      showArrow={false}
                      disabled={
                        isSubmitting ||
                        loadingPreview ||
                        !preview?.eligible ||
                        !selectedReason
                      }
                      className={styles.confirmBtn}
                    />
                  </>
                )}
              </div>
            </div>

            <div className={styles.modalFooter} aria-hidden="true" />
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
