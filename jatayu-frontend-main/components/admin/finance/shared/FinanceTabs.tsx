"use client";

import type { LucideIcon } from "lucide-react";
import Typography from "@/components/ui/Typography";
import styles from "./FinanceShared.module.css";

export interface FinanceTabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number;
  icon?: LucideIcon;
}

interface FinanceTabsProps<T extends string = string> {
  tabs: FinanceTabItem<T>[];
  activeTab: T;
  onChange: (tab: T) => void;
  ariaLabel: string;
}

export default function FinanceTabs<T extends string = string>({
  tabs,
  activeTab,
  onChange,
  ariaLabel,
}: FinanceTabsProps<T>) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={styles.tabsBar}>
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            className={`${styles.tabBtn} ${isActive ? styles.tabBtnActive : ""}`.trim()}
            onClick={() => onChange(tab.id)}
          >
            {Icon && <Icon size={15} aria-hidden="true" />}
            <Typography as="span" variant="button">
              {tab.label}
            </Typography>
            {typeof tab.count === "number" && (
              <Typography as="span" variant="mono" className={styles.tabCount}>
                {tab.count.toLocaleString("en-IN")}
              </Typography>
            )}
          </button>
        );
      })}
    </div>
  );
}
