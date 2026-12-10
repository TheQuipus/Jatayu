"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PrimaryButton from "@/components/ui/PrimaryButton";
import Typography from "@/components/ui/Typography";
import RecommendedExpertsSection, { RECOMMENDED_EXPERTS_COUNT } from "./RecommendedExpertsSection";
import AddFundsModal from "./AddFundsModal";
import problemStyles from "@/components/homepage/Problem.module.css";
import {
  getFeaturedMatches,
  getPublicExperts,
  getSeekerDiscoverExperts,
} from "@/lib/api";
import { getExpertDetailHref, type Expert } from "@/lib/experts";
import {
  SEEKER_PROFILE,
  TRENDING_CATEGORIES,
  formatCurrency,
} from "@/lib/seekerDashboard";
import {
  getSeekerDashboardSummary,
  type SeekerDashboardSummary,
} from "@/lib/seekerDashboardApi";
import {
  fetchSeekerProfileData,
  getStoredSeekerProfile,
  SEEKER_PROFILE_UPDATED_EVENT,
} from "@/lib/seekerProfileApi";
import { useBookmarks } from "@/lib/useBookmarks";
import styles from "./SeekerDashboard.module.css";

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function formatRelativeTime(isoString: string | null): string {
  if (!isoString) return "No recent activity";
  const ts = new Date(isoString).getTime();
  if (!Number.isFinite(ts)) return "Recently";
  const diffMs = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min${mins === 1 ? "" : "s"} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function formatNextCallLabel(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function SeekerDashboard() {
  const router = useRouter();
  const [greeting, setGreeting] = useState("Welcome back");
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const { bookmarkedExperts, toggleBookmark } = useBookmarks();

  const [summary, setSummary] = useState<SeekerDashboardSummary | null>(null);
  const [isLoadingSummary, setIsLoadingSummary] = useState(true);
  const [isAddFundsOpen, setIsAddFundsOpen] = useState(false);

  const [recommendedMatches, setRecommendedMatches] = useState<Expert[]>([]);
  const [isLoadingMatches, setIsLoadingMatches] = useState(true);
  const [matchesError, setMatchesError] = useState<string | null>(null);

  const [publicExpertsPool, setPublicExpertsPool] = useState<Expert[]>([]);
  const [profile, setProfile] = useState({
    name: SEEKER_PROFILE.name,
    email: SEEKER_PROFILE.email,
    phone: "",
    avatar: SEEKER_PROFILE.avatar,
    isPro: SEEKER_PROFILE.isPro,
  });

  const summarySeqRef = useRef(0);
  const matchesSeqRef = useRef(0);

  useEffect(() => {
    setGreeting(getTimeGreeting());
  }, []);

  const loadSummary = useCallback(async () => {
    const seq = ++summarySeqRef.current;
    try {
      const data = await getSeekerDashboardSummary();
      if (seq === summarySeqRef.current) {
        setSummary(data);
      }
    } catch {
      // Keep graceful defaults when summary fails temporarily
    } finally {
      if (seq === summarySeqRef.current) {
        setIsLoadingSummary(false);
      }
    }
  }, []);

  const loadMatches = useCallback(async (category: string | null) => {
    const seq = ++matchesSeqRef.current;
    setIsLoadingMatches(true);
    setMatchesError(null);
    try {
      const data = category
        ? (await getSeekerDiscoverExperts({ category, limit: RECOMMENDED_EXPERTS_COUNT })).experts
        : await getFeaturedMatches({ limit: RECOMMENDED_EXPERTS_COUNT, throwOnError: true });

      if (seq === matchesSeqRef.current) {
        setRecommendedMatches(data.slice(0, RECOMMENDED_EXPERTS_COUNT));
      }
    } catch {
      if (seq === matchesSeqRef.current) {
        setRecommendedMatches([]);
        setMatchesError("Unable to load recommended experts right now.");
      }
    } finally {
      if (seq === matchesSeqRef.current) {
        setIsLoadingMatches(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    void loadMatches(activeCategory);
  }, [activeCategory, loadMatches]);

  useEffect(() => {
    let cancelled = false;
    void getPublicExperts({ limit: 50 })
      .then((res) => {
        if (!cancelled) {
          setPublicExpertsPool(res.experts);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleUpdate = () => {
      const stored = getStoredSeekerProfile();
      setProfile({
        name: stored.name || SEEKER_PROFILE.name,
        email: stored.email || SEEKER_PROFILE.email,
        phone: stored.phone || "",
        avatar: stored.avatar || SEEKER_PROFILE.avatar,
        isPro: stored.isPro ?? SEEKER_PROFILE.isPro,
      });
    };

    handleUpdate();

    void fetchSeekerProfileData()
      .then((saved) => {
        setProfile({
          name: saved.name || SEEKER_PROFILE.name,
          email: saved.email || SEEKER_PROFILE.email,
          phone: saved.phone || "",
          avatar: saved.avatar || SEEKER_PROFILE.avatar,
          isPro: saved.isPro ?? SEEKER_PROFILE.isPro,
        });
      })
      .catch(() => {});

    if (typeof window !== "undefined") {
      window.addEventListener(SEEKER_PROFILE_UPDATED_EVENT, handleUpdate);
    }
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener(SEEKER_PROFILE_UPDATED_EVENT, handleUpdate);
      }
    };
  }, []);

  const savedExperts = useMemo(() => {
    if (bookmarkedExperts.size === 0) return [];
    const byName = new Map<string, Expert>();
    for (const exp of [...recommendedMatches, ...publicExpertsPool]) {
      if (!byName.has(exp.name)) {
        byName.set(exp.name, exp);
      }
    }
    const resolved: Expert[] = [];
    for (const name of bookmarkedExperts) {
      const match = byName.get(name);
      if (match) resolved.push(match);
    }
    return resolved.slice(0, 3);
  }, [bookmarkedExperts, recommendedMatches, publicExpertsPool]);

  const firstName = (profile.name || SEEKER_PROFILE.name).trim().split(" ")[0];
  const walletBalance = summary?.wallet.balance ?? 0;
  const upcomingCount = summary?.upcoming.thisWeekCount ?? 0;
  const nextCall = summary?.upcoming.nextCall ?? null;
  const completedSessions = summary?.activity.completedSessions ?? 0;
  const hoursConsulted = summary?.activity.hoursConsulted ?? 0;
  const expertsConnected = summary?.activity.expertsConnected ?? 0;
  const openTicketsCount = summary?.tickets.activeCount ?? 0;
  const ticketsUpdatedAt = summary?.tickets.lastUpdatedAt ?? null;
  const trendingCategories =
    summary?.trendingCategories && summary.trendingCategories.length > 0
      ? summary.trendingCategories.slice(0, 6)
      : TRENDING_CATEGORIES.slice(0, 6);
  const recentUpdates = summary?.recentUpdates ?? [];

  const activityRows = [
    { label: "Total Sessions", value: String(completedSessions) },
    { label: "Hours Consulted", value: `${hoursConsulted}h` },
    { label: "Experts Connected", value: String(expertsConnected) },
    { label: "Open Tickets", value: String(openTicketsCount) },
  ];

  return (
    <section className={styles.dashboard}>
      <div className={`container ${styles.dashboardInner}`}>
        <header className={styles.welcomeBlock}>
          <Typography as="h1" variant="dashboardGreeting" className={styles.pageTitle}>
            {greeting},{" "}
            <span className={styles.accentWord}>{firstName}</span>
          </Typography>
          <Typography as="p" variant="pageSubtitle" className={styles.pageSubtitle}>
            {isLoadingSummary ? (
              "Loading your upcoming schedule..."
            ) : upcomingCount > 0 ? (
              <>
                You have {upcomingCount} upcoming session{upcomingCount === 1 ? "" : "s"} this week.
                {nextCall ? (
                  <>
                    <br />
                    Next call with {nextCall.expertName} on {formatNextCallLabel(nextCall.scheduledStartAt)}.
                  </>
                ) : null}
              </>
            ) : (
              "No upcoming sessions scheduled this week."
            )}
          </Typography>
        </header>

        <div className={styles.statsGrid}>
          <article className={`${problemStyles.scardMini} ${styles.statCard}`}>
            <span className={`${problemStyles.scardMiniLabel} ${styles.statCardLabel}`}>
              <img src="/assets/box.svg" alt="" className="mark" aria-hidden="true" />
              Wallet Balance
            </span>
            <p className={problemStyles.scardMiniQuote}>
              {isLoadingSummary ? "—" : formatCurrency(walletBalance)}
            </p>
            <div className={problemStyles.scardMiniRule} aria-hidden="true" />
            <p className={problemStyles.scardMiniDesc}>Available credits for consultations</p>
            <PrimaryButton
              type="button"
              label="Add Funds"
              variant="orange"
              fullWidth
              onClick={() => setIsAddFundsOpen(true)}
              className={styles.scardMiniAction}
            />
          </article>

          <article className={`${problemStyles.scardMini} ${styles.statCard}`}>
            <span className={`${problemStyles.scardMiniLabel} ${styles.statCardLabel}`}>
              <img src="/assets/box.svg" alt="" className="mark" aria-hidden="true" />
              Your Activity
            </span>
            <p className={problemStyles.scardMiniQuote}>
              {isLoadingSummary ? "—" : `${completedSessions} session${completedSessions === 1 ? "" : "s"} completed`}
            </p>
            <div className={problemStyles.scardMiniRule} aria-hidden="true" />
            <div className={styles.activityList}>
              {activityRows.map((stat) => (
                <div key={stat.label} className={styles.activityRow}>
                  <span className={styles.activityLabel}>{stat.label}</span>
                  <strong className={styles.activityValue}>{isLoadingSummary ? "—" : stat.value}</strong>
                </div>
              ))}
            </div>
          </article>

          <article className={`${problemStyles.scardMini} ${styles.statCard}`} id="tickets">
            <span className={`${problemStyles.scardMiniLabel} ${styles.statCardLabel}`}>
              <img src="/assets/box.svg" alt="" className="mark" aria-hidden="true" />
              Open Tickets
            </span>
            <p className={problemStyles.scardMiniQuote}>
              {isLoadingSummary ? "—" : `${openTicketsCount} Active`}
            </p>
            <div className={problemStyles.scardMiniRule} aria-hidden="true" />
            <p className={problemStyles.scardMiniDesc}>
              {ticketsUpdatedAt ? `Last updated ${formatRelativeTime(ticketsUpdatedAt)}` : "No open support tickets"}
            </p>
            <PrimaryButton
              type="button"
              label="View Tickets"
              variant="dark"
              fullWidth
              onClick={() => router.push("/seeker/support")}
              className={styles.scardMiniAction}
            />
          </article>
        </div>

        <section className={styles.contentSection}>
          <div className={styles.sectionHeaderRow}>
            <Typography as="h2" variant="sectionTitle" className={styles.sectionTitle}>Trending Categories</Typography>
            <Link href="/seeker/discover" className={`type-action-link ${styles.sortedText}`}>
              See all
            </Link>
          </div>
          <ul className={styles.categoryGrid}>
            {trendingCategories.map((category) => {
              const isActive = activeCategory === category;
              return (
                <li key={category}>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveCategory((prev) => (prev === category ? null : category))
                    }
                    className={`${styles.categoryPill} ${isActive ? styles.categoryPillActive : ""}`}
                  >
                    {category}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <RecommendedExpertsSection
          matches={recommendedMatches}
          isLoading={isLoadingMatches}
          error={matchesError}
          onRetry={() => void loadMatches(activeCategory)}
          bookmarkedExperts={bookmarkedExperts}
          onBookmarkToggle={toggleBookmark}
        />

        <div className={styles.bottomGrid}>
          <section className={styles.contentSection}>
            <div className={styles.sectionHeaderRow}>
              <Typography as="h2" variant="sectionTitle" className={styles.sectionTitle}>Saved Experts</Typography>
              <Link href="/seeker/bookmark" className={`type-action-link ${styles.sortedText}`}>
                See all
              </Link>
            </div>
            <div className={styles.panel}>
              {savedExperts.length === 0 ? (
                <div className={styles.panelList}>
                  <div className={styles.panelRow}>
                    <div className={styles.panelBody}>
                      <p className={styles.panelCopy}>
                        No saved experts yet. Bookmark experts to access them quickly here.
                      </p>
                    </div>
                    <Link href="/seeker/discover" className={styles.panelAction}>
                      Explore
                    </Link>
                  </div>
                </div>
              ) : (
                <ul className={styles.panelList}>
                  {savedExperts.map((expert) => (
                    <li key={expert.id || expert.name} className={styles.panelRow}>
                      <Image
                        src={expert.image || "/assets/img/influencers/prakash-raj-card.jpg"}
                        alt={expert.name}
                        width={40}
                        height={40}
                        className={styles.panelAvatar}
                      />
                      <div className={styles.panelBody}>
                        <div className={styles.panelTop}>
                          <span className={styles.panelTitle}>{expert.name}</span>
                          <span className={styles.panelMeta}>★ {expert.rating ?? "New"}</span>
                        </div>
                        <p className={styles.panelCopy}>{expert.role}</p>
                      </div>
                      <Link href={getExpertDetailHref(expert, { seeker: true })} className={styles.panelAction}>
                        Book
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section className={styles.contentSection} id="messages">
            <div className={styles.sectionHeaderRow}>
              <Typography as="h2" variant="sectionTitle" className={styles.sectionTitle}>Expert Updates</Typography>
              <Link href="/seeker/bookings" className={`type-action-link ${styles.sortedText}`}>
                See all
              </Link>
            </div>
            <div className={styles.panel}>
              {recentUpdates.length === 0 ? (
                <div className={styles.panelList}>
                  <div className={styles.panelRow}>
                    <div className={styles.panelBody}>
                      <p className={styles.panelCopy}>
                        No recent updates yet. Activity from your bookings and wallet will appear here.
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <ul className={styles.panelList}>
                  {recentUpdates.slice(0, 3).map((update) => (
                    <li key={update.id} className={styles.panelRow}>
                      <div className={styles.panelBody}>
                        <div className={styles.panelTop}>
                          <span className={styles.panelTitle}>{update.title}</span>
                          <span className={styles.panelMeta}>
                            {formatRelativeTime(update.createdAt)}
                          </span>
                        </div>
                        <p className={styles.panelCopy}>{update.body}</p>
                      </div>
                      <Link href={update.href || "/seeker/bookings"} className={styles.panelAction}>
                        View
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      </div>

      <AddFundsModal
        isOpen={isAddFundsOpen}
        currentBalance={walletBalance}
        userName={profile.name}
        userEmail={profile.email}
        userPhone={profile.phone}
        onClose={() => setIsAddFundsOpen(false)}
        onSuccess={(newBalance) => {
          setSummary((prev) =>
            prev
              ? {
                  ...prev,
                  wallet: { ...prev.wallet, balance: newBalance },
                }
              : prev,
          );
          void loadSummary();
        }}
      />
    </section>
  );
}
