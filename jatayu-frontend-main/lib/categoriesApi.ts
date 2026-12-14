import { ApiError, getAdminToken } from "@/lib/api";
import { handleAdminApiUnauthorized } from "@/lib/adminIdleSession";
import { publicApiBase } from "@/lib/publicApiBase";

export type CategoryStatus = "active" | "inactive";

export interface CategoryRecord {
  id: string;
  name: string;
  description: string | null;
  status: CategoryStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface CategoryListResponse {
  categories: CategoryRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface CategoryAuditLogEntry {
  id: string;
  categoryId: string;
  categoryName: string;
  action: string;
  actorId: string | null;
  actorName: string | null;
  actorRole: string | null;
  details: string | null;
  metadata: Record<string, unknown> | null;
  occurredAt: string;
}

const BASE_URL = publicApiBase();

async function parseJsonSafe(res: Response) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

async function adminCategoryFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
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
    throw new ApiError(
      data?.message || "Request failed",
      res.status,
      data?.code,
      data,
    );
  }
  return data as T;
}

export function getAdminCategories(params: {
  search?: string;
  status?: "all" | CategoryStatus;
  page?: number;
  limit?: number;
} = {}): Promise<CategoryListResponse> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.status && params.status !== "all") qs.set("status", params.status);
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  const query = qs.toString();
  return adminCategoryFetch<CategoryListResponse>(
    `/api/admin/categories${query ? `?${query}` : ""}`,
  );
}

export async function createAdminCategory(payload: {
  name: string;
  description?: string | null;
  status?: CategoryStatus;
}): Promise<CategoryRecord> {
  const data = await adminCategoryFetch<{ category: CategoryRecord }>("/api/admin/categories", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return data.category;
}

export async function updateAdminCategory(
  categoryId: string,
  payload: {
    name?: string;
    description?: string | null;
    status?: CategoryStatus;
  },
): Promise<CategoryRecord> {
  const data = await adminCategoryFetch<{ category: CategoryRecord }>(
    `/api/admin/categories/${encodeURIComponent(categoryId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
  return data.category;
}

export async function toggleAdminCategoryStatus(
  categoryId: string,
  status: CategoryStatus,
): Promise<CategoryRecord> {
  const data = await adminCategoryFetch<{ category: CategoryRecord }>(
    `/api/admin/categories/${encodeURIComponent(categoryId)}/status`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    },
  );
  return data.category;
}

export function deleteAdminCategory(categoryId: string): Promise<{ deleted: boolean; id: string }> {
  return adminCategoryFetch<{ deleted: boolean; id: string }>(
    `/api/admin/categories/${encodeURIComponent(categoryId)}`,
    { method: "DELETE" },
  );
}

export async function getAdminCategoryAuditLogs(params: {
  categoryId?: string;
  limit?: number;
} = {}): Promise<CategoryAuditLogEntry[]> {
  const qs = new URLSearchParams();
  if (params.categoryId) qs.set("categoryId", params.categoryId);
  if (params.limit) qs.set("limit", String(params.limit));
  const query = qs.toString();
  const data = await adminCategoryFetch<{ logs: CategoryAuditLogEntry[] }>(
    `/api/admin/categories/audit-logs${query ? `?${query}` : ""}`,
  );
  return data.logs ?? [];
}

export async function fetchActiveCategories(): Promise<CategoryRecord[]> {
  try {
    const res = await fetch(`${BASE_URL}/api/categories`, { cache: "no-store" });
    if (!res.ok) return [];
    const data = await parseJsonSafe(res);
    return Array.isArray(data?.categories) ? (data.categories as CategoryRecord[]) : [];
  } catch {
    return [];
  }
}
