"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  getSeekerPublicConfig,
  getSeekerToken,
  seekerHeartbeat,
  seekerLogout,
} from "@/lib/api";
import {
  broadcastSeekerSessionMessage,
  getCachedSeekerIdleConfig,
  getEffectiveSeekerWarningSeconds,
  getLastSeekerActivityAt,
  getSeekerTabId,
  hasActiveSeekerExemptLease,
  isSeekerIdleExemptPath,
  recordSeekerActivity,
  refreshSeekerExemptLease,
  releaseSeekerExemptLease,
  SEEKER_IDLE_CONFIG_KEY,
  SEEKER_IDLE_CONFIG_UPDATED_EVENT,
  SEEKER_LAST_ACTIVITY_KEY,
  SEEKER_SESSION_CHANNEL,
  setCachedSeekerIdleConfig,
  triggerSeekerSessionLogout,
  type SeekerIdleConfig,
  type SeekerSessionBroadcastMessage,
} from "@/lib/seekerIdleSession";

const SERVER_HEARTBEAT_INTERVAL_MS = 60_000;
const EXEMPT_LEASE_REFRESH_INTERVAL_MS = 20_000;
const SERVER_CONFIG_SYNC_INTERVAL_MS = 25_000;
const SERVER_CONFIG_MIN_GAP_MS = 10_000;
const HEARTBEAT_TIMEOUT_MS = 5_000;

export function useSeekerIdleTimeout() {
  const pathname = usePathname();
  const isExempt = isSeekerIdleExemptPath(pathname);

  const [config, setConfig] = useState<SeekerIdleConfig>(() => getCachedSeekerIdleConfig());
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

  const applyIdleConfig = useCallback((next: SeekerIdleConfig) => {
    setConfig(next);
    if (next.idleTimeoutMinutes <= 0) {
      setWarningOpen(false);
    }
  }, []);

  const syncConfigFromCache = useCallback(() => {
    const cached = getCachedSeekerIdleConfig();
    applyIdleConfig(cached);
  }, [applyIdleConfig]);

  const syncConfigFromServer = useCallback(
    (force = false) => {
      if (typeof window === "undefined" || !getSeekerToken()) return;
      const now = Date.now();
      if (!force && now - lastConfigSyncRef.current < SERVER_CONFIG_MIN_GAP_MS) {
        return;
      }
      lastConfigSyncRef.current = now;
      void getSeekerPublicConfig()
        .then((res) => {
          const remote = res?.seekerIdleConfig;
          if (remote && typeof remote.idleTimeoutMinutes === "number") {
            setCachedSeekerIdleConfig(remote);
            applyIdleConfig(remote);
          }
        })
        .catch(() => {
          // Ignore transient config sync errors
        });
    },
    [applyIdleConfig],
  );

  useEffect(() => {
    const onConfigEvent = (event: Event) => {
      const detail = (event as CustomEvent<SeekerIdleConfig>).detail;
      if (detail) {
        applyIdleConfig(detail);
      } else {
        syncConfigFromCache();
      }
    };

    window.addEventListener(SEEKER_IDLE_CONFIG_UPDATED_EVENT, onConfigEvent);
    return () => {
      window.removeEventListener(SEEKER_IDLE_CONFIG_UPDATED_EVENT, onConfigEvent);
    };
  }, [applyIdleConfig, syncConfigFromCache]);

  const maybeSendHeartbeat = useCallback(
    (force = false) => {
      if (!getSeekerToken()) return;
      const now = Date.now();
      if (!force && now - lastServerHeartbeatRef.current < SERVER_HEARTBEAT_INTERVAL_MS) {
        return;
      }
      lastServerHeartbeatRef.current = now;
      void seekerHeartbeat()
        .then((res) => {
          if (res?.idleConfig) {
            setCachedSeekerIdleConfig(res.idleConfig);
            applyIdleConfig(res.idleConfig);
          }
        })
        .catch(() => {
          // 401 is handled globally by handleSeekerApiUnauthorized
        });
    },
    [applyIdleConfig],
  );

  // Manage exempt lease + fresh timer reset when returning from an exempt route
  useEffect(() => {
    if (typeof window === "undefined") return;
    const tabId = getSeekerTabId();

    if (isExempt) {
      wasExemptRef.current = true;
      setWarningOpen(false);
      refreshSeekerExemptLease(tabId);
      recordSeekerActivity(false);

      const leaseTimer = window.setInterval(() => {
        refreshSeekerExemptLease(tabId);
        recordSeekerActivity(false);
      }, EXEMPT_LEASE_REFRESH_INTERVAL_MS);

      const handlePageHide = () => {
        releaseSeekerExemptLease(tabId);
      };
      window.addEventListener("pagehide", handlePageHide);

      return () => {
        window.clearInterval(leaseTimer);
        window.removeEventListener("pagehide", handlePageHide);
        releaseSeekerExemptLease(tabId);
      };
    }

    releaseSeekerExemptLease(tabId);
    if (wasExemptRef.current) {
      wasExemptRef.current = false;
      recordSeekerActivity(true);
      maybeSendHeartbeat(true);
    }
  }, [isExempt, maybeSendHeartbeat]);

  const evaluateIdleState = useCallback(() => {
    if (!getSeekerToken()) return;
    if (isExempt || config.idleTimeoutMinutes <= 0) {
      if (warningOpenRef.current) setWarningOpen(false);
      return;
    }
    if (extendingRef.current) return;

    if (hasActiveSeekerExemptLease()) {
      if (warningOpenRef.current) setWarningOpen(false);
      return;
    }

    const timeoutMs = config.idleTimeoutMinutes * 60_000;
    const effectiveWarnSec = getEffectiveSeekerWarningSeconds(
      config.idleTimeoutMinutes,
      config.idleWarningSeconds,
    );
    const warningMs = effectiveWarnSec * 1000;

    const lastActivityAt = getLastSeekerActivityAt();
    const elapsedMs = Date.now() - lastActivityAt;
    const remainingMs = timeoutMs - elapsedMs;

    if (remainingMs <= 0) {
      setWarningOpen(false);
      void seekerLogout();
      triggerSeekerSessionLogout("idle_timeout");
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
  }, [config.idleTimeoutMinutes, config.idleWarningSeconds, isExempt]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    getLastSeekerActivityAt();
    evaluateIdleState();
    syncConfigFromServer(true);

    const handleUserActivity = () => {
      if (isExempt || warningOpenRef.current || config.idleTimeoutMinutes <= 0) return;
      recordSeekerActivity(false);
      maybeSendHeartbeat(false);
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
      if (event.key === SEEKER_LAST_ACTIVITY_KEY && event.newValue) {
        if (warningOpenRef.current) {
          evaluateIdleState();
        }
      } else if (event.key === SEEKER_IDLE_CONFIG_KEY) {
        syncConfigFromCache();
      } else if (event.key === "jatayu_seeker_token" && !event.newValue) {
        triggerSeekerSessionLogout("manual");
      }
    };
    window.addEventListener("storage", handleStorage);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(SEEKER_SESSION_CHANNEL);
        channel.onmessage = (event: MessageEvent<SeekerSessionBroadcastMessage>) => {
          const msg = event.data;
          if (!msg) return;
          if (msg.type === "LOGOUT") {
            triggerSeekerSessionLogout(msg.reason);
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
    maybeSendHeartbeat,
    syncConfigFromCache,
    syncConfigFromServer,
  ]);

  const staySignedIn = useCallback(async () => {
    if (extendingRef.current) return;
    extendingRef.current = true;
    setIsExtending(true);

    // Optimistically reset local activity and dismiss the popup immediately
    const extendedAt = recordSeekerActivity(true);
    broadcastSeekerSessionMessage({ type: "EXTENDED", at: extendedAt });
    lastServerHeartbeatRef.current = extendedAt;
    setWarningOpen(false);

    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = controller
      ? window.setTimeout(() => controller.abort(), HEARTBEAT_TIMEOUT_MS)
      : null;

    try {
      const res = await seekerHeartbeat(
        controller ? { signal: controller.signal } : undefined,
      );
      if (res?.idleConfig) {
        setCachedSeekerIdleConfig(res.idleConfig);
        applyIdleConfig(res.idleConfig);
      }
    } catch (error) {
      // 401 is handled globally by handleSeekerApiUnauthorized -> redirect to /login.
      // Transient 5xx/network errors must not trap the user inside an unresponsive modal.
      console.warn("[Seeker Idle] Heartbeat extension warning:", error);
    } finally {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      extendingRef.current = false;
      setIsExtending(false);
    }
  }, [applyIdleConfig]);

  const logoutNow = useCallback(() => {
    setWarningOpen(false);
    void seekerLogout().finally(() => {
      triggerSeekerSessionLogout("manual");
    });
  }, []);

  return {
    idleTimeoutMinutes: config.idleTimeoutMinutes,
    warningOpen: isExempt ? false : warningOpen,
    remainingSeconds,
    isExtending,
    staySignedIn,
    logoutNow,
  };
}
