export type AnalyticsEventName =
  | "booking_cancel_started"
  | "booking_cancel_reason_selected"
  | "booking_cancel_submitted"
  | "booking_cancel_succeeded"
  | "booking_cancel_failed";

const BLOCKED_KEYS = new Set([
  "email",
  "phone",
  "token",
  "razorpayPaymentId",
  "razorpayOrderId",
  "razorpaySignature",
  "notes",
  "reasonNotes",
  "context",
  "subject",
  "amount",
  "payableAmount",
  "refundCashAmount",
  "refundCashPaise",
]);

function sanitizePayload(payload: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (BLOCKED_KEYS.has(key) || value === undefined) continue;
    clean[key] = value;
  }
  return clean;
}

export function trackEvent(
  eventName: AnalyticsEventName,
  payload: Record<string, unknown> = {},
): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") {
    return;
  }
  try {
    const detail = {
      event: eventName,
      ...sanitizePayload(payload),
      timestamp: new Date().toISOString(),
    };
    window.dispatchEvent(new CustomEvent("jatayu:analytics", { detail }));
  } catch {
    // Analytics must never interrupt user flows
  }
}
