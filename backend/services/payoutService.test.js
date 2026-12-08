import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

const createdPayouts = [];
let mockBookings = [];
let mockDisputes = [];
let mockExperts = [];
let mockPayoutRow = null;

await mock.module('../models/index.js', {
  namedExports: {
    Booking: {
      findAll: async () => mockBookings,
    },
    BookingDispute: {
      findAll: async () => mockDisputes,
      findOne: async () => (mockDisputes.length ? mockDisputes[0] : null),
    },
    BookingExtension: {},
    Expert: {
      findAll: async () => mockExperts,
      findByPk: async () => (mockExperts.length ? mockExperts[0] : null),
    },
    ExpertPayout: {
      findAll: async () => [],
      findByPk: async () => mockPayoutRow,
      create: async (data) => {
        createdPayouts.push(data);
        return data;
      },
    },
    seekerDb: {
      transaction: async (fn) => fn({ LOCK: { UPDATE: 'UPDATE' } }),
    },
  },
});

await mock.module('../utils/settingsHelper.js', {
  namedExports: {
    getDatabaseSetting: async () => '0',
  },
});

await mock.module('./seeker/bookingService.js', {
  namedExports: {
    completeEndedBookings: async () => {},
  },
});

await mock.module('./notificationService.js', {
  namedExports: {
    sendNotification: async () => {},
  },
});

const { syncQueuedPayouts, processAdminPayout, PayoutServiceError } = await import('./payoutService.js');

test('syncQueuedPayouts enqueues completed bookings and auto-holds disputed ones', async () => {
  createdPayouts.length = 0;
  mockBookings = [
    { id: 'bk-clean', expertId: 'exp-1', consultationFee: 100000, scheduledEndAt: new Date(), extension: null },
    { id: 'bk-disp', expertId: 'exp-1', consultationFee: 150000, scheduledEndAt: new Date(), extension: { status: 'paid', consultationFee: 50000 } },
  ];
  mockDisputes = [{ bookingId: 'bk-disp' }];
  mockExperts = [{ id: 'exp-1', status: 'approved', isBlacklisted: false }];

  const result = await syncQueuedPayouts();
  assert.equal(result.created, 2);
  assert.equal(createdPayouts[0].status, 'queued');
  assert.equal(createdPayouts[0].netAmountPaise, 100000);
  assert.equal(createdPayouts[1].status, 'on_hold');
  assert.equal(createdPayouts[1].holdReason, 'open_dispute');
  assert.equal(createdPayouts[1].netAmountPaise, 200000);
});

test('processAdminPayout blocks paying out an on_hold payout', async () => {
  mockPayoutRow = {
    id: 'pay-1',
    status: 'on_hold',
    netAmountPaise: 100000,
  };

  await assert.rejects(
    () => processAdminPayout({ payoutId: 'pay-1', adminId: 'adm-1', action: 'mark_paid' }),
    (err) => err instanceof PayoutServiceError && err.statusCode === 409 && err.code === 'INVALID_PAYOUT_STATE',
  );
});

