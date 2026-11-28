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
  vm.runInNewContext(outputText, {
    module: loaded,
    exports: loaded.exports,
    require: (name) => {
      if (name in mocks) return mocks[name];
      throw new Error(`Unexpected dependency: ${name}`);
    },
    ...globals,
  });
  return loaded.exports;
}

function readComponent(relPath) {
  return fs.readFileSync(path.join(import.meta.dirname, "..", relPath), "utf8");
}

const sessionWindowState = loadTsModule("lib/sessionWindowState.ts");

test("getSessionClosesAtMs resolves closesAt, scheduledEndAt, or scheduledStartAt + durationMinutes", () => {
  assert.equal(
    sessionWindowState.getSessionClosesAtMs({
      sessionAccess: { closesAt: "2026-11-28T12:15:00.000Z" },
      scheduledEndAt: "2026-11-28T12:00:00.000Z",
    }),
    Date.parse("2026-11-28T12:15:00.000Z"),
  );

  assert.equal(
    sessionWindowState.getSessionClosesAtMs({
      scheduledEndAt: "2026-11-28T12:30:00.000Z",
    }),
    Date.parse("2026-11-28T12:30:00.000Z"),
  );

  assert.equal(
    sessionWindowState.getSessionClosesAtMs({
      scheduledStartAt: "2026-11-28T12:00:00.000Z",
      durationMinutes: 15,
    }),
    Date.parse("2026-11-28T12:15:00.000Z"),
  );

  assert.equal(
    sessionWindowState.getSessionClosesAtMs({
      scheduledAt: "2026-11-28T12:00:00.000Z",
      duration: "10 minutes",
    }),
    Date.parse("2026-11-28T12:10:00.000Z"),
  );

  assert.equal(
    sessionWindowState.getSessionClosesAtMs({
      scheduledDate: "2026-11-28",
      scheduledTime: "12:00:00Z",
      duration: "12:00 PM - 12:10 PM (10 minutes)",
    }),
    Date.parse("2026-11-28T12:10:00.000Z"),
  );

  assert.equal(sessionWindowState.getSessionClosesAtMs({}), null);
});

test("isSessionWindowExpired distinguishes early exit (rejoinable) from expired session", () => {
  const booking = {
    sessionAccess: { closesAt: "2026-11-28T12:15:00.000Z" },
  };
  const beforeExpiry = Date.parse("2026-11-28T12:05:00.000Z");
  const atExpiry = Date.parse("2026-11-28T12:15:00.000Z");
  const afterExpiry = Date.parse("2026-11-28T12:16:00.000Z");

  assert.equal(sessionWindowState.isSessionWindowExpired(booking, beforeExpiry), false);
  assert.equal(sessionWindowState.isSessionWindowExpired(booking, atExpiry), true);
  assert.equal(sessionWindowState.isSessionWindowExpired(booking, afterExpiry), true);
});

test("Seeker BookingDetail keeps detail/Join Session on early exit and completes after expiry", () => {
  const source = readComponent("components/seeker/bookings/BookingDetail.tsx");
  assert.match(source, /if \(closesAtMs !== null && Date\.now\(\) < closesAtMs\)/);
  assert.match(source, /setSessionState\("detail"\)/);
  assert.match(source, /completeAgoraSession\(booking\.id,\s*"seeker"\)/);
  assert.match(source, /onRefreshBooking\?\.\(\)/);
});

test("Seeker BookingDetailInfo embeds coin on right inside orange review button and removes duplicate line", () => {
  const source = readComponent("components/seeker/bookings/BookingDetailInfo.tsx");
  assert.match(source, /reviewBtnTrailing/);
  assert.match(source, /<ArrowRight size=\{14\}/);
  assert.doesNotMatch(source, /submittedReview \? 'Thank you for your review' : 'Review now and earn 15 credits'/);
  assert.match(source, /if \(closesAtMs !== null && currentTime >= closesAtMs\) return "completed"/);
});

test("ExpertRequestDetail completes immediately after expiry without manual refresh", () => {
  const source = readComponent("components/expert/requests/ExpertRequestDetail.tsx");
  assert.match(source, /completeAgoraSession\(data\.id,\s*"expert"\)/);
  assert.match(source, /updateStoredRequestStatus\(data\.id,\s*"completed"\)/);
  assert.match(source, /await loadRequestDetail\(\)/);
});

test("Finish Consultation modal copy clarifies participants can rejoin before duration ends", () => {
  const seekerVideo = readComponent("components/seeker/bookings/ActiveVideoRoom.tsx");
  const expertVideo = readComponent("components/expert/requests/ExpertActiveVideoRoom.tsx");
  const demoVideo = readComponent("components/demo/DemoActiveVideoRoom.tsx");
  const seekerChat = readComponent("components/seeker/bookings/ActiveChatRoom.tsx");
  const expertChat = readComponent("components/expert/requests/ExpertActiveChatRoom.tsx");

  const expectedVideoMsg = "Are you sure you want to leave this video session? You can rejoin anytime before the scheduled session duration ends.";
  const expectedChatMsg = "Are you sure you want to leave this text consultation? You can rejoin anytime before the scheduled session duration ends.";

  assert.ok(seekerVideo.includes(expectedVideoMsg), "ActiveVideoRoom should include rejoin-aware copy");
  assert.ok(expertVideo.includes(expectedVideoMsg), "ExpertActiveVideoRoom should include rejoin-aware copy");
  assert.ok(demoVideo.includes(expectedVideoMsg), "DemoActiveVideoRoom should include rejoin-aware copy");
  assert.ok(seekerChat.includes(expectedChatMsg), "ActiveChatRoom should include rejoin-aware copy");
  assert.ok(expertChat.includes(expectedChatMsg), "ExpertActiveChatRoom should include rejoin-aware copy");

  const componentsRoot = path.join(import.meta.dirname, "..", "components");
  const stack = [componentsRoot];
  while (stack.length > 0) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (/\.(tsx|ts|jsx|js)$/.test(entry.name)) {
        const content = fs.readFileSync(fullPath, "utf8");
        assert.equal(
          /Are you sure you want to end this/i.test(content),
          false,
          `Found legacy finish modal copy in ${fullPath}`,
        );
        if (/Finish Consultation\?/i.test(content) || /Keep Call Active/i.test(content)) {
          assert.ok(
            content.includes("You can rejoin anytime before the scheduled session duration ends."),
            `Expected rejoin-aware modal copy in ${fullPath}`,
          );
        }
      }
    }
  }
});
