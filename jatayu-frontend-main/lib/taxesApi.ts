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

async function adminTaxFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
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

export type TaxStatus = "active" | "inactive";

export interface TaxCategoryOption {
  id: string;
  name: string;
  status: string;
  technicalKey?: string | null;
}

export interface TaxRecord {
  id: string;
  name: string;
  percentage: number;
  applicableSessionTypeIds: string[];
  applicableCategories: Array<{ id: string; name: string; status: string }>;
  status: TaxStatus;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TaxAuditLogEntry {
  id: string;
  taxConfigId: string;
  taxName: string;
  action: "created" | "updated" | "enabled" | "disabled" | "deleted";
  previousPercentage: number | null;
  updatedPercentage: number | null;
  previousCategories: Array<{ id: string; name: string }> | null;
  updatedCategories: Array<{ id: string; name: string }> | null;
  previousStatus: string | null;
  updatedStatus: string | null;
  actorId?: string | null;
  actorName: string;
  createdAt: string;
}

export async function getAdminTaxes(params: {
  search?: string;
  status?: string;
  categoryId?: string;
  page?: number;
  limit?: number;
} = {}): Promise<{
  taxes: TaxRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.status && params.status !== "all") qs.set("status", params.status);
  if (params.categoryId && params.categoryId !== "all") qs.set("categoryId", params.categoryId);
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  const query = qs.toString();
  return adminTaxFetch(`/api/admin/taxes${query ? `?${query}` : ""}`);
}

export async function getAdminTaxCategories(): Promise<{ categories: TaxCategoryOption[] }> {
  return adminTaxFetch("/api/admin/taxes/categories");
}

export async function createAdminTax(payload: {
  name: string;
  percentage: number;
  applicableSessionTypeIds: string[];
  status?: TaxStatus;
}): Promise<{ tax: TaxRecord; message: string }> {
  return adminTaxFetch("/api/admin/taxes", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateAdminTax(
  id: string,
  payload: {
    name: string;
    percentage: number;
    applicableSessionTypeIds: string[];
  },
): Promise<{ tax: TaxRecord; message: string }> {
  return adminTaxFetch(`/api/admin/taxes/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function toggleAdminTaxStatus(
  id: string,
  status: TaxStatus,
): Promise<{ tax: TaxRecord; message: string }> {
  return adminTaxFetch(`/api/admin/taxes/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export async function deleteAdminTax(id: string): Promise<{ id: string; deleted: boolean; message: string }> {
  return adminTaxFetch(`/api/admin/taxes/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function getTaxAuditLogs(params: {
  taxConfigId?: string;
  page?: number;
  limit?: number;
} = {}): Promise<{
  logs: TaxAuditLogEntry[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}> {
  const qs = new URLSearchParams();
  if (params.taxConfigId) qs.set("taxConfigId", params.taxConfigId);
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  const query = qs.toString();
  return adminTaxFetch(`/api/admin/taxes/audit-logs${query ? `?${query}` : ""}`);
}
