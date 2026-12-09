"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  Ban,
  CheckCircle2,
  Clock,
  Eye,
  FileEdit,
  Hand,
  Layers,
  Search,
  X,
  AlertTriangle,
} from "lucide-react";
import { getSlaAlert } from "@/lib/adminApplicationMappers";
import {
  getAdminReviewHref,
  getFirstReviewAppId,
} from "@/lib/adminNavigation";
import type { ApplicationStatus } from "@/lib/expertApplicationSubmission";
import { useExpertApplications, type ExpertApplicationListItem } from "@/hooks/useExpertApplications";
import ChamferCardBorder from "@/components/ui/ChamferCardBorder";
import styles from "./ExpertApplications.module.css";

type ColumnFilters = {
  name: string;
  category: string;
  language: string;
  submitted: string;
  completeness: string;
  sla: string;
  status: string;
  reviewer: string;
};

const DEFAULT_COLUMN_FILTERS: ColumnFilters = {
  name: "all",
  category: "all",
  language: "all",
  submitted: "all",
  completeness: "all",
  sla: "all",
  status: "all",
  reviewer: "all",
};

const COMPLETENESS_FILTER_OPTIONS = [
  { value: "high", label: "90%+" },
  { value: "medium", label: "75–89%" },
  { value: "low", label: "Below 75%" },
] as const;

const SLA_FILTER_OPTIONS = [
  { value: "breached", label: "≥ 48 hrs" },
  { value: "at_risk", label: "40–48 hrs" },
  { value: "on_track", label: "< 40 hrs" },
  { value: "closed", label: "Closed" },
] as const;

const KPI_ICONS = {
  total: Layers,
  all: Layers,
  not_submitted: FileEdit,
  pending: Clock,
  review: Search,
  in_review: Search,
  hold: Hand,
  on_hold: Hand,
  overdue: AlertTriangle,
  approved: CheckCircle2,
  rejected: Ban,
} as const;

const STATUS_BADGE_CLASS: Record<ApplicationStatus, string> = {
  not_submitted: styles.statusNotSubmitted,
  pending: styles.statusPending,
  in_review: styles.statusInReview,
  on_hold: styles.statusOnHold,
  approved: styles.statusApproved,
  rejected: styles.statusRejected,
};

const STATUS_LABEL: Record<ApplicationStatus, string> = {
  not_submitted: "Not Submitted",
  pending: "Pending",
  in_review: "In Review",
  on_hold: "On Hold",
  approved: "Approved",
  rejected: "Rejected",
};

const ONBOARDING_STEP_LABEL: Record<string, string> = {
  otp: "Verifying",
  category: "Category",
  credentials: "Credentials",
  experience: "Experience",
  preferences: "Preferences",
  review: "Review",
  success: "Submitted",
};

const ORDERED_CARD_IDS = [
  "total",
  "not_submitted",
  "pending",
  "in_review",
  "on_hold",
  "overdue",
  "rejected",
] as const;

function completenessColor(pct: number): string {
  if (pct >= 90) return "var(--green)";
  if (pct >= 75) return "var(--tango)";
  return "var(--pomegranate)";
}

function slaClass(status: ExpertApplicationListItem["slaStatus"]): string {
  if (status === "breached") return styles.slaBreached;
  if (status === "at_risk") return styles.slaAtRisk;
  if (status === "closed") return styles.slaClosed;
  return styles.slaOnTrack;
}

function matchesCompletenessFilter(pct: number, filter: string): boolean {
  if (filter === "high") return pct >= 90;
  if (filter === "medium") return pct >= 75 && pct < 90;
  if (filter === "low") return pct < 75;
  return true;
}

function filterApplications(
  apps: ExpertApplicationListItem[],
  query: string,
  filters: ColumnFilters,
): ExpertApplicationListItem[] {
  let result = apps;

  if (filters.name !== "all") {
    result = result.filter((app) => app.name === filters.name);
  }
  if (filters.category !== "all") {
    result = result.filter((app) => app.category === filters.category);
  }
  if (filters.language !== "all") {
    result = result.filter((app) => app.languages.includes(filters.language));
  }
  if (filters.submitted !== "all") {
    result = result.filter((app) => app.submittedDate === filters.submitted);
  }
  if (filters.completeness !== "all") {
    result = result.filter((app) =>
      matchesCompletenessFilter(app.completeness, filters.completeness),
    );
  }
  if (filters.sla !== "all") {
    result = result.filter((app) => app.slaStatus === filters.sla);
  }
  if (filters.status !== "all") {
    result = result.filter((app) => app.status === filters.status);
  }
  if (filters.reviewer !== "all") {
    result = result.filter(
      (app) => (app.reviewer?.name || "Admin") === filters.reviewer,
    );
  }

  const q = query.trim().toLowerCase();
  if (!q) return result;

  return result.filter(
    (app) =>
      app.name.toLowerCase().includes(q) ||
      app.city.toLowerCase().includes(q) ||
      app.appId.toLowerCase().includes(q) ||
      app.category.toLowerCase().includes(q) ||
      (app.isBlacklisted && "blacklisted".includes(q)) ||
      app.languages.some((l) => l.toLowerCase().includes(q)),
  );
}

type TableHeaderFilterProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  ariaLabel: string;
};

function TableHeaderFilter({
  label,
  value,
  onChange,
  options,
  ariaLabel,
}: TableHeaderFilterProps) {
  return (
    <select
      className={`${styles.thFilterSelect} ${value !== "all" ? styles.thFilterSelectActive : ""}`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={ariaLabel}
    >
      <option value="all">{label}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

export default function ExpertApplications() {
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [columnFilters, setColumnFilters] = useState<ColumnFilters>(DEFAULT_COLUMN_FILTERS);
  const [activeCard, setActiveCard] = useState<string>("total");
  const [showAlert, setShowAlert] = useState(true);
  const { ready, applications, listItems, kpis, pagination } =
    useExpertApplications({ page, limit: 20, status: columnFilters.status });
  const slaAlert = useMemo(() => getSlaAlert(applications), [applications]);

  const handleCardClick = (cardId: string) => {
    setPage(1);

    if (activeCard === cardId) {
      if (cardId !== "total") {
        setActiveCard("total");
        setColumnFilters((prev) => ({ ...prev, status: "all", sla: "all" }));
      }
      return;
    }

    setActiveCard(cardId);

    if (cardId === "total") {
      setColumnFilters((prev) => ({ ...prev, status: "all", sla: "all" }));
    } else if (cardId === "not_submitted") {
      setColumnFilters((prev) => ({ ...prev, status: "not_submitted", sla: "all" }));
    } else if (cardId === "pending") {
      setColumnFilters((prev) => ({ ...prev, status: "pending", sla: "all" }));
    } else if (cardId === "in_review") {
      setColumnFilters((prev) => ({ ...prev, status: "in_review", sla: "all" }));
    } else if (cardId === "on_hold") {
      setColumnFilters((prev) => ({ ...prev, status: "on_hold", sla: "all" }));
    } else if (cardId === "overdue") {
      setColumnFilters((prev) => ({ ...prev, status: "all", sla: "breached" }));
    } else if (cardId === "rejected") {
      setColumnFilters((prev) => ({ ...prev, status: "rejected", sla: "all" }));
    }
  };

  const handleReviewOverdue = () => {
    handleCardClick("overdue");
    const overdueCard = document.getElementById("kpi-card-overdue");
    if (overdueCard) {
      overdueCard.scrollIntoView({ behavior: "smooth", block: "center" });
      overdueCard.focus();
    }
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const filter = params.get("filter");
    const hash = window.location.hash;

    if (filter === "overdue" || hash === "#kpi-card-overdue") {
      handleCardClick("overdue");
      const overdueCard = document.getElementById("kpi-card-overdue");
      if (overdueCard) {
        overdueCard.scrollIntoView({ behavior: "smooth", block: "center" });
        overdueCard.focus();
      }
    } else if (filter === "pending" || params.get("status") === "pending" || hash === "#kpi-card-pending") {
      handleCardClick("pending");
      const pendingCard = document.getElementById("kpi-card-pending");
      if (pendingCard) {
        pendingCard.scrollIntoView({ behavior: "smooth", block: "center" });
        pendingCard.focus();
      }
    }
  }, []);

  const setColumnFilter = (key: keyof ColumnFilters, value: string) => {
    setPage(1);
    setColumnFilters((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "sla") {
        if (value === "breached") {
          setActiveCard("overdue");
        } else if (activeCard === "overdue") {
          setActiveCard("total");
        }
      }
      return next;
    });
  };

  const filterOptions = useMemo(() => {
    const categories = new Set<string>();
    const languages = new Set<string>();
    const submittedDates = new Set<string>();
    const reviewers = new Set<string>();

    for (const app of listItems) {
      categories.add(app.category);
      app.languages.forEach((lang) => languages.add(lang));
      submittedDates.add(app.submittedDate);
      reviewers.add(app.reviewer?.name || "Admin");
    }

    return {
      names: [...new Set(listItems.map((app) => app.name))].sort((a, b) =>
        a.localeCompare(b),
      ),
      categories: [...categories].sort((a, b) => a.localeCompare(b)),
      languages: [...languages].sort((a, b) => a.localeCompare(b)),
      submittedDates: [...submittedDates].sort((a, b) => b.localeCompare(a)),
      reviewers: [...reviewers].sort((a, b) => a.localeCompare(b)),
    };
  }, [listItems]);

  const filtered = useMemo(
    () => filterApplications(listItems, query, columnFilters),
    [listItems, query, columnFilters],
  );

  return (
    <section className={styles.dashboard}>
      <div className={`container ${styles.dashboardInner}`}>
        <header className={styles.pageHeader}>
          <div className={styles.pageHeaderText}>
            <h1 className={styles.pageTitle}>
              Expert <span className={styles.accentWord}>Applications</span>
            </h1>
            <p className={styles.pageSubtitle}>
              Review and manage submitted expert applications
            </p>
          </div>
        </header>

        <div className={styles.kpiRow} role="group" aria-label="Filter by status">
          {kpis
            .filter((kpi) => ORDERED_CARD_IDS.includes(kpi.id as any))
            .sort((a, b) => ORDERED_CARD_IDS.indexOf(a.id as any) - ORDERED_CARD_IDS.indexOf(b.id as any))
            .map((kpi) => {
              const Icon = KPI_ICONS[kpi.variant as keyof typeof KPI_ICONS] || Layers;
              const isActive = activeCard === kpi.id;

              return (
                <button
                  key={kpi.id}
                  id={`kpi-card-${kpi.id}`}
                  type="button"
                  className={`${styles.kpiCard} ${isActive ? styles.kpiCardActive : ""}`}
                  onClick={() => handleCardClick(kpi.id)}
                  aria-pressed={isActive}
                >
                  <ChamferCardBorder />
                  <div className={styles.kpiHeader}>
                    <span className={styles.kpiLabel}>{kpi.label}</span>
                    <span className={styles.kpiIconBox}>
                      <Icon size={20} aria-hidden="true" />
                    </span>
                  </div>
                  <p className={styles.kpiValue}>
                    {!ready && (kpi.value === "0" || kpi.value === "00") ? (
                      <span className={styles.skeletonBox} style={{ display: "inline-block", width: 38, height: 30, borderRadius: 4 }} />
                    ) : (
                      String(kpi.value).padStart(2, "0")
                    )}
                  </p>
                </button>
              );
            })}
        </div>

        <div className={styles.filtersCard}>
          <div className={styles.searchWrap}>
            <Search className={styles.searchIcon} size={16} />
            <input
              type="search"
              className={styles.searchInput}
              placeholder="Search by name, category, city, app ID..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search applications"
            />
          </div>
        </div>

        {ready && showAlert && slaAlert.count > 0 && (
          <div className={styles.slaAlert} role="alert">
            <div className={styles.slaAlertContent}>
              <AlertTriangle className={styles.slaAlertIcon} size={20} />
              <p className={styles.slaAlertText}>
                <strong>{slaAlert.count} applications</strong> have exceeded the 48-hour SLA —
                immediate review required. Oldest: {slaAlert.oldestName} ({slaAlert.oldestCategory}) —{" "}
                {slaAlert.oldestHours} hours ago — Risk: {slaAlert.risk}
              </p>
            </div>
            <div className={styles.slaAlertActions}>
              <button
                type="button"
                className={styles.slaAlertBtn}
                onClick={handleReviewOverdue}
              >
                Review Overdue
              </button>
              <button
                type="button"
                className={styles.dismissBtn}
                onClick={() => setShowAlert(false)}
                aria-label="Dismiss alert"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        <div className={styles.tablePanel}>
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.colNum}>#</th>
                  <th className={styles.colApplicant}>
                    <TableHeaderFilter
                      label="Applicant"
                      value={columnFilters.name}
                      onChange={(value) => setColumnFilter("name", value)}
                      options={filterOptions.names.map((name) => ({ value: name, label: name }))}
                      ariaLabel="Filter by applicant name"
                    />
                  </th>
                  <th>
                    <TableHeaderFilter
                      label="Category"
                      value={columnFilters.category}
                      onChange={(value) => setColumnFilter("category", value)}
                      options={filterOptions.categories.map((category) => ({
                        value: category,
                        label: category,
                      }))}
                      ariaLabel="Filter by category"
                    />
                  </th>
                  <th>
                    <TableHeaderFilter
                      label="Languages"
                      value={columnFilters.language}
                      onChange={(value) => setColumnFilter("language", value)}
                      options={filterOptions.languages.map((language) => ({
                        value: language,
                        label: language,
                      }))}
                      ariaLabel="Filter by language"
                    />
                  </th>
                  <th>
                    <TableHeaderFilter
                      label="Submitted"
                      value={columnFilters.submitted}
                      onChange={(value) => setColumnFilter("submitted", value)}
                      options={filterOptions.submittedDates.map((date) => ({
                        value: date,
                        label: date,
                      }))}
                      ariaLabel="Filter by submitted date"
                    />
                  </th>
                  <th>
                    <TableHeaderFilter
                      label="SLA"
                      value={columnFilters.sla}
                      onChange={(value) => setColumnFilter("sla", value)}
                      options={SLA_FILTER_OPTIONS.map((option) => ({
                        value: option.value,
                        label: option.label,
                      }))}
                      ariaLabel="Filter by SLA"
                    />
                  </th>
                  <th className={styles.colStatus}>Status</th>
                  <th>
                    <TableHeaderFilter
                      label="Reviewer"
                      value={columnFilters.reviewer}
                      onChange={(value) => setColumnFilter("reviewer", value)}
                      options={filterOptions.reviewers.map((reviewer) => ({
                        value: reviewer,
                        label: reviewer,
                      }))}
                      ariaLabel="Filter by reviewer"
                    />
                  </th>
                  <th className={styles.colActions}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {!ready ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={`skeleton-${i}`} className={styles.skeletonRow}>
                      <td className={styles.rowNum}>
                        <div className={styles.skeletonBox} style={{ width: 16, height: 16 }} />
                      </td>
                      <td>
                        <div className={styles.applicantCell}>
                          <div className={`${styles.skeletonBox} ${styles.skeletonAvatar}`} />
                          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                            <div className={styles.skeletonBox} style={{ width: 130, height: 14 }} />
                            <div className={styles.skeletonBox} style={{ width: 85, height: 11 }} />
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className={styles.skeletonBox} style={{ width: 88, height: 22, borderRadius: 12 }} />
                      </td>
                      <td>
                        <div className={styles.skeletonBox} style={{ width: 72, height: 22, borderRadius: 12 }} />
                      </td>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          <div className={styles.skeletonBox} style={{ width: 76, height: 13 }} />
                          <div className={styles.skeletonBox} style={{ width: 52, height: 10 }} />
                        </div>
                      </td>
                      <td>
                        <div className={styles.skeletonBox} style={{ width: 68, height: 20, borderRadius: 12 }} />
                      </td>
                      <td>
                        <div className={styles.skeletonBox} style={{ width: 78, height: 22, borderRadius: 12 }} />
                      </td>
                      <td>
                        <div className={styles.skeletonBox} style={{ width: 50, height: 14 }} />
                      </td>
                      <td>
                        <div className={styles.skeletonBox} style={{ width: 70, height: 28, borderRadius: 6 }} />
                      </td>
                    </tr>
                  ))
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={9}>
                      <div className={styles.emptyState}>No applications match your filters.</div>
                    </td>
                  </tr>
                ) : (
                  filtered.map((app, index) => (
                    <tr key={app.id}>
                      <td className={styles.rowNum}>{(pagination.page - 1) * pagination.limit + index + 1}</td>
                      <td>
                        <div className={styles.applicantCell}>
                          <Image
                            src={app.avatar}
                            alt=""
                            width={36}
                            height={36}
                            className={styles.applicantAvatar}
                          />
                          <div>
                            <div className={styles.applicantName}>{app.name}</div>
                            <div className={styles.applicantMeta}>
                              {app.city} · {app.appId}
                              {app.onboardingStep && app.onboardingStep !== "success" && (
                                <> · {ONBOARDING_STEP_LABEL[app.onboardingStep] || app.onboardingStep}</>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className={styles.categoryPill}>
                          {app.category}
                        </span>
                      </td>
                      <td>
                        {app.languages.length > 0 ? (
                          <div className={styles.languagePillList}>
                            {app.languages.map((lang) => (
                              <span key={lang} className={styles.languagePill}>
                                {lang}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className={styles.languageEmpty}>—</span>
                        )}
                      </td>
                      <td>
                        <div className={styles.submittedDate}>{app.submittedDate}</div>
                        <div className={styles.submittedAgo}>{app.submittedAgo}</div>
                      </td>
                      <td>
                        <span className={`${styles.slaBadge} ${slaClass(app.slaStatus)}`}>
                          {app.slaLabel}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`${styles.statusBadge} ${
                            app.isBlacklisted ? styles.statusBlacklisted : STATUS_BADGE_CLASS[app.status]
                          }`}
                        >
                          {app.isBlacklisted ? "Blacklisted" : STATUS_LABEL[app.status]}
                        </span>
                      </td>
                      <td>
                        <span className={styles.reviewerName}>
                          {app.reviewer?.name || "Admin"}
                        </span>
                      </td>
                      <td>
                        <Link href={getAdminReviewHref(app.appId)} className={styles.reviewLink}>
                          <Eye size={14} aria-hidden="true" />
                          Review
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className={styles.pagination}>
            <span className={styles.paginationSummary}>
              {!ready
                ? "Loading applications..."
                : pagination.total === 0
                  ? "No applications"
                  : `Showing ${(pagination.page - 1) * pagination.limit + 1}–${Math.min(pagination.page * pagination.limit, pagination.total)} of ${pagination.total}`}
            </span>
            <div className={styles.paginationActions}>
              <button
                type="button"
                className={styles.paginationButton}
                disabled={!pagination.hasPreviousPage}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Previous
              </button>
              <span className={styles.paginationPage}>
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <button
                type="button"
                className={styles.paginationButton}
                disabled={!pagination.hasNextPage}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
