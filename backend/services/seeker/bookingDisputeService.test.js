import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

let mockBooking = null;
let mockPayout = null;
let mockDispute = null;
let mockSeeker = null;
let mockExpert = null;
let throwUniqueOnCreate = false;
let lastNotification = null;
let lastLifecycleEvent = null;
let lastForceDisconnect = null;

await mock.module('../../models/index.js', {
  namedExports: {
    Admin: {
      findByPk: async () => null,
    },
    Booking: {
      findByPk: async () => mockBooking,
    },
    BookingAuditLog: {
      findAll: async () => [],
    },
    BookingDispute: {
      create: async (data) => {
        if (throwUniqueOnCreate) {
          const err = new Error('Duplicate');
          err.name = 'SequelizeUniqueConstraintError';
          throw err;
        }
        return { ...data, id: 'dsp-1' };
      },
      findOne: async () => mockDispute,
      findAll: async () => [],
      findAndCountAll: async () => ({ rows: [], count: 0 }),
      count: async () => 0,
    },
    BookingPayment: {
      findOne: async () => null,
      findAll: async () => [],
    },
    BookingReview: {
      findOne: async () => null,
    },
    Expert: {
      findByPk: async () => mockExpert || { id: 'exp-1', status: 'approved', isBlacklisted: false, save: async () => {} },
      findAll: async () => [],
    },
    ExpertPayout: {
      findOne: async () => mockPayout,
      update: async () => [1],
    },
    Seeker: {
      findByPk: async () => mockSeeker || { id: 'skr-1', fullName: 'Seeker', email: 'skr@example.com', status: 'active', isBlacklisted: false, save: async () => {} },
      findAll: async () => [],
    },
    seekerDb: {
      transaction: async (fn) => fn({ LOCK: { UPDATE: 'UPDATE' } }),
    },
  },
});

await mock.module('./bookingService.js', {
  namedExports: {
    refundBookingCredits: async () => {},
    requestBookingRefund: async () => null,
  },
});

await mock.module('../notificationService.js', {
  namedExports: {
    sendNotification: async (payload) => {
      lastNotification = payload;
    },
    forceDisconnectUser: (...args) => {
      lastForceDisconnect = args;
    },
  },
});

await mock.module('../seekerSessionService.js', {
  namedExports: {
    revokeAllSeekerSessions: async () => 1,
  },
});

await mock.module('../expertSessionService.js', {
  namedExports: {
    revokeAndExpelExpertSessions: async () => {},
  },
});

await mock.module('./seekerLifecycleRecorder.js', {
  namedExports: {
    recordSeekerLifecycleEvent: async (payload) => {
      lastLifecycleEvent = payload;
    },
  },
});

await mock.module('../expert/expertTimelineService.js', {
  namedExports: {
    recordExpertLifecycleEvent: async (payload) => {
      lastLifecycleEvent = payload;
    },
  },
});

await mock.module('../../utils/emailService.js', {
  namedExports: {
    sendGenericEmail: async () => {},
  },
});

const { createBookingDispute, resolveAdminDispute, DisputeServiceError } = await import(
  './bookingDisputeService.js'
);

test('createBookingDispute places queued payout on hold atomically', async () => {
  throwUniqueOnCreate = false;
  mockBooking = {
    id: 'bk-1',
    seekerId: 'skr-1',
    expertId: 'exp-1',
    status: 'completed',
    paymentStatus: 'paid',
  };
  let payoutUpdatedTo = null;
  mockPayout = {
    id: 'pay-1',
    status: 'queued',
    update: async (patch) => {
      payoutUpdatedTo = patch;
    },
  };

  const result = await createBookingDispute({
    bookingId: 'bk-1',
    raisedByRole: 'seeker',
    raisedById: 'skr-1',
    reasonCode: 'quality_issue',
    description: 'Session ended early without covering topics.',
  });

  assert.equal(result.dispute.id, 'dsp-1');
  assert.equal(payoutUpdatedTo.status, 'on_hold');
  assert.equal(payoutUpdatedTo.holdReason, 'open_dispute');
});

test('createBookingDispute rejects duplicate active dispute with 409', async () => {
  throwUniqueOnCreate = true;
  mockBooking = {
    id: 'bk-1',
    seekerId: 'skr-1',
    expertId: 'exp-1',
    status: 'completed',
    paymentStatus: 'paid',
  };
  mockPayout = null;

  await assert.rejects(
    () =>
      createBookingDispute({
        bookingId: 'bk-1',
        raisedByRole: 'seeker',
        raisedById: 'skr-1',
        reasonCode: 'quality_issue',
        description: 'Duplicate dispute attempt.',
      }),
    (err) => err instanceof DisputeServiceError && err.statusCode === 409 && err.code === 'DISPUTE_ALREADY_OPEN',
  );
});

test('resolveAdminDispute prevents double resolution and releases held payout', async () => {
  let payoutPatch = null;
  mockPayout = {
    id: 'pay-1',
    status: 'on_hold',
    holdReason: 'open_dispute',
    update: async (patch) => {
      payoutPatch = patch;
    },
  };
  mockBooking = { id: 'bk-1', payableAmount: 0, paymentStatus: 'paid_with_credits' };
  mockDispute = {
    id: 'dsp-1',
    disputeNumber: 'DSP-123456',
    bookingId: 'bk-1',
    seekerId: 'skr-1',
    expertId: 'exp-1',
    status: 'open',
    update: async (patch) => {
      Object.assign(mockDispute, patch);
    },
  };

  const resolved = await resolveAdminDispute({
    disputeId: 'dsp-1',
    adminId: 'adm-1',
    resolutionType: 'release_payout',
    resolutionNotes: 'Verified session logs.',
  });

  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.activeDisputeKey, null);
  assert.equal(payoutPatch.status, 'queued');

  await assert.rejects(
    () =>
      resolveAdminDispute({
        disputeId: 'dsp-1',
        adminId: 'adm-1',
        resolutionType: 'release_payout',
      }),
    (err) => err instanceof DisputeServiceError && err.statusCode === 409 && err.code === 'DISPUTE_ALREADY_CLOSED',
  );
});

test('createBookingDispute scopes activeDisputeKey by raisedByRole and preserves reasonLabels', async () => {
  throwUniqueOnCreate = false;
  mockBooking = {
    id: 'bk-2',
    seekerId: 'skr-1',
    expertId: 'exp-1',
    status: 'completed',
    paymentStatus: 'paid',
  };
  mockPayout = null;

  const expertComplaint = await createBookingDispute({
    bookingId: 'bk-2',
    raisedByRole: 'expert',
    raisedById: 'exp-1',
    reasons: ['Harassment / Abusive behavior', 'Safety concern'],
    description: 'Client used abusive language during the session.',
  });

  assert.equal(expertComplaint.dispute.activeDisputeKey, 'bk-2:expert');
  assert.equal(expertComplaint.dispute.reasonCode, 'misconduct');
  assert.deepEqual(expertComplaint.dispute.reasonLabels, ['Harassment / Abusive behavior', 'Safety concern']);
});

test('resolveAdminDispute suspend action suspends client and forces disconnect', async () => {
  lastForceDisconnect = null;
  lastLifecycleEvent = null;
  mockBooking = { id: 'bk-3', payableAmount: 1000, paymentStatus: 'paid' };
  mockPayout = null;
  mockSeeker = {
    id: 'skr-bad',
    fullName: 'Bad Client',
    email: 'bad@example.com',
    status: 'active',
    isBlacklisted: false,
    onboardingMetadata: {},
    save: async () => {},
  };
  mockDispute = {
    id: 'dsp-3',
    disputeNumber: 'DSP-999111',
    bookingId: 'bk-3',
    seekerId: 'skr-bad',
    expertId: 'exp-1',
    raisedByRole: 'expert',
    status: 'open',
    update: async (patch) => {
      Object.assign(mockDispute, patch);
    },
  };

  const resolved = await resolveAdminDispute({
    disputeId: 'dsp-3',
    adminId: 'adm-1',
    action: 'suspend',
    resolutionNotes: 'Confirmed severe policy violation in session logs.',
  });

  assert.equal(resolved.status, 'suspended');
  assert.equal(resolved.actionTaken, 'suspend');
  assert.equal(resolved.activeDisputeKey, null);
  assert.equal(mockSeeker.status, 'suspended');
  assert.equal(lastForceDisconnect?.[0], 'seeker');
  assert.equal(lastForceDisconnect?.[1], 'skr-bad');
  assert.equal(lastLifecycleEvent?.eventType, 'account_suspended');
});

test('resolveAdminDispute warn action sends warning notification and updates status to warned', async () => {
  lastNotification = null;
  lastLifecycleEvent = null;
  mockBooking = { id: 'bk-4', payableAmount: 1000, paymentStatus: 'paid' };
  mockPayout = null;
  mockSeeker = {
    id: 'skr-warn',
    fullName: 'Warn Client',
    email: 'warn@example.com',
    status: 'active',
    isBlacklisted: false,
    onboardingMetadata: {},
    save: async () => {},
  };
  mockDispute = {
    id: 'dsp-4',
    disputeNumber: 'DSP-888222',
    bookingId: 'bk-4',
    seekerId: 'skr-warn',
    expertId: 'exp-1',
    raisedByRole: 'expert',
    status: 'open',
    update: async (patch) => {
      Object.assign(mockDispute, patch);
    },
  };

  const resolved = await resolveAdminDispute({
    disputeId: 'dsp-4',
    adminId: 'adm-1',
    action: 'warn',
    resolutionNotes: 'Do not solicit off-platform payments.',
  });

  assert.equal(resolved.status, 'warned');
  assert.equal(resolved.actionTaken, 'warn');
  assert.equal(resolved.warningMessage, 'Do not solicit off-platform payments.');
  assert.equal(lastLifecycleEvent?.eventType, 'account_warned');
  assert.ok(lastNotification);
});

