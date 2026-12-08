import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { Op } from 'sequelize';

const mockState = {
  bookings: new Map(),
  payments: new Map(),
  reviews: new Map(),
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
    id: 'rfnd_admin_1',
    payment_id: _paymentId,
    status: 'processed',
    amount: opts.amount,
  }),
};

function resetState() {
  mockState.bookings.clear();
  mockState.payments.clear();
  mockState.reviews.clear();
  mockState.seekers.clear();
  mockState.experts.clear();
  mockState.settings.clear();
  mockState.creditTx = [];
  mockState.auditLogs = [];
  mockState.notifications = [];
  mockState.triggeredTemplates = [];
  mockState.calendarCancellations = [];
  mockState.razorpayRefundImpl = async (_paymentId, opts) => ({
    id: 'rfnd_admin_1',
    payment_id: _paymentId,
    status: 'processed',
    amount: opts.amount,
  });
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
      if (copy.seeker?.toJSON) copy.seeker = copy.seeker.toJSON();
      if (copy.review?.toJSON) copy.review = copy.review.toJSON();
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
  booking.review = mockState.reviews.get(booking.id) || null;
  return booking;
}

function matchesLike(fieldVal, likeExpr) {
  if (!likeExpr || typeof likeExpr !== 'object') return false;
  const pattern = likeExpr[Op.like];
  if (typeof pattern !== 'string') return false;
  const target = String(fieldVal || '').toLowerCase();
  const raw = pattern.toLowerCase();
  if (raw.startsWith('%') && raw.endsWith('%')) {
    return target.includes(raw.slice(1, -1));
  }
  if (raw.endsWith('%')) {
    return target.startsWith(raw.slice(0, -1));
  }
  return target === raw;
}

function filterBookings(where = {}) {
  let list = Array.from(mockState.bookings.values()).map((b) => attachRelations(b));
  if (where.status) {
    list = list.filter((b) => b.status === where.status);
  }
  if (where.consultationType) {
    const cond = where.consultationType;
    if (typeof cond === 'string') {
      list = list.filter((b) => b.consultationType === cond);
    } else if (cond[Op.in]) {
      list = list.filter((b) => cond[Op.in].includes(b.consultationType));
    }
  }
  if (where[Op.or]) {
    list = list.filter((b) => where[Op.or].some((clause) => {
      if (clause.status && b.status !== clause.status) return false;
      if (clause.paymentStatus && b.paymentStatus !== clause.paymentStatus) return false;
      if (clause.id?.[Op.in]) return clause.id[Op.in].includes(b.id);
      if (clause.status || clause.paymentStatus) return true;
      if (clause.id) return matchesLike(b.id, clause.id);
      if (clause.subject) return matchesLike(b.subject, clause.subject);
      if (clause.expertName) return matchesLike(b.expertName, clause.expertName);
      if (clause.seekerId?.[Op.in]) return clause.seekerId[Op.in].includes(b.seekerId);
      if (clause.expertId?.[Op.in]) return clause.expertId[Op.in].includes(b.expertId);
      return false;
    }));
  }
  return list;
}

const FakeBooking = {
  async update() {
    return [0];
  },
  async count({ where } = {}) {
    return filterBookings(where).length;
  },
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
  async findAll({ where } = {}) {
    return filterBookings(where).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  },
  async findAndCountAll({ where, limit = 20, offset = 0 } = {}) {
    const matched = filterBookings(where).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
    return {
      count: matched.length,
      rows: matched.slice(offset, offset + limit),
    };
  },
};

const FakeBookingPayment = {
  async findOne({ where } = {}) {
    if (where?.bookingId) {
      return mockState.payments.get(where.bookingId) || null;
    }
    const candidates = where?.[Op.or] || (where ? [where] : []);
    for (const clause of candidates) {
      for (const p of mockState.payments.values()) {
        if (clause.razorpayRefundId && p.razorpayRefundId === clause.razorpayRefundId) return p;
        if (clause.razorpayPaymentId && p.razorpayPaymentId === clause.razorpayPaymentId) return p;
      }
    }
    return null;
  },
  async findAll({ where } = {}) {
    const list = Array.from(mockState.payments.values());
    if (!where?.status) return list;
    return list.filter((p) => p.status === where.status);
  },
  async findByPk(id) {
    for (const p of mockState.payments.values()) {
      if (p.id === id) return p;
    }
    return null;
  },
};

const FakeBookingReview = {};

const FakeSeeker = {
  async findByPk(id) {
    return mockState.seekers.get(id) || null;
  },
  async findAll({ where } = {}) {
    const list = Array.from(mockState.seekers.values());
    if (!where?.[Op.or]) return list;
    return list.filter((s) => where[Op.or].some((clause) => {
      if (clause.fullName) return matchesLike(s.fullName, clause.fullName);
      if (clause.email) return matchesLike(s.email, clause.email);
      return false;
    }));
  },
};

const FakeExpert = {
  async findByPk(id) {
    return mockState.experts.get(id) || null;
  },
  async findAll({ where } = {}) {
    const list = Array.from(mockState.experts.values());
    if (!where) return list;
    if (where.id?.[Op.in]) {
      return list.filter((e) => where.id[Op.in].includes(e.id));
    }
    if (where[Op.or]) {
      return list.filter((e) => where[Op.or].some((clause) => {
        if (clause.fullName) return matchesLike(e.fullName, clause.fullName);
        if (clause.email) return matchesLike(e.email, clause.email);
        return false;
      }));
    }
    return list;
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
    const record = {
      id: `audit-${mockState.auditLogs.length + 1}`,
      createdAt: new Date().toISOString(),
      ...data,
    };
    mockState.auditLogs.push(wrapRecord(record));
    return record;
  },
  async findAll({ where }) {
    return mockState.auditLogs.filter((l) => l.bookingId === where.bookingId);
  },
};

const FakeSetting = {
  async findByPk(key) {
    if (!mockState.settings.has(key)) return null;
    return { key, value: mockState.settings.get(key) };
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
    BookingReview: FakeBookingReview,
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
        refund: (...args) => mockState.razorpayRefundImpl(...args),
        fetchMultipleRefund: async () => ({ items: [] }),
      },
    }),
  },
});

await mock.module('../agoraService.js', {
  namedExports: {
    getAgoraConfig: async () => ({ joinBeforeMinutes: 15 }),
    getAgoraSessionAccess: async () => ({
      enabled: true,
      opensAt: new Date(Date.now() + 3600_000).toISOString(),
      closesAt: new Date(Date.now() + 7200_000).toISOString(),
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
  listAdminBookings,
  getAdminBookingDetail,
  cancelAdminBooking,
} = await import('./adminBookingService.js');
const { serializeBooking } = await import('../seeker/bookingService.js');
const {
  getAdminBookings,
  getAdminBookingById,
  cancelBookingByAdmin,
} = await import('../../controllers/adminBookingController.js');

function seedFixtures() {
  resetState();
  const seeker1 = wrapRecord({
    id: 'skr-1',
    fullName: 'Ananya Sharma',
    email: 'ananya@example.com',
    phone: '+919999999999',
    profilePhotoSrc: '/avatar-s1.png',
    location: 'Bengaluru',
    walletCredits: 10,
  });
  const expert1 = wrapRecord({
    id: 'exp-1',
    fullName: 'Dr. Kavita Rao',
    email: 'kavita@example.com',
    phone: '+918888888888',
    profilePhotoSrc: '/avatar-e1.png',
    professionalTitle: 'Tax Advisor',
    category: 'Tax & Finance',
    status: 'approved',
    isBlacklisted: false,
  });
  mockState.seekers.set(seeker1.id, seeker1);
  mockState.experts.set(expert1.id, expert1);

  const now = Date.now();
  const start1 = new Date(now + 12 * 3600_000).toISOString();
  const end1 = new Date(now + 12 * 3600_000 + 45 * 60_000).toISOString();

  mockState.bookings.set('11111111-1111-4111-8111-111111111111', wrapRecord({
    id: '11111111-1111-4111-8111-111111111111',
    seekerId: 'skr-1',
    expertId: 'exp-1',
    activeSlotKey: 'exp-1|slot-1',
    status: 'confirmed',
    consultationType: 'video',
    subject: 'GST & Startup Compliance',
    context: 'Quarterly filing assessment.',
    scheduledStartAt: start1,
    scheduledEndAt: end1,
    timezone: 'Asia/Kolkata',
    expertName: 'Dr. Kavita Rao',
    consultationFee: 90000,
    platformFee: 0,
    gst: 16200,
    creditsUsed: 50,
    creditAmount: 5000,
    totalAmount: 106200,
    payableAmount: 101200,
    currency: 'INR',
    paymentStatus: 'paid',
    createdAt: new Date(now - 3600_000).toISOString(),
    confirmedAt: new Date(now - 1800_000).toISOString(),
    pokeCount: 0,
  }));

  mockState.payments.set('11111111-1111-4111-8111-111111111111', wrapRecord({
    id: 'pay-1',
    bookingId: '11111111-1111-4111-8111-111111111111',
    razorpayPaymentId: 'pay_rzp_1',
    amount: 101200,
    status: 'paid',
    paidAt: new Date(now - 3500_000).toISOString(),
  }));

  mockState.bookings.set('22222222-2222-4222-8222-222222222222', wrapRecord({
    id: '22222222-2222-4222-8222-222222222222',
    seekerId: 'skr-1',
    expertId: 'exp-1',
    activeSlotKey: null,
    status: 'completed',
    consultationType: 'text',
    subject: 'ESOP Tax Planning',
    context: 'Review offer letter.',
    scheduledStartAt: new Date(now - 48 * 3600_000).toISOString(),
    scheduledEndAt: new Date(now - 47.5 * 3600_000).toISOString(),
    timezone: 'Asia/Kolkata',
    expertName: 'Dr. Kavita Rao',
    consultationFee: 30000,
    platformFee: 0,
    gst: 5400,
    creditsUsed: 0,
    creditAmount: 0,
    totalAmount: 35400,
    payableAmount: 35400,
    currency: 'INR',
    paymentStatus: 'paid',
    createdAt: new Date(now - 72 * 3600_000).toISOString(),
    pokeCount: 0,
  }));
}

function makeRes() {
  const res = {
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
  return res;
}

test('listAdminBookings computes KPIs including disputed=0, searches across fields, and supports disputed filter', async () => {
  seedFixtures();

  const all = await listAdminBookings({ page: 1, limit: 20, status: 'all' });
  assert.equal(all.total, 2);
  assert.deepEqual(all.kpis, {
    total: 2,
    confirmed: 1,
    awaiting_expert: 0,
    completed: 1,
    cancelled: 0,
    payment_failed: 0,
    disputed: 0,
  });
  const first = all.items[0];
  assert.equal(first.customerName, 'Ananya Sharma');
  assert.equal(first.expertName, 'Dr. Kavita Rao');
  assert.equal(first.durationMinutes, 45);
  assert.equal(first.referenceId, 'REF-11111111');

  const searched = await listAdminBookings({ search: 'REF-22222222' });
  assert.equal(searched.total, 1);
  assert.equal(searched.items[0].id, '22222222-2222-4222-8222-222222222222');

  const disputed = await listAdminBookings({ status: 'disputed' });
  assert.equal(disputed.total, 0);
  assert.deepEqual(disputed.items, []);
  assert.equal(disputed.kpis.total, 2);
});

test('getAdminBookingDetail returns full booking, seeker, expert, payment, and chronological timeline, or 404 when missing', async () => {
  seedFixtures();

  const detail = await getAdminBookingDetail('11111111-1111-4111-8111-111111111111');
  assert.equal(detail.seeker.fullName, 'Ananya Sharma');
  assert.equal(detail.expert.fullName, 'Dr. Kavita Rao');
  assert.equal(detail.payments.length, 1);
  assert.equal(detail.booking.durationMinutes, 45);
  assert.equal(detail.cancellationPolicy.eligible, true);
  assert.ok(detail.timeline.length >= 3);
  assert.deepEqual(
    detail.timeline.map((e) => e.action),
    ['booking.created', 'payment.captured', 'booking.confirmed'],
  );

  await assert.rejects(
    () => getAdminBookingDetail('missing-id'),
    (err) => err.message === 'BOOKING_NOT_FOUND',
  );
});

test('cancelAdminBooking with holdSettlementForReview=false issues 100% refund, dual notes, calendar cleanup, and role-specific notifications', async () => {
  seedFixtures();
  const bookingId = '11111111-1111-4111-8111-111111111111';

  const result = await cancelAdminBooking('admin-1', bookingId, {
    reasonCode: 'expert_suspended',
    seekerNotes: 'Your assigned expert is temporarily suspended; full refund issued.',
    expertNotes: 'Your account suspension prevented fulfilling this consultation.',
    holdSettlementForReview: false,
    idempotencyKey: 'admin-idem-1',
  });

  assert.equal(result.holdSettlementForReview, false);
  assert.equal(result.refundOutcome, 'completed');
  assert.equal(result.reused, false);
  assert.equal(result.booking.status, 'cancelled');
  assert.equal(result.booking.cancelledByRole, 'admin');
  assert.equal(result.booking.cancellationNotes, 'Your assigned expert is temporarily suspended; full refund issued.');
  assert.equal(result.booking.expertCancellationNotes, 'Your account suspension prevented fulfilling this consultation.');
  assert.equal(result.booking.refundCashAmount, 101200);
  assert.equal(result.booking.refundCreditsAmount, 50);

  assert.equal(mockState.bookings.get(bookingId).activeSlotKey, null);
  assert.equal(mockState.creditTx.length, 1);
  assert.equal(mockState.creditTx[0].amount, 50);
  assert.equal(mockState.auditLogs.length, 2);
  assert.equal(mockState.auditLogs[0].action, 'booking.cancelled');
  assert.equal(mockState.auditLogs[0].actorRole, 'admin');
  assert.equal(mockState.auditLogs[0].metadata.holdSettlementForReview, false);
  assert.equal(mockState.auditLogs[1].action, 'refund.completed');
  assert.equal('expertCancellationNotes' in serializeBooking(mockState.bookings.get(bookingId)), false);
  assert.equal(mockState.calendarCancellations[0], bookingId);

  await new Promise((r) => setTimeout(r, 15));
  const seekerNotif = mockState.notifications.find((n) => n.recipientType === 'seeker');
  const expertNotif = mockState.notifications.find((n) => n.recipientType === 'expert');
  assert.ok(seekerNotif.body.includes('Your assigned expert is temporarily suspended'));
  assert.ok(!seekerNotif.body.includes('account suspension prevented'));
  assert.ok(expertNotif.body.includes('Your account suspension prevented'));
  assert.equal(expertNotif.templateTriggerKey, 'BOOKING_CANCELLED_BY_ADMIN_EXPERT');
  assert.equal(expertNotif.templateData.admin_note, 'Your account suspension prevented fulfilling this consultation.');
  assert.equal(mockState.triggeredTemplates.length, 1);
  assert.equal(mockState.triggeredTemplates[0].key, 'BOOKING_CANCELLED_BY_ADMIN_SEEKER');
  assert.equal(mockState.triggeredTemplates[0].data.admin_note, 'Your assigned expert is temporarily suspended; full refund issued.');

  // Idempotent retry does not re-refund or re-notify
  const replay = await cancelAdminBooking('admin-1', bookingId, {
    reasonCode: 'expert_suspended',
    seekerNotes: 'retry',
    expertNotes: 'retry',
    holdSettlementForReview: false,
    idempotencyKey: 'admin-idem-1',
  });
  assert.equal(replay.reused, true);
});

test('cancelAdminBooking with holdSettlementForReview=true holds settlement, skips Razorpay & credit restoration, and logs audit metadata', async () => {
  seedFixtures();
  const bookingId = '11111111-1111-4111-8111-111111111111';
  let razorpayCalled = false;
  mockState.razorpayRefundImpl = async () => {
    razorpayCalled = true;
    throw new Error('Should not be called');
  };

  const result = await cancelAdminBooking('admin-1', bookingId, {
    reasonCode: 'fraudulent_booking',
    seekerNotes: 'Session held pending verification by trust & safety.',
    expertNotes: 'Booking cancelled and settlement held for compliance review.',
    holdSettlementForReview: true,
    idempotencyKey: 'admin-hold-1',
  });

  assert.equal(razorpayCalled, false);
  assert.equal(mockState.creditTx.length, 0);
  assert.equal(result.holdSettlementForReview, true);
  assert.equal(result.refundOutcome, 'settlement_held');
  assert.equal(result.booking.status, 'cancelled');
  assert.equal(result.booking.paymentStatus, 'refund_held');
  assert.equal(result.booking.refundReviewStatus, 'review_required');
  assert.equal(result.booking.refundCashAmount, 0);
  assert.equal(result.booking.refundCreditsAmount, 0);
  assert.equal(result.booking.refundPercentage, 0);
  assert.equal(mockState.bookings.get(bookingId).activeSlotKey, null);
  assert.equal(mockState.auditLogs.length, 1);
  assert.equal(mockState.auditLogs[0].metadata.holdSettlementForReview, true);
});

test('adminBookingController validates query/body params and returns 404/422/409/200 codes', async () => {
  seedFixtures();
  const bookingId = '11111111-1111-4111-8111-111111111111';

  const badStatusRes = makeRes();
  await getAdminBookings({ query: { status: 'invalid_status' } }, badStatusRes);
  assert.equal(badStatusRes.statusCode, 422);

  const listRes = makeRes();
  await getAdminBookings({ query: { status: 'confirmed', page: '1', limit: '10' } }, listRes);
  assert.equal(listRes.statusCode, 200);
  assert.equal(listRes.body.items.length, 1);

  const paymentFailedRes = makeRes();
  await getAdminBookings({ query: { status: 'payment_failed', page: '1', limit: '10' } }, paymentFailedRes);
  assert.equal(paymentFailedRes.statusCode, 200);

  const expiredRes = makeRes();
  await getAdminBookings({ query: { status: 'expired', page: '1', limit: '10' } }, expiredRes);
  assert.equal(expiredRes.statusCode, 200);

  const notFoundRes = makeRes();
  await getAdminBookingById({ params: { bookingId: 'unknown' } }, notFoundRes);
  assert.equal(notFoundRes.statusCode, 404);
  assert.equal(notFoundRes.body.code, 'BOOKING_NOT_FOUND');

  const missingNotesRes = makeRes();
  await cancelBookingByAdmin({
    user: { id: 'admin-1' },
    params: { bookingId },
    body: { reasonCode: 'operational_issue', seekerNotes: '', expertNotes: 'ok', holdSettlementForReview: false },
  }, missingNotesRes);
  assert.equal(missingNotesRes.statusCode, 422);
  assert.equal(missingNotesRes.body.code, 'SEEKER_NOTES_REQUIRED');

  const badHoldFlagRes = makeRes();
  await cancelBookingByAdmin({
    user: { id: 'admin-1' },
    params: { bookingId },
    body: { reasonCode: 'operational_issue', seekerNotes: 's', expertNotes: 'e', holdSettlementForReview: 'yes' },
  }, badHoldFlagRes);
  assert.equal(badHoldFlagRes.statusCode, 422);
  assert.equal(badHoldFlagRes.body.code, 'INVALID_SETTLEMENT_HOLD_FLAG');

  const completedCancelRes = makeRes();
  await cancelBookingByAdmin({
    user: { id: 'admin-1' },
    params: { bookingId: '22222222-2222-4222-8222-222222222222' },
    body: { reasonCode: 'support_request', seekerNotes: 's', expertNotes: 'e', holdSettlementForReview: false },
  }, completedCancelRes);
  assert.equal(completedCancelRes.statusCode, 409);
  assert.equal(completedCancelRes.body.code, 'BOOKING_ALREADY_COMPLETED');

  const okCancelRes = makeRes();
  await cancelBookingByAdmin({
    user: { id: 'admin-1' },
    params: { bookingId },
    body: {
      reasonCode: 'fraudulent_booking',
      seekerNotes: 'Cancelled due to security check.',
      expertNotes: 'Booking held for review.',
      holdSettlementForReview: true,
    },
  }, okCancelRes);
  assert.equal(okCancelRes.statusCode, 200);
  assert.equal(okCancelRes.body.holdSettlementForReview, true);
});

test('listAdminBookings tracks payment_failed KPI + filter and matches multi-token search across all fields', async () => {
  seedFixtures();

  const failedId = '44444444-4444-4444-8444-444444444444';
  mockState.bookings.set(failedId, wrapRecord({
    id: failedId,
    seekerId: 'skr-1',
    expertId: 'exp-1',
    activeSlotKey: null,
    status: 'payment_failed',
    consultationType: 'text',
    subject: 'Portfolio Risk Audit',
    context: 'Need detailed review.',
    scheduledStartAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    scheduledEndAt: new Date(Date.now() + 2 * 86_400_000 + 60 * 60_000).toISOString(),
    timezone: 'Asia/Kolkata',
    expertName: 'Dr. Meera Iyer',
    expertProfessionalTitle: 'Chartered Wealth Advisor',
    expertProfilePhotoSrc: null,
    consultationFee: 100000,
    platformFee: 0,
    gst: 18000,
    creditsUsed: 0,
    creditAmount: 0,
    totalAmount: 118000,
    payableAmount: 118000,
    currency: 'INR',
    paymentStatus: 'failed',
    createdAt: new Date(Date.now() - 10_000).toISOString(),
  }));

  const failedList = await listAdminBookings({ status: 'payment_failed' });
  assert.equal(failedList.kpis.payment_failed, 1);
  assert.equal(failedList.total, 1);
  assert.equal(failedList.items[0].id, failedId);

  const byCategoryAndDuration = await listAdminBookings({ search: 'Finance 60 mins' });
  assert.equal(byCategoryAndDuration.total, 1);
  assert.equal(byCategoryAndDuration.items[0].id, failedId);

  const byFormatAndRef = await listAdminBookings({ search: 'Text Messaging REF-44444444' });
  assert.equal(byFormatAndRef.total, 1);
  assert.equal(byFormatAndRef.items[0].id, failedId);

  const byNonMatchingToken = await listAdminBookings({ search: 'Finance 90 mins' });
  assert.equal(byNonMatchingToken.total, 0);
});
