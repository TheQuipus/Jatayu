import assert from 'node:assert/strict';
import test from 'node:test';
import { Expert, Setting } from '../../models/index.js';
import { createBookingOrder } from './bookingService.js';
import { createOrder } from '../../controllers/seeker/seekerBookingController.js';

function mockExpertWithNotice(minimumNoticeMinutes, allowInstantBookings = false) {
  return {
    id: 'expert-test-1',
    status: 'approved',
    fullName: 'Test Expert',
    timezone: 'Asia/Kolkata',
    selectedFormats: ['video'],
    formatPrices: { video: '500' },
    availabilities: [],
    onboardingMetadata: {
      bookingPreferences: {
        minimumNoticeMinutes,
        allowInstantBookings,
        advanceBookingWindowDays: 90,
      },
    },
  };
}

function createResponseRecorder() {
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

test('createBookingOrder throws BOOKING_TIME_PASSED when scheduledStartAt is in the past', async (t) => {
  t.mock.method(Expert, 'findOne', async () => mockExpertWithNotice(60));
  t.mock.method(Setting, 'findByPk', async () => ({ value: '30' }));

  const pastStartAt = new Date(Date.now() - 5 * 60 * 1000).toISOString();

  await assert.rejects(
    () => createBookingOrder('seeker-1', {
      expertId: 'expert-test-1',
      consultationType: 'video',
      subject: 'Career guidance',
      context: 'Discussing transition roadmap.',
      scheduledStartAt: pastStartAt,
      durationMinutes: 30,
      idempotencyKey: 'idem-past-1',
    }),
    (err) => {
      assert.equal(err.message, 'BOOKING_TIME_PASSED');
      assert.equal(err.minimumLeadTimeMinutes, 60);
      assert.ok(err.serverNow);
      assert.ok(err.earliestStartAt);
      return true;
    },
  );
});

test('createBookingOrder throws BOOKING_LEAD_TIME_NOT_MET when start time is future but inside notice window', async (t) => {
  t.mock.method(Expert, 'findOne', async () => mockExpertWithNotice(120));
  t.mock.method(Setting, 'findByPk', async () => ({ value: '30' }));

  // 45 minutes in the future: > now, but < 120 minutes effective notice
  const tooSoonStartAt = new Date(Date.now() + 45 * 60 * 1000).toISOString();

  await assert.rejects(
    () => createBookingOrder('seeker-1', {
      expertId: 'expert-test-1',
      consultationType: 'video',
      subject: 'Career guidance',
      context: 'Discussing transition roadmap.',
      scheduledStartAt: tooSoonStartAt,
      durationMinutes: 30,
      idempotencyKey: 'idem-lead-1',
    }),
    (err) => {
      assert.equal(err.message, 'BOOKING_LEAD_TIME_NOT_MET');
      assert.equal(err.minimumLeadTimeMinutes, 120);
      assert.ok(err.serverNow);
      assert.ok(err.earliestStartAt);
      return true;
    },
  );
});

test('createBookingOrder throws INVALID_BOOKING_TIME for malformed scheduledStartAt strings', async (t) => {
  t.mock.method(Expert, 'findOne', async () => mockExpertWithNotice(30));
  t.mock.method(Setting, 'findByPk', async () => ({ value: '30' }));

  await assert.rejects(
    () => createBookingOrder('seeker-1', {
      expertId: 'expert-test-1',
      consultationType: 'video',
      subject: 'Career guidance',
      context: 'Discussing transition roadmap.',
      scheduledStartAt: 'not-an-iso-date',
      durationMinutes: 30,
      idempotencyKey: 'idem-invalid-1',
    }),
    (err) => err.message === 'INVALID_BOOKING_TIME',
  );
});

test('createOrder controller returns distinct 422 messages and codes for past time vs lead time', async (t) => {
  t.mock.method(Expert, 'findOne', async () => mockExpertWithNotice(60));
  t.mock.method(Setting, 'findByPk', async () => ({ value: '30' }));

  const pastRes = createResponseRecorder();
  await createOrder(
    {
      user: { id: 'seeker-1', fullName: 'Test Seeker' },
      body: {
        expertId: 'expert-test-1',
        consultationType: 'video',
        subject: 'Career guidance',
        context: 'Discussing transition roadmap.',
        scheduledStartAt: new Date(Date.now() - 60_000).toISOString(),
        durationMinutes: 30,
        idempotencyKey: 'idem-ctrl-past',
      },
    },
    pastRes,
  );
  assert.equal(pastRes.statusCode, 422);
  assert.equal(pastRes.body.code, 'BOOKING_TIME_PASSED');
  assert.match(pastRes.body.message, /already passed/i);
  assert.ok(pastRes.body.serverNow);

  const leadRes = createResponseRecorder();
  await createOrder(
    {
      user: { id: 'seeker-1', fullName: 'Test Seeker' },
      body: {
        expertId: 'expert-test-1',
        consultationType: 'video',
        subject: 'Career guidance',
        context: 'Discussing transition roadmap.',
        scheduledStartAt: new Date(Date.now() + 20 * 60_000).toISOString(),
        durationMinutes: 30,
        idempotencyKey: 'idem-ctrl-lead',
      },
    },
    leadRes,
  );
  assert.equal(leadRes.statusCode, 422);
  assert.equal(leadRes.body.code, 'BOOKING_LEAD_TIME_NOT_MET');
  assert.match(leadRes.body.message, /minimum notice period/i);
  assert.equal(leadRes.body.minimumLeadTimeMinutes, 60);
  assert.ok(leadRes.body.serverNow);
});

