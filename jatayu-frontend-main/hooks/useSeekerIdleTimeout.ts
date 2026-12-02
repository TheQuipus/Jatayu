"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { getSeekerToken, seekerHeartbeat, seekerLogout } from "@/lib/api";
import {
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
  triggerSeekerSessionLogout,
  type SeekerIdleConfig,
  type SeekerSessionBroadcastMessage,
} from "@/lib/seekerIdleSession";

const SERVER_HEARTBEAT_INTERVAL_MS = 60_000;
const EXEMPT_LEASE_REFRESH_INTERVAL_MS = 20_000;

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
  const wasExemptRef = useRef(isExempt);

  useEffect(() => {
    warningOpenRef.current = warningOpen;
  }, [warningOpen]);

  const syncConfigFromCache = useCallback(() => {
    const cached = getCachedSeekerIdleConfig();
    setConfig(cached);
    if (cached.idleTimeoutMinutes <= 0) {
      setWarningOpen(false);
    }
  }, []);

  useEffect(() => {
    const onConfigEvent = (event: Event) => {
      const detail = (event as CustomEvent<SeekerIdleConfig>).detail;
      if (detail) {
        setConfig(detail);
        if (detail.idleTimeoutMinutes <= 0) {
          setWarningOpen(false);
        }
      } else {
        syncConfigFromCache();
      }
    };

    window.addEventListener(SEEKER_IDLE_CONFIG_UPDATED_EVENT, onConfigEvent);
    return () => {
      window.removeEventListener(SEEKER_IDLE_CONFIG_UPDATED_EVENT, onConfigEvent);
    };
  }, [syncConfigFromCache]);

  const maybeSendHeartbeat = useCallback((force = false) => {
    if (!getSeekerToken()) return;
    const now = Date.now();
    if (!force && now - lastServerHeartbeatRef.current < SERVER_HEARTBEAT_INTERVAL_MS) {
      return;
    }
    lastServerHeartbeatRef.current = now;
    void seekerHeartbeat()
      .then((res) => {
        if (res?.idleConfig) {
          setConfig(res.idleConfig);
        }
      })
      .catch(() => {
        // 401 is handled globally by handleSeekerApiUnauthorized
      });
  }, []);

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
            setConfig(msg.config);
            if (msg.config.idleTimeoutMinutes <= 0) setWarningOpen(false);
          } else if (msg.type === "EXTENDED" || msg.type === "ACTIVITY") {
            evaluateIdleState();
          }
        };
      } catch {
        channel = null;
      }
    }

    const intervalId = window.setInterval(evaluateIdleState, 1000);

    return () => {
      for (const eventName of activityEvents) {
        window.removeEventListener(eventName, handleUserActivity);
      }
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      window.removeEventListener("storage", handleStorage);
      if (channel) channel.close();
      window.clearInterval(intervalId);
    };
  }, [config.idleTimeoutMinutes, evaluateIdleState, isExempt, maybeSendHeartbeat, syncConfigFromCache]);

  const staySignedIn = useCallback(async () => {
    if (extendingRef.current) return;
    extendingRef.current = true;
    setIsExtending(true);
    try {
      const res = await seekerHeartbeat();
      recordSeekerActivity(true);
      lastServerHeartbeatRef.current = Date.now();
      if (res?.idleConfig) {
        setConfig(res.idleConfig);
      }
      setWarningOpen(false);
    } catch {
      // 401 is handled by handleSeekerApiUnauthorized -> logout redirect
    } finally {
      extendingRef.current = false;
      setIsExtending(false);
    }
  }, []);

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

