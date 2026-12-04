import { getAdminToken } from "@/lib/api";
import { handleAdminApiUnauthorized } from "@/lib/adminIdleSession";
import type { ExpertUser, UserStatus } from "@/lib/adminUserManagement";
import { publicApiBase } from "@/lib/publicApiBase";

export type AdminExpertsResponse = {
  items: ExpertUser[];
  counts: {
    all: number;
    active: number;
    on_hold: number;
    suspended: number;
  };
  pagination: { page: number; limit: number; total: number; totalPages: number };
};

export type ExpertTimelinePhase = "pre_approval" | "approval" | "post_approval";

export type ExpertTimelineFilterCategory =
  | "all"
  | "pre_approval"
  | "onboarding"
  | "sessions"
  | "wallet"
  | "account";

export type ExpertTimelineEvent = {
  id: string;
  phase: ExpertTimelinePhase;
  category: string;
  filterGroup: Exclude<ExpertTimelineFilterCategory, "all">;
  eventType: string;
  title: string;
  badgeLabel: string;
  action: string;
  timestamp: string;
  actor: {
    id?: string | number | null;
    name: string;
    role: string;
  };
  description: string;
  sectionId?: string;
  bookingId?: string;
  ticketId?: string;
  amountPaise?: number;
  amountDisplay?: string;
  amountTone?: "positive" | "negative" | "neutral";
  metadata?: Record<string, unknown>;
};

export type ExpertTimelineCounts = Partial<Record<ExpertTimelineFilterCategory, number>> & {
  all: number;
  sessions: number;
  wallet: number;
  account: number;
};

export type ExpertTimelineResponse = {
  items: ExpertTimelineEvent[];
  total: number;
  hasMore: boolean;
  counts: ExpertTimelineCounts;
  warnings?: string[];
};

export type AdminExpertDetail = {
  expert: ExpertUser;
  bookings: Array<{
    id: string;
    seekerId: string;
    seekerName: string;
    subject: string;
    status: string;
    consultationType: string;
    scheduledStartAt: string;
    scheduledEndAt: string;
    createdAt: string;
    amount: number;
    paymentStatus: string;
  }>;
  credentials: Array<{
    id: string;
    type: string;
    title: string;
    issuer: string;
    issueDate?: string;
    documentUrl?: string;
  }>;
  availabilities: Array<{
    id: string;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    isAvailable: boolean;
  }>;
  timeline?: ExpertTimelineResponse;
};

async function adminExpertRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${publicApiBase()}/api/admin/experts${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${getAdminToken() || ""}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    handleAdminApiUnauthorized(response.status, typeof data?.code === "string" ? data.code : undefined);
    throw new Error(data.message || "Unable to load expert records");
  }
  return data as T;
}

export function getAdminExperts({ page = 1, limit = 100, search = "", status = "all" } = {}) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit), status });
  if (search.trim()) params.set("search", search.trim());
  return adminExpertRequest<AdminExpertsResponse>(`?${params.toString()}`);
}

export function getAdminExpert(expertId: string) {
  return adminExpertRequest<AdminExpertDetail>(`/${encodeURIComponent(expertId)}`);
}

export function getAdminExpertTimeline(
  expertId: string,
  params: { category?: ExpertTimelineFilterCategory; limit?: number; offset?: number } = {},
) {
  const query = new URLSearchParams();
  if (params.category && params.category !== "all") query.set("category", params.category);
  if (typeof params.limit === "number") query.set("limit", String(params.limit));
  if (typeof params.offset === "number") query.set("offset", String(params.offset));
  const qs = query.toString();
  return adminExpertRequest<ExpertTimelineResponse>(
    `/${encodeURIComponent(expertId)}/timeline${qs ? `?${qs}` : ""}`,
  );
}

export function updateAdminExpertStatus(id: string, status: UserStatus) {
  return adminExpertRequest<{ message: string; expert: ExpertUser }>(`/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}
