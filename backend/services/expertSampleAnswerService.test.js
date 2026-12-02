import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

const { Expert, ExpertSampleAnswer, expertDb } = await import('../models/index.js');
const {
  clearExpertSampleAnswer,
  createExpertSampleAnswer,
  getExpertSampleAnswers,
  getExpertSampleAnswersSummary,
  isExpertEligibleForSampleAnswers,
  setExpertSampleAnswerPublishStatus,
  updateExpertSampleAnswer,
} = await import('./expertSampleAnswerService.js');

const SEVEN_QUESTIONS = [
  'How should I prepare before our session so we can solve my challenge?',
  'What are the most common mistakes founders make in fundraising?',
  'When is the right time to raise a pre-seed round versus bootstrapping?',
  'How should I structure my cap table before institutional investors?',
  'What metrics matter most in a seed pitch deck narrative?',
  'How do I avoid unfavorable liquidation preference clauses?',
  'What 30-day roadmap should I follow before opening investor outreach?',
];

function createRow(data, store) {
  const row = {
    id: data.id,
    expertId: data.expertId,
    question: data.question,
    answer: data.answer ?? null,
    isPublished: Boolean(data.isPublished),
    source: data.source || 'ai',
    sortOrder: data.sortOrder ?? 0,
    publishedAt: data.publishedAt ?? null,
    createdAt: data.createdAt || new Date('2026-12-01T10:00:00.000Z'),
    updatedAt: data.updatedAt || new Date('2026-12-01T10:00:00.000Z'),
    async save() {
      row.updatedAt = new Date();
      return row;
    },
  };
  store.push(row);
  return row;
}

function setupStoreMocks(t, expertRecord, initialRows = []) {
  const store = [...initialRows];
  const tx = { LOCK: { UPDATE: 'UPDATE' } };
  let bulkCreateCount = 0;

  t.mock.method(expertDb, 'transaction', async (fn) => fn(tx));
  t.mock.method(Expert, 'findByPk', async (id) => (
    id === expertRecord.id ? expertRecord : null
  ));
  t.mock.method(ExpertSampleAnswer, 'findAll', async (options = {}) => {
    const expertId = options?.where?.expertId;
    return store
      .filter((row) => row.expertId === expertId)
      .sort((a, b) => (a.sortOrder - b.sortOrder) || (new Date(a.createdAt) - new Date(b.createdAt)));
  });
  t.mock.method(ExpertSampleAnswer, 'count', async (options = {}) => {
    const where = options?.where || {};
    return store.filter((row) => {
      if (where.expertId && row.expertId !== where.expertId) return false;
      if (where.isPublished !== undefined && row.isPublished !== where.isPublished) return false;
      if (where.id && typeof where.id === 'object') {
        const excluded = Object.getOwnPropertySymbols(where.id).map((sym) => where.id[sym]);
        if (excluded.includes(row.id)) return false;
      }
      return true;
    }).length;
  });
  t.mock.method(ExpertSampleAnswer, 'findOne', async (options = {}) => {
    const where = options?.where || {};
    return store.find((row) => row.id === where.id && row.expertId === where.expertId) || null;
  });
  t.mock.method(ExpertSampleAnswer, 'bulkCreate', async (items) => {
    bulkCreateCount += 1;
    return items.map((item, idx) => createRow({ ...item, id: `q-${store.length + idx + 1}` }, store));
  });

  return { store, getBulkCreateCount: () => bulkCreateCount };
}

test('isExpertEligibleForSampleAnswers allows only approved/active non-blacklisted experts', () => {
  assert.equal(isExpertEligibleForSampleAnswers({ status: 'approved', isBlacklisted: false }), true);
  assert.equal(isExpertEligibleForSampleAnswers({ status: 'active', isBlacklisted: false }), true);
  assert.equal(isExpertEligibleForSampleAnswers({ status: 'approved', isBlacklisted: true }), false);
  for (const status of ['draft', 'pending_review', 'in_review', 'on_hold', 'rejected', 'suspended']) {
    assert.equal(isExpertEligibleForSampleAnswers({ status, isBlacklisted: false }), false);
  }
});

test('getExpertSampleAnswers rejects unapproved experts with EXPERT_NOT_APPROVED', async (t) => {
  setupStoreMocks(t, { id: 'exp-draft', status: 'pending_review', isBlacklisted: false });
  await assert.rejects(
    getExpertSampleAnswers('exp-draft'),
    { message: 'EXPERT_NOT_APPROVED' },
  );
});

test('getExpertSampleAnswers initializes 7 questions on first visit and reuses persisted rows afterwards', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async () => {
    throw new Error('offline');
  };

  const expert = {
    id: 'exp-1',
    status: 'approved',
    isBlacklisted: false,
    category: 'Startup & Fundraising',
    skills: ['Fundraising', 'Cap Tables'],
    focusAreas: ['English', 'Pitch Decks'],
    onboardingMetadata: { languages: ['English'] },
  };
  const { store, getBulkCreateCount } = setupStoreMocks(t, expert);

  const first = await getExpertSampleAnswers('exp-1');
  assert.equal(getBulkCreateCount(), 1);
  assert.equal(first.answers.length, 0);
  assert.equal(first.suggestedQuestions.length, 7);
  assert.deepEqual(first.summary, {
    eligible: true,
    publishedCount: 0,
    draftCount: 0,
    suggestedCount: 7,
    maxPublished: 5,
    remainingPublishSlots: 5,
    maxQuestions: 7,
    completed: false,
  });

  const second = await getExpertSampleAnswers('exp-1');
  assert.equal(getBulkCreateCount(), 1);
  assert.equal(second.suggestedQuestions.length, 7);
  assert.equal(store.length, 7);
});

test('getExpertSampleAnswers prevents duplicate insertion when rows are inserted concurrently before lock', async (t) => {
  const expert = {
    id: 'exp-race',
    status: 'active',
    isBlacklisted: false,
    category: 'Career & Jobs',
    skills: ['Resume Review'],
  };
  const { store, getBulkCreateCount } = setupStoreMocks(t, expert);

  let countCalls = 0;
  t.mock.method(ExpertSampleAnswer, 'count', async () => {
    countCalls += 1;
    if (countCalls === 1 && store.length === 0) {
      SEVEN_QUESTIONS.forEach((question, index) => {
        createRow({ id: `race-${index + 1}`, expertId: 'exp-race', question, sortOrder: index }, store);
      });
    }
    return store.length;
  });

  const result = await getExpertSampleAnswers('exp-race');
  assert.equal(getBulkCreateCount(), 0);
  assert.equal(result.suggestedQuestions.length, 7);
});

test('full sample answer lifecycle: create, enforce 5-publish cap, unpublish, swap, edit with locked question, and clear', async (t) => {
  const expert = { id: 'exp-flow', status: 'approved', isBlacklisted: false };
  const seedRows = [];
  const { store } = setupStoreMocks(t, expert, seedRows);
  SEVEN_QUESTIONS.forEach((question, idx) => {
    createRow({ id: `q-${idx + 1}`, expertId: 'exp-flow', question, sortOrder: idx }, store);
  });

  // Rejects custom question without questionId
  await assert.rejects(
    createExpertSampleAnswer('exp-flow', { question: 'My custom question?', answer: 'A'.repeat(40) }),
    { message: 'INVALID_SAMPLE_QUESTION' },
  );

  // Rejects unknown or unowned questionId
  await assert.rejects(
    createExpertSampleAnswer('exp-flow', { questionId: 'other-expert-q', answer: 'A'.repeat(40) }),
    { message: 'SAMPLE_ANSWER_NOT_FOUND' },
  );

  // Rejects short or overly long answers
  await assert.rejects(
    createExpertSampleAnswer('exp-flow', { questionId: 'q-1', answer: 'Too short' }),
    { message: 'INVALID_SAMPLE_ANSWER' },
  );
  await assert.rejects(
    createExpertSampleAnswer('exp-flow', { questionId: 'q-1', answer: 'x'.repeat(1001) }),
    { message: 'INVALID_SAMPLE_ANSWER' },
  );

  // Publish 5 answers
  for (let i = 1; i <= 5; i += 1) {
    const saved = await createExpertSampleAnswer('exp-flow', {
      questionId: `q-${i}`,
      answer: `Detailed actionable sample answer number ${i} for prospective seekers.`,
      isPublished: true,
    });
    assert.equal(saved.created, true);
    assert.equal(saved.sampleAnswer.isPublished, true);
    assert.equal(saved.summary.publishedCount, i);
    assert.equal(saved.summary.completed, true);
  }

  // Publishing 6th via POST, PUT, or PATCH fails with SAMPLE_ANSWER_LIMIT_REACHED
  await assert.rejects(
    createExpertSampleAnswer('exp-flow', {
      questionId: 'q-6',
      answer: 'Sixth answer trying to publish immediately should fail cap.',
      isPublished: true,
    }),
    { message: 'SAMPLE_ANSWER_LIMIT_REACHED' },
  );

  // Saving 6th as unpublished draft succeeds
  const draft6 = await createExpertSampleAnswer('exp-flow', {
    questionId: 'q-6',
    answer: 'Sixth answer saved safely as an unpublished draft for later.',
    isPublished: false,
  });
  assert.equal(draft6.sampleAnswer.isPublished, false);
  assert.equal(draft6.summary.publishedCount, 5);
  assert.equal(draft6.summary.draftCount, 1);
  assert.equal(draft6.summary.suggestedCount, 1);

  await assert.rejects(
    setExpertSampleAnswerPublishStatus('exp-flow', 'q-6', { isPublished: true }),
    { message: 'SAMPLE_ANSWER_LIMIT_REACHED' },
  );
  await assert.rejects(
    updateExpertSampleAnswer('exp-flow', 'q-6', {
      answer: 'Updated sixth answer still blocked from publishing at cap.',
      isPublished: true,
    }),
    { message: 'SAMPLE_ANSWER_LIMIT_REACHED' },
  );

  // Publishing an already-published row is idempotent even at 5/5
  const idempotent = await setExpertSampleAnswerPublishStatus('exp-flow', 'q-1', { isPublished: true });
  assert.equal(idempotent.sampleAnswer.isPublished, true);
  assert.equal(idempotent.summary.publishedCount, 5);

  // Publishing an unanswered suggestion fails with SAMPLE_ANSWER_REQUIRED
  await assert.rejects(
    setExpertSampleAnswerPublishStatus('exp-flow', 'q-7', { isPublished: true }),
    { message: 'SAMPLE_ANSWER_REQUIRED' },
  );

  // Editing an already-published answer preserves its locked question text even if question is sent in payload
  const updated = await updateExpertSampleAnswer('exp-flow', 'q-1', {
    question: 'Attempted question override should be ignored?',
    answer: 'Refined answer for question 1 while keeping it published.',
  });
  assert.equal(updated.sampleAnswer.question, SEVEN_QUESTIONS[0]);
  assert.equal(updated.sampleAnswer.answer, 'Refined answer for question 1 while keeping it published.');
  assert.equal(updated.sampleAnswer.isPublished, true);

  // Unpublish q-2: preserves answer as draft and frees 1 slot so q-6 can be published
  const unpublished = await setExpertSampleAnswerPublishStatus('exp-flow', 'q-2', { isPublished: false });
  assert.equal(unpublished.sampleAnswer.isPublished, false);
  assert.equal(unpublished.sampleAnswer.publishedAt, null);
  assert.match(unpublished.sampleAnswer.answer, /Detailed actionable sample answer number 2/);
  assert.equal(unpublished.summary.publishedCount, 4);
  assert.equal(unpublished.summary.draftCount, 2);

  const published6 = await setExpertSampleAnswerPublishStatus('exp-flow', 'q-6', { isPublished: true });
  assert.equal(published6.sampleAnswer.isPublished, true);
  assert.equal(published6.summary.publishedCount, 5);
  assert.equal(published6.summary.draftCount, 1);

  // Clearing (DELETE) q-6 resets it back to unanswered suggestion without removing it from the 7-question pool
  const cleared = await clearExpertSampleAnswer('exp-flow', 'q-6');
  assert.equal(cleared.clearedId, 'q-6');
  assert.equal(cleared.suggestedQuestion.question, SEVEN_QUESTIONS[5]);
  assert.equal(cleared.summary.publishedCount, 4);
  assert.equal(cleared.summary.draftCount, 1);
  assert.equal(cleared.summary.suggestedCount, 2);

  const summary = await getExpertSampleAnswersSummary(expert);
  assert.equal(summary.publishedCount, 4);
  assert.equal(summary.completed, true);
});
