import { getAdminToken } from "@/lib/api";
import { handleAdminApiUnauthorized } from "@/lib/adminIdleSession";
import { publicApiBase } from "@/lib/publicApiBase";

export type AdminSessionStatusFilter =
  | "all"
  | "confirmed"
  | "awaiting_expert"
  | "completed"
  | "cancelled"
  | "payment_failed"
  | "expired"
  | "payment_pending"
  | "declined"
  | "disputed";

export type AdminCancelReasonCode =
  | "expert_suspended"
  | "fraudulent_booking"
  | "operational_issue"
  | "support_request"
  | "other";

export const ADMIN_CANCEL_REASON_OPTIONS: ReadonlyArray<{
  value: AdminCancelReasonCode;
  label: string;
}> = [
  { value: "expert_suspended", label: "Cancels due to expert suspension" },
  { value: "fraudulent_booking", label: "Cancels fraudulent booking" },
  { value: "operational_issue", label: "Platform or operational issue" },
  { value: "support_request", label: "Cancelled via support request" },
  { value: "other", label: "Other" },
];

export type AdminBookingKpis = {
  total: number;
  confirmed: number;
  awaiting_expert: number;
  completed: number;
  cancelled: number;
  payment_failed: number;
  disputed: number;
};

export type AdminBookingListItem = {
  id: string;
  referenceId: string;
  status: string;
  paymentStatus: string;
  refundReviewStatus: string | null;
  refundStatus: string | null;
  holdSettlementForReview: boolean;
  consultationType: string;
  subject: string;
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
  customerId: string;
  customerName: string;
  customerEmail: string | null;
  customerAvatar: string | null;
  expertId: string;
  expertName: string;
  expertEmail: string | null;
  expertAvatar: string | null;
  expertCategory: string | null;
  cancelledByRole: string | null;
  cancelledAt: string | null;
  createdAt: string;
};

export type AdminBookingsListResponse = {
  items: AdminBookingListItem[];
  total: number;
  page: number;
  totalPages: number;
  limit: number;
  kpis: AdminBookingKpis;
};

export type AdminBookingParticipant = {
  id: string;
  fullName: string;
  email?: string | null;
  phone?: string | null;
  profilePhotoSrc?: string | null;
  location?: string | null;
  professionalTitle?: string | null;
  category?: string | null;
  status?: string | null;
  isBlacklisted?: boolean;
};

export type AdminBookingPaymentRecord = {
  id: string;
  bookingId: string;
  provider: string;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  amount: number;
  currency: string;
  status: string;
  verifiedAt: string | null;
  paidAt: string | null;
  razorpayRefundId: string | null;
  refundStatus: string | null;
  refundedAmount: number;
  refundRequestedAt: string | null;
  refundedAt: string | null;
  refundFailureCode: string | null;
  refundFailureDescription: string | null;
};

export type AdminBookingTimelineEvent = {
  id: string;
  action: string;
  title: string;
  timestamp: string;
  actorRole: string;
  actorId: string | null;
  reasonCode: string | null;
  reasonLabel: string | null;
  notes: string | null;
  metadata: Record<string, unknown> | null;
};

export type AdminBookingCancellationPolicy = {
  eligible: boolean;
  ineligibleReasonCode: string | null;
  ineligibleMessage?: string | null;
  tier: string | null;
  refundPercentage: number;
  settlementHeld?: boolean;
  cutoffAt: string;
  refundCashPaise: number;
  refundCredits: number;
  processingEstimate: string;
};

export type AdminBookingDetailRecord = {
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
  expertName: string;
  expertProfessionalTitle: string | null;
  expertProfilePhotoSrc: string | null;
  consultationFee: number;
  platformFee: number;
  gst: number;
  creditsUsed: number;
  creditAmount: number;
  totalAmount: number;
  payableAmount: number;
  currency: string;
  paymentStatus: string;
  refundStatus: string | null;
  refundReviewStatus: string | null;
  holdSettlementForReview: boolean;
  cancelledAt: string | null;
  cancelledByRole: string | null;
  cancelledById: string | null;
  cancellationReasonCode: string | null;
  cancellationReasonLabel: string | null;
  cancellationNotes: string | null;
  expertCancellationNotes: string | null;
  cancellationTier: string | null;
  refundPercentage: number | null;
  refundCashAmount: number;
  refundCreditsAmount: number;
  declineReasonCode?: string | null;
  declineReasonNotes?: string | null;
  confirmedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
};

export type AdminBookingDetailResponse = {
  booking: AdminBookingDetailRecord;
  seeker: AdminBookingParticipant | null;
  expert: AdminBookingParticipant | null;
  payments: AdminBookingPaymentRecord[];
  review: {
    id?: string;
    rating?: number;
    comment?: string | null;
    createdAt?: string;
  } | null;
  auditLogs: Array<Record<string, unknown>>;
  timeline: AdminBookingTimelineEvent[];
  cancellationPolicy: AdminBookingCancellationPolicy;
};

export type AdminCancelBookingPayload = {
  reasonCode: AdminCancelReasonCode;
  seekerNotes: string;
  expertNotes: string;
  holdSettlementForReview: boolean;
  idempotencyKey?: string;
};

export type AdminCancelBookingResponse = {
  message: string;
  booking: AdminBookingDetailRecord;
  refundOutcome: "completed" | "pending" | "retry_pending" | "settlement_held" | "not_applicable";
  holdSettlementForReview: boolean;
  reused: boolean;
};

export type AdminSessionApiError = Error & {
  status?: number;
  code?: string;
};

async function adminBookingRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${publicApiBase()}/api/admin/bookings${path}`, {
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
        : "Unable to process admin session request",
    ) as AdminSessionApiError;
    err.status = response.status;
    if (code) {
      err.code = code;
    }
    throw err;
  }

  return data as T;
}

export function listAdminBookings({
  page = 1,
  limit = 20,
  status = "all",
  consultationType = "all",
  search = "",
  signal,
}: {
  page?: number;
  limit?: number;
  status?: AdminSessionStatusFilter;
  consultationType?: string;
  search?: string;
  signal?: AbortSignal;
} = {}): Promise<AdminBookingsListResponse> {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (status && status !== "all") {
    params.set("status", status);
  }
  if (consultationType && consultationType !== "all") {
    params.set("consultationType", consultationType);
  }
  if (search.trim()) {
    params.set("search", search.trim());
  }
  return adminBookingRequest<AdminBookingsListResponse>(
    `?${params.toString()}`,
    signal ? { signal } : undefined,
  );
}

export function getAdminBookingDetail(bookingId: string): Promise<AdminBookingDetailResponse> {
  return adminBookingRequest<AdminBookingDetailResponse>(`/${encodeURIComponent(bookingId)}`);
}

export function cancelAdminBooking(
  bookingId: string,
  payload: AdminCancelBookingPayload,
): Promise<AdminCancelBookingResponse> {
  return adminBookingRequest<AdminCancelBookingResponse>(
    `/${encodeURIComponent(bookingId)}/cancel`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function getAdminSessionReviewHref(bookingId: string): string {
  return `/admin/sessions/review/?bookingId=${encodeURIComponent(bookingId)}`;
}

export function formatPaiseToRupees(paise?: number | null): string {
  const rupees = Number(paise || 0) / 100;
  return `₹${rupees.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function formatDurationMinutesLabel(durationMinutes?: number | null): string {
  const mins = Number(durationMinutes || 30);
  if (!Number.isFinite(mins) || mins <= 0) return "30 mins";
  return `${Math.round(mins)} ${Math.round(mins) === 1 ? "min" : "mins"}`;
}

export function formatConsultationTypeLabel(rawType?: string | null): string {
  const normalized = String(rawType || "video").trim().toLowerCase();
  if (normalized === "video") return "1:1 Video Call";
  if (normalized === "text" || normalized === "written" || normalized === "chat") {
    return "1:1 Chat";
  }
  if (normalized === "shoutout") return "Video Shoutout";
  if (normalized === "audio") return "Audio Call";
  if (normalized === "group" || normalized === "live") return "Group Session";
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

export function formatAdminSessionStatus(rawStatus?: string | null): {
  label: string;
  tone: "confirmed" | "pending" | "completed" | "cancelled" | "neutral";
} {
  const normalized = String(rawStatus || "").trim().toLowerCase();
  switch (normalized) {
    case "confirmed":
      return { label: "Confirmed", tone: "confirmed" };
    case "awaiting_expert":
      return { label: "Awaiting Expert", tone: "pending" };
    case "completed":
      return { label: "Completed", tone: "completed" };
    case "cancelled":
      return { label: "Cancelled", tone: "cancelled" };
    case "payment_failed":
      return { label: "Payment Failed", tone: "neutral" };
    case "expired":
      return { label: "Expired", tone: "neutral" };
    case "declined":
      return { label: "Declined", tone: "cancelled" };
    case "payment_pending":
      return { label: "Payment Pending", tone: "pending" };
    case "disputed":
      return { label: "Disputed", tone: "cancelled" };
    default:
      return {
        label: normalized
          ? normalized
              .replaceAll("_", " ")
              .replace(/\b\w/g, (c) => c.toUpperCase())
          : "Unknown",
        tone: "neutral",
      };
  }
}

export function formatAdminPaymentStatus(
  rawPaymentStatus?: string | null,
  refundReviewStatus?: string | null,
  refundPercentage?: number | null,
): {
  label: string;
  tone: "paid" | "pending" | "held" | "failed";
} {
  const normalized = String(rawPaymentStatus || "pending").trim().toLowerCase();
  if (normalized === "refund_held") {
    return { label: "Settlement Held for Review", tone: "held" };
  }
  if (normalized === "refund_failed" || refundReviewStatus === "review_required") {
    return { label: "Refund Under Review", tone: "failed" };
  }
  if (normalized === "paid") {
    return { label: "Paid", tone: "paid" };
  }
  if (normalized === "paid_with_credits") {
    return { label: "Paid with Credits", tone: "paid" };
  }
  if (normalized === "refunded") {
    return { label: "Refunded", tone: "paid" };
  }
  if (normalized === "partially_refunded") {
    return {
      label: `${refundPercentage ?? 50}% Refunded`,
      tone: "pending",
    };
  }
  if (normalized === "refund_pending") {
    return { label: "Refund Pending", tone: "pending" };
  }
  if (normalized === "failed") {
    return { label: "Payment Failed", tone: "failed" };
  }
  return { label: "Pending", tone: "pending" };
}
