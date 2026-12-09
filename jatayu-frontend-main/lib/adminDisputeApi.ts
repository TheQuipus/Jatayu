import { getAdminToken } from "@/lib/api";
import { handleAdminApiUnauthorized } from "@/lib/adminIdleSession";
import { publicApiBase } from "@/lib/publicApiBase";

export type DisputeStatus =
  | "open"
  | "under_review"
  | "dismissed"
  | "warned"
  | "suspended"
  | "resolved";

export type DisputeModerationAction = "dismiss" | "warn" | "suspend";

export type AdminDisputeParticipant = {
  id: string | null;
  role: "seeker" | "expert";
  roleLabel: string;
  name: string;
  email: string | null;
  phone: string | null;
  avatar: string | null;
  accountStatus: string;
  isBlacklisted: boolean;
};

export type AdminDisputeSessionSummary = {
  id: string;
  referenceId: string;
  subject: string;
  consultationType: string;
  scheduledStartAt: string;
  scheduledEndAt: string;
  durationMinutes: number;
  status: string;
  paymentStatus: string;
  totalAmount: number;
};

export type AdminDisputeItem = {
  id: string;
  disputeNumber: string;
  bookingId: string;
  sessionReferenceId: string;
  raisedByRole: "expert" | "seeker" | "admin";
  raisedById: string;
  reasonCode: string;
  reasonLabels: string[];
  description: string;
  status: DisputeStatus;
  actionTaken: string | null;
  resolutionType: string | null;
  resolutionNotes: string | null;
  warningMessage: string | null;
  resolvedByAdminId: string | null;
  resolvedByAdmin?: {
    id: string;
    fullName: string;
    email: string;
  } | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  complainer: AdminDisputeParticipant;
  complainee: AdminDisputeParticipant;
  session: AdminDisputeSessionSummary | null;
};

export type AdminDisputeCounts = {
  total: number;
  open: number;
  dismissed: number;
  warned: number;
  suspended: number;
  blacklisted: number;
  resolved: number;
  byExperts: number;
  bySeekers: number;
};

export type AdminDisputesListResponse = {
  items: AdminDisputeItem[];
  counts: AdminDisputeCounts;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

export type AdminDisputeDetailResponse = {
  dispute: AdminDisputeItem;
  booking: {
    id: string;
    referenceId: string;
    seekerId: string;
    expertId: string;
    status: string;
    consultationType: string;
    subject: string;
    context: string;
    scheduledStartAt: string;
    scheduledEndAt: string;
    timezone: string;
    durationMinutes: number;
    consultationFee: number;
    platformFee: number;
    gst: number;
    creditsUsed: number;
    creditAmount: number;
    totalAmount: number;
    payableAmount: number;
    currency: string;
    paymentStatus: string;
    createdAt: string;
  } | null;
  seeker: {
    id: string;
    fullName: string;
    email?: string | null;
    phone?: string | null;
    profilePhotoSrc?: string | null;
    location?: string | null;
    status?: string | null;
    isBlacklisted?: boolean;
  } | null;
  expert: {
    id: string;
    fullName: string;
    email?: string | null;
    phone?: string | null;
    profilePhotoSrc?: string | null;
    professionalTitle?: string | null;
    category?: string | null;
    status?: string | null;
    isBlacklisted?: boolean;
  } | null;
  payout: {
    id: string;
    status: string;
    holdReason?: string | null;
    netAmountPaise?: number;
  } | null;
  payments: Array<{
    id: string;
    razorpayOrderId?: string | null;
    razorpayPaymentId?: string | null;
    status: string;
    amount: number;
    refundStatus?: string | null;
  }>;
  review: {
    id?: string;
    rating?: number;
    comment?: string | null;
    createdAt?: string;
  } | null;
  timeline: Array<{
    id: string;
    action: string;
    title: string;
    timestamp: string;
    actorRole: string;
    notes: string | null;
  }>;
};

export type AdminDisputeApiError = Error & {
  status?: number;
  code?: string;
};

async function adminDisputeRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${publicApiBase()}/api/admin/disputes${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${getAdminToken() || ""}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = typeof data?.code === "string" ? data.code : undefined;
    handleAdminApiUnauthorized(response.status, code);
    const err = new Error(
      typeof data?.message === "string" && data.message.trim()
        ? data.message
        : `Unable to process dispute request (HTTP ${response.status})`,
    ) as AdminDisputeApiError;
    err.status = response.status;
    err.code = code;
    throw err;
  }

  return data as T;
}

export async function listAdminDisputes(params?: {
  status?: string;
  raisedByRole?: "all" | "expert" | "seeker";
  search?: string;
  page?: number;
  limit?: number;
  signal?: AbortSignal;
}): Promise<AdminDisputesListResponse> {
  const query = new URLSearchParams();
  if (params?.status && params.status !== "all") query.set("status", params.status);
  if (params?.raisedByRole && params.raisedByRole !== "all") {
    query.set("raisedByRole", params.raisedByRole);
  }
  if (params?.search?.trim()) query.set("search", params.search.trim());
  if (params?.page) query.set("page", String(params.page));
  if (params?.limit) query.set("limit", String(params.limit));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return adminDisputeRequest<AdminDisputesListResponse>(suffix, {
    signal: params?.signal,
  });
}

export async function getAdminDisputeDetail(
  disputeId: string,
  signal?: AbortSignal,
): Promise<AdminDisputeDetailResponse> {
  return adminDisputeRequest<AdminDisputeDetailResponse>(
    `/${encodeURIComponent(disputeId)}`,
    { signal },
  );
}

export async function resolveAdminDispute(
  disputeId: string,
  payload: {
    action: DisputeModerationAction;
    resolutionNotes?: string;
    warningMessage?: string;
  },
): Promise<{ dispute: AdminDisputeItem }> {
  return adminDisputeRequest<{ dispute: AdminDisputeItem }>(
    `/${encodeURIComponent(disputeId)}/resolve`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export function getAdminDisputeReviewHref(disputeId: string): string {
  return `/admin/sessions/disputes?disputeId=${encodeURIComponent(disputeId)}`;
}

export function formatDisputeStatus(
  status?: string | null,
  complaineeRole?: string | null,
): {
  label: string;
  tone: "open" | "dismissed" | "warned" | "suspended" | "resolved";
} {
  const normalized = String(status || "").trim().toLowerCase();
  const targetLabel = complaineeRole === "expert" ? "Expert" : "Client";
  switch (normalized) {
    case "open":
    case "under_review":
      return {
        label: normalized === "under_review" ? "Under Review" : "Open",
        tone: "open",
      };
    case "dismissed":
      return { label: "Dismissed", tone: "dismissed" };
    case "warned":
      return { label: "Warned", tone: "warned" };
    case "suspended":
      return { label: `${targetLabel} Suspended`, tone: "suspended" };
    case "resolved":
      return { label: "Resolved", tone: "resolved" };
    default:
      return { label: normalized ? normalized.replace(/_/g, " ") : "Open", tone: "open" };
  }
}

