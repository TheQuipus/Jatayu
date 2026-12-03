import { disconnectSocket } from "@/lib/socket";

const EXPERT_TOKEN_KEY = "jatayu_expert_token";
const SEEKER_TOKEN_KEY = "jatayu_seeker_token";
const LEGACY_TOKEN_KEY = "jatayu_token";
const EXPERT_ID_KEY = "jatayu_expert_id";
const EXPERT_USER_KEY = "jatayu_expert_user";

export const EXPERT_LAST_ACTIVITY_KEY = "jatayu_expert_last_activity_at";
export const EXPERT_IDLE_CONFIG_KEY = "jatayu_expert_idle_config";
export const EXPERT_EXEMPT_LEASE_KEY = "jatayu_expert_exempt_lease";
export const EXPERT_TAB_ID_KEY = "jatayu_expert_tab_id";
export const EXPERT_OAUTH_PENDING_KEY = "jatayu_expert_oauth_pending_at";
export const EXPERT_IDLE_CONFIG_UPDATED_EVENT = "jatayu:expert-idle-config-updated";
export const EXPERT_SESSION_CHANNEL = "jatayu_expert_session";

export const EXPERT_EXEMPT_LEASE_TTL_MS = 75_000;
export const EXPERT_OAUTH_PENDING_MAX_AGE_MS = 15 * 60_000;

export type ExpertIdleConfig = {
  idleTimeoutMinutes: number;
  idleWarningSeconds: number;
};

export type ExpertLogoutReason =
  | "idle_timeout"
  | "manual"
  | "session_revoked"
  | "session_expired";

const DEFAULT_CONFIG: ExpertIdleConfig = {
  idleTimeoutMinutes: 5,
  idleWarningSeconds: 60,
};

const EXPERT_PORTAL_PREFIXES = [
  "/expert/dashboard/",
  "/expert/profile/",
  "/expert/availability/",
  "/expert/requests/",
  "/expert/earnings/",
  "/expert/reviews/",
  "/expert/achievements/",
  "/expert/notifications/",
  "/expert/messages/",
  "/expert/report/",
  "/expert/support/",
  "/expert/settings/",
] as const;

const EXPERT_IDLE_EXEMPT_PREFIXES = [
  "/expert/requests/",
  "/expert/report/",
  "/expert/messages/",
] as const;

let isLoggingOut = false;
let lastActivityWriteAt = 0;

function normalizePathname(pathname: string | null | undefined): string | null {
  if (!pathname) return null;
  const trimmed = pathname.trim();
  if (!trimmed) return null;
  const pathOnly = trimmed.split(/[?#]/)[0] || "";
  if (!pathOnly) return null;
  return pathOnly.endsWith("/") ? pathOnly : `${pathOnly}/`;
}

/**
 * Matches only authenticated Expert Portal `(app)` routes.
 * Explicitly excludes public `/expert/`, `/expert/[slug]/`, `/expert/[slug]/checkout/`,
 * `/expert/video-demo/`, and `/expert/expert-onboarding/`.
 */
export function isExpertPortalPath(pathname: string | null | undefined): boolean {
  const normalized = normalizePathname(pathname);
  if (!normalized) return false;
  return EXPERT_PORTAL_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export function isExpertIdleExemptPath(pathname: string | null | undefined): boolean {
  const normalized = normalizePathname(pathname);
  if (!normalized) return false;
  return EXPERT_IDLE_EXEMPT_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export function isExpertOnboardingPath(pathname: string | null | undefined): boolean {
  const normalized = normalizePathname(pathname);
  if (!normalized) return false;
  return normalized.startsWith("/expert/expert-onboarding/");
}

export function getEffectiveExpertWarningSeconds(
  timeoutMinutes: number,
  warningSeconds: number,
): number {
  if (timeoutMinutes <= 0) return 0;
  return Math.min(warningSeconds, Math.max(10, Math.floor((timeoutMinutes * 60) / 3)));
}

export function getCachedExpertIdleConfig(): ExpertIdleConfig {
  if (typeof window === "undefined") return DEFAULT_CONFIG;
  try {
    const raw = localStorage.getItem(EXPERT_IDLE_CONFIG_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<ExpertIdleConfig>;
    const idleTimeoutMinutes =
      typeof parsed.idleTimeoutMinutes === "number" &&
      Number.isInteger(parsed.idleTimeoutMinutes) &&
      parsed.idleTimeoutMinutes >= 0 &&
      parsed.idleTimeoutMinutes <= 1440
        ? parsed.idleTimeoutMinutes
        : DEFAULT_CONFIG.idleTimeoutMinutes;
    const idleWarningSeconds =
      typeof parsed.idleWarningSeconds === "number" &&
      Number.isInteger(parsed.idleWarningSeconds) &&
      parsed.idleWarningSeconds >= 10 &&
      parsed.idleWarningSeconds <= 300
        ? parsed.idleWarningSeconds
        : DEFAULT_CONFIG.idleWarningSeconds;
    return { idleTimeoutMinutes, idleWarningSeconds };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export function setCachedExpertIdleConfig(config: ExpertIdleConfig): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(EXPERT_IDLE_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(EXPERT_IDLE_CONFIG_UPDATED_EVENT, { detail: config }));
  broadcastExpertSessionMessage({ type: "CONFIG_UPDATED", config });
}

export function getLastExpertActivityAt(): number {
  if (typeof window === "undefined") return Date.now();
  try {
    const raw = localStorage.getItem(EXPERT_LAST_ACTIVITY_KEY);
    const parsed = raw ? Number(raw) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  } catch {
    // Ignore
  }
  const now = Date.now();
  try {
    localStorage.setItem(EXPERT_LAST_ACTIVITY_KEY, String(now));
  } catch {
    // Ignore
  }
  return now;
}

export function recordExpertActivity(forceBroadcast = false): number {
  const now = Date.now();
  if (typeof window === "undefined") return now;
  if (!forceBroadcast && now - lastActivityWriteAt < 2000) {
    return now;
  }
  lastActivityWriteAt = now;
  try {
    localStorage.setItem(EXPERT_LAST_ACTIVITY_KEY, String(now));
  } catch {
    // Ignore
  }
  broadcastExpertSessionMessage({ type: "ACTIVITY", at: now });
  return now;
}

export function markExpertOAuthPending(): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(EXPERT_OAUTH_PENDING_KEY, String(Date.now()));
  } catch {
    // Ignore
  }
}

export function consumeRecentExpertOAuthPending(
  maxAgeMs = EXPERT_OAUTH_PENDING_MAX_AGE_MS,
): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = sessionStorage.getItem(EXPERT_OAUTH_PENDING_KEY);
    sessionStorage.removeItem(EXPERT_OAUTH_PENDING_KEY);
    if (!raw) return false;
    const timestamp = Number(raw);
    return Number.isFinite(timestamp) && timestamp > 0 && Date.now() - timestamp <= maxAgeMs;
  } catch {
    return false;
  }
}

export function getExpertTabId(): string {
  if (typeof window === "undefined") return "server";
  try {
    const existing = sessionStorage.getItem(EXPERT_TAB_ID_KEY);
    if (existing) return existing;
    const next =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem(EXPERT_TAB_ID_KEY, next);
    return next;
  } catch {
    return "fallback-tab";
  }
}

function readExemptLeaseMap(now = Date.now()): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(EXPERT_EXEMPT_LEASE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return {};
    const pruned: Record<string, number> = {};
    for (const [tabId, expiresAt] of Object.entries(parsed)) {
      if (typeof expiresAt === "number" && expiresAt > now) {
        pruned[tabId] = expiresAt;
      }
    }
    return pruned;
  } catch {
    return {};
  }
}

export function refreshExpertExemptLease(tabId = getExpertTabId()): void {
  if (typeof window === "undefined") return;
  const now = Date.now();
  const map = readExemptLeaseMap(now);
  map[tabId] = now + EXPERT_EXEMPT_LEASE_TTL_MS;
  try {
    localStorage.setItem(EXPERT_EXEMPT_LEASE_KEY, JSON.stringify(map));
  } catch {
    // Ignore
  }
}

export function releaseExpertExemptLease(tabId = getExpertTabId()): void {
  if (typeof window === "undefined") return;
  const map = readExemptLeaseMap(Date.now());
  if (!(tabId in map)) return;
  delete map[tabId];
  try {
    if (Object.keys(map).length === 0) {
      localStorage.removeItem(EXPERT_EXEMPT_LEASE_KEY);
    } else {
      localStorage.setItem(EXPERT_EXEMPT_LEASE_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore
  }
}

export function hasActiveExpertExemptLease(): boolean {
  const map = readExemptLeaseMap(Date.now());
  return Object.keys(map).length > 0;
}

export type ExpertSessionBroadcastMessage =
  | { type: "ACTIVITY"; at: number }
  | { type: "EXTENDED"; at: number }
  | { type: "CONFIG_UPDATED"; config: ExpertIdleConfig }
  | { type: "LOGOUT"; reason: ExpertLogoutReason };

export function broadcastExpertSessionMessage(message: ExpertSessionBroadcastMessage): void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(EXPERT_SESSION_CHANNEL);
    channel.postMessage(message);
    channel.close();
  } catch {
    // Fallback to storage events
  }
}

export function sanitizeExpertNextPath(rawPath: string | null | undefined): string | null {
  if (!rawPath) return null;
  const trimmed = rawPath.trim();
  if (trimmed.startsWith("//")) return null;
  if (!isExpertPortalPath(trimmed)) return null;
  return trimmed;
}

export function resetExpertLogoutGuardForTests(): void {
  isLoggingOut = false;
  lastActivityWriteAt = 0;
}

export function triggerExpertSessionLogout(reason: ExpertLogoutReason): void {
  if (typeof window === "undefined" || isLoggingOut) return;
  isLoggingOut = true;

  const currentPath = `${window.location.pathname}${window.location.search}`;
  const safeNext = sanitizeExpertNextPath(currentPath);

  releaseExpertExemptLease();
  broadcastExpertSessionMessage({ type: "LOGOUT", reason });

  try {
    localStorage.removeItem(EXPERT_TOKEN_KEY);
    sessionStorage.removeItem(EXPERT_TOKEN_KEY);
    localStorage.removeItem(EXPERT_ID_KEY);
    sessionStorage.removeItem(EXPERT_ID_KEY);
    localStorage.removeItem(EXPERT_USER_KEY);
    localStorage.removeItem(EXPERT_LAST_ACTIVITY_KEY);
    const hasSeekerToken =
      Boolean(sessionStorage.getItem(SEEKER_TOKEN_KEY)) ||
      Boolean(localStorage.getItem(SEEKER_TOKEN_KEY));
    if (!hasSeekerToken) {
      localStorage.removeItem(LEGACY_TOKEN_KEY);
      sessionStorage.removeItem(LEGACY_TOKEN_KEY);
    }
  } catch {
    // Ignore
  }
  disconnectSocket();

  if (window.location.pathname.startsWith("/login")) {
    return;
  }

  if (reason === "manual") {
    window.location.replace("/login?role=expert");
    return;
  }

  const params = new URLSearchParams({ role: "expert", reason });
  if (safeNext) {
    params.set("next", safeNext);
  }
  window.location.replace(`/login?${params.toString()}`);
}

export function handleExpertApiUnauthorized(status: number, code?: string): void {
  if (typeof window === "undefined" || status !== 401) return;
  if (!isExpertPortalPath(window.location.pathname)) return;
  if (
    isExpertIdleExemptPath(window.location.pathname) &&
    code === "EXPERT_SESSION_IDLE_TIMEOUT"
  ) {
    return;
  }
  if (code === "EXPERT_SESSION_IDLE_TIMEOUT") {
    triggerExpertSessionLogout("idle_timeout");
    return;
  }
  if (code === "EXPERT_SESSION_REVOKED") {
    triggerExpertSessionLogout("session_revoked");
    return;
  }
  triggerExpertSessionLogout("session_expired");
}

