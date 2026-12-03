"use client";

import {
  ADMIN_IDLE_TIMEOUT_OPTIONS,
  ADMIN_IDLE_WARNING_OPTIONS,
  type AdminSettings,
} from "@/lib/adminSettings";
import { getEffectiveAdminWarningSeconds } from "@/lib/adminIdleSession";
import Field from "./Field";
import panelStyles from "./PaymentSettingsPanel.module.css";
import styles from "./SecuritySettingsPanel.module.css";

type Props = {
  draft: AdminSettings["security"];
  onChange: (security: AdminSettings["security"]) => void;
};

function formatDurationSummary(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins === 0) return `${secs}s`;
  if (secs === 0) return `${mins} min`;
  return `${mins}m ${secs}s`;
}

export default function SecuritySettingsPanel({ draft, onChange }: Props) {
  const adminTimeout = draft.adminIdleTimeoutMinutes;
  const adminDisabled = adminTimeout === 0;
  const adminEffectiveWarn = getEffectiveAdminWarningSeconds(
    adminTimeout,
    draft.adminIdleWarningSeconds,
  );
  const adminWarnAfter = Math.max(0, adminTimeout * 60 - adminEffectiveWarn);

  const seekerTimeout = draft.seekerIdleTimeoutMinutes;
  const seekerDisabled = seekerTimeout === 0;
  const seekerEffectiveWarn = getEffectiveAdminWarningSeconds(
    seekerTimeout,
    draft.seekerIdleWarningSeconds,
  );
  const seekerWarnAfter = Math.max(0, seekerTimeout * 60 - seekerEffectiveWarn);

  const expertTimeout = draft.expertIdleTimeoutMinutes;
  const expertDisabled = expertTimeout === 0;
  const expertEffectiveWarn = getEffectiveAdminWarningSeconds(
    expertTimeout,
    draft.expertIdleWarningSeconds,
  );
  const expertWarnAfter = Math.max(0, expertTimeout * 60 - expertEffectiveWarn);

  return (
    <div className={panelStyles.panelGrid}>
      <section className={styles.sectionBlock} aria-labelledby="admin-timeout-heading">
        <div className={styles.sectionHeader}>
          <h4 id="admin-timeout-heading" className={styles.sectionTitle}>
            Admin Portal Session Timeout
          </h4>
          <span className={`${styles.summaryBadge} ${adminDisabled ? styles.summaryBadgeMuted : ""}`}>
            {adminDisabled ? "DISABLED" : `${adminTimeout} MIN ACTIVE`}
          </span>
        </div>

        <div className={panelStyles.fieldRow}>
          <Field
            label="Idle Wait Timeout"
            hint="Automatically signs out inactive admin sessions across all /admin pages. Choose Disabled to turn off idle timeouts."
          >
            <select
              id="admin-idle-wait-timeout"
              className={panelStyles.select}
              value={String(draft.adminIdleTimeoutMinutes)}
              onChange={(event) => {
                const nextMinutes = Number(event.target.value);
                onChange({
                  ...draft,
                  adminIdleTimeoutMinutes: Number.isInteger(nextMinutes) ? nextMinutes : 5,
                });
              }}
            >
              {ADMIN_IDLE_TIMEOUT_OPTIONS.map((option) => (
                <option key={option.value} value={String(option.value)}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>

          <Field
            label="Pre-Logout Warning Window"
            hint={
              adminDisabled
                ? "Warning modal is inactive while Idle Wait Timeout is Disabled."
                : "Countdown modal shown before automatic sign-out (clamped automatically for 1 min testing)."
            }
          >
            <select
              id="admin-idle-warning-seconds"
              className={panelStyles.select}
              disabled={adminDisabled}
              value={String(draft.adminIdleWarningSeconds)}
              onChange={(event) => {
                const nextSeconds = Number(event.target.value);
                onChange({
                  ...draft,
                  adminIdleWarningSeconds: Number.isInteger(nextSeconds) ? nextSeconds : 60,
                });
              }}
            >
              {ADMIN_IDLE_WARNING_OPTIONS.map((option) => (
                <option key={option.value} value={String(option.value)}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className={styles.summaryCard} role="status" aria-live="polite">
          <p className={styles.summaryText}>
            {adminDisabled
              ? "Admin sessions will remain active until manual logout or 7-day JWT expiration."
              : `Admins will see a ${adminEffectiveWarn}-second warning countdown after ${formatDurationSummary(adminWarnAfter)} of inactivity and be signed out at ${adminTimeout} min across all open admin tabs.`}
          </p>
        </div>
      </section>

      <section className={styles.sectionBlock} aria-labelledby="seeker-timeout-heading">
        <div className={styles.sectionHeader}>
          <h4 id="seeker-timeout-heading" className={styles.sectionTitle}>
            Seeker Portal Session Timeout
          </h4>
          <span className={`${styles.summaryBadge} ${seekerDisabled ? styles.summaryBadgeMuted : ""}`}>
            {seekerDisabled ? "DISABLED" : `${seekerTimeout} MIN ACTIVE`}
          </span>
        </div>

        <div className={panelStyles.fieldRow}>
          <Field
            label="Seeker Idle Wait Timeout"
            hint="Applies to non-booking Seeker routes. /seeker/bookings/*, checkout, and booking reports remain exempt."
          >
            <select
              id="seeker-idle-wait-timeout"
              className={panelStyles.select}
              value={String(draft.seekerIdleTimeoutMinutes)}
              onChange={(event) => {
                const nextMinutes = Number(event.target.value);
                onChange({
                  ...draft,
                  seekerIdleTimeoutMinutes: Number.isInteger(nextMinutes) ? nextMinutes : 15,
                });
              }}
            >
              {ADMIN_IDLE_TIMEOUT_OPTIONS.map((option) => (
                <option key={option.value} value={String(option.value)}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>

          <Field
            label="Seeker Warning Window"
            hint={
              seekerDisabled
                ? "Warning modal is inactive while Seeker Idle Wait Timeout is Disabled."
                : "Countdown modal shown before automatic Seeker sign-out (clamped automatically for 1 min testing)."
            }
          >
            <select
              id="seeker-idle-warning-seconds"
              className={panelStyles.select}
              disabled={seekerDisabled}
              value={String(draft.seekerIdleWarningSeconds)}
              onChange={(event) => {
                const nextSeconds = Number(event.target.value);
                onChange({
                  ...draft,
                  seekerIdleWarningSeconds: Number.isInteger(nextSeconds) ? nextSeconds : 60,
                });
              }}
            >
              {ADMIN_IDLE_WARNING_OPTIONS.map((option) => (
                <option key={option.value} value={String(option.value)}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className={styles.summaryCard} role="status" aria-live="polite">
          <p className={styles.summaryText}>
            {seekerDisabled
              ? "Seeker sessions will remain active until manual logout or 30-day JWT expiration."
              : `Seekers on non-booking pages will see a ${seekerEffectiveWarn}-second warning countdown after ${formatDurationSummary(seekerWarnAfter)} of inactivity and be signed out at ${seekerTimeout} min. /seeker/bookings/*, checkout, and report pages are never timed out.`}
          </p>
        </div>
      </section>

      <section className={styles.sectionBlock} aria-labelledby="expert-timeout-heading">
        <div className={styles.sectionHeader}>
          <h4 id="expert-timeout-heading" className={styles.sectionTitle}>
            Expert Portal Session Timeout
          </h4>
          <span className={`${styles.summaryBadge} ${expertDisabled ? styles.summaryBadgeMuted : ""}`}>
            {expertDisabled ? "DISABLED" : `${expertTimeout} MIN ACTIVE`}
          </span>
        </div>

        <div className={panelStyles.fieldRow}>
          <Field
            label="Expert Idle Wait Timeout"
            hint="Applies to authenticated Expert Portal routes. /expert/requests/*, messages, client reports, and onboarding remain exempt."
          >
            <select
              id="expert-idle-wait-timeout"
              className={panelStyles.select}
              value={String(draft.expertIdleTimeoutMinutes)}
              onChange={(event) => {
                const nextMinutes = Number(event.target.value);
                onChange({
                  ...draft,
                  expertIdleTimeoutMinutes: Number.isInteger(nextMinutes) ? nextMinutes : 5,
                });
              }}
            >
              {ADMIN_IDLE_TIMEOUT_OPTIONS.map((option) => (
                <option key={option.value} value={String(option.value)}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>

          <Field
            label="Expert Warning Window"
            hint={
              expertDisabled
                ? "Warning modal is inactive while Expert Idle Wait Timeout is Disabled."
                : "Countdown modal shown before automatic Expert sign-out (clamped automatically for 1 min testing)."
            }
          >
            <select
              id="expert-idle-warning-seconds"
              className={panelStyles.select}
              disabled={expertDisabled}
              value={String(draft.expertIdleWarningSeconds)}
              onChange={(event) => {
                const nextSeconds = Number(event.target.value);
                onChange({
                  ...draft,
                  expertIdleWarningSeconds: Number.isInteger(nextSeconds) ? nextSeconds : 60,
                });
              }}
            >
              {ADMIN_IDLE_WARNING_OPTIONS.map((option) => (
                <option key={option.value} value={String(option.value)}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className={styles.summaryCard} role="status" aria-live="polite">
          <p className={styles.summaryText}>
            {expertDisabled
              ? "Expert sessions will remain active until manual logout or 30-day JWT expiration."
              : `Experts on timed portal pages will see a ${expertEffectiveWarn}-second warning countdown after ${formatDurationSummary(expertWarnAfter)} of inactivity and be signed out at ${expertTimeout} min. /expert/requests/*, messages, report, and onboarding pages are never timed out.`}
          </p>
        </div>
      </section>
    </div>
  );
}
