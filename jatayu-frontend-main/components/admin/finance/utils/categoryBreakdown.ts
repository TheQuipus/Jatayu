import type { CategoryCommissionPoint } from "../types/finance";

export const TOP_CATEGORY_COLORS = [
  "#E53B17", // Pomegranate
  "#0B0D14", // Midnight Ink
  "#E9681E", // Tango Ember
  "#10B981", // Emerald Green
  "#F59E0B", // Amber Gold
] as const;

export const OTHERS_CATEGORY_COLOR = "#9E9E9E"; // Silver Chalice neutral grey
export const REMAINING_BAR_COLOR = "#686868"; // Dove Gray neutral bar

export interface RankedCategoryItem {
  rank: number;
  category: string;
  commissionPaise: number;
  sharePercent: number;
  color: string;
  isTopFive: boolean;
}

export interface CategoryChartSlice {
  id: string;
  label: string;
  commissionPaise: number;
  sharePercent: number;
  color: string;
  isOthers: boolean;
  includedCount: number;
}

export interface CategoryBreakdownSummary {
  totalCategories: number;
  totalCommissionPaise: number;
  chartSlices: CategoryChartSlice[];
  allRanked: RankedCategoryItem[];
}

function calcSharePercent(partPaise: number, totalPaise: number): number {
  if (totalPaise <= 0 || partPaise <= 0) return 0;
  return Number(((partPaise / totalPaise) * 100).toFixed(1));
}

/**
 * Derives both the Top-5 + Others chart slices and the full ranked category list
 * from a single category commission dataset without mutating the source array.
 */
export function buildCategoryBreakdown(
  categories: readonly CategoryCommissionPoint[],
): CategoryBreakdownSummary {
  if (!categories.length) {
    return {
      totalCategories: 0,
      totalCommissionPaise: 0,
      chartSlices: [],
      allRanked: [],
    };
  }

  const sorted = [...categories].sort((a, b) => b.commissionPaise - a.commissionPaise);
  const totalCommissionPaise = sorted.reduce(
    (sum, item) => sum + Math.max(0, Math.round(item.commissionPaise)),
    0,
  );

  const allRanked: RankedCategoryItem[] = sorted.map((item, idx) => {
    const isTopFive = idx < 5;
    const safePaise = Math.max(0, Math.round(item.commissionPaise));
    return {
      rank: idx + 1,
      category: item.category,
      commissionPaise: safePaise,
      sharePercent: calcSharePercent(safePaise, totalCommissionPaise),
      color: isTopFive
        ? (item.color || TOP_CATEGORY_COLORS[idx] || TOP_CATEGORY_COLORS[0])
        : REMAINING_BAR_COLOR,
      isTopFive,
    };
  });

  const topFive = allRanked.slice(0, 5);
  const remaining = allRanked.slice(5);

  const chartSlices: CategoryChartSlice[] = topFive.map((item) => ({
    id: item.category,
    label: item.category,
    commissionPaise: item.commissionPaise,
    sharePercent: item.sharePercent,
    color: item.color,
    isOthers: false,
    includedCount: 1,
  }));

  if (remaining.length > 0) {
    const othersPaise = remaining.reduce((sum, item) => sum + item.commissionPaise, 0);
    chartSlices.push({
      id: "__others__",
      label: `Others (${remaining.length} ${remaining.length === 1 ? "category" : "categories"})`,
      commissionPaise: othersPaise,
      sharePercent: calcSharePercent(othersPaise, totalCommissionPaise),
      color: OTHERS_CATEGORY_COLOR,
      isOthers: true,
      includedCount: remaining.length,
    });
  }

  return {
    totalCategories: allRanked.length,
    totalCommissionPaise,
    chartSlices,
    allRanked,
  };
}
