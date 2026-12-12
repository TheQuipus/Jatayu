"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import Typography from "@/components/ui/Typography";
import type {
  CategoryCommissionPoint,
  TransactionVolumePoint,
} from "../types/finance";
import { buildCategoryBreakdown, type CategoryChartSlice } from "../utils/categoryBreakdown";
import { formatCompactInrFromPaise, formatExactInrFromPaise } from "../utils/formatters";
import type { TrendChartPoint } from "../utils/overviewRange";
import styles from "./FinanceShared.module.css";

interface GmvCommissionTrendChartProps {
  data: TrendChartPoint[];
  subtitle: string;
}

export function GmvCommissionTrendChart({ data, subtitle }: GmvCommissionTrendChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = 620;
  const height = 240;
  const padLeft = 60;
  const padRight = 20;
  const padTop = 18;
  const padBottom = 32;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const rawMax = Math.max(...data.map((d) => d.gmvPaise), 0);
  const maxVal = rawMax > 0 ? rawMax * 1.1 : 1;

  const toCoords = (values: number[]) =>
    values.map((val, idx) => {
      const x =
        data.length === 1 ? padLeft + chartW / 2 : padLeft + (idx / (data.length - 1)) * chartW;
      const y = padTop + chartH - (val / maxVal) * chartH;
      return { x, y, val };
    });

  const gmvPts = toCoords(data.map((d) => d.gmvPaise));
  const settledPts = toCoords(data.map((d) => d.settledPaise));
  const commissionPts = toCoords(data.map((d) => d.commissionPaise));

  const toPath = (pts: { x: number; y: number }[]) =>
    pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");

  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  const maxLabels = 7;
  const labelStep = data.length <= maxLabels ? 1 : Math.ceil((data.length - 1) / (maxLabels - 1));
  const activeIdx =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < data.length ? hoveredIdx : null;
  const activePoint = activeIdx !== null ? data[activeIdx] : null;
  const slotWidth = data.length > 1 ? chartW / (data.length - 1) : chartW;

  return (
    <section className={styles.panel} aria-label="GMV and Commission Trend">
      <div className={styles.panelHeader}>
        <div>
          <Typography as="h2" variant="cardTitle" className={styles.panelTitle}>
            GMV &amp; Commission Trend
          </Typography>
          <Typography as="p" variant="bodySm" className={styles.panelSubtitle}>
            {subtitle}
          </Typography>
        </div>

        <div className={styles.legendList}>
          <span className={styles.legendItem}>
            <span className={styles.legendSwatch} style={{ background: "#E53B17" }} />
            <Typography as="span" variant="caption">GMV</Typography>
          </span>
          <span className={styles.legendItem}>
            <span className={styles.legendSwatch} style={{ background: "#10B981" }} />
            <Typography as="span" variant="caption">Settled</Typography>
          </span>
          <span className={styles.legendItem}>
            <span className={styles.legendSwatch} style={{ background: "#0B0D14" }} />
            <Typography as="span" variant="caption">Commission</Typography>
          </span>
        </div>
      </div>

      {data.length === 0 ? (
        <div className={styles.emptyState}>
          <Typography as="p" variant="bodySm">
            No financial trend records available for the selected date range.
          </Typography>
        </div>
      ) : (
        <div className={styles.trendBody}>
          <div className={styles.trendReadout} aria-live="polite">
            {activePoint ? (
              <>
                <Typography as="span" variant="mono" className={styles.trendReadoutDate}>
                  {activePoint.tooltipLabel}
                </Typography>
                <Typography as="span" variant="caption">
                  GMV: {formatExactInrFromPaise(activePoint.gmvPaise)}
                </Typography>
                <Typography as="span" variant="caption">
                  Settled: {formatExactInrFromPaise(activePoint.settledPaise)}
                </Typography>
                <Typography as="span" variant="caption">
                  Commission: {formatExactInrFromPaise(activePoint.commissionPaise)}
                </Typography>
              </>
            ) : (
              <Typography as="span" variant="caption" className={styles.mutedText}>
                Hover over any point to inspect GMV, Settled, and Commission values
              </Typography>
            )}
          </div>

          <div className={styles.chartSvgWrap}>
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className={styles.chartSvg}
              role="img"
              aria-label="GMV, Settled, and Commission trend chart"
              onMouseLeave={() => setHoveredIdx(null)}
            >
              {yTicks.map((t) => {
                const y = padTop + chartH * (1 - t);
                return (
                  <g key={t}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={width - padRight}
                      y2={y}
                      stroke="#E6E6E6"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={padLeft - 8}
                      y={y + 4}
                      textAnchor="end"
                      fill="#686868"
                      fontSize="11"
                      fontFamily="var(--font-mono)"
                    >
                      {formatCompactInrFromPaise(maxVal * t)}
                    </text>
                  </g>
                );
              })}

              {data.length > 1 && (
                <>
                  <path
                    d={toPath(gmvPts)}
                    fill="none"
                    stroke="#E53B17"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={toPath(settledPts)}
                    fill="none"
                    stroke="#10B981"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={toPath(commissionPts)}
                    fill="none"
                    stroke="#0B0D14"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              )}

              {activeIdx !== null && (
                <line
                  x1={gmvPts[activeIdx].x}
                  y1={padTop}
                  x2={gmvPts[activeIdx].x}
                  y2={padTop + chartH}
                  stroke="#CCCCCC"
                  strokeWidth="1"
                />
              )}

              {data.map((entry, idx) => {
                const showLabel = idx === 0 || idx === data.length - 1 || idx % labelStep === 0;
                const isSingleOrActive = data.length === 1 || activeIdx === idx;
                const hitX =
                  data.length === 1
                    ? padLeft
                    : Math.max(padLeft, gmvPts[idx].x - slotWidth / 2);
                const hitW = data.length === 1 ? chartW : slotWidth;

                return (
                  <g
                    key={entry.key}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onFocus={() => setHoveredIdx(idx)}
                    tabIndex={0}
                    aria-label={`${entry.tooltipLabel}: GMV ${formatExactInrFromPaise(entry.gmvPaise)}, Settled ${formatExactInrFromPaise(entry.settledPaise)}, Commission ${formatExactInrFromPaise(entry.commissionPaise)}`}
                  >
                    <rect
                      x={hitX}
                      y={padTop}
                      width={hitW}
                      height={chartH}
                      fill="transparent"
                    >
                      <title>{`${entry.tooltipLabel}\nGMV: ${formatExactInrFromPaise(entry.gmvPaise)}\nSettled: ${formatExactInrFromPaise(entry.settledPaise)}\nCommission: ${formatExactInrFromPaise(entry.commissionPaise)}`}</title>
                    </rect>

                    {isSingleOrActive && (
                      <>
                        <circle cx={gmvPts[idx].x} cy={gmvPts[idx].y} r="4.5" fill="#E53B17" stroke="#FFFFFF" strokeWidth="1.5" />
                        <circle cx={settledPts[idx].x} cy={settledPts[idx].y} r="4.5" fill="#10B981" stroke="#FFFFFF" strokeWidth="1.5" />
                        <circle cx={commissionPts[idx].x} cy={commissionPts[idx].y} r="4.5" fill="#0B0D14" stroke="#FFFFFF" strokeWidth="1.5" />
                      </>
                    )}

                    {showLabel && (
                      <text
                        x={gmvPts[idx].x}
                        y={height - 8}
                        textAnchor={
                          data.length > 1 && idx === 0
                            ? "start"
                            : data.length > 1 && idx === data.length - 1
                              ? "end"
                              : "middle"
                        }
                        fill="#5E5E5E"
                        fontSize="11"
                        fontFamily="var(--font-mono)"
                      >
                        {entry.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}
    </section>
  );
}

interface CommissionCategoryChartProps {
  categories: CategoryCommissionPoint[];
  onViewAllCategories?: () => void;
}

export function CommissionCategoryChart({
  categories,
  onViewAllCategories,
}: CommissionCategoryChartProps) {
  const breakdown = buildCategoryBreakdown(categories);
  const radius = 76;
  const circumference = 2 * Math.PI * radius;

  const segments = breakdown.chartSlices.reduce<
    Array<CategoryChartSlice & { dashLength: number; dashOffset: number }>
  >((acc, slice) => {
    const prevUsed = acc.reduce((sum, item) => sum + item.dashLength, 0);
    const dashLength = (slice.sharePercent / 100) * circumference;
    acc.push({
      ...slice,
      dashLength,
      dashOffset: -prevUsed,
    });
    return acc;
  }, []);

  return (
    <section className={styles.panel} aria-label="Commission by Category">
      <div className={styles.panelHeader}>
        <div>
          <Typography as="h2" variant="cardTitle" className={styles.panelTitle}>
            Commission by Category
          </Typography>
          <Typography as="p" variant="bodySm" className={styles.panelSubtitle}>
            Top {Math.min(5, breakdown.totalCategories)} categories
            {breakdown.totalCategories > 5 ? " + Others" : ""} ({breakdown.totalCategories} total)
          </Typography>
        </div>
      </div>

      {breakdown.totalCategories === 0 ? (
        <div className={styles.emptyState}>
          <Typography as="p" variant="bodySm">
            No category commission data available for this period.
          </Typography>
        </div>
      ) : (
        <>
          <div className={styles.categoryBreakdown}>
            <div className={styles.donutWrap}>
              <svg
                viewBox="0 0 200 200"
                className={styles.donutSvg}
                role="img"
                aria-label="Commission distribution donut chart"
              >
                <circle cx="100" cy="100" r={radius} fill="none" stroke="#F1F1F1" strokeWidth="24" />
                {segments.map((seg) => (
                  <circle
                    key={seg.id}
                    cx="100"
                    cy="100"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="24"
                    strokeDasharray={`${seg.dashLength} ${Math.max(0, circumference - seg.dashLength)}`}
                    strokeDashoffset={seg.dashOffset}
                    transform="rotate(-90 100 100)"
                  >
                    <title>
                      {seg.isOthers
                        ? `Others (${seg.includedCount} categories): ${formatExactInrFromPaise(seg.commissionPaise)} (${seg.sharePercent}%)`
                        : `${seg.label}: ${formatExactInrFromPaise(seg.commissionPaise)} (${seg.sharePercent}%)`}
                    </title>
                  </circle>
                ))}
              </svg>
              <div className={styles.donutCenter}>
                <Typography as="span" variant="cardTitle">
                  {formatCompactInrFromPaise(breakdown.totalCommissionPaise)}
                </Typography>
                <Typography as="span" variant="caption" className={styles.mutedText}>
                  Total
                </Typography>
              </div>
            </div>

            <div className={styles.categoryRows}>
              {breakdown.chartSlices.map((slice) => (
                <div
                  key={slice.id}
                  className={styles.categoryRow}
                  title={
                    slice.isOthers
                      ? `Others · ${slice.includedCount} categories · ${formatExactInrFromPaise(slice.commissionPaise)} (${slice.sharePercent}%)`
                      : `${slice.label} · ${formatExactInrFromPaise(slice.commissionPaise)} (${slice.sharePercent}%)`
                  }
                >
                  <div className={styles.categoryNameWrap}>
                    <span className={styles.legendSwatch} style={{ background: slice.color }} />
                    <Typography as="span" variant="bodySm" className={styles.categoryLabelText}>
                      {slice.label}
                    </Typography>
                  </div>
                  <div className={styles.categoryFigures}>
                    <Typography as="span" variant="numeric">
                      {formatCompactInrFromPaise(slice.commissionPaise)}
                    </Typography>
                    <Typography as="span" variant="mono" className={styles.categoryPercent}>
                      {slice.sharePercent}%
                    </Typography>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {onViewAllCategories && (
            <div className={styles.panelFooter}>
              <button
                type="button"
                className={`type-action-link ${styles.viewAllActionBtn}`}
                onClick={onViewAllCategories}
              >
                <span>View all {breakdown.totalCategories} categories</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

interface TransactionVolumeChartProps {
  data: TransactionVolumePoint[];
  period: "14D" | "30D" | "90D";
  onPeriodChange: (period: "14D" | "30D" | "90D") => void;
}

export function TransactionVolumeChart({
  data,
  period,
  onPeriodChange,
}: TransactionVolumeChartProps) {
  const width = 600;
  const height = 210;
  const padLeft = 56;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 30;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const maxVol = Math.max(...data.map((d) => d.volumePaise), 1) * 1.12;
  const slotW = chartW / Math.max(data.length, 1);
  const barW = Math.min(44, slotW * 0.55);

  return (
    <section className={styles.panel} aria-label="Transaction Volume">
      <div className={styles.panelHeader}>
        <div>
          <Typography as="h2" variant="cardTitle" className={styles.panelTitle}>
            Transaction Volume
          </Typography>
          <Typography as="p" variant="bodySm" className={styles.panelSubtitle}>
            Last {period === "14D" ? "14 days" : period === "30D" ? "30 days" : "90 days"} — all payment types
          </Typography>
        </div>

        <div className={styles.periodToggle} role="group" aria-label="Chart time range">
          {(["14D", "30D", "90D"] as const).map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={period === p}
              className={`${styles.periodBtn} type-mono ${period === p ? styles.periodBtnActive : ""}`.trim()}
              onClick={() => onPeriodChange(p)}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.chartSvgWrap}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className={styles.chartSvg}
          role="img"
          aria-label={`Transaction volume over ${period}`}
        >
          {[0, 0.5, 1].map((t) => {
            const y = padTop + chartH * (1 - t);
            return (
              <g key={t}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#E6E6E6"
                  strokeDasharray="3 3"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="#686868"
                  fontSize="11"
                  fontFamily="var(--font-mono)"
                >
                  {formatCompactInrFromPaise(maxVol * t)}
                </text>
              </g>
            );
          })}

          {data.map((pt, idx) => {
            const barH = Math.max(4, (pt.volumePaise / maxVol) * chartH);
            const x = padLeft + idx * slotW + (slotW - barW) / 2;
            const y = padTop + chartH - barH;
            const isLatest = idx === data.length - 1;
            return (
              <g key={pt.label}>
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={barH}
                  rx="4"
                  fill={isLatest ? "#E53B17" : "#0B0D14"}
                >
                  <title>{`${pt.label}: ${formatCompactInrFromPaise(pt.volumePaise)} (${pt.count} txns)`}</title>
                </rect>
                <text
                  x={x + barW / 2}
                  y={height - 8}
                  textAnchor="middle"
                  fill="#5E5E5E"
                  fontSize="11"
                  fontFamily="var(--font-mono)"
                >
                  {pt.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}
