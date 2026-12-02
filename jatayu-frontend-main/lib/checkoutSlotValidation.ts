import { parseSlotDateOffset } from "@/lib/booking";
import type { ExpertAvailability } from "@/lib/experts";
import { BookingApiError, buildScheduledStartAt } from "@/lib/seekerBookingApi";

export type SlotExpiryReason = "past_start_time" | "lead_time_not_met";

export type SlotExpiryEvaluation =
  | { expired: false; reason: null }
  | { expired: true; reason: SlotExpiryReason; minimumLeadTimeMinutes?: number };

export type ClassifiedSlotExpiryError =
  | { isExpiredSlotError: false }
  | {
      isExpiredSlotError: true;
      reason: SlotExpiryReason;
      minimumLeadTimeMinutes?: number;
    };

/**
 * Resolves the exact UTC ISO start timestamp for a slot at selection time so
 * crossing midnight between Step 3 and Step 4 cannot shift `date-0`/`date-1`.
 */
export function resolveSlotStartAtIso(
  dateId: string,
  slotTime: string,
  timezone = "Asia/Kolkata",
  referenceNowMs = Date.now(),
): string {
  const baseDate = new Date(referenceNowMs);
  baseDate.setHours(0, 0, 0, 0);
  baseDate.setDate(baseDate.getDate() + parseSlotDateOffset(dateId));
  return buildScheduledStartAt(baseDate, slotTime, timezone);
}

/**
 * Evaluates whether a selected slot start instant has already passed or
 * crossed into the expert's minimum notice (lead-time) window.
 */
export function evaluateSlotExpiry(params: {
  scheduledStartAtIso: string;
  minimumLeadTimeMinutes?: number;
  nowMs?: number;
}): SlotExpiryEvaluation {
  const startMs = Date.parse(params.scheduledStartAtIso);
  if (!Number.isFinite(startMs)) {
    return { expired: false, reason: null };
  }
  const nowMs = params.nowMs ?? Date.now();
  if (startMs <= nowMs) {
    return {
      expired: true,
      reason: "past_start_time",
      minimumLeadTimeMinutes: params.minimumLeadTimeMinutes,
    };
  }
  const leadMinutes =
    typeof params.minimumLeadTimeMinutes === "number" &&
    Number.isFinite(params.minimumLeadTimeMinutes) &&
    params.minimumLeadTimeMinutes > 0
      ? params.minimumLeadTimeMinutes
      : 0;
  if (leadMinutes > 0 && startMs < nowMs + leadMinutes * 60 * 1000) {
    return {
      expired: true,
      reason: "lead_time_not_met",
      minimumLeadTimeMinutes: leadMinutes,
    };
  }
  return { expired: false, reason: null };
}

function asBookingApiError(error: unknown): BookingApiError | null {
  if (error instanceof BookingApiError) return error;
  if (
    error instanceof Error &&
    error.name === "BookingApiError" &&
    "status" in error
  ) {
    return error as BookingApiError;
  }
  return null;
}

/**
 * Maps backend booking errors (both dedicated codes and legacy INVALID_BOOKING_TIME)
 * to a distinct slot-expiry reason when applicable.
 */
export function classifyBookingSlotError(
  error: unknown,
  scheduledStartAtIso?: string,
  nowMs = Date.now(),
): ClassifiedSlotExpiryError {
  const apiError = asBookingApiError(error);
  if (apiError) {
    if (apiError.code === "BOOKING_TIME_PASSED") {
      return {
        isExpiredSlotError: true,
        reason: "past_start_time",
        minimumLeadTimeMinutes: apiError.minimumLeadTimeMinutes,
      };
    }
    if (apiError.code === "BOOKING_LEAD_TIME_NOT_MET") {
      return {
        isExpiredSlotError: true,
        reason: "lead_time_not_met",
        minimumLeadTimeMinutes: apiError.minimumLeadTimeMinutes,
      };
    }
    if (apiError.code === "INVALID_BOOKING_TIME") {
      const startMs = scheduledStartAtIso ? Date.parse(scheduledStartAtIso) : Number.NaN;
      const serverNowMs = apiError.serverNow ? Date.parse(apiError.serverNow) : nowMs;
      const effectiveNow = Number.isFinite(serverNowMs) ? serverNowMs : nowMs;
      const isLeadTimeOnly =
        Number.isFinite(startMs) &&
        startMs > effectiveNow &&
        Boolean(apiError.minimumLeadTimeMinutes && apiError.minimumLeadTimeMinutes > 0);
      return {
        isExpiredSlotError: true,
        reason: isLeadTimeOnly ? "lead_time_not_met" : "past_start_time",
        minimumLeadTimeMinutes: apiError.minimumLeadTimeMinutes,
      };
    }
    return { isExpiredSlotError: false };
  }

  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("valid future iso date")) {
    const startMs = scheduledStartAtIso ? Date.parse(scheduledStartAtIso) : Number.NaN;
    return {
      isExpiredSlotError: true,
      reason: Number.isFinite(startMs) && startMs > nowMs ? "lead_time_not_met" : "past_start_time",
    };
  }
  return { isExpiredSlotError: false };
}

/**
 * Formats a minimum notice duration in minutes into clear human-readable text.
 */
export function formatNoticeWindow(minutes?: number): string {
  if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes <= 0) {
    return "";
  }
  if (minutes < 60) {
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  const hourPart = `${hours} hour${hours === 1 ? "" : "s"}`;
  if (remainingMinutes === 0) return hourPart;
  return `${hourPart} ${remainingMinutes} minute${remainingMinutes === 1 ? "" : "s"}`;
}

function parseMinutes(value: string): number | null {
  if (!value) return null;
  const ampmMatch = value.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
  if (ampmMatch) {
    let hour = Number(ampmMatch[1]);
    if (ampmMatch[3].toUpperCase() === "PM" && hour !== 12) hour += 12;
    if (ampmMatch[3].toUpperCase() === "AM" && hour === 12) hour = 0;
    return hour * 60 + Number(ampmMatch[2]);
  }
  const h24Match = value.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (h24Match) {
    return Number(h24Match[1]) * 60 + Number(h24Match[2]);
  }
  return null;
}

function formatMinutes(minutes: number): string {
  const hour24 = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const period = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 || 12;
  return `${String(hour12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${period}`;
}

/**
 * Finds the earliest upcoming day offset that has at least one selectable slot.
 */
export function findFirstAvailableDateOffset(params: {
  availabilities?: ExpertAvailability[];
  occupiedSlots?: { startAt: string; endAt: string }[];
  timezone?: string;
  slotDurationMinutes?: number;
  minimumLeadTimeMinutes?: number;
  advanceBookingWindowDays?: number;
  nowMs?: number;
}): number {
  const {
    availabilities,
    occupiedSlots = [],
    timezone = "Asia/Kolkata",
    slotDurationMinutes = 30,
    minimumLeadTimeMinutes = 0,
    advanceBookingWindowDays = 28,
    nowMs = Date.now(),
  } = params;

  const validRules = (availabilities || []).filter(
    (rule) => rule.days && rule.days.length > 0 && Boolean(rule.fromTime) && Boolean(rule.toTime),
  );
  if (validRules.length === 0) return 0;

  const occupied = occupiedSlots.flatMap((slot) => {
    const startMs = Date.parse(slot.startAt);
    const endMs = Date.parse(slot.endAt);
    return Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
      ? [{ startMs, endMs }]
      : [];
  });

  const maxDays = Math.max(1, Math.min(365, advanceBookingWindowDays));
  const bufferAdvance = nowMs + Math.max(0, minimumLeadTimeMinutes) * 60 * 1000;
  const duration = slotDurationMinutes || 30;
  const today = new Date(nowMs);
  today.setHours(0, 0, 0, 0);

  for (let offset = 0; offset < maxDays; offset += 1) {
    const date = new Date(today);
    date.setDate(today.getDate() + offset);
    const dayName = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][date.getDay()];
    const matchingRules = validRules.filter((rule) =>
      rule.days.some((day) => {
        const clean = day.trim().toLowerCase();
        return clean.startsWith(dayName.toLowerCase()) || dayName.toLowerCase().startsWith(clean.slice(0, 3));
      }),
    );
    if (matchingRules.length === 0) continue;

    const hasAvailableSlot = matchingRules.some((rule) => {
      const from = parseMinutes(rule.fromTime);
      const to = parseMinutes(rule.toTime);
      if (from === null || to === null || from >= to) return false;
      for (let minute = from; minute < to; minute += duration) {
        const time = formatMinutes(minute);
        let instant = 0;
        try {
          instant = Date.parse(buildScheduledStartAt(date, time, timezone));
        } catch {
          const fallback = new Date(date);
          fallback.setHours(Math.floor(minute / 60), minute % 60, 0, 0);
          instant = fallback.getTime();
        }
        if (instant < bufferAdvance) continue;
        const slotEnd = instant + duration * 60 * 1000;
        const overlaps = occupied.some(({ startMs, endMs }) => instant < endMs && slotEnd > startMs);
        if (!overlaps) return true;
      }
      return false;
    });

    if (hasAvailableSlot) return offset;
  }

  return 0;
}
