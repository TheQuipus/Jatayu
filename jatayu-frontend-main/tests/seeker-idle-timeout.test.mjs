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

test("adminSettings and adminSettingsSync default seeker timeout to 15 min and preserve Disabled (0) & 1 min", () => {
  const adminSettings = loadTsModule("../lib/adminSettings.ts");
  assert.equal(adminSettings.DEFAULT_ADMIN_SETTINGS.security.seekerIdleTimeoutMinutes, 15);
  assert.equal(adminSettings.DEFAULT_ADMIN_SETTINGS.security.seekerIdleWarningSeconds, 60);

  const sync = loadTsModule("../lib/adminSettingsSync.ts", {
    "@/lib/api": {},
    "@/lib/adminSettings": adminSettings,
  });

  const mappedDisabled = sync.mapBackendSettingsToAdmin({
    SEEKER_IDLE_TIMEOUT_MINUTES: "0",
    SEEKER_IDLE_WARNING_SECONDS: "30",
  });
  assert.equal(mappedDisabled.security.seekerIdleTimeoutMinutes, 0);
  assert.equal(mappedDisabled.security.seekerIdleWarningSeconds, 30);

  const mappedOneMin = sync.mapBackendSettingsToAdmin({
    SEEKER_IDLE_TIMEOUT_MINUTES: "1",
  });
  assert.equal(mappedOneMin.security.seekerIdleTimeoutMinutes, 1);

  const payload = sync.mapAdminSettingsToBackend(mappedDisabled);
  assert.equal(payload.SEEKER_IDLE_TIMEOUT_MINUTES, "0");
  assert.equal(payload.SEEKER_IDLE_WARNING_SECONDS, "30");
});

test("seekerIdleSession exempts /seeker/bookings/, checkout, and report routes and preserves per-tab leases", () => {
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
      pathname: "/seeker/discover/",
      search: "?category=legal",
      replace(url) {
        redirects.push(url);
      },
    },
    dispatchEvent() {},
  };

  const seekerIdle = loadTsModule("../lib/seekerIdleSession.ts", {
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

  // Exempt paths
  assert.equal(seekerIdle.isSeekerIdleExemptPath("/seeker/bookings"), true);
  assert.equal(seekerIdle.isSeekerIdleExemptPath("/seeker/bookings/"), true);
  assert.equal(seekerIdle.isSeekerIdleExemptPath("/seeker/bookings/booking-123"), true);
  assert.equal(seekerIdle.isSeekerIdleExemptPath("/seeker/expert/prakash-raj/checkout/"), true);
  assert.equal(seekerIdle.isSeekerIdleExemptPath("/seeker/report/booking-123/"), true);

  // Timed paths
  assert.equal(seekerIdle.isSeekerIdleExemptPath("/seeker/dashboard/"), false);
  assert.equal(seekerIdle.isSeekerIdleExemptPath("/seeker/discover/"), false);
  assert.equal(seekerIdle.isSeekerIdleExemptPath("/seeker/expert/prakash-raj/"), false);
  assert.equal(seekerIdle.isSeekerIdleExemptPath("/seeker/profile/"), false);
  assert.equal(seekerIdle.isSeekerIdleExemptPath("/seeker/bookmark/"), false);
  assert.equal(seekerIdle.isSeekerIdleExemptPath("/seeker/support/"), false);

  // Per-tab exempt lease safety
  seekerIdle.refreshSeekerExemptLease("tab-a");
  seekerIdle.refreshSeekerExemptLease("tab-b");
  assert.equal(seekerIdle.hasActiveSeekerExemptLease(), true);
  seekerIdle.releaseSeekerExemptLease("tab-a");
  assert.equal(seekerIdle.hasActiveSeekerExemptLease(), true);
  seekerIdle.releaseSeekerExemptLease("tab-b");
  assert.equal(seekerIdle.hasActiveSeekerExemptLease(), false);

  // Next path sanitization
  assert.equal(seekerIdle.sanitizeSeekerNextPath("/seeker/discover/?category=legal"), "/seeker/discover/?category=legal");
  assert.equal(seekerIdle.sanitizeSeekerNextPath("//evil.com/seeker/discover"), null);
  assert.equal(seekerIdle.sanitizeSeekerNextPath("/admin/dashboard"), null);

  // 401 handler on timed route -> single-flight redirect with ?next=
  localMap.set("jatayu_seeker_token", "seeker-jwt");
  seekerIdle.handleSeekerApiUnauthorized(401, "SEEKER_SESSION_IDLE_TIMEOUT");
  seekerIdle.handleSeekerApiUnauthorized(401, "SEEKER_SESSION_IDLE_TIMEOUT");
  assert.equal(socketDisconnected, true);
  assert.equal(localMap.has("jatayu_seeker_token"), false);
  assert.equal(redirects.length, 1);
  assert.equal(
    redirects[0],
    "/login?role=user&reason=idle_timeout&next=%2Fseeker%2Fdiscover%2F%3Fcategory%3Dlegal",
  );
});

test("setCachedSeekerIdleConfig syncs disabled state and recordSeekerActivity updates last activity", () => {
  const localMap = new Map();
  const sessionMap = new Map();
  const dispatchedEvents = [];

  const makeStorage = (map) => ({
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  });

  const mockWindow = {
    location: { pathname: "/seeker/discover/", search: "", replace() {} },
    dispatchEvent(event) {
      dispatchedEvents.push(event);
    },
  };

  const seekerIdle = loadTsModule("../lib/seekerIdleSession.ts", {
    "@/lib/socket": { disconnectSocket: () => {} },
    __globals: {
      window: mockWindow,
      localStorage: makeStorage(localMap),
      sessionStorage: makeStorage(sessionMap),
    },
  });

  seekerIdle.setCachedSeekerIdleConfig({ idleTimeoutMinutes: 0, idleWarningSeconds: 30 });
  assert.deepEqual(JSON.parse(localMap.get("jatayu_seeker_idle_config")), {
    idleTimeoutMinutes: 0,
    idleWarningSeconds: 30,
  });
  const configEvent = dispatchedEvents.find((e) => e.type === "jatayu:seeker-idle-config-updated");
  assert.ok(configEvent);
  assert.deepEqual(configEvent.detail, { idleTimeoutMinutes: 0, idleWarningSeconds: 30 });

  const prevNow = Date.now();
  seekerIdle.recordSeekerActivity(true);
  const recordedAt = Number(localMap.get("jatayu_seeker_last_activity_at"));
  assert.ok(Number.isFinite(recordedAt) && recordedAt >= prevNow);
});

