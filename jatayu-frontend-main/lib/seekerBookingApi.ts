import { getSeekerToken } from "@/lib/api";
import { generateUUID } from "@/lib/uuid";
import type { CalendarBooking, BookingDetail, BookingPaymentStatus } from "@/lib/seekerDashboard";
import type { ExpertiseTag } from "@/lib/experts";
import type { ConsultationType } from "@/lib/booking";
import { publicApiBase } from "@/lib/publicApiBase";
import { parseUtcDate, formatUtcToLocalDate, formatUtcToLocalTime } from "@/lib/dateTimeUtils";

const BASE_URL = publicApiBase();

export type BookingAvailability = { id: string; days: string[]; fromTime: string; toTime: string };
export type BookingOptions = {
  expertId: string;
  timezone: string;
  slotDurationMinutes: number;
  minimumLeadTimeMinutes: number;
  advanceBookingWindowDays: number;
  autoAcceptBookings: boolean;
  allowInstantBookings: boolean;
  formats: string[];
  formatPrices: Record<string, string | number>;
  availabilities: BookingAvailability[];
  occupiedSlots: { startAt: string; endAt: string }[];
};
export type BookingAmounts = {
  consultationFee: number;
  platformFee: number;
  gst: number;
  creditAmount: number;
  total: number;
  payable: number;
  currency: string;
  unit: "paise" | "rupees" | string;
};

export type SeekerBookingPayment = {
  id: string;
  bookingId: string;
  provider: string;
  razorpayOrderId?: string | null;
  razorpayPaymentId?: string | null;
  amount: number;
  currency: string;
  status: string;
  verifiedAt?: string | null;
  paidAt?: string | null;
  razorpayRefundId?: string | null;
  refundStatus?: string | null;
  refundedAmount?: number;
  createdAt?: string;
  updatedAt?: string;
};

export type CancellationReasonCode =
  | "schedule_conflict"
  | "found_alternative"
  | "booked_by_mistake"
  | "expert_unresponsive"
  | "other";

export type CancellationPreviewAmounts = {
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

export type CancellationPreview = {
  bookingId: string;
  status: string;
  eligible: boolean;
  ineligibleReasonCode: string | null;
  tier: "free_window" | "late_window" | "provider_cancelled" | null;
  refundPercentage: number;
  freeWindowHours: number;
  hoursUntilStart: number;
  cutoffAt: string;
  amounts: CancellationPreviewAmounts;
  refundCashPaise: number;
  refundCredits: number;
  refundCreditAmountPaise: number;
  deductionPaise: number;
  refundMethod: "razorpay" | "wallet" | "mixed" | "none";
  processingEstimate: string;
};

export type CancelBookingRequest = {
  reasonCode: CancellationReasonCode;
  reasonNotes?: string;
  idempotencyKey?: string;
};

export type CancelBookingResponse = {
  message: string;
  booking: SeekerBooking;
  refundOutcome: "completed" | "pending" | "retry_pending" | "not_applicable";
  reused: boolean;
};

export type SeekerBooking = {
  id: string;
  seekerId?: string;
  expertId?: string;
  status: string;
  consultationType?: string;
  subject?: string;
  context?: string;
  scheduledStartAt: string;
  scheduledEndAt: string;
  timezone?: string;
  expertName?: string;
  expertProfessionalTitle?: string;
  expertProfilePhotoSrc?: string;
  consultationFee?: number;
  platformFee?: number;
  gst?: number;
  creditsUsed?: number;
  creditAmount?: number;
  totalAmount?: number;
  payableAmount?: number;
  currency?: string;
  paymentStatus: string;
  expertRequestedAt?: string | null;
  expertRespondedAt?: string | null;
  declineReasonCode?: string | null;
  declineReasonNotes?: string | null;
  cancelledAt?: string | null;
  cancelledByRole?: string | null;
  cancelledById?: string | null;
  cancellationReasonCode?: string | null;
  cancellationNotes?: string | null;
  cancellationTier?: string | null;
  refundPercentage?: number | null;
  refundCashAmount?: number;
  refundCreditsAmount?: number;
  refundReviewStatus?: string | null;
  confirmedAt?: string | null;
  expiresAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  payments?: SeekerBookingPayment[];
  refundStatus?: string | null;
  amounts?: BookingAmounts;
  poke?: {
    count: number;
    maxCount: number;
    lastPokedAt: string | null;
    nextAllowedAt: string;
    canPoke: boolean;
  };
  sessionAccess?: {
    enabled: boolean;
    opensAt: string;
    closesAt: string;
    canJoin: boolean;
    joinBeforeMinutes: number;
  };
};

export function normalizeSeekerBooking(item: Record<string, unknown>): SeekerBooking {
  const amountsObj = (item.amounts || {}) as Record<string, unknown>;

  return {
    id: String(item.id || item._id || ""),
    seekerId: item.seekerId ? String(item.seekerId) : undefined,
    expertId: item.expertId ? String(item.expertId) : undefined,
    status: String(item.status || "awaiting_expert"),
    consultationType: item.consultationType ? String(item.consultationType) : "video",
    subject: item.subject ? String(item.subject) : item.topic ? String(item.topic) : "Consultation",
    context: item.context ? String(item.context) : item.description ? String(item.description) : "",
    scheduledStartAt: String(item.scheduledStartAt || new Date().toISOString()),
    scheduledEndAt: String(item.scheduledEndAt || new Date(Date.now() + 30 * 60000).toISOString()),
    timezone: String(item.timezone || "Asia/Calcutta"),
    expertName: String(item.expertName || "Expert"),
    expertProfessionalTitle: item.expertProfessionalTitle ? String(item.expertProfessionalTitle) : "Expert Advisor",
    expertProfilePhotoSrc: item.expertProfilePhotoSrc ? String(item.expertProfilePhotoSrc) : "/assets/img/avatar1.png",
    consultationFee: typeof item.consultationFee === "number" ? item.consultationFee : 0,
    platformFee: typeof item.platformFee === "number" ? item.platformFee : 0,
    gst: typeof item.gst === "number" ? item.gst : 0,
    creditsUsed: typeof item.creditsUsed === "number" ? item.creditsUsed : 0,
    creditAmount: typeof item.creditAmount === "number" ? item.creditAmount : 0,
    totalAmount: typeof item.totalAmount === "number" ? item.totalAmount : 0,
    payableAmount: typeof item.payableAmount === "number" ? item.payableAmount : 0,
    currency: String(item.currency || "INR"),
    paymentStatus: String(item.paymentStatus || "paid"),
    expertRequestedAt: item.expertRequestedAt ? String(item.expertRequestedAt) : null,
    expertRespondedAt: item.expertRespondedAt ? String(item.expertRespondedAt) : null,
    declineReasonCode: item.declineReasonCode ? String(item.declineReasonCode) : null,
    declineReasonNotes: item.declineReasonNotes ? String(item.declineReasonNotes) : null,
    cancelledAt: item.cancelledAt ? String(item.cancelledAt) : null,
    cancelledByRole: item.cancelledByRole ? String(item.cancelledByRole) : null,
    cancelledById: item.cancelledById ? String(item.cancelledById) : null,
    cancellationReasonCode: item.cancellationReasonCode ? String(item.cancellationReasonCode) : null,
    cancellationNotes: item.cancellationNotes ? String(item.cancellationNotes) : null,
    cancellationTier: item.cancellationTier ? String(item.cancellationTier) : null,
    refundPercentage: typeof item.refundPercentage === "number" ? item.refundPercentage : null,
    refundCashAmount: typeof item.refundCashAmount === "number" ? item.refundCashAmount : 0,
    refundCreditsAmount: typeof item.refundCreditsAmount === "number" ? item.refundCreditsAmount : 0,
    refundReviewStatus: item.refundReviewStatus ? String(item.refundReviewStatus) : null,
    confirmedAt: item.confirmedAt ? String(item.confirmedAt) : null,
    expiresAt: item.expiresAt ? String(item.expiresAt) : null,
    createdAt: item.createdAt ? String(item.createdAt) : new Date().toISOString(),
    updatedAt: item.updatedAt ? String(item.updatedAt) : new Date().toISOString(),
    payments: Array.isArray(item.payments) ? (item.payments as SeekerBookingPayment[]) : undefined,
    refundStatus: item.refundStatus ? String(item.refundStatus) : null,
    amounts: {
      consultationFee: typeof amountsObj.consultationFee === "number" ? amountsObj.consultationFee : 0,
      platformFee: typeof amountsObj.platformFee === "number" ? amountsObj.platformFee : 0,
      gst: typeof amountsObj.gst === "number" ? amountsObj.gst : 0,
      creditAmount: typeof amountsObj.creditAmount === "number" ? amountsObj.creditAmount : 0,
      total: typeof amountsObj.total === "number" ? amountsObj.total : 0,
      payable: typeof amountsObj.payable === "number" ? amountsObj.payable : 0,
      currency: String(amountsObj.currency || "INR"),
      unit: String(amountsObj.unit || "paise"),
    },
    poke: item.poke && typeof item.poke === "object"
      ? item.poke as SeekerBooking["poke"]
      : undefined,
    sessionAccess: item.sessionAccess && typeof item.sessionAccess === "object"
      ? item.sessionAccess as SeekerBooking["sessionAccess"]
      : undefined,
  };
}
export type CreateBookingResponse = {
  booking: SeekerBooking;
  checkoutRequired: boolean;
  razorpayOrder: { id: string; amount: number; currency: string } | null;
  reused: boolean;
};
export type RazorpayCheckoutResult = {
  razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string;
  cutoffAt?: string;
};

export class BookingApiError extends Error {
  status: number;
  code?: string;
  serverNow?: string;
  earliestStartAt?: string;
  minimumLeadTimeMinutes?: number;
  latestStartAt?: string;
  advanceBookingWindowDays?: number;
  nextAllowedAt?: string;
  cutoffAt?: string;

  constructor(
    message: string,
    details: {
      status: number;
      code?: string;
      serverNow?: string;
      earliestStartAt?: string;
      minimumLeadTimeMinutes?: number;
      latestStartAt?: string;
      advanceBookingWindowDays?: number;
      nextAllowedAt?: string;
      cutoffAt?: string;
    },
  ) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = "BookingApiError";
    this.status = details.status;
    this.code = details.code;
    this.serverNow = details.serverNow;
    this.earliestStartAt = details.earliestStartAt;
    this.minimumLeadTimeMinutes = details.minimumLeadTimeMinutes;
    this.latestStartAt = details.latestStartAt;
    this.advanceBookingWindowDays = details.advanceBookingWindowDays;
    this.nextAllowedAt = details.nextAllowedAt;
    this.cutoffAt = details.cutoffAt;
  }
}

async function bookingFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getSeekerToken();
  if (!token) throw new Error("Please sign in as a seeker before booking.");
  const response = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(options.headers as Record<string, string> | undefined),
    },
  });
  const data = (await response.json().catch(() => ({}))) as {
    message?: string;
    code?: string;
    serverNow?: string;
    earliestStartAt?: string;
    minimumLeadTimeMinutes?: number;
    latestStartAt?: string;
    advanceBookingWindowDays?: number;
    nextAllowedAt?: string;
    cutoffAt?: string;
  };
  if (!response.ok) {
    throw new BookingApiError(data.message || "Booking request failed", {
      status: response.status,
      code: data.code,
      serverNow: data.serverNow,
      earliestStartAt: data.earliestStartAt,
      minimumLeadTimeMinutes: data.minimumLeadTimeMinutes,
      latestStartAt: data.latestStartAt,
      advanceBookingWindowDays: data.advanceBookingWindowDays,
      nextAllowedAt: data.nextAllowedAt,
      cutoffAt: data.cutoffAt,
    });
  }
  return data as T;
}

export async function fetchBookingOptions(expertId: string): Promise<BookingOptions> {
  const response = await bookingFetch<{ bookingOptions: BookingOptions }>(
    `/api/seeker/experts/${encodeURIComponent(expertId)}/booking-options?days=90`,
  );
  return response.bookingOptions;
}

export function createBookingOrder(input: {
  expertId: string; consultationType: string; subject: string; context: string;
  scheduledStartAt: string; durationMinutes: number; useCredits: boolean; idempotencyKey: string;
  couponCode?: string | null; selectedDiscountId?: string | null;
}): Promise<CreateBookingResponse> {
  return bookingFetch<CreateBookingResponse>("/api/seeker/bookings/orders", {
    method: "POST", body: JSON.stringify(input),
  });
}

export async function verifyBookingPayment(bookingId: string, payment: RazorpayCheckoutResult) {
  const payload = {
    razorpayOrderId: payment.razorpay_order_id,
    razorpayPaymentId: payment.razorpay_payment_id,
    razorpaySignature: payment.razorpay_signature,
  };
  const response = await bookingFetch<{ booking: SeekerBooking }>(
    `/api/seeker/bookings/${encodeURIComponent(bookingId)}/verify-payment`,
    { method: "POST", body: JSON.stringify(payload) },
  );
  return response.booking
    ? normalizeSeekerBooking(response.booking as unknown as Record<string, unknown>)
    : ({} as SeekerBooking);
}

export async function verifyExtensionPayment(bookingId: string, payment: RazorpayCheckoutResult) {
  return bookingFetch<{ bookingId: string; extendedEndAt: string; minutes: number; status: string }>(
    `/api/seeker/bookings/${encodeURIComponent(bookingId)}/extension/verify-payment`,
    { method: "POST", body: JSON.stringify({
      razorpayOrderId: payment.razorpay_order_id,
      razorpayPaymentId: payment.razorpay_payment_id,
      razorpaySignature: payment.razorpay_signature,
    }) },
  );
}

export type SeekerBookingsQueryParams = {
  status?: string;
  page?: number;
  limit?: number;
  sort?: string;
};

export type SeekerBookingsResponse = {
  bookings: SeekerBooking[];
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage?: boolean;
    hasPreviousPage?: boolean;
  };
};

export async function fetchSeekerBookings(params: SeekerBookingsQueryParams = {}): Promise<SeekerBookingsResponse> {
  const query = new URLSearchParams();
  if (params.status) query.set("status", params.status);
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  if (params.sort) query.set("sort", params.sort);

  const queryString = query.toString() ? `?${query.toString()}` : "";
  const res = await bookingFetch<Record<string, unknown>>(`/api/seeker/bookings${queryString}`);

  const rawList = (
    Array.isArray(res.bookings)
      ? res.bookings
      : Array.isArray(res.data)
      ? res.data
      : Array.isArray(res)
      ? res
      : []
  ) as Record<string, unknown>[];

  const bookings = rawList.map((item) => normalizeSeekerBooking(item));

  const paginationRaw = (res.pagination || {}) as Record<string, unknown>;
  const totalPages =
    typeof paginationRaw.totalPages === "number"
      ? paginationRaw.totalPages
      : typeof paginationRaw.pages === "number"
      ? (paginationRaw.pages as number)
      : Math.ceil(bookings.length / (params.limit || 20)) || 1;

  const pagination = {
    page: Number(paginationRaw.page) || params.page || 1,
    limit: Number(paginationRaw.limit) || params.limit || 20,
    total: typeof paginationRaw.total === "number" ? paginationRaw.total : bookings.length,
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

  return {
    bookings,
    pagination,
  };
}

export async function fetchBooking(bookingId: string): Promise<SeekerBooking> {
  const response = await bookingFetch<Record<string, unknown>>(
    `/api/seeker/bookings/${encodeURIComponent(bookingId)}`,
  );
  if (response && typeof response === "object" && "booking" in response && response.booking) {
    return normalizeSeekerBooking(response.booking as Record<string, unknown>);
  }
  return normalizeSeekerBooking(response as Record<string, unknown>);
}

export async function pokeBookingExpert(bookingId: string): Promise<SeekerBooking> {
  const response = await bookingFetch<{ booking: Record<string, unknown> }>(
    `/api/seeker/bookings/${encodeURIComponent(bookingId)}/poke`,
    { method: "POST" },
  );
  return normalizeSeekerBooking(response.booking);
}

export async function fetchCancellationPreview(bookingId: string): Promise<CancellationPreview> {
  const response = await bookingFetch<{ preview: CancellationPreview }>(
    `/api/seeker/bookings/${encodeURIComponent(bookingId)}/cancellation-preview`,
  );
  return response.preview;
}

export async function cancelSeekerBooking(
  bookingId: string,
  payload: CancelBookingRequest,
): Promise<CancelBookingResponse> {
  const response = await bookingFetch<{
    message: string;
    booking: Record<string, unknown>;
    refundOutcome: CancelBookingResponse["refundOutcome"];
    reused: boolean;
  }>(
    `/api/seeker/bookings/${encodeURIComponent(bookingId)}/cancel`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return {
    message: response.message,
    booking: normalizeSeekerBooking(response.booking || {}),
    refundOutcome: response.refundOutcome,
    reused: Boolean(response.reused),
  };
}

export const getSeekerBookingById = fetchBooking;

export function toCalendarBooking(b: SeekerBooking): CalendarBooking {
  const startDate = parseUtcDate(b.scheduledStartAt) || new Date();
  const endDate = parseUtcDate(b.scheduledEndAt) || new Date(startDate.getTime() + 30 * 60000);
  const now = new Date();

  const localStartDay = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const localToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayOffset = Math.round(
    (localStartDay.getTime() - localToday.getTime()) /
      (24 * 60 * 60 * 1000)
  );
  const durationMinutes =
    !isNaN(startDate.getTime()) && !isNaN(endDate.getTime())
      ? Math.max(1, Math.round((endDate.getTime() - startDate.getTime()) / 60000))
      : 30;

  const rawStatus = (b.status || "awaiting_expert").toLowerCase();
  const status: "confirmed" | "pending" | "cancelled" | "completed" =
    rawStatus === "confirmed" || rawStatus === "accepted"
      ? "confirmed"
      : rawStatus === "cancelled" || rawStatus === "declined"
      ? "cancelled"
      : rawStatus === "completed"
      ? "completed"
      : "pending";

  return {
    id: b.id,
    expert: {
      id: b.expertId || b.id,
      name: b.expertName || "Expert",
      role: b.expertProfessionalTitle || "Expert Advisor",
      image: b.expertProfilePhotoSrc || "/assets/img/avatar1.png",
      rating: 4.9,
      price: amountInRupees(b.amounts?.total ?? b.totalAmount ?? 0, b.amounts?.unit) || 500,
      replyTime: "Within 2 hours",
      reviewsCount: 24,
      desc: b.context || "",
      category: "Career & Jobs",
      topics: ["Career & Jobs" as ExpertiseTag],
      languages: ["English"],
    },
    specialty: b.subject || "Consultation",
    dayOffset,
    startHour: !isNaN(startDate.getTime()) ? startDate.getHours() : 18,
    startMinute: !isNaN(startDate.getTime()) ? startDate.getMinutes() : 30,
    durationMinutes,
    status,
    createdAt: b.createdAt,
    pokeCount: b.poke?.count || 0,
    lastPokedAt: b.poke?.lastPokedAt || null,
    pokeMaxCount: b.poke?.maxCount || 2,
    pokeNextAllowedAt: b.poke?.nextAllowedAt || null,
    canPoke: b.poke?.canPoke || false,
    scheduledStartAt: b.scheduledStartAt,
    scheduledEndAt: b.scheduledEndAt,
  };
}

const VALID_PAYMENT_STATUSES = new Set<BookingPaymentStatus>([
  "paid",
  "paid_with_credits",
  "pending",
  "refund_pending",
  "refunded",
  "partially_refunded",
  "refund_failed",
  "refund_held",
]);

function normalizePaymentStatus(rawStatus: string | undefined): BookingPaymentStatus {
  const normalized = String(rawStatus || "pending").toLowerCase() as BookingPaymentStatus;
  return VALID_PAYMENT_STATUSES.has(normalized) ? normalized : "pending";
}

const CANCELLATION_REASON_LABELS: Record<string, string> = {
  schedule_conflict: "Schedule conflict",
  found_alternative: "No longer need this session",
  booked_by_mistake: "Wrong date or Session type",
  expert_unresponsive: "Expert hasn't responded yet",
  scheduling_conflict: "Scheduling conflict",
  emergency_unavailability: "Emergency / personal unavailability",
  technical_issue: "Technical or connectivity issue",
  outside_expertise: "Outside my area of expertise",
  expert_suspended: "Cancels due to expert suspension",
  fraudulent_booking: "Cancels fraudulent booking",
  operational_issue: "Platform or operational issue",
  support_request: "Cancelled via support request",
  fee_mismatch: "Fee mismatch",
  insufficient_notice: "Insufficient notice",
  other: "Other",
};

export function formatCancellationReasonCode(code?: string | null): string | undefined {
  if (!code) return undefined;
  return CANCELLATION_REASON_LABELS[code] || code.replaceAll("_", " ");
}

function amountInRupees(amount: number, unit?: string): number {
  return String(unit || "paise").toLowerCase() === "paise" ? amount / 100 : amount;
}

export function toBookingDetail(b: SeekerBooking): BookingDetail {
  const baseCalendar = toCalendarBooking(b);
  const startDate = parseUtcDate(b.scheduledStartAt);
  const createdAtDate = parseUtcDate(b.createdAt) || new Date();

  const formattedDate = formatUtcToLocalDate(startDate);
  const formattedTime = formatUtcToLocalTime(startDate);
  const placedOn = formatUtcToLocalDate(createdAtDate, { month: "short", day: "numeric", year: "numeric" });

  const placedDaysAgo = !isNaN(createdAtDate.getTime())
    ? Math.max(0, Math.floor((Date.now() - createdAtDate.getTime()) / (24 * 60 * 60 * 1000)))
    : 0;

  const rawType = (b.consultationType || "video").toLowerCase();
  const consultationType: ConsultationType =
    rawType === "text" || rawType === "chat"
      ? "text"
      : rawType === "shoutout" || rawType === "audio"
      ? "shoutout"
      : rawType === "group"
      ? "group"
      : "video";

  const consultationLabel =
    rawType === "audio"
      ? "Audio Call"
      : rawType === "chat" || rawType === "text"
      ? "1:1 Chat"
      : rawType === "shoutout"
      ? "Video Shoutout"
      : "Video Call";

  const amountUnit = b.amounts?.unit;
  const consultationFee = amountInRupees(
    b.amounts?.consultationFee ?? b.consultationFee ?? b.totalAmount ?? 0,
    amountUnit,
  );
  const platformFee = amountInRupees(b.amounts?.platformFee ?? b.platformFee ?? 0, amountUnit);
  const gst = amountInRupees(b.amounts?.gst ?? b.gst ?? 0, amountUnit);
  const walletApplied = amountInRupees(b.amounts?.creditAmount ?? b.creditAmount ?? 0, amountUnit);
  const totalPaid = amountInRupees(
    b.amounts?.payable ?? b.payableAmount ?? b.totalAmount ?? 0,
    amountUnit,
  );

  const seekerReasonLabel = formatCancellationReasonCode(b.cancellationReasonCode);
  const expertReasonLabel = formatCancellationReasonCode(b.declineReasonCode);
  const trimmedCancelNotes = b.cancellationNotes ? b.cancellationNotes.trim() : undefined;
  const trimmedDeclineNotes = b.declineReasonNotes ? b.declineReasonNotes.trim() : undefined;
  const resolvedReasonLabel =
    b.cancelledByRole === "seeker" || b.cancelledByRole === "admin"
      ? seekerReasonLabel
      : (expertReasonLabel || seekerReasonLabel);
  const resolvedNotes =
    b.cancelledByRole === "seeker" || b.cancelledByRole === "admin"
      ? trimmedCancelNotes
      : (trimmedDeclineNotes || trimmedCancelNotes);

  return {
    ...baseCalendar,
    referenceId: `REF-${b.id.slice(0, 8).toUpperCase()}`,
    consultationType,
    consultationLabel,
    placedOnLabel: placedOn,
    scheduledDateLabel: formattedDate,
    scheduledTimeLabel: formattedTime,
    durationLabel: `${baseCalendar.durationMinutes} minutes`,
    paymentStatus: normalizePaymentStatus(b.paymentStatus),
    consultationFee,
    platformFee,
    gst,
    walletApplied,
    totalPaid,
    invoiceId: `INV-${b.id.slice(0, 8).toUpperCase()}`,
    calendarUrl: "#",
    subject: b.subject || "Consultation Request",
    context: b.context || "No context provided.",
    attachments: [],
    placedDaysAgo,
    cancellationReason: resolvedNotes || resolvedReasonLabel,
    cancellationReasonLabel: resolvedReasonLabel,
    cancelledAt: b.cancelledAt ?? null,
    cancelledByRole: b.cancelledByRole ?? null,
    cancellationReasonCode: b.cancellationReasonCode ?? null,
    cancellationNotes: resolvedNotes ?? null,
    cancellationTier: b.cancellationTier ?? null,
    refundPercentage: b.refundPercentage ?? null,
    refundCashAmount: typeof b.refundCashAmount === "number" ? amountInRupees(b.refundCashAmount, amountUnit) : 0,
    refundCreditsAmount: typeof b.refundCreditsAmount === "number" ? b.refundCreditsAmount : 0,
    refundReviewStatus: b.refundReviewStatus ?? null,
    refundStatus: b.refundStatus ?? null,
    sessionAccess: b.sessionAccess,
  };
}

export async function getSeekerBookingDetailApi(bookingId: string): Promise<BookingDetail | null> {
  try {
    const rawBooking = await fetchBooking(bookingId);
    if (rawBooking && rawBooking.id) {
      return toBookingDetail(rawBooking);
    }
  } catch (err) {
    console.error("Failed to fetch seeker booking detail from API:", err);
  }
  return null;
}



function timeParts(time: string) {
  const match = time.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) throw new Error("Invalid selected slot time");
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  if (match[3].toUpperCase() === "PM" && hour !== 12) hour += 12;
  if (match[3].toUpperCase() === "AM" && hour === 12) hour = 0;
  return { hour, minute };
}

function partsInTimezone(date: Date, timezone: string) {
  const resolvedTimezone = timezone || "Asia/Kolkata";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: resolvedTimezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]));
}

export function buildScheduledStartAt(date: Date, time: string, timezone: string = "Asia/Kolkata"): string {
  const { hour, minute } = timeParts(time);
  const desiredUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute);
  let result = new Date(desiredUtc);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const zoned = partsInTimezone(result, timezone);
    const representedUtc = Date.UTC(zoned.year, zoned.month - 1, zoned.day, zoned.hour, zoned.minute, zoned.second);
    result = new Date(result.getTime() + desiredUtc - representedUtc);
  }
  return result.toISOString();
}

export function getBookingIdempotencyKey(fingerprint: string): string {
  const storageKey = `booking-idempotency:${fingerprint}`;
  const existing = sessionStorage.getItem(storageKey);
  if (existing) return existing;
  const key = `booking-${generateUUID()}`;
  sessionStorage.setItem(storageKey, key);
  return key;
}

export function clearBookingIdempotencyKey(fingerprint: string) {
  sessionStorage.removeItem(`booking-idempotency:${fingerprint}`);
}

export type CreatedSeekerDisputeResult = {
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

export async function createSeekerBookingDispute(
  bookingId: string,
  payload: {
    reasons: string[];
    description: string;
    reasonCode?: string;
  },
): Promise<CreatedSeekerDisputeResult> {
  return bookingFetch<CreatedSeekerDisputeResult>(
    `/api/seeker/bookings/${encodeURIComponent(bookingId)}/dispute`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}
