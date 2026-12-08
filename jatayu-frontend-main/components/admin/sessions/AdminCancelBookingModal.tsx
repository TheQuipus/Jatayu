"use client";

import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, ShieldAlert, X } from "lucide-react";
import DropdownFilter from "@/components/ui/DropdownFilter";
import {
  ADMIN_CANCEL_REASON_OPTIONS,
  cancelAdminBooking,
  formatConsultationTypeLabel,
  formatDurationMinutesLabel,
  formatPaiseToRupees,
  type AdminBookingDetailRecord,
  type AdminCancelBookingResponse,
  type AdminCancelReasonCode,
} from "@/lib/adminSessionApi";
import { generateUUID } from "@/lib/uuid";
import styles from "./AdminCancelBookingModal.module.css";

const MAX_NOTES_LENGTH = 1000;
const emptySubscribe = () => () => {};

export interface AdminCancelBookingModalProps {
  booking: AdminBookingDetailRecord;
  customerName: string;
  expertName: string;
  isOpen?: boolean;
  onClose: () => void;
  onCancelled: (response: AdminCancelBookingResponse) => Promise<void> | void;
}

export default function AdminCancelBookingModal({
  booking,
  customerName,
  expertName,
  isOpen = true,
  onClose,
  onCancelled,
}: AdminCancelBookingModalProps) {
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  const [selectedReason, setSelectedReason] = useState<AdminCancelReasonCode | "">("");
  const [holdSettlementForReview, setHoldSettlementForReview] = useState(false);
  const [seekerNotes, setSeekerNotes] = useState("");
  const [expertNotes, setExpertNotes] = useState("");
  const [validationError, setValidationError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cancelResult, setCancelResult] = useState<AdminCancelBookingResponse | null>(null);

  const modalRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const didInitialFocusRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const onCancelledRef = useRef(onCancelled);
  const isSubmittingRef = useRef(isSubmitting);
  const idempotencyKeyRef = useRef<string>(`cancel-admin-${generateUUID()}`);

  useEffect(() => {
    onCloseRef.current = onClose;
    onCancelledRef.current = onCancelled;
  }, [onClose, onCancelled]);

  useEffect(() => {
    isSubmittingRef.current = isSubmitting;
  }, [isSubmitting]);

  useEffect(() => {
    if (!mounted || !isOpen) {
      didInitialFocusRef.current = false;
      return;
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    if (!didInitialFocusRef.current) {
      didInitialFocusRef.current = true;
      requestAnimationFrame(() => {
        closeButtonRef.current?.focus();
      });
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmittingRef.current) {
        e.preventDefault();
        onCloseRef.current();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [mounted, isOpen]);

  if (!mounted || !isOpen) return null;

  const handleReasonChange = (nextValue: string | null) => {
    const code = (nextValue || "") as AdminCancelReasonCode | "";
    setSelectedReason(code);
    setValidationError("");
    if (code === "fraudulent_booking") {
      setHoldSettlementForReview(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!selectedReason) {
      setValidationError("Please select a cancellation reason.");
      return;
    }
    const trimmedSeekerNotes = seekerNotes.trim();
    if (!trimmedSeekerNotes) {
      setValidationError("Please provide a note for the Seeker.");
      return;
    }
    if (trimmedSeekerNotes.length > MAX_NOTES_LENGTH) {
      setValidationError(`Note for Seeker cannot exceed ${MAX_NOTES_LENGTH} characters.`);
      return;
    }

    const trimmedExpertNotes = expertNotes.trim();
    if (!trimmedExpertNotes) {
      setValidationError("Please provide a note for the Expert.");
      return;
    }
    if (trimmedExpertNotes.length > MAX_NOTES_LENGTH) {
      setValidationError(`Note for Expert cannot exceed ${MAX_NOTES_LENGTH} characters.`);
      return;
    }

    setValidationError("");
    setSubmitError("");
    setIsSubmitting(true);

    try {
      const response = await cancelAdminBooking(booking.id, {
        reasonCode: selectedReason,
        seekerNotes: trimmedSeekerNotes,
        expertNotes: trimmedExpertNotes,
        holdSettlementForReview,
        idempotencyKey: idempotencyKeyRef.current,
      });
      setCancelResult(response);
      await onCancelledRef.current(response);
    } catch (err: unknown) {
      idempotencyKeyRef.current = `cancel-admin-${generateUUID()}`;
      setSubmitError(
        err instanceof Error ? err.message : "Unable to cancel booking right now.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      className={styles.backdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) {
          onCloseRef.current();
        }
      }}
    >
      <div
        ref={modalRef}
        className={styles.modalContainer}
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-cancel-modal-title"
      >
        <div className={styles.modalHeader}>
          <h2 id="admin-cancel-modal-title" className={styles.modalHeaderTitle}>
            CANCEL BOOKING
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            className={styles.closeBtn}
            onClick={() => onCloseRef.current()}
            disabled={isSubmitting}
            aria-label="Close cancel booking dialog"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {cancelResult ? (
          <div className={styles.modalBody}>
            <div className={styles.successWrap}>
              <div
                className={`${styles.successBanner} ${
                  cancelResult.holdSettlementForReview ? styles.successBannerHeld : ""
                }`}
              >
                {cancelResult.holdSettlementForReview ? (
                  <ShieldAlert size={20} aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={20} aria-hidden="true" />
                )}
                <div>
                  <strong>
                    {cancelResult.holdSettlementForReview
                      ? "Booking Cancelled — Settlement Held for Review"
                      : "Booking Cancelled"}
                  </strong>
                  <div>{cancelResult.message}</div>
                </div>
              </div>

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => onCloseRef.current()}
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        ) : (
          <form className={styles.modalForm} onSubmit={handleSubmit}>
            <div className={styles.modalBody}>
              <div className={styles.summaryCard}>
                <div className={styles.summaryTopRow}>
                  <span className={styles.summaryRef}>{booking.referenceId}</span>
                  <span className={styles.summaryAmount}>
                    Paid Amount: {formatPaiseToRupees(booking.totalAmount)}
                  </span>
                </div>
                <div className={styles.summaryMetaGrid}>
                  <span>
                    <strong>Customer:</strong> {customerName}
                  </span>
                  <span>
                    <strong>Expert:</strong> {expertName}
                  </span>
                  <span>
                    {formatConsultationTypeLabel(booking.consultationType)} •{" "}
                    {formatDurationMinutesLabel(booking.durationMinutes)}
                  </span>
                </div>
              </div>

              <div className={styles.fieldBlock}>
                <DropdownFilter
                  id="admin-cancel-reason"
                  label="Cancellation Reason"
                  required
                  variant="light"
                  isSearchable={true}
                  sortAlphabetically={false}
                  placeholder="Select or filter a cancellation reason..."
                  options={ADMIN_CANCEL_REASON_OPTIONS}
                  value={selectedReason || null}
                  onChange={(val) => handleReasonChange(val)}
                  disabled={isSubmitting}
                />
              </div>

              <label
                className={`${styles.holdToggleCard} ${
                  holdSettlementForReview ? styles.holdToggleCardActive : ""
                }`}
              >
                <input
                  type="checkbox"
                  className={styles.holdCheckbox}
                  checked={holdSettlementForReview}
                  onChange={(e) => setHoldSettlementForReview(e.target.checked)}
                  disabled={isSubmitting}
                />
                <span className={styles.holdTextGroup}>
                  <span className={styles.holdTitle}>
                    Hold financial settlement for review
                  </span>
                  <p className={styles.holdCaption}>
                    Cancels the booking and releases the expert&apos;s time slot immediately, while
                    pausing automatic Razorpay refunds and wallet credit restoration for compliance
                    or finance review.
                  </p>
                </span>
              </label>

              <div className={styles.fieldBlock}>
                <div className={styles.fieldHeaderRow}>
                  <label htmlFor="admin-cancel-seeker-notes" className={styles.fieldLabel}>
                    Note for Seeker
                    <span className={styles.requiredStar} aria-hidden="true">
                      *
                    </span>
                  </label>
                  <span className={styles.charCounter}>
                    {seekerNotes.length}/{MAX_NOTES_LENGTH}
                  </span>
                </div>
                <textarea
                  id="admin-cancel-seeker-notes"
                  className={styles.textarea}
                  placeholder="Explain the cancellation and refund/settlement status to the customer..."
                  maxLength={MAX_NOTES_LENGTH}
                  value={seekerNotes}
                  onChange={(e) => {
                    setSeekerNotes(e.target.value);
                    if (validationError) setValidationError("");
                  }}
                  disabled={isSubmitting}
                />
              </div>

              <div className={styles.fieldBlock}>
                <div className={styles.fieldHeaderRow}>
                  <label htmlFor="admin-cancel-expert-notes" className={styles.fieldLabel}>
                    Note for Expert
                    <span className={styles.requiredStar} aria-hidden="true">
                      *
                    </span>
                  </label>
                  <span className={styles.charCounter}>
                    {expertNotes.length}/{MAX_NOTES_LENGTH}
                  </span>
                </div>
                <textarea
                  id="admin-cancel-expert-notes"
                  className={styles.textarea}
                  placeholder="Provide context for the expert regarding slot release and settlement..."
                  maxLength={MAX_NOTES_LENGTH}
                  value={expertNotes}
                  onChange={(e) => {
                    setExpertNotes(e.target.value);
                    if (validationError) setValidationError("");
                  }}
                  disabled={isSubmitting}
                />
              </div>

              {(validationError || submitError) && (
                <div className={styles.errorBox} role="alert">
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span>{validationError || submitError}</span>
                </div>
              )}

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => onCloseRef.current()}
                  disabled={isSubmitting}
                >
                  Keep Booking
                </button>
                <button
                  type="submit"
                  className={styles.dangerBtn}
                  disabled={isSubmitting}
                >
                  {isSubmitting
                    ? "Cancelling..."
                    : holdSettlementForReview
                      ? "Cancel & Hold Settlement"
                      : "Confirm Cancellation"}
                </button>
              </div>
            </div>
          </form>
        )}
        <div className={styles.modalBottomBar} aria-hidden="true" />
      </div>
    </div>,
    document.body,
  );
}
