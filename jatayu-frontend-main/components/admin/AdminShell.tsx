"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  CalendarCheck,
  ChevronDown,
  Headphones,
  IndianRupee,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  UserCheck,
  Users,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from "lucide-react";
import NotificationPanel from "@/components/seeker/NotificationPanel";
import RealtimeNotificationToast from "@/components/ui/RealtimeNotificationToast";
import {
  ADMIN_CATEGORIES_HREF,
  ADMIN_CATEGORIES_PATH_PREFIXES,
  ADMIN_DASHBOARD_HREF,
  ADMIN_EXPERT_PATH_PREFIXES,
  ADMIN_FINANCE_HREF,
  ADMIN_FINANCE_COMMISSIONS_HREF,
  ADMIN_FINANCE_DISCOUNTS_HREF,
  ADMIN_FINANCE_GMV_HREF,
  ADMIN_FINANCE_PAYOUTS_HREF,
  ADMIN_FINANCE_REFUNDS_HREF,
  ADMIN_FINANCE_TAXES_HREF,
  ADMIN_FINANCE_TRANSACTIONS_HREF,
  ADMIN_NAV,
  ADMIN_SESSION_TYPES_HREF,
  ADMIN_SESSIONS_HREF,
  ADMIN_SESSIONS_PATH_PREFIXES,
  ADMIN_SETTINGS_HREF,
  ADMIN_SUPPORT_HREF,
  ADMIN_SUPPORT_PATH_PREFIXES,
  type AdminNavItem,
} from "@/lib/adminDashboard";
import {
  ADMIN_SUPPORT_UPDATED_EVENT,
  getAdminSupportNeedsAttentionCount,
} from "@/lib/adminSupportApi";
import {
  adminLogout,
  getAdminApplicationStats,
  getAdminMe,
  type AdminAuthUser,
} from "@/lib/api";
import { useAdminIdleTimeout } from "@/hooks/useAdminIdleTimeout";
import { useAutoHideSidebar } from "@/hooks/useAutoHideSidebar";
import AdminIdleWarningModal from "@/components/admin/AdminIdleWarningModal";
import { triggerAdminSessionLogout } from "@/lib/adminIdleSession";
import {
  SETTINGS_SECTIONS,
  getSettingsSectionHref,
} from "@/lib/adminSettings";
import styles from "./AdminShell.module.css";

const NAV_ICONS = {
  dashboard: LayoutDashboard,
  expert: UserCheck,
  categories: Layers,
  sessions: CalendarCheck,
  support: Headphones,
} as const;

type AdminShellProps = {
  children: ReactNode;
};

function normalizeAdminPath(path: string): string {
  const trimmed = path.replace(/\/$/, "");
  return trimmed || "/";
}

function isNavActive(pathname: string, itemId: string, href: string): boolean {
  const path = normalizeAdminPath(pathname);
  const normalizedHref = normalizeAdminPath(href);

  if (itemId === "dashboard") {
    return path === normalizeAdminPath(ADMIN_DASHBOARD_HREF);
  }

  if (itemId === "expert") {
    return ADMIN_EXPERT_PATH_PREFIXES.some((prefix) => path.startsWith(prefix));
  }

  if (itemId === "sessions") {
    return ADMIN_SESSIONS_PATH_PREFIXES.some((prefix) => path.startsWith(prefix));
  }

  if (itemId === "categories") {
    return ADMIN_CATEGORIES_PATH_PREFIXES.some((prefix) => path.startsWith(prefix));
  }

  if (itemId === "support") {
    return ADMIN_SUPPORT_PATH_PREFIXES.some((prefix) => path.startsWith(prefix));
  }

  return path.startsWith(normalizedHref);
}

function NavLink({
  item,
  pathname,
  isCollapsed,
  onNavigate,
}: {
  item: AdminNavItem;
  pathname: string;
  isCollapsed?: boolean;
  onNavigate?: () => void;
}) {
  const Icon = NAV_ICONS[item.id as keyof typeof NAV_ICONS] ?? LayoutDashboard;
  const active = isNavActive(pathname, item.id, item.href);
  const badgeClass =
    item.badgeVariant === "red"
      ? styles.navBadgeRed
      : "";

  return (
    <Link
      href={item.href}
      className={`${styles.navLink} ${active ? styles.navLinkActive : ""}`}
      title={isCollapsed ? item.label : undefined}
      onClick={onNavigate}
    >
      <Icon size={16} aria-hidden="true" />
      {!isCollapsed && <span className={styles.navLabelText}>{item.label}</span>}
      {!isCollapsed && (item.badge ? (
        <span className={`${styles.navBadge} ${badgeClass}`}>{item.badge}</span>
      ) : item.badgeLabel ? (
        <span className={`${styles.navBadge} ${badgeClass}`}>{item.badgeLabel}</span>
      ) : null)}
    </Link>
  );
}

const subscribeNoop = () => () => {};

function UserManagementNavGroup({
  pathname,
  isCollapsed,
  onNavigate,
}: {
  pathname: string;
  isCollapsed?: boolean;
  onNavigate?: () => void;
}) {
  const path = normalizeAdminPath(pathname);
  const usersActive = path.startsWith("/admin/users");
  const [toggleOverride, setToggleOverride] = useState<{ path: string; expanded: boolean } | null>(
    null,
  );
  const expanded =
    toggleOverride && toggleOverride.path === path ? toggleOverride.expanded : usersActive;

  const isExpertActive =
    path === "/admin/users/experts" ||
    path.startsWith("/admin/users/experts/") ||
    path === "/admin/users/expert" ||
    path.startsWith("/admin/users/expert/");

  const isSeekerActive =
    path === "/admin/users/seekers" ||
    path.startsWith("/admin/users/seekers/") ||
    path === "/admin/users/seeker" ||
    path.startsWith("/admin/users/seeker/");

  return (
    <div className={styles.navGroup}>
      <button
        type="button"
        className={`${styles.navLink} ${styles.navLinkToggle} ${usersActive || expanded ? styles.navLinkParentActive : ""
          }`}
        onClick={() => setToggleOverride({ path, expanded: !expanded })}
        aria-expanded={expanded}
        aria-controls="admin-users-subnav"
        title={isCollapsed ? "User Management" : undefined}
      >
        <Users size={16} aria-hidden="true" />
        {!isCollapsed && <span className={styles.navLabelText}>User Management</span>}
        {!isCollapsed && (
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={`${styles.navChevron} ${expanded ? styles.navChevronOpen : ""}`}
          />
        )}
      </button>
      {!isCollapsed && expanded ? (
        <div
          id="admin-users-subnav"
          className={styles.navSubList}
          role="group"
          aria-label="User Management sections"
        >
          <Link
            href="/admin/users/experts"
            className={`${styles.navSubLink} ${isExpertActive ? styles.navSubLinkActive : ""}`}
            onClick={onNavigate}
          >
            Expert
          </Link>
          <Link
            href="/admin/users/seekers"
            className={`${styles.navSubLink} ${isSeekerActive ? styles.navSubLinkActive : ""}`}
            onClick={onNavigate}
          >
            Seeker
          </Link>
        </div>
      ) : null}
    </div>
  );
}

function CategoryManagementNavGroup({
  pathname,
  isCollapsed,
  onNavigate,
}: {
  pathname: string;
  isCollapsed?: boolean;
  onNavigate?: () => void;
}) {
  const path = normalizeAdminPath(pathname);
  const categoriesActive =
    path === normalizeAdminPath(ADMIN_CATEGORIES_HREF) ||
    path.startsWith(`${normalizeAdminPath(ADMIN_CATEGORIES_HREF)}/`);
  const sessionTypesActive =
    path === normalizeAdminPath(ADMIN_SESSION_TYPES_HREF) ||
    path.startsWith(`${normalizeAdminPath(ADMIN_SESSION_TYPES_HREF)}/`);
  const groupActive = categoriesActive || sessionTypesActive;

  const [toggleOverride, setToggleOverride] = useState<{ path: string; expanded: boolean } | null>(
    null,
  );
  const expanded =
    toggleOverride && toggleOverride.path === path ? toggleOverride.expanded : groupActive;

  return (
    <div className={styles.navGroup}>
      <button
        type="button"
        className={`${styles.navLink} ${styles.navLinkToggle} ${groupActive || expanded ? styles.navLinkParentActive : ""}`}
        onClick={() => setToggleOverride({ path, expanded: !expanded })}
        aria-expanded={expanded}
        aria-controls="admin-categories-subnav"
        title={isCollapsed ? "Category Management" : undefined}
      >
        <Layers size={16} aria-hidden="true" />
        {!isCollapsed && <span className={styles.navLabelText}>Category Management</span>}
        {!isCollapsed && (
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={`${styles.navChevron} ${expanded ? styles.navChevronOpen : ""}`}
          />
        )}
      </button>
      {!isCollapsed && expanded ? (
        <div
          id="admin-categories-subnav"
          className={styles.navSubList}
          role="group"
          aria-label="Category Management sections"
        >
          <Link
            href={ADMIN_CATEGORIES_HREF}
            className={`${styles.navSubLink} ${categoriesActive ? styles.navSubLinkActive : ""}`}
            aria-current={categoriesActive ? "page" : undefined}
            onClick={onNavigate}
          >
            Professional Categories
          </Link>
          <Link
            href={ADMIN_SESSION_TYPES_HREF}
            className={`${styles.navSubLink} ${sessionTypesActive ? styles.navSubLinkActive : ""}`}
            aria-current={sessionTypesActive ? "page" : undefined}
            onClick={onNavigate}
          >
            Session Types
          </Link>
        </div>
      ) : null}
    </div>
  );
}

const FINANCE_SUB_ITEMS = [
  { href: ADMIN_FINANCE_GMV_HREF, label: "GMV & Financial Reports", shortLabel: "GMV" },
  { href: ADMIN_FINANCE_REFUNDS_HREF, label: "Refund Management", shortLabel: "Ref" },
  { href: ADMIN_FINANCE_TRANSACTIONS_HREF, label: "Payment Transactions", shortLabel: "Txn" },
  { href: ADMIN_FINANCE_PAYOUTS_HREF, label: "Payout Management", shortLabel: "Pay" },
  { href: ADMIN_FINANCE_DISCOUNTS_HREF, label: "Discount Management", shortLabel: "Disc" },
  { href: ADMIN_FINANCE_COMMISSIONS_HREF, label: "Commission Management", shortLabel: "Comm" },
  { href: ADMIN_FINANCE_TAXES_HREF, label: "Tax Management", shortLabel: "Tax" },
] as const;

function FinanceNavGroup({
  pathname,
  isCollapsed,
  onNavigate,
}: {
  pathname: string;
  isCollapsed?: boolean;
  onNavigate?: () => void;
}) {
  const path = normalizeAdminPath(pathname);
  const financeOverviewActive = path === normalizeAdminPath(ADMIN_FINANCE_HREF);
  const financeChildActive = FINANCE_SUB_ITEMS.some(
    (item) => path === normalizeAdminPath(item.href) || path.startsWith(`${normalizeAdminPath(item.href)}/`),
  );
  const financeActive = financeOverviewActive || financeChildActive;

  const [isSubmenuOpen, setIsSubmenuOpen] = useState<boolean>(() => financeActive);
  const prevPathRef = useRef(path);

  useEffect(() => {
    if (prevPathRef.current !== path) {
      prevPathRef.current = path;
      if (!financeActive) {
        setIsSubmenuOpen(false);
      } else if (financeChildActive) {
        setIsSubmenuOpen(true);
      }
    }
  }, [path, financeActive, financeChildActive]);

  return (
    <div className={styles.navGroup}>
      <div
        className={`${styles.navLink} ${styles.navSplitRow} ${
          financeOverviewActive
            ? styles.navLinkActive
            : financeChildActive
              ? styles.navLinkParentActive
              : ""
        }`.trim()}
      >
        <Link
          href={ADMIN_FINANCE_HREF}
          className={styles.navSplitLink}
          aria-current={financeOverviewActive ? "page" : undefined}
          title={isCollapsed ? "Finance & Payouts" : undefined}
          onClick={() => {
            setIsSubmenuOpen(true);
            onNavigate?.();
          }}
        >
          <IndianRupee size={16} aria-hidden="true" />
          {!isCollapsed && <span className={styles.navLabelText}>Finance &amp; Payouts</span>}
        </Link>
        {!isCollapsed && (
          <button
            type="button"
            className={styles.navSplitChevronBtn}
            onClick={(e) => {
              e.stopPropagation();
              setIsSubmenuOpen((prev) => !prev);
            }}
            aria-expanded={isSubmenuOpen}
            aria-controls="admin-finance-subnav"
            aria-label={isSubmenuOpen ? "Collapse Finance & Payouts submenu" : "Expand Finance & Payouts submenu"}
          >
            <ChevronDown
              size={16}
              aria-hidden="true"
              className={`${styles.navChevron} ${isSubmenuOpen ? styles.navChevronOpen : ""}`}
            />
          </button>
        )}
      </div>

      {!isCollapsed && isSubmenuOpen ? (
        <div
          id="admin-finance-subnav"
          className={styles.navSubList}
          role="group"
          aria-label="Finance and Payouts sections"
        >
          {FINANCE_SUB_ITEMS.map((sub) => {
            const subPath = normalizeAdminPath(sub.href);
            const subActive = path === subPath || path.startsWith(`${subPath}/`);
            return (
              <Link
                key={sub.href}
                href={sub.href}
                className={`${styles.navSubLink} ${subActive ? styles.navSubLinkActive : ""}`}
                aria-current={subActive ? "page" : undefined}
                onClick={onNavigate}
              >
                {sub.label}
              </Link>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function SettingsNavGroup({
  pathname,
  isCollapsed,
  onNavigate,
}: {
  pathname: string;
  isCollapsed?: boolean;
  onNavigate?: () => void;
}) {
  const path = normalizeAdminPath(pathname);
  const settingsActive = path.startsWith(normalizeAdminPath(ADMIN_SETTINGS_HREF));
  const [toggleOverride, setToggleOverride] = useState<{ path: string; expanded: boolean } | null>(
    null,
  );
  const expanded =
    toggleOverride && toggleOverride.path === path ? toggleOverride.expanded : settingsActive;

  return (
    <div className={styles.navGroup}>
      <button
        type="button"
        className={`${styles.navLink} ${styles.navLinkToggle} ${settingsActive || expanded ? styles.navLinkParentActive : ""
          }`}
        onClick={() => setToggleOverride({ path, expanded: !expanded })}
        aria-expanded={expanded}
        aria-controls="admin-settings-subnav"
        title={isCollapsed ? "Settings" : undefined}
      >
        <Settings size={16} aria-hidden="true" />
        {!isCollapsed && <span className={styles.navLabelText}>Settings</span>}
        {!isCollapsed && (
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={`${styles.navChevron} ${expanded ? styles.navChevronOpen : ""}`}
          />
        )}
      </button>
      {!isCollapsed && expanded ? (
        <div
          id="admin-settings-subnav"
          className={styles.navSubList}
          role="group"
          aria-label="Settings sections"
        >
          {SETTINGS_SECTIONS.map((section) => {
            const href = getSettingsSectionHref(section.id);
            const subActive = path === normalizeAdminPath(href);

            return (
              <Link
                key={section.id}
                href={href}
                className={`${styles.navSubLink} ${subActive ? styles.navSubLinkActive : ""}`}
                aria-current={subActive ? "page" : undefined}
                onClick={onNavigate}
              >
                {section.label}
              </Link>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export default function AdminShell({ children }: AdminShellProps) {
  const pathname = usePathname();
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [openPathname, setOpenPathname] = useState<string | null>(null);
  const isMobileOpen = openPathname === pathname;
  const [isTabletHidden, setIsTabletHidden] = useState(true);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [isCompactViewport, setIsCompactViewport] = useState(false);
  const isTabletViewport = isCompactViewport && !isMobileViewport;
  const sidebarRef = useRef<HTMLElement>(null);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  const mobileCloseRef = useRef<HTMLButtonElement>(null);
  const tabletCollapseRef = useRef<HTMLButtonElement>(null);
  const [adminUser, setAdminUser] = useState<AdminAuthUser | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [openSupportCount, setOpenSupportCount] = useState(0);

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
  const handleToggleSidebar = useCallback(() => {
    if (isHoverRailEnabled) {
      toggleManual();
    } else {
      setIsCollapsed((prev) => !prev);
    }
  }, [isHoverRailEnabled, toggleManual]);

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
    const compactMq = window.matchMedia("(max-width: 1023.98px)");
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
  const {
    idleTimeoutMinutes,
    warningOpen,
    remainingSeconds,
    isExtending,
    staySignedIn,
    logoutNow,
  } = useAdminIdleTimeout();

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
    let active = true;

    getAdminApplicationStats()
      .then((counts) => {
        if (active) setPendingCount(counts.pending ?? 0);
      })
      .catch(() => {
        if (active) setPendingCount(0);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    const refreshNeedsAttentionCount = () => {
      getAdminSupportNeedsAttentionCount()
        .then((count) => {
          if (active) setOpenSupportCount(count);
        })
        .catch(() => {
          if (active) setOpenSupportCount(0);
        });
    };

    refreshNeedsAttentionCount();
    window.addEventListener(ADMIN_SUPPORT_UPDATED_EVENT, refreshNeedsAttentionCount);
    window.addEventListener("focus", refreshNeedsAttentionCount);

    return () => {
      active = false;
      window.removeEventListener(ADMIN_SUPPORT_UPDATED_EVENT, refreshNeedsAttentionCount);
      window.removeEventListener("focus", refreshNeedsAttentionCount);
    };
  }, []);

  const navItems = ADMIN_NAV.map((item) =>
    item.id === "expert" && mounted && pendingCount > 0
      ? { ...item, badge: pendingCount, badgeVariant: "red" as const }
      : item,
  );

  const supportNavItem: AdminNavItem =
    mounted && openSupportCount > 0
      ? {
          id: "support",
          label: "Support",
          href: ADMIN_SUPPORT_HREF,
          badge: openSupportCount,
          badgeVariant: "red",
        }
      : {
          id: "support",
          label: "Support",
          href: ADMIN_SUPPORT_HREF,
        };

  return (
    <div className={`${styles.shell} ${effectiveCollapsed ? styles.shellCollapsed : ""}`.trim()}>
      <RealtimeNotificationToast />
      <AdminIdleWarningModal
        isOpen={warningOpen}
        remainingSeconds={remainingSeconds}
        idleTimeoutMinutes={idleTimeoutMinutes}
        isExtending={isExtending}
        onStaySignedIn={staySignedIn}
        onLogoutNow={logoutNow}
      />
      {isMobileOpen && (
        <div
          className={styles.mobileBackdrop}
          aria-hidden="true"
          onClick={() => closeMobileMenu(true)}
        />
      )}
      <aside
        id="admin-mobile-sidebar"
        ref={sidebarRef}
        className={`${styles.sidebar} ${effectiveCollapsed ? styles.sidebarCollapsed : ""} ${isMobileOpen ? styles.sidebarOpen : ""} ${isTabletViewport && isTabletHidden ? styles.sidebarTabletHidden : ""}`.trim()}
        aria-label="Admin navigation"
        role={isMobileViewport && isMobileOpen ? "dialog" : undefined}
        aria-modal={isMobileViewport && isMobileOpen ? true : undefined}
        inert={(isMobileViewport && !isMobileOpen) || (isTabletViewport && isTabletHidden) ? true : undefined}
        {...sidebarHandlers}
      >
        <div className={styles.brandContainer}>
          {!effectiveCollapsed ? (
            <>
              <Link
                href={ADMIN_DASHBOARD_HREF}
                className={styles.brand}
                onClick={() => setOpenPathname(null)}
              >
                <span className={styles.brandMark} aria-hidden="true">
                  J
                </span>
                <span className={styles.brandText}>Jatayu</span>
              </Link>
              <button
                type="button"
                className={styles.collapseBtn}
                onClick={handleToggleSidebar}
                aria-label="Collapse sidebar"
              >
                <PanelLeftClose size={16} />
              </button>
              <button
                ref={tabletCollapseRef}
                type="button"
                className={styles.tabletCollapseBtn}
                onClick={handleToggleTabletSidebar}
                aria-label="Hide navigation sidebar"
                aria-expanded={!isTabletHidden}
                aria-controls="admin-mobile-sidebar"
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
            </>
          ) : (
            <button
              type="button"
              className={`${styles.collapseBtn} ${styles.collapseBtnCollapsed}`}
              onClick={handleToggleSidebar}
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen size={16} />
            </button>
          )}
        </div>

        <nav className={styles.navSection} aria-label="Admin">
          {navItems.map((item) => (
            <NavLink
              key={item.id}
              item={item}
              pathname={pathname}
              isCollapsed={effectiveCollapsed}
              onNavigate={() => setOpenPathname(null)}
            />
          ))}
          <UserManagementNavGroup
            pathname={pathname}
            isCollapsed={effectiveCollapsed}
            onNavigate={() => setOpenPathname(null)}
          />
          <NavLink
            item={{ id: "sessions", label: "Sessions", href: ADMIN_SESSIONS_HREF }}
            pathname={pathname}
            isCollapsed={effectiveCollapsed}
            onNavigate={() => setOpenPathname(null)}
          />
          <CategoryManagementNavGroup
            pathname={pathname}
            isCollapsed={effectiveCollapsed}
            onNavigate={() => setOpenPathname(null)}
          />
          <FinanceNavGroup
            pathname={pathname}
            isCollapsed={effectiveCollapsed}
            onNavigate={() => setOpenPathname(null)}
          />
          <NavLink
            item={supportNavItem}
            pathname={pathname}
            isCollapsed={effectiveCollapsed}
            onNavigate={() => setOpenPathname(null)}
          />
          <SettingsNavGroup
            pathname={pathname}
            isCollapsed={effectiveCollapsed}
            onNavigate={() => setOpenPathname(null)}
          />
        </nav>

        <div
          className={`${styles.userCard} ${effectiveCollapsed ? styles.userCardCollapsed : ""}`.trim()}
        >
          <Image
            src="/assets/img/manportrait.png"
            alt={adminUser?.fullName || "Admin"}
            width={36}
            height={36}
            className={styles.userAvatar}
          />
          {!effectiveCollapsed && (
            <div className={styles.userMeta}>
              <span className={styles.userName}>
                {adminUser?.fullName?.split(" ")[0] || "Admin"}
              </span>
              <span className={styles.userRole}>{adminUser?.role || "Administrator"}</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              void adminLogout().finally(() => {
                triggerAdminSessionLogout("manual");
              });
            }}
            className={styles.userMenuBtn}
            aria-label="Logout"
            title="Logout"
          >
            <LogOut size={effectiveCollapsed ? 18 : 20} aria-hidden="true" />
          </button>
        </div>
      </aside>

      <div className={styles.main}>
        <div
          className={`section-grid-wrap ${styles.gridWrap}`}
          style={
            {
              "--section-grid-line-color": "color-mix(in srgb, var(--ink) 10%, transparent)",
            } as CSSProperties
          }
        >
          <div className="section-grid-lines" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
            <span />
          </div>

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
                    aria-controls="admin-mobile-sidebar"
                  >
                    <Menu size={20} aria-hidden="true" />
                  </button>
                  <Link
                    href={ADMIN_DASHBOARD_HREF}
                    className={styles.mobileBrand}
                    title="Jatayu Admin"
                  >
                    <span className={styles.brandMark} aria-hidden="true">
                      J
                    </span>
                    <span>Jatayu</span>
                  </Link>
                </div>
                <div className={styles.breadcrumbsSlot} />
                <NotificationPanel />
              </div>
            </div>
          </div>

          <div className={styles.content}>{children}</div>
        </div>
      </div>
    </div>
  );
}
