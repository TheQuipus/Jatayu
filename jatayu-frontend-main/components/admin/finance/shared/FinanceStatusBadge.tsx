"use client";

import Typography from "@/components/ui/Typography";
import styles from "./FinanceShared.module.css";

export type FinanceBadgeTone =
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "purple"
  | "neutral"
  | "dark";

interface FinanceStatusBadgeProps {
  label: string;
  tone?: FinanceBadgeTone;
  showDot?: boolean;
  className?: string;
}

const TONE_CLASS: Record<FinanceBadgeTone, string> = {
  success: styles.toneSuccess,
  warning: styles.toneWarning,
  danger: styles.toneDanger,
  info: styles.toneInfo,
  purple: styles.tonePurple,
  neutral: styles.toneNeutral,
  dark: styles.toneDark,
};

export default function FinanceStatusBadge({
  label,
  tone = "neutral",
  showDot = false,
  className,
}: FinanceStatusBadgeProps) {
  return (
    <span className={`${styles.badge} ${TONE_CLASS[tone]} ${className ?? ""}`.trim()}>
      {showDot && <span className={styles.badgeDot} aria-hidden="true" />}
      <Typography as="span" variant="caption">
        {label}
      </Typography>
    </span>
  );
}
