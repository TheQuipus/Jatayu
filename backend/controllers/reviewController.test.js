import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Booking, BookingReview, Seeker, SeekerCreditTransaction, Notification, seekerDb } from '../models/index.js';
import { submitReview, getBookingReview, replyToReview, expertReviews } from './reviewController.js';

const req = { user: { id: 'owner' }, params: { bookingId: 'booking', reviewId: 'review' }, body: { rating: 5, comment: 'Helpful' } };
const res = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
test('reject invalid ratings and long comments before accessing storage', async () => {
  for (const rating of [0, 6, 1.5, '5', null]) await assert.rejects(submitReview({ ...req, body: { rating } }, res()), { status: 422 });
  await assert.rejects(submitReview({ ...req, body: { rating: 5, comment: 'a'.repeat(5001) } }, res()), { status: 422 });
});
test('review requires ownership, completion, and a unique booking; exact retries succeed', async () => {
  mock.method(seekerDb, 'transaction', async (fn) => fn({ LOCK: { UPDATE: 'UPDATE' } }));
  let booking = null;
  mock.method(Booking, 'findOne', async (options) => {
    assert.equal(options.where.seekerId, 'owner');
    assert.equal(options.lock, 'UPDATE');
    return booking;
  });
  await assert.rejects(submitReview(req, res()), { status: 404 });
  booking = { id: 'booking', status: 'confirmed' };
  await assert.rejects(submitReview(req, res()), { status: 409 });
  booking.status = 'completed';
  mock.method(BookingReview, 'findOne', async () => ({ rating: 5, comment: 'Helpful' }));
  const response = res(); await submitReview(req, response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.creditsAwarded, 0);
  await assert.rejects(submitReview({ ...req, body: { rating: 4 } }, res()), { status: 409 });
  mock.restoreAll();
});
test('a new review credits 15 once and uses the same transaction for balance and ledger', async () => {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  let savedReview = null;
  let balance = 25;
  let entries = 0;
  mock.method(seekerDb, 'transaction', async (fn) => fn(transaction));
  mock.method(Booking, 'findOne', async () => ({ id: 'booking', seekerId: 'owner', expertId: 'expert', status: 'completed' }));
  mock.method(BookingReview, 'findOne', async () => savedReview);
  mock.method(BookingReview, 'create', async (data, options) => { assert.equal(options.transaction, transaction); savedReview = { id: 'review', ...data }; return savedReview; });
  mock.method(Seeker, 'findByPk', async (id, options) => {
    assert.equal(id, 'owner'); assert.equal(options.lock, 'UPDATE');
    return { id, credits: balance, update: async (data, options) => { assert.equal(options.transaction, transaction); balance = data.credits; } };
  });
  mock.method(SeekerCreditTransaction, 'create', async (data, options) => {
    assert.equal(options.transaction, transaction); assert.equal(data.amount, 15);
    assert.equal(data.balanceAfter, 40); assert.equal(data.reference, 'booking');
    assert.equal(data.source, 'booking_review'); entries++;
  });
  mock.method(Notification, 'findOrCreate', async () => [{ toJSON: () => ({}) }, false]);
  try {
    const first = res(); await submitReview(req, first);
    assert.equal(first.body.creditsAwarded, 15); assert.equal(first.body.creditBalance, 40);
    const retry = res(); await submitReview(req, retry);
    assert.equal(retry.body.creditsAwarded, 0); assert.equal(balance, 40); assert.equal(entries, 1);
  } finally { mock.restoreAll(); }
});
test('reading and replying cannot access another user records', async () => {
  mock.method(Booking, 'findOne', async ({ where }) => { assert.equal(where.seekerId, 'owner'); return null; });
  await assert.rejects(getBookingReview(req, res()), { status: 404 });
  mock.method(BookingReview, 'findOne', async ({ where }) => { assert.equal(where.expertId, 'owner'); return null; });
  await assert.rejects(replyToReview({ ...req, body: { reply: 'Thanks' } }, res()), { status: 404 });
  await assert.rejects(replyToReview({ ...req, body: { reply: '' } }, res()), { status: 422 });
  mock.restoreAll();
});

test('reject invalid categoryRatings and out-of-range recommendationScore before accessing storage', async () => {
  await assert.rejects(submitReview({ ...req, body: { rating: 5, categoryRatings: ['Poor'] } }, res()), { status: 422 });
  await assert.rejects(submitReview({ ...req, body: { rating: 5, categoryRatings: { unknownKey: 'Good' } } }, res()), { status: 422 });
  await assert.rejects(submitReview({ ...req, body: { rating: 5, categoryRatings: { expertise: 'Great' } } }, res()), { status: 422 });
  for (const recommendationScore of [-1, 11, 8.5, '9']) {
    await assert.rejects(submitReview({ ...req, body: { rating: 5, recommendationScore } }, res()), { status: 422 });
  }
});

test('submitReview persists optional categoryRatings and recommendationScore and supports idempotent retries', async () => {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  let savedReview = null;
  let balance = 10;
  let entries = 0;
  const payload = {
    rating: 5,
    comment: 'Very clear guidance',
    categoryRatings: {
      expertise: 'Excellent',
      communication: 'Good',
      punctuality: 'Excellent',
      valueForMoney: 'Good',
      clarityOfGuidance: 'Excellent',
      professionalism: null,
    },
    recommendationScore: 10,
  };

  mock.method(seekerDb, 'transaction', async (fn) => fn(transaction));
  mock.method(Booking, 'findOne', async () => ({ id: 'booking', seekerId: 'owner', expertId: 'expert', status: 'completed' }));
  mock.method(BookingReview, 'findOne', async () => savedReview);
  mock.method(BookingReview, 'create', async (data, options) => {
    assert.equal(options.transaction, transaction);
    assert.deepEqual(data.categoryRatings, {
      expertise: 'Excellent',
      communication: 'Good',
      punctuality: 'Excellent',
      valueForMoney: 'Good',
      clarityOfGuidance: 'Excellent',
    });
    assert.equal(data.recommendationScore, 10);
    savedReview = { id: 'review-2', ...data };
    return savedReview;
  });
  mock.method(Seeker, 'findByPk', async () => ({
    id: 'owner',
    credits: balance,
    update: async (data) => { balance = data.credits; },
  }));
  mock.method(SeekerCreditTransaction, 'create', async () => { entries++; });
  mock.method(Notification, 'findOrCreate', async () => [{ toJSON: () => ({}) }, false]);

  try {
    const first = res();
    await submitReview({ ...req, body: payload }, first);
    assert.equal(first.statusCode, 201);
    assert.equal(first.body.creditsAwarded, 15);
    assert.equal(first.body.review.recommendationScore, 10);

    const retry = res();
    await submitReview({ ...req, body: payload }, retry);
    assert.equal(retry.statusCode, 200);
    assert.equal(retry.body.creditsAwarded, 0);
    assert.equal(entries, 1);

    await assert.rejects(
      submitReview({ ...req, body: { ...payload, recommendationScore: 0 } }, res()),
      { status: 409 },
    );
  } finally {
    mock.restoreAll();
  }
});

test('submitReview accepts 0 recommendationScore boundary and empty categoryRatings normalized to null', async () => {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  let createdData = null;

  mock.method(seekerDb, 'transaction', async (fn) => fn(transaction));
  mock.method(Booking, 'findOne', async () => ({ id: 'booking-0', seekerId: 'owner', expertId: 'expert', status: 'completed' }));
  mock.method(BookingReview, 'findOne', async () => null);
  mock.method(BookingReview, 'create', async (data) => {
    createdData = data;
    return { id: 'review-0', ...data };
  });
  mock.method(Seeker, 'findByPk', async () => ({
    id: 'owner',
    credits: 0,
    update: async () => {},
  }));
  mock.method(SeekerCreditTransaction, 'create', async () => {});
  mock.method(Notification, 'findOrCreate', async () => [{ toJSON: () => ({}) }, false]);

  try {
    const out = res();
    await submitReview({
      ...req,
      body: { rating: 2, comment: '', categoryRatings: { expertise: null }, recommendationScore: 0 },
    }, out);
    assert.equal(out.statusCode, 201);
    assert.equal(createdData.categoryRatings, null);
    assert.equal(createdData.recommendationScore, 0);
  } finally {
    mock.restoreAll();
  }
});

test('expertReviews enriches seeker avatar, professionalTitle, booking consultationType, structured feedback, and limit', async () => {
  let capturedFindAndCountAllOptions = null;
  let capturedSeekerOptions = null;

  const mockRows = [
    {
      id: 'rev-1',
      bookingId: 'bk-1',
      seekerId: 'seeker-1',
      expertId: 'expert-1',
      rating: 5,
      comment: 'Super insightful session',
      categoryRatings: { expertise: 'Excellent', communication: 'Good' },
      recommendationScore: 10,
      reply: null,
      repliedAt: null,
      createdAt: '2026-11-28T10:00:00.000Z',
      booking: { subject: 'SaaS GTM Strategy', consultationType: 'video' },
      toJSON() {
        return { ...this };
      },
    },
    {
      id: 'rev-2',
      bookingId: 'bk-2',
      seekerId: 'seeker-2',
      expertId: 'expert-1',
      rating: 4,
      comment: '',
      categoryRatings: null,
      recommendationScore: null,
      reply: 'Thank you!',
      repliedAt: '2026-11-28T11:00:00.000Z',
      createdAt: '2026-11-28T09:00:00.000Z',
      booking: { subject: 'Tax Filing', consultationType: 'text' },
      toJSON() {
        return { ...this };
      },
    },
  ];

  mock.method(BookingReview, 'findAndCountAll', async (options) => {
    capturedFindAndCountAllOptions = options;
    return { rows: mockRows, count: 2 };
  });

  mock.method(Seeker, 'findAll', async (options) => {
    capturedSeekerOptions = options;
    return [
      {
        id: 'seeker-1',
        fullName: 'Ananya Verma',
        profilePhotoSrc: '/uploads/profile-ananya.png',
        onboardingMetadata: { professionalTitle: '  Product Manager at Fintech  ' },
      },
      {
        id: 'seeker-2',
        fullName: 'Rohan Mehta',
        profilePhotoSrc: null,
        onboardingMetadata: { professionalTitle: '   ' },
      },
    ];
  });

  mock.method(BookingReview, 'findAll', async () => [
    { rating: 5, createdAt: '2026-11-28T10:00:00.000Z', repliedAt: null },
    { rating: 4, createdAt: '2026-11-28T09:00:00.000Z', repliedAt: '2026-11-28T11:00:00.000Z' },
  ]);

  try {
    const out = res();
    await expertReviews(
      {
        user: { id: 'expert-1' },
        query: { page: '1', limit: '3', filter: 'all', sort: 'recent' },
      },
      out,
    );

    assert.equal(capturedFindAndCountAllOptions.limit, 3);
    assert.equal(capturedFindAndCountAllOptions.offset, 0);
    assert.deepEqual(capturedFindAndCountAllOptions.include[0].attributes, ['subject', 'consultationType']);
    assert.deepEqual(capturedSeekerOptions.attributes, ['id', 'fullName', 'profilePhotoSrc', 'onboardingMetadata']);

    assert.equal(out.body.pagination.limit, 3);
    assert.equal(out.body.items.length, 2);

    const first = out.body.items[0];
    assert.equal(first.clientName, 'Ananya Verma');
    assert.equal(first.clientAvatar, '/uploads/profile-ananya.png');
    assert.equal(first.clientProfessionalTitle, 'Product Manager at Fintech');
    assert.equal(first.sessionTitle, 'SaaS GTM Strategy');
    assert.equal(first.consultationType, 'video');
    assert.deepEqual(first.categoryRatings, { expertise: 'Excellent', communication: 'Good' });
    assert.equal(first.recommendationScore, 10);
    assert.deepEqual(first.seeker, {
      id: 'seeker-1',
      fullName: 'Ananya Verma',
      profilePhotoSrc: '/uploads/profile-ananya.png',
      professionalTitle: 'Product Manager at Fintech',
    });

    const second = out.body.items[1];
    assert.equal(second.clientName, 'Rohan Mehta');
    assert.equal(second.clientAvatar, null);
    assert.equal(second.clientProfessionalTitle, null);
    assert.equal(second.sessionTitle, 'Tax Filing');
    assert.equal(second.consultationType, 'text');
    assert.equal(second.categoryRatings, null);
    assert.equal(second.recommendationScore, null);
    assert.deepEqual(second.seeker, {
      id: 'seeker-2',
      fullName: 'Rohan Mehta',
      profilePhotoSrc: null,
      professionalTitle: null,
    });
    assert.equal(out.body.summary.recommendationPercent, null);
    assert.equal(out.body.npsSummary.totalResponses, 0);
    assert.equal(out.body.npsSummary.npsPercent, null);
  } finally {
    mock.restoreAll();
  }
});

test('expertReviews computes categoryInsights and all-time npsSummary across positive, negative, and zero-response sets', async () => {
  mock.method(BookingReview, 'findAndCountAll', async () => ({ rows: [], count: 0 }));
  mock.method(Seeker, 'findAll', async () => []);

  let mockStats = [
    {
      rating: 5,
      categoryRatings: {
        expertise: 'Excellent', // 4
        communication: 'Good', // 3
        punctuality: 'Average', // 2
        valueForMoney: 'Poor', // 1
      },
      recommendationScore: 10, // promoter
      createdAt: '2026-11-28T10:00:00.000Z',
      repliedAt: null,
    },
    {
      rating: 4,
      categoryRatings: {
        expertise: 'Good', // 3 -> avg 3.5 -> Excellent
        communication: 'Average', // 2 -> avg 2.5 -> Good
        punctuality: 'Poor', // 1 -> avg 1.5 -> Average
        valueForMoney: 'Poor', // 1 -> avg 1 -> Poor
      },
      recommendationScore: 8, // passive
      createdAt: '2026-11-27T10:00:00.000Z',
      repliedAt: null,
    },
    {
      rating: 2,
      categoryRatings: null,
      recommendationScore: 4, // detractor
      createdAt: '2026-10-15T10:00:00.000Z',
      repliedAt: null,
    },
    {
      rating: 3,
      categoryRatings: null,
      recommendationScore: null,
      createdAt: '2026-10-10T10:00:00.000Z',
      repliedAt: null,
    },
  ];

  mock.method(BookingReview, 'findAll', async () => mockStats);

  try {
    const out = res();
    await expertReviews({ user: { id: 'expert-1' }, query: {} }, out);

    assert.deepEqual(out.body.categoryInsights, [
      { key: 'expertise', label: 'Expertise', count: 2, avgScore: 3.5, maxScore: 4, ratingLabel: 'Excellent' },
      { key: 'communication', label: 'Communication', count: 2, avgScore: 2.5, maxScore: 4, ratingLabel: 'Good' },
      { key: 'punctuality', label: 'Punctuality', count: 2, avgScore: 1.5, maxScore: 4, ratingLabel: 'Average' },
      { key: 'valueForMoney', label: 'Value for Money', count: 2, avgScore: 1, maxScore: 4, ratingLabel: 'Poor' },
      { key: 'clarityOfGuidance', label: 'Clarity of Guidance', count: 0, avgScore: null, maxScore: 4, ratingLabel: null },
      { key: 'professionalism', label: 'Professionalism', count: 0, avgScore: null, maxScore: 4, ratingLabel: null },
    ]);

    assert.deepEqual(out.body.npsSummary, {
      totalResponses: 3,
      promotersCount: 1,
      passivesCount: 1,
      detractorsCount: 1,
      promotersPercent: 33,
      passivesPercent: 33,
      detractorsPercent: 33,
      npsPercent: 0,
      avgRecommendationScore: 7.33,
    });
    assert.equal(out.body.summary.recommendationPercent, 0);

    // Negative NPS case (2 detractors, 0 promoters -> -100)
    mockStats = [
      { rating: 1, categoryRatings: null, recommendationScore: 0, createdAt: '2026-11-28T10:00:00.000Z', repliedAt: null },
      { rating: 2, categoryRatings: null, recommendationScore: 6, createdAt: '2026-11-28T10:00:00.000Z', repliedAt: null },
    ];
    const negOut = res();
    await expertReviews({ user: { id: 'expert-1' }, query: {} }, negOut);
    assert.equal(negOut.body.npsSummary.npsPercent, -100);
    assert.equal(negOut.body.npsSummary.detractorsPercent, 100);
    assert.equal(negOut.body.summary.recommendationPercent, -100);
  } finally {
    mock.restoreAll();
  }
});
