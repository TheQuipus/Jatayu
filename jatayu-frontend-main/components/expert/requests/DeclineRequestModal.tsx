"use client";

import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, X } from "lucide-react";
import { type ClientRequest } from "@/lib/expertRequests";
import ContinueButton from "@/components/ui/ContinueButton";
import SecondaryCTA from "@/components/ui/SecondaryCTA";
import styles from "./DeclineRequestModal.module.css";

const DECLINE_REASONS = [
  "Not Available",
  "Outside Expertise",
  "Out of Scope",
];

interface DeclineRequestModalProps {
  request: ClientRequest;
  onClose: () => void;
  onConfirm: (requestId: string, reason: string, notes: string) => void;
}

const emptySubscribe = () => () => {};

export default function DeclineRequestModal({
  request,
  onClose,
  onConfirm,
}: DeclineRequestModalProps) {
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const [selectedReason, setSelectedReason] = useState<string>("");
  const [customNotes, setCustomNotes] = useState<string>("");
  const [error, setError] = useState<string>("");

  const modalRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const didInitialFocusRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!mounted) {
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
      if (e.key === "Escape") onCloseRef.current();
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
  }, [mounted]);

  if (!mounted) return null;

  const handleToggleReason = (reason: string) => {
    setSelectedReason((prev) => (prev === reason ? "" : reason));
    setError("");
  };

  const handleSubmitDecline = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReason) {
      setError("Please select a reason for declining.");
      return;
    }
    if (!customNotes.trim()) {
      setError("Please enter a note for the client.");
      return;
    }
    setError("");
    onConfirm(request.id, selectedReason, customNotes);
  };

  return createPortal(
    <div
      className={styles.backdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={modalRef}
        className={styles.modalContainer}
        role="dialog"
        aria-modal="true"
        aria-labelledby="decline-modal-title"
        tabIndex={-1}
      >
        {/* Header */}
        <div className={styles.modalHeader}>
          <div className={styles.modalHeaderLeft}>
            <span id="decline-modal-title" className={styles.modalHeaderTitle}>
              DECLINE REQUEST
            </span>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className={styles.closeBtn}
            onClick={() => onCloseRef.current()}
            aria-label="Close modal"
          >
            <X size={22} />
          </button>
        </div>

        {/* Form Body */}
        <form className={styles.modalForm} onSubmit={handleSubmitDecline}>
          <div className={styles.modalBody}>
            <p className={styles.modalIntroText}>
              Decline request from <strong>{request.clientName}</strong>
            </p>

            {/* Warning Notice Box */}
            <div className={styles.modalWarningNotice}>
              <AlertTriangle size={16} className={styles.warningIcon} aria-hidden="true" />
              <p>
                Declining requests will degrade your profile rating. We strongly suggest to reschedule the session instead.
              </p>
            </div>

            {/* Reasons Selection */}
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>
                Reason for declining <span className={styles.requiredStar}>*</span>
              </label>
              <div className={styles.reasonsRadioList}>
                {DECLINE_REASONS.map((reason) => {
                  const isSelected = selectedReason === reason;
                  return (
                    <button
                      key={reason}
                      type="button"
                      aria-pressed={isSelected}
                      className={`${styles.reasonRadioCard} ${
                        isSelected ? styles.reasonRadioCardActive : ""
                      }`}
                      onClick={() => handleToggleReason(reason)}
                    >
                      <span>{reason}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Notes Input */}
            <div className={styles.formGroup}>
              <label htmlFor="decline-request-notes" className={styles.formLabel}>
                Note <span className={styles.requiredStar}>*</span>
              </label>
              <textarea
                id="decline-request-notes"
                className={styles.formTextarea}
                placeholder="Share your note for the client..."
                rows={2}
                value={customNotes}
                onChange={(e) => {
                  setCustomNotes(e.target.value);
                  setError("");
                }}
                required
              />
            </div>

            {error && (
              <p className={styles.formErrorText} role="alert">
                {error}
              </p>
            )}

            {/* Action buttons */}
            <div className={styles.modalActions}>
              <SecondaryCTA
                type="button"
                label="CANCEL"
                showArrow={false}
                onClick={() => onCloseRef.current()}
                className={styles.cancelBtn}
              />
              <ContinueButton
                type="submit"
                label="CONFIRM & DECLINE"
                showArrow={false}
                className={styles.confirmBtn}
              />
            </div>
          </div>

          <div className={styles.modalFooter} aria-hidden="true" />
        </form>
      </div>
    </div>,
    document.body,
  );
}
