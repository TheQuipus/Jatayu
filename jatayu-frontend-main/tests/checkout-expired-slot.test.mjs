import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

function loadTsModule(file, mocks = {}, globals = {}) {
  const source = fs.readFileSync(path.join(import.meta.dirname, "..", file), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const loaded = { exports: {} };
  const sandbox = vm.createContext({
    module: loaded,
    exports: loaded.exports,
    console,
    require: (name) => {
      if (name in mocks) return mocks[name];
      throw new Error(`Unexpected dependency: ${name}`);
    },
    ...globals,
  });
  vm.runInContext(outputText, sandbox);
  return loaded.exports;
}

function loadCheckoutValidationSuite() {
  const bookingMod = loadTsModule("lib/booking.ts", {
    "@/lib/seekerBookingApi": {
      buildScheduledStartAt: () => "2026-11-28T10:00:00.000Z",
    },
  });

  const apiMod = loadTsModule(
    "lib/seekerBookingApi.ts",
    {
      "@/lib/api": { getSeekerToken: () => "token" },
      "@/lib/uuid": { generateUUID: () => "uuid-1" },
      "@/lib/seekerDashboard": {},
      "@/lib/experts": {},
      "@/lib/booking": bookingMod,
      "@/lib/publicApiBase": { publicApiBase: () => "" },
      "@/lib/dateTimeUtils": {
        parseUtcDate: (v) => new Date(v),
        formatUtcToLocalDate: () => "",
        formatUtcToLocalTime: () => "",
      },
    },
  );

  const validationMod = loadTsModule("lib/checkoutSlotValidation.ts", {
    "@/lib/booking": bookingMod,
    "@/lib/experts": {},
    "@/lib/seekerBookingApi": apiMod,
  });

  return { bookingMod, apiMod, validationMod };
}

test("evaluateSlotExpiry detects past start time separately from lead-time violations", () => {
  const { validationMod } = loadCheckoutValidationSuite();
  const nowMs = Date.parse("2026-11-28T10:15:00.000Z");

  // Past start time (10:00 AM <= 10:15 AM)
  const pastResult = validationMod.evaluateSlotExpiry({
    scheduledStartAtIso: "2026-11-28T10:00:00.000Z",
    minimumLeadTimeMinutes: 30,
    nowMs,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(pastResult)), {
    expired: true,
    reason: "past_start_time",
    minimumLeadTimeMinutes: 30,
  });

  // Future start time (10:30 AM > 10:15 AM) but inside 30-min notice window (< 10:45 AM)
  const leadTimeResult = validationMod.evaluateSlotExpiry({
    scheduledStartAtIso: "2026-11-28T10:30:00.000Z",
    minimumLeadTimeMinutes: 30,
    nowMs,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(leadTimeResult)), {
    expired: true,
    reason: "lead_time_not_met",
    minimumLeadTimeMinutes: 30,
  });

  // Valid future start time (11:00 AM >= 10:45 AM)
  const validResult = validationMod.evaluateSlotExpiry({
    scheduledStartAtIso: "2026-11-28T11:00:00.000Z",
    minimumLeadTimeMinutes: 30,
    nowMs,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(validResult)), {
    expired: false,
    reason: null,
  });
});

test("classifyBookingSlotError maps distinct backend codes, legacy INVALID_BOOKING_TIME, and keeps 409 out of scope", () => {
  const { apiMod, validationMod } = loadCheckoutValidationSuite();
  const nowMs = Date.parse("2026-11-28T10:15:00.000Z");

  const pastErr = new apiMod.BookingApiError("Start time passed", {
    status: 422,
    code: "BOOKING_TIME_PASSED",
    minimumLeadTimeMinutes: 30,
  });
  assert.deepEqual(
    JSON.parse(JSON.stringify(validationMod.classifyBookingSlotError(pastErr, "2026-11-28T10:00:00.000Z", nowMs))),
    {
      isExpiredSlotError: true,
      reason: "past_start_time",
      minimumLeadTimeMinutes: 30,
    },
  );

  const leadErr = new apiMod.BookingApiError("Lead time missed", {
    status: 422,
    code: "BOOKING_LEAD_TIME_NOT_MET",
    minimumLeadTimeMinutes: 120,
  });
  assert.deepEqual(
    JSON.parse(JSON.stringify(validationMod.classifyBookingSlotError(leadErr, "2026-11-28T11:00:00.000Z", nowMs))),
    {
      isExpiredSlotError: true,
      reason: "lead_time_not_met",
      minimumLeadTimeMinutes: 120,
    },
  );

  // Legacy INVALID_BOOKING_TIME when start time already passed
  const legacyPastErr = new apiMod.BookingApiError("scheduledStartAt must be a valid future ISO date", {
    status: 422,
    code: "INVALID_BOOKING_TIME",
    serverNow: "2026-11-28T10:15:00.000Z",
    minimumLeadTimeMinutes: 30,
  });
  assert.deepEqual(
    JSON.parse(JSON.stringify(validationMod.classifyBookingSlotError(legacyPastErr, "2026-11-28T10:00:00.000Z", nowMs))),
    {
      isExpiredSlotError: true,
      reason: "past_start_time",
      minimumLeadTimeMinutes: 30,
    },
  );

  // 409 SLOT_UNAVAILABLE stays non-expired so Step 4 handles it inline as requested
  const conflictErr = new apiMod.BookingApiError("This slot is no longer available", {
    status: 409,
    code: "SLOT_UNAVAILABLE",
  });
  assert.deepEqual(
    JSON.parse(JSON.stringify(validationMod.classifyBookingSlotError(conflictErr, "2026-11-28T11:00:00.000Z", nowMs))),
    { isExpiredSlotError: false },
  );
});

test("resolveSlotStartAtIso locks the calendar day at selection time across midnight", () => {
  const { validationMod } = loadCheckoutValidationSuite();
  // Selected at 11:55 PM IST (18:25 UTC) on Nov 28 for "date-0" at 04:00 PM
  const pickedBeforeMidnight = Date.parse("2026-11-28T18:25:00.000Z");
  const iso = validationMod.resolveSlotStartAtIso("date-0", "04:00 PM", "Asia/Kolkata", pickedBeforeMidnight);
  // 2026-11-28 16:00 IST == 2026-11-28T10:30:00.000Z
  assert.equal(iso, "2026-11-28T10:30:00.000Z");
});

test("formatNoticeWindow formats minutes and hours cleanly", () => {
  const { validationMod } = loadCheckoutValidationSuite();
  assert.equal(validationMod.formatNoticeWindow(30), "30 minutes");
  assert.equal(validationMod.formatNoticeWindow(60), "1 hour");
  assert.equal(validationMod.formatNoticeWindow(120), "2 hours");
  assert.equal(validationMod.formatNoticeWindow(90), "1 hour 30 minutes");
});

test("findFirstAvailableDateOffset skips today when all today slots have passed", () => {
  const { validationMod } = loadCheckoutValidationSuite();
  // 2026-11-28 is a Saturday; 12:00 UTC is 17:30 IST. Expert works Sat & Sun 09:00 AM - 05:00 PM IST.
  const nowMs = Date.parse("2026-11-28T12:00:00.000Z");
  const offset = validationMod.findFirstAvailableDateOffset({
    availabilities: [
      { id: "av-1", days: ["Sat", "Sun"], fromTime: "09:00 AM", toTime: "05:00 PM" },
    ],
    timezone: "Asia/Kolkata",
    slotDurationMinutes: 30,
    minimumLeadTimeMinutes: 30,
    advanceBookingWindowDays: 14,
    nowMs,
  });
  assert.equal(offset, 1);
});
