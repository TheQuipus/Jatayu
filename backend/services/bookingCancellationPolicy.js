import { DEFAULT_BOOKING_CANCELLATION_CONFIG } from '../config/bookingCancellation.js';

export function formatBookingSessionActiveMessage(joinBeforeMinutes = 15) {
  const mins = Number.isFinite(Number(joinBeforeMinutes)) && Number(joinBeforeMinutes) > 0
    ? Number(joinBeforeMinutes)
    : 15;
  return `The live session join window is now open (within ${mins} minutes of start time), so self-service cancellation is locked. You can join the session now or contact support if an urgent issue came up.`;
}

export const BOOKING_ALREADY_STARTED_MESSAGE =
  'This session has already started and can no longer be cancelled. Please contact support if you need assistance.';

export const BOOKING_USE_DECLINE_FLOW_MESSAGE =
  'Pending booking requests must be declined using the Decline Request action instead of cancelling a confirmed session.';

export const SEEKER_CANCEL_REASON_CODES = new Set([
  'schedule_conflict',
  'found_alternative',
  'booked_by_mistake',
  'expert_unresponsive',
  'other',
]);

export const EXPERT_CANCEL_REASON_CODES = new Set([
  'scheduling_conflict',
  'emergency_unavailability',
  'technical_issue',
  'outside_expertise',
  'other',
]);

export const ADMIN_CANCEL_REASON_CODES = new Set([
  'expert_suspended',
  'fraudulent_booking',
  'operational_issue',
  'support_request',
  'other',
]);

export const CANCELLATION_REASON_LABELS = {
  schedule_conflict: 'Schedule changed / conflict',
  found_alternative: 'No longer need the session',
  booked_by_mistake: 'Wrong date or Session type',
  expert_unresponsive: 'Expert has not responded yet',
  scheduling_conflict: 'Scheduling conflict',
  emergency_unavailability: 'Emergency / personal unavailability',
  technical_issue: 'Technical or connectivity issue',
  outside_expertise: 'Outside my area of expertise',
  expert_suspended: 'Cancels due to expert suspension',
  fraudulent_booking: 'Cancels fraudulent booking',
  operational_issue: 'Platform or operational issue',
  support_request: 'Cancelled via support request',
  other: 'Other',
};

function resolvePolicyConfig(config = {}) {
  const defaultSeeker = DEFAULT_BOOKING_CANCELLATION_CONFIG.seeker;
  const defaultExpert = DEFAULT_BOOKING_CANCELLATION_CONFIG.expert;
  const seekerSource = config?.seeker || config || {};
  const expertSource = config?.expert || {};

  return {
    seeker: {
      freeWindowHours: Number.isFinite(Number(seekerSource.freeWindowHours))
        ? Number(seekerSource.freeWindowHours)
        : defaultSeeker.freeWindowHours,
      freeRefundPercent: Number.isFinite(Number(seekerSource.freeRefundPercent))
        ? Number(seekerSource.freeRefundPercent)
        : defaultSeeker.freeRefundPercent,
      lateRefundPercent: Number.isFinite(Number(seekerSource.lateRefundPercent))
        ? Number(seekerSource.lateRefundPercent)
        : defaultSeeker.lateRefundPercent,
    },
    expert: {
      minNoticeHours: Number.isFinite(Number(expertSource.minNoticeHours))
        ? Number(expertSource.minNoticeHours)
        : defaultExpert.minNoticeHours,
      allowInsideJoinWindow: typeof expertSource.allowInsideJoinWindow === 'boolean'
        ? expertSource.allowInsideJoinWindow
        : defaultExpert.allowInsideJoinWindow,
      seekerRefundPercent: Number.isFinite(Number(expertSource.seekerRefundPercent))
        ? Number(expertSource.seekerRefundPercent)
        : defaultExpert.seekerRefundPercent,
      penaltyEnabled: typeof expertSource.penaltyEnabled === 'boolean'
        ? expertSource.penaltyEnabled
        : defaultExpert.penaltyEnabled,
    },
  };
}

function computeTenderSplit(booking, refundPercentage) {
  const consultationFee = Math.max(0, Number(booking.consultationFee || 0));
  const platformFee = Math.max(0, Number(booking.platformFee || 0));
  const gst = Math.max(0, Number(booking.gst || 0));
  const totalAmount = Math.max(0, Number(booking.totalAmount ?? (consultationFee + platformFee + gst)));
  const creditsUsed = Math.max(0, Number(booking.creditsUsed || 0));
  const creditAmount = Math.max(0, Number(booking.creditAmount || 0));
  const payableAmount = Math.max(0, Number(booking.payableAmount ?? Math.max(0, totalAmount - creditAmount)));

  let refundCashPaise = 0;
  let refundCredits = 0;
  let refundCreditAmountPaise = 0;
  let deductionPaise = 0;

  if (refundPercentage >= 100) {
    refundCashPaise = payableAmount;
    refundCredits = creditsUsed;
    refundCreditAmountPaise = creditAmount;
    deductionPaise = 0;
  } else if (refundPercentage <= 0) {
    refundCashPaise = 0;
    refundCredits = 0;
    refundCreditAmountPaise = 0;
    deductionPaise = totalAmount;
  } else {
    refundCredits = Math.min(creditsUsed, Math.ceil((creditsUsed * refundPercentage) / 100));
    const unitCreditPaise = creditsUsed > 0 ? Math.round(creditAmount / creditsUsed) : 100;
    refundCreditAmountPaise = Math.min(creditAmount, refundCredits * unitCreditPaise);

    const rawCashPaise = Math.round((payableAmount * refundPercentage) / 100);
    refundCashPaise = rawCashPaise > 0 && rawCashPaise < 100 && payableAmount >= 100
      ? 100
      : Math.min(payableAmount, rawCashPaise);

    deductionPaise = Math.max(0, totalAmount - (refundCashPaise + refundCreditAmountPaise));
  }

  let refundMethod = 'none';
  if (refundCashPaise > 0 && refundCredits > 0) refundMethod = 'mixed';
  else if (refundCashPaise > 0) refundMethod = 'razorpay';
  else if (refundCredits > 0) refundMethod = 'wallet';

  let processingEstimate = 'No refund applicable.';
  if (refundMethod === 'mixed') {
    processingEstimate = 'Razorpay refunds take 5–7 business days to your original payment method; wallet credits are restored immediately.';
  } else if (refundMethod === 'razorpay') {
    processingEstimate = 'Refunds take 5–7 business days to reach your original payment method.';
  } else if (refundMethod === 'wallet') {
    processingEstimate = 'Wallet credits are restored immediately to your Jatayu Wallet.';
  }

  return {
    amounts: {
      consultationFee,
      platformFee,
      gst,
      totalAmount,
      payableAmount,
      creditsUsed,
      creditAmount,
      refundCashPaise,
      refundCredits,
      refundCreditAmountPaise,
      deductionPaise,
      currency: booking.currency || 'INR',
      unit: 'paise',
    },
    refundCashPaise,
    refundCredits,
    refundCreditAmountPaise,
    deductionPaise,
    refundMethod,
    processingEstimate,
  };
}

export function calculateCancellationPolicy({
  booking,
  now = new Date(),
  config = DEFAULT_BOOKING_CANCELLATION_CONFIG,
  agoraConfig = { joinBeforeMinutes: 15 },
  actorRole = 'seeker',
  holdSettlementForReview = false,
}) {
  const { seeker: seekerConfig, expert: expertConfig } = resolvePolicyConfig(config);
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const scheduledStartMs = new Date(booking.scheduledStartAt).getTime();
  const scheduledEndMs = new Date(booking.scheduledEndAt).getTime();
  const parsedJoinBefore = Number(agoraConfig?.joinBeforeMinutes);
  const joinBeforeMinutes = Number.isFinite(parsedJoinBefore) && parsedJoinBefore > 0 ? parsedJoinBefore : 15;
  const opensAtMs = scheduledStartMs - joinBeforeMinutes * 60_000;
  const cutoffMs = actorRole === 'admin'
    ? scheduledEndMs
    : actorRole === 'expert'
      ? (expertConfig.allowInsideJoinWindow ? scheduledStartMs : opensAtMs)
      : (booking.status === 'confirmed' ? opensAtMs : scheduledStartMs);
  const rawHoursUntilStart = Number.isFinite(scheduledStartMs)
    ? Math.max(0, Number(((scheduledStartMs - nowMs) / 3600_000).toFixed(2)))
    : 0;
  const expertMeta = actorRole === 'expert'
    ? {
      minNoticeHours: expertConfig.minNoticeHours,
      allowInsideJoinWindow: expertConfig.allowInsideJoinWindow,
      isLateCancellation: Number.isFinite(scheduledStartMs)
        ? Math.max(0, scheduledStartMs - nowMs) < expertConfig.minNoticeHours * 3600_000
        : false,
      penaltyFlagged: Boolean(
        expertConfig.penaltyEnabled
        && Number.isFinite(scheduledStartMs)
        && Math.max(0, scheduledStartMs - nowMs) < expertConfig.minNoticeHours * 3600_000,
      ),
    }
    : {};

  if (booking.status === 'cancelled') {
    return {
      eligible: false,
      ineligibleReasonCode: 'BOOKING_ALREADY_CANCELLED',
      tier: booking.cancellationTier || null,
      refundPercentage: booking.refundPercentage ?? 0,
      freeWindowHours: seekerConfig.freeWindowHours,
      hoursUntilStart: 0,
      cutoffAt: new Date(cutoffMs).toISOString(),
      ...expertMeta,
      ...computeTenderSplit(booking, 0),
    };
  }
  if (booking.status === 'completed') {
    return {
      eligible: false,
      ineligibleReasonCode: 'BOOKING_ALREADY_COMPLETED',
      tier: null,
      refundPercentage: 0,
      freeWindowHours: seekerConfig.freeWindowHours,
      hoursUntilStart: 0,
      cutoffAt: new Date(cutoffMs).toISOString(),
      ...expertMeta,
      ...computeTenderSplit(booking, 0),
    };
  }
  if (booking.status === 'declined') {
    return {
      eligible: false,
      ineligibleReasonCode: 'BOOKING_ALREADY_DECLINED',
      tier: null,
      refundPercentage: 0,
      freeWindowHours: seekerConfig.freeWindowHours,
      hoursUntilStart: 0,
      cutoffAt: new Date(cutoffMs).toISOString(),
      ...expertMeta,
      ...computeTenderSplit(booking, 0),
    };
  }
  if (actorRole === 'expert' && booking.status === 'awaiting_expert') {
    return {
      eligible: false,
      ineligibleReasonCode: 'BOOKING_USE_DECLINE_FLOW',
      ineligibleMessage: BOOKING_USE_DECLINE_FLOW_MESSAGE,
      tier: null,
      refundPercentage: 0,
      freeWindowHours: seekerConfig.freeWindowHours,
      hoursUntilStart: rawHoursUntilStart,
      cutoffAt: new Date(cutoffMs).toISOString(),
      ...expertMeta,
      ...computeTenderSplit(booking, 0),
    };
  }
  const allowedStatuses = actorRole === 'expert' ? ['confirmed'] : ['awaiting_expert', 'confirmed'];
  if (!allowedStatuses.includes(booking.status)) {
    return {
      eligible: false,
      ineligibleReasonCode: 'BOOKING_NOT_CANCELLABLE',
      tier: null,
      refundPercentage: 0,
      freeWindowHours: seekerConfig.freeWindowHours,
      hoursUntilStart: 0,
      cutoffAt: new Date(cutoffMs).toISOString(),
      ...expertMeta,
      ...computeTenderSplit(booking, 0),
    };
  }

  if (actorRole === 'admin') {
    if (Number.isFinite(scheduledEndMs) && nowMs >= scheduledEndMs) {
      return {
        eligible: false,
        ineligibleReasonCode: 'BOOKING_ALREADY_COMPLETED',
        tier: null,
        refundPercentage: 0,
        freeWindowHours: seekerConfig.freeWindowHours,
        hoursUntilStart: 0,
        cutoffAt: new Date(cutoffMs).toISOString(),
        settlementHeld: false,
        ...computeTenderSplit(booking, 0),
      };
    }
  } else if (actorRole === 'seeker' || actorRole === 'expert') {
    if (Number.isFinite(scheduledEndMs) && nowMs >= scheduledEndMs && booking.status === 'confirmed') {
      return {
        eligible: false,
        ineligibleReasonCode: 'BOOKING_ALREADY_COMPLETED',
        tier: null,
        refundPercentage: 0,
        freeWindowHours: seekerConfig.freeWindowHours,
        hoursUntilStart: 0,
        cutoffAt: new Date(opensAtMs).toISOString(),
        ...expertMeta,
        ...computeTenderSplit(booking, 0),
      };
    }

    if (nowMs >= scheduledStartMs) {
      return {
        eligible: false,
        ineligibleReasonCode: 'BOOKING_ALREADY_STARTED',
        ineligibleMessage: BOOKING_ALREADY_STARTED_MESSAGE,
        joinBeforeMinutes,
        tier: null,
        refundPercentage: 0,
        freeWindowHours: seekerConfig.freeWindowHours,
        hoursUntilStart: 0,
        cutoffAt: new Date(cutoffMs).toISOString(),
        ...expertMeta,
        ...computeTenderSplit(booking, 0),
      };
    }

    const lockJoinWindow = actorRole === 'seeker' || !expertConfig.allowInsideJoinWindow;
    if (lockJoinWindow && booking.status === 'confirmed' && nowMs >= opensAtMs) {
      return {
        eligible: false,
        ineligibleReasonCode: 'BOOKING_SESSION_ACTIVE',
        ineligibleMessage: formatBookingSessionActiveMessage(joinBeforeMinutes),
        joinBeforeMinutes,
        tier: null,
        refundPercentage: 0,
        freeWindowHours: seekerConfig.freeWindowHours,
        hoursUntilStart: rawHoursUntilStart,
        cutoffAt: new Date(opensAtMs).toISOString(),
        ...expertMeta,
        ...computeTenderSplit(booking, 0),
      };
    }
  }

  const msUntilStart = Math.max(0, scheduledStartMs - nowMs);
  const hoursUntilStart = Number((msUntilStart / 3600_000).toFixed(2));
  const freeWindowMs = seekerConfig.freeWindowHours * 3600_000;

  let tier;
  let refundPercentage;
  const settlementHeld = actorRole === 'admin' && Boolean(holdSettlementForReview);
  if (actorRole === 'admin') {
    tier = 'admin_cancelled';
    refundPercentage = settlementHeld ? 0 : seekerConfig.freeRefundPercent;
  } else if (actorRole === 'expert') {
    tier = 'provider_cancelled';
    refundPercentage = expertConfig.seekerRefundPercent;
  } else if (actorRole !== 'seeker') {
    tier = 'provider_cancelled';
    refundPercentage = seekerConfig.freeRefundPercent;
  } else if (booking.status === 'awaiting_expert' || msUntilStart > freeWindowMs) {
    tier = 'free_window';
    refundPercentage = seekerConfig.freeRefundPercent;
  } else {
    tier = 'late_window';
    refundPercentage = seekerConfig.lateRefundPercent;
  }

  const tender = computeTenderSplit(booking, refundPercentage);
  if (settlementHeld) {
    tender.refundMethod = 'held';
    tender.processingEstimate = 'Financial settlement is held for review.';
  }

  return {
    eligible: true,
    ineligibleReasonCode: null,
    ineligibleMessage: null,
    joinBeforeMinutes,
    tier,
    refundPercentage,
    settlementHeld,
    freeWindowHours: seekerConfig.freeWindowHours,
    hoursUntilStart,
    cutoffAt: new Date(cutoffMs).toISOString(),
    ...expertMeta,
    ...tender,
  };
}
