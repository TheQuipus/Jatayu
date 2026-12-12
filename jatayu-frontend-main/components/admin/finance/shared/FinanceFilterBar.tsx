"use client";

import type { ReactNode } from "react";
import { RotateCcw, Search, X } from "lucide-react";
import DropdownFilter, { type DropdownFilterOption } from "@/components/ui/DropdownFilter";
import FinanceTabs from "./FinanceTabs";
import styles from "./FinanceShared.module.css";

export interface StatusPillOption {
  value: string;
  label: string;
  count?: number;
}

export interface FilterDropdownConfig {
  id: string;
  ariaLabel: string;
  placeholder: string;
  options: readonly DropdownFilterOption[];
  value: string;
  onChange: (value: string) => void;
}

interface FinanceFilterBarProps {
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  searchAriaLabel?: string;
  statusPills?: StatusPillOption[];
  activeStatus?: string;
  onStatusChange?: (status: string) => void;
  dropdowns?: FilterDropdownConfig[];
  trailingControl?: ReactNode;
  onReset?: () => void;
  hasActiveFilters?: boolean;
}

export default function FinanceFilterBar({
  searchValue,
  onSearchChange,
  searchPlaceholder,
  searchAriaLabel = "Search financial records",
  statusPills,
  activeStatus,
  onStatusChange,
  dropdowns,
  trailingControl,
  onReset,
  hasActiveFilters = false,
}: FinanceFilterBarProps) {
  return (
    <div className={styles.filterBar}>
      <div className={styles.filterRow}>
        <div className={styles.searchWrap}>
          <Search size={16} className={styles.mutedText} aria-hidden="true" />
          <input
            type="search"
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchAriaLabel}
            className={`type-body ${styles.searchInput}`}
          />
          {searchValue && (
            <button
              type="button"
              className={styles.clearBtn}
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>

        {dropdowns?.map((dd) => (
          <div key={dd.id} className={styles.dropdownSlot}>
            <DropdownFilter
              id={dd.id}
              aria-label={dd.ariaLabel}
              placeholder={dd.placeholder}
              options={dd.options}
              value={dd.value}
              onChange={(val) => dd.onChange(val ?? "all")}
              variant="light"
              size="compact"
              isSearchable={false}
              isClearable={false}
              sortAlphabetically={false}
            />
          </div>
        ))}

        {trailingControl}

        {onReset && (
          <button
            type="button"
            className={`${styles.btnSecondary} type-button`}
            onClick={onReset}
            disabled={!hasActiveFilters}
          >
            <RotateCcw size={14} aria-hidden="true" />
            <span>Reset</span>
          </button>
        )}
      </div>

      {statusPills && statusPills.length > 0 && onStatusChange && (
        <FinanceTabs
          tabs={statusPills.map((pill) => ({
            id: pill.value,
            label: pill.label,
            count: pill.count,
          }))}
          activeTab={activeStatus ?? "all"}
          onChange={onStatusChange}
          ariaLabel="Filter by status"
        />
      )}
    </div>
  );
}
