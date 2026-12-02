"use client";

<<<<<<< HEAD
import React, { useState, useEffect } from "react";
import { getExpertReviews, replyToReview, type ExpertReviewResponse } from '@/lib/reviewApi';
import { publicApiBase } from "@/lib/publicApiBase";
=======
import React, { useState, useEffect, useRef } from "react";
import {
  getExpertReviews,
  resolveReviewAvatarUrl,
  type ExpertQualityKey,
  type ExpertQualityOption,
  type ExpertReviewResponse,
  type SessionReview,
} from "@/lib/reviewApi";
>>>>>>> main
import {
  Award,
  CheckCircle2,
  Clock,
  Crown,
  Lock,
  Medal,
  MessageSquare,
  Shield,
  Star,
  Zap,
  TrendingUp,
  ThumbsUp,
  MessageCircle,
<<<<<<< HEAD
  User,
=======
  X,
>>>>>>> main
} from "lucide-react";
import {
  type ReviewItem,
} from "@/lib/expertReviewsStore";
import styles from "./ExpertReviews.module.css";

<<<<<<< HEAD
function resolveAvatarUrl(raw?: string | null): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/uploads/")) {
    return `${publicApiBase()}${trimmed}`;
  }
  return trimmed;
}

function getClientInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  return parts.slice(0, 2).map((p) => p[0]).join("").toUpperCase();
=======
const EXPERT_QUALITY_FIELDS: ReadonlyArray<{ key: ExpertQualityKey; label: string }> = [
  { key: "expertise", label: "Expertise" },
  { key: "communication", label: "Communication" },
  { key: "punctuality", label: "Punctuality" },
  { key: "valueForMoney", label: "Value for Money" },
  { key: "clarityOfGuidance", label: "Clarity of Guidance" },
  { key: "professionalism", label: "Professionalism" },
];

function mapSessionReviewToItem(item: SessionReview): ReviewItem {
  const professionalTitle = (
    item.clientProfessionalTitle ??
    item.seeker?.professionalTitle ??
    ""
  ).trim();
  return {
    id: item.id,
    clientName: item.clientName || item.seeker?.fullName || "Seeker",
    clientRole: professionalTitle,
    clientCompany: "",
    avatar: resolveReviewAvatarUrl(item.clientAvatar ?? item.seeker?.profilePhotoSrc),
    rating: item.rating,
    date: new Date(item.createdAt).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }),
    sessionTitle: item.sessionTitle || "Consultation",
    comment: (item.comment || "").trim(),
    categoryRatings: item.categoryRatings || null,
    recommendationScore: item.recommendationScore ?? null,
    tags: [],
    status: item.reply ? "Replied" : "Needs Reply",
    ...(item.reply
      ? {
          reply: {
            text: item.reply,
            date: new Date(item.repliedAt || item.createdAt).toLocaleDateString("en-IN"),
          },
        }
      : {}),
  };
}

function getRatingTierClass(
  ratingLabel: ExpertQualityOption | null | undefined,
  tierStyles: Record<string, string>,
): string {
  switch (ratingLabel) {
    case "Excellent":
      return tierStyles.tierExcellent;
    case "Good":
      return tierStyles.tierGood;
    case "Average":
      return tierStyles.tierAverage;
    case "Poor":
      return tierStyles.tierPoor;
    default:
      return tierStyles.tierNeutral;
  }
}

function getRecommendationTierClass(
  npsPercent: number | null,
  totalResponses: number,
  tierStyles: Record<string, string>,
): string {
  if (totalResponses === 0 || npsPercent === null) return tierStyles.tierNeutral;
  if (npsPercent >= 70) return tierStyles.tierExcellent;
  if (npsPercent >= 40) return tierStyles.tierGood;
  if (npsPercent >= 0) return tierStyles.tierAverage;
  return tierStyles.tierPoor;
>>>>>>> main
}

export default function ExpertReviews() {
  const [trendView, setTrendView] = useState<"daily" | "weekly" | "monthly">("monthly");
  const [activeTab, setActiveTab] = useState<"all" | "fiveStar">("all");
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
  const [data, setData] = useState<ExpertReviewResponse | null>(null);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('recent');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedReview, setSelectedReview] = useState<ReviewItem | null>(null);
  const handledReviewIdRef = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    getExpertReviews(page, activeTab, sort).then((result) => {
      if (!active) return;
      setData(result);
<<<<<<< HEAD
      setReviews(result.items.map((item) => ({ id: item.id, clientName: item.clientName || 'Seeker', clientRole: '', clientCompany: '', avatar: resolveAvatarUrl(item.clientAvatar), rating: item.rating,
        date: new Date(item.createdAt).toLocaleDateString('en-IN'), sessionTitle: item.sessionTitle || 'Consultation', comment: item.comment, tags: [],
        status: item.reply ? 'Replied' : 'Needs Reply', ...(item.reply ? { reply: { text: item.reply, date: new Date(item.repliedAt || item.createdAt).toLocaleDateString('en-IN') } } : {}),
      })));
=======
      setReviews(result.items.map(mapSessionReviewToItem));
>>>>>>> main
    }).catch((error) => { if (active) setError(error.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, activeTab, sort]);

  useEffect(() => {
    if (typeof window === "undefined" || loading) return;
    const params = new URLSearchParams(window.location.search);
    const reviewId = params.get("reviewId");
    const shouldScroll = window.location.hash === "#client-testimonials" || Boolean(reviewId);

    if (shouldScroll) {
      const el = document.getElementById("client-testimonials");
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    if (!reviewId || handledReviewIdRef.current === reviewId) return;
    handledReviewIdRef.current = reviewId;

    const clearReviewIdParam = () => {
      const nextParams = new URLSearchParams(window.location.search);
      nextParams.delete("reviewId");
      const query = nextParams.toString();
      const nextUrl = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash || ""}`;
      window.history.replaceState(null, "", nextUrl);
    };

    const match = reviews.find((item) => item.id === reviewId);
    if (match) {
      setSelectedReview(match);
      clearReviewIdParam();
      return;
    }

    let active = true;
    getExpertReviews(1, "all", "recent", 100)
      .then((result) => {
        if (!active) return;
        const found = result.items.find((item) => item.id === reviewId);
        if (found) {
          setSelectedReview(mapSessionReviewToItem(found));
        }
        clearReviewIdParam();
      })
      .catch(() => {
        if (active) clearReviewIdParam();
      });

    return () => {
      active = false;
    };
  }, [loading, reviews]);

  useEffect(() => {
    if (!selectedReview) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedReview(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedReview]);

  const npsSummary = data?.npsSummary || {
    totalResponses: 0,
    promotersCount: 0,
    passivesCount: 0,
    detractorsCount: 0,
    promotersPercent: 0,
    passivesPercent: 0,
    detractorsPercent: 0,
    npsPercent: null,
    avgRecommendationScore: null,
  };
  const recommendationKpiValue =
    npsSummary.npsPercent !== null && npsSummary.npsPercent !== undefined
      ? `${npsSummary.npsPercent}%`
      : "—%";
  const REVIEWS_SUMMARY = {
    ...(data?.summary || {
      overallRating: 0,
      totalReviews: 0,
      responseRatePercent: 0,
      avgReplyTimeHours: 0,
      starDistribution: [5, 4, 3, 2, 1].map((stars) => ({ stars, count: 0, percent: 0 })),
    }),
    badgeLabel: "Session feedback",
  };
  const categoryInsights =
    data?.categoryInsights && data.categoryInsights.length > 0
      ? data.categoryInsights
      : EXPERT_QUALITY_FIELDS.map((field) => ({
          key: field.key,
          label: field.label,
          count: 0,
          avgScore: null,
          maxScore: 4,
          ratingLabel: null,
        }));

  const trendPoints = Array.from({ length: trendView === "daily" ? 7 : 6 }, (_, index) => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    if (trendView === "monthly") {
      start.setDate(1);
      start.setMonth(start.getMonth() - (5 - index));
    } else {
      start.setDate(
        start.getDate() -
          ((trendView === "daily" ? 6 : 5) - index) * (trendView === "weekly" ? 7 : 1),
      );
    }
    const end = new Date(start);
    if (trendView === "monthly") end.setMonth(end.getMonth() + 1);
    else end.setDate(end.getDate() + (trendView === "weekly" ? 7 : 1));
    const rows = (data?.trend || []).filter(
      (item) => new Date(item.createdAt) >= start && new Date(item.createdAt) < end,
    );
    return {
      label: start.toLocaleDateString(
        "en-IN",
        trendView === "monthly" ? { month: "short" } : { day: "numeric", month: "short" },
      ),
      rating: rows.length
        ? Number((rows.reduce((sum, item) => sum + item.rating, 0) / rows.length).toFixed(2))
        : null,
    };
  });

  // Calculate SVG Rating Trend chart path with full 1.0 - 5.0 Star Y-Axis
  const minVal = 0.5;
  const maxVal = 5.2;
  const range = maxVal - minVal;

  const svgWidth = 640;
  const svgHeight = 165;
  const padLeft = 56;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 16;
  const chartW = svgWidth - padLeft - padRight;
  const chartH = svgHeight - padTop - padBottom;

  const yTicks = [5.0, 4.0, 3.0, 2.0, 1.0].map((value) => ({
    value,
    label: `${value.toFixed(1)} ★`,
  }));

  const pts = trendPoints.map((pt, i) => {
    const x = padLeft + (i / (trendPoints.length - 1)) * chartW;
    const y = pt.rating !== null ? padTop + chartH - ((pt.rating - minVal) / range) * chartH : null;
    return { x, y, label: pt.label, rating: pt.rating };
  });

  const validPts = pts.filter(
    (p): p is { x: number; y: number; label: string; rating: number } =>
      p.y !== null && p.rating !== null,
  );
  const linePath =
    validPts.length >= 2
      ? validPts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ")
      : "";
  const areaPath =
    validPts.length >= 2
      ? `${linePath} L ${validPts[validPts.length - 1].x} ${svgHeight - padBottom} L ${validPts[0].x} ${svgHeight - padBottom} Z`
      : "";

  // Filter reviews
  const filteredReviews = reviews.filter((rev) => {
    if (activeTab === "fiveStar") return rev.rating === 5.0;
    return true;
  });

  const renderBadgeIcon = (iconType: string) => {
    if (iconType === "star") return <Star size={16} fill="#FFB800" color="#FFB800" />;
    if (iconType === "shield") return <Shield size={16} />;
    if (iconType === "zap") return <Zap size={16} />;
    if (iconType === "medal") return <Medal size={16} />;
    if (iconType === "crown") return <Crown size={16} />;
    return <Lock size={16} />;
  };

  return (
    <div className={styles.page}>
      {error && <p role="alert">{error}</p>}
      {loading && <p role="status">Loading reviews…</p>}
      <div className={`container ${styles.pageInner}`}>
        {/* --------------------------------------------------
            1. HEADER AREA
        -------------------------------------------------- */}
        <div className={styles.headerRow}>
          <div className={styles.headerText}>
            <p className={styles.pageSubtitle}>Client feedback, ratings & performance insights</p>
            <h1 className={styles.pageTitle}>
              Reviews & <span className={styles.accentWord}>REPUTATION</span>
            </h1>
          </div>
        </div>

        {/* --------------------------------------------------
            2. KPI OVERVIEW METRICS ROW
        -------------------------------------------------- */}
        <div className={styles.summaryGrid}>
          <div className={styles.kpiCard}>
            <div className={styles.kpiHeader}>
              <span className={styles.kpiLabel}>Overall Rating</span>
              <span className={styles.kpiIconBox}>
                <Star size={18} fill="currentColor" />
              </span>
            </div>
            <div className={styles.kpiValue}>{REVIEWS_SUMMARY.overallRating}</div>
          </div>

          <div className={styles.kpiCard}>
            <div className={styles.kpiHeader}>
              <span className={styles.kpiLabel}>Total Reviews</span>
              <span className={styles.kpiIconBox}>
                <MessageCircle size={18} />
              </span>
            </div>
            <div className={styles.kpiValue}>{REVIEWS_SUMMARY.totalReviews}</div>
          </div>

          <div className={styles.kpiCard}>
            <div className={styles.kpiHeader}>
              <span className={styles.kpiLabel}>Recommendation</span>
              <span className={styles.kpiIconBox}>
                <ThumbsUp size={18} />
              </span>
            </div>
            <div className={styles.kpiValue}>{recommendationKpiValue}</div>
          </div>

          <div className={styles.kpiCard}>
            <div className={styles.kpiHeader}>
              <span className={styles.kpiLabel}>Response Rate</span>
              <span className={styles.kpiIconBox}>
                <TrendingUp size={18} />
              </span>
            </div>
            <div className={styles.kpiValue}>{REVIEWS_SUMMARY.responseRatePercent}%</div>
          </div>
        </div>

        {/* --------------------------------------------------
            3. TOP ROW: RATING OVERVIEW & PERFORMANCE INSIGHTS
        -------------------------------------------------- */}
        <div className={styles.topRowGrid}>
          {/* Rating Summary Card */}
          <div className={`${styles.card} ${styles.ratingSummaryCard}`}>
            <div>
              <div className={styles.sectionHeader} style={{ marginBottom: 12 }}>
                <span className={styles.sectionDot} />
                <h2 className={styles.sectionTitle}>Rating Breakdown</h2>
              </div>
              <div className={styles.giantRatingRow}>
                <span className={styles.giantRatingNumber}>
                  {REVIEWS_SUMMARY.overallRating}
                </span>
                <div className={styles.ratingStarsMeta}>
                  <div className={styles.starsRow}>
                    {[...Array(5)].map((_, i) => (
                      <Star key={i} size={18} className={styles.starFilled} />
                    ))}
                  </div>
                  <span className={styles.totalReviewsCount}>
                    Based on {REVIEWS_SUMMARY.totalReviews} verified client reviews
                  </span>
                </div>
              </div>

              {/* Star Breakdown Progress Bars */}
              <div className={styles.starBreakdownList}>
                {REVIEWS_SUMMARY.starDistribution.map((item) => (
                  <div key={item.stars} className={styles.starBreakdownRow}>
                    <span className={styles.starLabel}>{item.stars}★</span>
                    <div className={styles.starBarBg}>
                      <div
                        className={styles.starBarFill}
                        style={{ width: `${item.percent}%` }}
                      />
                    </div>
                    <span className={styles.starCount}>{item.count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Performance Insights Card */}
          <div className={styles.card}>
            <div className={styles.cardHeaderRow}>
              <div>
                <div className={styles.sectionHeader} style={{ marginBottom: 4 }}>
                  <span className={styles.sectionDot} />
                  <h2 className={styles.sectionTitle}>Category Feedback</h2>
                </div>
                <h2 className={styles.cardTitle}>Performance Insights</h2>
              </div>
              <span className={styles.topExpertBadge}>
                <Award size={12} /> {REVIEWS_SUMMARY.badgeLabel}
              </span>
            </div>

            <div className={styles.categoryGrid}>
              {categoryInsights.map((cat) => {
                const hasData = cat.count > 0 && cat.avgScore !== null;
                const pct = hasData ? Math.round(((cat.avgScore ?? 0) / cat.maxScore) * 100) : 0;
                const tierClass = hasData
                  ? getRatingTierClass(cat.ratingLabel, styles)
                  : styles.tierNeutral;
                return (
                  <div key={cat.key} className={`${styles.categoryItem} ${tierClass}`}>
                    <div className={styles.categoryTopRow}>
                      <span className={styles.categoryName}>
                        {hasData ? cat.label : `${cat.label} (not collected)`}
                      </span>
                      <span className={styles.categoryScoreVal}>
                        {hasData && cat.ratingLabel ? cat.ratingLabel : "-"}
                      </span>
                    </div>
                    <div className={styles.categoryBarBg}>
                      <div
                        className={styles.categoryBarFill}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}

              {(() => {
                const hasNps = npsSummary.totalResponses > 0 && npsSummary.npsPercent !== null;
                const npsPct = hasNps
                  ? Math.max(0, Math.min(100, npsSummary.npsPercent ?? 0))
                  : 0;
                const npsTierClass = getRecommendationTierClass(
                  npsSummary.npsPercent,
                  npsSummary.totalResponses,
                  styles,
                );
                return (
                  <div className={`${styles.categoryItem} ${styles.categoryItemFull} ${npsTierClass}`}>
                    <div className={styles.categoryTopRow}>
                      <span className={styles.categoryName}>
                        {hasNps
                          ? "Would you recommend this expert"
                          : "Would you recommend this expert (not collected)"}
                      </span>
                      <span className={styles.categoryScoreVal}>
                        {hasNps ? `${npsSummary.npsPercent}%` : "-"}
                      </span>
                    </div>
                    <div className={styles.categoryBarBg}>
                      <div
                        className={styles.categoryBarFill}
                        style={{ width: `${npsPct}%` }}
                      />
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>

        {/* --------------------------------------------------
            4. MIDDLE ROW: RATING TREND & ACHIEVEMENTS
        -------------------------------------------------- */}
        <div className={styles.middleGridRow}>
          {/* Rating Trend Card */}
          <div className={styles.card}>
            <div className={styles.cardHeaderRow}>
              <div>
                <div className={styles.sectionHeader} style={{ marginBottom: 4 }}>
                  <span className={styles.sectionDot} />
                  <h2 className={styles.sectionTitle}>Performance Analytics</h2>
                </div>
                <h2 className={styles.cardTitle}>Rating Trend</h2>
              </div>
              <select
                className={styles.selectDropdown}
                value={trendView}
                onChange={(e) => setTrendView(e.target.value as "daily" | "weekly" | "monthly")}
                aria-label="Select rating trend timeframe"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </div>

            <div className={styles.chartSvgWrap}>
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                preserveAspectRatio="none"
                className={styles.svgElement}
                role="img"
                aria-label="Rating trend chart"
              >
                <defs>
                  <linearGradient id="trendGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--pomegranate, #e53b17)" stopOpacity="0.25" />
                    <stop offset="100%" stopColor="var(--pomegranate, #e53b17)" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {/* Y-Axis Star Rating Gridlines and Labels */}
                {yTicks.map((tick) => {
                  const y = padTop + chartH - ((tick.value - minVal) / range) * chartH;
                  return (
                    <g key={tick.value}>
                      <line
                        x1={padLeft}
                        y1={y}
                        x2={svgWidth - padRight}
                        y2={y}
                        stroke="var(--mercury, #e6e6e6)"
                        strokeDasharray="3 3"
                        strokeWidth="1"
                      />
                      <text
                        x={padLeft - 10}
                        y={y + 3.5}
                        textAnchor="end"
                        fontSize="10"
                        fontFamily="var(--font-mono)"
                        fill="#d97706"
                        fontWeight="700"
                      >
                        {tick.label}
                      </text>
                    </g>
                  );
                })}

                {validPts.length >= 2 && (
                  <>
                    <path d={areaPath} fill="url(#trendGrad)" />
                    <path
                      d={linePath}
                      fill="none"
                      stroke="var(--pomegranate, #e53b17)"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </>
                )}

                {validPts.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.x}
                    cy={p.y}
                    r="4.5"
                    fill="var(--pomegranate, #e53b17)"
                    stroke="var(--white, #ffffff)"
                    strokeWidth="2"
                  >
                    <title>{`${p.label}: ${p.rating.toFixed(1)} ★`}</title>
                  </circle>
                ))}
              </svg>

              <div className={styles.chartLabelsRow}>
                {pts.map((p, i) => (
                  <span key={i} className={styles.chartLabelText}>
                    {p.label}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Net Promoter Score Card (Right Side Beside Graph) */}
          <div className={styles.npsCard}>
            <div>
              <div className={styles.npsHeaderRow}>
                <div>
                  <h2 className={styles.cardTitle}>NPS</h2>
                  <span className={styles.chartSubtitle}>Net Promoter Score</span>
                </div>
              </div>

              <div className={styles.npsScoreBlock}>
                <span className={styles.npsBigNumber}>
                  {npsSummary.totalResponses > 0 && npsSummary.npsPercent !== null
                    ? `${npsSummary.npsPercent}%`
                    : "—%"}
                </span>
                <span className={styles.totalReviewsCount}>
                  {npsSummary.totalResponses > 0
                    ? `Calculated from ${npsSummary.totalResponses} post-session ${
                        npsSummary.totalResponses === 1 ? "survey" : "surveys"
                      }`
                    : "Recommendation surveys have not been collected"}
                </span>
              </div>

              {/* Tri-color Segmented NPS Distribution Bar */}
              <div
                className={styles.npsSegmentedBar}
                role="progressbar"
                aria-label="NPS distribution bar"
              >
                {npsSummary.promotersPercent > 0 && (
                  <div
                    className={styles.npsSegmentPromoters}
                    style={{ width: `${npsSummary.promotersPercent}%` }}
                    title={`Promoters (9-10): ${npsSummary.promotersPercent}%`}
                  />
                )}
                {npsSummary.passivesPercent > 0 && (
                  <div
                    className={styles.npsSegmentPassives}
                    style={{ width: `${npsSummary.passivesPercent}%` }}
                    title={`Passives (7-8): ${npsSummary.passivesPercent}%`}
                  />
                )}
                {npsSummary.detractorsPercent > 0 && (
                  <div
                    className={styles.npsSegmentDetractors}
                    style={{ width: `${npsSummary.detractorsPercent}%` }}
                    title={`Detractors (0-6): ${npsSummary.detractorsPercent}%`}
                  />
                )}
              </div>
            </div>

            {/* 3-Column Breakdown: Promoters, Passives, Detractors */}
            <div className={styles.npsBreakdownGrid}>
              <div className={styles.npsBreakdownItem}>
                <span className={styles.npsBreakdownDotLabel}>
                  <span className={styles.npsDotPromoter} /> Promoters (9-10)
                </span>
                <span className={styles.npsBreakdownVal}>
                  {npsSummary.promotersPercent}%
                </span>
                <span className={styles.npsBreakdownCount}>
                  {npsSummary.promotersCount} {npsSummary.promotersCount === 1 ? "client" : "clients"}
                </span>
              </div>

              <div className={styles.npsBreakdownItem}>
                <span className={styles.npsBreakdownDotLabel}>
                  <span className={styles.npsDotPassive} /> Passives (7-8)
                </span>
                <span className={styles.npsBreakdownVal}>
                  {npsSummary.passivesPercent}%
                </span>
                <span className={styles.npsBreakdownCount}>
                  {npsSummary.passivesCount} {npsSummary.passivesCount === 1 ? "client" : "clients"}
                </span>
              </div>

              <div className={styles.npsBreakdownItem}>
                <span className={styles.npsBreakdownDotLabel}>
                  <span className={styles.npsDotDetractor} /> Detractors (0-6)
                </span>
                <span className={styles.npsBreakdownVal}>
                  {npsSummary.detractorsPercent}%
                </span>
                <span className={styles.npsBreakdownCount}>
                  {npsSummary.detractorsCount} {npsSummary.detractorsCount === 1 ? "client" : "clients"}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* --------------------------------------------------
            6. BOTTOM SECTION: CLIENT REVIEWS FEED
        -------------------------------------------------- */}
        <div id="client-testimonials" className={styles.reviewsCard}>
          <div className={styles.sectionHeader}>
            <span className={styles.sectionDot} />
            <h2 className={styles.sectionTitle}>Client Testimonials</h2>
          </div>

          <div className={styles.filterTabsRow}>
            <div className={styles.tabsGroup}>
              <button
                type="button"
                onClick={() => { setPage(1); setActiveTab("all"); }}
                className={`${styles.tabBtn} ${
                  activeTab === "all" ? styles.tabBtnActive : ""
                }`}
              >
                All Reviews <span className={styles.tabBadge}>({data?.summary.totalReviews || 0})</span>
              </button>
              <button
                type="button"
                onClick={() => { setPage(1); setActiveTab("fiveStar"); }}
                className={`${styles.tabBtn} ${
                  activeTab === "fiveStar" ? styles.tabBtnActive : ""
                }`}
              >
                5 Stars
              </button>
            </div>

            <select
              className={styles.selectDropdown}
              value={sort}
              onChange={(event) => { setSort(event.target.value); setPage(1); }}
              aria-label="Sort client testimonials"
            >
              <option value="recent">Most Recent</option>
              <option value="highest">Highest Rated</option>
              <option value="lowest">Lowest Rated</option>
            </select>
          </div>

          {/* Reviews List */}
          <div className={styles.reviewsList}>
            {!loading && !filteredReviews.length && (
              <p className={styles.emptyReviewsText}>No reviews found.</p>
            )}
            {(data?.pagination.pages || 1) > 1 && (
              <div className={styles.paginationBar}>
                <button
                  type="button"
                  className={styles.paginationBtn}
                  disabled={loading || page <= 1}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Previous
                </button>
                <span className={styles.paginationInfo}>
                  Page {page} of {Math.max(1, data?.pagination.pages || 1)}
                </span>
                <button
                  type="button"
                  className={styles.paginationBtn}
                  disabled={loading || page >= (data?.pagination.pages || 1)}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next
                </button>
              </div>
            )}
            {filteredReviews.map((rev) => (
              <div
                key={rev.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedReview(rev)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelectedReview(rev);
                  }
                }}
                className={`${styles.reviewItemCard} ${styles.reviewItemCardInteractive}`}
              >
                <div className={styles.reviewHeader}>
                  <div className={styles.reviewClientLeft}>
                    <div className={styles.avatarWrapper}>
                      {rev.avatar && !failedAvatars[rev.id] ? (
                        <img
                          src={rev.avatar}
                          alt={rev.clientName}
                          className={styles.reviewAvatar}
                          onError={() =>
                            setFailedAvatars((prev) => ({ ...prev, [rev.id]: true }))
                          }
                        />
                      ) : (
                        <span className={styles.avatarFallback} aria-hidden="true">
                          {getClientInitials(rev.clientName) || <User size={18} />}
                        </span>
                      )}
                    </div>
                    <div className={styles.reviewClientMeta}>
                      <div className={styles.reviewClientNameRow}>
                        <span className={styles.reviewClientName}>{rev.clientName}</span>
                        {rev.status === "Replied" ? (
                          <span className={styles.badgeReplied}>
                            <CheckCircle2 size={10} /> Replied
                          </span>
                        ) : (
                          <span className={styles.badgeNeedsReply}>
                            <Clock size={10} /> Needs Reply
                          </span>
                        )}
                      </div>
                      <span className={styles.reviewClientRole}>
                        {rev.clientRole ? `${rev.clientRole} · ` : ""}
                        {rev.sessionTitle} · {rev.date}
                      </span>
                    </div>
                  </div>

                  <div className={styles.reviewRatingRight}>
                    <div className={styles.starsRow}>
                      {[...Array(Math.floor(rev.rating))].map((_, i) => (
                        <Star key={i} size={14} className={styles.starFilled} />
                      ))}
                    </div>
                    <span>{rev.rating.toFixed(1)}</span>
                  </div>
                </div>

                {rev.comment ? (
                  <p className={styles.reviewCommentText}>&ldquo;{rev.comment}&rdquo;</p>
                ) : (
                  <p className={styles.reviewCommentEmpty}>No Feedback Provided</p>
                )}

                {rev.tags.length > 0 && (
                  <div className={styles.reviewKeywordsRow}>
                    {rev.tags.map((tag) => (
                      <span key={tag} className={styles.keywordChip}>
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                {/* Expert Reply Display */}
                {rev.reply && (
                  <div className={styles.expertReplyBox}>
                    <div className={styles.replyHeaderRow}>
                      <span className={styles.replyAuthor}>Your Response</span>
                      <span className={styles.replyDate}>{rev.reply.date}</span>
                    </div>
                    <p className={styles.replyText}>&ldquo;{rev.reply.text}&rdquo;</p>
                  </div>
                )}

                {/* Visual No-Op Reply Trigger Button */}
                {!rev.reply && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                    }}
                    className={styles.triggerReplyBtn}
                  >
                    <MessageSquare size={14} /> Write a Response
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {selectedReview && (
        <div
          className={styles.feedbackModalOverlay}
          onClick={() => setSelectedReview(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`Feedback details from ${selectedReview.clientName}`}
        >
          <div
            className={styles.feedbackModalCard}
            onClick={(event) => event.stopPropagation()}
          >
            <div className={styles.feedbackModalHeader}>
              <span className={styles.feedbackModalHeaderTitle}>
                Client Feedback Details
              </span>
              <button
                type="button"
                onClick={() => setSelectedReview(null)}
                className={styles.feedbackModalCloseBtn}
                aria-label="Close feedback details"
              >
                <X size={18} />
              </button>
            </div>

            <div className={styles.feedbackModalBody}>
              <div className={styles.feedbackModalClientRow}>
                <div className={styles.avatarWrapper}>
                  <img
                    src={selectedReview.avatar}
                    alt={selectedReview.clientName}
                    className={styles.reviewAvatar}
                  />
                </div>
                <div className={styles.reviewClientMeta}>
                  <span className={styles.reviewClientName}>{selectedReview.clientName}</span>
                  {selectedReview.clientRole ? (
                    <span className={styles.reviewClientRole}>{selectedReview.clientRole}</span>
                  ) : null}
                  <span className={styles.reviewClientRole}>
                    {selectedReview.sessionTitle} · {selectedReview.date}
                  </span>
                </div>
              </div>

              <div className={styles.feedbackModalSection}>
                <span className={styles.feedbackModalLabel}>Overall Star Rating</span>
                <div className={styles.feedbackModalStarsRow}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star
                      key={star}
                      size={18}
                      fill={star <= selectedReview.rating ? "#FFB800" : "transparent"}
                      stroke={star <= selectedReview.rating ? "#FFB800" : "#9E9E9E"}
                    />
                  ))}
                  <span className={styles.feedbackModalScoreBadge}>
                    {selectedReview.rating.toFixed(1)} / 5
                  </span>
                </div>
              </div>

              <div className={styles.feedbackModalSection}>
                <span className={styles.feedbackModalLabel}>Written Review</span>
                {selectedReview.comment ? (
                  <p className={styles.feedbackModalComment}>
                    &ldquo;{selectedReview.comment}&rdquo;
                  </p>
                ) : (
                  <p className={styles.reviewCommentEmpty}>No Feedback Provided</p>
                )}
              </div>

              <div className={styles.feedbackModalSection}>
                <span className={styles.feedbackModalLabel}>Feedback on Expert Quality</span>
                <div className={styles.feedbackQualityGrid}>
                  {EXPERT_QUALITY_FIELDS.map((field) => {
                    const value = selectedReview.categoryRatings?.[field.key] || null;
                    return (
                      <div key={field.key} className={styles.feedbackQualityRow}>
                        <span className={styles.feedbackQualityName}>{field.label}</span>
                        <span
                          className={
                            value
                              ? styles.feedbackQualityValuePill
                              : styles.feedbackQualityValueEmpty
                          }
                        >
                          {value || "Not provided"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className={styles.feedbackModalSection}>
                <span className={styles.feedbackModalLabel}>
                  Would you recommend this expert
                </span>
                <div className={styles.feedbackRecommendRow}>
                  <span
                    className={
                      selectedReview.recommendationScore !== null &&
                      selectedReview.recommendationScore !== undefined
                        ? styles.feedbackQualityValuePill
                        : styles.feedbackQualityValueEmpty
                    }
                  >
                    {selectedReview.recommendationScore !== null &&
                    selectedReview.recommendationScore !== undefined
                      ? `${selectedReview.recommendationScore} / 10`
                      : "Not provided"}
                  </span>
                </div>
              </div>
            </div>

            <div className={styles.feedbackModalFooter} aria-hidden="true" />
          </div>
        </div>
      )}
    </div>
  );
}
