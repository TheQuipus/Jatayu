import { getDatabaseSetting } from '../utils/settingsHelper.js';

function boundedNumber(value, fallback, { min = -Infinity, max = Infinity } = {}) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

function booleanSetting(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return fallback;
}

export const DEFAULT_BOOKING_CANCELLATION_CONFIG = {
  freeWindowHours: 24,
  freeRefundPercent: 100,
  lateRefundPercent: 50,
  seeker: {
    freeWindowHours: 24,
    freeRefundPercent: 100,
    lateRefundPercent: 50,
  },
  expert: {
    minNoticeHours: 24,
    allowInsideJoinWindow: false,
    seekerRefundPercent: 100,
    penaltyEnabled: true,
  },
};

export async function getBookingCancellationConfig() {
  const [
    rawFreeWindowHours,
    rawFreeRefundPercent,
    rawLateRefundPercent,
    rawExpertMinNoticeHours,
    rawExpertAllowInsideJoinWindow,
    rawExpertSeekerRefundPercent,
    rawExpertPenaltyEnabled,
  ] = await Promise.all([
    getDatabaseSetting('BOOKING_CANCELLATION_FREE_WINDOW_HOURS', String(DEFAULT_BOOKING_CANCELLATION_CONFIG.seeker.freeWindowHours)),
    getDatabaseSetting('BOOKING_CANCELLATION_FREE_REFUND_PERCENT', String(DEFAULT_BOOKING_CANCELLATION_CONFIG.seeker.freeRefundPercent)),
    getDatabaseSetting('BOOKING_CANCELLATION_LATE_REFUND_PERCENT', String(DEFAULT_BOOKING_CANCELLATION_CONFIG.seeker.lateRefundPercent)),
    getDatabaseSetting('EXPERT_CANCELLATION_MIN_NOTICE_HOURS', String(DEFAULT_BOOKING_CANCELLATION_CONFIG.expert.minNoticeHours)),
    getDatabaseSetting('EXPERT_CANCELLATION_ALLOW_INSIDE_JOIN_WINDOW', String(DEFAULT_BOOKING_CANCELLATION_CONFIG.expert.allowInsideJoinWindow)),
    getDatabaseSetting('EXPERT_CANCELLATION_SEEKER_REFUND_PERCENT', String(DEFAULT_BOOKING_CANCELLATION_CONFIG.expert.seekerRefundPercent)),
    getDatabaseSetting('EXPERT_CANCELLATION_PENALTY_ENABLED', String(DEFAULT_BOOKING_CANCELLATION_CONFIG.expert.penaltyEnabled)),
  ]);

  const freeWindowHours = boundedNumber(
    rawFreeWindowHours,
    DEFAULT_BOOKING_CANCELLATION_CONFIG.seeker.freeWindowHours,
    { min: 1, max: 720 },
  );
  const freeRefundPercent = boundedNumber(
    rawFreeRefundPercent,
    DEFAULT_BOOKING_CANCELLATION_CONFIG.seeker.freeRefundPercent,
    { min: 0, max: 100 },
  );
  const lateRefundPercent = boundedNumber(
    rawLateRefundPercent,
    DEFAULT_BOOKING_CANCELLATION_CONFIG.seeker.lateRefundPercent,
    { min: 0, max: 100 },
  );
  const minNoticeHours = boundedNumber(
    rawExpertMinNoticeHours,
    DEFAULT_BOOKING_CANCELLATION_CONFIG.expert.minNoticeHours,
    { min: 0, max: 720 },
  );
  const allowInsideJoinWindow = booleanSetting(
    rawExpertAllowInsideJoinWindow,
    DEFAULT_BOOKING_CANCELLATION_CONFIG.expert.allowInsideJoinWindow,
  );
  const seekerRefundPercent = boundedNumber(
    rawExpertSeekerRefundPercent,
    DEFAULT_BOOKING_CANCELLATION_CONFIG.expert.seekerRefundPercent,
    { min: 0, max: 100 },
  );
  const penaltyEnabled = booleanSetting(
    rawExpertPenaltyEnabled,
    DEFAULT_BOOKING_CANCELLATION_CONFIG.expert.penaltyEnabled,
  );

  return {
    freeWindowHours,
    freeRefundPercent,
    lateRefundPercent,
    seeker: {
      freeWindowHours,
      freeRefundPercent,
      lateRefundPercent,
    },
    expert: {
      minNoticeHours,
      allowInsideJoinWindow,
      seekerRefundPercent,
      penaltyEnabled,
    },
  };
}
