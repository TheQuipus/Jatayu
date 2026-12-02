import { disconnectSocket } from "@/lib/socket";

const SEEKER_TOKEN_KEY = "jatayu_seeker_token";
const SEEKER_ID_KEY = "jatayu_seeker_id";
const SEEKER_USER_KEY = "jatayu_seeker_user";

export const SEEKER_LAST_ACTIVITY_KEY = "jatayu_seeker_last_activity_at";
export const SEEKER_IDLE_CONFIG_KEY = "jatayu_seeker_idle_config";
export const SEEKER_EXEMPT_LEASE_KEY = "jatayu_seeker_exempt_lease";
export const SEEKER_TAB_ID_KEY = "jatayu_seeker_tab_id";
export const SEEKER_IDLE_CONFIG_UPDATED_EVENT = "jatayu:seeker-idle-config-updated";
export const SEEKER_SESSION_CHANNEL = "jatayu_seeker_session";

export const SEEKER_EXEMPT_LEASE_TTL_MS = 75_000;

export type SeekerIdleConfig = {
  idleTimeoutMinutes: number;
  idleWarningSeconds: number;
};

export type SeekerLogoutReason =
  | "idle_timeout"
  | "manual"
  | "session_revoked"
  | "session_expired";

const DEFAULT_CONFIG: SeekerIdleConfig = {
  idleTimeoutMinutes: 15,
  idleWarningSeconds: 60,
};

let isLoggingOut = false;
let lastActivityWriteAt = 0;

export function isSeekerIdleExemptPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const normalized = pathname.endsWith("/") ? pathname : `${pathname}/`;
  if (normalized === "/seeker/bookings/" || normalized.startsWith("/seeker/bookings/")) {
    return true;
  }
  if (/^\/seeker\/expert\/[^/]+\/checkout\/$/.test(normalized)) {
    return true;
  }
  if (normalized.startsWith("/seeker/report/")) {
    return true;
  }
  return false;
}

export function getEffectiveSeekerWarningSeconds(
  timeoutMinutes: number,
  warningSeconds: number,
): number {
  if (timeoutMinutes <= 0) return 0;
  return Math.min(warningSeconds, Math.max(10, Math.floor((timeoutMinutes * 60) / 3)));
}

export function getCachedSeekerIdleConfig(): SeekerIdleConfig {
  if (typeof window === "undefined") return DEFAULT_CONFIG;
  try {
    const raw = localStorage.getItem(SEEKER_IDLE_CONFIG_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<SeekerIdleConfig>;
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

export function setCachedSeekerIdleConfig(config: SeekerIdleConfig): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SEEKER_IDLE_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(SEEKER_IDLE_CONFIG_UPDATED_EVENT, { detail: config }));
  broadcastSeekerSessionMessage({ type: "CONFIG_UPDATED", config });
}

export function getLastSeekerActivityAt(): number {
  if (typeof window === "undefined") return Date.now();
  try {
    const raw = localStorage.getItem(SEEKER_LAST_ACTIVITY_KEY);
    const parsed = raw ? Number(raw) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  } catch {
    // Ignore
  }
  const now = Date.now();
  try {
    localStorage.setItem(SEEKER_LAST_ACTIVITY_KEY, String(now));
  } catch {
    // Ignore
  }
  return now;
}

export function recordSeekerActivity(forceBroadcast = false): number {
  const now = Date.now();
  if (typeof window === "undefined") return now;
  if (!forceBroadcast && now - lastActivityWriteAt < 2000) {
    return now;
  }
  lastActivityWriteAt = now;
  try {
    localStorage.setItem(SEEKER_LAST_ACTIVITY_KEY, String(now));
  } catch {
    // Ignore
  }
  broadcastSeekerSessionMessage({ type: "ACTIVITY", at: now });
  return now;
}

export function getSeekerTabId(): string {
  if (typeof window === "undefined") return "server";
  try {
    const existing = sessionStorage.getItem(SEEKER_TAB_ID_KEY);
    if (existing) return existing;
    const next =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem(SEEKER_TAB_ID_KEY, next);
    return next;
  } catch {
    return "fallback-tab";
  }
}

function readExemptLeaseMap(now = Date.now()): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(SEEKER_EXEMPT_LEASE_KEY);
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

export function refreshSeekerExemptLease(tabId = getSeekerTabId()): void {
  if (typeof window === "undefined") return;
  const now = Date.now();
  const map = readExemptLeaseMap(now);
  map[tabId] = now + SEEKER_EXEMPT_LEASE_TTL_MS;
  try {
    localStorage.setItem(SEEKER_EXEMPT_LEASE_KEY, JSON.stringify(map));
  } catch {
    // Ignore
  }
}

export function releaseSeekerExemptLease(tabId = getSeekerTabId()): void {
  if (typeof window === "undefined") return;
  const map = readExemptLeaseMap(Date.now());
  if (!(tabId in map)) return;
  delete map[tabId];
  try {
    if (Object.keys(map).length === 0) {
      localStorage.removeItem(SEEKER_EXEMPT_LEASE_KEY);
    } else {
      localStorage.setItem(SEEKER_EXEMPT_LEASE_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore
  }
}

export function hasActiveSeekerExemptLease(): boolean {
  const map = readExemptLeaseMap(Date.now());
  return Object.keys(map).length > 0;
}

export type SeekerSessionBroadcastMessage =
  | { type: "ACTIVITY"; at: number }
  | { type: "EXTENDED"; at: number }
  | { type: "CONFIG_UPDATED"; config: SeekerIdleConfig }
  | { type: "LOGOUT"; reason: SeekerLogoutReason };

export function broadcastSeekerSessionMessage(message: SeekerSessionBroadcastMessage): void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(SEEKER_SESSION_CHANNEL);
    channel.postMessage(message);
    channel.close();
  } catch {
    // Fallback to storage events
  }
}

export function sanitizeSeekerNextPath(rawPath: string | null | undefined): string | null {
  if (!rawPath) return null;
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith("/seeker/")) return null;
  if (trimmed.startsWith("//")) return null;
  return trimmed;
}

export function resetSeekerLogoutGuardForTests(): void {
  isLoggingOut = false;
  lastActivityWriteAt = 0;
}

export function triggerSeekerSessionLogout(reason: SeekerLogoutReason): void {
  if (typeof window === "undefined" || isLoggingOut) return;
  isLoggingOut = true;

  const currentPath = `${window.location.pathname}${window.location.search}`;
  const safeNext = sanitizeSeekerNextPath(currentPath);

  releaseSeekerExemptLease();
  broadcastSeekerSessionMessage({ type: "LOGOUT", reason });

  try {
    localStorage.removeItem(SEEKER_TOKEN_KEY);
    sessionStorage.removeItem(SEEKER_TOKEN_KEY);
    localStorage.removeItem(SEEKER_ID_KEY);
    sessionStorage.removeItem(SEEKER_ID_KEY);
    localStorage.removeItem(SEEKER_USER_KEY);
    localStorage.removeItem(SEEKER_LAST_ACTIVITY_KEY);
  } catch {
    // Ignore
  }
  disconnectSocket();

  if (window.location.pathname.startsWith("/login")) {
    return;
  }

  if (reason === "manual") {
    window.location.replace("/login");
    return;
  }

  const params = new URLSearchParams({ role: "user", reason });
  if (safeNext) {
    params.set("next", safeNext);
  }
  window.location.replace(`/login?${params.toString()}`);
}

export function handleSeekerApiUnauthorized(status: number, code?: string): void {
  if (typeof window === "undefined" || status !== 401) return;
  if (!window.location.pathname.startsWith("/seeker/")) return;
  if (isSeekerIdleExemptPath(window.location.pathname) && code === "SEEKER_SESSION_IDLE_TIMEOUT") {
    return;
  }
  if (code === "SEEKER_SESSION_IDLE_TIMEOUT") {
    triggerSeekerSessionLogout("idle_timeout");
    return;
  }
  if (code === "SEEKER_SESSION_REVOKED") {
    triggerSeekerSessionLogout("session_revoked");
    return;
  }
  triggerSeekerSessionLogout("session_expired");
}

