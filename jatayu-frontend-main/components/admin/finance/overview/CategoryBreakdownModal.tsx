"use client";

import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import DropdownFilter from "@/components/ui/DropdownFilter";
import Typography from "@/components/ui/Typography";
import type { CategoryCommissionPoint } from "../types/finance";
import { buildCategoryBreakdown } from "../utils/categoryBreakdown";
import { formatCompactInrFromPaise, formatExactInrFromPaise } from "../utils/formatters";
import { FinanceModal } from "../shared/FinanceModal";
import styles from "../shared/FinanceShared.module.css";

type CategorySortOption = "commission_desc" | "commission_asc" | "name_asc";

const SORT_OPTIONS = [
  { value: "commission_desc", label: "Commission: Highest first" },
  { value: "commission_asc", label: "Commission: Lowest first" },
  { value: "name_asc", label: "Category: A to Z" },
] as const;

interface CategoryBreakdownModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: CategoryCommissionPoint[];
}

export default function CategoryBreakdownModal({
  isOpen,
  onClose,
  categories,
}: CategoryBreakdownModalProps) {
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<CategorySortOption>("commission_desc");

  const breakdown = useMemo(() => buildCategoryBreakdown(categories), [categories]);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? breakdown.allRanked.filter((item) => item.category.toLowerCase().includes(q))
      : [...breakdown.allRanked];

    if (sortBy === "commission_asc") {
      return [...filtered].sort((a, b) => a.commissionPaise - b.commissionPaise);
    }
    if (sortBy === "name_asc") {
      return [...filtered].sort((a, b) => a.category.localeCompare(b.category));
    }
    return filtered;
  }, [breakdown.allRanked, search, sortBy]);

  const maxShare = Math.max(...breakdown.allRanked.map((item) => item.sharePercent), 1);

  const handleClose = () => {
    setSearch("");
    setSortBy("commission_desc");
    onClose();
  };

  return (
    <FinanceModal
      isOpen={isOpen}
      onClose={handleClose}
      title="Commission by Category"
      subtitle="Complete commission distribution across all individual expert categories."
      size="lg"
      footer={
        <button
          type="button"
          className={`${styles.btnDark} type-button`}
          onClick={handleClose}
        >
          Close
        </button>
      }
    >
      <div className={styles.detailGrid}>
        <div className={styles.detailItem}>
          <Typography as="span" variant="label">
            Total Commission
          </Typography>
          <Typography as="span" variant="metric">
            {formatCompactInrFromPaise(breakdown.totalCommissionPaise)}
          </Typography>
          <Typography as="span" variant="caption" className={styles.mutedText}>
            {formatExactInrFromPaise(breakdown.totalCommissionPaise)}
          </Typography>
        </div>
        <div className={styles.detailItem}>
          <Typography as="span" variant="label">
            Total Categories
          </Typography>
          <Typography as="span" variant="metric">
            {breakdown.totalCategories}
          </Typography>
          <Typography as="span" variant="caption" className={styles.mutedText}>
            Individual revenue-contributing categories
          </Typography>
        </div>
      </div>

      <div className={styles.categoryModalControls}>
        <div className={styles.searchWrap}>
          <Search size={16} className={styles.mutedText} aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by category name..."
            aria-label="Search categories"
            className={`type-body ${styles.searchInput}`}
          />
          {search && (
            <button
              type="button"
              className={styles.clearBtn}
              onClick={() => setSearch("")}
              aria-label="Clear category search"
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className={styles.categorySortSlot}>
          <DropdownFilter
            id="category-breakdown-sort"
            aria-label="Sort categories"
            options={SORT_OPTIONS}
            value={sortBy}
            onChange={(val) => setSortBy((val as CategorySortOption) ?? "commission_desc")}
            variant="light"
            size="compact"
            isSearchable={false}
            isClearable={false}
            sortAlphabetically={false}
          />
        </div>
      </div>

      <Typography as="p" variant="bodySm" className={styles.mutedText}>
        Showing {filteredAndSorted.length} of {breakdown.totalCategories} categories
      </Typography>

      <div className={styles.categoryScrollRegion} tabIndex={0} aria-label="All categories commission list">
        {filteredAndSorted.length === 0 ? (
          <div className={styles.emptyState}>
            <Typography as="p" variant="body">
              No categories match &ldquo;{search}&rdquo;.
            </Typography>
            <button
              type="button"
              className={`${styles.btnSecondary} type-button`}
              onClick={() => setSearch("")}
            >
              Clear Search
            </button>
          </div>
        ) : (
          <table className={styles.categoryModalTable}>
            <thead>
              <tr>
                <th className="type-label">Rank</th>
                <th className="type-label">Category</th>
                <th className="type-label">Commission</th>
                <th className="type-label">Revenue Share</th>
                <th className="type-label">Contribution</th>
              </tr>
            </thead>
            <tbody>
              {filteredAndSorted.map((item) => {
                const barWidth = Math.max(4, Math.round((item.sharePercent / maxShare) * 100));
                return (
                  <tr key={item.category}>
                    <td>
                      <Typography as="span" variant="mono" className={styles.mutedText}>
                        {String(item.rank).padStart(2, "0")}
                      </Typography>
                    </td>
                    <td>
                      <div className={styles.cellInline}>
                        <span className={styles.legendSwatch} style={{ background: item.color }} />
                        <Typography as="span" variant="body">
                          {item.category}
                        </Typography>
                      </div>
                    </td>
                    <td>
                      <Typography as="span" variant="numeric">
                        {formatExactInrFromPaise(item.commissionPaise)}
                      </Typography>
                    </td>
                    <td>
                      <Typography as="span" variant="mono">
                        {item.sharePercent}%
                      </Typography>
                    </td>
                    <td>
                      <div
                        className={styles.progressTrack}
                        role="progressbar"
                        aria-valuenow={item.sharePercent}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`${item.category} revenue share ${item.sharePercent}%`}
                      >
                        <div
                          className={styles.progressFill}
                          style={{ width: `${barWidth}%`, background: item.color }}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </FinanceModal>
  );
}
