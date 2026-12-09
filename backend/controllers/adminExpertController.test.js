import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const expertStore = new Map();
let revokedCalls = [];
let lifecycleCalls = [];

const makeExpertRecord = (overrides = {}) => {
  const record = {
    id: 'exp-1',
    applicationNumber: 'APP-1001',
    fullName: 'N V H Nikhil',
    email: 'nikhil@example.com',
    phone: '9876543210',
    status: 'approved',
    onboardingStep: 'success',
    submittedAt: '2026-01-01T10:00:00.000Z',
    approvedAt: '2026-01-02T10:00:00.000Z',
    closedAt: '2026-01-02T10:00:00.000Z',
    onboardingMetadata: { category: 'tech', skills: ['Node.js'] },
    isBlacklisted: false,
    updatedAt: '2026-01-02T10:00:00.000Z',
    createdAt: '2026-01-01T09:00:00.000Z',
    ...overrides,
    save: async function save() {
      expertStore.set(this.id, this);
      return this;
    },
    toJSON() {
      return { ...this };
    },
  };
  expertStore.set(record.id, record);
  return record;
};

mock.module('../models/index.js', {
  namedExports: {
    Expert: {
      findOne: async () => expertStore.get('exp-1') || null,
      findAndCountAll: async () => ({ rows: [], count: 0 }),
      findAll: async () => [],
    },
    Booking: { findAll: async () => [] },
    BookingReview: { findAll: async () => [] },
    Credential: {},
    Availability: {},
    Notification: {},
  },
});

mock.module('../services/expertSessionService.js', {
  namedExports: {
    revokeAndExpelExpertSessions: async (...args) => {
      revokedCalls.push(args);
    },
  },
});

mock.module('../services/expert/expertTimelineService.js', {
  namedExports: {
    getExpertFullTimeline: async () => ({ events: [], total: 0 }),
    recordExpertLifecycleEvent: async (evt) => {
      lifecycleCalls.push(evt);
    },
  },
});

const { updateAdminExpertStatus } = await import('./adminExpertController.js');

const createRes = () => ({
  statusCode: 200,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test('suspending and reactivating an approved expert restores status=approved and preserves progress', async () => {
  expertStore.clear();
  revokedCalls = [];
  lifecycleCalls = [];
  const expert = makeExpertRecord({ status: 'approved', onboardingStep: 'success' });

  const suspendRes = createRes();
  await updateAdminExpertStatus(
    { params: { expertId: 'exp-1' }, body: { status: 'suspended' }, admin: { id: 'adm-1', fullName: 'Admin' } },
    suspendRes,
  );
  assert.equal(suspendRes.statusCode, 200);
  assert.equal(expert.status, 'suspended');
  assert.equal(expert.onboardingMetadata.preSuspendStatus, 'approved');
  assert.ok(expert.onboardingMetadata.suspendedAt);
  assert.equal(revokedCalls.length, 1);
  assert.equal(revokedCalls[0][0], 'exp-1');
  assert.equal(revokedCalls[0][1], 'ACCOUNT_SUSPENDED');

  const reactivateRes = createRes();
  await updateAdminExpertStatus(
    { params: { expertId: 'exp-1' }, body: { status: 'active' }, admin: { id: 'adm-1', fullName: 'Admin' } },
    reactivateRes,
  );
  assert.equal(reactivateRes.statusCode, 200);
  assert.equal(expert.status, 'approved');
  assert.equal(expert.onboardingStep, 'success');
  assert.equal(expert.submittedAt, '2026-01-01T10:00:00.000Z');
  assert.equal(expert.approvedAt, '2026-01-02T10:00:00.000Z');
  assert.equal(expert.onboardingMetadata.category, 'tech');
  assert.equal(expert.onboardingMetadata.suspendedAt, undefined);
  assert.equal(expert.onboardingMetadata.preSuspendStatus, undefined);
  assert.equal(reactivateRes.body.expert.rawStatus, 'approved');
  assert.equal(reactivateRes.body.expert.status, 'active');
  assert.equal(lifecycleCalls.length, 2);
  assert.equal(lifecycleCalls[0].eventType, 'account_suspended');
  assert.equal(lifecycleCalls[1].eventType, 'account_reactivated');
});

test('suspending and reactivating an on_hold expert restores preSuspendStatus=on_hold', async () => {
  expertStore.clear();
  revokedCalls = [];
  lifecycleCalls = [];
  const expert = makeExpertRecord({ status: 'on_hold', approvedAt: null, closedAt: null, onboardingStep: 'review' });

  await updateAdminExpertStatus(
    { params: { expertId: 'exp-1' }, body: { status: 'suspended' }, admin: { id: 'adm-1' } },
    createRes(),
  );
  assert.equal(expert.status, 'suspended');
  assert.equal(expert.onboardingMetadata.preSuspendStatus, 'on_hold');

  await updateAdminExpertStatus(
    { params: { expertId: 'exp-1' }, body: { status: 'active' }, admin: { id: 'adm-1' } },
    createRes(),
  );
  assert.equal(expert.status, 'on_hold');
  assert.equal(expert.onboardingStep, 'review');
  assert.equal(expert.onboardingMetadata.preSuspendStatus, undefined);
});

