"use client";

import styles from "./ExpertCard.module.css";

type ExpertDiscountSummaryProps = {
  originalPrice: number;
  discountedPrice: number;
  label: string;
};

export default function ExpertDiscountSummary({
  originalPrice,
  discountedPrice,
  label,
}: ExpertDiscountSummaryProps) {
  return (
    <div className={styles.discountBlock}>
      <span className={styles.discountTag}>{label}</span>
      <div className={styles.discountPriceRow}>
        <del className={styles.discountOriginalPrice}>
          ₹{originalPrice.toLocaleString("en-IN")}
        </del>
        <strong className={styles.discountFinalPrice}>
          ₹{discountedPrice.toLocaleString("en-IN")}
        </strong>
      </div>
    </div>
  );
}
