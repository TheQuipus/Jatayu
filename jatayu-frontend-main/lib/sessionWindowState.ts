export type SessionWindowInput = {
  status?: string | null;
  sessionAccess?: {
    opensAt?: string | null;
    closesAt?: string | null;
    joinBeforeMinutes?: number | null;
  } | null;
  scheduledStartAt?: string | null;
  scheduledAt?: string | null;
  scheduledEndAt?: string | null;
  scheduledDate?: string | null;
  scheduledTime?: string | null;
  durationMinutes?: number | null;
  duration?: number | string | null;
};

function parseDurationMinutes(
  durationMinutes?: number | null,
  duration?: number | string | null,
): number | null {
  if (typeof durationMinutes === "number" && durationMinutes > 0) {
    return durationMinutes;
  }
  if (typeof duration === "number" && duration > 0) {
    return duration;
  }
  if (typeof duration === "string") {
    const minMatch = duration.match(/(\d+)\s*min/i);
    if (minMatch) {
      const parsed = Number.parseInt(minMatch[1], 10);
      if (parsed > 0) return parsed;
    }
    const plainMatch = duration.trim().match(/^(\d+)$/);
    if (plainMatch) {
      const parsed = Number.parseInt(plainMatch[1], 10);
      if (parsed > 0) return parsed;
    }
  }
  return null;
}

function parseScheduledStartMs(input: SessionWindowInput): number | null {
  const rawStart = input.scheduledStartAt || input.scheduledAt;
  if (rawStart) {
    const parsed = new Date(rawStart).getTime();
    if (!Number.isNaN(parsed)) return parsed;
  }
  if (input.scheduledDate && input.scheduledTime) {
    const combined = Date.parse(`${input.scheduledDate} ${input.scheduledTime}`);
    if (!Number.isNaN(combined)) return combined;
  }
  if (input.scheduledDate) {
    const parsedDate = Date.parse(input.scheduledDate);
    if (!Number.isNaN(parsedDate)) return parsedDate;
  }
  return null;
}

export function getSessionClosesAtMs(input: SessionWindowInput): number | null {
  const rawClose = input.sessionAccess?.closesAt || input.scheduledEndAt;
  if (rawClose) {
    const parsed = new Date(rawClose).getTime();
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }
  const startMs = parseScheduledStartMs(input);
  const mins = parseDurationMinutes(input.durationMinutes, input.duration);
  if (startMs !== null && mins !== null) {
    return startMs + mins * 60 * 1000;
  }
  return null;
}

export function isSessionWindowExpired(
  input: SessionWindowInput,
  nowMs: number = Date.now(),
): boolean {
  const closesAtMs = getSessionClosesAtMs(input);
  return closesAtMs !== null && nowMs >= closesAtMs;
}

export function isBookingCancellable(
  input: SessionWindowInput,
  nowMs: number = Date.now(),
): boolean {
  const normalizedStatus = String(input.status || "").toLowerCase();
  if (
    normalizedStatus !== "pending"
    && normalizedStatus !== "awaiting_expert"
    && normalizedStatus !== "confirmed"
  ) {
    return false;
  }

  const startMs = parseScheduledStartMs(input);
  if (startMs === null || nowMs >= startMs) {
    return false;
  }

  if (normalizedStatus === "confirmed") {
    const rawOpensAt = input.sessionAccess?.opensAt;
    const parsedOpensAt = rawOpensAt ? new Date(rawOpensAt).getTime() : Number.NaN;
    const joinBeforeMinutes = typeof input.sessionAccess?.joinBeforeMinutes === "number"
      && input.sessionAccess.joinBeforeMinutes > 0
      ? input.sessionAccess.joinBeforeMinutes
      : 15;
    const opensAtMs = Number.isNaN(parsedOpensAt)
      ? startMs - joinBeforeMinutes * 60 * 1000
      : parsedOpensAt;

    if (nowMs >= opensAtMs) {
      return false;
    }
  }

  return true;
}
