import { DEFAULT_BOOKING_CANCELLATION_CONFIG } from '../config/bookingCancellation.js';

export function formatBookingSessionActiveMessage(joinBeforeMinutes = 15) {
  const mins = Number.isFinite(Number(joinBeforeMinutes)) && Number(joinBeforeMinutes) > 0
    ? Number(joinBeforeMinutes)
    : 15;
  return `The live session join window is now open (within ${mins} minutes of start time), so self-service cancellation is locked. You can join the session now or contact support if an urgent issue came up.`;
}

export const BOOKING_ALREADY_STARTED_MESSAGE =
  'This session has already started and can no longer be cancelled. Please contact support if you need assistance.';

export const SEEKER_CANCEL_REASON_CODES = new Set([
  'schedule_conflict',
  'found_alternative',
  'booked_by_mistake',
  'expert_unresponsive',
  'other',
]);

export const CANCELLATION_REASON_LABELS = {
  schedule_conflict: 'Schedule changed / conflict',
  found_alternative: 'No longer need the session',
  booked_by_mistake: 'Wrong date or Session type',
  expert_unresponsive: 'Expert has not responded yet',
  other: 'Other',
};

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
}) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const scheduledStartMs = new Date(booking.scheduledStartAt).getTime();
  const scheduledEndMs = new Date(booking.scheduledEndAt).getTime();
  const parsedJoinBefore = Number(agoraConfig?.joinBeforeMinutes);
  const joinBeforeMinutes = Number.isFinite(parsedJoinBefore) && parsedJoinBefore > 0 ? parsedJoinBefore : 15;
  const opensAtMs = scheduledStartMs - joinBeforeMinutes * 60_000;
  const cutoffMs = booking.status === 'confirmed' ? opensAtMs : scheduledStartMs;

  if (booking.status === 'cancelled') {
    return {
      eligible: false,
      ineligibleReasonCode: 'BOOKING_ALREADY_CANCELLED',
      tier: booking.cancellationTier || null,
      refundPercentage: booking.refundPercentage ?? 0,
      freeWindowHours: config.freeWindowHours,
      hoursUntilStart: 0,
      cutoffAt: new Date(cutoffMs).toISOString(),
      ...computeTenderSplit(booking, 0),
    };
  }
  if (booking.status === 'completed') {
    return {
      eligible: false,
      ineligibleReasonCode: 'BOOKING_ALREADY_COMPLETED',
      tier: null,
      refundPercentage: 0,
      freeWindowHours: config.freeWindowHours,
      hoursUntilStart: 0,
      cutoffAt: new Date(cutoffMs).toISOString(),
      ...computeTenderSplit(booking, 0),
    };
  }
  if (booking.status === 'declined') {
    return {
      eligible: false,
      ineligibleReasonCode: 'BOOKING_ALREADY_DECLINED',
      tier: null,
      refundPercentage: 0,
      freeWindowHours: config.freeWindowHours,
      hoursUntilStart: 0,
      cutoffAt: new Date(cutoffMs).toISOString(),
      ...computeTenderSplit(booking, 0),
    };
  }
  if (!['awaiting_expert', 'confirmed'].includes(booking.status)) {
    return {
      eligible: false,
      ineligibleReasonCode: 'BOOKING_NOT_CANCELLABLE',
      tier: null,
      refundPercentage: 0,
      freeWindowHours: config.freeWindowHours,
      hoursUntilStart: 0,
      cutoffAt: new Date(cutoffMs).toISOString(),
      ...computeTenderSplit(booking, 0),
    };
  }

  if (actorRole === 'seeker') {
    if (Number.isFinite(scheduledEndMs) && nowMs >= scheduledEndMs && booking.status === 'confirmed') {
      return {
        eligible: false,
        ineligibleReasonCode: 'BOOKING_ALREADY_COMPLETED',
        tier: null,
        refundPercentage: 0,
        freeWindowHours: config.freeWindowHours,
        hoursUntilStart: 0,
        cutoffAt: new Date(opensAtMs).toISOString(),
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
        freeWindowHours: config.freeWindowHours,
        hoursUntilStart: 0,
        cutoffAt: new Date(cutoffMs).toISOString(),
        ...computeTenderSplit(booking, 0),
      };
    }

    if (booking.status === 'confirmed' && nowMs >= opensAtMs) {
      return {
        eligible: false,
        ineligibleReasonCode: 'BOOKING_SESSION_ACTIVE',
        ineligibleMessage: formatBookingSessionActiveMessage(joinBeforeMinutes),
        joinBeforeMinutes,
        tier: null,
        refundPercentage: 0,
        freeWindowHours: config.freeWindowHours,
        hoursUntilStart: Math.max(0, Number(((scheduledStartMs - nowMs) / 3600_000).toFixed(2))),
        cutoffAt: new Date(opensAtMs).toISOString(),
        ...computeTenderSplit(booking, 0),
      };
    }
  }

  const msUntilStart = Math.max(0, scheduledStartMs - nowMs);
  const hoursUntilStart = Number((msUntilStart / 3600_000).toFixed(2));
  const freeWindowMs = config.freeWindowHours * 3600_000;

  let tier;
  let refundPercentage;
  if (actorRole !== 'seeker') {
    tier = 'provider_cancelled';
    refundPercentage = config.freeRefundPercent;
  } else if (booking.status === 'awaiting_expert' || msUntilStart > freeWindowMs) {
    tier = 'free_window';
    refundPercentage = config.freeRefundPercent;
  } else {
    tier = 'late_window';
    refundPercentage = config.lateRefundPercent;
  }

  return {
    eligible: true,
    ineligibleReasonCode: null,
    ineligibleMessage: null,
    joinBeforeMinutes,
    tier,
    refundPercentage,
    freeWindowHours: config.freeWindowHours,
    hoursUntilStart,
    cutoffAt: new Date(cutoffMs).toISOString(),
    ...computeTenderSplit(booking, refundPercentage),
  };
}
