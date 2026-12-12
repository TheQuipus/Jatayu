"use client";

import type { LucideIcon } from "lucide-react";
import ChamferCardBorder from "@/components/ui/ChamferCardBorder";
import Typography from "@/components/ui/Typography";
import FinanceStatusBadge, { type FinanceBadgeTone } from "./FinanceStatusBadge";
import styles from "./FinanceShared.module.css";

export interface FinanceMetricItem {
  id: string;
  label: string;
  value: string;
  subtext: string;
  icon: LucideIcon;
  badgeText?: string;
  badgeTone?: FinanceBadgeTone;
}

interface FinanceMetricGridProps {
  items: FinanceMetricItem[];
  columns?: 4 | 5 | 6 | 7;
}

export default function FinanceMetricGrid({ items, columns = 6 }: FinanceMetricGridProps) {
  const gridClass =
    columns === 4
      ? styles.metricGridCols4
      : columns === 5
        ? styles.metricGridCols5
        : columns === 7
          ? styles.metricGridCols7
          : styles.metricGridCols6;

  return (
    <section aria-label="Financial summary metrics" className={`${styles.metricGrid} ${gridClass}`}>
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <article key={item.id} className={styles.metricCard}>
            <ChamferCardBorder variant="trust" />
            <div className={styles.metricCardHeader}>
              <span className={styles.metricIconBox}>
                <Icon size={15} aria-hidden="true" />
              </span>
              {item.badgeText && (
                <FinanceStatusBadge
                  label={item.badgeText}
                  tone={item.badgeTone ?? "neutral"}
                />
              )}
            </div>
            <div className={styles.metricBody}>
              <Typography as="p" variant="metric" className={styles.metricValue}>
                {item.value}
              </Typography>
              <Typography as="span" variant="label" className={styles.metricLabel}>
                {item.label}
              </Typography>
              <Typography as="span" variant="caption" className={styles.metricSubtext}>
                {item.subtext}
              </Typography>
            </div>
          </article>
        );
      })}
    </section>
  );
}
