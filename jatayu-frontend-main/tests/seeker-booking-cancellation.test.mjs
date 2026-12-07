import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

function loadTsModule(file, mocks = {}, globals = {}) {
  const source = fs.readFileSync(path.join(import.meta.dirname, "..", file), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const loaded = { exports: {} };
  const sandbox = vm.createContext({
    module: loaded,
    exports: loaded.exports,
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    JSON,
    URLSearchParams,
    Error,
    setTimeout: () => 0,
    clearTimeout: () => {},
    require: (name) => {
      if (name in mocks) return mocks[name];
      throw new Error(`Unexpected dependency: ${name}`);
    },
    ...globals,
  });
  vm.runInContext(outputText, sandbox);
  return loaded.exports;
}

function readSource(relPath) {
  return fs.readFileSync(path.join(import.meta.dirname, "..", relPath), "utf8");
}

const sessionWindowState = loadTsModule("lib/sessionWindowState.ts");

const dateTimeUtilsMock = {
  parseUtcDate: (v) => (v ? new Date(v) : null),
  formatUtcToLocalDate: () => "10 Dec 2026",
  formatUtcToLocalTime: () => "12:00 PM",
  formatUtcRelativeTime: () => "1h ago",
};

const bookingApi = loadTsModule("lib/seekerBookingApi.ts", {
  "@/lib/api": { getSeekerToken: () => "test-seeker-token" },
  "@/lib/uuid": { generateUUID: () => "uuid-123" },
  "@/lib/publicApiBase": { publicApiBase: () => "http://localhost:5000" },
  "@/lib/dateTimeUtils": dateTimeUtilsMock,
  "@/lib/seekerDashboard": {},
  "@/lib/experts": {},
  "@/lib/booking": {},
});

test("normalizeSeekerBooking and toBookingDetail preserve cancellation fields and paymentStatus variants", () => {
  const statuses = [
    "paid",
    "paid_with_credits",
    "pending",
    "refund_pending",
    "refunded",
    "partially_refunded",
    "refund_failed",
  ];

  for (const paymentStatus of statuses) {
    const normalized = bookingApi.normalizeSeekerBooking({
      id: `b-${paymentStatus}`,
      status: "cancelled",
      paymentStatus,
      cancelledAt: "2026-12-06T12:00:00.000Z",
      cancelledByRole: "seeker",
      cancellationReasonCode: "schedule_conflict",
      cancellationNotes: "Flight rescheduled",
      cancellationTier: "late_window",
      refundPercentage: 50,
      refundCashAmount: 29500,
      refundCreditsAmount: 25,
      refundReviewStatus: paymentStatus === "refund_failed" ? "review_required" : "completed",
      scheduledStartAt: "2026-12-10T12:00:00.000Z",
      scheduledEndAt: "2026-12-10T12:30:00.000Z",
      amounts: {
        consultationFee: 50000,
        platformFee: 0,
        gst: 9000,
        creditAmount: 5000,
        total: 59000,
        payable: 54000,
        currency: "INR",
        unit: "paise",
      },
    });

    assert.equal(normalized.cancelledByRole, "seeker");
    assert.equal(normalized.cancellationReasonCode, "schedule_conflict");
    assert.equal(normalized.refundPercentage, 50);
    assert.equal(normalized.refundCashAmount, 29500);
    assert.equal(normalized.refundCreditsAmount, 25);

    const detail = bookingApi.toBookingDetail(normalized);
    assert.equal(detail.paymentStatus, paymentStatus);
    assert.equal(detail.cancelledByRole, "seeker");
    assert.equal(detail.cancellationReason, "Flight rescheduled");
    assert.equal(detail.cancellationReasonLabel, "Schedule conflict");
    assert.equal(detail.cancellationNotes, "Flight rescheduled");
    assert.equal(detail.refundCashAmount, 295);
    assert.equal(detail.refundCreditsAmount, 25);
    assert.equal(
      detail.refundReviewStatus,
      paymentStatus === "refund_failed" ? "review_required" : "completed",
    );
  }

  // Fallback to formatted reason code when cancellationNotes is empty
  const codeOnly = bookingApi.toBookingDetail(
    bookingApi.normalizeSeekerBooking({
      id: "b-code-only",
      status: "cancelled",
      cancelledByRole: "seeker",
      cancellationReasonCode: "booked_by_mistake",
      scheduledStartAt: "2026-12-10T12:00:00.000Z",
      scheduledEndAt: "2026-12-10T12:30:00.000Z",
    }),
  );
  assert.equal(codeOnly.cancellationReason, "Wrong date or Session type");
  assert.equal(codeOnly.cancellationReasonLabel, "Wrong date or Session type");
  assert.equal(codeOnly.cancellationNotes, null);

  // Verify expertRequestDetailStore exposes separate cancellationReasonLabel and cancellationNotes
  const expertStore = loadTsModule("lib/expertRequestDetailStore.ts", {
    "./expertRequests": {
      getStoredRequests: () => [],
      formatRequestPrice: (v) => `₹${v}`,
    },
    "./seekerBookingApi": bookingApi,
    "./dateTimeUtils": dateTimeUtilsMock,
  });
  const mappedExpertReq = expertStore.mapExpertRequestDetail({
    id: "req-cancel-1",
    requestStatus: "cancelled",
    cancelledByRole: "seeker",
    cancelledAt: "2026-12-06T12:00:00.000Z",
    cancellationReasonCode: "booked_by_mistake",
    cancellationNotes: "Booked the wrong Tuesday",
    scheduledStartAt: "2026-12-10T12:00:00.000Z",
    scheduledEndAt: "2026-12-10T12:30:00.000Z",
    seeker: { fullName: "Ananya" },
    amounts: { consultationFee: 50000, gst: 9000, payable: 59000, unit: "paise" },
  });
  assert.equal(mappedExpertReq.cancelledByRole, "seeker");
  assert.equal(mappedExpertReq.cancellationReasonLabel, "Wrong date or Session type");
  assert.equal(mappedExpertReq.cancellationNotes, "Booked the wrong Tuesday");
  assert.equal(mappedExpertReq.cancellationReason, "Booked the wrong Tuesday");
});

test("isBookingCancellable enforces status, scheduledStartAt, and opensAt active-window cutoffs", () => {
  const startMs = Date.parse("2026-12-10T12:00:00.000Z");
  const opensAtIso = new Date(startMs - 15 * 60_000).toISOString();
  const startIso = new Date(startMs).toISOString();
  const endIso = new Date(startMs + 30 * 60_000).toISOString();

  // Confirmed before opensAt -> cancellable
  assert.equal(
    sessionWindowState.isBookingCancellable(
      {
        status: "confirmed",
        scheduledStartAt: startIso,
        scheduledEndAt: endIso,
        sessionAccess: { opensAt: opensAtIso, closesAt: endIso, joinBeforeMinutes: 15 },
      },
      startMs - 16 * 60_000,
    ),
    true,
  );

  // Confirmed inside SESSION ACTIVE window (at opensAt) -> NOT cancellable
  assert.equal(
    sessionWindowState.isBookingCancellable(
      {
        status: "confirmed",
        scheduledStartAt: startIso,
        scheduledEndAt: endIso,
        sessionAccess: { opensAt: opensAtIso, closesAt: endIso, joinBeforeMinutes: 15 },
      },
      startMs - 15 * 60_000,
    ),
    false,
  );

  // Pending / awaiting_expert 5m before start -> cancellable
  assert.equal(
    sessionWindowState.isBookingCancellable(
      {
        status: "pending",
        scheduledStartAt: startIso,
        scheduledEndAt: endIso,
      },
      startMs - 5 * 60_000,
    ),
    true,
  );

  // Pending at scheduledStartAt -> NOT cancellable
  assert.equal(
    sessionWindowState.isBookingCancellable(
      {
        status: "awaiting_expert",
        scheduledStartAt: startIso,
        scheduledEndAt: endIso,
      },
      startMs,
    ),
    false,
  );

  // Cancelled or completed -> NOT cancellable
  for (const status of ["cancelled", "completed", "declined", "expired"]) {
    assert.equal(
      sessionWindowState.isBookingCancellable(
        { status, scheduledStartAt: startIso, scheduledEndAt: endIso },
        startMs - 48 * 3600_000,
      ),
      false,
    );
  }
});

test("analytics helper dispatches CustomEvent and strips PII / payment keys", () => {
  const events = [];
  const analytics = loadTsModule(
    "lib/analytics.ts",
    {},
    {
      window: {
        dispatchEvent: (ev) => events.push(ev),
      },
      CustomEvent: class CustomEvent {
        constructor(type, init) {
          this.type = type;
          this.detail = init?.detail;
        }
      },
    },
  );

  analytics.trackEvent("booking_cancel_submitted", {
    bookingId: "booking-1",
    reasonCode: "schedule_conflict",
    email: "secret@example.com",
    phone: "+919999999999",
    reasonNotes: "Private user note",
    refundCashPaise: 50000,
  });

  assert.equal(events.length, 1);
  assert.equal(events[0].type, "jatayu:analytics");
  assert.equal(events[0].detail.event, "booking_cancel_submitted");
  assert.equal(events[0].detail.bookingId, "booking-1");
  assert.equal(events[0].detail.reasonCode, "schedule_conflict");
  assert.equal("email" in events[0].detail, false);
  assert.equal("phone" in events[0].detail, false);
  assert.equal("reasonNotes" in events[0].detail, false);
  assert.equal("refundCashPaise" in events[0].detail, false);
});

test("SeekerCancelModal implements preview, reason codes, mandatory Other notes, idempotency, AC7, and ARIA a11y", () => {
  const src = readSource("components/seeker/bookings/SeekerCancelModal.tsx");

  // API & analytics wiring
  assert.match(src, /fetchCancellationPreview\(booking\.id\)/);
  assert.match(src, /cancelSeekerBooking\(booking\.id/);
  assert.match(src, /idempotencyKey:\s*idempotencyKeyRef\.current/);
  assert.match(src, /trackEvent\("booking_cancel_started"/);
  assert.match(src, /trackEvent\("booking_cancel_reason_selected"/);
  assert.match(src, /trackEvent\("booking_cancel_submitted"/);
  assert.match(src, /trackEvent\("booking_cancel_succeeded"/);
  assert.match(src, /trackEvent\("booking_cancel_failed"/);

  // Reason codes matching backend
  for (const code of [
    "schedule_conflict",
    "found_alternative",
    "booked_by_mistake",
    "expert_unresponsive",
    "other",
  ]) {
    assert.ok(src.includes(`"${code}"`), `Missing reason code ${code}`);
  }
  assert.match(src, /selectedReason === "other" && !reasonNotes\.trim\(\)/);

  // AC7 review-required state & Support CTA
  assert.match(src, /refundOutcome === "retry_pending"/);
  assert.ok(src.includes("Booking Cancelled — Refund Under Review"));
  assert.ok(src.includes('/seeker/support/'));

  // A11y attributes & focus guard (prevents 1s timer re-focus stealing)
  assert.match(src, /role="dialog"/);
  assert.match(src, /aria-modal="true"/);
  assert.match(src, /aria-labelledby="cancel-modal-title"/);
  assert.match(src, /aria-pressed=\{isSelected\}/);
  assert.match(src, /role="alert"/);
  assert.match(src, /e\.key === "Escape"/);
  assert.match(src, /didInitialFocusRef/);
  assert.match(src, /onCloseRef/);
  assert.match(src, /onCancelledRef/);
  assert.match(src, /\}, \[isOpen, booking\.id\]\)/);
  assert.match(src, /\}, \[mounted, isOpen\]\)/);

  // Live join-window locked UX & copy/header updates
  assert.match(src, /isSessionWindowLocked/);
  assert.ok(src.includes("Session Join Window Is Now Open"));
  assert.ok(src.includes("RETURN TO BOOKING"));
  assert.equal(src.includes("XCircle"), false);
  assert.equal(src.includes("Original Paid"), false);
  assert.ok(src.includes("Paid Amount"));
  assert.ok(src.includes("Wrong date or Session type"));
  assert.equal(src.includes("Gateway"), false);
  assert.equal(src.includes("gateway"), false);
});

test("BookingDetailInfo, BookingDetail, Terms, ExpertRequestDetail, and BookingCalendar wire cancellation cleanly", () => {
  const detailInfo = readSource("components/seeker/bookings/BookingDetailInfo.tsx");
  const detail = readSource("components/seeker/bookings/BookingDetail.tsx");
  const terms = readSource("app/terms/page.tsx");
  const expertDetail = readSource("components/expert/requests/ExpertRequestDetail.tsx");
  const calendar = readSource("components/seeker/bookings/BookingCalendar.tsx");

  assert.match(detail, /onRefreshBooking=\{onRefreshBooking\}/);
  assert.match(detailInfo, /<SeekerCancelModal/);
  assert.match(detailInfo, /handleCloseCancelModal/);
  assert.match(detailInfo, /handleBookingCancelled/);
  assert.match(detailInfo, /isBookingCancellable\(booking,\s*currentTime\)/);
  assert.ok(detailInfo.includes("Unavailable — the live session join window is open. Join your session now or contact support for urgent help."));
  assert.ok(detailInfo.includes("Cancelled by You"));
  assert.match(detailInfo, /<ul className=\{styles\.cancelDetailsList\}>/);
  assert.ok(detailInfo.includes("Cancelled by:"));
  assert.ok(detailInfo.includes("Reason:"));
  assert.ok(detailInfo.includes("Note:"));
  assert.ok(detailInfo.includes("Cancelled on:"));
  assert.match(detailInfo, /showNote &&/);
  assert.ok(detailInfo.includes("Refund Amount"));
  assert.equal(detailInfo.includes("Gateway Refund"), false);
  assert.doesNotMatch(detailInfo, /\/terms-of-service\//);
  assert.ok(detailInfo.includes("/terms/#cancellations"));
  assert.doesNotMatch(detailInfo, /Cancelled due to an unforeseen schedule conflict by the expert\./);

  assert.match(terms, /id="cancellations"/);
  assert.ok(terms.includes("24 hours"));
  assert.ok(terms.includes("50% refund"));

  assert.ok(expertDetail.includes("Cancelled by Seeker"));
  assert.match(expertDetail, /<ul className=\{styles\.cancelDetailsList\}>/);
  assert.ok(expertDetail.includes("Cancelled by:"));
  assert.ok(expertDetail.includes("Reason:"));
  assert.ok(expertDetail.includes("Note:"));
  assert.equal(expertDetail.includes("Slot status:"), false);
  assert.equal(expertDetail.includes("Time slot released and available for new bookings"), false);
  assert.match(calendar, /booking\.status !== "completed" && booking\.status !== "cancelled"/);

  const detailCss = readSource("components/seeker/bookings/BookingDetailInfo.module.css");
  const pendingBlockMatch = detailCss.match(/\.cancelRefundBadgePending\s*\{[^}]*\}/);
  assert.ok(pendingBlockMatch, "Expected .cancelRefundBadgePending rule in BookingDetailInfo.module.css");
  assert.match(pendingBlockMatch[0], /#fffbeb/i);
  assert.match(pendingBlockMatch[0], /#b45309/i);
  assert.match(pendingBlockMatch[0], /#fde68a/i);
  assert.doesNotMatch(pendingBlockMatch[0], /#eff6ff|#1d4ed8|#bfdbfe|#2563eb|#3b82f6|#dbeafe/i);
});
