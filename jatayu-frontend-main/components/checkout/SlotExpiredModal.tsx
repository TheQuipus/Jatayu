"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Clock, X } from "lucide-react";
import ContinueButton from "@/components/ui/ContinueButton";
import {
  formatNoticeWindow,
  type SlotExpiryReason,
} from "@/lib/checkoutSlotValidation";
import styles from "./SlotExpiredModal.module.css";

export type SlotExpiredModalProps = {
  isOpen: boolean;
  reason: SlotExpiryReason;
  expiredScheduleLabel?: string;
  presentTimeLabel?: string;
  minimumLeadTimeMinutes?: number;
  onClose: () => void;
};

export default function SlotExpiredModal({
  isOpen,
  reason,
  expiredScheduleLabel,
  presentTimeLabel,
  minimumLeadTimeMinutes,
  onClose,
}: SlotExpiredModalProps) {
  const [mounted, setMounted] = useState(false);
  const actionBtnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    const focusTimer = window.setTimeout(() => {
      const btn = actionBtnRef.current?.querySelector("button");
      btn?.focus();
    }, 0);

    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !mounted) return null;

  const isLeadTime = reason === "lead_time_not_met";
  const noticeText = formatNoticeWindow(minimumLeadTimeMinutes);
  const hasSchedule = Boolean(expiredScheduleLabel && expiredScheduleLabel !== "—");
  const resolvedPresentTime =
    presentTimeLabel ||
    new Intl.DateTimeFormat("en-IN", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(new Date());

  const headerTitle = isLeadTime
    ? "MINIMUM NOTICE PERIOD MISSED"
    : "SESSION START TIME PASSED";

  const bodyHeading = isLeadTime
    ? "Slot no longer meets advance notice requirement"
    : "Your selected session start time has passed";

  const bodyDescription = isLeadTime ? (
    <>
      {hasSchedule ? (
        <>
          The slot you selected (<strong>{expiredScheduleLabel}</strong>) is now
          too close to the current time
        </>
      ) : (
        <>The slot you selected is now too close to the current time</>
      )}
      {noticeText ? (
        <>
          {" "}
          and no longer meets this expert&apos;s{" "}
          <strong>{noticeText}</strong> minimum booking notice window.
        </>
      ) : (
        <>
          {" "}
          and no longer meets this expert&apos;s minimum advance notice
          requirement.
        </>
      )}{" "}
      Please select a later available slot to continue.
    </>
  ) : (
    <>
      Slot start time:{" "}
      <strong>{hasSchedule ? expiredScheduleLabel : "—"}</strong>. Present Time:{" "}
      <strong>{resolvedPresentTime}</strong>. Please select a new available slot
      from the calendar to continue your booking.
    </>
  );

  return createPortal(
    <div
      className={styles.backdrop}
      onClick={onClose}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="slot-expired-modal-title"
      aria-describedby="slot-expired-modal-description"
    >
      <div
        className={styles.modalContainer}
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.modalHeader}>
          <span
            id="slot-expired-modal-title"
            className={styles.modalHeaderTitle}
          >
            {headerTitle}
          </span>
          <button
            type="button"
            onClick={onClose}
            className={styles.closeBtn}
            aria-label="Close slot expired dialog"
          >
            <X size={20} />
          </button>
        </div>

        <div className={styles.modalBody}>
          <div
            className={`${styles.iconWrapper} ${
              isLeadTime ? styles.iconWarning : styles.iconDanger
            }`}
          >
            {isLeadTime ? (
              <AlertTriangle size={34} aria-hidden="true" />
            ) : (
              <Clock size={34} aria-hidden="true" />
            )}
          </div>

          <h3 className={styles.bodyHeading}>{bodyHeading}</h3>

          <p
            id="slot-expired-modal-description"
            className={styles.messageText}
          >
            {bodyDescription}
          </p>

          <div className={styles.modalActions} ref={actionBtnRef}>
            <ContinueButton
              type="button"
              label="Select New Slot"
              showArrow={false}
              onClick={onClose}
              className={styles.confirmBtn}
            />
          </div>
        </div>

        <div className={styles.modalFooter} aria-hidden="true" />
      </div>
    </div>,
    document.body,
  );
}

