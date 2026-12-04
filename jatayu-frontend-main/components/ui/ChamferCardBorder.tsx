import React from "react";
import styles from "./ChamferCardBorder.module.css";

export type ChamferCardBorderVariant = "kpi" | "trust";
export type ChamferCardVariant = ChamferCardBorderVariant;

interface ChamferCardBorderProps {
  className?: string;
  polygonClassName?: string;
  variant?: ChamferCardBorderVariant;
}

const POLYGON_POINTS_BY_VARIANT: Record<ChamferCardBorderVariant, string> = {
  kpi: "10,3.179 12.647,0 91.177,0 96.765,4.48 96.765,53.757 100,57.659 100,95.376 95.294,100 0,100 0,19.364 10,8.736 10,3.179",
  trust: "0,5.063 1.727,0 68.633,0 70.647,5.063 97.914,5.063 100,18.354 100,84.81 98.489,90.506 95.683,90.823 90.36,100 0,100 0,5.063",
};

export default function ChamferCardBorder({
  className = "",
  polygonClassName = "",
  variant = "kpi",
}: ChamferCardBorderProps) {
  return (
    <svg
      className={`${styles.chamferSvg} ${className}`}
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polygon
        points={POLYGON_POINTS_BY_VARIANT[variant] || POLYGON_POINTS_BY_VARIANT.kpi}
        vectorEffect="non-scaling-stroke"
        className={`${styles.chamferPolygon} ${polygonClassName}`}
      />
    </svg>
  );
}

