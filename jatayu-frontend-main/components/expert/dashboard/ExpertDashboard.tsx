"use client";

import { useEffect, useState } from "react";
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
import ChamferCardBorder from "@/components/ui/ChamferCardBorder";
import type { ExpertSampleAnswersSummary } from "@/lib/api";
import problemStyles from "@/components/homepage/Problem.module.css";
import {
  EARNINGS_BY_MONTH,
  EARNINGS_DATA,
  EARNINGS_DELTA,
  EARNINGS_TOTAL,
  EXPERT_PROFILE,
  EXPERT_PROFILE_HREF,
  EXPERT_PROFILE_EDIT_HREF,
  EXPERT_STATS,
  RECENT_SESSIONS,
  UPCOMING_SESSIONS,
  formatExpertCurrency,
  type EarningsDataPoint,
  type EarningsTimeframe,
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
    greeting: EXPERT_PROFILE.greeting,
  });
  const [earningsTimeframe, setEarningsTimeframe] = useState<EarningsTimeframe>("month");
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
    const handleFailure = () => {
      const saved = getExpertProfile();
      setProfile({
        name: saved.name || EXPERT_PROFILE.name,
        greeting: EXPERT_PROFILE.greeting,
      });
    };

    const loadDashboard = () => {
      fetchExpertDashboardProfile()
        .then(({
          profile: saved,
          reviewStatus: status,
          reviewerNote: note,
          sampleAnswersSummary: nextSampleSummary,
          completion: currentCompletion,
        }) => {
          setProfile({
            name: saved.name || EXPERT_PROFILE.name,
            greeting: EXPERT_PROFILE.greeting,
          });
          setReviewStatus(status);
          setReviewerNote(note);
          setSampleAnswersSummary(nextSampleSummary);
          setCompletion(currentCompletion);
        })
        .catch(handleFailure)
        .finally(() => setCompletionLoading(false));

      getExpertReviews(1, "all", "recent", 3)
        .then((res) => {
          setRecentReviews((res.items || []).slice(0, 3));
          setReviewsSummary({
            overallRating: res.summary?.overallRating ?? 0,
            totalReviews: res.summary?.totalReviews ?? 0,
          });
        })
        .catch(() => {
          setRecentReviews([]);
        })
        .finally(() => setReviewsLoading(false));
    };

    loadDashboard();

    if (typeof window !== "undefined") {
      window.addEventListener("expert-profile-updated", loadDashboard);
    }
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("expert-profile-updated", loadDashboard);
      }
    };
  }, []);

  const firstName = profile.name.split(" ")[0];
  const currentEarnings = EARNINGS_DATA[earningsTimeframe] || EARNINGS_DATA.month;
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
            <h1 className={styles.pageTitle}>
              {profile.greeting},{" "}
              <span className={styles.accentWord}>{firstName}</span>
            </h1>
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
          {EXPERT_STATS.map((stat) => {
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
                <span className={`${styles.statDelta} ${styles.statDeltaPositive}`}>
                  {currentEarnings.delta}
                </span>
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
              <strong>{formatExpertCurrency(currentEarnings.total)}</strong>
            </p>
            <EarningsChart points={currentEarnings.points} />
          </article>

          <article className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>Upcoming Sessions</h2>
              <Link href="/expert/requests/" className={styles.viewAllLink}>
                View All
              </Link>
            </div>
            <ul className={styles.sessionList}>
              {UPCOMING_SESSIONS.map((session) => (
                <li
                  key={session.id}
                  className={`${styles.sessionRow} ${session.isToday ? styles.sessionRowToday : ""}`}
                >
                  <div className={styles.sessionBody}>
                    <div className={styles.sessionTop}>
                      <span className={styles.sessionTitle}>{session.title}</span>
                      <span
                        className={`${styles.sessionDay} ${session.isToday ? styles.sessionDayToday : ""}`}
                      >
                        {session.dayLabel}
                      </span>
                    </div>
                    <p className={styles.sessionClient}>
                      with {session.client} · {session.timeLabel}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </article>
        </div>

        <div className={styles.bottomGrid}>
          <section className={styles.contentSection} id="sessions">
            <div className={styles.sectionHeaderRow}>
              <h2 className={styles.sectionTitle}>Recent Sessions</h2>
              <Link href="/expert/requests/" className={styles.viewAllLink}>
                View All
              </Link>
            </div>
            <p className={styles.unreadHint}>24 completed sessions</p>
            <div className={styles.panel}>
              <ul className={styles.panelList}>
                {RECENT_SESSIONS.map((session) => (
                  <li key={session.id} className={styles.panelRow}>
                    <Image
                      src={session.avatar}
                      alt={session.client}
                      width={40}
                      height={40}
                      className={styles.panelAvatar}
                    />
                    <div className={styles.panelBody}>
                      <div className={styles.panelTop}>
                        <span className={styles.panelTitle}>{session.client}</span>
                        <span className={styles.sessionStatusPill}>{session.status}</span>
                      </div>
                      <p className={styles.panelCopy}>{session.sessionTitle}</p>
                      <div className={styles.sessionMetaRow}>
                        <span>{session.dateLabel}</span>
                        <span className={styles.metaDot}>•</span>
                        <span>{session.durationLabel}</span>
                        <span className={styles.metaDot}>•</span>
                        <span className={styles.sessionPayoutVal}>{session.payout}</span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section className={styles.contentSection} id="reviews">
            <div className={styles.sectionHeaderRow}>
              <h2 className={styles.sectionTitle}>Recent Reviews</h2>
              <Link href="/expert/reviews/#client-testimonials" className={styles.viewAllLink}>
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
