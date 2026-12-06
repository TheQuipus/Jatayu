import { getDatabaseSetting } from '../utils/settingsHelper.js';

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function percentNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 100 ? parsed : fallback;
}

export const DEFAULT_BOOKING_CANCELLATION_CONFIG = {
  freeWindowHours: 24,
  freeRefundPercent: 100,
  lateRefundPercent: 50,
};

export async function getBookingCancellationConfig() {
  const [rawFreeWindowHours, rawFreeRefundPercent, rawLateRefundPercent] = await Promise.all([
    getDatabaseSetting('BOOKING_CANCELLATION_FREE_WINDOW_HOURS', String(DEFAULT_BOOKING_CANCELLATION_CONFIG.freeWindowHours)),
    getDatabaseSetting('BOOKING_CANCELLATION_FREE_REFUND_PERCENT', String(DEFAULT_BOOKING_CANCELLATION_CONFIG.freeRefundPercent)),
    getDatabaseSetting('BOOKING_CANCELLATION_LATE_REFUND_PERCENT', String(DEFAULT_BOOKING_CANCELLATION_CONFIG.lateRefundPercent)),
  ]);

  return {
    freeWindowHours: positiveNumber(rawFreeWindowHours, DEFAULT_BOOKING_CANCELLATION_CONFIG.freeWindowHours),
    freeRefundPercent: percentNumber(rawFreeRefundPercent, DEFAULT_BOOKING_CANCELLATION_CONFIG.freeRefundPercent),
    lateRefundPercent: percentNumber(rawLateRefundPercent, DEFAULT_BOOKING_CANCELLATION_CONFIG.lateRefundPercent),
  };
}
