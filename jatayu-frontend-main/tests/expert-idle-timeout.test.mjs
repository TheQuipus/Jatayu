import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function loadTsModule(relativePath, mocks = {}) {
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
    require(id) {
      if (id in mocks) return mocks[id];
      throw new Error(`Unexpected require: ${id}`);
    },
    URLSearchParams,
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    ...mocks.__globals,
  });
  return loaded.exports;
}

test("adminSettings and adminSettingsSync default expert timeout to 5 min and preserve Disabled (0) & 1 min", () => {
  const adminSettings = loadTsModule("../lib/adminSettings.ts");
  assert.equal(adminSettings.DEFAULT_ADMIN_SETTINGS.security.expertIdleTimeoutMinutes, 5);
  assert.equal(adminSettings.DEFAULT_ADMIN_SETTINGS.security.expertIdleWarningSeconds, 60);

  const sync = loadTsModule("../lib/adminSettingsSync.ts", {
    "@/lib/api": {},
    "@/lib/adminSettings": adminSettings,
  });

  const mappedDisabled = sync.mapBackendSettingsToAdmin({
    EXPERT_IDLE_TIMEOUT_MINUTES: "0",
    EXPERT_IDLE_WARNING_SECONDS: "30",
  });
  assert.equal(mappedDisabled.security.expertIdleTimeoutMinutes, 0);
  assert.equal(mappedDisabled.security.expertIdleWarningSeconds, 30);

  const mappedOneMin = sync.mapBackendSettingsToAdmin({
    EXPERT_IDLE_TIMEOUT_MINUTES: "1",
  });
  assert.equal(mappedOneMin.security.expertIdleTimeoutMinutes, 1);

  const payload = sync.mapAdminSettingsToBackend(mappedDisabled);
  assert.equal(payload.EXPERT_IDLE_TIMEOUT_MINUTES, "0");
  assert.equal(payload.EXPERT_IDLE_WARNING_SECONDS, "30");
});

test("expertIdleSession scopes portal paths, exempts requests/report/messages, protects public/onboarding routes, and preserves leases", () => {
  const localMap = new Map();
  const sessionMap = new Map();
  const redirects = [];
  let socketDisconnected = false;

  const makeStorage = (map) => ({
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  });

  const mockWindow = {
    location: {
      pathname: "/expert/earnings/",
      search: "?year=2026",
      replace(url) {
        redirects.push(url);
      },
    },
    dispatchEvent() {},
  };

  const expertIdle = loadTsModule("../lib/expertIdleSession.ts", {
    "@/lib/socket": {
      disconnectSocket: () => {
        socketDisconnected = true;
      },
    },
    __globals: {
      window: mockWindow,
      localStorage: makeStorage(localMap),
      sessionStorage: makeStorage(sessionMap),
    },
  });

  // Portal vs Public/Onboarding scoping
  assert.equal(expertIdle.isExpertPortalPath("/expert/dashboard/"), true);
  assert.equal(expertIdle.isExpertPortalPath("/expert/profile/"), true);
  assert.equal(expertIdle.isExpertPortalPath("/expert/availability/"), true);
  assert.equal(expertIdle.isExpertPortalPath("/expert/requests/123"), true);
  assert.equal(expertIdle.isExpertPortalPath("/expert/earnings"), true);
  assert.equal(expertIdle.isExpertPortalPath("/expert/"), false);
  assert.equal(expertIdle.isExpertPortalPath("/expert/prakash-raj/"), false);
  assert.equal(expertIdle.isExpertPortalPath("/expert/prakash-raj/checkout/"), false);
  assert.equal(expertIdle.isExpertPortalPath("/expert/video-demo/"), false);
  assert.equal(expertIdle.isExpertPortalPath("/expert/expert-onboarding/"), false);
  assert.equal(expertIdle.isExpertOnboardingPath("/expert/expert-onboarding/"), true);

  // Exempt paths
  assert.equal(expertIdle.isExpertIdleExemptPath("/expert/requests"), true);
  assert.equal(expertIdle.isExpertIdleExemptPath("/expert/requests/"), true);
  assert.equal(expertIdle.isExpertIdleExemptPath("/expert/requests/booking-123/"), true);
  assert.equal(expertIdle.isExpertIdleExemptPath("/expert/report/req-1/"), true);
  assert.equal(expertIdle.isExpertIdleExemptPath("/expert/messages/"), true);

  // Timed paths
  assert.equal(expertIdle.isExpertIdleExemptPath("/expert/dashboard/"), false);
  assert.equal(expertIdle.isExpertIdleExemptPath("/expert/profile/"), false);
  assert.equal(expertIdle.isExpertIdleExemptPath("/expert/availability/"), false);
  assert.equal(expertIdle.isExpertIdleExemptPath("/expert/earnings/"), false);
  assert.equal(expertIdle.isExpertIdleExemptPath("/expert/reviews/"), false);
  assert.equal(expertIdle.isExpertIdleExemptPath("/expert/settings/"), false);

  // Per-tab exempt lease safety
  expertIdle.refreshExpertExemptLease("tab-a");
  expertIdle.refreshExpertExemptLease("tab-b");
  assert.equal(expertIdle.hasActiveExpertExemptLease(), true);
  expertIdle.releaseExpertExemptLease("tab-a");
  assert.equal(expertIdle.hasActiveExpertExemptLease(), true);
  expertIdle.releaseExpertExemptLease("tab-b");
  assert.equal(expertIdle.hasActiveExpertExemptLease(), false);

  // Next path sanitization
  assert.equal(expertIdle.sanitizeExpertNextPath("/expert/earnings/?year=2026"), "/expert/earnings/?year=2026");
  assert.equal(expertIdle.sanitizeExpertNextPath("//evil.com/expert/dashboard"), null);
  assert.equal(expertIdle.sanitizeExpertNextPath("/expert/prakash-raj/checkout/"), null);
  assert.equal(expertIdle.sanitizeExpertNextPath("/admin/dashboard"), null);

  // Keeps seeker token intact when expert logs out
  localMap.set("jatayu_expert_token", "expert-jwt");
  localMap.set("jatayu_seeker_token", "seeker-jwt");
  localMap.set("jatayu_token", "seeker-jwt");

  expertIdle.handleExpertApiUnauthorized(401, "EXPERT_SESSION_IDLE_TIMEOUT");
  expertIdle.handleExpertApiUnauthorized(401, "EXPERT_SESSION_IDLE_TIMEOUT");
  assert.equal(socketDisconnected, true);
  assert.equal(localMap.has("jatayu_expert_token"), false);
  assert.equal(localMap.get("jatayu_seeker_token"), "seeker-jwt");
  assert.equal(localMap.get("jatayu_token"), "seeker-jwt");
  assert.equal(redirects.length, 1);
  assert.equal(
    redirects[0],
    "/login?role=expert&reason=idle_timeout&next=%2Fexpert%2Fearnings%2F%3Fyear%3D2026",
  );
});

test("setCachedExpertIdleConfig, recordExpertActivity, and OAuth pending marker work as expected", () => {
  const localMap = new Map();
  const sessionMap = new Map();
  const dispatchedEvents = [];

  const makeStorage = (map) => ({
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  });

  const mockWindow = {
    location: { pathname: "/expert/availability/", search: "?calendarStatus=connected", replace() {} },
    dispatchEvent(event) {
      dispatchedEvents.push(event);
    },
  };

  const expertIdle = loadTsModule("../lib/expertIdleSession.ts", {
    "@/lib/socket": { disconnectSocket: () => {} },
    __globals: {
      window: mockWindow,
      localStorage: makeStorage(localMap),
      sessionStorage: makeStorage(sessionMap),
    },
  });

  expertIdle.setCachedExpertIdleConfig({ idleTimeoutMinutes: 0, idleWarningSeconds: 30 });
  assert.deepEqual(JSON.parse(localMap.get("jatayu_expert_idle_config")), {
    idleTimeoutMinutes: 0,
    idleWarningSeconds: 30,
  });
  const configEvent = dispatchedEvents.find((e) => e.type === "jatayu:expert-idle-config-updated");
  assert.ok(configEvent);
  assert.deepEqual(configEvent.detail, { idleTimeoutMinutes: 0, idleWarningSeconds: 30 });

  const prevNow = Date.now();
  expertIdle.recordExpertActivity(true);
  const recordedAt = Number(localMap.get("jatayu_expert_last_activity_at"));
  assert.ok(Number.isFinite(recordedAt) && recordedAt >= prevNow);

  expertIdle.markExpertOAuthPending();
  assert.equal(expertIdle.consumeRecentExpertOAuthPending(), true);
  assert.equal(expertIdle.consumeRecentExpertOAuthPending(), false);
});

