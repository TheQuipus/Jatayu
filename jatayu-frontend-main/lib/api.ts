/**
 * Jatayu API Client
 * Centralized helper for all backend API calls.
 * Base URL is read from NEXT_PUBLIC_API_URL env variable.
 */

import { type Expert, expertSlug, getExpertById, getTopMatchesByCategory, normalizeExpert } from "@/lib/experts";
import type { ClientRequest, RequestStatus } from "@/lib/expertRequests";
import type { IdentityToneOptions } from "@/lib/expertIdentitySuggest";
import { publicApiBase } from "@/lib/publicApiBase";
import { parseUtcDate, formatUtcToLocalDate, formatUtcToLocalTime, formatUtcRelativeTime } from "@/lib/dateTimeUtils";
import { handleAdminApiUnauthorized, type AdminIdleConfig } from "@/lib/adminIdleSession";
import {
  handleExpertApiUnauthorized,
  isExpertIdleExemptPath,
  isExpertOnboardingPath,
  isExpertPortalPath,
  type ExpertIdleConfig,
} from "@/lib/expertIdleSession";
import {
  handleSeekerApiUnauthorized,
  isSeekerIdleExemptPath,
  type SeekerIdleConfig,
} from "@/lib/seekerIdleSession";
import type { ApplicationStatus } from "./expertApplicationSubmission";

const BASE_URL = publicApiBase();

export type PasswordRecoveryRole = "admin" | "expert" | "user";

export function requestPasswordReset(payload: { role: PasswordRecoveryRole; email: string }) {
  return apiFetch<{ message: string }>("/api/password-recovery/request", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function resetPassword(payload: {
  role: PasswordRecoveryRole;
  userId: string;
  token: string;
  password: string;
}) {
  return apiFetch<{ message: string }>("/api/password-recovery/reset", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface ApiErrorData {
  code?: string;
  retryAfterSeconds?: number;
  resendAttempts?: number;
  maxResendAttempts?: number;
  blockedUntil?: string | null;
  [key: string]: unknown;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: ApiErrorData;

  constructor(message: string, status: number, code?: string, data?: ApiErrorData) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

// ---------------------------------------------------------------------------
// Token & Session helpers (Tab-Isolated Session Storage with Local Storage Fallback)
// ---------------------------------------------------------------------------

function getDualStorageItem(key: string): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem(key) || localStorage.getItem(key);
}

function setDualStorageItem(key: string, value: string): void {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(key, value);
  localStorage.setItem(key, value);
}

function removeDualStorageItem(key: string): void {
  if (typeof window === "undefined") return;
  sessionStorage.removeItem(key);
  localStorage.removeItem(key);
}

const EXPERT_TOKEN_KEY = "jatayu_expert_token";
const SEEKER_TOKEN_KEY = "jatayu_seeker_token";
const ADMIN_TOKEN_KEY = "jatayu_admin_token";
const LEGACY_TOKEN_KEY = "jatayu_token";

export function getExpertToken(): string | null {
  const token = getDualStorageItem(EXPERT_TOKEN_KEY);
  if (token) return token;
  const legacy = getDualStorageItem(LEGACY_TOKEN_KEY);
  if (legacy && getExpertId()) {
    setDualStorageItem(EXPERT_TOKEN_KEY, legacy);
    return legacy;
  }
  return null;
}

export function setExpertToken(token: string): void {
  setDualStorageItem(EXPERT_TOKEN_KEY, token);
  if (!getDualStorageItem(SEEKER_TOKEN_KEY)) {
    setDualStorageItem(LEGACY_TOKEN_KEY, token);
  }
}

export function removeExpertToken(): void {
  removeDualStorageItem(EXPERT_TOKEN_KEY);
  if (!getDualStorageItem(SEEKER_TOKEN_KEY)) {
    removeDualStorageItem(LEGACY_TOKEN_KEY);
  }
}

export function getSeekerToken(): string | null {
  const token = getDualStorageItem(SEEKER_TOKEN_KEY);
  if (token) return token;
  const legacy = getDualStorageItem(LEGACY_TOKEN_KEY);
  if (legacy && getSeekerId()) {
    setDualStorageItem(SEEKER_TOKEN_KEY, legacy);
    return legacy;
  }
  return null;
}

export function setSeekerToken(token: string): void {
  setDualStorageItem(SEEKER_TOKEN_KEY, token);
  if (!getDualStorageItem(EXPERT_TOKEN_KEY)) {
    setDualStorageItem(LEGACY_TOKEN_KEY, token);
  }
}

export function removeSeekerToken(): void {
  removeDualStorageItem(SEEKER_TOKEN_KEY);
  if (!getDualStorageItem(EXPERT_TOKEN_KEY)) {
    removeDualStorageItem(LEGACY_TOKEN_KEY);
  }
}

export function getToken(): string | null {
  if (typeof window !== "undefined") {
    const pathname = window.location.pathname;
    if (pathname.startsWith("/seeker") || pathname.startsWith("/checkout")) {
      return getSeekerToken() || getExpertToken();
    }
    if (pathname.startsWith("/expert") || pathname.startsWith("/login")) {
      return getExpertToken() || getSeekerToken();
    }
  }
  return getExpertToken() || getSeekerToken() || getDualStorageItem(LEGACY_TOKEN_KEY);
}

export function setToken(token: string): void {
  if (typeof window !== "undefined") {
    const pathname = window.location.pathname;
    if (pathname.startsWith("/seeker") || pathname.startsWith("/checkout")) {
      setSeekerToken(token);
      return;
    }
    if (pathname.startsWith("/expert") || pathname.startsWith("/login")) {
      setExpertToken(token);
      return;
    }
  }
  if (getSeekerId() && !getExpertId()) {
    setSeekerToken(token);
  } else {
    setExpertToken(token);
  }
}

export function removeToken(): void {
  removeExpertToken();
  removeSeekerToken();
  removeDualStorageItem(LEGACY_TOKEN_KEY);
}

export function getExpertId(): string | null {
  return getDualStorageItem("jatayu_expert_id");
}

export function setExpertId(id: string): void {
  setDualStorageItem("jatayu_expert_id", id);
}

export function removeExpertId(): void {
  removeDualStorageItem("jatayu_expert_id");
}

export function getSeekerId(): string | null {
  return getDualStorageItem("jatayu_seeker_id");
}

export function setSeekerId(id: string): void {
  setDualStorageItem("jatayu_seeker_id", id);
}

export function removeSeekerId(): void {
  removeDualStorageItem("jatayu_seeker_id");
}

export function getAdminToken(): string | null {
  return getDualStorageItem(ADMIN_TOKEN_KEY);
}

export function setAdminToken(token: string): void {
  setDualStorageItem(ADMIN_TOKEN_KEY, token);
}

export function removeAdminToken(): void {
  removeDualStorageItem(ADMIN_TOKEN_KEY);
}

// ---------------------------------------------------------------------------
// Internal fetch helper
// ---------------------------------------------------------------------------

function resolveAuthToken(path: string, explicitToken?: string | null): string | null {
  if (explicitToken !== undefined) return explicitToken;
  if (path.startsWith("/api/seeker/") || path.startsWith("/api/seeker-auth/")) {
    return getSeekerToken();
  }
  if (path.startsWith("/api/expert/") || path.startsWith("/api/auth/")) {
    return getExpertToken();
  }
  if (path.startsWith("/api/admin/")) {
    return getAdminToken();
  }
  if (path.startsWith("/api/notifications") || path.startsWith("/api/support")) {
    if (typeof window !== "undefined") {
      const pathname = window.location.pathname;
      if (pathname.startsWith("/seeker") || pathname.startsWith("/checkout")) return getSeekerToken() || getExpertToken();
      if (pathname.startsWith("/expert")) return getExpertToken() || getSeekerToken();
      if (pathname.startsWith("/admin") && path.startsWith("/api/notifications")) return getAdminToken();
    }
    return getExpertToken() || getSeekerToken() || (path.startsWith("/api/notifications") ? getAdminToken() : null);
  }
  return getToken();
}

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };

  // Attach auth header if token is provided or resolved from path
  const authToken = resolveAuthToken(path, token);
  if (authToken) {
    headers["Authorization"] = `Bearer ${authToken}`;
  }

  if (
    typeof window !== "undefined" &&
    window.location.pathname.startsWith("/seeker/") &&
    isSeekerIdleExemptPath(window.location.pathname) &&
    (path.startsWith("/api/seeker/") || path.startsWith("/api/notifications") || path.startsWith("/api/support"))
  ) {
    headers["X-Seeker-Activity"] = headers["X-Seeker-Activity"] || "exempt";
  }

  if (
    typeof window !== "undefined" &&
    (isExpertIdleExemptPath(window.location.pathname) || isExpertOnboardingPath(window.location.pathname)) &&
    (path.startsWith("/api/expert/") ||
      path === "/api/auth/heartbeat" ||
      path.startsWith("/api/notifications") ||
      path.startsWith("/api/support"))
  ) {
    headers["X-Expert-Activity"] = headers["X-Expert-Activity"] || "exempt";
  }

  // Only set Content-Type for non-FormData bodies
  if (!(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new Error(
      `Cannot reach the API at ${BASE_URL}. Start the backend with npm run dev in backend/ and ensure MySQL/MariaDB is running.`,
    );
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const message =
      (data as { message?: string }).message ||
      `Request failed with status ${response.status}`;
    const code = (data as { code?: string }).code;

    if (typeof window !== "undefined") {
      const isProtectedAdminRequest =
        (path.startsWith("/api/admin/") &&
          !path.startsWith("/api/admin/auth/login") &&
          !path.startsWith("/api/admin/auth/logout")) ||
        (path.startsWith("/api/notifications") && window.location.pathname.startsWith("/admin/"));
      if (response.status === 401 && isProtectedAdminRequest) {
        handleAdminApiUnauthorized(response.status, code);
      }

      const isProtectedSeekerRequest =
        (path.startsWith("/api/seeker/") ||
          path === "/api/seeker-auth/heartbeat" ||
          ((path.startsWith("/api/notifications") || path.startsWith("/api/support")) &&
            window.location.pathname.startsWith("/seeker/")));
      if (response.status === 401 && isProtectedSeekerRequest) {
        handleSeekerApiUnauthorized(response.status, code);
      }

      const isProtectedExpertRequest =
        path.startsWith("/api/expert/") ||
        path === "/api/auth/heartbeat" ||
        ((path.startsWith("/api/notifications") || path.startsWith("/api/support")) &&
          isExpertPortalPath(window.location.pathname));
      if (response.status === 401 && isProtectedExpertRequest) {
        handleExpertApiUnauthorized(response.status, code);
      }

      const isSeekerRoute = path.startsWith("/api/seeker/") || path.startsWith("/api/seeker-auth/");
      const isExpertRoute = path.startsWith("/api/expert/") || path.startsWith("/api/auth/");

      if (
        response.status === 403 &&
        (code === "CREDENTIALS_BLACKLISTED" ||
          code === "ACCOUNT_SUSPENDED" ||
          message.toLowerCase().includes("blacklisted") ||
          message.toLowerCase().includes("suspended"))
      ) {
        if (isSeekerRoute) {
          removeSeekerToken();
          removeSeekerId();
          try {
            localStorage.removeItem("jatayu_seeker_user");
            sessionStorage.removeItem(SEEKER_TOKEN_KEY);
            sessionStorage.removeItem("jatayu_seeker_id");
          } catch {
            // ignore
          }
          if (!window.location.pathname.startsWith("/login")) {
            const fallbackMsg = "Your Profile has been suspended. Contact Us?";
            const msg = encodeURIComponent(message || fallbackMsg);
            window.location.href = `/login?role=user&blocked=1&reason=${msg}`;
          }
        } else {
          removeExpertToken();
          removeExpertId();
          try {
            localStorage.removeItem("jatayu_expert_user");
            sessionStorage.removeItem(EXPERT_TOKEN_KEY);
            sessionStorage.removeItem("jatayu_expert_id");
            sessionStorage.removeItem(LEGACY_TOKEN_KEY);
          } catch {
            // ignore
          }
          if (!window.location.pathname.startsWith("/login")) {
            const fallbackMsg =
              code === "ACCOUNT_SUSPENDED" || message.toLowerCase().includes("suspended")
                ? "Your Profile has been suspended. Contact Us?"
                : "Your profile is Marked as Blacklisted";
            const msg = encodeURIComponent(message || fallbackMsg);
            window.location.href = `/login?role=expert&blocked=1&reason=${msg}`;
          }
        }
      } else if (response.status === 401 && message.toLowerCase().includes("revoked")) {
        if (isSeekerRoute) {
          removeSeekerToken();
          removeSeekerId();
          try {
            localStorage.removeItem("jatayu_seeker_user");
            sessionStorage.removeItem(SEEKER_TOKEN_KEY);
            sessionStorage.removeItem("jatayu_seeker_id");
          } catch {
            // ignore
          }
          if (!window.location.pathname.startsWith("/login")) {
            window.location.href = `/login?role=seeker`;
          }
        } else {
          removeExpertToken();
          removeExpertId();
          try {
            localStorage.removeItem("jatayu_expert_user");
            sessionStorage.removeItem(EXPERT_TOKEN_KEY);
            sessionStorage.removeItem("jatayu_expert_id");
          } catch {
            // ignore
          }
          if (!window.location.pathname.startsWith("/login")) {
            window.location.href = `/login?role=expert`;
          }
        }
      }
    }

    throw new ApiError(message, response.status, code, data as ApiErrorData);
  }

  return data as T;
}

async function adminApiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  return apiFetch<T>(path, options, getAdminToken());
}

// ---------------------------------------------------------------------------
// Auth API
// ---------------------------------------------------------------------------

export interface RegisterPayload {
  fullName: string;
  email: string;
  password: string;
  phone: string;
}

export interface RegisterResponse {
  message: string;
  expertId?: string;
  email?: string;
  phone?: string;
  token?: string;
  user?: AuthUser;
  code?: string;
  /** Returned in development mode for easy testing */
  otp?: string;
  resendAttempts?: number;
  maxResendAttempts?: number;
  blockedUntil?: string | null;
}

export async function register(payload: RegisterPayload): Promise<RegisterResponse> {
  return apiFetch<RegisterResponse>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------

export interface VerifyOtpPayload {
  expertId: string;
  code: string;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone?: string;
  profilePhotoSrc?: string;
  linkedinId?: string;
  onboardingStep: string;
  status: string;
  role?: string;
  /** True only after wizard submit (`onboardingStep === "success"`) or approval. */
  onboardingComplete?: boolean;
}

export interface AuthResponse {
  message?: string;
  token: string;
  user: AuthUser;
  idleConfig?: SeekerIdleConfig | ExpertIdleConfig;
}

export async function verifyOtp(payload: VerifyOtpPayload): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/api/auth/verify-otp", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------

export interface ResendOtpPayload {
  expertId: string;
}

export interface ResendStatusResponse {
  resendAttempts: number;
  maxResendAttempts: number;
  blockedUntil: string | null;
}

export interface ResendOtpResponse {
  message: string;
  email: string;
  phone: string;
  resendAttempts?: number;
  maxResendAttempts?: number;
  blockedUntil?: string | null;
}

export async function resendOtp(payload: ResendOtpPayload): Promise<ResendOtpResponse> {
  return apiFetch<ResendOtpResponse>("/api/auth/resend-otp", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getExpertResendStatus(expertId: string): Promise<ResendStatusResponse> {
  return apiFetch<ResendStatusResponse>("/api/auth/resend-status", {
    method: "POST",
    body: JSON.stringify({ expertId }),
  });
}

// ---------------------------------------------------------------------------

export interface LoginPayload {
  email: string;
  password: string;
}

export class OtpRequiredError extends Error {
  expertId: string;
  email: string;
  phone: string;
  resendAttempts?: number;
  maxResendAttempts?: number;
  blockedUntil?: string | null;

  constructor(payload: {
    message: string;
    expertId: string;
    email: string;
    phone: string;
    resendAttempts?: number;
    maxResendAttempts?: number;
    blockedUntil?: string | null;
  }) {
    super(payload.message);
    this.name = "OtpRequiredError";
    this.expertId = payload.expertId;
    this.email = payload.email;
    this.phone = payload.phone || "";
    this.resendAttempts = payload.resendAttempts;
    this.maxResendAttempts = payload.maxResendAttempts;
    this.blockedUntil = payload.blockedUntil;
  }
}

function isIncorrectCredentialsMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("incorrect credentials") ||
    lower.includes("invalid email") ||
    lower.includes("invalid password")
  );
}

export async function login(payload: LoginPayload): Promise<AuthResponse> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(
      `Cannot reach the API at ${BASE_URL}. Start the backend with npm run dev in backend/ and ensure MySQL/MariaDB is running.`,
    );
  }

  const data = await response.json().catch(() => ({}));

  if (response.status === 403 && (data as { requiresOtp?: boolean }).requiresOtp) {
    const otpData = data as {
      message: string;
      expertId: string;
      email: string;
      phone?: string;
      resendAttempts?: number;
      maxResendAttempts?: number;
      blockedUntil?: string | null;
    };
    throw new OtpRequiredError({
      message: otpData.message,
      expertId: otpData.expertId,
      email: otpData.email,
      phone: otpData.phone || "",
      resendAttempts: otpData.resendAttempts,
      maxResendAttempts: otpData.maxResendAttempts,
      blockedUntil: otpData.blockedUntil,
    });
  }

  if (!response.ok) {
    let message =
      (data as { message?: string }).message ||
      (response.status === 401 ? "Invalid email or password" : `Request failed with status ${response.status}`);
    if (isIncorrectCredentialsMessage(message)) {
      message = "Invalid email or password";
    }
    const code = (data as { code?: string }).code;
    throw new ApiError(message, response.status, code, data as ApiErrorData);
  }

  return data as AuthResponse;
}

// ---------------------------------------------------------------------------

export interface GoogleLoginPayload {
  idToken?: string;
  accessToken?: string;
}

export async function googleLogin(payload: GoogleLoginPayload): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/api/auth/google", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function seekerGoogleLogin(payload: GoogleLoginPayload): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/api/seeker-auth/google", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// Expert API
// ---------------------------------------------------------------------------

export interface UpdateProfilePayload {
  step?: string;
  fullName?: string;
  category?: string;
  skills?: string[];
  experienceLevel?: string;
  professionalTitle?: string;
  tagLine?: string;
  bio?: string;
  credentials?: Array<{
    type: string;
    title: string;
    institution: string;
    startYear: number | string;
    endYear?: number | string | null;
    description?: string | null;
  }>;
  selectedFormats?: string[];
  selectedLengths?: string[];
  formatPrices?: Record<string, string>;
  targetAudience?: string[];
  focusAreas?: string[];
  timezone?: string;
  availabilitySlots?: Array<{ days: string[]; from: string; to: string }>;
  profilePhotoSrc?: string;
  onboardingMetadata?: Record<string, unknown>;
  phone?: string;
}

export interface UpdateProfileResponse {
  message: string;
  expert: Record<string, unknown>;
}

/**
 * Update expert profile for a given onboarding step.
 * Supports both JSON and multipart/form-data (for photo uploads).
 */
export async function updateProfile(
  payload: UpdateProfilePayload,
  photoFile?: File | null
): Promise<UpdateProfileResponse> {
  const token = getToken();

  if (photoFile) {
    // Use FormData for multipart upload
    const form = new FormData();
    form.append("profilePhoto", photoFile);
    Object.entries(payload).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        form.append(
          key,
          typeof value === "object" ? JSON.stringify(value) : String(value)
        );
      }
    });

    return apiFetch<UpdateProfileResponse>(
      "/api/expert/profile",
      { method: "PUT", body: form },
      token
    );
  }

  return apiFetch<UpdateProfileResponse>(
    "/api/expert/profile",
    { method: "PUT", body: JSON.stringify(payload) },
    token
  );
}

// ---------------------------------------------------------------------------

export interface SubmitOnboardingResponse {
  message: string;
  expert: Record<string, unknown>;
}

export async function submitOnboarding(): Promise<SubmitOnboardingResponse> {
  return apiFetch<SubmitOnboardingResponse>("/api/expert/submit", {
    method: "POST",
  });
}

// ---------------------------------------------------------------------------

export async function getProfile(options?: { passive?: boolean }): Promise<Record<string, unknown>> {
  return apiFetch<Record<string, unknown>>("/api/expert/me", {
    method: "GET",
    ...(options?.passive ? { headers: { "X-Expert-Activity": "passive" } } : {}),
  });
}

export type ExpertSecuritySession = {
  id: string;
  device: string;
  ipAddress?: string | null;
  loginMethod: string;
  lastSeenAt: string;
  createdAt: string;
  expiresAt: string;
  activeNow: boolean;
  revokedAt?: string | null;
};

export type ExpertSecurityResponse = {
  email: string;
  phone: string | null;
  maskedPhone: string | null;
  emailVerified: boolean;
  phoneVerified: boolean;
  twoFactorEnabled: boolean;
  hasPassword: boolean;
  sessions: ExpertSecuritySession[];
  loginHistory: ExpertSecuritySession[];
};

export const getExpertSecurity = () => apiFetch<ExpertSecurityResponse>("/api/expert/security", { method: "GET" });
export const setExpertTwoFactor = (enabled: boolean) => apiFetch<{ twoFactorEnabled: boolean }>("/api/expert/security/two-factor", { method: "PATCH", body: JSON.stringify({ enabled }) });
export const changeExpertPassword = (currentPassword: string, newPassword: string) => apiFetch<{ message: string }>("/api/expert/security/password", { method: "PATCH", body: JSON.stringify({ currentPassword, newPassword }) });
export const logoutExpertOtherSessions = () => apiFetch<{ message: string }>("/api/expert/security/sessions/logout-others", { method: "POST" });
export const revokeExpertSession = (sessionId: string) => apiFetch<{ message: string }>(`/api/expert/security/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" });
export const requestExpertContactVerification = (type: "email" | "phone", value: string) => apiFetch<{ challengeId: string; message: string }>("/api/expert/security/contact/request", { method: "POST", body: JSON.stringify({ type, value }) });
export const verifyExpertContact = (challengeId: string, code: string) => apiFetch<{ message: string }>("/api/expert/security/contact/verify", { method: "POST", body: JSON.stringify({ challengeId, code }) });

export type ExpertNotificationPreferences = Record<
  "sessionRequests" | "reminders" | "messages" | "payouts",
  { push: boolean; email: boolean; sms: boolean }
>;
export const getExpertNotificationPreferences = () => apiFetch<{ preferences: ExpertNotificationPreferences }>("/api/expert/notification-preferences", { method: "GET" });
export const saveExpertNotificationPreferences = (preferences: ExpertNotificationPreferences) => apiFetch<{ preferences: ExpertNotificationPreferences }>("/api/expert/notification-preferences", { method: "PUT", body: JSON.stringify({ preferences }) });
export const exportExpertAccountData = () => apiFetch<Record<string, unknown>>("/api/expert/account/export", { method: "GET" });
export const logoutExpertCurrentSession = () => apiFetch<{ message: string }>("/api/expert/account/logout", { method: "POST" });
export const deleteExpertAccount = (confirmation: string) => apiFetch<{ message: string; recoverable: boolean }>("/api/expert/account", { method: "DELETE", body: JSON.stringify({ confirmation }) });

export type ExpertCalendarConnection = {
  provider: "google" | "microsoft";
  available: boolean;
  status: "connected" | "disconnected" | "error";
  accountEmail: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
};

export const getExpertCalendarConnections = () => apiFetch<{ connections: ExpertCalendarConnection[] }>("/api/expert/calendar-connections", { method: "GET" });
export const connectExpertCalendar = (provider: "google" | "microsoft") => apiFetch<{ authorizationUrl: string }>(`/api/expert/calendar-connections/${provider}/connect`, { method: "POST" });
export const disconnectExpertCalendar = (provider: "google" | "microsoft") => apiFetch<{ message: string }>(`/api/expert/calendar-connections/${provider}`, { method: "DELETE" });
export const syncExpertCalendar = (provider: "google" | "microsoft") => apiFetch<{ message: string; syncedBookings: number }>(`/api/expert/calendar-connections/${provider}/sync`, { method: "POST" });

export type ExpertDashboardSummaryResponse = {
  kpis: {
    sessionsDone: { value: number; deltaPercent: number | null };
    avgRating: { value: number | null; totalReviews: number; delta: number | null };
    totalClients: { value: number; newLast30Days: number };
    pendingRequests: { value: number; newCount: number };
    weeklyHours: { value: number };
    avgResponseMinutes: { value: number | null };
    bookingRatePercent: { value: number | null };
  };
};

export const getExpertDashboardSummary = () =>
  apiFetch<ExpertDashboardSummaryResponse>("/api/expert/dashboard-summary", { method: "GET" });

export type ExpertEarningsResponse = {
  expertName: string;
  summary: {
    availableBalance: number; nextPayoutDate: string; totalEarned: number; annualGoalPercent: number;
    thisMonthRevenue: number; thisMonthSessions: number; pendingPayout: number; totalInvoices: number;
    avgPerSession: number; credits: number; platformFeePercent: number | null; growthPercent: number | null; year: number;
  };
  charts: Record<"day" | "month" | "year", Array<{ label: string; amount: number }>>;
  payoutMethods: Array<{ id: string; type: "stripe" | "paypal" | "bank"; title: string; detail: string; badge?: string; isDefault?: boolean; status: "Verified" | "Active" | "Pending" }>;
  payoutSchedule: { frequency: string; minimum: number; processing: string };
  transactions: Array<{ id: string; description: string; subtext: string; date: string; method: "stripe" | "paypal" | "bank"; methodLabel: string; transactionId: string; amount: number; status: "Paid" | "Pending" | "Transit"; bookingId: string }>;
  invoices: Array<{ id: string; number: string; client: string; issueDate: string; dueDate: string; amount: number; status: "Paid" | "Pending" | "Overdue"; bookingId: string; subject: string; scheduledAt: string; consultationFee: number; platformFee: number; gst: number; paymentMethod: string }>;
};

export const getExpertEarnings = () => apiFetch<ExpertEarningsResponse>("/api/expert/earnings", { method: "GET" });

export type DigilockerKycStartResponse = {
  authorizationUrl: string;
  sandbox?: boolean;
};

export type DigilockerKycStatusResponse = {
  configured: boolean;
  sandbox?: boolean;
  kyc?: Record<string, unknown> | null;
  governmentId?: Record<string, unknown> | null;
};

export async function startDigilockerKyc(): Promise<DigilockerKycStartResponse> {
  return apiFetch<DigilockerKycStartResponse>("/api/expert/kyc/digilocker/start", {
    method: "POST",
  });
}

export async function getDigilockerKycStatus(): Promise<DigilockerKycStatusResponse> {
  return apiFetch<DigilockerKycStatusResponse>("/api/expert/kyc/digilocker/status", {
    method: "GET",
  });
}

export type OnboardingAiSuggestPayload = {
  fullName?: string;
  category?: string;
  skills?: string[];
  experienceLevel?: string;
  professionalTitle?: string;
  languages?: string[];
  employment?: Array<{
    jobTitle?: string;
    company?: string;
    responsibilities?: string;
  }>;
  education?: Array<{
    degree?: string;
    fieldOfStudy?: string;
    institution?: string;
  }>;
  currentTagLine?: string;
  currentBio?: string;
  currentProfessionalTitle?: string;
  tone?: string;
  intent?: "suggest" | "regenerate" | "improve";
  variantIndex?: number;
  field?: "tagLine" | "bio" | "professionalTitle";
};

export type OnboardingAiSuggestResponse = {
  tagLine?: string;
  bio?: string;
  professionalTitle?: string;
  briefIntroduction?: string;
  source?: "ai" | "fallback";
  notice?: string;
  tones?: IdentityToneOptions;
  options?: IdentityToneOptions;
  suggestions?: IdentityToneOptions;
};

export async function suggestOnboardingIdentityCopy(
  payload: OnboardingAiSuggestPayload,
): Promise<OnboardingAiSuggestResponse> {
  return apiFetch<OnboardingAiSuggestResponse>("/api/expert/onboarding/ai-suggest", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type RecommendSkillsResponse = {
  valid?: boolean;
  message?: string;
  skills: string[];
  source?: "ai" | "fallback";
};

export async function recommendSkillsForCategory(
  category: string,
): Promise<RecommendSkillsResponse> {
  return apiFetch<RecommendSkillsResponse>("/api/expert/onboarding/recommend-skills", {
    method: "POST",
    body: JSON.stringify({ category }),
  });
}

// ---------------------------------------------------------------------------
// Expert Sample Answers API
// ---------------------------------------------------------------------------

export interface ExpertSampleAnswerItem {
  id: string;
  question: string;
  answer: string;
  isPublished: boolean;
  source: string;
  sortOrder: number;
  publishedAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface ExpertSuggestedQuestionItem {
  id: string;
  question: string;
  source: string;
  sortOrder: number;
}

export interface ExpertSampleAnswersSummary {
  eligible: boolean;
  publishedCount: number;
  draftCount: number;
  suggestedCount: number;
  maxPublished: number;
  remainingPublishSlots: number;
  maxQuestions: number;
  completed: boolean;
}

export interface ExpertSampleAnswersResponse {
  answers: ExpertSampleAnswerItem[];
  suggestedQuestions: ExpertSuggestedQuestionItem[];
  summary: ExpertSampleAnswersSummary;
}

export interface ExpertSampleAnswerMutationResponse {
  message: string;
  sampleAnswer: ExpertSampleAnswerItem | ExpertSuggestedQuestionItem;
  summary: ExpertSampleAnswersSummary;
}

export interface ExpertSampleAnswerDeleteResponse {
  message: string;
  clearedId: string;
  suggestedQuestion: ExpertSuggestedQuestionItem;
  summary: ExpertSampleAnswersSummary;
}

export type ExpertSampleAnswerTone = "casual" | "professional" | "concise";

export interface ExpertSampleAnswerImproveResponse {
  improved: string;
  options: {
    casual: string;
    professional: string;
    concise: string;
  };
  source: string;
  notice?: string;
}

export async function getExpertSampleAnswers(): Promise<ExpertSampleAnswersResponse> {
  return apiFetch<ExpertSampleAnswersResponse>("/api/expert/sample-answers", {
    method: "GET",
    cache: "no-store",
  });
}

export async function createExpertSampleAnswer(payload: {
  questionId: string;
  answer: string;
  isPublished?: boolean;
}): Promise<ExpertSampleAnswerMutationResponse> {
  return apiFetch<ExpertSampleAnswerMutationResponse>("/api/expert/sample-answers", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateExpertSampleAnswer(
  sampleAnswerId: string,
  payload: {
    answer: string;
    isPublished?: boolean;
  },
): Promise<ExpertSampleAnswerMutationResponse> {
  return apiFetch<ExpertSampleAnswerMutationResponse>(
    `/api/expert/sample-answers/${encodeURIComponent(sampleAnswerId)}`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  );
}

export async function setExpertSampleAnswerPublishStatus(
  sampleAnswerId: string,
  isPublished: boolean,
): Promise<ExpertSampleAnswerMutationResponse> {
  return apiFetch<ExpertSampleAnswerMutationResponse>(
    `/api/expert/sample-answers/${encodeURIComponent(sampleAnswerId)}/publish`,
    {
      method: "PATCH",
      body: JSON.stringify({ isPublished }),
    },
  );
}

export async function deleteExpertSampleAnswer(
  sampleAnswerId: string,
): Promise<ExpertSampleAnswerDeleteResponse> {
  return apiFetch<ExpertSampleAnswerDeleteResponse>(
    `/api/expert/sample-answers/${encodeURIComponent(sampleAnswerId)}`,
    {
      method: "DELETE",
    },
  );
}

export async function improveExpertSampleAnswer(payload: {
  questionId?: string;
  question?: string;
  draftAnswer: string;
  tone?: ExpertSampleAnswerTone;
}): Promise<ExpertSampleAnswerImproveResponse> {
  return apiFetch<ExpertSampleAnswerImproveResponse>("/api/expert/sample-answers/ai-improve", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// LinkedIn Login API
// ---------------------------------------------------------------------------

export interface LinkedinLoginPayload {
  authCode: string;
  email?: string;
  fullName?: string;
  linkedinId?: string;
  redirectUri?: string;
}

export async function linkedinLogin(payload: LinkedinLoginPayload): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/api/auth/linkedin", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface LinkedinConnectResponse {
  message: string;
  linkedinProfile: {
    fullName: string;
    email: string;
    picture: string;
  };
  expert: Record<string, unknown>;
}

export async function connectExpertLinkedin(
  payload: Pick<LinkedinLoginPayload, "authCode" | "redirectUri">,
): Promise<LinkedinConnectResponse> {
  return apiFetch<LinkedinConnectResponse>("/api/expert/onboarding/linkedin/connect", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function seekerLinkedinLogin(payload: LinkedinLoginPayload): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/api/seeker-auth/linkedin", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// Admin Auth API
// ---------------------------------------------------------------------------

export interface AdminLoginPayload {
  email: string;
  password: string;
  otp?: string;
}

export interface AdminAuthUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  idleConfig?: AdminIdleConfig;
  lastActivityAt?: string | null;
}

export interface AdminAuthResponse {
  token: string;
  user: AdminAuthUser;
  idleConfig?: AdminIdleConfig;
}

export type AdminOtpRequiredResponse = { requiresOtp: true; message: string };

export async function adminLogin(payload: AdminLoginPayload): Promise<AdminAuthResponse | AdminOtpRequiredResponse> {
  try {
    return await apiFetch<AdminAuthResponse | AdminOtpRequiredResponse>("/api/admin/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid email or password";
    if (isIncorrectCredentialsMessage(message)) {
      throw new Error("Invalid email or password");
    }
    throw error instanceof Error ? error : new Error(message);
  }
}

export async function getAdminMe(): Promise<AdminAuthUser> {
  return adminApiFetch<AdminAuthUser>("/api/admin/auth/me", {
    method: "GET",
  });
}

export async function adminHeartbeat(options?: { signal?: AbortSignal }): Promise<{
  ok: boolean;
  lastActivityAt: string;
  idleConfig: AdminIdleConfig;
}> {
  return adminApiFetch("/api/admin/auth/heartbeat", {
    method: "POST",
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}

export async function adminLogout(): Promise<void> {
  try {
    await adminApiFetch<{ ok: boolean }>("/api/admin/auth/logout", {
      method: "POST",
    });
  } catch {
    // Best-effort revocation; client still clears local session.
  }
}

// ---------------------------------------------------------------------------
// Admin Settings & Public Config API
// ---------------------------------------------------------------------------

export interface SettingItem {
  key: string;
  value: string;
  description?: string;
}

export interface PublicConfig {
  emailEnabled: boolean;
  smsEnabled: boolean;
  googleLoginEnabled: boolean;
  linkedinLoginEnabled: boolean;
  googleClientId?: string;
  linkedinClientId?: string;
  seekerIdleConfig?: SeekerIdleConfig;
  expertIdleConfig?: ExpertIdleConfig;
}

export async function getPublicConfig(): Promise<PublicConfig> {
  return apiFetch<PublicConfig>("/api/auth/config", {
    method: "GET",
  });
}

export async function expertHeartbeat(options?: {
  signal?: AbortSignal;
  exempt?: boolean;
}): Promise<{
  ok: boolean;
  lastActivityAt: string;
  idleConfig: ExpertIdleConfig;
}> {
  return apiFetch("/api/auth/heartbeat", {
    method: "POST",
    ...(options?.exempt ? { headers: { "X-Expert-Activity": "exempt" } } : {}),
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}

export async function expertLogout(): Promise<void> {
  try {
    await apiFetch<{ ok: boolean }>("/api/auth/logout", {
      method: "POST",
    });
  } catch {
    // Best-effort revocation; client clears local session anyway.
  }
}

export async function getSettings(): Promise<SettingItem[]> {
  return adminApiFetch<SettingItem[]>("/api/admin/settings", {
    method: "GET",
  });
}

export async function updateSettings(settings: Record<string, string>): Promise<{ message: string }> {
  return adminApiFetch<{ message: string }>("/api/admin/settings", {
    method: "PUT",
    body: JSON.stringify({ settings }),
  });
}

// ---------------------------------------------------------------------------
// Admin Applications API
// ---------------------------------------------------------------------------

export interface BackendExpertApplicationRecord extends Record<string, unknown> {
  id: string;
  applicationNumber?: string | null;
  fullName: string;
  email: string;
  phone?: string | null;
  status?: string | null;
  frontendStatus?: string;
  submittedAt?: string | null;
  updatedAt?: string | null;
  reviewerNote?: string | null;
}

export interface AdminApplicationsPage {
  items: BackendExpertApplicationRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasPreviousPage: boolean;
    hasNextPage: boolean;
  };
}

const adminApplicationRequests = new Map<
  string,
  Promise<BackendExpertApplicationRecord>
>();

export async function getAdminApplications({
  status,
  page = 1,
  limit = 20,
}: { status?: string; page?: number; limit?: number } = {}): Promise<AdminApplicationsPage> {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (status && status !== "all") params.set("status", status);
  return adminApiFetch<AdminApplicationsPage>(`/api/admin/applications?${params.toString()}`, {
    method: "GET",
  });
}

export async function getAdminApplication(
  appId: string,
): Promise<BackendExpertApplicationRecord> {
  const requestKey = appId.trim();
  const existingRequest = adminApplicationRequests.get(requestKey);
  if (existingRequest) return existingRequest;

  const request = adminApiFetch<BackendExpertApplicationRecord>(
    `/api/admin/applications/${encodeURIComponent(requestKey)}`,
    { method: "GET" },
  );
  adminApplicationRequests.set(requestKey, request);

  const clearRequest = () => {
    if (adminApplicationRequests.get(requestKey) === request) {
      adminApplicationRequests.delete(requestKey);
    }
  };
  void request.then(clearRequest, clearRequest);

  return request;
}

export type AdminDigilockerDocument = {
  id: string;
  documentType: string | null;
  documentName: string | null;
  issuerId: string | null;
  issuerName: string | null;
  mimeType: string | null;
  fileSize: number | null;
  sha256: string | null;
  downloadStatus: string;
  failureDescription: string | null;
  fetchedAt: string | null;
  available: boolean;
};

export async function getAdminDigilockerDocuments(appId: string): Promise<AdminDigilockerDocument[]> {
  const response = await adminApiFetch<{ items: AdminDigilockerDocument[] }>(
    `/api/admin/applications/${encodeURIComponent(appId)}/digilocker-documents`,
    { method: "GET" },
  );
  return response.items;
}

export async function getAdminDigilockerDocumentBlobUrl(
  appId: string,
  documentId: string,
): Promise<string> {
  const response = await fetch(
    `${BASE_URL}/api/admin/applications/${encodeURIComponent(appId)}/digilocker-documents/${encodeURIComponent(documentId)}/file`,
    { headers: { Authorization: `Bearer ${getAdminToken() || ""}` } },
  );
  if (!response.ok) {
    const data = await response.json().catch(() => ({})) as { message?: string };
    throw new ApiError(data.message || "Could not load DigiLocker document", response.status);
  }
  return URL.createObjectURL(await response.blob());
}

export interface UpdateApplicationStatusPayload {
  status: ApplicationStatus;
  reviewerNote?: string;
  isBlacklisted?: boolean;
}

export async function updateAdminApplicationStatus(
  appId: string,
  payload: UpdateApplicationStatusPayload,
): Promise<{ message: string; expert: BackendExpertApplicationRecord }> {
  return adminApiFetch<{ message: string; expert: BackendExpertApplicationRecord }>(
    `/api/admin/applications/${encodeURIComponent(appId)}/status`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export async function updateAdminApplicationSectionDecision(
  appId: string,
  payload: {
    sectionId?: string;
    decision?: string | null;
    note?: string;
    notes?: Array<{ id: string; author: string; avatar: string; timestamp: string; text: string }>;
    clarificationStatus?: "waiting" | "received";
    sectionDecisions?: Record<string, unknown>;
  },
): Promise<{ message: string; expert: BackendExpertApplicationRecord }> {
  return adminApiFetch<{ message: string; expert: BackendExpertApplicationRecord }>(
    `/api/admin/applications/${encodeURIComponent(appId)}/section-decision`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export async function sendAdminApplicationDropoutFollowUp(
  appId: string,
  force: boolean = false,
): Promise<{
  message: string;
  lastFollowUpSentAt: string;
  expert: BackendExpertApplicationRecord;
}> {
  return adminApiFetch<{
    message: string;
    lastFollowUpSentAt: string;
    expert: BackendExpertApplicationRecord;
  }>(`/api/admin/applications/${encodeURIComponent(appId)}/dropout-followup`, {
    method: "POST",
    body: JSON.stringify({ force }),
  });
}

export async function getAdminApplicationStats(): Promise<Record<string, number>> {
  return adminApiFetch<Record<string, number>>("/api/admin/applications/stats", {
    method: "GET",
  });
}

export interface AdminDashboardGmvPoint {
  date: string;
  label: string;
  amountPaise: number;
}

export interface AdminDashboardSessionSlice {
  type: string;
  label: string;
  count: number;
  percent: number;
}

export interface AdminDashboardActivityItem {
  id: string;
  text: string;
  timestamp: string;
  icon: "check" | "alert" | "user" | "refund";
}

export interface AdminDashboardOverviewResponse {
  range: "14D" | "30D" | "90D";
  generatedAt: string;
  degradedSections: string[];
  gmv: {
    currentMonthPaise: number;
    previousMonthPaise: number;
    deltaPercent: number | null;
    trend: AdminDashboardGmvPoint[];
  };
  users: {
    totalUsers: number;
    newThisWeek: number;
    seekersCount: number;
    expertsCount: number;
  };
  experts: {
    activeExperts: number;
    newThisWeek: number;
    approvalRatePercent: number | null;
  };
  applications: {
    pending: number;
    inReview: number;
    onHold: number;
    notSubmitted: number;
    overdue: number;
    rejected: number;
  };
  disputes: {
    openCount: number;
    newOpenCount: number;
    underReviewCount: number;
  };
  refunds: {
    mtdPaise: number;
    mtdCount: number;
  };
  payouts: {
    queuedPaise: number;
    queuedCount: number;
    holdCount: number;
    processingCount: number;
  };
  sessionsByType: AdminDashboardSessionSlice[];
  recentActivity: AdminDashboardActivityItem[];
}

export async function getAdminDashboardOverview(
  range: "14D" | "30D" | "90D" = "14D",
  options?: { signal?: AbortSignal; passive?: boolean },
): Promise<AdminDashboardOverviewResponse> {
  return adminApiFetch<AdminDashboardOverviewResponse>(
    `/api/admin/dashboard/overview?range=${encodeURIComponent(range)}`,
    {
      method: "GET",
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.passive ? { headers: { "X-Admin-Activity": "passive" } } : {}),
    },
  );
}

// ---------------------------------------------------------------------------
// Seeker Auth API
// ---------------------------------------------------------------------------

export interface SeekerRegisterResponse {
  message: string;
  seekerId: string;
  email: string;
  phone: string;
  resendAttempts?: number;
  maxResendAttempts?: number;
  blockedUntil?: string | null;
}

export async function registerSeeker(payload: RegisterPayload): Promise<SeekerRegisterResponse> {
  return apiFetch<SeekerRegisterResponse>("/api/seeker-auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface VerifySeekerOtpPayload {
  seekerId: string;
  code: string;
}

export async function verifySeekerOtp(payload: VerifySeekerOtpPayload): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/api/seeker-auth/verify-otp", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface ResendSeekerOtpPayload {
  seekerId: string;
}

export async function resendSeekerOtp(payload: ResendSeekerOtpPayload): Promise<ResendOtpResponse> {
  return apiFetch<ResendOtpResponse>("/api/seeker-auth/resend-otp", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getSeekerResendStatus(seekerId: string): Promise<ResendStatusResponse> {
  return apiFetch<ResendStatusResponse>("/api/seeker-auth/resend-status", {
    method: "POST",
    body: JSON.stringify({ seekerId }),
  });
}

export class SeekerOtpRequiredError extends Error {
  seekerId: string;
  email: string;
  phone: string;
  resendAttempts?: number;
  maxResendAttempts?: number;
  blockedUntil?: string | null;

  constructor(payload: {
    message: string;
    seekerId: string;
    email: string;
    phone: string;
    resendAttempts?: number;
    maxResendAttempts?: number;
    blockedUntil?: string | null;
  }) {
    super(payload.message);
    this.name = "SeekerOtpRequiredError";
    this.seekerId = payload.seekerId;
    this.email = payload.email;
    this.phone = payload.phone || "";
    this.resendAttempts = payload.resendAttempts;
    this.maxResendAttempts = payload.maxResendAttempts;
    this.blockedUntil = payload.blockedUntil;
  }
}

export async function seekerLogin(payload: LoginPayload): Promise<AuthResponse> {
  const response = await fetch(`${BASE_URL}/api/seeker-auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));

  if (response.status === 403 && (data as { requiresOtp?: boolean }).requiresOtp) {
    const otpData = data as {
      message: string;
      seekerId: string;
      email: string;
      phone?: string;
      resendAttempts?: number;
      maxResendAttempts?: number;
      blockedUntil?: string | null;
    };
    throw new SeekerOtpRequiredError({
      message: otpData.message,
      seekerId: otpData.seekerId,
      email: otpData.email,
      phone: otpData.phone || "",
      resendAttempts: otpData.resendAttempts,
      maxResendAttempts: otpData.maxResendAttempts,
      blockedUntil: otpData.blockedUntil,
    });
  }

  if (!response.ok) {
    let message =
      (data as { message?: string }).message ||
      (response.status === 401 ? "Invalid email or password" : `Request failed with status ${response.status}`);
    if (isIncorrectCredentialsMessage(message)) {
      message = "Invalid email or password";
    }
    const code = (data as { code?: string }).code;
    throw new ApiError(message, response.status, code, data as ApiErrorData);
  }

  return data as AuthResponse;
}

export async function getSeekerPublicConfig(): Promise<PublicConfig> {
  return apiFetch<PublicConfig>("/api/seeker-auth/config", {
    method: "GET",
  });
}

export interface SeekerOnboardingPayload {
  selectedCategory: string;
  selectedTopics: string[];
  needsText: string;
  selectedNeedChips: string[];
  selectedFormats: string[];
  selectedBudget: string;
  selectedLanguages: string[];
  location: string;
  additionalContext: string;
  profilePhotoSrc?: string;
  onboardingMetadata?: Record<string, unknown>;
  phone?: string;
}

export type SeekerOnboardingStep =
  | "category"
  | "needs"
  | "format"
  | "budget"
  | "personalisation"
  | "review";

export type UpdateSeekerOnboardingPayload = Partial<SeekerOnboardingPayload> & {
  fullName?: string;
  category?: string;
  step?: SeekerOnboardingStep | string;
};

export interface UpdateSeekerOnboardingResponse {
  message: string;
  seeker: Record<string, unknown>;
}

export async function updateSeekerOnboarding(
  payload: UpdateSeekerOnboardingPayload,
  profilePhoto?: File,
): Promise<UpdateSeekerOnboardingResponse> {
  let body: BodyInit;
  if (profilePhoto) {
    const formData = new FormData();
    for (const [key, value] of Object.entries(payload)) {
      if (value === undefined) continue;
      formData.append(
        key,
        typeof value === "string" ? value : JSON.stringify(value),
      );
    }
    formData.append("profilePhoto", profilePhoto);
    body = formData;
  } else {
    body = JSON.stringify(payload);
  }

  return apiFetch<UpdateSeekerOnboardingResponse>("/api/seeker/profile", {
    method: "PUT",
    body,
  });
}

export interface SubmitSeekerOnboardingResponse {
  message: string;
  seeker: Record<string, unknown>;
}

export async function submitSeekerOnboarding(
  payload: SeekerOnboardingPayload,
): Promise<SubmitSeekerOnboardingResponse> {
  return apiFetch<SubmitSeekerOnboardingResponse>("/api/seeker/submit", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getSeekerProfile(): Promise<Record<string, unknown>> {
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem("jatayu_seeker_user");
      if (raw) return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      // Ignore parse error
    }
  }
  return {};
}

export function getSeekerMe(): Promise<Record<string, unknown>> {
  return apiFetch<Record<string, unknown>>("/api/seeker/me");
}

export async function seekerHeartbeat(options?: { signal?: AbortSignal }): Promise<{
  ok: boolean;
  lastActivityAt: string;
  idleConfig: SeekerIdleConfig;
}> {
  return apiFetch("/api/seeker-auth/heartbeat", {
    method: "POST",
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}

export async function seekerLogout(): Promise<void> {
  try {
    await apiFetch<{ ok: boolean }>("/api/seeker-auth/logout", {
      method: "POST",
    });
  } catch {
    // Best-effort revocation; client clears local session anyway.
  }
}

// ---------------------------------------------------------------------------
// Featured Matches API
// ---------------------------------------------------------------------------

export interface FeaturedMatchQuery {
  category?: string;
  topics?: string[];
  limit?: number;
  throwOnError?: boolean;
}

export async function getFeaturedMatches(
  query?: FeaturedMatchQuery,
): Promise<Expert[]> {
  const params = new URLSearchParams();
  if (query?.category) params.set("category", query.category);
  if (query?.limit) params.set("limit", String(query.limit));
  if (query?.topics && query.topics.length > 0) {
    params.set("topics", query.topics.join(","));
  }

  const queryString = params.toString() ? `?${params.toString()}` : "";

  return apiFetch<unknown>(`/api/seeker/featured-matches${queryString}`, {
    method: "GET",
  })
    .then((res) => {
      let rawList: Record<string, unknown>[] = [];
      if (Array.isArray(res)) {
        rawList = res as Record<string, unknown>[];
      } else if (res && typeof res === "object") {
        const obj = res as Record<string, unknown>;
        if (Array.isArray(obj.matches)) {
          rawList = obj.matches as Record<string, unknown>[];
        } else if (Array.isArray(obj.data)) {
          rawList = obj.data as Record<string, unknown>[];
        }
      }

      return rawList.map((item) => normalizeExpert(item));
    })
    .catch((err) => {
      if (query?.throwOnError) throw err;
      return [];
    });
}

// ---------------------------------------------------------------------------
// Public Expert API
// ---------------------------------------------------------------------------

export async function getPublicExpert(expertId: string): Promise<Expert | null> {
  if (!expertId) return null;

  // 1. Try direct public expert endpoint by target ID or UUID
  try {
    const res = await apiFetch<unknown>(`/api/public/experts/${encodeURIComponent(expertId)}`, {
      method: "GET",
      cache: "no-store",
    });
    if (res && typeof res === "object") {
      const norm = normalizeExpert(res as Record<string, unknown>);
      if (norm && norm.name && norm.name !== "Verified Expert") {
        return norm;
      }
    }
  } catch {
    // continue
  }

  // 2. Search public experts list to match slug (e.g., "aditya-kane") with real database UUID
  try {
    const listRes = await getPublicExperts({ limit: 100 });
    const targetSlug = expertSlug(expertId);

    const match = listRes.rawExperts?.find((item) => {
      const nameSlug = expertSlug(item.fullName || item.name || "");
      return item.id === expertId || nameSlug === targetSlug;
    });

    if (match && match.id) {
      try {
        const detailRes = await apiFetch<unknown>(`/api/public/experts/${encodeURIComponent(match.id)}`, {
          method: "GET",
          cache: "no-store",
        });
        if (detailRes && typeof detailRes === "object") {
          return normalizeExpert(detailRes as Record<string, unknown>);
        }
      } catch {
        // fallback to match object
      }
      return normalizeExpert(match as unknown as Record<string, unknown>);
    }
  } catch {
    // continue
  }

  return getExpertById(expertId) ?? null;
}

export interface PublicExpertAvailability {
  id: string;
  days: string[];
  fromTime: string;
  toTime: string;
}

export interface PublicExpertApiItem {
  id: string;
  fullName?: string;
  name?: string;
  professionalTitle?: string;
  role?: string;
  tagLine?: string;
  bio?: string;
  profilePhotoSrc?: string;
  category?: string;
  skills?: string[];
  focusAreas?: string[];
  topics?: string[];
  languages?: string[];
  experienceLevel?: string;
  targetAudience?: string[];
  timezone?: string;
  selectedFormats?: string[];
  selectedLengths?: string[];
  formatPrices?: Record<string, string | number>;
  price?: number;
  replyTime?: string | null;
  replyTimeMinutes?: number | null;
  availabilities?: PublicExpertAvailability[];
  sampleAnswers?: Array<{
    id?: string;
    question: string;
    answer: string;
    publishedAt?: string | null;
    sortOrder?: number;
  }>;
  matchTier?: number;
}

export interface PaginationInfo {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface FilterOptions {
  categories: string[];
  languages: string[];
  price: {
    min: number;
    max: number;
  };
  availability: Array<{
    value: number;
    label: string;
  }>;
}

export interface PublicExpertsQueryParams {
  page?: number;
  limit?: number;
  category?: string;
  sessionType?: string;
  search?: string;
  topics?: string[];
  topic?: string;
  languages?: string[];
  language?: string;
  ratings?: string[];
  rating?: string;
  minPrice?: number;
  maxPrice?: number;
  availability?: string | number;
  sortBy?: string;
  sort?: string;
}

export interface PublicExpertsResponse {
  experts: Expert[];
  suggestions?: Expert[];
  rawExperts?: PublicExpertApiItem[];
  pagination: PaginationInfo;
  filters: FilterOptions;
}

export async function getSeekerDiscoverExperts(
  params: PublicExpertsQueryParams = {}
): Promise<PublicExpertsResponse> {
  const urlParams = new URLSearchParams();
  urlParams.set("page", String(params.page || 1));
  urlParams.set("limit", String(params.limit || 12));

  if (params.category) urlParams.set("category", params.category);
  if (params.sessionType) urlParams.set("sessionType", params.sessionType);
  if (params.search) urlParams.set("search", params.search);
  if (params.topic) urlParams.set("topic", params.topic);
  if (params.topics && params.topics.length > 0) urlParams.set("topics", params.topics.join(","));
  if (params.language) urlParams.set("language", params.language);
  if (params.languages && params.languages.length > 0) urlParams.set("languages", params.languages.join(","));
  if (params.rating) urlParams.set("rating", params.rating);
  if (params.ratings && params.ratings.length > 0) urlParams.set("ratings", params.ratings.join(","));
  if (params.minPrice !== undefined) urlParams.set("minPrice", String(params.minPrice));
  if (params.maxPrice !== undefined) urlParams.set("maxPrice", String(params.maxPrice));
  if (params.availability) urlParams.set("availability", String(params.availability));
  const sortVal = params.sort || params.sortBy;
  if (sortVal) {
    urlParams.set("sort", sortVal);
    urlParams.set("sortBy", sortVal);
  }

  const queryString = urlParams.toString();
  const res = await apiFetch<Record<string, unknown>>(`/api/seeker/discover?${queryString}`, {
    method: "GET",
  });

  const rawExpertsList = (
    Array.isArray(res.experts)
      ? res.experts
      : Array.isArray(res.matches)
        ? res.matches
        : Array.isArray(res.data)
          ? res.data
          : []
  ) as Record<string, unknown>[];

  const experts = rawExpertsList.map((item) => normalizeExpert(item));
  const rawSuggestions = Array.isArray(res.suggestions)
    ? res.suggestions as Record<string, unknown>[]
    : [];
  const suggestions = rawSuggestions.map((item) => normalizeExpert(item));

  const paginationRaw = (res.pagination || {}) as Record<string, unknown>;
  const pagination: PaginationInfo = {
    page: Number(paginationRaw.page) || params.page || 1,
    limit: Number(paginationRaw.limit) || params.limit || 12,
    total: typeof paginationRaw.total === "number" ? paginationRaw.total : experts.length,
    totalPages: typeof paginationRaw.totalPages === "number" ? paginationRaw.totalPages : Math.ceil(experts.length / (params.limit || 12)) || 1,
    hasNextPage: typeof paginationRaw.hasNextPage === "boolean" ? paginationRaw.hasNextPage : (params.page || 1) < (Math.ceil(experts.length / (params.limit || 12)) || 1),
    hasPreviousPage: typeof paginationRaw.hasPreviousPage === "boolean" ? paginationRaw.hasPreviousPage : (params.page || 1) > 1,
  };

  const filtersRaw = (res.filters || {}) as Record<string, unknown>;
  const priceRaw = (filtersRaw.price || {}) as Record<string, unknown>;
  const filters: FilterOptions = {
    categories: Array.isArray(filtersRaw.categories) ? filtersRaw.categories.map(String) : [],
    languages: Array.isArray(filtersRaw.languages) ? filtersRaw.languages.map(String) : [],
    price: {
      min: typeof priceRaw.min === "number" ? priceRaw.min : 0,
      max: typeof priceRaw.max === "number" ? priceRaw.max : 300000,
    },
    availability: Array.isArray(filtersRaw.availability)
      ? (filtersRaw.availability as Array<{ value: number; label: string }>)
      : [],
  };

  return {
    experts,
    suggestions,
    rawExperts: rawExpertsList as unknown as PublicExpertApiItem[],
    pagination,
    filters,
  };
}

export async function getPublicExperts(
  params: PublicExpertsQueryParams = {}
): Promise<PublicExpertsResponse> {
  const urlParams = new URLSearchParams();
  urlParams.set("page", String(params.page || 1));
  urlParams.set("limit", String(params.limit || 12));

  if (params.category) urlParams.set("category", params.category);
  if (params.sessionType) urlParams.set("sessionType", params.sessionType);
  if (params.search) urlParams.set("search", params.search);
  if (params.topic) {
    urlParams.set("topic", params.topic);
  }
  if (params.topics && params.topics.length > 0) {
    urlParams.set("topics", params.topics.join(","));
  }
  if (params.language) {
    urlParams.set("language", params.language);
  }
  if (params.languages && params.languages.length > 0) {
    urlParams.set("languages", params.languages.join(","));
  }
  if (params.rating) {
    urlParams.set("rating", params.rating);
  }
  if (params.ratings && params.ratings.length > 0) {
    urlParams.set("ratings", params.ratings.join(","));
  }
  if (params.minPrice !== undefined) urlParams.set("minPrice", String(params.minPrice));
  if (params.maxPrice !== undefined) urlParams.set("maxPrice", String(params.maxPrice));
  if (params.availability) urlParams.set("availability", String(params.availability));
  const sortVal = params.sort || params.sortBy;
  if (sortVal) {
    urlParams.set("sort", sortVal);
    urlParams.set("sortBy", sortVal);
  }

  const queryString = urlParams.toString();
  const res = await apiFetch<Record<string, unknown>>(`/api/public/experts?${queryString}`, {
    method: "GET",
  });

  const rawExpertsList = (
    Array.isArray(res.experts)
      ? res.experts
      : Array.isArray(res.data)
        ? res.data
        : []
  ) as Record<string, unknown>[];

  const experts = rawExpertsList.map((item) => normalizeExpert(item));
  const rawSuggestions = Array.isArray(res.suggestions)
    ? res.suggestions as Record<string, unknown>[]
    : [];
  const suggestions = rawSuggestions.map((item) => normalizeExpert(item));

  const paginationRaw = (res.pagination || {}) as Record<string, unknown>;
  const pagination: PaginationInfo = {
    page: Number(paginationRaw.page) || params.page || 1,
    limit: Number(paginationRaw.limit) || params.limit || 12,
    total: typeof paginationRaw.total === "number" ? paginationRaw.total : experts.length,
    totalPages: typeof paginationRaw.totalPages === "number" ? paginationRaw.totalPages : Math.ceil(experts.length / (params.limit || 12)) || 1,
    hasNextPage: typeof paginationRaw.hasNextPage === "boolean" ? paginationRaw.hasNextPage : (params.page || 1) < (Math.ceil(experts.length / (params.limit || 12)) || 1),
    hasPreviousPage: typeof paginationRaw.hasPreviousPage === "boolean" ? paginationRaw.hasPreviousPage : (params.page || 1) > 1,
  };

  const filtersRaw = (res.filters || {}) as Record<string, unknown>;
  const priceRaw = (filtersRaw.price || {}) as Record<string, unknown>;
  const filters: FilterOptions = {
    categories: Array.isArray(filtersRaw.categories) ? filtersRaw.categories.map(String) : [],
    languages: Array.isArray(filtersRaw.languages) ? filtersRaw.languages.map(String) : [],
    price: {
      min: typeof priceRaw.min === "number" ? priceRaw.min : 0,
      max: typeof priceRaw.max === "number" ? priceRaw.max : 300000,
    },
    availability: Array.isArray(filtersRaw.availability)
      ? (filtersRaw.availability as Array<{ value: number; label: string }>)
      : [],
  };

  return {
    experts,
    suggestions,
    rawExperts: rawExpertsList as unknown as PublicExpertApiItem[],
    pagination,
    filters,
  };
}

// ---------------------------------------------------------------------------
// Expert Requests API
// ---------------------------------------------------------------------------

export interface ExpertRequestsQueryParams {
  status?: string;
  page?: number;
  limit?: number;
  sort?: string;
}

export interface ExpertRequestsResponse {
  requests: ClientRequest[];
  pagination: PaginationInfo;
  counts?: Record<string, number>;
}

export function normalizeClientRequest(item: Record<string, unknown>): ClientRequest {
  const seekerObj = (item.seeker || {}) as Record<string, unknown>;
  const amountsObj = (item.amounts || {}) as Record<string, unknown>;

  const reqStatusStr = String(item.requestStatus || item.status || "new").toLowerCase();
  const validStatus: RequestStatus =
    reqStatusStr === "completed"
      ? "completed"
      : reqStatusStr === "cancelled"
        ? "cancelled"
      : reqStatusStr === "accepted" || reqStatusStr === "confirmed"
      ? "accepted"
      : reqStatusStr === "declined" || reqStatusStr === "rejected"
        ? "declined"
        : reqStatusStr === "pending"
          ? "pending"
          : reqStatusStr === "awaiting_expert"
            ? "new"
            : "new";

  const clientName = String(
    seekerObj.fullName || item.seekerName || item.clientName || item.userName || "Client"
  );
  const clientAvatar = String(
    seekerObj.profilePhotoSrc || item.seekerAvatar || item.clientAvatar || item.userAvatar || "/assets/img/avatar1.png"
  );

  const title = String(item.subject || item.title || item.topic || "Consultation Session");
  const description = String(item.context || item.description || item.notes || item.summary || "");

  let price = 0;
  if (typeof amountsObj.total === "number") {
    price = String(amountsObj.unit || "paise").toLowerCase() === "paise"
      ? amountsObj.total / 100
      : amountsObj.total;
  } else if (typeof item.totalAmount === "number") {
    price = item.totalAmount / 100;
  } else if (typeof item.payableAmount === "number") {
    price = item.payableAmount / 100;
  } else if (typeof item.price === "number") {
    price = item.price;
  }

  let dateLabel = String(item.dateLabel || item.requestedDate || "");
  let durationLabel = String(item.durationLabel || item.duration || "");

  if (item.scheduledStartAt) {
    const startDate = parseUtcDate(item.scheduledStartAt as string | Date | number);
    if (startDate) {
      dateLabel = formatUtcToLocalDate(startDate, { month: "short", day: "numeric", year: "numeric" });

      if (item.scheduledEndAt) {
        const endDate = parseUtcDate(item.scheduledEndAt as string | Date | number);
        if (endDate) {
          const startTimeStr = formatUtcToLocalTime(startDate);
          const endTimeStr = formatUtcToLocalTime(endDate);
          durationLabel = `${startTimeStr} - ${endTimeStr}`;
        }
      }
    }
  }

  if (!dateLabel) dateLabel = "Not scheduled";
  if (!durationLabel) durationLabel = "Duration unavailable";

  const consultationType = String(item.consultationType || "video").toLowerCase();
  const formatLabel = String(
    item.formatLabel ||
    (consultationType === "video"
      ? "Video call"
      : consultationType === "text" || consultationType === "chat"
        ? "Text chat"
        : "Async consultation")
  );

  const createdAtParsed = parseUtcDate(item.createdAt as string | Date | number);
  const timeAgoLabel = createdAtParsed
    ? formatUtcRelativeTime(createdAtParsed)
    : String(item.timeAgo || "Recently");

  return {
    id: String(item.id || item._id || `req-${Math.random().toString(36).substring(2, 9)}`),
    clientName,
    clientAvatar,
    title,
    description,
    status: validStatus,
    urgent: Boolean(item.urgent),
    repeatClient: Boolean(item.repeatClient),
    isPoked: Boolean(item.isPoked),
    pokeCount: typeof item.pokeCount === "number" ? item.pokeCount : undefined,
    price,
    timeAgo: timeAgoLabel,
    dateLabel,
    durationLabel,
    formatLabel,
    createdAt: createdAtParsed ? createdAtParsed.getTime() : Date.now(),
    declineReason: item.declineReasonNotes
      ? String(item.declineReasonNotes)
      : item.declineReason
        ? String(item.declineReason)
        : undefined,
    declineNotes: item.declineReasonNotes
      ? String(item.declineReasonNotes)
      : item.declineNotes
        ? String(item.declineNotes)
        : undefined,
    expertProfessionalTitle: item.expertProfessionalTitle
      ? String(item.expertProfessionalTitle)
      : undefined,
    scheduledStartAt: item.scheduledStartAt ? String(item.scheduledStartAt) : undefined,
    scheduledEndAt: item.scheduledEndAt ? String(item.scheduledEndAt) : undefined,
    rawItem: item,
  };
}

export async function getExpertRequests(
  params: ExpertRequestsQueryParams = {},
  options?: { passive?: boolean },
): Promise<ExpertRequestsResponse> {
  const urlParams = new URLSearchParams();
  urlParams.set("status", params.status || "all");
  urlParams.set("page", String(params.page || 1));
  urlParams.set("limit", String(params.limit || 20));
  urlParams.set("sort", params.sort || "newest");

  const queryString = urlParams.toString();
  const res = await apiFetch<Record<string, unknown>>(`/api/expert/requests?${queryString}`, {
    method: "GET",
    ...(options?.passive ? { headers: { "X-Expert-Activity": "passive" } } : {}),
  });

  const rawList = (
    Array.isArray(res.requests)
      ? res.requests
      : Array.isArray(res.data)
        ? res.data
        : Array.isArray(res)
          ? res
          : []
  ) as Record<string, unknown>[];

  const requests = rawList.map((item) => normalizeClientRequest(item));

  const paginationRaw = (res.pagination || {}) as Record<string, unknown>;
  const totalPages =
    typeof paginationRaw.totalPages === "number"
      ? paginationRaw.totalPages
      : typeof paginationRaw.pages === "number"
        ? (paginationRaw.pages as number)
        : Math.ceil(requests.length / (params.limit || 20)) || 1;

  const pagination: PaginationInfo = {
    page: Number(paginationRaw.page) || params.page || 1,
    limit: Number(paginationRaw.limit) || params.limit || 20,
    total: typeof paginationRaw.total === "number" ? paginationRaw.total : requests.length,
    totalPages,
    hasNextPage:
      typeof paginationRaw.hasNextPage === "boolean"
        ? paginationRaw.hasNextPage
        : (params.page || 1) < totalPages,
    hasPreviousPage:
      typeof paginationRaw.hasPreviousPage === "boolean"
        ? paginationRaw.hasPreviousPage
        : (params.page || 1) > 1,
  };

  const counts = (res.counts || {}) as Record<string, number>;

  return {
    requests,
    pagination,
    counts,
  };
}

export async function getExpertRequestById(bookingId: string): Promise<Record<string, unknown>> {
  const response = await apiFetch<{ request: Record<string, unknown> }>(
    `/api/expert/requests/${encodeURIComponent(bookingId)}`,
    { method: "GET" },
  );
  return response.request;
}

export interface ExpertRequestDecisionPayload {
  decision: "accept" | "accepted" | "decline" | "declined" | "reschedule";
  reasonCode?: string;
  reasonNotes?: string;
  reason?: string;
  notes?: string;
  proposedSlots?: Array<{ date: string; time: string }>;
}

export function toReasonCode(reason?: string): string {
  if (!reason) return "scheduling_conflict";
  const lower = reason.toLowerCase();
  if (lower.includes("not available") || lower.includes("schedule") || lower.includes("conflict") || lower.includes("available")) {
    return "scheduling_conflict";
  }
  if (lower.includes("outside expertise") || lower.includes("expertise")) {
    return "outside_expertise";
  }
  if (lower.includes("out of scope") || lower.includes("scope")) {
    return "out_of_scope";
  }
  if (lower.includes("budget") || lower.includes("fee")) {
    return "budget_mismatch";
  }
  if (lower.includes("notice") || lower.includes("lead")) {
    return "short_notice";
  }
  return "scheduling_conflict";
}

export type ExpertCancellationReasonCode =
  | "scheduling_conflict"
  | "emergency_unavailability"
  | "technical_issue"
  | "outside_expertise"
  | "other";

export interface ExpertCancellationPreview {
  bookingId: string;
  status: string;
  eligible: boolean;
  ineligibleReasonCode: string | null;
  ineligibleMessage?: string | null;
  joinBeforeMinutes?: number;
  tier: "free_window" | "late_window" | "provider_cancelled" | null;
  refundPercentage: number;
  freeWindowHours: number;
  hoursUntilStart: number;
  cutoffAt: string;
  minNoticeHours: number;
  allowInsideJoinWindow: boolean;
  isLateCancellation: boolean;
  penaltyFlagged: boolean;
  amounts: {
    consultationFee: number;
    platformFee: number;
    gst: number;
    totalAmount: number;
    payableAmount: number;
    creditsUsed: number;
    creditAmount: number;
    refundCashPaise: number;
    refundCredits: number;
    refundCreditAmountPaise: number;
    deductionPaise: number;
    currency: string;
    unit: string;
  };
  refundCashPaise: number;
  refundCredits: number;
  refundCreditAmountPaise: number;
  deductionPaise: number;
  refundMethod: "razorpay" | "wallet" | "mixed" | "none";
  processingEstimate: string;
}

export interface CancelExpertBookingRequest {
  reasonCode: ExpertCancellationReasonCode;
  reasonNotes: string;
  idempotencyKey?: string;
}

export interface CancelExpertBookingResponse {
  message: string;
  request: Record<string, unknown>;
  refundOutcome: "completed" | "pending" | "retry_pending" | "not_applicable";
  reused: boolean;
}

export async function fetchExpertCancellationPreview(
  bookingId: string,
): Promise<ExpertCancellationPreview> {
  const response = await apiFetch<{ preview: ExpertCancellationPreview }>(
    `/api/expert/requests/${encodeURIComponent(bookingId)}/cancellation-preview`,
    { method: "GET" },
  );
  return response.preview;
}

export async function cancelExpertBooking(
  bookingId: string,
  payload: CancelExpertBookingRequest,
): Promise<CancelExpertBookingResponse> {
  return apiFetch<CancelExpertBookingResponse>(
    `/api/expert/requests/${encodeURIComponent(bookingId)}/cancel`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function submitExpertRequestDecision(
  bookingId: string,
  payload: ExpertRequestDecisionPayload
): Promise<{ message: string; request?: ClientRequest }> {
  const res = await apiFetch<Record<string, unknown>>(
    `/api/expert/requests/${encodeURIComponent(bookingId)}/decision`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );

  const requestObj = res.request ? normalizeClientRequest(res.request as Record<string, unknown>) : undefined;

  return {
    message: String(res.message || "Decision submitted successfully"),
    request: requestObj,
  };
}

export async function updateExpertRequestStatusApi(
  requestId: string,
  status: RequestStatus,
  declineReason?: string,
  declineNotes?: string
): Promise<{ message: string; request?: ClientRequest }> {
  try {
    const isDeclined = status === "declined";
    const isAccepted = status === "accepted";
    const decisionVal = isDeclined ? "declined" : isAccepted ? "accepted" : (status as unknown as "accepted" | "declined");

    return await submitExpertRequestDecision(requestId, {
      decision: decisionVal,
      ...(isDeclined
        ? {
          reasonCode: toReasonCode(declineReason),
          reasonNotes: declineNotes || declineReason || "",
          reason: declineReason,
          notes: declineNotes,
        }
        : {}),
    });
  } catch {
    // Fallback to PATCH /api/expert/requests/:requestId/status if decision endpoint fails
    const res = await apiFetch<Record<string, unknown>>(
      `/api/expert/requests/${encodeURIComponent(requestId)}/status`,
      {
        method: "PATCH",
        body: JSON.stringify({
          status,
          ...(declineReason ? { declineReason, reasonCode: toReasonCode(declineReason) } : {}),
          ...(declineNotes ? { declineNotes, reasonNotes: declineNotes } : {}),
        }),
      }
    );

    const requestObj = res.request ? normalizeClientRequest(res.request as Record<string, unknown>) : undefined;

    return {
      message: String(res.message || "Status updated successfully"),
      request: requestObj,
    };
  }
}

export type CreatedBookingDisputeResult = {
  dispute: {
    id: string;
    disputeNumber: string;
    bookingId: string;
    status: string;
    reasonCode: string;
    reasonLabels?: string[] | null;
  };
  payoutAlreadySettled?: boolean;
};

export async function createExpertBookingDispute(
  bookingId: string,
  payload: {
    reasons: string[];
    description: string;
    reasonCode?: string;
  }
): Promise<CreatedBookingDisputeResult> {
  return apiFetch<CreatedBookingDisputeResult>(
    `/api/expert/requests/${encodeURIComponent(bookingId)}/dispute`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}
