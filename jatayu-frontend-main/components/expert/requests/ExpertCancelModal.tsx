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
import { type ClientRequest } from "@/lib/expertRequests";
import {
  ApiError,
  cancelExpertBooking,
  fetchExpertCancellationPreview,
  type CancelExpertBookingResponse,
  type ExpertCancellationPreview,
  type ExpertCancellationReasonCode,
} from "@/lib/api";
import { generateUUID } from "@/lib/uuid";
import styles from "./ExpertCancelModal.module.css";

const EXPERT_CANCEL_REASONS: Array<{ code: ExpertCancellationReasonCode; label: string }> = [
  { code: "scheduling_conflict", label: "Scheduling conflict" },
  { code: "emergency_unavailability", label: "Emergency / personal unavailability" },
  { code: "technical_issue", label: "Technical or connectivity issue" },
  { code: "outside_expertise", label: "Outside my area of expertise" },
  { code: "other", label: "Other" },
];

const MAX_NOTES_LENGTH = 1000;

function formatPaise(paise: number): string {
  const rupees = Number(paise || 0) / 100;
  return `₹${rupees.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function formatExpertProcessingEstimate(estimate?: string | null): string {
  if (!estimate) return "";
  return estimate
    .replaceAll("to reach your original payment method", "to reach the client's original payment method")
    .replaceAll("to your original payment method", "to the client's original payment method")
    .replaceAll("to your Jatayu Wallet", "to the client's Jatayu Wallet");
}

export interface ExpertCancelModalProps {
  request: ClientRequest;
  isOpen?: boolean;
  onClose: () => void;
  onCancelled: (response?: CancelExpertBookingResponse) => Promise<void> | void;
  onReschedule?: () => void;
}

const emptySubscribe = () => () => {};

export default function ExpertCancelModal({
  request,
  isOpen = true,
  onClose,
  onCancelled,
  onReschedule,
}: ExpertCancelModalProps) {
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const [preview, setPreview] = useState<ExpertCancellationPreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(true);
  const [previewError, setPreviewError] = useState("");
  const [selectedReason, setSelectedReason] = useState<ExpertCancellationReasonCode | "">("");
  const [reasonNotes, setReasonNotes] = useState("");
  const [validationError, setValidationError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [lockedReasonCode, setLockedReasonCode] = useState<string | null>(null);
  const [canRetrySubmit, setCanRetrySubmit] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cancelResult, setCancelResult] = useState<CancelExpertBookingResponse | null>(null);

  const modalRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const didInitialFocusRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const onCancelledRef = useRef(onCancelled);
  const onRescheduleRef = useRef(onReschedule);
  const isSubmittingRef = useRef(isSubmitting);
  const idempotencyKeyRef = useRef<string>(`cancel-expert-${generateUUID()}`);

  useEffect(() => {
    onCloseRef.current = onClose;
    onCancelledRef.current = onCancelled;
    onRescheduleRef.current = onReschedule;
  }, [onClose, onCancelled, onReschedule]);

  useEffect(() => {
    isSubmittingRef.current = isSubmitting;
  }, [isSubmitting]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    fetchExpertCancellationPreview(request.id)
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
  }, [isOpen, request.id]);

  const handleRetryPreview = async () => {
    setLoadingPreview(true);
    setPreviewError("");
    try {
      const data = await fetchExpertCancellationPreview(request.id);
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

  const handleSelectReason = (code: ExpertCancellationReasonCode) => {
    setSelectedReason((prev) => (prev === code ? "" : code));
    setValidationError("");
    setSubmitError("");
  };

  const executeCancel = async () => {
    if (!selectedReason) {
      setValidationError("Please select a reason for cancelling.");
      return;
    }
    if (!reasonNotes.trim()) {
      setValidationError("Please enter a short explanation for the client.");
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

    try {
      const result = await cancelExpertBooking(request.id, {
        reasonCode: selectedReason,
        reasonNotes: reasonNotes.trim(),
        idempotencyKey: idempotencyKeyRef.current,
      });

      setCancelResult(result);
      await onCancelledRef.current(result);
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : null;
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
            : "Unable to cancel session right now. Please try again.",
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

  const isReviewRequired = cancelResult?.refundOutcome === "retry_pending";
  const effectiveIneligibleCode = lockedReasonCode
    || (!preview?.eligible ? preview?.ineligibleReasonCode || null : null);
  const isSessionWindowLocked = effectiveIneligibleCode === "BOOKING_SESSION_ACTIVE"
    || effectiveIneligibleCode === "BOOKING_ALREADY_STARTED";
  const resultRefundCash = Number(cancelResult?.request?.refundCashAmount || 0);
  const resultRefundCredits = Number(cancelResult?.request?.refundCreditsAmount || 0);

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
        aria-labelledby="expert-cancel-modal-title"
        tabIndex={-1}
      >
        <div className={styles.modalHeader}>
          <div className={styles.modalHeaderLeft}>
            <span id="expert-cancel-modal-title" className={styles.modalHeaderTitle}>
              CANCEL SESSION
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
                    ? "Session Cancelled — Client Refund Under Review"
                    : "Session Cancelled"}
                </h3>
                <p className={styles.outcomeDesc}>
                  {isReviewRequired
                    ? "The session has been cancelled and your slot has been released. Any wallet credits have been restored to the client, and the payment refund has been queued for manual review."
                    : cancelResult.message}
                </p>

                <div className={styles.outcomeBreakdown}>
                  <div className={styles.breakdownRow}>
                    <span>Refund Amount</span>
                    <strong>{formatPaise(resultRefundCash)}</strong>
                  </div>
                  <div className={styles.breakdownRow}>
                    <span>Client Wallet Credits Restored</span>
                    <strong>{resultRefundCredits} credits</strong>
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
                  <Link href="/expert/support/" className={styles.supportActionLink}>
                    <Headphones size={15} aria-hidden="true" />
                    Contact Expert Support
                  </Link>
                )}
              </div>

              <div className={styles.modalActions}>
                <ContinueButton
                  type="button"
                  label="DONE"
                  showArrow={false}
                  onClick={() => onCloseRef.current()}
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
                <div className={styles.clientInfoRow}>
                  <div className={styles.clientAvatarWrap}>
                    <Image
                      src={request.clientAvatar || "/assets/img/avatar2.png"}
                      alt={request.clientName}
                      fill
                      className="object-cover"
                      sizes="36px"
                    />
                  </div>
                  <div className={styles.clientMeta}>
                    <h4 className={styles.clientName}>{request.clientName}</h4>
                    <p className={styles.clientSub}>
                      REF-{request.id.slice(0, 8).toUpperCase()} • {request.formatLabel}
                    </p>
                  </div>
                </div>

                <div className={styles.summaryGrid}>
                  <div className={styles.summaryItem}>
                    <CalendarDays size={14} aria-hidden="true" />
                    <span>{request.dateLabel}</span>
                  </div>
                  <div className={styles.summaryItem}>
                    <Clock size={14} aria-hidden="true" />
                    <span>{request.durationLabel}</span>
                  </div>
                  <div className={styles.summaryItem}>
                    <Video size={14} aria-hidden="true" />
                    <span>{request.formatLabel}</span>
                  </div>
                </div>
              </div>

              <div className={styles.policyPreviewCard}>
                {loadingPreview ? (
                  <div className={styles.previewLoading} aria-live="polite">
                    <Loader2 size={18} className={styles.spinner} aria-hidden="true" />
                    <span>Loading cancellation policy details...</span>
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
                      <span className={styles.policySectionLabel}>Client Refund Impact</span>
                      <span
                        className={`${styles.tierBadge} ${
                          !preview.eligible
                            ? styles.tierBadgeIneligible
                            : preview.isLateCancellation && preview.penaltyFlagged
                              ? styles.tierBadgeNotice
                              : styles.tierBadgeFull
                        }`}
                      >
                        {!preview.eligible
                          ? "Ineligible"
                          : `${preview.refundPercentage}% Client Refund`}
                      </span>
                    </div>

                    {!preview.eligible ? (
                      <p className={styles.ineligibleText} role="alert">
                        {preview.ineligibleMessage || "This session is no longer eligible for self-service cancellation."}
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
                              <span>Client Wallet Credits Used</span>
                              <strong>
                                {preview.amounts.creditsUsed} credits (
                                {formatPaise(preview.amounts.creditAmount)})
                              </strong>
                            </div>
                          )}
                          <div className={`${styles.breakdownRow} ${styles.breakdownTotalRow}`}>
                            <span>Refund Returned to Client</span>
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
                          <span>
                            {formatExpertProcessingEstimate(preview.processingEstimate)} This time slot will be released immediately.
                          </span>
                        </p>
                      </>
                    )}
                  </>
                ) : null}
              </div>

              {preview?.eligible && !isSessionWindowLocked && (
                <div className={styles.modalWarningNotice} role="status">
                  <AlertTriangle size={16} className={styles.warningIcon} aria-hidden="true" />
                  <div className={styles.warningNoticeRow}>
                    <p>
                      This will impact your Profile Ratings. We suggest to Reschedule.
                      {preview.isLateCancellation && preview.penaltyFlagged
                        ? ` Cancelling within ${preview.minNoticeHours}h of start is flagged as a short-notice cancellation.`
                        : ""}
                    </p>
                    {onReschedule && (
                      <button
                        type="button"
                        className={styles.rescheduleTertiaryBtn}
                        disabled={isSubmitting}
                        onClick={() => {
                          onCloseRef.current();
                          onRescheduleRef.current?.();
                        }}
                      >
                        Reschedule
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className={styles.formGroup}>
                <label className={styles.formLabel}>
                  Reason for cancelling <span className={styles.requiredStar}>*</span>
                </label>
                <div className={styles.reasonsRadioList}>
                  {EXPERT_CANCEL_REASONS.map((reason) => {
                    const isSelected = selectedReason === reason.code;
                    return (
                      <button
                        key={reason.code}
                        type="button"
                        aria-pressed={isSelected}
                        disabled={isSubmitting || isSessionWindowLocked}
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
                  <label htmlFor="expert-cancel-notes" className={styles.formLabel}>
                    Client-facing note <span className={styles.requiredStar}>*</span>
                  </label>
                  <span className={styles.charCounter}>
                    {reasonNotes.length}/{MAX_NOTES_LENGTH}
                  </span>
                </div>
                <textarea
                  id="expert-cancel-notes"
                  className={styles.formTextarea}
                  placeholder="Share a brief explanation for the client..."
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
                    <strong>
                      {effectiveIneligibleCode === "BOOKING_ALREADY_STARTED"
                        ? "Session Has Already Started"
                        : "Session Join Window Is Now Open"}
                    </strong>
                  </div>
                  <p className={styles.windowLockedBody}>
                    {submitError
                      || (effectiveIneligibleCode === "BOOKING_ALREADY_STARTED"
                        ? "This session has already started and can no longer be cancelled. Please contact Expert Support if you need assistance."
                        : "Self-service cancellation is locked because the live session join window is open. Join the session now or contact Expert Support if an urgent issue came up.")}
                  </p>
                  <Link href="/expert/support/" className={styles.supportActionLink}>
                    <Headphones size={14} aria-hidden="true" />
                    Contact Expert Support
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
                    label="RETURN TO REQUEST"
                    showArrow={false}
                    onClick={() => onCloseRef.current()}
                    className={styles.confirmBtn}
                  />
                ) : (
                  <>
                    <SecondaryCTA
                      type="button"
                      label="KEEP SESSION"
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
                        isSubmitting
                        || loadingPreview
                        || !preview?.eligible
                        || !selectedReason
                        || !reasonNotes.trim()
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
