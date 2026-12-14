import { ApiError, getAdminToken } from "@/lib/api";
import { handleAdminApiUnauthorized } from "@/lib/adminIdleSession";
import { publicApiBase } from "@/lib/publicApiBase";

export type SessionTypeStatus = "active" | "inactive";

export interface SessionTypeRecord {
  id: string;
  name: string;
  description: string | null;
  technicalKey: string | null;
  isOperationallySupported: boolean;
  aliases: string[];
  status: SessionTypeStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface SessionTypeListResponse {
  sessionTypes: SessionTypeRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const BASE_URL = publicApiBase();

async function parseJsonSafe(res: Response) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

async function adminSessionTypeFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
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

export function getAdminSessionTypes(params: {
  search?: string;
  status?: "all" | SessionTypeStatus;
  page?: number;
  limit?: number;
} = {}): Promise<SessionTypeListResponse> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.status && params.status !== "all") qs.set("status", params.status);
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  const query = qs.toString();
  return adminSessionTypeFetch<SessionTypeListResponse>(
    `/api/admin/session-types${query ? `?${query}` : ""}`,
  );
}

export function createAdminSessionType(payload: {
  name: string;
  description?: string | null;
  status?: SessionTypeStatus;
}): Promise<{ sessionType: SessionTypeRecord }> {
  return adminSessionTypeFetch("/api/admin/session-types", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateAdminSessionType(
  sessionTypeId: string,
  payload: {
    name?: string;
    description?: string | null;
    status?: SessionTypeStatus;
  },
): Promise<{ sessionType: SessionTypeRecord }> {
  return adminSessionTypeFetch(`/api/admin/session-types/${encodeURIComponent(sessionTypeId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function toggleAdminSessionTypeStatus(
  sessionTypeId: string,
  status: SessionTypeStatus,
): Promise<{ sessionType: SessionTypeRecord }> {
  return adminSessionTypeFetch(
    `/api/admin/session-types/${encodeURIComponent(sessionTypeId)}/status`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    },
  );
}

export function deleteAdminSessionType(
  sessionTypeId: string,
): Promise<{ id: string; deleted: boolean }> {
  return adminSessionTypeFetch(`/api/admin/session-types/${encodeURIComponent(sessionTypeId)}`, {
    method: "DELETE",
  });
}

export async function fetchActiveSessionTypes(options: { onlySupported?: boolean } = {}): Promise<SessionTypeRecord[]> {
  const qs = options.onlySupported ? "?supported=true" : "";
  const res = await fetch(`${BASE_URL}/api/session-types${qs}`, { cache: "no-store" });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(data?.message || "Failed to load session types", res.status, data?.code, data);
  }
  return Array.isArray(data?.sessionTypes) ? data.sessionTypes : [];
}
