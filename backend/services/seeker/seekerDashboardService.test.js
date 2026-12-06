import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

let mockSeeker = { id: 'seek-1', fullName: 'Nikhil', credits: 0, category: 'Finance' };
let mockBookings = [];
let mockExperts = [];
let mockTickets = [];
let mockNotifications = [];
let throwTicketTableError = false;

await mock.module('../../models/index.js', {
  namedExports: {
    Seeker: {
      findByPk: async () => mockSeeker,
    },
    Booking: {
      findAll: async (opts) => {
        if (opts?.where?.seekerId) return mockBookings;
        return mockBookings.filter((b) => ['confirmed', 'completed'].includes(b.status));
      },
    },
    Expert: {
      findAll: async () => mockExperts,
    },
    SupportTicket: {
      findAll: async () => {
        if (throwTicketTableError) {
          const err = new Error('Table missing');
          err.original = { code: 'ER_NO_SUCH_TABLE' };
          throw err;
        }
        return mockTickets;
      },
    },
    Notification: {
      findAll: async () => mockNotifications,
    },
  },
});

await mock.module('./bookingService.js', {
  namedExports: {
    completeEndedBookings: async () => {},
    expirePendingBookings: async () => {},
  },
});

const {
  getSeekerDashboardSummary,
  getTrendingCategories,
} = await import('./seekerDashboardService.js');

const NOW_MS = Date.parse('2026-12-06T10:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

test('getSeekerDashboardSummary handles fresh seeker with zero data and missing SupportTicket table gracefully', async () => {
  mockSeeker = { id: 'seek-1', fullName: 'Nikhil', credits: 25, category: null };
  mockBookings = [];
  mockExperts = [];
  mockTickets = [];
  mockNotifications = [];
  throwTicketTableError = true;

  const summary = await getSeekerDashboardSummary('seek-1', NOW_MS);
  assert.deepEqual(summary.wallet, { balance: 25, currency: 'INR' });
  assert.deepEqual(summary.upcoming, { thisWeekCount: 0, nextCall: null });
  assert.deepEqual(summary.activity, {
    completedSessions: 0,
    hoursConsulted: 0,
    expertsConnected: 0,
    openTickets: 0,
  });
  assert.deepEqual(summary.tickets, { activeCount: 0, lastUpdatedAt: null });
  assert.equal(summary.trendingCategories.length, 6);
  assert.deepEqual(summary.recentUpdates, []);
});

test('getSeekerDashboardSummary aggregates wallet, upcoming calls, activity, tickets, and notifications', async () => {
  throwTicketTableError = false;
  mockSeeker = { id: 'seek-1', fullName: 'Nikhil', credits: 1450, category: 'Finance' };
  mockExperts = [
    { id: 'exp-1', category: 'Finance' },
    { id: 'exp-2', category: 'Legal & Compliance' },
  ];
  mockBookings = [
    {
      id: 'bk-next',
      expertId: 'exp-1',
      expertName: 'Nikhil Kamath',
      consultationType: 'video',
      status: 'confirmed',
      scheduledStartAt: new Date(NOW_MS + 1 * DAY_MS).toISOString(),
      scheduledEndAt: new Date(NOW_MS + 1 * DAY_MS + HOUR_MS).toISOString(),
    },
    {
      id: 'bk-later',
      expertId: 'exp-2',
      expertName: 'Manasi Chaudhari',
      consultationType: 'audio',
      status: 'confirmed',
      scheduledStartAt: new Date(NOW_MS + 10 * DAY_MS).toISOString(),
      scheduledEndAt: new Date(NOW_MS + 10 * DAY_MS + HOUR_MS).toISOString(),
    },
    {
      id: 'bk-done-1',
      expertId: 'exp-1',
      expertName: 'Nikhil Kamath',
      consultationType: 'video',
      status: 'completed',
      scheduledStartAt: new Date(NOW_MS - 3 * DAY_MS).toISOString(),
      scheduledEndAt: new Date(NOW_MS - 3 * DAY_MS + 90 * 60 * 1000).toISOString(),
    },
    {
      id: 'bk-done-2',
      expertId: 'exp-1',
      expertName: 'Nikhil Kamath',
      consultationType: 'video',
      status: 'completed',
      scheduledStartAt: new Date(NOW_MS - 2 * DAY_MS).toISOString(),
      scheduledEndAt: new Date(NOW_MS - 2 * DAY_MS + 60 * 60 * 1000).toISOString(),
    },
  ];
  mockTickets = [
    { id: 't-1', status: 'open', updatedAt: new Date(NOW_MS - 2 * HOUR_MS).toISOString() },
  ];
  mockNotifications = [
    {
      id: 'n-1',
      eventType: 'booking.confirmed',
      title: 'Session confirmed',
      body: 'Your call is confirmed.',
      href: '/seeker/bookings/bk-next/',
      isRead: false,
      createdAt: new Date(NOW_MS - HOUR_MS).toISOString(),
    },
  ];

  const summary = await getSeekerDashboardSummary('seek-1', NOW_MS);
  assert.equal(summary.wallet.balance, 1450);
  assert.equal(summary.upcoming.thisWeekCount, 1);
  assert.equal(summary.upcoming.nextCall?.id, 'bk-next');
  assert.deepEqual(summary.activity, {
    completedSessions: 2,
    hoursConsulted: 2.5,
    expertsConnected: 1,
    openTickets: 1,
  });
  assert.equal(summary.tickets.activeCount, 1);
  assert.equal(summary.recentUpdates.length, 1);

  const trending = await getTrendingCategories(6, NOW_MS);
  assert.equal(trending[0], 'Finance');
  assert.equal(trending.length, 6);
});

