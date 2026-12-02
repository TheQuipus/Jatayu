import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

const { Expert, ExpertSampleAnswer, expertDb } = await import('../models/index.js');
const {
  createSampleAnswer,
  deleteSampleAnswer,
  getSampleAnswers,
  setSampleAnswerPublishStatus,
  updateSampleAnswer,
} = await import('./expertSampleAnswerController.js');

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

test('expertSampleAnswerController maps approval, validation, not-found, and limit errors to HTTP codes', async (t) => {
  const tx = { LOCK: { UPDATE: 'UPDATE' } };
  let expertRecord = { id: 'exp-ctrl', status: 'pending_review', isBlacklisted: false };
  const row = {
    id: 'sa-1',
    expertId: 'exp-ctrl',
    question: 'How do I scale an engineering team?',
    answer: null,
    isPublished: false,
    source: 'ai',
    sortOrder: 0,
    publishedAt: null,
    async save() { return this; },
  };

  t.mock.method(expertDb, 'transaction', async (fn) => fn(tx));
  t.mock.method(Expert, 'findByPk', async () => expertRecord);
  t.mock.method(ExpertSampleAnswer, 'findAll', async () => [row]);
  t.mock.method(ExpertSampleAnswer, 'findOne', async (opts) => (
    opts?.where?.id === 'sa-1' ? row : null
  ));
  t.mock.method(ExpertSampleAnswer, 'count', async () => 5);

  const unapprovedRes = mockRes();
  await getSampleAnswers({ user: { id: 'exp-ctrl' } }, unapprovedRes);
  assert.equal(unapprovedRes.statusCode, 403);
  assert.equal(unapprovedRes.body.code, 'EXPERT_NOT_APPROVED');

  expertRecord = { id: 'exp-ctrl', status: 'approved', isBlacklisted: false };

  const getRes = mockRes();
  await getSampleAnswers({ user: { id: 'exp-ctrl' } }, getRes);
  assert.equal(getRes.statusCode, 200);
  assert.equal(getRes.body.suggestedQuestions.length, 1);

  const invalidQRes = mockRes();
  await createSampleAnswer({ user: { id: 'exp-ctrl' }, body: { answer: 'A'.repeat(30) } }, invalidQRes);
  assert.equal(invalidQRes.statusCode, 422);
  assert.equal(invalidQRes.body.code, 'INVALID_SAMPLE_QUESTION');

  const limitRes = mockRes();
  await createSampleAnswer({
    user: { id: 'exp-ctrl' },
    body: { questionId: 'sa-1', answer: 'Valid detailed sample answer text.', isPublished: true },
  }, limitRes);
  assert.equal(limitRes.statusCode, 409);
  assert.equal(limitRes.body.code, 'SAMPLE_ANSWER_LIMIT_REACHED');

  const saveDraftRes = mockRes();
  await createSampleAnswer({
    user: { id: 'exp-ctrl' },
    body: { questionId: 'sa-1', answer: 'Valid detailed sample answer text.', isPublished: false },
  }, saveDraftRes);
  assert.equal(saveDraftRes.statusCode, 201);
  assert.equal(saveDraftRes.body.sampleAnswer.isPublished, false);

  const missingUpdateRes = mockRes();
  await updateSampleAnswer({
    user: { id: 'exp-ctrl' },
    params: { sampleAnswerId: 'missing-id' },
    body: { answer: 'Valid detailed sample answer text.' },
  }, missingUpdateRes);
  assert.equal(missingUpdateRes.statusCode, 404);
  assert.equal(missingUpdateRes.body.code, 'SAMPLE_ANSWER_NOT_FOUND');

  const badFlagRes = mockRes();
  await setSampleAnswerPublishStatus({
    user: { id: 'exp-ctrl' },
    params: { sampleAnswerId: 'sa-1' },
    body: { isPublished: 'yes' },
  }, badFlagRes);
  assert.equal(badFlagRes.statusCode, 422);
  assert.equal(badFlagRes.body.code, 'INVALID_PUBLISH_FLAG');

  const deleteRes = mockRes();
  await deleteSampleAnswer({
    user: { id: 'exp-ctrl' },
    params: { sampleAnswerId: 'sa-1' },
  }, deleteRes);
  assert.equal(deleteRes.statusCode, 200);
  assert.equal(deleteRes.body.clearedId, 'sa-1');
  assert.equal(row.answer, null);
});
