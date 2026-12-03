import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  Availability,
  Booking,
  Credential,
  Expert,
  ExpertSampleAnswer,
  ExpertSession,
  Notification,
} = await import('../models/index.js');
const { getProfile } = await import('./expertController.js');
const { exportAccountData } = await import('./expertAccountController.js');

function mockRes() {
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

test('GET /api/expert/me exposes sampleAnswersSummary eligible=false before approval', async (t) => {
  let queriedSampleAnswers = false;
  t.mock.method(Expert, 'findByPk', async () => ({
    id: 'exp-pending',
    status: 'pending_review',
    onboardingStep: 'success',
    isBlacklisted: false,
    toJSON() {
      return {
        id: this.id,
        status: this.status,
        onboardingStep: this.onboardingStep,
        isBlacklisted: this.isBlacklisted,
      };
    },
  }));
  t.mock.method(ExpertSampleAnswer, 'findAll', async () => {
    queriedSampleAnswers = true;
    return [];
  });

  const res = mockRes();
  await getProfile({ user: { id: 'exp-pending' } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(queriedSampleAnswers, false);
  assert.deepEqual(res.body.sampleAnswersSummary, {
    eligible: false,
    publishedCount: 0,
    draftCount: 0,
    suggestedCount: 0,
    maxPublished: 5,
    remainingPublishSlots: 0,
    maxQuestions: 7,
    completed: false,
  });
});

test('GET /api/expert/me exposes sampleAnswersSummary counts and onboardingComplete for approved/active experts', async (t) => {
  let expertStatus = 'approved';
  let rows = [];

  t.mock.method(Expert, 'findByPk', async () => ({
    id: 'exp-live',
    status: expertStatus,
    onboardingStep: 'category',
    isBlacklisted: false,
    toJSON() {
      return {
        id: this.id,
        status: this.status,
        onboardingStep: this.onboardingStep,
        isBlacklisted: this.isBlacklisted,
      };
    },
  }));
  t.mock.method(ExpertSampleAnswer, 'findAll', async () => rows);

  // Newly approved with 0 answers
  const resZero = mockRes();
  await getProfile({ user: { id: 'exp-live' } }, resZero);
  assert.equal(resZero.statusCode, 200);
  assert.equal(resZero.body.onboardingComplete, true);
  assert.deepEqual(resZero.body.sampleAnswersSummary, {
    eligible: true,
    publishedCount: 0,
    draftCount: 0,
    suggestedCount: 0,
    maxPublished: 5,
    remainingPublishSlots: 5,
    maxQuestions: 7,
    completed: false,
  });

  // Active expert with 2 published, 1 draft, 4 suggested
  expertStatus = 'active';
  rows = [
    { id: '1', answer: 'Published answer 1 text.', isPublished: true },
    { id: '2', answer: 'Published answer 2 text.', isPublished: true },
    { id: '3', answer: 'Draft answer text.', isPublished: false },
    { id: '4', answer: null, isPublished: false },
    { id: '5', answer: null, isPublished: false },
    { id: '6', answer: null, isPublished: false },
    { id: '7', answer: null, isPublished: false },
  ];

  const resActive = mockRes();
  await getProfile({ user: { id: 'exp-live' } }, resActive);
  assert.equal(resActive.statusCode, 200);
  assert.equal(resActive.body.onboardingComplete, true);
  assert.deepEqual(resActive.body.sampleAnswersSummary, {
    eligible: true,
    publishedCount: 2,
    draftCount: 1,
    suggestedCount: 4,
    maxPublished: 5,
    remainingPublishSlots: 3,
    maxQuestions: 7,
    completed: true,
  });
});

test('GET /api/expert/account/export includes sampleAnswers', async (t) => {
  const sampleAnswerRows = [
    { id: 'sa-1', question: 'Q1?', answer: 'Answer 1 text here.', isPublished: true },
  ];

  t.mock.method(Expert, 'findByPk', async () => ({
    id: 'exp-export',
    toJSON() {
      return { id: this.id, email: 'expert@example.com' };
    },
  }));
  t.mock.method(Credential, 'findAll', async () => []);
  t.mock.method(Availability, 'findAll', async () => []);
  t.mock.method(ExpertSampleAnswer, 'findAll', async () => sampleAnswerRows);
  t.mock.method(ExpertSession, 'findAll', async () => []);
  t.mock.method(Notification, 'findAll', async () => []);
  t.mock.method(Booking, 'findAll', async () => []);

  const res = mockRes();
  await exportAccountData({ user: { id: 'exp-export' } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.sampleAnswers, sampleAnswerRows);
});
