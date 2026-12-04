import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";

function readFrontendFile(relPath) {
  return fs.readFileSync(path.join(import.meta.dirname, "..", relPath), "utf8");
}

test("Recommendation KPI card binds to npsSummary.npsPercent with —% fallback and leaves Response Rate intact", () => {
  const source = readFrontendFile("components/expert/reviews/ExpertReviews.tsx");

  assert.match(source, /recommendationKpiValue\s*=\s*npsSummary\.npsPercent !== null/);
  assert.ok(source.includes('<div className={styles.kpiValue}>{recommendationKpiValue}</div>'));
  assert.ok(source.includes('<div className={styles.kpiValue}>{REVIEWS_SUMMARY.responseRatePercent}%</div>'));
});

test("Rating Breakdown card removes bottomStatsGrid footer, uses solid #E53B17 bars, and keeps topRowGrid stretch alignment", () => {
  const source = readFrontendFile("components/expert/reviews/ExpertReviews.tsx");
  const css = readFrontendFile("components/expert/reviews/ExpertReviews.module.css");

  assert.equal(source.includes("bottomStatsGrid"), false);
  assert.equal(source.includes("avgReplyTimeHours}h"), false);
  assert.match(css, /\.ratingSummaryCard > div[\s\S]*height:\s*100%/);
  assert.match(css, /\.starBarFill\s*\{[^}]*background:\s*#E53B17;/s);
  assert.doesNotMatch(css, /\.starBarFill\s*\{[^}]*linear-gradient/s);
});

test("Performance Insights removes Session feedback badge, wires 6 category bars + 7th recommendation bar in solid #E53B17 with black labels", () => {
  const source = readFrontendFile("components/expert/reviews/ExpertReviews.tsx");
  const css = readFrontendFile("components/expert/reviews/ExpertReviews.module.css");

  assert.ok(source.includes("data?.categoryInsights"));
  assert.ok(source.includes('hasData ? cat.label : `${cat.label} (not collected)`'));
  assert.ok(source.includes('hasData && cat.ratingLabel ? cat.ratingLabel : "-"'));
  assert.ok(source.includes("How likely are you to recommend this expert?"));
  assert.ok(source.includes("How likely are you to recommend this expert? (not collected)"));
  assert.equal(source.includes("Would you recommend this expert"), false);
  assert.equal(source.includes("Session feedback"), false);
  assert.equal(source.includes("topExpertBadge"), false);
  assert.ok(source.includes("categoryItemFull"));
  assert.match(source, /Math\.max\(0,\s*Math\.min\(100,\s*npsSummary\.npsPercent \?\? 0\)\)/);

  assert.match(css, /\.categoryItemFull[\s\S]*grid-column:\s*1\s*\/\s*-1/);
  assert.match(css, /\.categoryScoreVal\s*\{[^}]*color:\s*var\(--ink\);/s);
  assert.match(css, /\.categoryBarFill\s*\{[^}]*background:\s*#E53B17;/s);
});

test("Rating Trend uses full 1.0 - 5.0 black Y-axis ticks, full-width SVG, aligned gutter padding, and skips empty 0-rating buckets", () => {
  const source = readFrontendFile("components/expert/reviews/ExpertReviews.tsx");
  const css = readFrontendFile("components/expert/reviews/ExpertReviews.module.css");

  assert.ok(source.includes("[5.0, 4.0, 3.0, 2.0, 1.0]"));
  assert.ok(source.includes("const minVal = 0.5;"));
  assert.ok(source.includes("const padLeft = 56;"));
  assert.ok(source.includes("x={padLeft - 10}"));
  assert.ok(source.includes('fill="var(--ink, #111111)"'));
  assert.equal(source.includes('fill="#d97706"'), false);
  assert.ok(source.includes("validPts.length >= 2"));
  assert.match(css, /\.svgElement[\s\S]*width:\s*100%[\s\S]*height:\s*165px[\s\S]*display:\s*block/);
  assert.match(css, /\.chartLabelsRow[\s\S]*padding:\s*10px 14px 0 56px/);
});

test("All-time NPS card removes this month, includes % symbol, and binds live tri-color segmented bar and 3-column breakdown", () => {
  const source = readFrontendFile("components/expert/reviews/ExpertReviews.tsx");

  assert.equal(source.includes("NPS this month"), false);
  assert.ok(source.includes('<h2 className={styles.cardTitle}>NPS</h2>'));
  assert.ok(source.includes('`${npsSummary.npsPercent}%`'));
  assert.ok(source.includes("npsSummary.promotersPercent > 0"));
  assert.ok(source.includes("npsSummary.passivesPercent > 0"));
  assert.ok(source.includes("npsSummary.detractorsPercent > 0"));
  assert.ok(source.includes("Calculated from ${npsSummary.totalResponses} post-session"));
});
