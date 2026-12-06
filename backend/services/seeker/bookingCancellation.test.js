import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { Op } from 'sequelize';

const mockState = {
  bookings: new Map(),
  payments: new Map(),
  seekers: new Map(),
  experts: new Map(),
  admins: [{ id: 'admin-1' }],
  creditTx: [],
  auditLogs: [],
  notifications: [],
  triggeredTemplates: [],
  calendarCancellations: [],
  razorpayRefundImpl: async () => ({ id: 'rfnd_1', payment_id: 'pay_1', status: 'processed', amount: 59000 }),
  razorpayFetchRefundsImpl: async () => ({ items: [] }),
};

function resetState() {
  mockState.bookings.clear();
  mockState.payments.clear();
  mockState.seekers.clear();
  mockState.experts.clear();
  mockState.creditTx = [];
  mockState.auditLogs = [];
  mockState.notifications = [];
  mockState.triggeredTemplates = [];
  mockState.calendarCancellations = [];
  mockState.razorpayRefundImpl = async (_paymentId, opts) => ({
    id: 'rfnd_default',
    payment_id: _paymentId,
    status: 'processed',
    amount: opts.amount,
  });
  mockState.razorpayFetchRefundsImpl = async () => ({ items: [] });
}

function wrapRecord(obj) {
  return {
    ...obj,
    toJSON() {
      const copy = { ...this };
      delete copy.toJSON;
      delete copy.save;
      if (Array.isArray(copy.payments)) {
        copy.payments = copy.payments.map((p) => (p.toJSON ? p.toJSON() : { ...p }));
      }
      return copy;
    },
    async save() {
      return this;
    },
  };
}

function attachPayments(booking) {
  const payment = mockState.payments.get(booking.id);
  booking.payments = payment ? [payment] : [];
  return booking;
}

const FakeBooking = {
  async findOne({ where }) {
    const b = mockState.bookings.get(where.id);
    if (!b) return null;
    if (where.seekerId && b.seekerId !== where.seekerId) return null;
    return attachPayments(b);
  },
  async findByPk(id) {
    const b = mockState.bookings.get(id);
    return b ? attachPayments(b) : null;
  },
};

const FakeBookingPayment = {
  async findOne({ where }) {
    if (where.bookingId) {
      return mockState.payments.get(where.bookingId) || null;
    }
    const candidates = where[Op.or] || [where];
    for (const clause of candidates) {
      for (const p of mockState.payments.values()) {
        if (clause.razorpayRefundId && p.razorpayRefundId === clause.razorpayRefundId) return p;
        if (clause.razorpayPaymentId && p.razorpayPaymentId === clause.razorpayPaymentId) return p;
      }
    }
    return null;
  },
  async findByPk(id) {
    for (const p of mockState.payments.values()) {
      if (p.id === id) return p;
    }
    return null;
  },
};

const FakeSeeker = {
  async findByPk(id) {
    return mockState.seekers.get(id) || null;
  },
};

const FakeExpert = {
  async findByPk(id) {
    return mockState.experts.get(id) || { id, fullName: 'Dr. Expert' };
  },
};

const FakeAdmin = {
  async findAll() {
    return mockState.admins;
  },
};

const FakeSeekerCreditTransaction = {
  async findOne({ where }) {
    return mockState.creditTx.find(
      (tx) => tx.seekerId === where.seekerId && tx.source === where.source && tx.reference === where.reference,
    ) || null;
  },
  async create(data) {
    const record = { id: `tx-${mockState.creditTx.length + 1}`, ...data };
    mockState.creditTx.push(record);
    return record;
  },
};

const FakeBookingAuditLog = {
  async create(data) {
    const record = { id: `audit-${mockState.auditLogs.length + 1}`, ...data };
    mockState.auditLogs.push(record);
    return record;
  },
};

const FakeSetting = {
  async findByPk() {
    return null;
  },
};

const fakeSeekerDb = {
  async transaction(fn) {
    return fn({ LOCK: { UPDATE: 'UPDATE' } });
  },
};

await mock.module('../../models/index.js', {
  namedExports: {
    Admin: FakeAdmin,
    Availability: {},
    Booking: FakeBooking,
    BookingAuditLog: FakeBookingAuditLog,
    BookingPayment: FakeBookingPayment,
    Expert: FakeExpert,
    Seeker: FakeSeeker,
    SeekerCreditTransaction: FakeSeekerCreditTransaction,
    Setting: FakeSetting,
    seekerDb: fakeSeekerDb,
  },
});

await mock.module('../../config/razorpay.js', {
  namedExports: {
    validateRazorpayConfig: () => {},
    getRazorpayPublicConfig: () => ({ enabled: true, keyId: 'rzp_test' }),
    getRazorpayKeySecret: () => 'test-secret',
    getRazorpayWebhookSecret: () => 'test-webhook-secret',
    getRazorpayClient: () => ({
      payments: {
        fetchMultipleRefund: (...args) => mockState.razorpayFetchRefundsImpl(...args),
        refund: (...args) => mockState.razorpayRefundImpl(...args),
      },
    }),
  },
});

await mock.module('../agoraService.js', {
  namedExports: {
    getAgoraConfig: async () => ({ joinBeforeMinutes: 15 }),
    getAgoraSessionAccess: async (booking) => ({
      enabled: true,
      opensAt: new Date(new Date(booking.scheduledStartAt).getTime() - 15 * 60_000).toISOString(),
      closesAt: new Date(booking.scheduledEndAt).toISOString(),
      canJoin: false,
      joinBeforeMinutes: 15,
    }),
  },
});

await mock.module('../notificationService.js', {
  namedExports: {
    sendNotification: async (payload) => {
      mockState.notifications.push(payload);
      return payload;
    },
  },
});

await mock.module('../../utils/templateNotificationService.js', {
  namedExports: {
    triggerNotification: async (key, opts) => {
      mockState.triggeredTemplates.push({ key, ...opts });
      return { emailSent: true, smsSent: false, errors: [] };
    },
  },
});

await mock.module('../expertCalendarService.js', {
  namedExports: {
    syncBookingToExternalCalendars: async () => {},
    cancelBookingExternalCalendars: async (booking) => {
      mockState.calendarCancellations.push(booking.id);
    },
  },
});

const {
  CANCELLATION_REASON_LABELS,
} = await import('../bookingCancellationPolicy.js');
const {
  applyBookingRefund,
  cancelSeekerBooking,
  getSeekerCancellationPreview,
} = await import('./bookingService.js');
const {
  cancelBooking,
  getCancellationPreview,
} = await import('../../controllers/seeker/seekerBookingController.js');

function seedBooking({
  id = 'booking-1',
  seekerId = 'seeker-1',
  expertId = 'expert-1',
  status = 'confirmed',
  hoursFromNow = 30,
  consultationFee = 50000,
  gst = 9000,
  creditsUsed = 100,
  creditAmount = 10000,
  payableAmount = 49000,
  paymentStatus = 'paid',
  razorpayPaymentId = 'pay_123',
} = {}) {
  const start = new Date(Date.now() + hoursFromNow * 3600_000);
  const end = new Date(start.getTime() + 30 * 60_000);
  const booking = wrapRecord({
    id,
    seekerId,
    expertId,
    activeSlotKey: `${expertId}|${start.toISOString()}`,
    idempotencyKey: 'order-idem-1',
    status,
    consultationType: 'video',
    subject: 'Career Pivot',
    context: 'Need strategy advice',
    scheduledStartAt: start.toISOString(),
    scheduledEndAt: end.toISOString(),
    timezone: 'Asia/Kolkata',
    expertName: 'Dr. Expert',
    consultationFee,
    platformFee: 0,
    gst,
    creditsUsed,
    creditAmount,
    totalAmount: consultationFee + gst,
    payableAmount,
    currency: 'INR',
    paymentStatus,
    pokeCount: 0,
    createdAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
    expertRequestedAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
  });
  mockState.bookings.set(id, booking);
  mockState.seekers.set(seekerId, wrapRecord({
    id: seekerId,
    fullName: 'Priya Seeker',
    email: 'priya@example.com',
    phone: '+919999999999',
    credits: 50,
  }));
  mockState.experts.set(expertId, { id: expertId, fullName: 'Dr. Expert' });
  if (payableAmount > 0) {
    mockState.payments.set(id, wrapRecord({
      id: `pmt-${id}`,
      bookingId: id,
      provider: 'razorpay',
      razorpayOrderId: `order_${id}`,
      razorpayPaymentId,
      amount: payableAmount,
      currency: 'INR',
      status: paymentStatus === 'paid' ? 'paid' : paymentStatus,
      refundStatus: null,
      refundedAmount: 0,
      razorpayRefundId: null,
      refundFailureCode: null,
      refundFailureDescription: null,
    }));
  }
  return booking;
}

function createRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test('getSeekerCancellationPreview returns free_window preview and enforces ownership', async () => {
  resetState();
  seedBooking({ id: 'b-free', hoursFromNow: 36 });

  const preview = await getSeekerCancellationPreview('seeker-1', 'b-free');
  assert.equal(preview.eligible, true);
  assert.equal(preview.tier, 'free_window');
  assert.equal(preview.refundPercentage, 100);
  assert.equal(preview.refundCashPaise, 49000);
  assert.equal(preview.refundCredits, 100);

  await assert.rejects(
    () => getSeekerCancellationPreview('other-seeker', 'b-free'),
    (err) => err.message === 'BOOKING_NOT_FOUND',
  );
});

test('cancelSeekerBooking executes 100% mixed cancellation, releases slot, refunds credits & Razorpay, writes audit & triggers notifications', async () => {
  resetState();
  let capturedRefundArgs = null;
  mockState.razorpayRefundImpl = async (paymentId, opts) => {
    capturedRefundArgs = { paymentId, ...opts };
    return { id: 'rfnd_full', payment_id: paymentId, status: 'processed', amount: opts.amount };
  };
  seedBooking({ id: 'b-100', hoursFromNow: 30, creditsUsed: 100, creditAmount: 10000, payableAmount: 49000 });

  const res = await cancelSeekerBooking('seeker-1', 'b-100', {
    reasonCode: 'schedule_conflict',
    reasonNotes: 'Travel came up',
    idempotencyKey: 'cancel-idem-1',
  });

  // Allow fire-and-forget promises a tick
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(res.reused, false);
  assert.equal(res.refundOutcome, 'completed');
  assert.equal(res.booking.status, 'cancelled');
  assert.equal(res.booking.cancelledByRole, 'seeker');
  assert.equal(res.booking.cancellationTier, 'free_window');
  assert.equal(res.booking.refundPercentage, 100);
  assert.equal(res.booking.refundCashAmount, 49000);
  assert.equal(res.booking.refundCreditsAmount, 100);
  assert.equal(res.booking.refundReviewStatus, 'completed');
  assert.equal(res.booking.paymentStatus, 'refunded');

  const rawBooking = mockState.bookings.get('b-100');
  assert.equal(rawBooking.activeSlotKey, null);
  assert.equal(mockState.seekers.get('seeker-1').credits, 150);
  assert.equal(mockState.creditTx.length, 1);
  assert.equal(mockState.creditTx[0].amount, 100);
  assert.equal(capturedRefundArgs.amount, 49000);
  assert.equal(mockState.auditLogs.some((a) => a.action === 'booking.cancelled'), true);
  assert.equal(mockState.auditLogs.some((a) => a.action === 'refund.completed'), true);
  assert.deepEqual(mockState.calendarCancellations, ['b-100']);
  assert.equal(mockState.notifications.some((n) => n.recipientType === 'seeker' && n.eventType === 'booking.cancelled'), true);
  assert.equal(mockState.notifications.some((n) => n.recipientType === 'expert' && n.eventType === 'booking.cancelled'), true);
  assert.equal(mockState.triggeredTemplates.some((t) => t.key === 'BOOKING_CANCELLED_SEEKER'), true);
});

test('cancelSeekerBooking executes 50% partial split and marks partially_refunded', async () => {
  resetState();
  let refundedCash = 0;
  mockState.razorpayRefundImpl = async (paymentId, opts) => {
    refundedCash = opts.amount;
    return { id: 'rfnd_50', payment_id: paymentId, status: 'processed', amount: opts.amount };
  };
  seedBooking({
    id: 'b-50',
    hoursFromNow: 12,
    consultationFee: 50000,
    gst: 9000,
    creditsUsed: 5,
    creditAmount: 500,
    payableAmount: 58500,
  });

  const res = await cancelSeekerBooking('seeker-1', 'b-50', {
    reasonCode: 'booked_by_mistake',
    idempotencyKey: 'cancel-idem-50',
  });

  assert.equal(CANCELLATION_REASON_LABELS.booked_by_mistake, 'Wrong date or Session type');

  assert.equal(res.booking.cancellationTier, 'late_window');
  assert.equal(res.booking.refundPercentage, 50);
  assert.equal(res.booking.refundCreditsAmount, 3);
  assert.equal(res.booking.refundCashAmount, 29250);
  assert.equal(refundedCash, 29250);
  assert.equal(res.booking.paymentStatus, 'partially_refunded');
  assert.equal(mockState.seekers.get('seeker-1').credits, 53);
});

test('cancelSeekerBooking skips Razorpay for 100% credit-paid bookings', async () => {
  resetState();
  let gatewayCalled = false;
  mockState.razorpayRefundImpl = async () => {
    gatewayCalled = true;
    return {};
  };
  seedBooking({
    id: 'b-credits',
    hoursFromNow: 48,
    consultationFee: 50000,
    gst: 9000,
    creditsUsed: 590,
    creditAmount: 59000,
    payableAmount: 0,
    paymentStatus: 'paid_with_credits',
  });

  const res = await cancelSeekerBooking('seeker-1', 'b-credits', {
    reasonCode: 'found_alternative',
    idempotencyKey: 'cancel-credits-1',
  });

  assert.equal(gatewayCalled, false);
  assert.equal(res.refundOutcome, 'completed');
  assert.equal(res.booking.paymentStatus, 'refunded');
  assert.equal(mockState.seekers.get('seeker-1').credits, 640);
});

test('cancelSeekerBooking handles idempotent retry and blocks conflicting double-cancel', async () => {
  resetState();
  let gatewayCount = 0;
  mockState.razorpayRefundImpl = async (paymentId, opts) => {
    gatewayCount += 1;
    return { id: 'rfnd_idem', payment_id: paymentId, status: 'processed', amount: opts.amount };
  };
  seedBooking({ id: 'b-idem', hoursFromNow: 30, creditsUsed: 50, creditAmount: 5000, payableAmount: 54000 });

  const first = await cancelSeekerBooking('seeker-1', 'b-idem', {
    reasonCode: 'schedule_conflict',
    idempotencyKey: 'same-key',
  });
  assert.equal(first.reused, false);
  assert.equal(gatewayCount, 1);

  const retry = await cancelSeekerBooking('seeker-1', 'b-idem', {
    reasonCode: 'schedule_conflict',
    idempotencyKey: 'same-key',
  });
  assert.equal(retry.reused, true);
  assert.equal(gatewayCount, 1);
  assert.equal(mockState.seekers.get('seeker-1').credits, 100);

  await assert.rejects(
    () => cancelSeekerBooking('seeker-1', 'b-idem', {
      reasonCode: 'schedule_conflict',
      idempotencyKey: 'different-key',
    }),
    (err) => err.message === 'BOOKING_ALREADY_CANCELLED',
  );
});

test('cancelSeekerBooking AC7 graceful degradation keeps booking cancelled and slot released when Razorpay throws', async () => {
  resetState();
  mockState.razorpayRefundImpl = async () => {
    const err = new Error('Razorpay gateway timeout');
    err.code = 'GATEWAY_TIMEOUT';
    throw err;
  };
  seedBooking({ id: 'b-ac7', hoursFromNow: 30, creditsUsed: 100, creditAmount: 10000, payableAmount: 49000 });

  const res = await cancelSeekerBooking('seeker-1', 'b-ac7', {
    reasonCode: 'schedule_conflict',
    idempotencyKey: 'cancel-ac7',
  });

  await new Promise((r) => setTimeout(r, 10));

  assert.equal(res.refundOutcome, 'retry_pending');
  assert.equal(res.booking.status, 'cancelled');
  assert.equal(mockState.bookings.get('b-ac7').activeSlotKey, null);
  assert.equal(mockState.seekers.get('seeker-1').credits, 150);
  assert.equal(res.booking.paymentStatus, 'refund_failed');
  assert.equal(res.booking.refundReviewStatus, 'review_required');
  assert.equal(mockState.payments.get('b-ac7').refundStatus, 'refund_failed');
  assert.equal(mockState.auditLogs.some((a) => a.action === 'refund.failed'), true);
  assert.equal(mockState.notifications.some((n) => n.recipientType === 'admin' && n.eventType === 'payment.refund_review_required'), true);
});

test('cancelSeekerBooking enforces validation and active-window cutoff errors', async () => {
  resetState();
  seedBooking({ id: 'b-active', hoursFromNow: 0.1 }); // 6 min before start -> inside 15m join window

  await assert.rejects(
    () => cancelSeekerBooking('seeker-1', 'b-active', { reasonCode: 'invalid_code' }),
    (err) => err.message === 'INVALID_CANCEL_REASON',
  );
  await assert.rejects(
    () => cancelSeekerBooking('seeker-1', 'b-active', { reasonCode: 'other', reasonNotes: '   ' }),
    (err) => err.message === 'CANCEL_NOTES_REQUIRED',
  );
  await assert.rejects(
    () => cancelSeekerBooking('seeker-1', 'b-active', { reasonCode: 'schedule_conflict' }),
    (err) => err.message === 'BOOKING_SESSION_ACTIVE' && Boolean(err.cutoffAt),
  );
});

test('seekerBookingController cancellation endpoints return expected status codes and payloads', async () => {
  resetState();
  mockState.razorpayRefundImpl = async () => {
    throw new Error('Gateway down');
  };
  seedBooking({ id: 'b-ctrl', hoursFromNow: 30 });
  seedBooking({ id: 'b-ctrl-active', hoursFromNow: 0.1 });
  seedBooking({ id: 'b-ctrl-started', hoursFromNow: -0.1 });

  const previewRes = createRes();
  await getCancellationPreview({ user: { id: 'seeker-1' }, params: { bookingId: 'b-ctrl' } }, previewRes);
  assert.equal(previewRes.statusCode, 200);
  assert.equal(previewRes.body.preview.eligible, true);

  const activeRes = createRes();
  await cancelBooking(
    { user: { id: 'seeker-1' }, params: { bookingId: 'b-ctrl-active' }, body: { reasonCode: 'schedule_conflict' } },
    activeRes,
  );
  assert.equal(activeRes.statusCode, 409);
  assert.equal(activeRes.body.code, 'BOOKING_SESSION_ACTIVE');
  assert.match(activeRes.body.message, /live session join window is now open \(within 15 minutes of start time\)/i);
  assert.match(activeRes.body.message, /join the session now or contact support/i);
  assert.ok(activeRes.body.cutoffAt);

  const startedRes = createRes();
  await cancelBooking(
    { user: { id: 'seeker-1' }, params: { bookingId: 'b-ctrl-started' }, body: { reasonCode: 'schedule_conflict' } },
    startedRes,
  );
  assert.equal(startedRes.statusCode, 409);
  assert.equal(startedRes.body.code, 'BOOKING_ALREADY_STARTED');
  assert.match(startedRes.body.message, /already started and can no longer be cancelled/i);

  const ac7Res = createRes();
  await cancelBooking(
    {
      user: { id: 'seeker-1' },
      params: { bookingId: 'b-ctrl' },
      body: { reasonCode: 'other', reasonNotes: 'Unexpected conflict' },
      get: () => 'hdr-idem-1',
    },
    ac7Res,
  );
  assert.equal(ac7Res.statusCode, 200);
  assert.equal(ac7Res.body.refundOutcome, 'retry_pending');
  assert.match(ac7Res.body.message, /queued for review/i);
});

test('applyBookingRefund reconciles partial and failed refunds on cancelled bookings', async () => {
  resetState();
  const booking = seedBooking({
    id: 'b-webhook',
    status: 'cancelled',
    payableAmount: 50000,
    paymentStatus: 'refund_pending',
    razorpayPaymentId: 'pay_wh_1',
  });
  booking.refundReviewStatus = 'pending';
  const payment = mockState.payments.get('b-webhook');
  payment.status = 'refund_pending';
  payment.refundStatus = 'refund_pending';

  // Override findOne for Op.or lookup
  const origFindOne = FakeBookingPayment.findOne;
  FakeBookingPayment.findOne = async () => payment;
  try {
    await applyBookingRefund({
      id: 'rfnd_partial_wh',
      payment_id: 'pay_wh_1',
      status: 'processed',
      amount: 25000,
    });
    assert.equal(payment.status, 'partially_refunded');
    assert.equal(payment.refundStatus, 'refunded');
    assert.equal(booking.paymentStatus, 'partially_refunded');
    assert.equal(booking.refundReviewStatus, 'completed');
  } finally {
    FakeBookingPayment.findOne = origFindOne;
  }
});
