"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertCircle,
  CalendarDays,
  CalendarCheck,
  CheckCircle2,
  Clock3,
  Inbox,
  Star,
  TimerReset,
  TrendingUp,
  Users,
} from "lucide-react";
import PrimaryButton from "@/components/ui/PrimaryButton";
import Typography from "@/components/ui/Typography";
import ChamferCardBorder from "@/components/ui/ChamferCardBorder";
import {
  getExpertDashboardSummary,
  getExpertEarnings,
  getExpertRequests,
  type ExpertDashboardSummaryResponse,
  type ExpertEarningsResponse,
  type ExpertSampleAnswersSummary,
} from "@/lib/api";
import type { ClientRequest } from "@/lib/expertRequests";
import problemStyles from "@/components/homepage/Problem.module.css";
import {
  EXPERT_PROFILE,
  EXPERT_PROFILE_HREF,
  EXPERT_PROFILE_EDIT_HREF,
  formatExpertCurrency,
  type EarningsDataPoint,
  type EarningsTimeframe,
  type ExpertStat,
} from "@/lib/expertDashboard";
import { getExpertProfile } from "@/lib/expertStore";
import { fetchExpertDashboardProfile } from "@/lib/expertProfileApi";
import {
  getExpertReviews,
  resolveReviewAvatarUrl,
  type SessionReview,
} from "@/lib/reviewApi";
import styles from "./ExpertDashboard.module.css";

const STAT_ICONS = {
  calendar: CalendarDays,
  star: Star,
  users: Users,
  inbox: Inbox,
  "calendar-check": CalendarCheck,
  clock: Clock3,
  timer: TimerReset,
  trend: TrendingUp,
} as const;

type ReviewStepState = "done" | "active" | "pending" | "attention";

type ReviewDisplay = {
  steps: Array<{ label: string; state: ReviewStepState }>;
  note: string;
};

function getReviewDisplay(status: string, reviewerNote?: string | null): ReviewDisplay {
  const note = reviewerNote?.trim();
  switch (status) {
    case "approved":
    case "active":
      return {
        steps: [
          { label: "Application Submitted", state: "done" },
          { label: "Review Completed", state: "done" },
          { label: "Approved", state: "done" },
        ],
        note: "Your expert application has been approved and your profile is ready.",
      };
    case "rejected":
      return {
        steps: [
          { label: "Application Submitted", state: "done" },
          { label: "Review Completed", state: "done" },
          { label: "Not Approved", state: "attention" },
        ],
        note: note || "Your application was not approved. Contact support if you need more information.",
      };
    case "on_hold":
      return {
        steps: [
          { label: "Application Submitted", state: "done" },
          { label: "Application On Hold", state: "attention" },
          { label: "Approved", state: "pending" },
        ],
        note: note || "Your application is on hold while the review team waits for more information.",
      };
    case "in_review":
      return {
        steps: [
          { label: "Application Submitted", state: "done" },
          { label: "Under Review", state: "active" },
          { label: "Approved", state: "pending" },
        ],
        note: "Your application is currently being reviewed by our team.",
      };
    case "pending_review":
      return {
        steps: [
          { label: "Application Submitted", state: "done" },
          { label: "Waiting for Review", state: "active" },
          { label: "Approved", state: "pending" },
        ],
        note: "Your application is in the review queue. We’ll notify you when its status changes.",
      };
    default:
      return {
        steps: [
          { label: "Application Not Submitted", state: "active" },
          { label: "Under Review", state: "pending" },
          { label: "Approved", state: "pending" },
        ],
        note: "Complete your expert profile and submit it to begin the review process.",
      };
  }
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function formatSessionDayLabel(iso: string): { dayLabel: string; isToday: boolean } {
  const target = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate());
  const diffDays = Math.round((startOfTarget.getTime() - startOfToday.getTime()) / 86_400_000);
  if (diffDays === 0) return { dayLabel: "Today", isToday: true };
  if (diffDays === 1) return { dayLabel: "Tomorrow", isToday: false };
  return {
    dayLabel: target.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }),
    isToday: false,
  };
}

function formatSessionTimeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function formatSessionDuration(startIso: string, endIso: string): string {
  const mins = Math.max(0, Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60_000));
  return `${mins} mins`;
}

function formatResponseMinutes(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes)) return "—";
  if (minutes < 15) return "< 15m";
  if (minutes < 30) return "< 30m";
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hours = Math.floor(minutes / 60);
  const rem = Math.round(minutes % 60);
  return rem > 0 ? `${hours}h ${rem}m` : `${hours}h`;
}

function buildDashboardKpiCards(
  summary: ExpertDashboardSummaryResponse | null,
  loading: boolean,
): ExpertStat[] {
  const kpis = summary?.kpis;
  const placeholder = loading ? "…" : "0";

  const sessionsDelta = kpis?.sessionsDone.deltaPercent;
  const ratingDelta = kpis?.avgRating.delta;
  const newClients = kpis?.totalClients.newLast30Days ?? 0;
  const newRequests = kpis?.pendingRequests.newCount ?? 0;

  return [
    {
      id: "sessions",
      label: "Sessions Done",
      value: kpis ? String(kpis.sessionsDone.value) : placeholder,
      delta: typeof sessionsDelta === "number" && sessionsDelta !== 0
        ? `${sessionsDelta > 0 ? "+" : ""}${sessionsDelta}%`
        : "",
      deltaType: typeof sessionsDelta === "number" && sessionsDelta > 0 ? "positive" : "neutral",
      icon: "calendar",
    },
    {
      id: "rating",
      label: "Avg Rating",
      value: kpis ? (kpis.avgRating.value !== null ? kpis.avgRating.value.toFixed(1) : "—") : (loading ? "…" : "—"),
      delta: typeof ratingDelta === "number" && ratingDelta !== 0
        ? `${ratingDelta > 0 ? "+" : ""}${ratingDelta.toFixed(1)}`
        : "",
      deltaType: typeof ratingDelta === "number" && ratingDelta > 0 ? "positive" : "neutral",
      icon: "star",
    },
    {
      id: "clients",
      label: "Total Clients",
      value: kpis ? String(kpis.totalClients.value) : placeholder,
      delta: newClients > 0 ? `+${newClients}` : "",
      deltaType: newClients > 0 ? "positive" : "neutral",
      icon: "users",
    },
    {
      id: "requests",
      label: "Pending Requests",
      value: kpis ? String(kpis.pendingRequests.value) : placeholder,
      delta: newRequests > 0 ? `${newRequests} New` : "",
      deltaType: newRequests > 0 ? "alert" : "neutral",
      icon: "inbox",
    },
    {
      id: "weekly-hours",
      label: "Weekly hours",
      value: kpis ? `${kpis.weeklyHours.value} hrs` : (loading ? "…" : "0 hrs"),
      delta: "",
      deltaType: "neutral",
      icon: "clock",
    },
    {
      id: "avg-response",
      label: "Average response",
      value: kpis ? formatResponseMinutes(kpis.avgResponseMinutes.value) : (loading ? "…" : "—"),
      delta: "",
      deltaType: "neutral",
      icon: "timer",
    },
    {
      id: "booking-rate",
      label: "Booking rate",
      value: kpis
        ? (kpis.bookingRatePercent.value !== null ? `${kpis.bookingRatePercent.value}%` : "—")
        : (loading ? "…" : "—"),
      delta: "",
      deltaType: "neutral",
      icon: "trend",
    },
  ];
}

function formatShortMoney(amount: number): string {
  if (amount >= 10000000) {
    return `₹${(amount / 10000000).toFixed(1)}Cr`;
  }
  if (amount >= 100000) {
    const lakh = amount / 100000;
    return `₹${lakh % 1 === 0 ? lakh.toFixed(0) : lakh.toFixed(1)}L`;
  }
  if (amount >= 1000) {
    const k = amount / 1000;
    return `₹${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)}k`;
  }
  return `₹${Math.round(amount)}`;
}

interface EarningsChartProps {
  points: EarningsDataPoint[];
}

function EarningsChart({ points }: EarningsChartProps) {
  const amounts = points.map((m) => m.amount);
  const maxVal = Math.max(...amounts) * 1.15 || 100;
  const minVal = 0;
  const range = maxVal - minVal || 1;
  const width = 360;
  const height = 145;
  const padLeft = 44;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 24;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const yTickRatios = [1.0, 0.66, 0.33, 0];
  const yTicks = yTickRatios.map((ratio) => {
    const val = ratio * maxVal;
    const y = padTop + chartH - ((val - minVal) / range) * chartH;
    return { val, y };
  });

  const chartPoints = points.map((entry, index) => {
    const x = padLeft + (index / (points.length - 1)) * chartW;
    const y = padTop + chartH - ((entry.amount - minVal) / range) * chartH;
    return { x, y, label: entry.label, amount: entry.amount };
  });

  const linePath = chartPoints.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
  const areaPath = `${linePath} L ${chartPoints[chartPoints.length - 1].x} ${padTop + chartH} L ${chartPoints[0].x} ${padTop + chartH} Z`;

  return (
    <div className={styles.chartWrap}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={styles.chartSvg}
        role="img"
        aria-label="Earnings chart with money Y-axis"
      >
        <defs>
          <linearGradient id="earningsGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--pomegranate)" stopOpacity="0.25" />
            <stop offset="100%" stopColor="var(--pomegranate)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Horizontal Gridlines & Y-Axis Money Labels */}
        {yTicks.map((tick, i) => (
          <g key={i}>
            <line
              x1={padLeft}
              y1={tick.y}
              x2={padLeft + chartW}
              y2={tick.y}
              className={styles.chartGridLine}
            />
            <text
              x={padLeft - 6}
              y={tick.y + 3.5}
              textAnchor="end"
              className={styles.chartAxisText}
            >
              {formatShortMoney(tick.val)}
            </text>
          </g>
        ))}

        {/* Gradient Fill Area */}
        <path d={areaPath} fill="url(#earningsGradient)" />

        {/* Primary Trend Line */}
        <path
          d={linePath}
          fill="none"
          stroke="var(--pomegranate)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Data Point Circles with Tooltip and X-Axis Labels */}
        {chartPoints.map((p, i) => (
          <g key={i}>
            <circle
              cx={p.x}
              cy={p.y}
              r="3.5"
              fill="var(--pomegranate)"
              className={styles.chartDot}
            >
              <title>{`${p.label}: ₹${p.amount.toLocaleString("en-IN")}`}</title>
            </circle>
            <text
              x={p.x}
              y={height - 6}
              textAnchor="middle"
              className={styles.chartAxisText}
            >
              {p.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export default function ExpertDashboard() {
  const [profile, setProfile] = useState({
    name: EXPERT_PROFILE.name,
    greeting: getTimeGreeting(),
  });
  const [dashboardSummary, setDashboardSummary] = useState<ExpertDashboardSummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const loadSeqRef = useRef(0);
  const [earningsTimeframe, setEarningsTimeframe] = useState<EarningsTimeframe>("month");
  const [earnings, setEarnings] = useState<ExpertEarningsResponse | null>(null);
  const [earningsLoading, setEarningsLoading] = useState(true);
  const [upcomingSessions, setUpcomingSessions] = useState<ClientRequest[]>([]);
  const [upcomingLoading, setUpcomingLoading] = useState(true);
  const [recentSessions, setRecentSessions] = useState<ClientRequest[]>([]);
  const [completedSessionsCount, setCompletedSessionsCount] = useState(0);
  const [recentSessionsLoading, setRecentSessionsLoading] = useState(true);
  const [reviewStatus, setReviewStatus] = useState("draft");
  const [reviewerNote, setReviewerNote] = useState<string | null>(null);
  const [completion, setCompletion] = useState<{
    percentage: number;
    checklist: Array<{ id: string; label: string; status: "done" | "pending" }>;
  }>({ percentage: 0, checklist: [] });
  const [sampleAnswersSummary, setSampleAnswersSummary] =
    useState<ExpertSampleAnswersSummary | null>(null);
  const [completionLoading, setCompletionLoading] = useState(true);
  const [recentReviews, setRecentReviews] = useState<SessionReview[]>([]);
  const [reviewsSummary, setReviewsSummary] = useState<{
    overallRating: number;
    totalReviews: number;
  }>({ overallRating: 0, totalReviews: 0 });
  const [reviewsLoading, setReviewsLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const handleFailure = () => {
      const saved = getExpertProfile();
      setProfile({
        name: saved.name || EXPERT_PROFILE.name,
        greeting: getTimeGreeting(),
      });
    };

    const loadDashboard = () => {
      const seq = ++loadSeqRef.current;
      const isLatest = () => active && seq === loadSeqRef.current;

      getExpertDashboardSummary()
        .then((res) => {
          if (!isLatest()) return;
          setDashboardSummary(res);
        })
        .catch(() => {
          if (!isLatest()) return;
          setDashboardSummary(null);
        })
        .finally(() => {
          if (!isLatest()) return;
          setSummaryLoading(false);
        });

      fetchExpertDashboardProfile()
        .then(({
          profile: saved,
          reviewStatus: status,
          reviewerNote: note,
          sampleAnswersSummary: nextSampleSummary,
          completion: currentCompletion,
        }) => {
          if (!isLatest()) return;
          setProfile({
            name: saved.name || EXPERT_PROFILE.name,
            greeting: getTimeGreeting(),
          });
          setReviewStatus(status);
          setReviewerNote(note);
          setSampleAnswersSummary(nextSampleSummary);
          setCompletion(currentCompletion);
        })
        .catch(() => {
          if (!isLatest()) return;
          handleFailure();
        })
        .finally(() => {
          if (!isLatest()) return;
          setCompletionLoading(false);
        });

      getExpertReviews(1, "all", "recent", 3)
        .then((res) => {
          if (!isLatest()) return;
          setRecentReviews((res.items || []).slice(0, 3));
          setReviewsSummary({
            overallRating: res.summary?.overallRating ?? 0,
            totalReviews: res.summary?.totalReviews ?? 0,
          });
        })
        .catch(() => {
          if (!isLatest()) return;
          setRecentReviews([]);
        })
        .finally(() => {
          if (!isLatest()) return;
          setReviewsLoading(false);
        });

      getExpertEarnings()
        .then((res) => {
          if (!isLatest()) return;
          setEarnings(res);
        })
        .catch(() => {
          if (!isLatest()) return;
          setEarnings(null);
        })
        .finally(() => {
          if (!isLatest()) return;
          setEarningsLoading(false);
        });

      getExpertRequests({ status: "upcoming", sort: "oldest", limit: 10 })
        .then((res) => {
          if (!isLatest()) return;
          const nowMs = Date.now();
          const activeUpcoming = (res.requests || [])
            .filter((req) => Boolean(req.scheduledEndAt) && new Date(req.scheduledEndAt as string).getTime() > nowMs)
            .slice(0, 3);
          setUpcomingSessions(activeUpcoming);
        })
        .catch(() => {
          if (!isLatest()) return;
          setUpcomingSessions([]);
        })
        .finally(() => {
          if (!isLatest()) return;
          setUpcomingLoading(false);
        });

      getExpertRequests({ status: "completed", sort: "newest", limit: 5 })
        .then((res) => {
          if (!isLatest()) return;
          setRecentSessions((res.requests || []).slice(0, 5));
          setCompletedSessionsCount(res.counts?.completed ?? (res.requests || []).length);
        })
        .catch(() => {
          if (!isLatest()) return;
          setRecentSessions([]);
          setCompletedSessionsCount(0);
        })
        .finally(() => {
          if (!isLatest()) return;
          setRecentSessionsLoading(false);
        });
    };

    loadDashboard();

    if (typeof window !== "undefined") {
      window.addEventListener("expert-profile-updated", loadDashboard);
    }
    return () => {
      active = false;
      if (typeof window !== "undefined") {
        window.removeEventListener("expert-profile-updated", loadDashboard);
      }
    };
  }, []);

  const firstName = profile.name.split(" ")[0];
  const rawChartPoints = earnings?.charts?.[earningsTimeframe] || [];
  const chartPoints: EarningsDataPoint[] = rawChartPoints.map((pt) => ({
    label: pt.label,
    amount: Math.round((pt.amount || 0) / 100),
  }));
  const totalEarnedRupees = Math.round((earnings?.summary?.totalEarned || 0) / 100);
  const growthPercent = earnings?.summary?.growthPercent;
  const earningsDeltaLabel =
    earningsTimeframe === "month" && typeof growthPercent === "number"
      ? `${growthPercent >= 0 ? "+" : ""}${growthPercent}% this month`
      : null;
  const reviewDisplay = getReviewDisplay(reviewStatus, reviewerNote);
  const nonSampleItemsDone = completion.checklist
    .filter((item) => item.id !== "sample-answers")
    .every((item) => item.status === "done");
  const needsSampleAnswersOnly = Boolean(
    sampleAnswersSummary?.eligible && !sampleAnswersSummary.completed && nonSampleItemsDone,
  );
  const profileCompletionHref = completion.percentage === 100
    ? EXPERT_PROFILE_HREF
    : needsSampleAnswersOnly
      ? "/expert/profile/#sample-answers"
      : EXPERT_PROFILE_EDIT_HREF;
  const strengthLabel = completion.percentage === 100
    ? "Complete"
    : completion.percentage >= 75 ? "Strong" : completion.percentage >= 50 ? "Good" : "Getting started";

  return (
    <section className={styles.dashboard}>
      <div className={`container ${styles.dashboardInner}`}>
        <header className={styles.welcomeBlock}>
          <div className={styles.welcomeText}>
            <Typography as="h1" variant="dashboardGreeting" className={styles.pageTitle}>
              {profile.greeting},{" "}
              <span className={styles.accentWord}>{firstName}</span>
            </Typography>
          </div>
        </header>

        <div className={styles.topGrid}>
          <article className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>Profile Completion</h2>
              <span className={styles.strengthBadge}>{completionLoading ? "Loading…" : strengthLabel}</span>
            </div>

            <div className={styles.progressBlock}>
              <div className={styles.progressMeta}>
                <span className={styles.progressLabel}>Profile Strength</span>
                <span className={styles.progressValue}>{completion.percentage}%</span>
              </div>
              <div className={styles.progressTrack} role="progressbar" aria-valuenow={completion.percentage} aria-valuemin={0} aria-valuemax={100}>
                <div
                  className={styles.progressFill}
                  style={{ width: `${completion.percentage}%` }}
                />
              </div>
            </div>

            <ul className={styles.checklist}>
              {completion.checklist.map((item) => (
                <li key={item.id} className={styles.checklistItem}>
                  {item.status === "done" ? (
                    <CheckCircle2 size={16} className={styles.checkDone} aria-hidden="true" />
                  ) : (
                    <AlertCircle size={16} className={styles.checkPending} aria-hidden="true" />
                  )}
                  {item.id === "sample-answers" ? (
                    <Link
                      href="/expert/profile/#sample-answers"
                      className={`${item.status === "done" ? styles.checklistDone : styles.checklistPending} ${styles.checklistLink}`}
                    >
                      {item.label}
                    </Link>
                  ) : (
                    <span
                      className={
                        item.status === "done" ? styles.checklistDone : styles.checklistPending
                      }
                    >
                      {item.label}
                    </span>
                  )}
                </li>
              ))}
            </ul>

            <p className={styles.cardHint}>
              {completion.percentage === 100
                ? <>Your profile is <strong>Verification Ready</strong></>
                : <>Complete pending onboarding steps to reach <strong>Verification Ready</strong></>}
            </p>
            <PrimaryButton
              href={profileCompletionHref}
              label={completion.percentage === 100 ? "View Profile" : "Complete Profile"}
              variant="orange"
              fullWidth
              className={styles.cardAction}
            />
          </article>

          <article className={styles.card}>
            <h2 className={styles.cardTitle}>Review Status</h2>

            <div className={styles.reviewStepper}>
              {reviewDisplay.steps.map((step, index) => (
                <div key={step.label}>
                  <div className={styles.reviewStep}>
                    <span
                      className={`${styles.reviewDot} ${
                        step.state === "done"
                          ? styles.reviewDotDone
                          : step.state === "active"
                            ? styles.reviewDotActive
                            : step.state === "attention"
                              ? styles.reviewDotAttention
                              : ""
                      }`}
                      aria-hidden="true"
                    >
                      {step.state === "done" ? <CheckCircle2 size={14} /> : null}
                      {step.state === "attention" ? <AlertCircle size={14} /> : null}
                    </span>
                    <div className={styles.reviewStepBody}>
                      <span className={`${styles.reviewStepLabel} ${
                        step.state === "pending" ? styles.reviewStepMuted : ""
                      }`}>
                        {step.label}
                      </span>
                    </div>
                  </div>
                  {index < reviewDisplay.steps.length - 1 ? (
                    <div className={styles.reviewConnector} aria-hidden="true" />
                  ) : null}
                </div>
              ))}
            </div>

            <p className={styles.reviewNote}>
              {reviewDisplay.note}
            </p>
          </article>
        </div>

        <div className={styles.statsGrid}>
          {buildDashboardKpiCards(dashboardSummary, summaryLoading).map((stat) => {
            const Icon = STAT_ICONS[stat.icon];
            return (
              <article key={stat.id} className={styles.statCard}>
                <div className={styles.statHeader}>
                  <span className={styles.statLabel}>{stat.label}</span>
                  <div className={styles.statIconBox}>
                    <Icon size={20} aria-hidden="true" />
                  </div>
                </div>
                <div className={styles.statFooter}>
                  <p className={styles.statValue}>{stat.value}</p>
                  {stat.delta ? (
                    <span
                      className={`${styles.statDelta} ${
                        stat.deltaType === "positive"
                          ? styles.statDeltaPositive
                          : stat.deltaType === "alert"
                            ? styles.statDeltaAlert
                            : ""
                      }`}
                    >
                      {stat.delta}
                    </span>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>

        <div className={styles.middleGrid}>
          <article className={styles.card}>
            <div className={styles.cardHeader}>
              <div className={styles.cardHeaderTitleGroup}>
                <h2 className={styles.cardTitle}>Earnings Snapshot</h2>
                {earningsDeltaLabel ? (
                  <span className={`${styles.statDelta} ${styles.statDeltaPositive}`}>
                    {earningsDeltaLabel}
                  </span>
                ) : null}
              </div>
              <div className={styles.timeframeSelectWrapper}>
                <select
                  className={styles.timeframeSelect}
                  value={earningsTimeframe}
                  onChange={(e) => setEarningsTimeframe(e.target.value as EarningsTimeframe)}
                  aria-label="Filter earnings by timeframe"
                >
                  <option value="day">Day</option>
                  <option value="month">Month</option>
                  <option value="year">Year</option>
                </select>
              </div>
            </div>
            <p className={styles.earningsTotal}>
              Total Earned{" "}
              <strong>{earningsLoading ? "Loading…" : formatExpertCurrency(totalEarnedRupees)}</strong>
            </p>
            {chartPoints.length > 0 ? (
              <EarningsChart points={chartPoints} />
            ) : (
              <p className={styles.panelCopy} style={{ padding: "24px 0" }}>
                {earningsLoading ? "Loading earnings chart…" : "No completed earnings yet."}
              </p>
            )}
          </article>

          <article className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>Upcoming Sessions</h2>
              <Link href="/expert/requests/" className={styles.viewAllLink}>
                View All
              </Link>
            </div>
            {!upcomingLoading && upcomingSessions.length === 0 ? (
              <p className={styles.panelCopy} style={{ padding: "18px 0" }}>
                No upcoming sessions scheduled.
              </p>
            ) : (
              <ul className={styles.sessionList}>
                {upcomingSessions.map((session) => {
                  const { dayLabel, isToday } = session.scheduledStartAt
                    ? formatSessionDayLabel(session.scheduledStartAt)
                    : { dayLabel: session.dateLabel || "Upcoming", isToday: false };
                  const timeLabel = session.scheduledStartAt
                    ? formatSessionTimeLabel(session.scheduledStartAt)
                    : "";
                  const clientName = session.clientName || "Seeker";
                  return (
                    <li
                      key={session.id}
                      className={`${styles.sessionRow} ${isToday ? styles.sessionRowToday : ""}`}
                    >
                      <Link
                        href={`/expert/requests/${encodeURIComponent(session.id)}/`}
                        className={styles.sessionBody}
                        style={{ textDecoration: "none", color: "inherit", display: "block" }}
                      >
                        <div className={styles.sessionTop}>
                          <span className={styles.sessionTitle}>{session.title || "Consultation"}</span>
                          <span
                            className={`${styles.sessionDay} ${isToday ? styles.sessionDayToday : ""}`}
                          >
                            {dayLabel}
                          </span>
                        </div>
                        <p className={styles.sessionClient}>
                          with {clientName}{timeLabel ? ` · ${timeLabel}` : ""}
                        </p>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </article>
        </div>

        <div className={styles.bottomGrid}>
          <section className={styles.contentSection} id="sessions">
            <div className={styles.sectionHeaderRow}>
              <Typography as="h2" variant="sectionTitle" className={styles.sectionTitle}>Recent Sessions</Typography>
              <Link href="/expert/requests/" className={`type-action-link ${styles.viewAllLink}`}>
                View All
              </Link>
            </div>
            <p className={styles.unreadHint}>
              {recentSessionsLoading
                ? "Loading completed sessions…"
                : `${completedSessionsCount} completed ${completedSessionsCount === 1 ? "session" : "sessions"}`}
            </p>
            <div className={styles.panel}>
              {!recentSessionsLoading && recentSessions.length === 0 ? (
                <p className={styles.panelCopy} style={{ padding: "18px 16px" }}>
                  No completed sessions yet.
                </p>
              ) : (
                <ul className={styles.panelList}>
                  {recentSessions.map((session) => {
                    const clientName = session.clientName || "Seeker";
                    const avatarSrc = resolveReviewAvatarUrl(session.clientAvatar);
                    const dateLabel = session.scheduledStartAt
                      ? new Date(session.scheduledStartAt).toLocaleDateString("en-IN", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })
                      : session.dateLabel;
                    const durationLabel =
                      session.scheduledStartAt && session.scheduledEndAt
                        ? formatSessionDuration(session.scheduledStartAt, session.scheduledEndAt)
                        : session.durationLabel;
                    const payoutRupees = session.price || 0;
                    return (
                      <li key={session.id}>
                        <Link
                          href={`/expert/requests/${encodeURIComponent(session.id)}/`}
                          className={`${styles.reviewChamferCard} ${styles.panelRowLink}`}
                        >
                          <ChamferCardBorder variant="trust" />
                          <Image
                            src={avatarSrc}
                            alt={clientName}
                            width={40}
                            height={40}
                            unoptimized
                            className={styles.panelAvatar}
                          />
                          <div className={styles.panelBody}>
                            <div className={styles.panelTop}>
                              <span className={styles.panelTitle}>{clientName}</span>
                              <span className={styles.sessionStatusPill}>Completed</span>
                            </div>
                            <p className={styles.panelCopy}>{session.title || "Consultation"}</p>
                            <div className={styles.sessionMetaRow}>
                              <span>{dateLabel}</span>
                              <span className={styles.metaDot}>•</span>
                              <span>{durationLabel}</span>
                              <span className={styles.metaDot}>•</span>
                              <span className={styles.sessionPayoutVal}>
                                {formatExpertCurrency(payoutRupees)}
                              </span>
                            </div>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          <section className={styles.contentSection} id="reviews">
            <div className={styles.sectionHeaderRow}>
              <Typography as="h2" variant="sectionTitle" className={styles.sectionTitle}>Recent Reviews</Typography>
              <Link href="/expert/reviews/#client-testimonials" className={`type-action-link ${styles.viewAllLink}`}>
                View All
              </Link>
            </div>
            <p className={styles.unreadHint}>
              {reviewsSummary.totalReviews > 0 ? (
                <>
                  <span className={styles.ratingHintHighlight}>
                    ★ {reviewsSummary.overallRating.toFixed(1)}
                  </span>{" "}
                  · {reviewsSummary.totalReviews} verified client{" "}
                  {reviewsSummary.totalReviews === 1 ? "review" : "reviews"}
                </>
              ) : (
                "No verified client reviews yet"
              )}
            </p>
            <div className={styles.panel}>
              {!reviewsLoading && recentReviews.length === 0 ? (
                <p className={styles.panelCopy} style={{ padding: "18px 16px" }}>
                  No client reviews yet.
                </p>
              ) : (
                <ul className={styles.panelList}>
                  {recentReviews.map((review) => {
                    const clientName = review.clientName || review.seeker?.fullName || "Seeker";
                    const clientTitle = (
                      review.clientProfessionalTitle ??
                      review.seeker?.professionalTitle ??
                      ""
                    ).trim();
                    const avatarSrc = resolveReviewAvatarUrl(
                      review.clientAvatar ?? review.seeker?.profilePhotoSrc,
                    );
                    const commentText = review.comment?.trim()
                      ? review.comment.trim()
                      : "No Feedback Provided";
                    const dateLabel = new Date(review.createdAt).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    });

                    return (
                      <li key={review.id}>
                        <Link
                          href={`/expert/reviews/?reviewId=${encodeURIComponent(review.id)}#client-testimonials`}
                          className={`${styles.reviewChamferCard} ${styles.panelRowLink}`}
                        >
                          <ChamferCardBorder variant="trust" />
                          <Image
                            src={avatarSrc}
                            alt={clientName}
                            width={40}
                            height={40}
                            unoptimized
                            className={styles.panelAvatar}
                          />
                          <div className={styles.panelBody}>
                            <div className={styles.panelTop}>
                              <div className={styles.reviewClientInfo}>
                                <span className={styles.panelTitle}>{clientName}</span>
                                {clientTitle ? (
                                  <span className={styles.reviewClientRole}>· {clientTitle}</span>
                                ) : null}
                              </div>
                              <div className={styles.ratingBadge}>
                                <span>{review.rating.toFixed(1)}</span>
                                <Star size={11} fill="currentColor" />
                              </div>
                            </div>
                            <p className={styles.panelCopy}>{commentText}</p>
                            <div className={styles.reviewFooterRow}>
                              <span className={styles.reviewSessionBadge}>
                                {review.sessionTitle || "Consultation"}
                              </span>
                              <span className={styles.panelMeta}>{dateLabel}</span>
                            </div>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </div>
      </div>
    </section>
  );
}
