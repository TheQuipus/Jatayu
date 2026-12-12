"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useMemo, useRef, useCallback, type ReactNode } from "react";
import {
  Bookmark,
  CalendarDays,
  Compass,
  Headphones,
  Home,
  LogOut,
  Menu,
  Ticket,
  User,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from "lucide-react";
import NotificationPanel from "@/components/seeker/NotificationPanel";
import RealtimeNotificationToast from "@/components/ui/RealtimeNotificationToast";
import { SeekerShellContext } from "@/components/seeker/SeekerShellContext";
import { MAIN_NAV, PROFILE_NAV, QUICK_LINKS, SEEKER_PROFILE } from "@/lib/seekerDashboard";
import {
  fetchSeekerProfileData,
  formatCategoryLabel,
  getStoredSeekerProfile,
  SEEKER_PROFILE_UPDATED_EVENT,
} from "@/lib/seekerProfileApi";
import { clearSeekerAuthSession } from "@/lib/seekerAuth";
import { getSeekerToken, seekerLogout } from "@/lib/api";
import { useSeekerIdleTimeout } from "@/hooks/useSeekerIdleTimeout";
import { useAutoHideSidebar } from "@/hooks/useAutoHideSidebar";
import SeekerIdleWarningModal from "@/components/seeker/SeekerIdleWarningModal";
import { triggerSeekerSessionLogout } from "@/lib/seekerIdleSession";
import {
  getMySupportSummary,
  MY_SUPPORT_TICKETS_UPDATED_EVENT,
} from "@/lib/supportApi";
import styles from "./SeekerShell.module.css";

const NAV_ICONS = {
  home: Home,
  discover: Compass,
  bookings: CalendarDays,
  profile: User,
  tickets: Ticket,
  support: Headphones,
  saved: Bookmark,
} as const;

function isNavItemActive(id: string, pathname: string, href: string, currentHash: string): boolean {
  const parts = href.split("#");
  const baseHref = parts[0];
  const itemHash = parts[1] ? `#${parts[1]}` : "";
  const normalize = (p: string) => p.endsWith("/") ? p : `${p}/`;
  const normPathname = normalize(pathname);
  const normBaseHref = normalize(baseHref);

  if (id === "home") return normPathname === "/seeker/dashboard/" && (!currentHash || currentHash === "#profile");
  if (id === "discover") {
    return normPathname.startsWith("/seeker/discover/") || normPathname.startsWith("/seeker/expert/");
  }
  if (id === "bookings") return normPathname.startsWith("/seeker/bookings/");
  if (id === "profile") return normPathname.startsWith("/seeker/profile/");
  if (id === "saved") return normPathname.startsWith("/seeker/bookmark/");
  if (id === "support") return normPathname.startsWith("/seeker/support/");

  if (itemHash) {
    return normPathname === normBaseHref && currentHash === itemHash;
  }

  return normPathname === normBaseHref;
}

type SeekerShellProps = {
  children: ReactNode;
};

export default function SeekerShell({ children }: SeekerShellProps) {
  const pathname = usePathname();
  const [breadcrumbs, setBreadcrumbs] = useState<ReactNode | null>(null);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem("seeker_sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });
  const [currentHash, setCurrentHash] = useState("");
  const [supportResponseCount, setSupportResponseCount] = useState(0);
  const {
    idleTimeoutMinutes,
    warningOpen,
    remainingSeconds,
    isExtending,
    staySignedIn,
    logoutNow,
  } = useSeekerIdleTimeout();
  const [openPathname, setOpenPathname] = useState<string | null>(null);
  const isMobileOpen = openPathname === pathname;
  const [isTabletHidden, setIsTabletHidden] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [isCompactViewport, setIsCompactViewport] = useState(false);
  const isTabletViewport = isCompactViewport && !isMobileViewport;
  const sidebarRef = useRef<HTMLElement>(null);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  const mobileCloseRef = useRef<HTMLButtonElement>(null);
  const tabletCollapseRef = useRef<HTMLButtonElement>(null);
  const shellContext = useMemo(() => ({ setBreadcrumbs }), []);

  const { isHoverRailEnabled, isRailExpanded, toggleManual, sidebarHandlers } =
    useAutoHideSidebar({
      sidebarRef,
      disabled: isCompactViewport,
    });
  const effectiveCollapsed = isCompactViewport
    ? false
    : isHoverRailEnabled
      ? !isRailExpanded
      : isCollapsed;

  const closeMobileMenu = useCallback((returnFocus = false) => {
    setOpenPathname(null);
    if (returnFocus) {
      requestAnimationFrame(() => {
        mobileToggleRef.current?.focus();
      });
    }
  }, []);

  const handleToggleTabletSidebar = useCallback(() => {
    setIsTabletHidden((prev) => {
      const next = !prev;
      requestAnimationFrame(() => {
        if (next) {
          mobileToggleRef.current?.focus();
        } else {
          tabletCollapseRef.current?.focus();
        }
      });
      return next;
    });
  }, []);

  useEffect(() => {
    const mobileMq = window.matchMedia("(max-width: 767px)");
    const compactMq = window.matchMedia("(max-width: 1023px)");
    const syncViewport = () => {
      setIsMobileViewport(mobileMq.matches);
      setIsCompactViewport(compactMq.matches);
      if (!mobileMq.matches) {
        setOpenPathname(null);
      }
    };
    syncViewport();
    mobileMq.addEventListener("change", syncViewport);
    compactMq.addEventListener("change", syncViewport);
    return () => {
      mobileMq.removeEventListener("change", syncViewport);
      compactMq.removeEventListener("change", syncViewport);
    };
  }, []);

  useEffect(() => {
    if (!isMobileOpen || !isMobileViewport) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    requestAnimationFrame(() => {
      mobileCloseRef.current?.focus();
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeMobileMenu(true);
        return;
      }

      if (e.key === "Tab" && sidebarRef.current) {
        const focusables = sidebarRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMobileOpen, isMobileViewport, closeMobileMenu]);

  const handleToggleCollapse = () => {
    if (isHoverRailEnabled) {
      toggleManual();
      return;
    }
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("seeker_sidebar_collapsed", String(next));
      } catch {}
      return next;
    });
  };

  const [profile, setProfile] = useState({
    name: SEEKER_PROFILE.name,
    avatar: SEEKER_PROFILE.avatar,
    category: "",
    isPro: SEEKER_PROFILE.isPro,
  });
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);

  const initials = useMemo(() => {
    const parts = (profile.name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "";
    return parts.slice(0, 2).map((p) => p[0]).join("").toUpperCase();
  }, [profile.name]);

  const hasValidPhoto = Boolean(
    profile.avatar &&
      profile.avatar.trim() &&
      profile.avatar !== "/assets/img/profile-placeholder.svg" &&
      failedAvatar !== profile.avatar,
  );

  useEffect(() => {
    const handleUpdate = () => {
      const stored = getStoredSeekerProfile();
      setProfile({
        name: stored.name || SEEKER_PROFILE.name,
        avatar: stored.avatar || SEEKER_PROFILE.avatar,
        category: stored.category || "",
        isPro: stored.isPro ?? SEEKER_PROFILE.isPro,
      });
    };

    handleUpdate();

    void fetchSeekerProfileData()
      .then((saved) => {
        setProfile({
          name: saved.name || SEEKER_PROFILE.name,
          avatar: saved.avatar || SEEKER_PROFILE.avatar,
          category: saved.category || "",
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

  useEffect(() => {
    setCurrentHash(window.location.hash);
    const handleHashChange = () => {
      setCurrentHash(window.location.hash);
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => {
      window.removeEventListener("hashchange", handleHashChange);
    };
  }, []);

  useEffect(() => {
    if (!getSeekerToken()) return;
    let active = true;

    const refreshSupportBadge = () => {
      if (!getSeekerToken()) return;
      getMySupportSummary("/seeker/support/", { passive: true })
        .then((res) => {
          if (active) setSupportResponseCount(res.responseReceivedCount);
        })
        .catch(() => {});
    };

    refreshSupportBadge();
    window.addEventListener("focus", refreshSupportBadge);
    window.addEventListener(MY_SUPPORT_TICKETS_UPDATED_EVENT, refreshSupportBadge);
    window.addEventListener("jatayu:notification", refreshSupportBadge);

    return () => {
      active = false;
      window.removeEventListener("focus", refreshSupportBadge);
      window.removeEventListener(MY_SUPPORT_TICKETS_UPDATED_EVENT, refreshSupportBadge);
      window.removeEventListener("jatayu:notification", refreshSupportBadge);
    };
  }, []);

  const handleLogout = () => {
    void seekerLogout().finally(() => {
      clearSeekerAuthSession();
      triggerSeekerSessionLogout("manual");
    });
  };

  return (
    <SeekerShellContext.Provider value={shellContext}>
      <RealtimeNotificationToast />
      <SeekerIdleWarningModal
        isOpen={warningOpen}
        remainingSeconds={remainingSeconds}
        idleTimeoutMinutes={idleTimeoutMinutes}
        isExtending={isExtending}
        onStaySignedIn={staySignedIn}
        onLogoutNow={logoutNow}
      />
      <div className={`${styles.shell} ${effectiveCollapsed ? styles.shellCollapsed : ""}`.trim()}>
        {isMobileOpen && (
          <div
            className={styles.mobileBackdrop}
            aria-hidden="true"
            onClick={() => closeMobileMenu(true)}
          />
        )}
        <aside
          id="seeker-mobile-sidebar"
          ref={sidebarRef}
          className={`${styles.sidebar} ${effectiveCollapsed ? styles.sidebarCollapsed : ""} ${isMobileOpen ? styles.sidebarOpen : ""} ${isTabletViewport && isTabletHidden ? styles.sidebarTabletHidden : ""}`.trim()}
          aria-label="Seeker navigation"
          role={isMobileViewport && isMobileOpen ? "dialog" : undefined}
          aria-modal={isMobileViewport && isMobileOpen ? true : undefined}
          inert={isTabletViewport && isTabletHidden ? true : undefined}
          {...sidebarHandlers}
        >
          <div
            className={`${styles.brandContainer} ${
              effectiveCollapsed ? styles.brandContainerCollapsed : ""
            }`}
          >
            <Link
              href="/seeker/dashboard"
              className={`${styles.brand} ${effectiveCollapsed ? styles.brandCollapsed : ""}`}
              title="Jatayu"
              onClick={() => setOpenPathname(null)}
            >
              <span className={styles.brandMark} aria-hidden="true">
                J
              </span>
              {!effectiveCollapsed && <span className={styles.brandText}>Jatayu</span>}
            </Link>
            <button
              type="button"
              className={`${styles.collapseBtn} ${
                effectiveCollapsed ? styles.collapseBtnCollapsed : ""
              }`}
              onClick={handleToggleCollapse}
              aria-label={effectiveCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={effectiveCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {effectiveCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
            <button
              ref={tabletCollapseRef}
              type="button"
              className={styles.tabletCollapseBtn}
              onClick={handleToggleTabletSidebar}
              aria-label="Hide navigation sidebar"
              aria-expanded={!isTabletHidden}
              aria-controls="seeker-mobile-sidebar"
              title="Hide sidebar"
            >
              <PanelLeftClose size={16} aria-hidden="true" />
            </button>
            <button
              ref={mobileCloseRef}
              type="button"
              className={styles.mobileCloseBtn}
              onClick={() => closeMobileMenu(true)}
              aria-label="Close navigation menu"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <nav className={styles.navSection} aria-label="Main">
            {MAIN_NAV.map((item) => {
              const Icon = NAV_ICONS[item.id as keyof typeof NAV_ICONS] ?? Home;
              const isActive = isNavItemActive(item.id, pathname, item.href, currentHash);

              return (
                <Link
                  key={item.id}
                  href={item.href}
                  className={`${styles.navLink} ${isActive ? styles.navLinkActive : ""}`}
                  title={effectiveCollapsed ? item.label : undefined}
                  onClick={() => setOpenPathname(null)}
                >
                  <Icon size={16} aria-hidden="true" />
                  {!effectiveCollapsed && <span className={styles.navLabelText}>{item.label}</span>}
                  {!effectiveCollapsed && item.badge ? <span className={styles.navBadge}>{item.badge}</span> : null}
                </Link>
              );
            })}
          </nav>

          {!effectiveCollapsed && <div className={styles.navLabel}>Quick Links</div>}
          <nav className={styles.navSection} aria-label="Quick links">
            {QUICK_LINKS.map((item) => {
              const Icon = NAV_ICONS[item.id as keyof typeof NAV_ICONS] ?? Bookmark;

              return (
                <Link
                  key={item.id}
                  href={item.href}
                  className={`${styles.navLink} ${isNavItemActive(item.id, pathname, item.href, currentHash) ? styles.navLinkActive : ""
                    }`}
                  title={effectiveCollapsed ? item.label : undefined}
                  onClick={() => setOpenPathname(null)}
                >
                  <Icon size={16} aria-hidden="true" />
                  {!effectiveCollapsed && <span className={styles.navLabelText}>{item.label}</span>}
                  {!effectiveCollapsed && item.id === "support" && supportResponseCount > 0 ? (
                    <span className={`${styles.navBadge} ${styles.navBadgeRed}`}>
                      {supportResponseCount > 99 ? "99+" : supportResponseCount}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>

          <div
            className={`${styles.userCard} ${
              effectiveCollapsed ? styles.userCardCollapsed : ""
            }`}
          >
            <Link
              href={PROFILE_NAV.href}
              className={`${styles.userAvatarLink} ${
                effectiveCollapsed ? styles.userAvatarLinkCollapsed : ""
              }`}
              title={profile.name}
              onClick={() => setOpenPathname(null)}
            >
              {hasValidPhoto ? (
                profile.avatar.startsWith("blob:") || profile.avatar.startsWith("data:") ? (
                  <img
                    src={profile.avatar}
                    alt={profile.name}
                    className={styles.userAvatar}
                    style={{ width: 36, height: 36, borderRadius: "50%", objectFit: "cover" }}
                    onError={() => setFailedAvatar(profile.avatar)}
                  />
                ) : (
                  <Image
                    src={profile.avatar}
                    alt={profile.name}
                    width={36}
                    height={36}
                    className={styles.userAvatar}
                    onError={() => setFailedAvatar(profile.avatar)}
                  />
                )
              ) : initials ? (
                <div className={styles.userAvatarInitials} aria-hidden="true">
                  {initials}
                </div>
              ) : (
                <div className={styles.userAvatarPlaceholder} aria-hidden="true">
                  <User size={18} />
                </div>
              )}
            </Link>
            {!effectiveCollapsed && (
              <Link
                href={PROFILE_NAV.href}
                className={styles.userMeta}
                onClick={() => setOpenPathname(null)}
              >
                <span className={styles.userName}>{profile.name}</span>
                <span className={styles.userRole}>
                  {formatCategoryLabel(profile.category)}
                </span>
              </Link>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className={`${styles.userMenuBtn} ${
                effectiveCollapsed ? styles.userMenuBtnCollapsed : ""
              }`}
              aria-label="Logout"
              title="Logout"
            >
              <LogOut size={effectiveCollapsed ? 18 : 20} aria-hidden="true" />
            </button>
          </div>
        </aside>

        <div className={styles.main}>
          <div className={`section-grid-wrap ${styles.gridWrap}`}>
            {(!pathname?.startsWith("/seeker/expert/") || pathname?.includes("/checkout")) && (
              <div className="section-grid-lines" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
                <span />
              </div>
            )}

            <div className={styles.topBar}>
              <div className="container">
                <div className={styles.topBarInner}>
                  <div
                    className={`${styles.topBarLeft} ${
                      isTabletViewport && isTabletHidden ? styles.topBarLeftTabletVisible : ""
                    }`.trim()}
                  >
                    <button
                      ref={mobileToggleRef}
                      type="button"
                      className={styles.mobileMenuBtn}
                      onClick={() => {
                        if (isMobileViewport) {
                          setOpenPathname((prev) => (prev === pathname ? null : pathname));
                        } else {
                          handleToggleTabletSidebar();
                        }
                      }}
                      aria-label={
                        isMobileViewport
                          ? isMobileOpen
                            ? "Close navigation menu"
                            : "Open navigation menu"
                          : isTabletHidden
                            ? "Show navigation sidebar"
                            : "Hide navigation sidebar"
                      }
                      aria-expanded={isMobileViewport ? isMobileOpen : !isTabletHidden}
                      aria-controls="seeker-mobile-sidebar"
                    >
                      <Menu size={20} aria-hidden="true" />
                    </button>
                    <Link
                      href="/seeker/dashboard"
                      className={styles.mobileBrand}
                      title="Jatayu"
                    >
                      <span className={styles.brandMark} aria-hidden="true">
                        J
                      </span>
                      <span className={styles.brandText}>Jatayu</span>
                    </Link>
                  </div>
                  <div className={styles.breadcrumbsSlot}>{breadcrumbs}</div>
                  <NotificationPanel />
                </div>
              </div>
            </div>

            <div className={styles.content}>{children}</div>
          </div>
        </div>
      </div>
    </SeekerShellContext.Provider>
  );
}
