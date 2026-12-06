import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

let mockExpert = { id: 'exp-1' };
let mockAvailabilities = [];
let mockBookings = [];
let mockReviews = [];

await mock.module('../../models/index.js', {
  namedExports: {
    Expert: {
      findByPk: async () => mockExpert,
    },
    Availability: {
      findAll: async () => mockAvailabilities,
    },
    Booking: {
      findAll: async () => mockBookings,
    },
    BookingReview: {
      findAll: async () => mockReviews,
    },
  },
});

await mock.module('../seeker/bookingService.js', {
  namedExports: {
    completeEndedBookings: async () => {},
  },
});

const {
  computeWeeklyHours,
  getExpertDashboardSummary,
  parseTimeToMinutes,
} = await import('./expertDashboardService.js');

const NOW_MS = Date.parse('2026-12-05T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

test('parseTimeToMinutes handles 12h AM/PM, 24h, and invalid inputs', () => {
  assert.equal(parseTimeToMinutes('10:00 AM'), 600);
  assert.equal(parseTimeToMinutes('12:00 PM'), 720);
  assert.equal(parseTimeToMinutes('12:00 AM'), 0);
  assert.equal(parseTimeToMinutes('05:30 PM'), 1050);
  assert.equal(parseTimeToMinutes('14:15'), 855);
  assert.equal(parseTimeToMinutes('invalid'), null);
});

test('computeWeeklyHours merges overlapping intervals per day without double-counting', () => {
  const hours = computeWeeklyHours([
    { days: ['Mon', 'Wed'], fromTime: '10:00 AM', toTime: '02:00 PM' }, // 4h on Mon, Wed
    { days: '["Mon"]', fromTime: '12:00 PM', toTime: '04:00 PM' }, // overlaps Mon 12-2, adds 2h -> 6h Mon
    { days: ['Fri'], fromTime: '05:00 PM', toTime: '03:00 PM' }, // invalid inverted range -> ignored
  ]);
  assert.equal(hours, 10);
});

test('getExpertDashboardSummary handles fresh expert with zero data safely', async () => {
  mockExpert = { id: 'exp-1' };
  mockAvailabilities = [];
  mockBookings = [];
  mockReviews = [];

  const result = await getExpertDashboardSummary('exp-1', NOW_MS);
  assert.deepEqual(result.kpis, {
    sessionsDone: { value: 0, deltaPercent: null },
    avgRating: { value: null, totalReviews: 0, delta: null },
    totalClients: { value: 0, newLast30Days: 0 },
    pendingRequests: { value: 0, newCount: 0 },
    weeklyHours: { value: 0 },
    avgResponseMinutes: { value: null },
    bookingRatePercent: { value: null },
  });
});

test('getExpertDashboardSummary computes all 7 KPIs including completed-only Total Clients, response time, and booking rate', async () => {
  mockExpert = { id: 'exp-1' };
  mockAvailabilities = [
    { days: ['Mon', 'Tue', 'Thu'], fromTime: '09:00 AM', toTime: '01:00 PM' }, // 12 hrs
  ];
  mockBookings = [
    // Completed by seeker-1 (10 days ago, responded in 20m)
    {
      status: 'completed',
      seekerId: 'seeker-1',
      expertRequestedAt: new Date(NOW_MS - 10 * DAY_MS - 20 * 60_000).toISOString(),
      expertRespondedAt: new Date(NOW_MS - 10 * DAY_MS).toISOString(),
      scheduledEndAt: new Date(NOW_MS - 9 * DAY_MS).toISOString(),
    },
    // Second completed booking by same seeker-1 (40 days ago, responded in 40m) -> still 1 unique client
    {
      status: 'completed',
      seekerId: 'seeker-1',
      expertRequestedAt: new Date(NOW_MS - 40 * DAY_MS - 40 * 60_000).toISOString(),
      expertRespondedAt: new Date(NOW_MS - 40 * DAY_MS).toISOString(),
      scheduledEndAt: new Date(NOW_MS - 39 * DAY_MS).toISOString(),
    },
    // Confirmed booking by seeker-2 (should NOT count in totalClients, DOES count in bookingRate)
    {
      status: 'confirmed',
      seekerId: 'seeker-2',
      expertRequestedAt: new Date(NOW_MS - 2 * DAY_MS - 30 * 60_000).toISOString(),
      expertRespondedAt: new Date(NOW_MS - 2 * DAY_MS).toISOString(),
      scheduledEndAt: new Date(NOW_MS + 1 * DAY_MS).toISOString(),
    },
    // Declined booking (responded in 30m, counts in denominator of bookingRate)
    {
      status: 'declined',
      seekerId: 'seeker-3',
      expertRequestedAt: new Date(NOW_MS - 5 * DAY_MS - 30 * 60_000).toISOString(),
      expertRespondedAt: new Date(NOW_MS - 5 * DAY_MS).toISOString(),
      scheduledEndAt: new Date(NOW_MS - 4 * DAY_MS).toISOString(),
    },
    // Pending requests: 1 new (10 mins ago), 1 older (5 hours ago)
    {
      status: 'awaiting_expert',
      seekerId: 'seeker-4',
      expertRequestedAt: new Date(NOW_MS - 10 * 60_000).toISOString(),
      expertRespondedAt: null,
    },
    {
      status: 'awaiting_expert',
      seekerId: 'seeker-5',
      expertRequestedAt: new Date(NOW_MS - 5 * 60 * 60_000).toISOString(),
      expertRespondedAt: null,
    },
  ];
  mockReviews = [
    { rating: 5, createdAt: new Date(NOW_MS - 5 * DAY_MS).toISOString() },
    { rating: 4, createdAt: new Date(NOW_MS - 45 * DAY_MS).toISOString() },
  ];

  const result = await getExpertDashboardSummary('exp-1', NOW_MS);
  assert.equal(result.kpis.sessionsDone.value, 2);
  assert.equal(result.kpis.sessionsDone.deltaPercent, 0); // 1 in last 30d vs 1 in prev 30d
  assert.equal(result.kpis.avgRating.value, 4.5);
  assert.equal(result.kpis.avgRating.totalReviews, 2);
  assert.equal(result.kpis.avgRating.delta, 0.5);
  assert.equal(result.kpis.totalClients.value, 1); // completed only, deduplicated
  assert.equal(result.kpis.totalClients.newLast30Days, 0); // seeker-1's earliest completed was 39d ago
  assert.equal(result.kpis.pendingRequests.value, 2);
  assert.equal(result.kpis.pendingRequests.newCount, 1);
  assert.equal(result.kpis.weeklyHours.value, 12);
  assert.equal(result.kpis.avgResponseMinutes.value, 30); // (20 + 40 + 30 + 30) / 4
  assert.equal(result.kpis.bookingRatePercent.value, 75); // (2 completed + 1 confirmed) / 4 decided
});

test('getExpertDashboardSummary throws EXPERT_NOT_FOUND when expert is missing', async () => {
  mockExpert = null;
  await assert.rejects(() => getExpertDashboardSummary('missing-id', NOW_MS), /EXPERT_NOT_FOUND/);
});

