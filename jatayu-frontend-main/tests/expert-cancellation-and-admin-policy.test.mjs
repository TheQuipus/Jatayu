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

const adminSettings = loadTsModule("lib/adminSettings.ts");
const adminSettingsSync = loadTsModule("lib/adminSettingsSync.ts", {
  "@/lib/api": { getSettings: async () => [], updateSettings: async () => {} },
  "@/lib/adminSettings": adminSettings,
});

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

test("SETTINGS_SECTIONS places cancellation-policy right below booking and round-trips all 7 keys", () => {
  const bookingIdx = adminSettings.SETTINGS_SECTIONS.findIndex((s) => s.id === "booking");
  const cancelIdx = adminSettings.SETTINGS_SECTIONS.findIndex((s) => s.id === "cancellation-policy");
  assert.ok(bookingIdx >= 0);
  assert.equal(cancelIdx, bookingIdx + 1);
  assert.equal(adminSettings.parseSettingsSection("cancellation-policy"), "cancellation-policy");
  assert.equal(
    adminSettings.getSettingsSectionHref("cancellation-policy"),
    "/admin/settings/cancellation-policy",
  );

  const mapped = adminSettingsSync.mapBackendSettingsToAdmin({
    BOOKING_CANCELLATION_FREE_WINDOW_HOURS: "36",
    BOOKING_CANCELLATION_FREE_REFUND_PERCENT: "95",
    BOOKING_CANCELLATION_LATE_REFUND_PERCENT: "40",
    EXPERT_CANCELLATION_MIN_NOTICE_HOURS: "12",
    EXPERT_CANCELLATION_ALLOW_INSIDE_JOIN_WINDOW: "true",
    EXPERT_CANCELLATION_SEEKER_REFUND_PERCENT: "100",
    EXPERT_CANCELLATION_PENALTY_ENABLED: "false",
  });

  assert.deepEqual(
    JSON.parse(JSON.stringify(mapped.cancellationPolicy)),
    {
      seekerFreeWindowHours: 36,
      seekerFreeRefundPercent: 95,
      seekerLateRefundPercent: 40,
      expertMinNoticeHours: 12,
      expertAllowInsideJoinWindow: true,
      expertSeekerRefundPercent: 100,
      expertPenaltyEnabled: false,
    },
  );

  const payload = adminSettingsSync.mapAdminSettingsToBackend(mapped);
  assert.equal(payload.BOOKING_CANCELLATION_FREE_WINDOW_HOURS, "36");
  assert.equal(payload.BOOKING_CANCELLATION_FREE_REFUND_PERCENT, "95");
  assert.equal(payload.BOOKING_CANCELLATION_LATE_REFUND_PERCENT, "40");
  assert.equal(payload.EXPERT_CANCELLATION_MIN_NOTICE_HOURS, "12");
  assert.equal(payload.EXPERT_CANCELLATION_ALLOW_INSIDE_JOIN_WINDOW, "true");
  assert.equal(payload.EXPERT_CANCELLATION_SEEKER_REFUND_PERCENT, "100");
  assert.equal(payload.EXPERT_CANCELLATION_PENALTY_ENABLED, "false");
});

test("CancellationPolicySettingsPanel validates bounds and wires cleanly into AdminSettings", () => {
  const panelSrc = readSource("components/admin/settings/CancellationPolicySettingsPanel.tsx");
  const adminSrc = readSource("components/admin/settings/AdminSettings.tsx");

  assert.ok(panelSrc.includes("Seeker Cancellation Policy"));
  assert.ok(panelSrc.includes("Expert Cancellation Policy"));
  assert.ok(panelSrc.includes("getCancellationPolicyValidationError"));
  assert.ok(panelSrc.includes("Allow cancellation inside live join window"));
  assert.ok(panelSrc.includes("Flag late cancellations &amp; show reliability warning"));

  assert.match(adminSrc, /<CancellationPolicySettingsPanel/);
  assert.match(adminSrc, /activeSection !== "cancellation-policy"/);
  assert.match(adminSrc, /activeSection === "cancellation-policy"/);
  assert.match(adminSrc, /getCancellationPolicyValidationError/);
});

test("formatCancellationReasonCode and mapExpertRequestDetail handle expert cancellations accurately", () => {
  assert.equal(bookingApi.formatCancellationReasonCode("scheduling_conflict"), "Scheduling conflict");
  assert.equal(
    bookingApi.formatCancellationReasonCode("emergency_unavailability"),
    "Emergency / personal unavailability",
  );
  assert.equal(
    bookingApi.formatCancellationReasonCode("technical_issue"),
    "Technical or connectivity issue",
  );
  assert.equal(
    bookingApi.formatCancellationReasonCode("outside_expertise"),
    "Outside my area of expertise",
  );
  assert.equal(bookingApi.formatCancellationReasonCode("other"), "Other");

  const expertStore = loadTsModule("lib/expertRequestDetailStore.ts", {
    "./expertRequests": {
      getStoredRequests: () => [],
      formatRequestPrice: (v) => `₹${v}`,
    },
    "./seekerBookingApi": bookingApi,
    "./dateTimeUtils": dateTimeUtilsMock,
  });

  const expertCancelled = expertStore.mapExpertRequestDetail({
    id: "req-exp-cancel-1",
    requestStatus: "cancelled",
    cancelledByRole: "expert",
    cancelledAt: "2026-12-06T12:00:00.000Z",
    cancellationReasonCode: "technical_issue",
    cancellationNotes: "Fiber outage at studio.",
    scheduledStartAt: "2026-12-10T12:00:00.000Z",
    scheduledEndAt: "2026-12-10T12:30:00.000Z",
    seeker: { fullName: "Ananya" },
    amounts: { consultationFee: 50000, gst: 9000, payable: 59000, unit: "paise" },
  });

  const cancelEvent = expertCancelled.history.find((h) => h.id === "cancelled");
  assert.ok(cancelEvent);
  assert.equal(cancelEvent.title, "Cancelled by Expert");
  assert.equal(cancelEvent.actor, "Expert");
  assert.equal(expertCancelled.cancellationReasonLabel, "Technical or connectivity issue");

  const seekerCancelled = expertStore.mapExpertRequestDetail({
    id: "req-skr-cancel-1",
    requestStatus: "cancelled",
    cancelledByRole: "seeker",
    cancelledAt: "2026-12-06T12:00:00.000Z",
    cancellationReasonCode: "schedule_conflict",
    scheduledStartAt: "2026-12-10T12:00:00.000Z",
    scheduledEndAt: "2026-12-10T12:30:00.000Z",
    seeker: { fullName: "Ananya" },
    amounts: { consultationFee: 50000, gst: 9000, payable: 59000, unit: "paise" },
  });

  const seekerEvent = seekerCancelled.history.find((h) => h.id === "cancelled");
  assert.ok(seekerEvent);
  assert.equal(seekerEvent.title, "Cancelled by Seeker");
  assert.equal(seekerEvent.actor, "Seeker");
});

test("ExpertCancelModal enforces policy preview, focus guard, mandatory notes, AC7, and ARIA a11y", () => {
  const src = readSource("components/expert/requests/ExpertCancelModal.tsx");
  const css = readSource("components/expert/requests/ExpertCancelModal.module.css");

  assert.match(src, /fetchExpertCancellationPreview\(request\.id\)/);
  assert.match(src, /cancelExpertBooking\(request\.id/);
  assert.match(src, /idempotencyKey:\s*idempotencyKeyRef\.current/);
  assert.equal(src.includes("XCircle"), false);
  assert.ok(src.includes("CANCEL SESSION"));
  assert.ok(src.includes("Paid Amount"));
  assert.ok(src.includes("Refund Amount"));
  assert.equal(src.includes("Gateway Refund"), false);
  assert.ok(src.includes("formatExpertProcessingEstimate(preview.processingEstimate)"));
  assert.ok(src.includes("to reach the client's original payment method"));

  for (const code of [
    "scheduling_conflict",
    "emergency_unavailability",
    "technical_issue",
    "outside_expertise",
    "other",
  ]) {
    assert.ok(src.includes(`"${code}"`), `Missing reason code ${code}`);
  }

  assert.match(src, /if \(!reasonNotes\.trim\(\)\)/);
  assert.match(src, /preview\?\.eligible && !isSessionWindowLocked/);
  assert.ok(src.includes("This will impact your Profile Ratings. We suggest to Reschedule."));
  assert.match(src, /isLateCancellation && preview\.penaltyFlagged/);
  assert.match(src, /onReschedule\?: \(\) => void/);
  assert.match(src, /onRescheduleRef/);
  assert.ok(src.includes("Reschedule"));
  assert.match(src, /isSessionWindowLocked/);
  assert.ok(src.includes("Session Join Window Is Now Open"));
  assert.ok(src.includes("RETURN TO REQUEST"));
  assert.ok(src.includes("Session Cancelled — Client Refund Under Review"));
  assert.ok(src.includes("/expert/support/"));

  assert.match(src, /role="dialog"/);
  assert.match(src, /aria-modal="true"/);
  assert.match(src, /aria-labelledby="expert-cancel-modal-title"/);
  assert.match(src, /e\.key === "Escape"/);
  assert.match(src, /didInitialFocusRef/);
  assert.match(src, /onCloseRef/);
  assert.match(src, /onCancelledRef/);
  assert.match(src, /\}, \[isOpen, request\.id\]\)/);
  assert.match(src, /\}, \[mounted, isOpen\]\)/);
  assert.match(css, /scrollbar-width:\s*none/);
  assert.match(css, /\.warningNoticeRow/);
  assert.match(css, /\.rescheduleTertiaryBtn/);
});

test("ExpertRequestDetail, BookingDetailInfo, DeclineRequestModal, and Terms match UI polish", () => {
  const expertDetail = readSource("components/expert/requests/ExpertRequestDetail.tsx");
  const expertDetailCss = readSource("components/expert/requests/ExpertRequestDetail.module.css");
  const seekerDetail = readSource("components/seeker/bookings/BookingDetailInfo.tsx");
  const seekerDetailCss = readSource("components/seeker/bookings/BookingDetailInfo.module.css");
  const declineModal = readSource("components/expert/requests/DeclineRequestModal.tsx");
  const declineModalCss = readSource("components/expert/requests/DeclineRequestModal.module.css");
  const terms = readSource("app/terms/page.tsx");

  assert.match(expertDetail, /import ExpertCancelModal from "\.\/ExpertCancelModal"/);
  assert.match(expertDetail, /<ExpertCancelModal/);
  assert.match(expertDetail, /onReschedule=\{\(\) => \{/);
  assert.match(expertDetail, /setShowRescheduleModal\(true\)/);
  assert.match(expertDetail, /setShowCancelModal\(true\)/);
  assert.match(expertDetail, /const isSeekerCancelled = data\.cancelledByRole === "seeker";/);
  assert.ok(expertDetail.includes("You (Expert)"));
  assert.match(expertDetail, /disabled=\{isManageLocked\}/);
  assert.match(expertDetail, /manageDisabledNotice/);
  assert.match(expertDetail, /function formatExpertPaymentStatus/);
  assert.ok(expertDetail.includes('"Refund Pending"'));
  assert.ok(expertDetail.includes('"Partially Refunded"'));
  assert.ok(expertDetail.includes('"Paid with Credits"'));
  assert.ok(expertDetail.includes('"Refund Failed"'));
  assert.match(expertDetail, /styles\.paymentBadgePending/);
  assert.match(expertDetail, /styles\.paymentBadgeFailed/);

  for (const cssSrc of [seekerDetailCss, expertDetailCss]) {
    const pendingMatch = cssSrc.match(/\.paymentBadgePending\s*\{[^}]*\}/);
    assert.ok(pendingMatch, "Expected .paymentBadgePending CSS rule");
    assert.match(pendingMatch[0], /#fffbeb/i);
    assert.match(pendingMatch[0], /#b45309/i);
    assert.match(pendingMatch[0], /#fde68a/i);
  }

  assert.doesNotMatch(seekerDetail, /"50% Refunded"/);
  assert.match(seekerDetail, /\$\{booking\.refundPercentage \?\? 50\}% Refunded/);
  assert.ok(seekerDetail.includes("Refund Amount"));
  assert.equal(seekerDetail.includes("Gateway Refund"), false);

  assert.equal(declineModal.includes("XCircle"), false);
  assert.equal(declineModal.includes("iconWrapper"), false);
  assert.match(declineModal, /didInitialFocusRef/);
  assert.match(declineModal, /onCloseRef/);
  assert.match(declineModal, /\}, \[mounted\]\)/);
  assert.match(declineModalCss, /scrollbar-width:\s*none/);

  assert.ok(terms.includes("If an Expert cancels a confirmed session"));
});
