import { ApiError, getAdminToken } from "@/lib/api";
import { handleAdminApiUnauthorized } from "@/lib/adminIdleSession";
import { publicApiBase } from "@/lib/publicApiBase";

const BASE_URL = publicApiBase();

async function parseJsonSafe(res: Response) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

async function adminCommissionFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAdminToken();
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
  if (res.status === 401 || res.status === 403) {
    handleAdminApiUnauthorized(res.status, typeof data?.code === "string" ? data.code : undefined);
  }
  if (!res.ok) {
    throw new ApiError(data?.message || "Request failed", res.status, data?.code, data);
  }
  return data as T;
}

export type CommissionScope = "default" | "individual";

export interface DefaultCommissionConfig {
  id: string;
  scope: "default";
  expertId: null;
  percentage: number;
  status: string;
  updatedByAdminId?: string | null;
  updatedByAdminName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExpertCommissionRow {
  expertId: string;
  expertName: string;
  email: string;
  rawStatus: string;
  status: "active" | "inactive";
  defaultCommission: number | null;
  individualCommission: number | null;
  applicableCommission: number | null;
  commissionType: CommissionScope;
  isConfigured: boolean;
  lastUpdated?: string | null;
}

export interface CommissionAuditLogEntry {
  id: string;
  commissionConfigId?: string | null;
  scope: CommissionScope;
  expertId?: string | null;
  expertName?: string | null;
  action: "created" | "updated" | "reset";
  previousPercentage: number | null;
  updatedPercentage: number | null;
  previousType: CommissionScope | null;
  updatedType: CommissionScope | null;
  actorId?: string | null;
  actorName: string;
  notes?: string | null;
  createdAt: string;
}

export async function getAdminExpertCommissions(params: {
  search?: string;
  commissionType?: string;
  status?: string;
  page?: number;
  limit?: number;
} = {}): Promise<{
  defaultCommission: DefaultCommissionConfig | null;
  experts: ExpertCommissionRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.commissionType && params.commissionType !== "all") qs.set("commissionType", params.commissionType);
  if (params.status && params.status !== "all") qs.set("status", params.status);
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  const query = qs.toString();
  return adminCommissionFetch(`/api/admin/commissions/experts${query ? `?${query}` : ""}`);
}

export async function upsertDefaultCommission(percentage: number): Promise<{
  defaultCommission: DefaultCommissionConfig;
  message: string;
}> {
  return adminCommissionFetch("/api/admin/commissions/default", {
    method: "PUT",
    body: JSON.stringify({ percentage }),
  });
}

export async function upsertIndividualCommission(expertId: string, percentage: number): Promise<{
  commission: DefaultCommissionConfig;
  message: string;
}> {
  return adminCommissionFetch(`/api/admin/commissions/experts/${encodeURIComponent(expertId)}`, {
    method: "PUT",
    body: JSON.stringify({ percentage }),
  });
}

export async function resetIndividualCommission(expertId: string): Promise<{
  expertId: string;
  applicableCommission: number;
  commissionType: "default";
  defaultCommission: number;
  message: string;
}> {
  return adminCommissionFetch(`/api/admin/commissions/experts/${encodeURIComponent(expertId)}/reset`, {
    method: "POST",
  });
}

export async function getCommissionAuditLogs(params: {
  expertId?: string;
  scope?: string;
  page?: number;
  limit?: number;
} = {}): Promise<{
  logs: CommissionAuditLogEntry[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}> {
  const qs = new URLSearchParams();
  if (params.expertId) qs.set("expertId", params.expertId);
  if (params.scope && params.scope !== "all") qs.set("scope", params.scope);
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  const query = qs.toString();
  return adminCommissionFetch(`/api/admin/commissions/audit-logs${query ? `?${query}` : ""}`);
}
