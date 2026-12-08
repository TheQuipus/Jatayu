import assert from 'node:assert/strict';
import test from 'node:test';
import { Setting } from '../models/index.js';
import {
  DEFAULT_BOOKING_CANCELLATION_CONFIG,
  getBookingCancellationConfig,
} from '../config/bookingCancellation.js';
import { calculateCancellationPolicy } from './bookingCancellationPolicy.js';
import { expertNotificationCategory } from './notificationService.js';

function makeBooking(overrides = {}) {
  const start = new Date('2026-12-10T12:00:00.000Z');
  const end = new Date('2026-12-10T12:30:00.000Z');
  return {
    id: 'booking-1',
    status: 'confirmed',
    scheduledStartAt: start.toISOString(),
    scheduledEndAt: end.toISOString(),
    consultationFee: 50000,
    platformFee: 0,
    gst: 9000,
    totalAmount: 59000,
    creditsUsed: 0,
    creditAmount: 0,
    payableAmount: 59000,
    currency: 'INR',
    ...overrides,
  };
}

test('getBookingCancellationConfig reads admin Settings and falls back on invalid values', async (t) => {
  t.mock.method(Setting, 'findByPk', async (key) => {
    if (key === 'BOOKING_CANCELLATION_FREE_WINDOW_HOURS') return { value: '36' };
    if (key === 'BOOKING_CANCELLATION_FREE_REFUND_PERCENT') return { value: '95' };
    if (key === 'BOOKING_CANCELLATION_LATE_REFUND_PERCENT') return { value: 'invalid' };
    return null;
  });

  const cfg = await getBookingCancellationConfig();
  assert.deepEqual(cfg, {
    freeWindowHours: 36,
    freeRefundPercent: 95,
    lateRefundPercent: DEFAULT_BOOKING_CANCELLATION_CONFIG.lateRefundPercent,
    seeker: {
      freeWindowHours: 36,
      freeRefundPercent: 95,
      lateRefundPercent: DEFAULT_BOOKING_CANCELLATION_CONFIG.seeker.lateRefundPercent,
    },
    expert: {
      minNoticeHours: DEFAULT_BOOKING_CANCELLATION_CONFIG.expert.minNoticeHours,
      allowInsideJoinWindow: DEFAULT_BOOKING_CANCELLATION_CONFIG.expert.allowInsideJoinWindow,
      seekerRefundPercent: DEFAULT_BOOKING_CANCELLATION_CONFIG.expert.seekerRefundPercent,
      penaltyEnabled: DEFAULT_BOOKING_CANCELLATION_CONFIG.expert.penaltyEnabled,
    },
  });
});

test('getBookingCancellationConfig loads EXPERT_CANCELLATION_* settings and falls back cleanly', async (t) => {
  t.mock.method(Setting, 'findByPk', async (key) => {
    if (key === 'EXPERT_CANCELLATION_MIN_NOTICE_HOURS') return { value: '12' };
    if (key === 'EXPERT_CANCELLATION_ALLOW_INSIDE_JOIN_WINDOW') return { value: 'true' };
    if (key === 'EXPERT_CANCELLATION_SEEKER_REFUND_PERCENT') return { value: '80' };
    if (key === 'EXPERT_CANCELLATION_PENALTY_ENABLED') return { value: 'invalid-bool' };
    return null;
  });

  const cfg = await getBookingCancellationConfig();
  assert.deepEqual(cfg.expert, {
    minNoticeHours: 12,
    allowInsideJoinWindow: true,
    seekerRefundPercent: 80,
    penaltyEnabled: DEFAULT_BOOKING_CANCELLATION_CONFIG.expert.penaltyEnabled,
  });
});

test('calculateCancellationPolicy enforces 24h boundary and cutoff rules for confirmed bookings', () => {
  const startMs = Date.parse('2026-12-10T12:00:00.000Z');
  const booking = makeBooking({ scheduledStartAt: new Date(startMs).toISOString() });

  // 24h + 1ms before start -> free_window (100%)
  const freePolicy = calculateCancellationPolicy({
    booking,
    now: new Date(startMs - 24 * 3600_000 - 1),
  });
  assert.equal(freePolicy.eligible, true);
  assert.equal(freePolicy.tier, 'free_window');
  assert.equal(freePolicy.refundPercentage, 100);
  assert.equal(freePolicy.refundCashPaise, 59000);
  assert.equal(freePolicy.deductionPaise, 0);

  // Exactly 24h before start -> late_window (50%)
  const exact24hPolicy = calculateCancellationPolicy({
    booking,
    now: new Date(startMs - 24 * 3600_000),
  });
  assert.equal(exact24hPolicy.eligible, true);
  assert.equal(exact24hPolicy.tier, 'late_window');
  assert.equal(exact24hPolicy.refundPercentage, 50);
  assert.equal(exact24hPolicy.refundCashPaise, 29500);
  assert.equal(exact24hPolicy.deductionPaise, 29500);

  // 16m before start (just before 15m opensAt) -> eligible late_window
  const justBeforeOpens = calculateCancellationPolicy({
    booking,
    now: new Date(startMs - 16 * 60_000),
  });
  assert.equal(justBeforeOpens.eligible, true);
  assert.equal(justBeforeOpens.tier, 'late_window');

  // At opensAt (15m before start) -> BOOKING_SESSION_ACTIVE
  const atOpens = calculateCancellationPolicy({
    booking,
    now: new Date(startMs - 15 * 60_000),
  });
  assert.equal(atOpens.eligible, false);
  assert.equal(atOpens.ineligibleReasonCode, 'BOOKING_SESSION_ACTIVE');

  // At scheduledStartAt -> BOOKING_ALREADY_STARTED
  const atStart = calculateCancellationPolicy({
    booking,
    now: new Date(startMs),
  });
  assert.equal(atStart.eligible, false);
  assert.equal(atStart.ineligibleReasonCode, 'BOOKING_ALREADY_STARTED');

  // At scheduledEndAt -> BOOKING_ALREADY_COMPLETED
  const atEnd = calculateCancellationPolicy({
    booking,
    now: new Date(Date.parse(booking.scheduledEndAt)),
  });
  assert.equal(atEnd.eligible, false);
  assert.equal(atEnd.ineligibleReasonCode, 'BOOKING_ALREADY_COMPLETED');
});

test('calculateCancellationPolicy always grants 100% refund for awaiting_expert before scheduledStartAt', () => {
  const startMs = Date.parse('2026-12-10T12:00:00.000Z');
  const booking = makeBooking({
    status: 'awaiting_expert',
    scheduledStartAt: new Date(startMs).toISOString(),
  });

  // Even 5 minutes before start (inside 15m join window & < 24h), unaccepted booking is 100% refundable
  const policy = calculateCancellationPolicy({
    booking,
    now: new Date(startMs - 5 * 60_000),
  });
  assert.equal(policy.eligible, true);
  assert.equal(policy.tier, 'free_window');
  assert.equal(policy.refundPercentage, 100);
  assert.equal(policy.refundCashPaise, 59000);

  // Once scheduledStartAt is reached, awaiting_expert is no longer cancellable
  const startedPolicy = calculateCancellationPolicy({
    booking,
    now: new Date(startMs),
  });
  assert.equal(startedPolicy.eligible, false);
  assert.equal(startedPolicy.ineligibleReasonCode, 'BOOKING_ALREADY_STARTED');
});

test('calculateCancellationPolicy rejects non-cancellable statuses with distinct reason codes', () => {
  const futureStart = new Date(Date.now() + 48 * 3600_000).toISOString();
  const futureEnd = new Date(Date.now() + 48.5 * 3600_000).toISOString();

  for (const [status, expectedCode] of [
    ['cancelled', 'BOOKING_ALREADY_CANCELLED'],
    ['completed', 'BOOKING_ALREADY_COMPLETED'],
    ['declined', 'BOOKING_ALREADY_DECLINED'],
    ['payment_pending', 'BOOKING_NOT_CANCELLABLE'],
    ['payment_verified', 'BOOKING_NOT_CANCELLABLE'],
    ['expired', 'BOOKING_NOT_CANCELLABLE'],
    ['payment_failed', 'BOOKING_NOT_CANCELLABLE'],
  ]) {
    const res = calculateCancellationPolicy({
      booking: makeBooking({ status, scheduledStartAt: futureStart, scheduledEndAt: futureEnd }),
    });
    assert.equal(res.eligible, false);
    assert.equal(res.ineligibleReasonCode, expectedCode);
  }
});

test('calculateCancellationPolicy performs proportional 50/50 split with seeker-favorable credit rounding and ₹1 Razorpay floor', () => {
  const startMs = Date.parse('2026-12-10T12:00:00.000Z');
  const mixedOddCredits = makeBooking({
    scheduledStartAt: new Date(startMs).toISOString(),
    consultationFee: 50000,
    platformFee: 0,
    gst: 9000,
    totalAmount: 59000,
    creditsUsed: 5,
    creditAmount: 500,
    payableAmount: 58500,
  });

  const policy = calculateCancellationPolicy({
    booking: mixedOddCredits,
    now: new Date(startMs - 10 * 3600_000),
  });
  assert.equal(policy.refundPercentage, 50);
  assert.equal(policy.refundCredits, 3); // ceil(5 * 0.5)
  assert.equal(policy.refundCreditAmountPaise, 300);
  assert.equal(policy.refundCashPaise, 29250);
  assert.equal(policy.deductionPaise, 29450);
  assert.equal(policy.refundMethod, 'mixed');

  // Sub-₹1 Razorpay cash floor: payableAmount 150 -> raw 50% = 75 paise -> clamped to 100 paise
  const subRupeeBooking = makeBooking({
    scheduledStartAt: new Date(startMs).toISOString(),
    consultationFee: 1000,
    gst: 0,
    totalAmount: 1000,
    creditsUsed: 8,
    creditAmount: 850,
    payableAmount: 150,
  });
  const floorPolicy = calculateCancellationPolicy({
    booking: subRupeeBooking,
    now: new Date(startMs - 10 * 3600_000),
  });
  assert.equal(floorPolicy.refundCashPaise, 100);
});

test('calculateCancellationPolicy supports modular expert/provider cancellation rules, join-window lock, and notice metadata', () => {
  const startMs = Date.parse('2026-12-10T12:00:00.000Z');
  const booking = makeBooking({ scheduledStartAt: new Date(startMs).toISOString() });

  // Confirmed booking 20m before start (before 15m join window, inside 24h notice) -> eligible + penaltyFlagged
  const lateNotice = calculateCancellationPolicy({
    booking,
    now: new Date(startMs - 20 * 60_000),
    actorRole: 'expert',
  });
  assert.equal(lateNotice.eligible, true);
  assert.equal(lateNotice.tier, 'provider_cancelled');
  assert.equal(lateNotice.refundPercentage, 100);
  assert.equal(lateNotice.refundCashPaise, 59000);
  assert.equal(lateNotice.isLateCancellation, true);
  assert.equal(lateNotice.penaltyFlagged, true);

  // Confirmed booking 30h before start (outside 24h notice) -> eligible + not late
  const earlyNotice = calculateCancellationPolicy({
    booking,
    now: new Date(startMs - 30 * 3600_000),
    actorRole: 'expert',
  });
  assert.equal(earlyNotice.eligible, true);
  assert.equal(earlyNotice.isLateCancellation, false);
  assert.equal(earlyNotice.penaltyFlagged, false);

  // Inside 15m join window with default allowInsideJoinWindow=false -> BOOKING_SESSION_ACTIVE
  const lockedInsideJoin = calculateCancellationPolicy({
    booking,
    now: new Date(startMs - 5 * 60_000),
    actorRole: 'expert',
  });
  assert.equal(lockedInsideJoin.eligible, false);
  assert.equal(lockedInsideJoin.ineligibleReasonCode, 'BOOKING_SESSION_ACTIVE');

  // Inside 15m join window when allowInsideJoinWindow=true -> eligible
  const allowedInsideJoin = calculateCancellationPolicy({
    booking,
    now: new Date(startMs - 5 * 60_000),
    actorRole: 'expert',
    config: {
      ...DEFAULT_BOOKING_CANCELLATION_CONFIG,
      expert: {
        ...DEFAULT_BOOKING_CANCELLATION_CONFIG.expert,
        allowInsideJoinWindow: true,
        penaltyEnabled: false,
      },
    },
  });
  assert.equal(allowedInsideJoin.eligible, true);
  assert.equal(allowedInsideJoin.tier, 'provider_cancelled');
  assert.equal(allowedInsideJoin.isLateCancellation, true);
  assert.equal(allowedInsideJoin.penaltyFlagged, false);

  // Pending / awaiting_expert request -> BOOKING_USE_DECLINE_FLOW
  const awaitingExpert = calculateCancellationPolicy({
    booking: makeBooking({ status: 'awaiting_expert', scheduledStartAt: new Date(startMs).toISOString() }),
    now: new Date(startMs - 30 * 3600_000),
    actorRole: 'expert',
  });
  assert.equal(awaitingExpert.eligible, false);
  assert.equal(awaitingExpert.ineligibleReasonCode, 'BOOKING_USE_DECLINE_FLOW');

  // Admin override remains eligible inside join window and even after scheduledStartAt (before scheduledEndAt)
  const adminPolicy = calculateCancellationPolicy({
    booking,
    now: new Date(startMs - 5 * 60_000),
    actorRole: 'admin',
  });
  assert.equal(adminPolicy.eligible, true);
  assert.equal(adminPolicy.tier, 'admin_cancelled');
  assert.equal(adminPolicy.refundPercentage, 100);
  assert.equal(adminPolicy.refundCashPaise, 59000);
  assert.equal(adminPolicy.settlementHeld, false);

  // Admin can also cancel awaiting_expert inside join window and between start and end
  const adminAwaiting = calculateCancellationPolicy({
    booking: makeBooking({ status: 'awaiting_expert', scheduledStartAt: new Date(startMs).toISOString() }),
    now: new Date(startMs + 5 * 60_000),
    actorRole: 'admin',
  });
  assert.equal(adminAwaiting.eligible, true);
  assert.equal(adminAwaiting.tier, 'admin_cancelled');
  assert.equal(adminAwaiting.refundPercentage, 100);

  // Admin with holdSettlementForReview zeroed payouts
  const adminHeld = calculateCancellationPolicy({
    booking,
    now: new Date(startMs - 5 * 60_000),
    actorRole: 'admin',
    holdSettlementForReview: true,
  });
  assert.equal(adminHeld.eligible, true);
  assert.equal(adminHeld.tier, 'admin_cancelled');
  assert.equal(adminHeld.settlementHeld, true);
  assert.equal(adminHeld.refundPercentage, 0);
  assert.equal(adminHeld.refundCashPaise, 0);
  assert.equal(adminHeld.refundCredits, 0);
  assert.equal(adminHeld.refundMethod, 'held');
  assert.equal(adminHeld.processingEstimate, 'Financial settlement is held for review.');

  // Admin rejected once scheduledEndAt is reached or status is completed
  const adminAfterEnd = calculateCancellationPolicy({
    booking,
    now: new Date(Date.parse(booking.scheduledEndAt)),
    actorRole: 'admin',
  });
  assert.equal(adminAfterEnd.eligible, false);
  assert.equal(adminAfterEnd.ineligibleReasonCode, 'BOOKING_ALREADY_COMPLETED');

  const adminCompleted = calculateCancellationPolicy({
    booking: makeBooking({ status: 'completed', scheduledStartAt: new Date(startMs).toISOString() }),
    now: new Date(startMs - 5 * 60_000),
    actorRole: 'admin',
  });
  assert.equal(adminCompleted.eligible, false);
  assert.equal(adminCompleted.ineligibleReasonCode, 'BOOKING_ALREADY_COMPLETED');
});

test('expertNotificationCategory routes booking.cancelled to sessionRequests', () => {
  assert.equal(expertNotificationCategory('booking.cancelled'), 'sessionRequests');
});
