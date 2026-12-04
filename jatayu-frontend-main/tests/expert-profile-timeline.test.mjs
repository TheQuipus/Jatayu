import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function loadTsModule(relativePath) {
  const source = fs.readFileSync(new URL(relativePath, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  });
  const loaded = { exports: {} };
  vm.runInNewContext(outputText, {
    module: loaded,
    exports: loaded.exports,
    require() {
      return {};
    },
  });
  return loaded.exports;
}

const {
  SEEKER_TIMELINE_FILTER_TABS,
  formatTimelineTimestamp,
  formatTimelineAmount,
  filterAndSortTimelineEvents,
  formatActorLine,
} = loadTsModule("../lib/expertTimelineUtils.ts");

test("formatTimelineTimestamp matches Image 1 rail date/time format and category suffix", () => {
  const formatted = formatTimelineTimestamp("2026-11-12T10:21:00.000Z", "section_review");
  assert.match(formatted, /^\d{2}\/\d{2}\/2026 \d{2}:\d{2} (AM|PM) • section-review$/);

  const walletFormatted = formatTimelineTimestamp("2026-11-12T10:21:00.000Z", "wallet");
  assert.ok(walletFormatted.endsWith("• wallet"));
});

test("formatTimelineAmount formats positive credits and negative refunds in INR", () => {
  assert.equal(formatTimelineAmount(150000), "+₹1,500");
  assert.equal(formatTimelineAmount(-50000), "-₹500");
  assert.equal(formatTimelineAmount(0), null);
});

test("filterAndSortTimelineEvents deduplicates by id, filters by category, and sorts newest first", () => {
  const events = [
    {
      id: "b-1-accepted",
      phase: "post_approval",
      category: "sessions",
      filterGroup: "sessions",
      eventType: "session_accepted",
      title: "Session Accepted",
      badgeLabel: "ACCEPTED",
      action: "session_accepted",
      timestamp: "2026-11-01T10:00:00.000Z",
      actor: { name: "Expert", role: "Expert" },
      description: "Accepted session",
    },
    {
      id: "b-2-accepted",
      phase: "post_approval",
      category: "sessions",
      filterGroup: "sessions",
      eventType: "session_accepted",
      title: "Session Accepted",
      badgeLabel: "ACCEPTED",
      action: "session_accepted",
      timestamp: "2026-11-02T10:00:00.000Z",
      actor: { name: "Expert", role: "Expert" },
      description: "Accepted session",
    },
    {
      id: "b-2-accepted",
      phase: "post_approval",
      category: "sessions",
      filterGroup: "sessions",
      eventType: "session_accepted",
      title: "Session Accepted",
      badgeLabel: "ACCEPTED",
      action: "session_accepted",
      timestamp: "2026-11-02T10:00:00.000Z",
      actor: { name: "Expert", role: "Expert" },
      description: "Accepted session",
    },
    {
      id: "w-1",
      phase: "post_approval",
      category: "wallet",
      filterGroup: "wallet",
      eventType: "wallet_credited",
      title: "Wallet Credited",
      badgeLabel: "CREDITED",
      action: "wallet_credited",
      timestamp: "2026-11-03T10:00:00.000Z",
      actor: { name: "Ledger", role: "System" },
      description: "Credited",
      amountPaise: 150000,
    },
  ];

  const all = filterAndSortTimelineEvents(events, "all");
  assert.equal(all.length, 3);
  assert.equal(all[0].id, "w-1");
  assert.equal(all[1].id, "b-2-accepted");

  const sessionsOnly = filterAndSortTimelineEvents(events, "sessions");
  assert.equal(sessionsOnly.length, 2);
});

test("formatActorLine and seeker filter tabs work for both expert and seeker timelines", () => {
  assert.equal(
    formatActorLine({
      id: "1",
      phase: "approval",
      category: "approval",
      filterGroup: "pre_approval",
      eventType: "application_approved",
      title: "Application Approved",
      badgeLabel: "APPROVED",
      action: "application_approved",
      timestamp: "2026-11-01T10:00:00.000Z",
      actor: { name: "Rahul Sharma", role: "Super Admin" },
      description: "Approved",
    }),
    "Approved by Rahul Sharma (Super Admin)",
  );
  assert.equal(
    formatActorLine({
      id: "2",
      phase: "approval",
      category: "approval",
      filterGroup: "onboarding",
      eventType: "onboarding_completed",
      title: "Onboarding Completed",
      badgeLabel: "COMPLETED",
      action: "onboarding_completed",
      timestamp: "2026-11-01T10:00:00.000Z",
      actor: { name: "Nikhil Nalla", role: "Applicant" },
      description: "Completed",
    }),
    "Completed by Nikhil Nalla",
  );
  assert.equal(
    SEEKER_TIMELINE_FILTER_TABS.map((t) => t.id).join(","),
    "all,onboarding,sessions,wallet,account",
  );
});
