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
    encodeURIComponent,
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

const dateTimeUtilsMock = {
  parseUtcDate: (v) => (v ? new Date(v) : null),
  formatUtcToLocalDate: () => "10 Dec 2026",
  formatUtcToLocalTime: () => "12:00 PM",
  formatUtcRelativeTime: () => "1h ago",
};

test("AdminShell and adminDashboard place Sessions directly below User Management and above Support", () => {
  const adminDashboard = loadTsModule("lib/adminDashboard.ts");
  assert.equal(adminDashboard.ADMIN_SESSIONS_HREF, "/admin/sessions");
  assert.deepEqual(
    JSON.parse(JSON.stringify(adminDashboard.ADMIN_SESSIONS_PATH_PREFIXES)),
    ["/admin/sessions"],
  );

  const shell = readSource("components/admin/AdminShell.tsx");
  assert.match(shell, /sessions:\s*CalendarCheck/);
  assert.match(shell, /if \(itemId === "sessions"\)/);

  const userGroupIdx = shell.indexOf("<UserManagementNavGroup");
  const sessionsNavIdx = shell.indexOf('id: "sessions", label: "Sessions"');
  const supportNavIdx = shell.indexOf("item={supportNavItem}");

  assert.ok(userGroupIdx > -1, "Expected UserManagementNavGroup in AdminShell");
  assert.ok(sessionsNavIdx > userGroupIdx, "Expected Sessions link below User Management");
  assert.ok(supportNavIdx > sessionsNavIdx, "Expected Sessions link above Support");
});

test("adminSessionApi formats statuses/durations and calls /api/admin/bookings endpoints", async () => {
  const calls = [];
  const mockFetch = async (url, init = {}) => {
    calls.push({ url, init });
    return {
      ok: true,
      status: 200,
      json: async () => ({ items: [], total: 0, page: 1, totalPages: 1, limit: 20 }),
    };
  };

  const adminSessionApi = loadTsModule(
    "lib/adminSessionApi.ts",
    {
      "@/lib/api": { getAdminToken: () => "admin-jwt-token" },
      "@/lib/adminIdleSession": { handleAdminApiUnauthorized: () => {} },
      "@/lib/publicApiBase": { publicApiBase: () => "http://localhost:5000" },
    },
    { fetch: mockFetch },
  );

  await adminSessionApi.listAdminBookings({
    page: 2,
    limit: 20,
    status: "disputed",
    search: "REF-1111",
  });
  await adminSessionApi.getAdminBookingDetail("bk-uuid-1");
  await adminSessionApi.cancelAdminBooking("bk-uuid-1", {
    reasonCode: "fraudulent_booking",
    seekerNotes: "Seeker review note",
    expertNotes: "Expert review note",
    holdSettlementForReview: true,
    idempotencyKey: "idem-1",
  });

  assert.equal(
    calls[0].url,
    "http://localhost:5000/api/admin/bookings?page=2&limit=20&status=disputed&search=REF-1111",
  );
  assert.equal(calls[0].init.headers.Authorization, "Bearer admin-jwt-token");
  assert.equal(calls[1].url, "http://localhost:5000/api/admin/bookings/bk-uuid-1");
  assert.equal(calls[2].url, "http://localhost:5000/api/admin/bookings/bk-uuid-1/cancel");
  assert.equal(calls[2].init.method, "POST");
  assert.deepEqual(JSON.parse(calls[2].init.body), {
    reasonCode: "fraudulent_booking",
    seekerNotes: "Seeker review note",
    expertNotes: "Expert review note",
    holdSettlementForReview: true,
    idempotencyKey: "idem-1",
  });

  assert.equal(
    adminSessionApi.getAdminSessionReviewHref("bk-123"),
    "/admin/sessions/review/?bookingId=bk-123",
  );
  assert.equal(adminSessionApi.formatDurationMinutesLabel(45), "45 mins");
  assert.equal(adminSessionApi.formatConsultationTypeLabel("written"), "1:1 Chat");
  assert.equal(adminSessionApi.formatConsultationTypeLabel("live"), "Group Session");
  assert.deepEqual(
    JSON.parse(JSON.stringify(adminSessionApi.formatAdminSessionStatus("disputed"))),
    { label: "Disputed", tone: "cancelled" },
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(adminSessionApi.formatAdminSessionStatus("payment_failed"))),
    { label: "Payment Failed", tone: "neutral" },
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(adminSessionApi.formatAdminPaymentStatus("refund_held", "review_required"))),
    { label: "Settlement Held for Review", tone: "held" },
  );
});

test("AdminSessions list page and static-export-safe routes render KPIs, Dispute placeholder, table columns, and Review links", () => {
  const listPage = readSource("app/admin/(app)/sessions/page.tsx");
  const reviewPage = readSource("app/admin/(app)/sessions/review/page.tsx");
  const adminSessions = readSource("components/admin/sessions/AdminSessions.tsx");

  assert.match(listPage, /import AdminSessions from "@\/components\/admin\/sessions\/AdminSessions"/);
  assert.match(reviewPage, /Suspense/);
  assert.match(reviewPage, /useSearchParams/);
  assert.match(reviewPage, /searchParams\.get\("bookingId"\)/);

  for (const label of ["Total", "Confirmed", "Awaiting Expert", "Completed", "Cancelled", "Payment Failed", "Dispute"]) {
    assert.ok(adminSessions.includes(`label: "${label}"`), `Missing KPI card ${label}`);
  }
  assert.ok(adminSessions.includes("<ChamferCardBorder />"));
  assert.match(adminSessions, /import DropdownFilter.*from "@\/components\/ui\/DropdownFilter"/);
  assert.ok(adminSessions.includes('id="admin-sessions-status-filter"'));
  assert.ok(adminSessions.includes('allowCustomOption={false}'));
  assert.ok(adminSessions.includes('label: "All Statuses"'));
  assert.ok(adminSessions.includes('label: "Payment Failed"'));
  assert.ok(adminSessions.includes('label: "Expired"'));
  assert.ok(adminSessions.includes('Search by customer, expert, email, category, or session ID...'));
  for (const col of ["#", "Customer", "Expert", "Session Length", "Status", "Actions"]) {
    assert.ok(adminSessions.includes(`>${col}</th>`), `Missing column header ${col}`);
  }
  assert.ok(adminSessions.includes("Settlement Held"));
  assert.match(adminSessions, /getAdminSessionReviewHref\(item\.id\)/);
  assert.ok(adminSessions.includes("Review"));
});

test("AdminSessionDetail, SessionAuditTimeline, and AdminCancelBookingModal wire DropdownFilter, dual notes, and editable settlement hold", () => {
  const detail = readSource("components/admin/sessions/AdminSessionDetail.tsx");
  const timeline = readSource("components/admin/sessions/SessionAuditTimeline.tsx");
  const modal = readSource("components/admin/sessions/AdminCancelBookingModal.tsx");
  const modalCss = readSource("components/admin/sessions/AdminCancelBookingModal.module.css");

  assert.ok(detail.includes("Back to Sessions"));
  assert.ok(detail.includes("Reschedule Session"));
  assert.ok(detail.includes("Cancel Booking"));
  assert.match(detail, /<SessionAuditTimeline events=\{timeline\} \/>/);
  assert.match(detail, /<AdminCancelBookingModal/);
  assert.ok(detail.includes("Seeker-Facing Note"));
  assert.ok(detail.includes("Expert-Facing Note"));

  assert.ok(timeline.includes("Timeline"));
  assert.ok(timeline.includes("SETTLEMENT HELD"));
  assert.ok(timeline.includes("<strong>Seeker Note:</strong>"));
  assert.ok(timeline.includes("<strong>Expert Note:</strong>"));
  assert.equal((timeline.match(/styles\.expertNoteSubBox/g) || []).length >= 2, true);

  const sessionsCss = readSource("components/admin/sessions/AdminSessions.module.css");
  assert.match(sessionsCss, /\.statusCompleted[\s\S]*?#8b5cf6/);
  assert.match(sessionsCss, /\.statusDisputed[\s\S]*?#fb923c/);
  assert.match(sessionsCss, /\.statusCancelled[\s\S]*?var\(--pomegranate\)/);
  assert.match(sessionsCss, /\.statusNeutral[\s\S]*?#f1f5f9/);

  assert.ok(modal.includes("CANCEL BOOKING"));
  assert.equal(modal.includes("CANCEL BOOKING (ADMIN)"), false);
  assert.match(modal, /styles\.modalBottomBar/);
  assert.match(modalCss, /\.modalBottomBar[\s\S]*?clip-path:\s*polygon/);

  assert.match(modal, /import DropdownFilter from "@\/components\/ui\/DropdownFilter"/);
  assert.match(modal, /<DropdownFilter/);
  assert.match(modal, /variant="light"/);
  assert.match(modal, /isSearchable=\{true\}/);
  assert.match(modal, /sortAlphabetically=\{false\}/);
  assert.equal(modal.includes("XCircle"), false);

  const apiSrc = readSource("lib/adminSessionApi.ts");
  for (const [code, label] of [
    ["expert_suspended", "Cancels due to expert suspension"],
    ["fraudulent_booking", "Cancels fraudulent booking"],
    ["operational_issue", "Platform or operational issue"],
    ["support_request", "Cancelled via support request"],
    ["other", "Other"],
  ]) {
    assert.ok(apiSrc.includes(`value: "${code}"`), `Missing reason code ${code}`);
    assert.ok(apiSrc.includes(`label: "${label}"`), `Missing reason label ${label}`);
  }

  // Option A: auto-checks on fraudulent_booking while staying manually toggleable
  assert.match(modal, /if \(code === "fraudulent_booking"\) \{\s*setHoldSettlementForReview\(true\);\s*\}/);
  assert.ok(modal.includes("Hold financial settlement for review"));
  assert.match(modal, /onChange=\{\(e\) => setHoldSettlementForReview\(e\.target\.checked\)\}/);
  assert.doesNotMatch(modal, /disabled=\{isSubmitting \|\| selectedReason === "fraudulent_booking"\}/);

  assert.ok(modal.includes("Note for Seeker"));
  assert.ok(modal.includes("Note for Expert"));
  assert.match(modal, /role="dialog"/);
  assert.match(modal, /aria-modal="true"/);
  assert.match(modal, /didInitialFocusRef/);
  assert.match(modal, /onCloseRef/);
  assert.match(modal, /onCancelledRef/);
  assert.match(modal, /e\.key === "Escape"/);
  assert.match(modalCss, /scrollbar-width:\s*none/);
});

test("Seeker and Expert detail views render Cancelled by Admin, role-isolated notes, and Settlement Held for Review", () => {
  const bookingApi = loadTsModule("lib/seekerBookingApi.ts", {
    "@/lib/api": { getSeekerToken: () => "seeker-token" },
    "@/lib/uuid": { generateUUID: () => "uuid-1" },
    "@/lib/publicApiBase": { publicApiBase: () => "http://localhost:5000" },
    "@/lib/dateTimeUtils": dateTimeUtilsMock,
    "@/lib/seekerDashboard": {},
    "@/lib/experts": {},
    "@/lib/booking": {},
  });

  assert.equal(
    bookingApi.formatCancellationReasonCode("expert_suspended"),
    "Cancels due to expert suspension",
  );
  assert.equal(
    bookingApi.formatCancellationReasonCode("fraudulent_booking"),
    "Cancels fraudulent booking",
  );

  const seekerDetail = bookingApi.toBookingDetail({
    id: "11111111-2222-3333-4444-555555555555",
    status: "cancelled",
    paymentStatus: "refund_held",
    refundReviewStatus: "review_required",
    cancelledByRole: "admin",
    cancelledAt: "2026-12-07T10:00:00.000Z",
    cancellationReasonCode: "fraudulent_booking",
    cancellationNotes: "Seeker-only message from Trust & Safety.",
    scheduledStartAt: "2026-12-10T12:00:00.000Z",
    scheduledEndAt: "2026-12-10T12:45:00.000Z",
    amounts: { consultationFee: 90000, gst: 16200, payable: 106200, unit: "paise" },
  });
  assert.equal(seekerDetail.paymentStatus, "refund_held");
  assert.equal(seekerDetail.cancelledByRole, "admin");
  assert.equal(seekerDetail.cancellationReasonLabel, "Cancels fraudulent booking");
  assert.equal(seekerDetail.cancellationNotes, "Seeker-only message from Trust & Safety.");

  const expertStore = loadTsModule("lib/expertRequestDetailStore.ts", {
    "./expertRequests": {
      getStoredRequests: () => [],
      formatRequestPrice: (v) => `₹${v}`,
    },
    "./seekerBookingApi": bookingApi,
    "./dateTimeUtils": dateTimeUtilsMock,
  });

  const expertMapped = expertStore.mapExpertRequestDetail({
    id: "11111111-2222-3333-4444-555555555555",
    requestStatus: "cancelled",
    paymentStatus: "refund_held",
    cancelledByRole: "admin",
    cancelledAt: "2026-12-07T10:00:00.000Z",
    cancellationReasonCode: "fraudulent_booking",
    cancellationNotes: "Seeker-only message from Trust & Safety.",
    expertCancellationNotes: "Expert-only settlement hold notice from Admin.",
    scheduledStartAt: "2026-12-10T12:00:00.000Z",
    scheduledEndAt: "2026-12-10T12:45:00.000Z",
    seeker: { fullName: "Ananya" },
    amounts: { consultationFee: 90000, gst: 16200, payable: 106200, unit: "paise" },
  });

  assert.equal(expertMapped.cancelledByRole, "admin");
  assert.equal(expertMapped.cancellationNotes, "Expert-only settlement hold notice from Admin.");
  assert.equal(expertMapped.expertCancellationNotes, "Expert-only settlement hold notice from Admin.");
  const adminCancelHistory = expertMapped.history.find((h) => h.id === "cancelled");
  assert.ok(adminCancelHistory);
  assert.equal(adminCancelHistory.title, "Cancelled by Admin");
  assert.equal(adminCancelHistory.actor, "Platform Admin");
  assert.equal(adminCancelHistory.description, "Expert-only settlement hold notice from Admin.");

  const seekerInfoSrc = readSource("components/seeker/bookings/BookingDetailInfo.tsx");
  const expertDetailSrc = readSource("components/expert/requests/ExpertRequestDetail.tsx");

  assert.ok(seekerInfoSrc.includes("Cancelled by Admin"));
  assert.ok(seekerInfoSrc.includes("Platform Admin"));
  assert.ok(seekerInfoSrc.includes("Settlement Held for Review"));

  assert.ok(expertDetailSrc.includes("Cancelled by Admin"));
  assert.ok(expertDetailSrc.includes("Platform Admin"));
  assert.ok(expertDetailSrc.includes("Settlement Held for Review"));
});
