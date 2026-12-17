export type AdminNavItem = {
  id: string;
  label: string;
  href: string;
  badge?: number;
  badgeLabel?: string;
  badgeVariant?: "red" | "yellow" | "green";
};

export type AdminNavGroup = {
  id: string;
  label: string;
  items: AdminNavItem[];
};

export type AdminMetric = {
  id: string;
  label: string;
  value: string;
  delta?: string;
  deltaType?: "positive" | "neutral" | "alert";
  tag?: string;
  tagVariant?: "urgent" | "high" | "review" | "auto" | "hold";
  footer?: string;
  footerHighlight?: boolean;
  href?: string;
};

export const ADMIN_DASHBOARD_HREF = "/admin/dashboard";
export const ADMIN_EXPERT_HREF = "/admin/applications";
export const ADMIN_USERS_HREF = "/admin/users/experts";
export const ADMIN_USERS_EXPERTS_HREF = "/admin/users/experts";
export const ADMIN_USERS_SEEKERS_HREF = "/admin/users/seekers";
export const ADMIN_SESSIONS_HREF = "/admin/sessions";
export const ADMIN_FINANCE_HREF = "/admin/finance";
export const ADMIN_FINANCE_GMV_HREF = "/admin/finance/gmv";
export const ADMIN_FINANCE_REFUNDS_HREF = "/admin/finance/refunds";
export const ADMIN_FINANCE_TRANSACTIONS_HREF = "/admin/finance/transactions";
export const ADMIN_FINANCE_PAYOUTS_HREF = "/admin/finance/payouts";
export const ADMIN_FINANCE_DISCOUNTS_HREF = "/admin/finance/discounts";
export const ADMIN_FINANCE_COMMISSIONS_HREF = "/admin/finance/commissions";
export const ADMIN_FINANCE_TAXES_HREF = "/admin/finance/taxes";
export const ADMIN_CATEGORIES_HREF = "/admin/categories";
export const ADMIN_SESSION_TYPES_HREF = "/admin/session-types";
export const ADMIN_SUPPORT_HREF = "/admin/support";
export const ADMIN_SETTINGS_HREF = "/admin/settings";
export const ADMIN_LOGIN_HREF = "/admin";

export const ADMIN_EXPERT_PATH_PREFIXES = [
  "/admin/applications",
  "/admin/review",
  "/admin/expert-profile",
  "/admin/approval",
  "/admin/rejection-hold",
] as const;

export const ADMIN_USERS_PATH_PREFIXES = [
  "/admin/users",
] as const;

export const ADMIN_SESSIONS_PATH_PREFIXES = [
  "/admin/sessions",
] as const;

export const ADMIN_FINANCE_PATH_PREFIXES = [
  "/admin/finance",
] as const;

export const ADMIN_SUPPORT_PATH_PREFIXES = [
  "/admin/support",
] as const;

export const ADMIN_CATEGORIES_PATH_PREFIXES = [
  "/admin/categories",
] as const;

export const ADMIN_PROFILE = {
  name: "Admin",
  shortName: "Admin",
  role: "Super Admin",
  avatar: "/assets/img/avatar1.png",
  greeting: "Welcome back",
};

export const ADMIN_NAV: AdminNavItem[] = [
  { id: "dashboard", label: "Dashboard", href: ADMIN_DASHBOARD_HREF },
  { id: "expert", label: "Expert Applications", href: ADMIN_EXPERT_HREF },
];

export const SESSION_TYPE_COLORS: Record<string, string> = {
  text: "var(--tango)",
  shoutout: "var(--pomegranate)",
  video: "#3B82F6",
  group: "var(--green)",
};

export function formatCompactInrFromPaise(paise: number): string {
  const rupees = Math.max(0, Number(paise || 0)) / 100;
  if (rupees >= 1_00_00_000) {
    return `₹${(rupees / 1_00_00_000).toFixed(2).replace(/\.00$/, "")}Cr`;
  }
  if (rupees >= 1_00_000) {
    return `₹${(rupees / 1_00_000).toFixed(1).replace(/\.0$/, "")}L`;
  }
  return `₹${Math.round(rupees).toLocaleString("en-IN")}`;
}

export function formatCompactCount(count: number): string {
  const safe = Math.max(0, Math.round(Number(count || 0)));
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  }
  return safe.toLocaleString("en-IN");
}

export function formatRelativeTime(isoTimestamp: string): string {
  const ts = new Date(isoTimestamp).getTime();
  if (Number.isNaN(ts)) return "Just now";
  const diffMs = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}
