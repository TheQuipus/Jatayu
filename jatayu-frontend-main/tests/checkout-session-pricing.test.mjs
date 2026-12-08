import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

function loadBookingModule() {
  const source = fs.readFileSync(
    path.join(import.meta.dirname, "..", "lib/booking.ts"),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  });
  const loaded = { exports: {} };
  vm.runInNewContext(outputText, {
    module: loaded,
    exports: loaded.exports,
    require: (name) => {
      if (name === "@/lib/seekerBookingApi") {
        return { buildScheduledStartAt: () => "" };
      }
      throw new Error(`Unexpected dependency: ${name}`);
    },
    URL,
    URLSearchParams,
    Date,
    Intl,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
  });
  return loaded.exports;
}

function readFrontend(relPath) {
  return fs.readFileSync(path.join(import.meta.dirname, "..", relPath), "utf8");
}

test("resolveDurationMinutes validates presets and 1-360 custom durations", () => {
  const { resolveDurationMinutes } = loadBookingModule();

  assert.equal(resolveDurationMinutes("15min"), 15);
  assert.equal(resolveDurationMinutes("30min"), 30);
  assert.equal(resolveDurationMinutes("45min"), 45);
  assert.equal(resolveDurationMinutes("1hr"), 60);
  assert.equal(resolveDurationMinutes("1 hr"), 60);

  assert.equal(resolveDurationMinutes("custom", "1"), 1);
  assert.equal(resolveDurationMinutes("custom", "40"), 40);
  assert.equal(resolveDurationMinutes("custom", "360"), 360);

  assert.equal(resolveDurationMinutes("custom", ""), null);
  assert.equal(resolveDurationMinutes("custom", "0"), null);
  assert.equal(resolveDurationMinutes("custom", "361"), null);
  assert.equal(resolveDurationMinutes("custom", "-10"), null);
  assert.equal(resolveDurationMinutes("custom", "12.5"), null);
  assert.equal(resolveDurationMinutes("custom", "abc"), null);
});

test("resolveConsultationPerMinuteRate handles written/chat and live aliases and basePrice fallback", () => {
  const { resolveConsultationPerMinuteRate } = loadBookingModule();

  assert.equal(
    resolveConsultationPerMinuteRate({ video: "120", written: "40", live: "75" }, 50, "text"),
    40,
  );
  assert.equal(
    resolveConsultationPerMinuteRate({ chat: "35" }, 50, "text"),
    35,
  );
  assert.equal(
    resolveConsultationPerMinuteRate({ live: "85" }, 50, "group"),
    85,
  );
  assert.equal(
    resolveConsultationPerMinuteRate({ video: "100", shoutout: "20" }, 50, "shoutout"),
    20,
  );
  assert.equal(
    resolveConsultationPerMinuteRate({}, 55, "video"),
    88,
  );
  assert.equal(
    resolveConsultationPerMinuteRate({}, 55, "text"),
    55,
  );
});

test("calculateSessionConsultationFee scales rate/min by durationMinutes and feeds calculateBookingTotal", () => {
  const { calculateSessionConsultationFee, calculateBookingTotal } = loadBookingModule();

  const fee45 = calculateSessionConsultationFee(100, 45);
  assert.equal(fee45, 4500);

  const summary = JSON.parse(
    JSON.stringify(calculateBookingTotal(fee45, 0, false)),
  );
  assert.deepEqual(summary, {
    consultationFee: 4500,
    platformFee: 0,
    gst: 810,
    walletApplied: 0,
    total: 5310,
  });

  assert.equal(calculateSessionConsultationFee(-10, 30), 0);
  assert.equal(calculateSessionConsultationFee(100, 0), 0);
});

test("buildGoogleCalendarUrl uses requested durationMinutes for end time", () => {
  const { buildGoogleCalendarUrl } = loadBookingModule();

  const url60 = buildGoogleCalendarUrl({
    expertName: "Dr. Rao",
    dateId: "date-1",
    slotTime: "10:00 AM",
    bookingId: "bk-1",
    durationMinutes: 60,
  });
  const dates60 = new URL(url60).searchParams.get("dates") || "";
  const [start60, end60] = dates60.split("/");
  assert.ok(start60.endsWith("T100000"), `Expected 10:00 start, got ${dates60}`);
  assert.ok(end60.endsWith("T110000"), `Expected 11:00 end, got ${dates60}`);

  const url30 = buildGoogleCalendarUrl({
    expertName: "Dr. Rao",
    dateId: "date-1",
    slotTime: "10:00 AM",
    bookingId: "bk-1",
  });
  const dates30 = new URL(url30).searchParams.get("dates") || "";
  assert.ok(dates30.endsWith("T103000"), `Expected 10:30 default end, got ${dates30}`);
});

test("Checkout, StepConsultationType, CheckoutSidebar, StepBookingSummary, and ExpertDetail wire per-minute pricing", () => {
  const checkout = readFrontend("components/checkout/Checkout.tsx");
  const stepType = readFrontend("components/checkout/StepConsultationType.tsx");
  const stepTypeCss = readFrontend("components/checkout/StepConsultationType.module.css");
  const sidebar = readFrontend("components/checkout/CheckoutSidebar.tsx");
  const summary = readFrontend("components/checkout/StepBookingSummary.tsx");
  const expertDetail = readFrontend("components/expert/ExpertDetail.tsx");

  assert.match(checkout, /resolveDurationMinutes\(selectedDuration, customDurationMinutes\)/);
  assert.match(checkout, /resolveConsultationPerMinuteRate\(/);
  assert.match(checkout, /calculateSessionConsultationFee\(/);
  assert.match(checkout, /canContinueStep1 = Boolean\(consultationType && selectedDurationMinutes !== null\)/);
  assert.match(checkout, /durationMinutes:\s*selectedDurationMinutes \?\? 30/);

  assert.match(stepType, /Enter a duration between 1 and 360 mins/);
  assert.ok(stepType.includes("{formatCurrency(price)}/min"));
  assert.match(stepTypeCss, /\.durationValidationText/);

  assert.match(sidebar, /durationMinutes\?: number/);
  assert.match(sidebar, /perMinuteRate\?: number/);
  assert.ok(sidebar.includes("Consultation Fee"));
  assert.ok(sidebar.includes("/min × ${durationMinutes}m"));
  assert.match(summary, /durationMinutes\?: number/);

  assert.match(expertDetail, /className=\{styles\.optionPrice\}[\s\S]*?\/min/);
});
