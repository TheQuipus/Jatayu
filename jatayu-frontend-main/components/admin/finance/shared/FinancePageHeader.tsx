"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import Typography from "@/components/ui/Typography";
import styles from "./FinanceShared.module.css";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

interface FinancePageHeaderProps {
  breadcrumbs?: BreadcrumbItem[];
  title: string;
  titleAccent?: string;
  accentPosition?: "start" | "end";
  subtitle?: string;
  badges?: ReactNode;
  actions?: ReactNode;
}

export default function FinancePageHeader({
  breadcrumbs,
  title,
  titleAccent,
  accentPosition = "start",
  subtitle,
  badges,
  actions,
}: FinancePageHeaderProps) {
  return (
    <header>
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className={styles.breadcrumbs}>
          {breadcrumbs.map((crumb, index) => {
            const isLast = index === breadcrumbs.length - 1;
            return (
              <span key={crumb.label} className={styles.cellInline}>
                {index > 0 && <ChevronRight size={14} aria-hidden="true" />}
                {crumb.href && !isLast ? (
                  <Link href={crumb.href} className={`type-mono ${styles.breadcrumbLink}`}>
                    {crumb.label}
                  </Link>
                ) : (
                  <Typography
                    as="span"
                    variant="mono"
                    className={isLast ? styles.breadcrumbCurrent : undefined}
                  >
                    {crumb.label}
                  </Typography>
                )}
              </span>
            );
          })}
        </nav>
      )}

      <div className={styles.headerRow}>
        <div className={styles.headerText}>
          <div className={styles.titleLine}>
            <Typography as="h1" variant="pageTitle" className={styles.pageTitle}>
              {titleAccent ? (
                accentPosition === "end" ? (
                  <>
                    {title} <span className={styles.accentWord}>{titleAccent}</span>
                  </>
                ) : (
                  <>
                    <span className={styles.accentWord}>{titleAccent}</span> {title}
                  </>
                )
              ) : (
                title
              )}
            </Typography>
            {badges && <div className={styles.headerMetaBadges}>{badges}</div>}
          </div>
          {subtitle && (
            <Typography as="p" variant="pageSubtitle" className={styles.pageSubtitle}>
              {subtitle}
            </Typography>
          )}
        </div>

        {actions && <div className={styles.headerActions}>{actions}</div>}
      </div>
    </header>
  );
}
