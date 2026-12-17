import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Booking,
  BookingFinancialSnapshot,
  BookingPayment,
  Expert,
  FinancialAuditLog,
  Seeker,
  SeekerCreditTransaction,
  Setting,
  seekerDb,
} from '../../models/index.js';
import { getRazorpayClient } from '../../config/razorpay.js';
import defaultTaxService from '../admin/taxService.js';
import defaultCommissionService from '../admin/commissionService.js';
import { createBookingOrder, getExpertBookingOptions } from './bookingService.js';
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

function setupOrderPricingMocks(t, { expert, seekerCredits = 0 }) {
  process.env.RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || 'rzp_test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || 'rzp_test_wh';

  const createdOrders = [];
  const createdBookings = [];

  t.mock.method(Expert, 'findOne', async () => expert);
  t.mock.method(Setting, 'findByPk', async () => ({ value: '30' }));
  t.mock.method(defaultTaxService, 'resolveApplicableTaxForSessionType', async (type) => ({
    sessionTypeId: type,
    tax: { taxConfigId: 'tax-gst-18', taxName: 'GST', taxPercentage: 18 },
  }));
  t.mock.method(defaultCommissionService, 'resolveApplicableCommission', async () => ({
    configId: 'comm-default-15',
    commissionType: 'default',
    percentage: 15,
  }));
  t.mock.method(Booking, 'findAll', async () => []);
  t.mock.method(Booking, 'findOne', async () => null);
  t.mock.method(Seeker, 'findByPk', async () => ({
    id: 'seeker-1',
    credits: seekerCredits,
    async save() {
      return this;
    },
  }));
  t.mock.method(seekerDb, 'transaction', async (fn) => fn({ LOCK: { UPDATE: 'UPDATE' } }));
  t.mock.method(BookingFinancialSnapshot, 'findOne', async () => null);
  t.mock.method(BookingFinancialSnapshot, 'create', async (payload) => ({ id: 'snap-1', ...payload }));
  t.mock.method(FinancialAuditLog, 'create', async (payload) => ({ id: 'fal-1', ...payload }));
  t.mock.method(Booking, 'create', async (payload) => {
    const record = { ...payload };
    createdBookings.push(record);
    return record;
  });
  t.mock.method(SeekerCreditTransaction, 'create', async (payload) => payload);
  t.mock.method(BookingPayment, 'create', async (payload) => payload);
  t.mock.method(getRazorpayClient().orders, 'create', async (opts) => {
    createdOrders.push(opts);
    return { id: `order_${createdOrders.length}`, ...opts };
  });

  return { createdOrders, createdBookings };
}

function makeAllDayExpert(formatPrices, selectedFormats = ['video', 'shoutout', 'text', 'group']) {
  return {
    id: 'expert-pricing-1',
    status: 'approved',
    fullName: 'Pricing Expert',
    professionalTitle: 'Principal Advisor',
    profilePhotoSrc: '/assets/img/avatar1.png',
    timezone: 'UTC',
    selectedFormats,
    formatPrices,
    availabilities: [{
      id: 'avail-1',
      days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      fromTime: '12:00 AM',
      toTime: '11:59 PM',
    }],
    onboardingMetadata: {
      bookingPreferences: {
        minimumNoticeMinutes: 30,
        allowInstantBookings: false,
        advanceBookingWindowDays: 90,
      },
    },
  };
}

test('createBookingOrder scales consultationFee, gst, creditsUsed, and payableAmount by durationMinutes across all formats', async (t) => {
  const expert = makeAllDayExpert({
    video: '1000',
    shoutout: '800',
    written: '400',
    live: '600',
  }, ['video', 'shoutout', 'written', 'live']);

  const { createdOrders, createdBookings } = setupOrderPricingMocks(t, {
    expert,
    seekerCredits: 2000, // 2000 credits = 200000 paise (₹2,000)
  });

  const futureBaseMs = Date.now() + 48 * 3600_000;
  const scheduledStartAt = new Date(
    new Date(futureBaseMs).setUTCHours(10, 0, 0, 0),
  ).toISOString();

  // 1. Video Call: ₹1,000/min × 15 mins = ₹15,000 (1,500,000 paise) + 18% GST (270,000) = 1,770,000; -200,000 credits = 1,570,000 payable
  const videoRes = await createBookingOrder('seeker-1', {
    expertId: expert.id,
    consultationType: 'video',
    subject: 'Architecture review',
    context: 'Reviewing distributed design choices.',
    scheduledStartAt,
    durationMinutes: 15,
    useCredits: true,
    idempotencyKey: 'idem-price-video-15',
  });
  assert.equal(videoRes.booking.consultationFee, 1500000);
  assert.equal(videoRes.booking.gst, 270000);
  assert.equal(videoRes.booking.totalAmount, 1770000);
  assert.equal(videoRes.booking.creditsUsed, 2000);
  assert.equal(videoRes.booking.creditAmount, 200000);
  assert.equal(videoRes.booking.payableAmount, 1570000);
  assert.equal(createdOrders[0].amount, 1570000);

  // 2. Shoutout: ₹800/min × 20 mins (custom) = 1,600,000 paise + 288,000 GST = 1,888,000
  const shoutoutRes = await createBookingOrder('seeker-1', {
    expertId: expert.id,
    consultationType: 'shoutout',
    subject: 'Quick product shoutout',
    context: 'Need async feedback on launch pitch.',
    scheduledStartAt,
    durationMinutes: 20,
    useCredits: false,
    idempotencyKey: 'idem-price-shoutout-20',
  });
  assert.equal(shoutoutRes.booking.consultationFee, 1600000);
  assert.equal(shoutoutRes.booking.gst, 288000);
  assert.equal(shoutoutRes.booking.totalAmount, 1888000);
  assert.equal(shoutoutRes.booking.payableAmount, 1888000);

  // 3. Text Messaging via legacy `written` formatPrices key: ₹400/min × 30 mins (default) = 1,200,000 + 216,000 GST = 1,416,000
  const textRes = await createBookingOrder('seeker-1', {
    expertId: expert.id,
    consultationType: 'text',
    subject: 'Async text consult',
    context: 'Questions about tax compliance.',
    scheduledStartAt,
    useCredits: false,
    idempotencyKey: 'idem-price-text-30',
  });
  assert.equal(textRes.booking.consultationFee, 1200000);
  assert.equal(textRes.booking.gst, 216000);
  assert.equal(textRes.booking.totalAmount, 1416000);

  // 4. Live Chat via legacy `live` formatPrices key: ₹600/min × 60 mins = 3,600,000 + 648,000 GST = 4,248,000
  const groupRes = await createBookingOrder('seeker-1', {
    expertId: expert.id,
    consultationType: 'group',
    subject: 'Live strategy chat',
    context: 'Interactive Q&A for 60 minutes.',
    scheduledStartAt,
    durationMinutes: 60,
    useCredits: false,
    idempotencyKey: 'idem-price-group-60',
  });
  assert.equal(groupRes.booking.consultationFee, 3600000);
  assert.equal(groupRes.booking.gst, 648000);
  assert.equal(groupRes.booking.totalAmount, 4248000);
  assert.equal(createdBookings.length, 4);
});

test('getExpertBookingOptions normalizes written/live aliases to text/group', async (t) => {
  const expert = makeAllDayExpert({ written: '350', live: '700' }, ['written', 'live']);
  t.mock.method(Expert, 'findOne', async () => expert);
  t.mock.method(Setting, 'findByPk', async () => ({ value: '30' }));
  t.mock.method(defaultTaxService, 'resolveApplicableTaxForSessionType', async (type) => ({
    sessionTypeId: type,
    tax: { taxConfigId: 'tax-gst-18', taxName: 'GST', taxPercentage: 18 },
  }));
  t.mock.method(defaultCommissionService, 'resolveApplicableCommission', async () => ({
    configId: 'comm-default-15',
    commissionType: 'default',
    percentage: 15,
  }));
  t.mock.method(Booking, 'findAll', async () => []);

  const options = await getExpertBookingOptions(expert.id);
  assert.deepEqual(options.formats, ['text', 'group']);
  assert.equal(options.formatPrices.text, '350');
  assert.equal(options.formatPrices.group, '700');
});

