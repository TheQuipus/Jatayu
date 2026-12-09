"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  Ban,
  CheckCircle2,
  Clock,
  Eye,
  Filter,
  Search,
  UserCheck,
  Users,
  X,
  ShieldAlert,
  IndianRupee,
  Calendar,
  Briefcase,
  MapPin,
  Mail,
  Phone,
  UserX,
  AlertTriangle,
} from "lucide-react";
import problemStyles from "@/components/homepage/Problem.module.css";
import ChamferCardBorder from "@/components/ui/ChamferCardBorder";
import {
  useUserManagement,
} from "@/hooks/useUserManagement";
import type {
  ExpertUser,
  SeekerUser,
  UserStatus,
} from "@/lib/adminUserManagement";
import SuspendConfirmModal from "./SuspendConfirmModal";
import styles from "./UserManagement.module.css";

type UserManagementProps = {
  subSection: "experts" | "seekers";
};

export default function UserManagement({ subSection }: UserManagementProps) {
  const { ready, experts, expertCounts, seekers, seekerCounts, error, updatingId, updateExpertStatus, updateSeekerStatus } = useUserManagement();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  useEffect(() => {
    const paramStatus = new URLSearchParams(window.location.search).get("status");
    if (paramStatus && ["all", "active", "on_hold", "suspended", "flagged", "pending"].includes(paramStatus)) {
      setStatusFilter(paramStatus);
    }
  }, []);
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [expertToSuspend, setExpertToSuspend] = useState<ExpertUser | null>(null);
  const [seekerToSuspend, setSeekerToSuspend] = useState<SeekerUser | null>(null);

  // Expert statistics
  const totalExperts = expertCounts.all ?? experts.length;
  const activeExperts = expertCounts.active ?? experts.filter((e) => e.status === "active").length;
  const onHoldExperts = expertCounts.on_hold ?? experts.filter((e) => e.status === "on_hold").length;
  const suspendedExperts = expertCounts.suspended ?? experts.filter((e) => e.status === "suspended").length;

  // Seeker statistics
  const totalSeekers = seekerCounts.all ?? seekers.length;
  const activeSeekers = seekerCounts.active ?? seekers.filter((s) => s.status === "active").length;
  const suspendedSeekers = seekerCounts.suspended ?? seekers.filter((s) => s.status === "suspended").length;
  const deletedSeekers = seekerCounts.deleted ?? seekers.filter((s) => s.status === "deleted").length;
  const flaggedSeekers = seekerCounts.flagged ?? seekers.filter((s) => s.status === "flagged").length;
  const totalBookingsCount = seekers.reduce((sum, s) => sum + s.totalBookings, 0);

  // Categories list for filter
  const categories = useMemo(() => {
    const set = new Set(experts.map((e) => e.category));
    return Array.from(set);
  }, [experts]);

  // Filtered Experts
  const filteredExperts = useMemo(() => {
    return experts.filter((exp) => {
      const matchSearch =
        search === "" ||
        exp.name.toLowerCase().includes(search.toLowerCase()) ||
        exp.email.toLowerCase().includes(search.toLowerCase()) ||
        exp.phone.includes(search) ||
        (exp.applicationNumber && exp.applicationNumber.toLowerCase().includes(search.toLowerCase())) ||
        exp.category.toLowerCase().includes(search.toLowerCase());

      const matchStatus = statusFilter === "all" || exp.status === statusFilter;
      const matchCat = categoryFilter === "all" || exp.category === categoryFilter;

      return matchSearch && matchStatus && matchCat;
    });
  }, [experts, search, statusFilter, categoryFilter]);

  // Filtered Seekers
  const filteredSeekers = useMemo(() => {
    return seekers.filter((skr) => {
      const matchSearch =
        search === "" ||
        skr.name.toLowerCase().includes(search.toLowerCase()) ||
        skr.email.toLowerCase().includes(search.toLowerCase()) ||
        skr.phone.includes(search) ||
        skr.city.toLowerCase().includes(search.toLowerCase());

      const matchStatus = statusFilter === "all" || skr.status === statusFilter;

      return matchSearch && matchStatus;
    });
  }, [seekers, search, statusFilter]);

  if (!ready) {
    return (
      <section className={styles.dashboard}>
        <div className={`container ${styles.dashboardInner}`}>
          <div className={styles.loadingState}>
            Loading user records...
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className={styles.dashboard}>
      <div className={`container ${styles.dashboardInner}`}>
        {/* Header */}
        <div className={styles.header}>
          <div className={styles.titleGroup}>
            <h1 className={styles.title}>User Management</h1>
            <p className={styles.subtitle}>
              Manage system users, expert providers, seeker accounts, and access permissions.
            </p>
          </div>
        </div>

      {error && <p role="alert">{error}</p>}
      {/* KPI Metrics Bar */}
      {subSection === "experts" ? (
        <div className={styles.metricsGrid} role="group" aria-label="Filter by status">
          {[
            { id: "all", label: "Total", value: totalExperts, icon: Users },
            { id: "active", label: "Active", value: activeExperts, icon: CheckCircle2 },
            { id: "on_hold", label: "On Hold", value: onHoldExperts, icon: Clock },
            { id: "suspended", label: "Suspended", value: suspendedExperts, icon: Ban },
          ].map((kpi) => {
            const Icon = kpi.icon;
            const isActive =
              statusFilter === kpi.id || (kpi.id === "all" && statusFilter === "all");

            return (
              <button
                key={kpi.id}
                type="button"
                className={`${problemStyles.scardMini} ${styles.kpiCard} ${isActive ? problemStyles.active : ""} ${isActive ? styles.kpiCardActive : ""}`}
                onClick={() => setStatusFilter(isActive && kpi.id !== "all" ? "all" : kpi.id)}
                aria-pressed={isActive}
              >
                <ChamferCardBorder />
                <div className={styles.kpiHeader}>
                  <span className={styles.kpiLabel}>{kpi.label}</span>
                  <span className={styles.kpiIconBox}>
                    <Icon size={24} aria-hidden="true" />
                  </span>
                </div>
                <p className={styles.kpiValue}>
                  {String(kpi.value).padStart(2, "0")}
                </p>
              </button>
            );
          })}
        </div>
      ) : (
        <div className={styles.metricsGrid} role="group" aria-label="Filter by status">
          {[
            { id: "all", label: "Total", value: totalSeekers, icon: Users },
            { id: "active", label: "Active", value: activeSeekers, icon: CheckCircle2 },
            { id: "suspended", label: "Suspended", value: suspendedSeekers, icon: Ban },
            { id: "deleted", label: "Deleted", value: deletedSeekers, icon: UserX },
            { id: "flagged", label: "Flagged", value: flaggedSeekers, icon: AlertTriangle },
          ].map((kpi) => {
            const Icon = kpi.icon;
            const isActive =
              statusFilter === kpi.id || (kpi.id === "all" && statusFilter === "all");

            return (
              <button
                key={kpi.id}
                type="button"
                className={`${problemStyles.scardMini} ${styles.kpiCard} ${isActive ? problemStyles.active : ""} ${isActive ? styles.kpiCardActive : ""}`}
                onClick={() => setStatusFilter(isActive && kpi.id !== "all" ? "all" : kpi.id)}
                aria-pressed={isActive}
              >
                <ChamferCardBorder />
                <div className={styles.kpiHeader}>
                  <span className={styles.kpiLabel}>{kpi.label}</span>
                  <span className={styles.kpiIconBox}>
                    <Icon size={24} aria-hidden="true" />
                  </span>
                </div>
                <p className={styles.kpiValue}>
                  {String(kpi.value).padStart(2, "0")}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {/* Control Bar: Search */}
      <div className={styles.controlsCard}>
        <div className={styles.searchWrap}>
          <Search className={styles.searchIcon} size={16} />
          <input
            type="search"
            className={styles.searchInput}
            placeholder={
              subSection === "experts"
                ? "Search experts by name, email, category..."
                : "Search seekers by name, email, phone, city..."
            }
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* Main Table Card */}
      <div className={styles.tableCard}>
        <div className={styles.tableWrapper}>
          {subSection === "experts" ? (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.colNum}>#</th>
                  <th><span className={styles.thFilterSelect}>Expert Name & Contact</span></th>
                  <th><span className={styles.thFilterSelect}>Domain & Specialty</span></th>
                  <th><span className={styles.thFilterSelect}>Status</span></th>
                  <th><span className={styles.thFilterSelect}>Closed SLA</span></th>
                  <th><span className={styles.thFilterSelect}>Last Updated</span></th>
                  <th><span className={styles.thFilterSelect}>Sessions</span></th>
                  <th><span className={styles.thFilterSelect}>Money</span></th>
                  <th><span className={styles.thFilterSelect}>Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {filteredExperts.length === 0 ? (
                  <tr>
                    <td colSpan={9} className={styles.emptyStateCell}>
                      No expert records match the search filter.
                    </td>
                  </tr>
                ) : (
                  filteredExperts.map((exp, index) => (
                    <tr key={exp.id}>
                      <td className={styles.rowNum}>{index + 1}</td>
                      <td>
                        <div className={styles.userCell}>
                          <Image
                            src={exp.avatar}
                            alt={exp.name}
                            width={36}
                            height={36}
                            className={styles.avatar}
                          />
                          <div className={styles.userInfo}>
                            <Link href={`/admin/users/experts/${exp.id}`} className={styles.userName}>
                              {exp.name}
                            </Link>
                            <span className={styles.userEmail}>{exp.email}</span>
                            <span className={styles.userMeta}>
                              {exp.phone ? `${exp.phone} • ` : ""}{exp.city}
                              {exp.applicationNumber ? ` • ${exp.applicationNumber}` : ""}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className={styles.domainCell}>
                          <span className={styles.domainTitle}>{exp.category}</span>
                          <span className={styles.domainSub}>{exp.subCategory}</span>
                        </div>
                      </td>
                      <td>
                        {Boolean(exp.isBlacklisted || exp.status === "blacklisted") ? (
                          <span className={styles.badgeBlacklisted}>Blacklisted</span>
                        ) : exp.status === "active" ? (
                          <span className={styles.badgeActive}>Active</span>
                        ) : exp.status === "on_hold" ? (
                          <span className={styles.badgeHold}>On Hold</span>
                        ) : exp.status === "suspended" ? (
                          <span className={styles.badgeSuspended}>Suspended</span>
                        ) : (
                          <span className={styles.badgeHold}>{exp.status}</span>
                        )}
                      </td>
                      <td>
                        <span className={styles.closedSlaText}>{exp.closedSla || "—"}</span>
                      </td>
                      <td>
                        <span className={styles.lastActiveText}>{exp.lastActive || exp.joinedDate}</span>
                      </td>
                      <td>
                        <span className={styles.sessionsText}>{exp.totalSessions} sessions</span>
                      </td>
                      <td>
                        <span className={styles.earningsText}>
                          ₹{exp.totalEarnings.toLocaleString("en-IN")}
                        </span>
                      </td>
                      <td>
                        <span className={styles.actionMenu}>
                          <Link
                            href={`/admin/users/experts/${exp.id}`}
                            className={styles.actionBtn}
                            title="View Profile Details"
                          >
                            <Eye size={14} /> View
                          </Link>
                          {exp.status === "active" ? (
                            <button
                              type="button"
                              className={`${styles.actionBtn} ${styles.actionBtnDanger}`}
                              onClick={() => setExpertToSuspend(exp)}
                              disabled={updatingId === exp.id}
                              title="Suspend Account"
                            >
                              <Ban size={14} /> Suspend
                            </button>
                          ) : (
                            <button
                              type="button"
                              className={styles.actionBtn}
                              onClick={() => void updateExpertStatus(exp.id, "active")}
                              disabled={updatingId === exp.id}
                              title="Activate Account"
                            >
                              <CheckCircle2 size={14} className={styles.activateIcon} /> Activate
                            </button>
                          )}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.colNum}>#</th>
                  <th><span className={styles.thFilterSelect}>Seeker Name & Contact</span></th>
                  <th><span className={styles.thFilterSelect}>Status</span></th>
                  <th><span className={styles.thFilterSelect}>Last Updated</span></th>
                  <th><span className={styles.thFilterSelect}>Sessions</span></th>
                  <th><span className={styles.thFilterSelect}>Money</span></th>
                  <th><span className={styles.thFilterSelect}>Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {filteredSeekers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className={styles.emptyStateCell}>
                      No seeker records match the search filter.
                    </td>
                  </tr>
                ) : (
                  filteredSeekers.map((skr, index) => (
                    <tr key={skr.id}>
                      <td className={styles.rowNum}>{index + 1}</td>
                      <td>
                        <div className={styles.userCell}>
                          <Image
                            src={skr.avatar || "/assets/img/manportrait.png"}
                            alt={skr.name}
                            width={36}
                            height={36}
                            className={styles.avatar}
                          />
                          <div className={styles.userInfo}>
                            <Link href={`/admin/users/seekers/${skr.id}`} className={styles.userName}>
                              {skr.name}
                            </Link>
                            <span className={styles.userEmail}>{skr.email}</span>
                            <span className={styles.userMeta}>{skr.phone} • {skr.city}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        {skr.status === "active" && <span className={styles.badgeActive}>Active</span>}
                        {skr.status === "pending" && <span className={styles.badgeHold}>Pending</span>}
                        {skr.status === "suspended" && <span className={styles.badgeSuspended}>Suspended</span>}
                        {skr.status === "deleted" && <span className={styles.badgeDeleted}>Deleted</span>}
                        {skr.status === "flagged" && <span className={styles.badgeFlagged}>Flagged</span>}
                      </td>
                      <td>
                        <span className={styles.lastActiveText}>{skr.lastActive ? new Date(skr.lastActive).toLocaleDateString("en-IN") : "Not available"}</span>
                      </td>
                      <td>
                        <span className={styles.sessionsText}>{skr.totalBookings} bookings</span>
                      </td>
                      <td>
                        <span className={styles.spentText}>
                          ₹{skr.totalSpent.toLocaleString("en-IN")}
                        </span>
                      </td>
                      <td>
                        <span className={styles.actionMenu}>
                          <Link
                            href={`/admin/users/seekers/${skr.id}`}
                            className={styles.actionBtn}
                            title="View Profile Details"
                          >
                            <Eye size={14} /> View
                          </Link>
                          {skr.status === "active" ? (
                            <button
                              type="button"
                              className={`${styles.actionBtn} ${styles.actionBtnDanger}`}
                              disabled={Boolean(updatingId)}
                              onClick={() => setSeekerToSuspend(skr)}
                              title="Suspend Account"
                            >
                              <Ban size={14} /> Suspend
                            </button>
                          ) : (() => {
                            const isFullySubmitted = Boolean(skr.onboardingComplete);
                            const canActivate = skr.status === "suspended" || isFullySubmitted;
                            const isActionDisabled = Boolean(updatingId) || skr.status === "deleted" || !canActivate;
                            const tooltipTitle = !canActivate
                              ? "Seeker profile is incomplete (not fully submitted yet)"
                              : skr.status === "suspended"
                              ? "Reactivate Account"
                              : "Activate Account";

                            return (
                              <button
                                type="button"
                                className={`${styles.actionBtn} ${!canActivate ? styles.actionBtnDisabled : ""}`}
                                disabled={isActionDisabled}
                                onClick={() => void updateSeekerStatus(skr.id, "active")}
                                title={tooltipTitle}
                              >
                                <CheckCircle2 size={14} className={styles.activateIcon} /> Activate
                              </button>
                            );
                          })()}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>

    {expertToSuspend && (
      <SuspendConfirmModal
        userType="expert"
        name={expertToSuspend.name}
        appId={expertToSuspend.applicationNumber}
        onCancel={() => setExpertToSuspend(null)}
        onConfirm={async () => {
          const targetId = expertToSuspend.id;
          setExpertToSuspend(null);
          await updateExpertStatus(targetId, "suspended");
        }}
      />
    )}

    {seekerToSuspend && (
      <SuspendConfirmModal
        userType="seeker"
        name={seekerToSuspend.name}
        onCancel={() => setSeekerToSuspend(null)}
        onConfirm={async () => {
          const targetId = seekerToSuspend.id;
          setSeekerToSuspend(null);
          await updateSeekerStatus(targetId, "suspended");
        }}
      />
    )}
  </section>
  );
}
