"use client";

import { AlertTriangle, X } from "lucide-react";
import type { ReactNode } from "react";
import Typography from "@/components/ui/Typography";
import styles from "./FinanceShared.module.css";

interface FinanceAlertBannerProps {
  title: string;
  description: string;
  variant?: "warning" | "danger";
  action?: ReactNode;
  onDismiss?: () => void;
}

export default function FinanceAlertBanner({
  title,
  description,
  variant = "warning",
  action,
  onDismiss,
}: FinanceAlertBannerProps) {
  return (
    <div
      role="status"
      className={`${styles.alertBanner} ${variant === "danger" ? styles.alertBannerDanger : ""}`.trim()}
    >
      <div className={styles.alertMain}>
        <AlertTriangle size={18} className={styles.alertIcon} aria-hidden="true" />
        <div className={styles.alertCopy}>
          <Typography as="p" variant="button" className={styles.alertTitle}>
            {title}
          </Typography>
          <Typography as="p" variant="bodySm" className={styles.alertDescription}>
            {description}
          </Typography>
        </div>
      </div>

      <div className={styles.alertActions}>
        {action}
        {onDismiss && (
          <button
            type="button"
            className={styles.btnIconOnly}
            onClick={onDismiss}
            aria-label="Dismiss alert"
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
