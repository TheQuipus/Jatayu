"use client";

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { CheckCircle2, X } from "lucide-react";
import type { RequestDetailModel } from "@/lib/expertRequestDetailStore";
import { createExpertBookingDispute } from "@/lib/api";
import ContinueButton from "@/components/ui/ContinueButton";
import SecondaryCTA from "@/components/ui/SecondaryCTA";
import styles from "./page.module.css";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ExpertReportFormProps = {
  request: RequestDetailModel;
  onClose?: () => void;
};

export default function ExpertReportForm({ request, onClose }: ExpertReportFormProps) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [selectedReasons, setSelectedReasons] = useState<string[]>([]);
  const [description, setDescription] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [submittedDisputeNumber, setSubmittedDisputeNumber] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const handleClose = () => {
    if (onClose) {
      onClose();
    } else if (window.history.length > 1) {
      router.back();
    } else {
      router.push("/expert/requests");
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      }
    };
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = "";
      document.body.style.paddingRight = "";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  if (!mounted) return null;

  const reasons = [
    "Harassment / Abusive behavior",
    "Spam / Unsolicited marketing",
    "Off-platform payment attempt",
    "Inappropriate content or requests",
    "Fraud / Misrepresentation",
    "Safety concern",
    "Privacy violation",
    "No-show / Abandoned session",
  ];

  const handleToggleReason = (reason: string) => {
    setSubmitError(null);
    setSelectedReasons((prev) =>
      prev.includes(reason) ? prev.filter((r) => r !== reason) : [...prev, reason]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const trimmed = description.trim();
    if (selectedReasons.length === 0) {
      setSubmitError("Please select at least one reason for reporting.");
      return;
    }
    if (trimmed.length < 5) {
      setSubmitError("Please provide a detailed explanation (at least 5 characters).");
      return;
    }

    setSubmitError(null);
    setIsSubmitting(true);

    if (!UUID_REGEX.test(String(request.id || ""))) {
      setTimeout(() => {
        setIsSubmitting(false);
        setSubmittedDisputeNumber("DSP-DEMO01");
        setIsSuccess(true);
      }, 400);
      return;
    }

    try {
      const result = await createExpertBookingDispute(request.id, {
        reasons: selectedReasons,
        description: trimmed,
      });
      setSubmittedDisputeNumber(result?.dispute?.disputeNumber || null);
      setIsSuccess(true);
    } catch (err: unknown) {
      setSubmitError(
        err instanceof Error ? err.message : "Unable to submit complaint. Please try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const modalContent = (
    <div
      className={styles.backdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className={styles.container} role="dialog" aria-modal="true" aria-labelledby="report-client-title">
        {isSuccess ? (
          <div className={styles.reportCard}>
            <div className={styles.reportHeader}>
              <span id="report-client-title" className={styles.reportHeaderTitle}>Report Submitted</span>
              <button
                type="button"
                className={styles.closeBtn}
                onClick={handleClose}
                aria-label="Close modal"
                title="Close modal"
              >
                <X size={25} />
              </button>
            </div>
            <div className={styles.successCard}>
              <div className={styles.successIcon}>
                <CheckCircle2 size={44} className={styles.successCheck} />
              </div>
              <h2 className={styles.successTitle}>Report Submitted</h2>
              {submittedDisputeNumber && (
                <span className={styles.disputeRefBadge}>{submittedDisputeNumber}</span>
              )}
              <p className={styles.successText}>
                Thank you for bringing this to our attention. We have received your report regarding client <strong>{request.client.name}</strong>.
              </p>
              <p className={styles.successSubtitle}>
                Our trust &amp; safety team will review the session log and details within 24 hours. Escrow funds remain secure during investigation.
              </p>
              <ContinueButton
                label="Close"
                showArrow={false}
                onClick={handleClose}
                className={styles.backHomeBtn}
              />
            </div>
            <div className={styles.reportFooter} aria-hidden="true" />
          </div>
        ) : (
          <div className={styles.reportCard}>
            <div className={styles.reportHeader}>
              <span id="report-client-title" className={styles.reportHeaderTitle}>Report Client</span>
              <button
                type="button"
                className={styles.closeBtn}
                onClick={handleClose}
                aria-label="Close modal"
                title="Close modal"
              >
                <X size={25} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className={styles.reportForm}>
            

              <div className={styles.clientBrief}>
                <div className={styles.avatarWrap}>
                  <Image
                    src={request.client.avatar}
                    alt={request.client.name}
                    fill
                    className={styles.avatarImg}
                    sizes="64px"
                  />
                </div>
                <div className={styles.clientBriefInfo}>
                  <h3 className={styles.clientName}>{request.client.name}</h3>
                  <p className={styles.specialty}>{request.title} &bull; {request.sessionDetails.duration}</p>
                </div>
              </div>

              <div className={styles.formGroup}>
                <span className={styles.sectionLabel}>Select Reason for Report *</span>
                <div className={styles.reasonsGrid}>
                  {reasons.map((reason) => {
                    const isChecked = selectedReasons.includes(reason);
                    return (
                      <label key={reason} className={styles.reasonLabel}>
                        <input
                          type="checkbox"
                          name="report_reason"
                          value={reason}
                          checked={isChecked}
                          onChange={() => handleToggleReason(reason)}
                          className={styles.reasonCheckbox}
                        />
                        <span>{reason}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className={styles.formGroup}>
                <label htmlFor="report_details" className={styles.sectionLabel}>
                  Provide detailed explanation *
                </label>
                <textarea
                  id="report_details"
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    if (submitError) setSubmitError(null);
                  }}
                  placeholder="Please explain the issue in detail, including specific behavior, statements, or requests made by the client during the session..."
                  className={styles.detailsArea}
                  required
                />
              </div>

              {submitError && (
                <div className={styles.submitErrorBanner} role="alert">
                  {submitError}
                </div>
              )}

              <p className={styles.footerNote}>
                Note: Our trust &amp; safety team will review this report and session logs within 24 hours.
              </p>

              <div className={styles.actionsRow}>
                <SecondaryCTA
                  label="Cancel"
                  showArrow={false}
                  onClick={handleClose}
                  disabled={isSubmitting}
                  className={styles.cancelBtn}
                />
                <ContinueButton
                  label={isSubmitting ? "Submitting..." : "Submit Report"}
                  showArrow={false}
                  type="submit"
                  disabled={selectedReasons.length === 0 || !description.trim() || isSubmitting}
                  className={styles.submitBtn}
                />
              </div>
            </form>

            <div className={styles.reportFooter} aria-hidden="true" />
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
