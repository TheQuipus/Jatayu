import { ApiError, getAdminToken, getExpertToken, getSeekerToken } from "@/lib/api";
import { handleAdminApiUnauthorized } from "@/lib/adminIdleSession";
import { publicApiBase } from "@/lib/publicApiBase";

export type DiscountCalculationType = "percentage" | "fixed";
export type DiscountScope = "overall" | "category" | "session" | "expert" | "product";
export type DiscountStatus = "active" | "inactive";
export type DiscountEffectiveStatus = "active" | "inactive" | "expired" | "deleted";
export type DiscountCreatorRole = "admin" | "expert";

export interface ApplicableServiceItem {
  expertId: string;
  consultationType: string;
}

export interface DiscountRecord {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  discountType: DiscountCalculationType;
  discountValue: number;
  scope: DiscountScope;
  applicableCategoryIds: string[];
  applicableSessionTypes: string[];
  applicableExpertIds: string[];
  applicableServices: ApplicableServiceItem[];
  applicableCategories?: { id: string; name: string }[];
  applicableExperts?: { id: string; fullName: string }[];
  createdByRole: DiscountCreatorRole;
  createdById: string | null;
  createdByName: string;
  expertId: string | null;
  startDate: string;
  endDate: string;
  usageLimit: number | null;
  perUserLimit: number | null;
  usageCount: number;
  status: DiscountStatus;
  effectiveStatus: DiscountEffectiveStatus;
  isScheduled: boolean;
  isCurrentlyActive: boolean;
  overriddenByAdmin: boolean;
  allowExpertDiscountOverride?: boolean;
  label: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface DiscountListResponse {
  discounts: DiscountRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  stats?: {
    total: number;
    active: number;
    inactive: number;
    expired: number;
    totalUsage: number;
  };
}

export interface DiscountFormOptions {
  categories: { id: string; name: string; status: string }[];
  experts: {
    id: string;
    fullName: string;
    email: string;
    category: string | null;
    services: { consultationType: string; label: string; pricePerMinute: number | null }[];
  }[];
  sessionTypes: { id: string; label: string }[];
}

export interface DiscountAuditLogEntry {
  id: string;
  discountId: string;
  discountName: string;
  action: string;
  actorId: string | null;
  actorName: string | null;
  actorRole: string | null;
  details: string | null;
  metadata: Record<string, unknown> | null;
  occurredAt: string;
}

export interface PublicDiscountSummary {
  id: string;
  name: string;
  discountType: DiscountCalculationType;
  discountValue: number;
  scope: DiscountScope;
  source: DiscountCreatorRole;
  label: string;
  originalPerMinutePrice: number | null;
  discountedPerMinutePrice: number | null;
}

export interface AvailableDiscountOption {
  id: string;
  name: string;
  code: string | null;
  source: DiscountCreatorRole;
  scope: DiscountScope;
  discountType: DiscountCalculationType;
  discountValue: number;
  discountAmountPaise: number;
  finalFeePaise: number;
  startDate?: string;
  endDate?: string;
  label: string;
}

export interface DiscountPreviewResponse {
  preview: {
    originalConsultationFee: number;
    discountAmount: number;
    quipusDiscountAmount?: number;
    expertDiscountAmount?: number;
    consultationFee: number;
    platformFee: number;
    gst: number;
    taxAmount?: number;
    taxName?: string | null;
    taxPercentage?: number;
    totalAmount: number;
    availableDiscounts?: AvailableDiscountOption[];
    invalidSelectedDiscount?: { discountId: string; reason: string } | null;
    appliedDiscount: {
      id: string;
      name: string;
      code: string | null;
      source: DiscountCreatorRole;
      scope: DiscountScope;
      discountType: DiscountCalculationType;
      discountValue: number;
      discountAmountPaise?: number;
      label: string;
    } | null;
  };
}

const BASE_URL = publicApiBase();

async function parseJsonSafe(res: Response) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchWithAuth<T>(
  path: string,
  token: string | null,
  init: RequestInit = {},
  isAdmin = false,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });

  const data = await parseJsonSafe(res);
  if (isAdmin && (res.status === 401 || res.status === 403)) {
    handleAdminApiUnauthorized(res.status, typeof data?.code === "string" ? data.code : undefined);
  }
  if (!res.ok) {
    throw new ApiError(
      data?.message || "Request failed",
      res.status,
      data?.code,
      data,
    );
  }
  return data as T;
}

// ---- Admin APIs ----

export function getAdminDiscounts(params: {
  search?: string;
  type?: string;
  scope?: string;
  status?: string;
  createdByRole?: string;
  validity?: string;
  page?: number;
  limit?: number;
} = {}): Promise<DiscountListResponse> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.type && params.type !== "all") qs.set("type", params.type);
  if (params.scope && params.scope !== "all") qs.set("scope", params.scope);
  if (params.status && params.status !== "all") qs.set("status", params.status);
  if (params.createdByRole && params.createdByRole !== "all") qs.set("createdByRole", params.createdByRole);
  if (params.validity && params.validity !== "all") qs.set("validity", params.validity);
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  const query = qs.toString();
  return fetchWithAuth<DiscountListResponse>(
    `/api/admin/discounts${query ? `?${query}` : ""}`,
    getAdminToken(),
    {},
    true,
  );
}

export function getAdminDiscountFormOptions(): Promise<DiscountFormOptions> {
  return fetchWithAuth<DiscountFormOptions>(
    "/api/admin/discounts/options",
    getAdminToken(),
    {},
    true,
  );
}

export function getAdminDiscountDetail(discountId: string): Promise<{
  discount: DiscountRecord;
  auditLogs: DiscountAuditLogEntry[];
}> {
  return fetchWithAuth(
    `/api/admin/discounts/${encodeURIComponent(discountId)}`,
    getAdminToken(),
    {},
    true,
  );
}

export function createAdminDiscount(payload: Record<string, unknown>): Promise<{
  message: string;
  discount: DiscountRecord;
}> {
  return fetchWithAuth(
    "/api/admin/discounts",
    getAdminToken(),
    { method: "POST", body: JSON.stringify(payload) },
    true,
  );
}

export function updateAdminDiscount(
  discountId: string,
  payload: Record<string, unknown>,
): Promise<{ message: string; discount: DiscountRecord }> {
  return fetchWithAuth(
    `/api/admin/discounts/${encodeURIComponent(discountId)}`,
    getAdminToken(),
    { method: "PATCH", body: JSON.stringify(payload) },
    true,
  );
}

export function toggleAdminDiscountStatus(
  discountId: string,
  status: DiscountStatus,
): Promise<{ message: string; discount: DiscountRecord }> {
  return fetchWithAuth(
    `/api/admin/discounts/${encodeURIComponent(discountId)}/status`,
    getAdminToken(),
    { method: "PATCH", body: JSON.stringify({ status }) },
    true,
  );
}

export function deleteAdminDiscount(discountId: string): Promise<{ message: string; id: string; deleted: boolean }> {
  return fetchWithAuth(
    `/api/admin/discounts/${encodeURIComponent(discountId)}`,
    getAdminToken(),
    { method: "DELETE" },
    true,
  );
}

// ---- Expert APIs ----

export function getExpertDiscounts(params: {
  search?: string;
  status?: string;
  page?: number;
  limit?: number;
} = {}): Promise<DiscountListResponse> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.status && params.status !== "all") qs.set("status", params.status);
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  const query = qs.toString();
  return fetchWithAuth<DiscountListResponse>(
    `/api/expert/discounts${query ? `?${query}` : ""}`,
    getExpertToken(),
  );
}

export function createExpertDiscount(payload: Record<string, unknown>): Promise<{
  message: string;
  discount: DiscountRecord;
}> {
  return fetchWithAuth(
    "/api/expert/discounts",
    getExpertToken(),
    { method: "POST", body: JSON.stringify(payload) },
  );
}

export function updateExpertDiscount(
  discountId: string,
  payload: Record<string, unknown>,
): Promise<{ message: string; discount: DiscountRecord }> {
  return fetchWithAuth(
    `/api/expert/discounts/${encodeURIComponent(discountId)}`,
    getExpertToken(),
    { method: "PATCH", body: JSON.stringify(payload) },
  );
}

export function toggleExpertDiscountStatus(
  discountId: string,
  status: DiscountStatus,
): Promise<{ message: string; discount: DiscountRecord }> {
  return fetchWithAuth(
    `/api/expert/discounts/${encodeURIComponent(discountId)}/status`,
    getExpertToken(),
    { method: "PATCH", body: JSON.stringify({ status }) },
  );
}

export function deleteExpertDiscount(discountId: string): Promise<{ message: string; id: string; deleted: boolean }> {
  return fetchWithAuth(
    `/api/expert/discounts/${encodeURIComponent(discountId)}`,
    getExpertToken(),
    { method: "DELETE" },
  );
}

// ---- Public / Seeker Preview API ----

export function previewBookingDiscount(input: {
  expertId: string;
  consultationType: string;
  durationMinutes: number;
  couponCode?: string | null;
  selectedDiscountId?: string | null;
}): Promise<DiscountPreviewResponse> {
  const seekerToken = getSeekerToken();
  if (seekerToken) {
    return fetchWithAuth<DiscountPreviewResponse>(
      "/api/seeker/bookings/discount-preview",
      seekerToken,
      { method: "POST", body: JSON.stringify(input) },
    );
  }
  return fetchWithAuth<DiscountPreviewResponse>(
    `/api/public/experts/${encodeURIComponent(input.expertId)}/discount-preview`,
    null,
    { method: "POST", body: JSON.stringify(input) },
  );
}
