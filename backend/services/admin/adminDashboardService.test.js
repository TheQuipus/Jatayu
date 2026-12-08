import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

await mock.module('../../models/index.js', {
  namedExports: {
    Booking: {
      findAll: async ({ attributes }) => {
        if (attributes?.includes('totalAmount')) {
          return [{ id: 'b1', totalAmount: 236000, createdAt: new Date() }];
        }
        if (attributes?.some((attr) => attr === 'consultationType')) {
          return [
            { consultationType: 'video', count: 2 },
            { consultationType: 'text', count: 1 },
          ];
        }
        return [];
      },
    },
    BookingDispute: {
      findAll: async () => [{ status: 'open' }],
    },
    BookingExtension: {
      findAll: async () => [],
    },
    BookingPayment: {
      findAll: async () => [],
    },
    Expert: {
      count: async () => 5,
      findAll: async () => [],
    },
    ExpertPayout: {
      findAll: async () => [],
    },
    Seeker: {
      count: async () => 12,
    },
    SupportTicket: {
      findAll: async () => [],
    },
  },
});

await mock.module('./applicationStatsService.js', {
  namedExports: {
    computeApplicationStats: async () => ({
      all: 10,
      not_submitted: 2,
      pending: 3,
      in_review: 1,
      on_hold: 0,
      approved: 4,
      rejected: 0,
      overdue: 4,
    }),
  },
});

await mock.module('../payoutService.js', {
  namedExports: {
    syncQueuedPayouts: async () => ({ created: 0, updated: 0 }),
    getPayoutQueueSummary: async () => ({
      queuedPaise: 500000,
      queuedCount: 2,
      holdCount: 1,
      processingCount: 0,
    }),
  },
});

const { getAdminDashboardOverview } = await import('./adminDashboardService.js');

test('getAdminDashboardOverview returns zero-filled trend, 100% rounded donut, and consistent overdue counts', async () => {
  const overview = await getAdminDashboardOverview({ range: '14D' });
  assert.equal(overview.range, '14D');
  assert.equal(overview.gmv.trend.length, 14);
  assert.equal(overview.gmv.currentMonthPaise, 236000);
  assert.equal(overview.applications.overdue, 4);
  assert.equal(overview.disputes.openCount, 1);
  assert.equal(overview.payouts.queuedPaise, 500000);
  assert.equal(overview.payouts.holdCount, 1);
  const percentSum = overview.sessionsByType.reduce((s, x) => s + x.percent, 0);
  assert.equal(percentSum, 100);
});

test('getAdminDashboardOverview rejects invalid range with 400', async () => {
  await assert.rejects(
    () => getAdminDashboardOverview({ range: '7D' }),
    (err) => err.statusCode === 400,
  );
});

