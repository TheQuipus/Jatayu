"use client";

import { useCallback, useEffect, useRef, useState, type FocusEventHandler, type RefObject } from "react";

const COLLAPSE_DELAY_MS = 220;
const DESKTOP_FINE_POINTER_MQ = "(min-width: 1024px) and (hover: hover) and (pointer: fine)";

interface UseAutoHideSidebarOptions {
  sidebarRef: RefObject<HTMLElement | null>;
  disabled?: boolean;
}

export interface UseHoverExpandSidebarReturn {
  /** True on desktop devices with fine-pointer hover capability. */
  isHoverRailEnabled: boolean;
  /** True when the hover rail is currently expanded. */
  isRailExpanded: boolean;
  /** Single-source toggle for the manual collapse/expand button. */
  toggleManual: () => void;
  sidebarHandlers: {
    onPointerEnter: () => void;
    onPointerLeave: () => void;
    onFocusCapture: FocusEventHandler<HTMLElement>;
    onBlurCapture: FocusEventHandler<HTMLElement>;
  };
}

/**
 * Manages a persistent collapsed desktop navigation rail that expands on hover
 * or keyboard focus and collapses back to the icon rail when the cursor leaves.
 */
export function useAutoHideSidebar({
  sidebarRef,
  disabled = false,
}: UseAutoHideSidebarOptions): UseHoverExpandSidebarReturn {
  const [isHoverRailEnabled, setIsHoverRailEnabled] = useState(false);
  const [isRailExpanded, setIsRailExpanded] = useState(false);

  const collapseTimerRef = useRef<number | null>(null);
  const pointerInsideRef = useRef(false);
  const focusInsideRef = useRef(false);
  const suppressHoverUntilLeaveRef = useRef(false);

  const clearCollapseTimer = useCallback(() => {
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
  }, []);

  const scheduleCollapse = useCallback(() => {
    clearCollapseTimer();
    if (!isHoverRailEnabled || disabled) return;
    if (pointerInsideRef.current || focusInsideRef.current) return;

    collapseTimerRef.current = window.setTimeout(() => {
      if (!pointerInsideRef.current && !focusInsideRef.current) {
        setIsRailExpanded(false);
      }
      collapseTimerRef.current = null;
    }, COLLAPSE_DELAY_MS);
  }, [clearCollapseTimer, disabled, isHoverRailEnabled]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia(DESKTOP_FINE_POINTER_MQ);

    const syncCapability = () => {
      const enabled = mq.matches && !disabled;
      setIsHoverRailEnabled(enabled);
      if (!enabled) {
        clearCollapseTimer();
        setIsRailExpanded(false);
        suppressHoverUntilLeaveRef.current = false;
      }
    };

    syncCapability();
    mq.addEventListener("change", syncCapability);
    return () => {
      mq.removeEventListener("change", syncCapability);
      clearCollapseTimer();
    };
  }, [clearCollapseTimer, disabled]);

  const onPointerEnter = useCallback(() => {
    pointerInsideRef.current = true;
    clearCollapseTimer();
    if (!isHoverRailEnabled || disabled || suppressHoverUntilLeaveRef.current) return;
    setIsRailExpanded(true);
  }, [clearCollapseTimer, disabled, isHoverRailEnabled]);

  const onPointerLeave = useCallback(() => {
    pointerInsideRef.current = false;
    suppressHoverUntilLeaveRef.current = false;
    scheduleCollapse();
  }, [scheduleCollapse]);

  const onFocusCapture: FocusEventHandler<HTMLElement> = useCallback(() => {
    focusInsideRef.current = true;
    clearCollapseTimer();
    if (!isHoverRailEnabled || disabled) return;
    setIsRailExpanded(true);
  }, [clearCollapseTimer, disabled, isHoverRailEnabled]);

  const onBlurCapture: FocusEventHandler<HTMLElement> = useCallback(() => {
    requestAnimationFrame(() => {
      const stillFocused = Boolean(
        sidebarRef.current && sidebarRef.current.contains(document.activeElement),
      );
      focusInsideRef.current = stillFocused;
      if (!stillFocused && !pointerInsideRef.current) {
        scheduleCollapse();
      }
    });
  }, [scheduleCollapse, sidebarRef]);

  const toggleManual = useCallback(() => {
    clearCollapseTimer();
    setIsRailExpanded((prev) => {
      const next = !prev;
      // Prevent immediate hover re-expansion while cursor remains over the collapse button
      suppressHoverUntilLeaveRef.current = !next && pointerInsideRef.current;
      return next;
    });
  }, [clearCollapseTimer]);

  return {
    isHoverRailEnabled,
    isRailExpanded: isHoverRailEnabled && !disabled && isRailExpanded,
    toggleManual,
    sidebarHandlers: {
      onPointerEnter,
      onPointerLeave,
      onFocusCapture,
      onBlurCapture,
    },
  };
}
