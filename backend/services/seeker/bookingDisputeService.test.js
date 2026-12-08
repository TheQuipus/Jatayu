import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

let mockBooking = null;
let mockPayout = null;
let mockDispute = null;
let throwUniqueOnCreate = false;

await mock.module('../../models/index.js', {
  namedExports: {
    Booking: {
      findByPk: async () => mockBooking,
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
      findAndCountAll: async () => ({ rows: [], count: 0 }),
    },
    BookingPayment: {
      findOne: async () => null,
    },
    Expert: {
      findByPk: async () => ({ id: 'exp-1', status: 'approved', isBlacklisted: false }),
    },
    ExpertPayout: {
      findOne: async () => mockPayout,
      update: async () => [1],
    },
    Seeker: {
      findByPk: async () => ({ id: 'skr-1', fullName: 'Seeker' }),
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
    sendNotification: async () => {},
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

