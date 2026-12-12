"use client";

import Typography from "@/components/ui/Typography";
import styles from "./FinanceShared.module.css";

interface FinancePaginationProps {
  page: number;
  totalPages: number;
  totalItems: number;
  shownCount: number;
  itemLabel: string;
  onPageChange: (nextPage: number) => void;
}

export default function FinancePagination({
  page,
  totalPages,
  totalItems,
  shownCount,
  itemLabel,
  onPageChange,
}: FinancePaginationProps) {
  const safeTotalPages = Math.max(1, totalPages);
  const pages = Array.from({ length: safeTotalPages }, (_, idx) => idx + 1);

  return (
    <div className={styles.pagination}>
      <Typography as="span" variant="bodySm" className={styles.mutedText}>
        Showing {shownCount} of {totalItems.toLocaleString("en-IN")} {itemLabel}
      </Typography>

      {safeTotalPages > 1 && (
        <div className={styles.paginationControls}>
          <button
            type="button"
            className={`${styles.pageBtn} type-button`}
            onClick={() => onPageChange(Math.max(1, page - 1))}
            disabled={page <= 1}
          >
            Prev
          </button>
          {pages.map((p) => (
            <button
              key={p}
              type="button"
              aria-current={p === page ? "page" : undefined}
              className={`${styles.pageBtn} type-numeric ${p === page ? styles.pageBtnActive : ""}`.trim()}
              onClick={() => onPageChange(p)}
            >
              {p}
            </button>
          ))}
          <button
            type="button"
            className={`${styles.pageBtn} type-button`}
            onClick={() => onPageChange(Math.min(safeTotalPages, page + 1))}
            disabled={page >= safeTotalPages}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
