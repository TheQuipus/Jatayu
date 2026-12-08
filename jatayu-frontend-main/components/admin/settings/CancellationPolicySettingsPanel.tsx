"use client";

import type { CancellationPolicySettings } from "@/lib/adminSettings";
import Field from "./Field";
import panelStyles from "./PaymentSettingsPanel.module.css";
import styles from "./SecuritySettingsPanel.module.css";

type Props = {
  draft: CancellationPolicySettings;
  onChange: (cancellationPolicy: CancellationPolicySettings) => void;
};

export function getCancellationPolicyValidationError(policy: CancellationPolicySettings): string | null {
  if (!Number.isFinite(policy.seekerFreeWindowHours) || policy.seekerFreeWindowHours < 1 || policy.seekerFreeWindowHours > 720) {
    return "Seeker free cancellation window must be between 1 and 720 hours.";
  }
  if (!Number.isFinite(policy.seekerFreeRefundPercent) || policy.seekerFreeRefundPercent < 0 || policy.seekerFreeRefundPercent > 100) {
    return "Seeker free-window refund percentage must be between 0 and 100.";
  }
  if (!Number.isFinite(policy.seekerLateRefundPercent) || policy.seekerLateRefundPercent < 0 || policy.seekerLateRefundPercent > 100) {
    return "Seeker late-window refund percentage must be between 0 and 100.";
  }
  if (!Number.isFinite(policy.expertMinNoticeHours) || policy.expertMinNoticeHours < 0 || policy.expertMinNoticeHours > 720) {
    return "Expert minimum notice threshold must be between 0 and 720 hours.";
  }
  if (!Number.isFinite(policy.expertSeekerRefundPercent) || policy.expertSeekerRefundPercent < 0 || policy.expertSeekerRefundPercent > 100) {
    return "Seeker refund percentage on expert cancellation must be between 0 and 100.";
  }
  return null;
}

export default function CancellationPolicySettingsPanel({ draft, onChange }: Props) {
  const validationError = getCancellationPolicyValidationError(draft);

  const updateNumber = (key: keyof CancellationPolicySettings, raw: string) => {
    const parsed = raw.trim() === "" ? Number.NaN : Number(raw);
    onChange({
      ...draft,
      [key]: Number.isFinite(parsed) ? parsed : raw.trim() === "" ? -1 : parsed,
    });
  };

  return (
    <div className={panelStyles.panelGrid}>
      {validationError ? (
        <div
          role="alert"
          style={{
            padding: "12px 16px",
            border: "1px solid #fecaca",
            background: "#fef2f2",
            color: "#b91c1c",
            fontSize: "13px",
            lineHeight: 1.45,
          }}
        >
          {validationError}
        </div>
      ) : null}

      <section className={styles.sectionBlock} aria-labelledby="seeker-cancellation-policy-heading">
        <div className={styles.sectionHeader}>
          <h4 id="seeker-cancellation-policy-heading" className={styles.sectionTitle}>
            Seeker Cancellation Policy
          </h4>
          <span className={styles.summaryBadge}>
            {Number.isFinite(draft.seekerFreeWindowHours) && draft.seekerFreeWindowHours >= 1
              ? `${draft.seekerFreeWindowHours}H FREE WINDOW`
              : "INVALID WINDOW"}
          </span>
        </div>

        <Field
          label="Free cancellation window (hours)"
          hint="Confirmed sessions cancelled strictly more than this many hours before start qualify for the free-window refund (1–720 hours)."
        >
          <input
            id="seeker-free-window-hours"
            className={panelStyles.input}
            type="number"
            min="1"
            max="720"
            step="1"
            value={draft.seekerFreeWindowHours < 0 ? "" : draft.seekerFreeWindowHours}
            onChange={(event) => updateNumber("seekerFreeWindowHours", event.target.value)}
          />
        </Field>

        <div className={panelStyles.fieldRow}>
          <Field
            label="Free-window refund (%)"
            hint="Percentage refunded across gateway payment and wallet credits when cancelling before the cutoff (0–100)."
          >
            <input
              id="seeker-free-refund-percent"
              className={panelStyles.input}
              type="number"
              min="0"
              max="100"
              step="1"
              value={draft.seekerFreeRefundPercent < 0 ? "" : draft.seekerFreeRefundPercent}
              onChange={(event) => updateNumber("seekerFreeRefundPercent", event.target.value)}
            />
          </Field>

          <Field
            label="Late-window refund (%)"
            hint="Percentage refunded inside the free-window cutoff up until the live session join window opens (0–100)."
          >
            <input
              id="seeker-late-refund-percent"
              className={panelStyles.input}
              type="number"
              min="0"
              max="100"
              step="1"
              value={draft.seekerLateRefundPercent < 0 ? "" : draft.seekerLateRefundPercent}
              onChange={(event) => updateNumber("seekerLateRefundPercent", event.target.value)}
            />
          </Field>
        </div>

        <div className={styles.summaryCard} role="status" aria-live="polite">
          <p className={styles.summaryText}>
            Pending requests (awaiting expert acceptance) receive {draft.seekerFreeRefundPercent}% refund anytime before start.
            Confirmed sessions cancelled more than {draft.seekerFreeWindowHours}h before start receive{" "}
            {draft.seekerFreeRefundPercent}% refund; within {draft.seekerFreeWindowHours}h before the live join window opens receive{" "}
            {draft.seekerLateRefundPercent}% refund; once the join window opens, self-service cancellation is locked.
          </p>
        </div>
      </section>

      <section className={styles.sectionBlock} aria-labelledby="expert-cancellation-policy-heading">
        <div className={styles.sectionHeader}>
          <h4 id="expert-cancellation-policy-heading" className={styles.sectionTitle}>
            Expert Cancellation Policy
          </h4>
          <span className={styles.summaryBadge}>
            {Number.isFinite(draft.expertSeekerRefundPercent) && draft.expertSeekerRefundPercent >= 0
              ? `${draft.expertSeekerRefundPercent}% CLIENT REFUND`
              : "INVALID REFUND %"}
          </span>
        </div>

        <div className={panelStyles.fieldRow}>
          <Field
            label="Minimum notice threshold (hours)"
            hint="Expert cancellations inside this threshold before start are flagged as short-notice cancellations (0–720 hours)."
          >
            <input
              id="expert-min-notice-hours"
              className={panelStyles.input}
              type="number"
              min="0"
              max="720"
              step="1"
              value={draft.expertMinNoticeHours < 0 ? "" : draft.expertMinNoticeHours}
              onChange={(event) => updateNumber("expertMinNoticeHours", event.target.value)}
            />
          </Field>

          <Field
            label="Seeker refund on expert cancel (%)"
            hint="100% is recommended so seekers are made completely whole when an expert cancels a confirmed session (0–100)."
          >
            <input
              id="expert-seeker-refund-percent"
              className={panelStyles.input}
              type="number"
              min="0"
              max="100"
              step="1"
              value={draft.expertSeekerRefundPercent < 0 ? "" : draft.expertSeekerRefundPercent}
              onChange={(event) => updateNumber("expertSeekerRefundPercent", event.target.value)}
            />
          </Field>
        </div>

        <label className={panelStyles.toggleField} htmlFor="expert-allow-inside-join-window">
          <span className={panelStyles.toggleCopy}>
            <span className={panelStyles.toggleLabel}>Allow cancellation inside live join window</span>
            <span className={panelStyles.toggleDesc}>
              When disabled (default), experts cannot self-cancel once the pre-session join room opens and must contact Expert Support.
            </span>
          </span>
          <input
            id="expert-allow-inside-join-window"
            className={panelStyles.toggle}
            type="checkbox"
            checked={draft.expertAllowInsideJoinWindow}
            onChange={(event) =>
              onChange({ ...draft, expertAllowInsideJoinWindow: event.target.checked })
            }
          />
        </label>

        <label className={panelStyles.toggleField} htmlFor="expert-penalty-enabled">
          <span className={panelStyles.toggleCopy}>
            <span className={panelStyles.toggleLabel}>Flag late cancellations &amp; show reliability warning</span>
            <span className={panelStyles.toggleDesc}>
              Shows an explicit reliability warning banner when cancelling within the minimum notice window and records late-cancellation flags in audit logs.
            </span>
          </span>
          <input
            id="expert-penalty-enabled"
            className={panelStyles.toggle}
            type="checkbox"
            checked={draft.expertPenaltyEnabled}
            onChange={(event) =>
              onChange({ ...draft, expertPenaltyEnabled: event.target.checked })
            }
          />
        </label>

        <div className={styles.summaryCard} role="status" aria-live="polite">
          <p className={styles.summaryText}>
            When an expert cancels an accepted session, the seeker receives a {draft.expertSeekerRefundPercent}% refund and the slot is released immediately.
            Self-service cancellation is {draft.expertAllowInsideJoinWindow ? "allowed up until scheduled start time" : "locked once the live join window opens"}.
            {draft.expertPenaltyEnabled
              ? ` Cancellations within ${draft.expertMinNoticeHours}h of start show a reliability warning and are flagged in audit logs.`
              : " Short-notice warning flags are currently disabled."}
          </p>
        </div>
      </section>
    </div>
  );
}
