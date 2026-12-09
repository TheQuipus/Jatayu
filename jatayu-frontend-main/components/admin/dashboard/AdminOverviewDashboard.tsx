"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  IndianRupee,
  RefreshCw,
  Scale,
  Star,
  UserPlus,
  Users,
  Wallet,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import PrimaryButton from "@/components/ui/PrimaryButton";
import ChamferCardBorder from "@/components/ui/ChamferCardBorder";
import problemStyles from "@/components/homepage/Problem.module.css";
import { useExpertApplications } from "@/hooks/useExpertApplications";
import {
  getAdminDashboardOverview,
  getAdminMe,
  type AdminAuthUser,
  type AdminDashboardGmvPoint,
  type AdminDashboardOverviewResponse,
  type AdminDashboardSessionSlice,
} from "@/lib/api";
import { getFirstReviewAppId } from "@/lib/adminNavigation";
import {
  ADMIN_PROFILE,
  ADMIN_SESSIONS_HREF,
  ADMIN_SUPPORT_HREF,
  ADMIN_USERS_EXPERTS_HREF,
  SESSION_TYPE_COLORS,
  formatCompactCount,
  formatCompactInrFromPaise,
  formatRelativeTime,
  type AdminMetric,
} from "@/lib/adminDashboard";
import styles from "./AdminOverviewDashboard.module.css";

const TAG_CLASS: Record<NonNullable<AdminMetric["tagVariant"]>, string> = {
  urgent: styles.tagUrgent,
  high: styles.tagHigh,
  review: styles.tagReview,
  auto: styles.tagAuto,
  hold: styles.tagHold,
};

const PRIMARY_ICONS = {
  gmv: IndianRupee,
  users: Users,
  experts: Star,
  approvals: Clock,
} as const;

const SECONDARY_ICONS = {
  sla: Zap,
  disputes: Scale,
  refunds: RefreshCw,
  payouts: Wallet,
} as const;

const ACTIVITY_ICONS = {
  check: CheckCircle2,
  alert: AlertTriangle,
  user: UserPlus,
  refund: RefreshCw,
} as const;

const ACTIVITY_ICON_CLASS = {
  check: styles.activityIconCheck,
  alert: styles.activityIconAlert,
  user: styles.activityIconUser,
  refund: styles.activityIconRefund,
} as const;

function DashboardKpiCard({
  metric,
  icon: Icon,
  size = "primary",
}: {
  metric: AdminMetric;
  icon: LucideIcon;
  size?: "primary" | "secondary";
}) {
  const badge = metric.delta ? (
    <span
      className={`${styles.statDelta} ${
        metric.deltaType === "alert" ? styles.statDeltaAlert : styles.statDeltaPositive
      }`}
    >
      {metric.delta}
    </span>
  ) : metric.tag ? (
    <span className={`${styles.metricTag} ${TAG_CLASS[metric.tagVariant!]}`}>{metric.tag}</span>
  ) : null;

  const content = (
    <article className={styles.statCard}>
      <ChamferCardBorder variant="trust" />
      <div className={styles.kpiHeader}>
        <span className={styles.kpiLabelTop}>{metric.label}</span>
        <span className={styles.kpiIconWrap}>
          <Icon size={15} aria-hidden="true" />
        </span>
      </div>
      <div className={styles.kpiBottom}>
        <p className={styles.kpiMetricValue}>{metric.value}</p>
        {badge}
      </div>
    </article>
  );

  if (metric.href) {
    return (
      <Link href={metric.href} className={styles.kpiCardLink}>
        {content}
      </Link>
    );
  }

  return content;
}

function GmvChart({
  trend,
  range,
}: {
  trend: AdminDashboardGmvPoint[];
  range: "14D" | "30D" | "90D";
}) {
  if (!trend.length) {
    return <p className={styles.emptyState}>No GMV transactions recorded for this period.</p>;
  }

  const amounts = trend.map((d) => d.amountPaise / 100);
  const rawMax = Math.max(...amounts, 0);
  const min = rawMax === 0 ? 0 : Math.min(...amounts) * 0.9;
  const max = rawMax === 0 ? 100 : rawMax * 1.05;
  const rangeVal = max - min || 1;
  const width = 560;
  const height = 160;
  const padX = 12;
  const padY = 16;
  const chartW = width - padX * 2;
  const chartH = height - padY * 2;

  const points = trend.map((entry, index) => {
    const x =
      trend.length === 1
        ? padX + chartW / 2
        : padX + (index / (trend.length - 1)) * chartW;
    const rupees = entry.amountPaise / 100;
    const y = padY + chartH - ((rupees - min) / rangeVal) * chartH;
    return { x, y, entry };
  });

  const linePath = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
  const areaPath =
    points.length > 1
      ? `${linePath} L ${points[points.length - 1].x} ${height - padY} L ${points[0].x} ${height - padY} Z`
      : "";

  const stride = range === "90D" ? 15 : range === "30D" ? 5 : 2;

  return (
    <div className={styles.chartWrap}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={styles.chartSvg}
        role="img"
        aria-label={`GMV trend over last ${range}`}
      >
        <defs>
          <linearGradient id="gmvGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--pomegranate)" stopOpacity="0.25" />
            <stop offset="100%" stopColor="var(--pomegranate)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((ratio) => (
          <line
            key={ratio}
            x1={padX}
            y1={padY + chartH * (1 - ratio)}
            x2={width - padX}
            y2={padY + chartH * (1 - ratio)}
            stroke="var(--mercury)"
            strokeWidth="1"
          />
        ))}
        {areaPath ? <path d={areaPath} fill="url(#gmvGradient)" /> : null}
        {points.length > 1 ? (
          <path
            d={linePath}
            fill="none"
            stroke="var(--pomegranate)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {points.map((p) => (
          <circle key={p.entry.date} cx={p.x} cy={p.y} r="3.5" fill="var(--pomegranate)">
            <title>
              {`${p.entry.label}: ${formatCompactInrFromPaise(p.entry.amountPaise)}`}
            </title>
          </circle>
        ))}
      </svg>
      <div className={styles.chartLabels}>
        {trend
          .filter((_, i) => i % stride === 0 || i === trend.length - 1)
          .map((entry) => (
            <span key={entry.date} className={styles.chartLabel}>
              {entry.label}
            </span>
          ))}
      </div>
    </div>
  );
}

function SessionsDonut({ slices }: { slices: AdminDashboardSessionSlice[] }) {
  const totalCount = slices.reduce((sum, s) => sum + s.count, 0);
  const cx = 70;
  const cy = 70;
  const outerR = 60;
  const innerR = 38;
  const midR = (outerR + innerR) / 2;
  const ringWidth = outerR - innerR;

  if (totalCount === 0 || slices.length === 0) {
    return (
      <div className={styles.donutWrap}>
        <svg viewBox="0 0 140 140" className={styles.donutSvg} role="img" aria-label="No sessions yet">
          <circle
            cx={cx}
            cy={cy}
            r={midR}
            fill="none"
            stroke="var(--mercury)"
            strokeWidth={ringWidth}
          />
          <text
            x={cx}
            y={cy - 4}
            textAnchor="middle"
            fontFamily="var(--font-display)"
            fontSize="18"
            fontWeight="700"
            fill="var(--ink)"
          >
            0
          </text>
          <text
            x={cx}
            y={cy + 12}
            textAnchor="middle"
            fontFamily="var(--font-mono)"
            fontSize="9"
            fill="var(--dove-gray)"
          >
            SESSIONS
          </text>
        </svg>
        <p className={styles.emptyState}>No booked sessions recorded yet.</p>
      </div>
    );
  }

  let startAngle = -Math.PI / 2;
  const coloredSlices = slices.map((slice, idx) => {
    const color =
      SESSION_TYPE_COLORS[slice.type] ||
      ["var(--tango)", "var(--pomegranate)", "#3B82F6", "var(--green)"][idx % 4];
    const angle = (slice.count / totalCount) * Math.PI * 2;
    const endAngle = startAngle + angle;
    const x1 = cx + outerR * Math.cos(startAngle);
    const y1 = cy + outerR * Math.sin(startAngle);
    const x2 = cx + outerR * Math.cos(endAngle);
    const y2 = cy + outerR * Math.sin(endAngle);
    const ix1 = cx + innerR * Math.cos(endAngle);
    const iy1 = cy + innerR * Math.sin(endAngle);
    const ix2 = cx + innerR * Math.cos(startAngle);
    const iy2 = cy + innerR * Math.sin(startAngle);
    const largeArc = angle > Math.PI ? 1 : 0;
    const path = [
      `M ${x1} ${y1}`,
      `A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2} ${y2}`,
      `L ${ix1} ${iy1}`,
      `A ${innerR} ${innerR} 0 ${largeArc} 0 ${ix2} ${iy2}`,
      "Z",
    ].join(" ");
    startAngle = endAngle;
    return { ...slice, color, path };
  });

  return (
    <div className={styles.donutWrap}>
      <svg viewBox="0 0 140 140" className={styles.donutSvg} role="img" aria-label="Sessions by type">
        {coloredSlices.length === 1 ? (
          <circle
            cx={cx}
            cy={cy}
            r={midR}
            fill="none"
            stroke={coloredSlices[0].color}
            strokeWidth={ringWidth}
          />
        ) : (
          coloredSlices.map((slice) => (
            <path key={slice.type} d={slice.path} fill={slice.color} />
          ))
        )}
        <text
          x={cx}
          y={cy - 4}
          textAnchor="middle"
          fontFamily="var(--font-display)"
          fontSize="18"
          fontWeight="700"
          fill="var(--ink)"
        >
          {formatCompactCount(totalCount)}
        </text>
        <text
          x={cx}
          y={cy + 12}
          textAnchor="middle"
          fontFamily="var(--font-mono)"
          fontSize="9"
          fill="var(--dove-gray)"
        >
          TOTAL
        </text>
      </svg>
      <div className={styles.legend}>
        {coloredSlices.map((slice) => (
          <div key={slice.type} className={styles.legendItem}>
            <span className={styles.legendDot} style={{ background: slice.color }} />
            {slice.label}
            <span className={styles.legendValue}>{slice.percent}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function AdminOverviewDashboard() {
  const [chartRange, setChartRange] = useState<"14D" | "30D" | "90D">("14D");
  const [adminUser, setAdminUser] = useState<AdminAuthUser | null>(null);
  const [overview, setOverview] = useState<AdminDashboardOverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const { ready, pendingCount, statusCounts, breachedApplications, applications } =
    useExpertApplications();

  const fetchOverview = useCallback(
    async (range: "14D" | "30D" | "90D", passive = false) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++requestSeqRef.current;

      if (!overview) setOverviewLoading(true);
      setOverviewError(null);

      try {
        const data = await getAdminDashboardOverview(range, {
          signal: controller.signal,
          passive,
        });
        if (seq === requestSeqRef.current) {
          setOverview(data);
        }
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
        if (seq === requestSeqRef.current) {
          setOverviewError(
            err instanceof Error ? err.message : "Unable to load dashboard metrics.",
          );
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setOverviewLoading(false);
        }
      }
    },
    [overview],
  );

  useEffect(() => {
    let active = true;
    getAdminMe()
      .then((user) => {
        if (active) setAdminUser(user);
      })
      .catch(() => {
        if (active) setAdminUser(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    void fetchOverview(chartRange, false);
    return () => {
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartRange]);

  useEffect(() => {
    const handleFocus = () => {
      void fetchOverview(chartRange, true);
    };
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [chartRange, fetchOverview]);

  const overdueCount =
    overview?.applications.overdue ??
    statusCounts?.overdue ??
    breachedApplications?.length ??
    0;

  const livePendingCount = overview?.applications.pending ?? pendingCount;

  const reviewHref = useMemo(() => {
    const appId = getFirstReviewAppId(applications);
    return appId ? `/admin/review/${appId}` : "/admin/applications";
  }, [applications]);

  const primaryMetrics = useMemo<AdminMetric[]>(() => {
    const gmvDelta = overview?.gmv.deltaPercent;
    const gmvDeltaLabel =
      gmvDelta === null || gmvDelta === undefined
        ? undefined
        : `${gmvDelta >= 0 ? "+" : ""}${gmvDelta}%`;
    const approvalRate = overview?.experts.approvalRatePercent;

    return [
      {
        id: "gmv",
        label: "GMV This Month",
        value: overview ? formatCompactInrFromPaise(overview.gmv.currentMonthPaise) : "—",
        delta: gmvDeltaLabel,
        deltaType: gmvDelta !== null && gmvDelta !== undefined && gmvDelta < 0 ? "alert" : "positive",
        footer: overview
          ? `vs ${formatCompactInrFromPaise(overview.gmv.previousMonthPaise)} last month`
          : "Loading GMV...",
        href: "#gmv-trend",
      },
      {
        id: "users",
        label: "Total Users",
        value: overview ? formatCompactCount(overview.users.totalUsers) : "—",
        delta: overview?.users.newThisWeek
          ? `+${formatCompactCount(overview.users.newThisWeek)}`
          : undefined,
        deltaType: "positive",
        footer: overview
          ? `${overview.users.newThisWeek.toLocaleString("en-IN")} new this week`
          : "Loading users...",
        footerHighlight: Boolean(overview?.users.newThisWeek),
        href: "/admin/users/seekers",
      },
      {
        id: "experts",
        label: "Active Experts",
        value: overview ? overview.experts.activeExperts.toLocaleString("en-IN") : "—",
        delta: overview?.experts.newThisWeek
          ? `+${overview.experts.newThisWeek}`
          : undefined,
        deltaType: "positive",
        footer:
          approvalRate !== null && approvalRate !== undefined
            ? `${approvalRate}% approval rate`
            : "No decisions recorded yet",
        href: `${ADMIN_USERS_EXPERTS_HREF}?status=active`,
      },
      {
        id: "approvals",
        label: "Approvals Pending",
        value: String(livePendingCount),
        tag: livePendingCount > 0 ? "URGENT" : undefined,
        tagVariant: livePendingCount > 0 ? "urgent" : undefined,
        footer: `${overview?.applications.inReview ?? 0} currently in review`,
        href: "/admin/applications?filter=pending#kpi-card-pending",
      },
    ];
  }, [overview, livePendingCount]);

  const secondaryMetrics = useMemo<AdminMetric[]>(() => {
    const openDisputes = overview?.disputes.openCount ?? 0;
    const holdCount = overview?.payouts.holdCount ?? 0;
    const mtdRefundCount = overview?.refunds.mtdCount ?? 0;

    return [
      {
        id: "sla",
        label: "SLA Breaches",
        value: String(overdueCount),
        tag: overdueCount > 0 ? "HIGH" : undefined,
        tagVariant: overdueCount > 0 ? "high" : undefined,
        href: "/admin/applications?filter=overdue#kpi-card-overdue",
      },
      {
        id: "disputes",
        label: "Open Disputes",
        value: overview ? String(openDisputes) : "—",
        tag: openDisputes > 0 ? "REVIEW" : undefined,
        tagVariant: openDisputes > 0 ? "review" : undefined,
        href: `${ADMIN_SESSIONS_HREF}?status=disputed`,
      },
      {
        id: "refunds",
        label: "Refunds (MTD)",
        value: overview ? formatCompactInrFromPaise(overview.refunds.mtdPaise) : "—",
        tag: mtdRefundCount > 0 ? `${mtdRefundCount} TXNS` : "AUTO",
        tagVariant: "auto",
        href: "/admin/users/seekers",
      },
      {
        id: "payouts",
        label: "Payouts Queued",
        value: overview ? formatCompactInrFromPaise(overview.payouts.queuedPaise) : "—",
        tag: holdCount > 0 ? `${holdCount} HOLD` : undefined,
        tagVariant: holdCount > 0 ? "hold" : undefined,
        href: `${ADMIN_USERS_EXPERTS_HREF}?status=active`,
      },
    ];
  }, [overview, overdueCount]);

  const quickActions = useMemo(
    () => [
      { id: "applications", label: "Expert Applications Queue", href: "/admin/applications" },
      { id: "review", label: "Review Next Application", href: reviewHref },
      { id: "experts", label: "Manage Active Experts", href: ADMIN_USERS_EXPERTS_HREF },
      { id: "support", label: "Support & Escalations", href: ADMIN_SUPPORT_HREF },
    ],
    [reviewHref],
  );

  const today = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const firstName = (adminUser?.fullName || ADMIN_PROFILE.name).split(" ")[0];
  const greeting = adminUser?.fullName ? "Welcome back" : ADMIN_PROFILE.greeting;
  const recentActivity = overview?.recentActivity ?? [];

  return (
    <section className={styles.dashboard}>
      <div className={`container ${styles.dashboardInner}`}>
        <header className={styles.welcomeBlock}>
          <div className={styles.welcomeText}>
            <h1 className={styles.pageTitle}>
              {greeting},{" "}
              <span className={styles.accentWord}>{firstName}</span>
            </h1>
            <p className={styles.pageDate}>{today}</p>
          </div>
          <div className={styles.headerActions}>
            <PrimaryButton
              href={reviewHref}
              label={
                ready && livePendingCount > 0
                  ? `Review Queue (${livePendingCount})`
                  : "Review Queue"
              }
              variant="orange"
            />
          </div>
        </header>

        {overviewError ? (
          <div className={styles.errorBanner} role="alert">
            <span>{overviewError}</span>
            <button
              type="button"
              className={styles.retryBtn}
              onClick={() => void fetchOverview(chartRange, false)}
            >
              Retry
            </button>
          </div>
        ) : null}

        {(ready || overview) && overdueCount > 0 ? (
          <div className={styles.alertBanner} role="alert">
            <div className={styles.alertContent}>
              <AlertTriangle className={styles.alertIcon} size={20} />
              <p className={styles.alertText}>
                {`${overdueCount} expert application${overdueCount === 1 ? "" : "s"} overdue in the queue.`}
              </p>
            </div>
            <Link
              href="/admin/applications?filter=overdue#kpi-card-overdue"
              className={styles.alertBtn}
            >
              Review Now
            </Link>
          </div>
        ) : null}

        <div className={styles.statsGrid}>
          {primaryMetrics.map((metric) => {
            const Icon = PRIMARY_ICONS[metric.id as keyof typeof PRIMARY_ICONS] ?? IndianRupee;
            return <DashboardKpiCard key={metric.id} metric={metric} icon={Icon} />;
          })}
          {secondaryMetrics.map((metric) => {
            const Icon = SECONDARY_ICONS[metric.id as keyof typeof SECONDARY_ICONS] ?? AlertTriangle;
            return <DashboardKpiCard key={metric.id} metric={metric} icon={Icon} />;
          })}
        </div>

        <div className={styles.middleGrid}>
          <article id="gmv-trend" className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>GMV Trend</h2>
              <div className={styles.chartToggles} role="group" aria-label="Chart range">
                {(["14D", "30D", "90D"] as const).map((range) => (
                  <button
                    key={range}
                    type="button"
                    className={`${styles.toggleBtn} ${chartRange === range ? styles.toggleBtnActive : ""}`}
                    onClick={() => setChartRange(range)}
                  >
                    {range}
                  </button>
                ))}
              </div>
            </div>
            {overviewLoading && !overview ? (
              <p className={styles.emptyState}>Loading GMV trend...</p>
            ) : (
              <GmvChart trend={overview?.gmv.trend ?? []} range={chartRange} />
            )}
          </article>

          <article className={styles.card}>
            <h2 className={styles.cardTitle}>Sessions by Type</h2>
            <SessionsDonut slices={overview?.sessionsByType ?? []} />
          </article>
        </div>

        <div className={styles.bottomGrid}>
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Recent Activity</h2>
            {recentActivity.length === 0 ? (
              <p className={styles.emptyState}>No recent platform activity yet.</p>
            ) : (
              <ul className={styles.activityList}>
                {recentActivity.map((item) => {
                  const Icon = ACTIVITY_ICONS[item.icon] ?? CheckCircle2;
                  return (
                    <li key={item.id} className={styles.activityRow}>
                      <span
                        className={`${styles.activityIcon} ${ACTIVITY_ICON_CLASS[item.icon] ?? styles.activityIconCheck}`}
                      >
                        <Icon size={16} />
                      </span>
                      <div className={styles.activityBody}>
                        <p className={styles.activityText}>{item.text}</p>
                        <p className={styles.activityTime}>
                          {formatRelativeTime(item.timestamp)}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Quick Actions</h2>
            <ul className={styles.actionList}>
              {quickActions.map((action) => (
                <li key={action.id}>
                  <Link href={action.href} className={styles.actionRow}>
                    <span className={styles.actionIconWrap}>
                      <ChevronRight size={16} />
                    </span>
                    <span className={styles.actionLabel}>{action.label}</span>
                    <ChevronRight className={styles.actionChevron} size={16} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </section>
  );
}
