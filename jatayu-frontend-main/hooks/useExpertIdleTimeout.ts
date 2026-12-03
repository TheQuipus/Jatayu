"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  expertHeartbeat,
  expertLogout,
  getExpertToken,
  getPublicConfig,
} from "@/lib/api";
import {
  broadcastExpertSessionMessage,
  consumeRecentExpertOAuthPending,
  EXPERT_IDLE_CONFIG_KEY,
  EXPERT_IDLE_CONFIG_UPDATED_EVENT,
  EXPERT_LAST_ACTIVITY_KEY,
  EXPERT_SESSION_CHANNEL,
  getCachedExpertIdleConfig,
  getEffectiveExpertWarningSeconds,
  getExpertTabId,
  getLastExpertActivityAt,
  hasActiveExpertExemptLease,
  isExpertIdleExemptPath,
  isExpertPortalPath,
  recordExpertActivity,
  refreshExpertExemptLease,
  releaseExpertExemptLease,
  setCachedExpertIdleConfig,
  triggerExpertSessionLogout,
  type ExpertIdleConfig,
  type ExpertSessionBroadcastMessage,
} from "@/lib/expertIdleSession";

const SERVER_HEARTBEAT_INTERVAL_MS = 60_000;
const EXEMPT_LEASE_REFRESH_INTERVAL_MS = 20_000;
const SERVER_CONFIG_SYNC_INTERVAL_MS = 25_000;
const SERVER_CONFIG_MIN_GAP_MS = 10_000;
const HEARTBEAT_TIMEOUT_MS = 5_000;

export function useExpertIdleTimeout() {
  const pathname = usePathname();
  const isPortal = isExpertPortalPath(pathname);
  const isExempt = isExpertIdleExemptPath(pathname);

  const [config, setConfig] = useState<ExpertIdleConfig>(() => getCachedExpertIdleConfig());
  const [warningOpen, setWarningOpen] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [isExtending, setIsExtending] = useState(false);

  const warningOpenRef = useRef(false);
  const extendingRef = useRef(false);
  const lastServerHeartbeatRef = useRef(0);
  const lastConfigSyncRef = useRef(0);
  const wasExemptRef = useRef(isExempt);

  useEffect(() => {
    warningOpenRef.current = warningOpen;
  }, [warningOpen]);

  const applyIdleConfig = useCallback((next: ExpertIdleConfig) => {
    setConfig(next);
    if (next.idleTimeoutMinutes <= 0) {
      setWarningOpen(false);
    }
  }, []);

  const syncConfigFromCache = useCallback(() => {
    const cached = getCachedExpertIdleConfig();
    applyIdleConfig(cached);
  }, [applyIdleConfig]);

  const syncConfigFromServer = useCallback(
    (force = false) => {
      if (typeof window === "undefined" || !getExpertToken() || !isPortal) return;
      const now = Date.now();
      if (!force && now - lastConfigSyncRef.current < SERVER_CONFIG_MIN_GAP_MS) {
        return;
      }
      lastConfigSyncRef.current = now;
      void getPublicConfig()
        .then((res) => {
          const remote = res?.expertIdleConfig;
          if (remote && typeof remote.idleTimeoutMinutes === "number") {
            setCachedExpertIdleConfig(remote);
            applyIdleConfig(remote);
          }
        })
        .catch(() => {
          // Ignore transient config sync errors
        });
    },
    [applyIdleConfig, isPortal],
  );

  useEffect(() => {
    const onConfigEvent = (event: Event) => {
      const detail = (event as CustomEvent<ExpertIdleConfig>).detail;
      if (detail) {
        applyIdleConfig(detail);
      } else {
        syncConfigFromCache();
      }
    };

    window.addEventListener(EXPERT_IDLE_CONFIG_UPDATED_EVENT, onConfigEvent);
    return () => {
      window.removeEventListener(EXPERT_IDLE_CONFIG_UPDATED_EVENT, onConfigEvent);
    };
  }, [applyIdleConfig, syncConfigFromCache]);

  const maybeSendHeartbeat = useCallback(
    (force = false, exempt = false) => {
      if (!getExpertToken()) return;
      const now = Date.now();
      if (!force && now - lastServerHeartbeatRef.current < SERVER_HEARTBEAT_INTERVAL_MS) {
        return;
      }
      lastServerHeartbeatRef.current = now;
      void expertHeartbeat({ exempt })
        .then((res) => {
          if (res?.idleConfig) {
            setCachedExpertIdleConfig(res.idleConfig);
            applyIdleConfig(res.idleConfig);
          }
        })
        .catch(() => {
          // 401 is handled globally by handleExpertApiUnauthorized
        });
    },
    [applyIdleConfig],
  );

  // Recover activity cleanly on OAuth calendar return (/expert/availability/?calendarStatus=...)
  useEffect(() => {
    if (typeof window === "undefined" || !isPortal) return;
    if (pathname?.startsWith("/expert/availability")) {
      const params = new URLSearchParams(window.location.search);
      if (params.has("calendarStatus") && consumeRecentExpertOAuthPending()) {
        recordExpertActivity(true);
        maybeSendHeartbeat(true, true);
      }
    }
  }, [isPortal, maybeSendHeartbeat, pathname]);

  // Manage exempt lease + keep server session alive during exempt calls/bookings
  useEffect(() => {
    if (typeof window === "undefined" || !isPortal) return;
    const tabId = getExpertTabId();

    if (isExempt) {
      wasExemptRef.current = true;
      setWarningOpen(false);
      refreshExpertExemptLease(tabId);
      recordExpertActivity(false);
      maybeSendHeartbeat(true, true);

      const leaseTimer = window.setInterval(() => {
        refreshExpertExemptLease(tabId);
        recordExpertActivity(false);
        maybeSendHeartbeat(false, true);
      }, EXEMPT_LEASE_REFRESH_INTERVAL_MS);

      const handlePageHide = () => {
        releaseExpertExemptLease(tabId);
      };
      window.addEventListener("pagehide", handlePageHide);

      return () => {
        window.clearInterval(leaseTimer);
        window.removeEventListener("pagehide", handlePageHide);
        releaseExpertExemptLease(tabId);
      };
    }

    releaseExpertExemptLease(tabId);
    if (wasExemptRef.current) {
      wasExemptRef.current = false;
      recordExpertActivity(true);
      maybeSendHeartbeat(true, false);
    }
  }, [isExempt, isPortal, maybeSendHeartbeat]);

  const evaluateIdleState = useCallback(() => {
    if (!getExpertToken() || !isPortal) return;
    if (isExempt || config.idleTimeoutMinutes <= 0) {
      if (warningOpenRef.current) setWarningOpen(false);
      return;
    }
    if (extendingRef.current) return;

    if (hasActiveExpertExemptLease()) {
      if (warningOpenRef.current) setWarningOpen(false);
      return;
    }

    const timeoutMs = config.idleTimeoutMinutes * 60_000;
    const effectiveWarnSec = getEffectiveExpertWarningSeconds(
      config.idleTimeoutMinutes,
      config.idleWarningSeconds,
    );
    const warningMs = effectiveWarnSec * 1000;

    const lastActivityAt = getLastExpertActivityAt();
    const elapsedMs = Date.now() - lastActivityAt;
    const remainingMs = timeoutMs - elapsedMs;

    if (remainingMs <= 0) {
      setWarningOpen(false);
      void expertLogout();
      triggerExpertSessionLogout("idle_timeout");
      return;
    }

    if (remainingMs <= warningMs) {
      setRemainingSeconds(Math.max(1, Math.ceil(remainingMs / 1000)));
      if (!warningOpenRef.current) {
        setWarningOpen(true);
      }
    } else if (warningOpenRef.current) {
      setWarningOpen(false);
    }
  }, [config.idleTimeoutMinutes, config.idleWarningSeconds, isExempt, isPortal]);

  useEffect(() => {
    if (typeof window === "undefined" || !isPortal) return;

    getLastExpertActivityAt();
    evaluateIdleState();
    syncConfigFromServer(true);

    const handleUserActivity = () => {
      if (isExempt || warningOpenRef.current || config.idleTimeoutMinutes <= 0) return;
      recordExpertActivity(false);
      maybeSendHeartbeat(false, false);
    };

    const activityEvents: (keyof WindowEventMap)[] = [
      "pointerdown",
      "keydown",
      "mousemove",
      "wheel",
      "touchstart",
      "scroll",
    ];

    for (const eventName of activityEvents) {
      window.addEventListener(eventName, handleUserActivity, { passive: true });
    }

    const handleVisibilityOrFocus = () => {
      if (!document.hidden) {
        syncConfigFromServer(false);
        evaluateIdleState();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);

    const handleStorage = (event: StorageEvent) => {
      if (event.key === EXPERT_LAST_ACTIVITY_KEY && event.newValue) {
        if (warningOpenRef.current) {
          evaluateIdleState();
        }
      } else if (event.key === EXPERT_IDLE_CONFIG_KEY) {
        syncConfigFromCache();
      } else if (event.key === "jatayu_expert_token" && !event.newValue) {
        triggerExpertSessionLogout("manual");
      }
    };
    window.addEventListener("storage", handleStorage);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(EXPERT_SESSION_CHANNEL);
        channel.onmessage = (event: MessageEvent<ExpertSessionBroadcastMessage>) => {
          const msg = event.data;
          if (!msg) return;
          if (msg.type === "LOGOUT") {
            triggerExpertSessionLogout(msg.reason);
          } else if (msg.type === "CONFIG_UPDATED") {
            applyIdleConfig(msg.config);
          } else if (msg.type === "EXTENDED" || msg.type === "ACTIVITY") {
            evaluateIdleState();
          }
        };
      } catch {
        channel = null;
      }
    }

    const intervalId = window.setInterval(evaluateIdleState, 1000);
    const configPollId = window.setInterval(() => {
      if (!isExempt) {
        syncConfigFromServer(false);
      }
    }, SERVER_CONFIG_SYNC_INTERVAL_MS);

    return () => {
      for (const eventName of activityEvents) {
        window.removeEventListener(eventName, handleUserActivity);
      }
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      window.removeEventListener("storage", handleStorage);
      if (channel) channel.close();
      window.clearInterval(intervalId);
      window.clearInterval(configPollId);
    };
  }, [
    applyIdleConfig,
    config.idleTimeoutMinutes,
    evaluateIdleState,
    isExempt,
    isPortal,
    maybeSendHeartbeat,
    syncConfigFromCache,
    syncConfigFromServer,
  ]);

  const staySignedIn = useCallback(async () => {
    if (extendingRef.current) return;
    extendingRef.current = true;
    setIsExtending(true);

    // Optimistically reset local activity and dismiss the popup immediately
    const extendedAt = recordExpertActivity(true);
    broadcastExpertSessionMessage({ type: "EXTENDED", at: extendedAt });
    lastServerHeartbeatRef.current = extendedAt;
    setWarningOpen(false);

    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = controller
      ? window.setTimeout(() => controller.abort(), HEARTBEAT_TIMEOUT_MS)
      : null;

    try {
      const res = await expertHeartbeat({
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (res?.idleConfig) {
        setCachedExpertIdleConfig(res.idleConfig);
        applyIdleConfig(res.idleConfig);
      }
    } catch (error) {
      console.warn("[Expert Idle] Heartbeat extension warning:", error);
    } finally {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      extendingRef.current = false;
      setIsExtending(false);
    }
  }, [applyIdleConfig]);

  const logoutNow = useCallback(() => {
    setWarningOpen(false);
    void expertLogout().finally(() => {
      triggerExpertSessionLogout("manual");
    });
  }, []);

  return {
    idleTimeoutMinutes: config.idleTimeoutMinutes,
    warningOpen: !isPortal || isExempt ? false : warningOpen,
    remainingSeconds,
    isExtending,
    staySignedIn,
    logoutNow,
  };
}

