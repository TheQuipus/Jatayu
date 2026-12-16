import { formatDateRangeLabel, type DateRangeValue } from "@/components/ui/DateRangeCalendar";
import {
  COMMISSION_BY_CATEGORY,
  DAILY_FINANCE_SERIES,
  OVERVIEW_SUMMARY_KPIS,
  PAYOUT_BATCHES,
  REFUND_CASES,
} from "../data/mockFinanceData";
import type { CategoryCommissionPoint, DailyFinanceRecord } from "../types/finance";

export const DEFAULT_OVERVIEW_RANGE: DateRangeValue = {
  start: "2025-06-01",
  end: "2025-06-30",
};

const MONTH_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

export type TrendGranularity = "Daily" | "Weekly" | "Monthly";

export interface TrendChartPoint {
  key: string;
  label: string;
  tooltipLabel: string;
  gmvPaise: number;
  commissionPaise: number;
  settledPaise: number;
}

function inclusiveDaysBetween(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split("-").map(Number);
  const [ey, em, ed] = endIso.split("-").map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.max(1, Math.round((endUtc - startUtc) / 86_400_000) + 1);
}

function formatShortDayMonth(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  return `${String(d).padStart(2, "0")} ${MONTH_SHORT[m - 1]}`;
}

export function isIsoWithinRange(isoDate: string, range: DateRangeValue): boolean {
  return isoDate >= range.start && isoDate <= range.end;
}

function aggregateDaysToTrend(
  records: DailyFinanceRecord[],
  daysInRange: number,
): { granularity: TrendGranularity; points: TrendChartPoint[] } {
  if (!records.length) {
    const granularity: TrendGranularity =
      daysInRange <= 31 ? "Daily" : daysInRange <= 90 ? "Weekly" : "Monthly";
    return { granularity, points: [] };
  }

  if (daysInRange <= 31) {
    return {
      granularity: "Daily",
      points: records.map((rec) => {
        const short = formatShortDayMonth(rec.dateIso);
        return {
          key: rec.dateIso,
          label: short,
          tooltipLabel: `${short} ${rec.dateIso.slice(0, 4)}`,
          gmvPaise: rec.gmvPaise,
          commissionPaise: rec.commissionPaise,
          settledPaise: rec.settledPaise,
        };
      }),
    };
  }

  if (daysInRange <= 90) {
    const buckets: TrendChartPoint[] = [];
    for (let i = 0; i < records.length; i += 7) {
      const slice = records.slice(i, i + 7);
      const first = slice[0];
      const last = slice[slice.length - 1];
      const shortStart = formatShortDayMonth(first.dateIso);
      const shortEnd = formatShortDayMonth(last.dateIso);
      buckets.push({
        key: `${first.dateIso}_${last.dateIso}`,
        label: shortStart,
        tooltipLabel: first.dateIso === last.dateIso ? shortStart : `${shortStart} – ${shortEnd}`,
        gmvPaise: slice.reduce((sum, r) => sum + r.gmvPaise, 0),
        commissionPaise: slice.reduce((sum, r) => sum + r.commissionPaise, 0),
        settledPaise: slice.reduce((sum, r) => sum + r.settledPaise, 0),
      });
    }
    return { granularity: "Weekly", points: buckets };
  }

  const monthMap = new Map<string, DailyFinanceRecord[]>();
  for (const rec of records) {
    const ym = rec.dateIso.slice(0, 7);
    const list = monthMap.get(ym);
    if (list) list.push(rec);
    else monthMap.set(ym, [rec]);
  }

  const points: TrendChartPoint[] = [];
  for (const [ym, slice] of monthMap.entries()) {
    const [y, m] = ym.split("-").map(Number);
    const monthName = MONTH_SHORT[(m || 1) - 1];
    points.push({
      key: ym,
      label: monthName,
      tooltipLabel: `${monthName} ${y}`,
      gmvPaise: slice.reduce((sum, r) => sum + r.gmvPaise, 0),
      commissionPaise: slice.reduce((sum, r) => sum + r.commissionPaise, 0),
      settledPaise: slice.reduce((sum, r) => sum + r.settledPaise, 0),
    });
  }

  return { granularity: "Monthly", points };
}

export interface OverviewRangeSnapshot {
  totalGmvPaise: number;
  commissionPaise: number;
  settledPaise: number;
  pendingPaise: number;
  refundsPaise: number;
  inEscrowPaise: number; // Point-in-time reserve balance
  pendingPayoutCount: number;
  pendingPayoutAmountPaise: number;
  openRefundCount: number;
  granularity: TrendGranularity;
  trendSubtitle: string;
  trendPoints: TrendChartPoint[];
  categories: CategoryCommissionPoint[];
}

/**
 * Computes date-scoped overview KPIs, dynamically aggregated trend points, and
 * category commission breakdowns from the centralized daily series.
 */
export function computeOverviewSnapshotForRange(range: DateRangeValue): OverviewRangeSnapshot {
  const days = inclusiveDaysBetween(range.start, range.end);
  const matchingDays = DAILY_FINANCE_SERIES.filter((rec) => isIsoWithinRange(rec.dateIso, range));

  const totalGmvPaise = matchingDays.reduce((sum, r) => sum + r.gmvPaise, 0);
  const commissionPaise = matchingDays.reduce((sum, r) => sum + r.commissionPaise, 0);
  const settledPaise = matchingDays.reduce((sum, r) => sum + r.settledPaise, 0);

  const commissionScale =
    OVERVIEW_SUMMARY_KPIS.commissionPaise > 0
      ? commissionPaise / OVERVIEW_SUMMARY_KPIS.commissionPaise
      : 0;
  const gmvScale =
    OVERVIEW_SUMMARY_KPIS.totalGmvPaise > 0
      ? totalGmvPaise / OVERVIEW_SUMMARY_KPIS.totalGmvPaise
      : 0;

  const { granularity, points } = aggregateDaysToTrend(matchingDays, days);
  const rangeLabel = formatDateRangeLabel(range);

  const pendingPayoutBatches = PAYOUT_BATCHES.filter((batch) => batch.status === "pending");
  const pendingPayoutCount = pendingPayoutBatches.length;
  const pendingPayoutAmountPaise = pendingPayoutBatches.reduce(
    (sum, batch) => sum + Number(batch.totalAmountPaise || 0),
    0,
  );
  const openRefundCount = REFUND_CASES.filter(
    (c) => (c.status === "pending" || c.status === "escalated") && isIsoWithinRange(c.requestedDateIso, range),
  ).length;

  const categories =
    commissionPaise === 0
      ? []
      : COMMISSION_BY_CATEGORY.map((cat) => ({
          ...cat,
          commissionPaise: Math.round(cat.commissionPaise * commissionScale),
        }));

  return {
    totalGmvPaise,
    commissionPaise,
    settledPaise,
    pendingPaise: Math.round(OVERVIEW_SUMMARY_KPIS.pendingPaise * gmvScale),
    refundsPaise: Math.round(OVERVIEW_SUMMARY_KPIS.refundsPaise * gmvScale),
    inEscrowPaise: OVERVIEW_SUMMARY_KPIS.inEscrowPaise,
    pendingPayoutCount,
    pendingPayoutAmountPaise,
    openRefundCount,
    granularity,
    trendSubtitle: `${granularity} breakdown — ${rangeLabel}`,
    trendPoints: points,
    categories,
  };
}
