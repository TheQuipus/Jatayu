import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { Op } from 'sequelize';

const mockState = {
  bookings: new Map(),
  payments: new Map(),
  seekers: new Map(),
  experts: new Map(),
  admins: [{ id: 'admin-1' }],
  settings: new Map(),
  creditTx: [],
  auditLogs: [],
  notifications: [],
  triggeredTemplates: [],
  calendarCancellations: [],
  razorpayRefundImpl: async (_paymentId, opts) => ({
    id: 'rfnd_default',
    payment_id: _paymentId,
    status: 'processed',
    amount: opts.amount,
  }),
  razorpayFetchRefundsImpl: async () => ({ items: [] }),
};

function resetState() {
  mockState.bookings.clear();
  mockState.payments.clear();
  mockState.seekers.clear();
  mockState.experts.clear();
  mockState.settings.clear();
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

function attachRelations(booking) {
  const payment = mockState.payments.get(booking.id);
  booking.payments = payment ? [payment] : [];
  booking.seeker = mockState.seekers.get(booking.seekerId) || null;
  return booking;
}

const FakeBooking = {
  async findOne({ where }) {
    const b = mockState.bookings.get(where.id);
    if (!b) return null;
    if (where.expertId && b.expertId !== where.expertId) return null;
    if (where.seekerId && b.seekerId !== where.seekerId) return null;
    return attachRelations(b);
  },
  async findByPk(id) {
    const b = mockState.bookings.get(id);
    return b ? attachRelations(b) : null;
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
    return mockState.experts.get(id) || null;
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
  async findByPk(key) {
    if (!mockState.settings.has(key)) return null;
    return { key, value: mockState.settings.get(key) };
  },
  async findAll() {
    return Array.from(mockState.settings.entries()).map(([key, value]) => wrapRecord({ key, value }));
  },
  async upsert({ key, value }) {
    mockState.settings.set(key, String(value));
    return [{ key, value: String(value) }, true];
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
    AdminSession: {},
    Availability: {},
    Booking: FakeBooking,
    BookingAuditLog: FakeBookingAuditLog,
    BookingPayment: FakeBookingPayment,
    Expert: FakeExpert,
    ExpertSession: {},
    Seeker: FakeSeeker,
    SeekerCreditTransaction: FakeSeekerCreditTransaction,
    SeekerSession: {},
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
    forceDisconnectUser: () => {},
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
  cancelExpertBooking,
  getExpertCancellationPreview,
} = await import('./expertRequestService.js');
const {
  cancelRequest,
  getCancellationPreview,
} = await import('../../controllers/expertRequestController.js');
const {
  updateSettings,
} = await import('../../controllers/adminController.js');

function seedBooking({
  id = 'req-1',
  seekerId = 'seeker-1',
  expertId = 'expert-1',
  status = 'confirmed',
  hoursFromNow = 10,
  consultationFee = 50000,
  gst = 9000,
  creditsUsed = 100,
  creditAmount = 10000,
  payableAmount = 49000,
  paymentStatus = 'paid',
  razorpayPaymentId = 'pay_exp_1',
} = {}) {
  const start = new Date(Date.now() + hoursFromNow * 3600_000);
  const end = new Date(start.getTime() + 30 * 60_000);
  const booking = wrapRecord({
    id,
    seekerId,
    expertId,
    activeSlotKey: `${expertId}|${start.toISOString()}`,
    idempotencyKey: `order-idem-${id}`,
    status,
    consultationType: 'video',
    subject: 'Architecture Review',
    context: 'Need scaling feedback',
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
    fullName: 'Aarav Seeker',
    email: 'aarav@example.com',
    phone: '+919999999999',
    credits: 50,
  }));
  mockState.experts.set(expertId, {
    id: expertId,
    fullName: 'Dr. Expert',
    email: 'expert@example.com',
  });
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

test('admin updateSettings validates all 7 cancellation policy settings', async () => {
  resetState();

  const okRes = createRes();
  await updateSettings({
    body: {
      settings: {
        BOOKING_CANCELLATION_FREE_WINDOW_HOURS: '36',
        BOOKING_CANCELLATION_FREE_REFUND_PERCENT: '100',
        BOOKING_CANCELLATION_LATE_REFUND_PERCENT: '40',
        EXPERT_CANCELLATION_MIN_NOTICE_HOURS: '12',
        EXPERT_CANCELLATION_ALLOW_INSIDE_JOIN_WINDOW: 'true',
        EXPERT_CANCELLATION_SEEKER_REFUND_PERCENT: '100',
        EXPERT_CANCELLATION_PENALTY_ENABLED: 'false',
      },
    },
  }, okRes);
  assert.equal(okRes.statusCode, 200);
  assert.equal(mockState.settings.get('EXPERT_CANCELLATION_MIN_NOTICE_HOURS'), '12');
  assert.equal(mockState.settings.get('EXPERT_CANCELLATION_ALLOW_INSIDE_JOIN_WINDOW'), 'true');

  for (const invalidPayload of [
    { BOOKING_CANCELLATION_LATE_REFUND_PERCENT: '101' },
    { EXPERT_CANCELLATION_SEEKER_REFUND_PERCENT: '-5' },
    { BOOKING_CANCELLATION_FREE_WINDOW_HOURS: '0' },
    { EXPERT_CANCELLATION_MIN_NOTICE_HOURS: '-1' },
    { EXPERT_CANCELLATION_ALLOW_INSIDE_JOIN_WINDOW: 'yes' },
    { EXPERT_CANCELLATION_PENALTY_ENABLED: 'maybe' },
  ]) {
    const errRes = createRes();
    await updateSettings({ body: { settings: invalidPayload } }, errRes);
    assert.equal(errRes.statusCode, 400);
  }
});

test('getExpertCancellationPreview enforces ownership, confirmed status, and join-window settings', async () => {
  resetState();
  seedBooking({ id: 'exp-confirmed', hoursFromNow: 10 });
  seedBooking({ id: 'exp-awaiting', status: 'awaiting_expert', hoursFromNow: 30 });
  seedBooking({ id: 'exp-active', hoursFromNow: 0.1 });

  const preview = await getExpertCancellationPreview('expert-1', 'exp-confirmed');
  assert.equal(preview.eligible, true);
  assert.equal(preview.tier, 'provider_cancelled');
  assert.equal(preview.refundPercentage, 100);
  assert.equal(preview.isLateCancellation, true);
  assert.equal(preview.penaltyFlagged, true);

  mockState.experts.set('other-expert', { id: 'other-expert', fullName: 'Other Expert' });
  await assert.rejects(
    () => getExpertCancellationPreview('other-expert', 'exp-confirmed'),
    (err) => err.message === 'REQUEST_NOT_FOUND',
  );

  const awaitingPreview = await getExpertCancellationPreview('expert-1', 'exp-awaiting');
  assert.equal(awaitingPreview.eligible, false);
  assert.equal(awaitingPreview.ineligibleReasonCode, 'BOOKING_USE_DECLINE_FLOW');

  const activeLocked = await getExpertCancellationPreview('expert-1', 'exp-active');
  assert.equal(activeLocked.eligible, false);
  assert.equal(activeLocked.ineligibleReasonCode, 'BOOKING_SESSION_ACTIVE');

  mockState.settings.set('EXPERT_CANCELLATION_ALLOW_INSIDE_JOIN_WINDOW', 'true');
  const activeAllowed = await getExpertCancellationPreview('expert-1', 'exp-active');
  assert.equal(activeAllowed.eligible, true);
  assert.equal(activeAllowed.tier, 'provider_cancelled');
});

test('cancelExpertBooking executes 100% refund, releases slot, logs audit, cancels calendar, and sends expert/seeker notifications', async () => {
  resetState();
  let capturedRefund = null;
  mockState.razorpayRefundImpl = async (paymentId, opts) => {
    capturedRefund = { paymentId, ...opts };
    return { id: 'rfnd_exp_full', payment_id: paymentId, status: 'processed', amount: opts.amount };
  };
  seedBooking({
    id: 'exp-cancel-100',
    hoursFromNow: 8,
    creditsUsed: 100,
    creditAmount: 10000,
    payableAmount: 49000,
  });

  const res = await cancelExpertBooking('expert-1', 'exp-cancel-100', {
    reasonCode: 'emergency_unavailability',
    reasonNotes: 'Medical emergency came up, happy to reschedule.',
    idempotencyKey: 'exp-idem-1',
  });

  await new Promise((r) => setTimeout(r, 15));

  assert.equal(res.reused, false);
  assert.equal(res.refundOutcome, 'completed');
  assert.equal(res.request.status, 'cancelled');
  assert.equal(res.request.cancelledByRole, 'expert');
  assert.equal(res.request.cancellationTier, 'provider_cancelled');
  assert.equal(res.request.refundPercentage, 100);
  assert.equal(res.request.refundCashAmount, 49000);
  assert.equal(res.request.refundCreditsAmount, 100);
  assert.equal(res.request.paymentStatus, 'refunded');

  const raw = mockState.bookings.get('exp-cancel-100');
  assert.equal(raw.activeSlotKey, null);
  assert.equal(mockState.seekers.get('seeker-1').credits, 150);
  assert.equal(capturedRefund.amount, 49000);

  const cancelAudit = mockState.auditLogs.find((a) => a.action === 'booking.cancelled');
  assert.ok(cancelAudit);
  assert.equal(cancelAudit.actorRole, 'expert');
  assert.equal(cancelAudit.metadata.isLateCancellation, true);
  assert.equal(cancelAudit.metadata.penaltyFlagged, true);

  assert.deepEqual(mockState.calendarCancellations, ['exp-cancel-100']);
  assert.equal(
    mockState.notifications.some((n) => n.recipientType === 'seeker' && n.dedupeKey === 'booking.cancelled:seeker:exp-cancel-100'),
    true,
  );
  const expertNotif = mockState.notifications.find(
    (n) => n.recipientType === 'expert' && n.dedupeKey === 'booking.cancelled:expert:exp-cancel-100',
  );
  assert.ok(expertNotif);
  assert.equal(expertNotif.templateTriggerKey, 'BOOKING_CANCELLED_BY_EXPERT_EXPERT');
  assert.equal(
    mockState.triggeredTemplates.some((t) => t.key === 'BOOKING_CANCELLED_BY_EXPERT_SEEKER'),
    true,
  );
});

test('cancelExpertBooking supports custom refund %, AC7 failure recovery, validation, and idempotency', async () => {
  resetState();
  mockState.settings.set('EXPERT_CANCELLATION_SEEKER_REFUND_PERCENT', '80');
  mockState.razorpayRefundImpl = async () => {
    const err = new Error('Gateway unavailable');
    err.code = 'GATEWAY_ERROR';
    throw err;
  };

  seedBooking({
    id: 'exp-ac7',
    hoursFromNow: 30,
    creditsUsed: 10,
    creditAmount: 1000,
    payableAmount: 58000,
  });

  await assert.rejects(
    () => cancelExpertBooking('expert-1', 'exp-ac7', { reasonCode: 'scheduling_conflict', reasonNotes: '   ' }),
    (err) => err.message === 'CANCEL_NOTES_REQUIRED',
  );
  await assert.rejects(
    () => cancelExpertBooking('expert-1', 'exp-ac7', { reasonCode: 'bad_code', reasonNotes: 'Note' }),
    (err) => err.message === 'INVALID_CANCEL_REASON',
  );

  const first = await cancelExpertBooking('expert-1', 'exp-ac7', {
    reasonCode: 'technical_issue',
    reasonNotes: 'Internet fiber outage in my area.',
    idempotencyKey: 'exp-idem-ac7',
  });
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(first.refundOutcome, 'retry_pending');
  assert.equal(first.request.status, 'cancelled');
  assert.equal(first.request.refundPercentage, 80);
  assert.equal(first.request.refundCreditsAmount, 8);
  assert.equal(first.request.refundCashAmount, 46400);
  assert.equal(first.request.paymentStatus, 'refund_failed');
  assert.equal(first.request.refundReviewStatus, 'review_required');
  assert.equal(mockState.bookings.get('exp-ac7').activeSlotKey, null);
  assert.equal(
    mockState.notifications.some((n) => n.recipientType === 'admin' && n.eventType === 'payment.refund_review_required'),
    true,
  );

  const retry = await cancelExpertBooking('expert-1', 'exp-ac7', {
    reasonCode: 'technical_issue',
    reasonNotes: 'Internet fiber outage in my area.',
    idempotencyKey: 'exp-idem-ac7',
  });
  assert.equal(retry.reused, true);

  await assert.rejects(
    () => cancelExpertBooking('expert-1', 'exp-ac7', {
      reasonCode: 'technical_issue',
      reasonNotes: 'Duplicate',
      idempotencyKey: 'different-key',
    }),
    (err) => err.message === 'BOOKING_ALREADY_CANCELLED',
  );
});

test('expertRequestController cancellation endpoints return expected status codes and cutoffAt', async () => {
  resetState();
  seedBooking({ id: 'ctrl-confirmed', hoursFromNow: 30 });
  seedBooking({ id: 'ctrl-awaiting', status: 'awaiting_expert', hoursFromNow: 30 });
  seedBooking({ id: 'ctrl-active', hoursFromNow: 0.1 });
  seedBooking({ id: 'ctrl-started', hoursFromNow: -0.1 });

  const previewRes = createRes();
  await getCancellationPreview({ user: { id: 'expert-1' }, params: { bookingId: 'ctrl-confirmed' } }, previewRes);
  assert.equal(previewRes.statusCode, 200);
  assert.equal(previewRes.body.preview.eligible, true);

  const declineFlowRes = createRes();
  await cancelRequest({
    user: { id: 'expert-1' },
    params: { bookingId: 'ctrl-awaiting' },
    body: { reasonCode: 'scheduling_conflict', reasonNotes: 'Cannot make it' },
  }, declineFlowRes);
  assert.equal(declineFlowRes.statusCode, 409);
  assert.equal(declineFlowRes.body.code, 'BOOKING_USE_DECLINE_FLOW');

  const activeRes = createRes();
  await cancelRequest({
    user: { id: 'expert-1' },
    params: { bookingId: 'ctrl-active' },
    body: { reasonCode: 'scheduling_conflict', reasonNotes: 'Cannot make it' },
  }, activeRes);
  assert.equal(activeRes.statusCode, 409);
  assert.equal(activeRes.body.code, 'BOOKING_SESSION_ACTIVE');
  assert.ok(activeRes.body.cutoffAt);

  const startedRes = createRes();
  await cancelRequest({
    user: { id: 'expert-1' },
    params: { bookingId: 'ctrl-started' },
    body: { reasonCode: 'scheduling_conflict', reasonNotes: 'Cannot make it' },
  }, startedRes);
  assert.equal(startedRes.statusCode, 409);
  assert.equal(startedRes.body.code, 'BOOKING_ALREADY_STARTED');

  const cancelRes = createRes();
  await cancelRequest({
    user: { id: 'expert-1' },
    params: { bookingId: 'ctrl-confirmed' },
    body: { reasonCode: 'scheduling_conflict', reasonNotes: 'Urgent conflict' },
    get: () => 'hdr-exp-idem-1',
  }, cancelRes);
  assert.equal(cancelRes.statusCode, 200);
  assert.equal(cancelRes.body.refundOutcome, 'completed');
  assert.equal(cancelRes.body.request.cancelledByRole, 'expert');
});
