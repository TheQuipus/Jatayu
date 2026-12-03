import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

const mockBookings = [];
const mockCredits = [];
const mockLifecycle = [];
const mockSupport = [];
let rejectBookings = false;

await mock.module('../../models/index.js', {
  namedExports: {
    Admin: { findAll: async () => [{ id: 'admin-1', fullName: 'Quipus Admin' }] },
    Booking: {
      findAll: async () => {
        if (rejectBookings) throw new Error('Bookings query failed');
        return mockBookings;
      },
    },
    BookingExtension: { findAll: async () => [] },
    BookingPayment: { findAll: async () => [] },
    BookingReview: { findAll: async () => [] },
    SeekerCreditTransaction: { findAll: async () => mockCredits },
    SeekerLifecycleEvent: {
      findAll: async () => mockLifecycle,
      findOrCreate: async ({ defaults }) => [defaults, true],
      create: async (d) => d,
    },
    SupportTicket: { findAll: async () => mockSupport },
  },
});

const { getSeekerFullTimeline } = await import('./seekerTimelineService.js');

test('builds complete seeker timeline with exact onboarding credit timestamps, Onboarding Completed, sessions, and wallet ledger', async () => {
  rejectBookings = false;
  mockBookings.length = 0;
  mockCredits.length = 0;
  mockLifecycle.length = 0;
  mockSupport.length = 0;

  const seeker = {
    id: 'seek-1',
    fullName: 'Nikhil Nalla',
    email: 'nikhil@example.com',
    phone: '9014431915',
    isEmailVerified: true,
    isPhoneVerified: true,
    status: 'active',
    category: 'career-work',
    topics: ['Leadership'],
    needsText: 'Career roadmap review',
    selectedFormats: ['video'],
    selectedBudget: 'standard',
    selectedLanguages: ['English'],
    createdAt: '2026-11-19T08:00:00.000Z',
    termsAcceptedAt: '2026-11-19T08:15:00.000Z',
    onboardingCompletedAt: '2026-11-19T08:15:00.000Z',
  };

  mockCredits.push(
    {
      id: 'tx-onb-cat',
      amount: 5,
      balanceAfter: 5,
      source: 'onboarding',
      reference: 'category',
      description: 'Completed category onboarding step',
      createdAt: '2026-11-19T08:02:00.000Z',
    },
    {
      id: 'tx-admin',
      amount: 50,
      balanceAfter: 55,
      source: 'admin_adjustment',
      reference: 'ref-1',
      description: 'Welcome bonus',
      metadata: { adminId: 'admin-1' },
      createdAt: '2026-11-20T09:00:00.000Z',
    },
    {
      id: 'tx-book',
      amount: -20,
      balanceAfter: 35,
      source: 'booking',
      reference: 'b-1',
      description: 'Credits applied to expert booking',
      metadata: { bookingId: 'b-1' },
      createdAt: '2026-11-21T10:00:00.000Z',
    },
  );

  mockBookings.push({
    id: 'b-1',
    seekerId: 'seek-1',
    expertId: 'exp-1',
    expertName: 'Dr. Tanaya',
    subject: 'Career Strategy',
    consultationType: 'video',
    status: 'completed',
    paymentStatus: 'paid',
    totalAmount: 150000,
    creditsUsed: 20,
    expertRequestedAt: '2026-11-21T10:00:00.000Z',
    confirmedAt: '2026-11-21T10:15:00.000Z',
    expertRespondedAt: '2026-11-21T10:15:00.000Z',
    scheduledEndAt: '2026-11-22T11:00:00.000Z',
    payments: [{ id: 'pay-1', provider: 'razorpay', amount: 150000, paidAt: '2026-11-21T10:00:05.000Z' }],
    review: { id: 'rev-1', rating: 5, comment: 'Very insightful', createdAt: '2026-11-22T11:05:00.000Z' },
  });

  mockLifecycle.push({
    id: 'life-1',
    category: 'account',
    eventType: 'account_suspended',
    title: 'Account Suspended',
    badgeLabel: 'SUSPENDED',
    description: 'Suspended by admin',
    actorType: 'admin',
    actorName: 'Quipus Admin',
    actorRole: 'Admin',
    occurredAt: '2026-11-25T12:00:00.000Z',
  });

  const timeline = await getSeekerFullTimeline(seeker);
  assert.equal(timeline.warnings.length, 0);

  const completedMilestone = timeline.items.find((i) => i.eventType === 'onboarding_completed');
  assert.ok(completedMilestone);
  assert.equal(completedMilestone.title, 'Onboarding Completed');

  const catStep = timeline.items.find((i) => i.id === 'seeker:step:category:submitted');
  assert.equal(catStep.timestamp, '2026-11-19T08:02:00.000Z');

  const adminTx = timeline.items.find((i) => i.id === 'credit:tx-admin');
  assert.equal(adminTx.actor.name, 'Quipus Admin');
  assert.equal(adminTx.amountDisplay, '+50 credits');

  assert.equal(timeline.items[0].eventType, 'account_suspended');
  assert.ok(timeline.counts.onboarding > 0);
  assert.ok(timeline.counts.wallet >= 4);
  assert.ok(timeline.counts.sessions >= 4);
  assert.equal(timeline.counts.account, 1);
});

test('flags onboarding dropout and tolerates booking query failures', async () => {
  rejectBookings = true;
  mockCredits.length = 0;
  mockLifecycle.length = 0;

  const dropoutSeeker = {
    id: 'seek-drop',
    fullName: 'Drop User',
    email: 'drop@example.com',
    isEmailVerified: true,
    isPhoneVerified: false,
    status: 'draft',
    onboardingStep: 'needs',
    category: 'career-work',
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:05:00.000Z',
  };

  const timeline = await getSeekerFullTimeline(dropoutSeeker);
  assert.equal(timeline.warnings.length, 1);
  assert.ok(timeline.items.some((i) => i.eventType === 'dropout'));
  assert.ok(!timeline.items.some((i) => i.eventType === 'onboarding_completed'));
});

test('places Onboarding Completed before booked sessions even if onboardingCompletedAt/updatedAt is later', async () => {
  rejectBookings = false;
  mockBookings.length = 0;
  mockCredits.length = 0;
  mockLifecycle.length = 0;
  mockSupport.length = 0;

  const seeker = {
    id: 'seek-reordered',
    fullName: 'Nikhil Nalla',
    email: 'nikhil@example.com',
    isEmailVerified: true,
    status: 'active',
    category: 'career-work',
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-02T17:56:00.000Z',
    onboardingCompletedAt: '2026-12-02T17:56:00.000Z',
  };

  mockBookings.push({
    id: 'b-early',
    seekerId: 'seek-reordered',
    expertId: 'exp-1',
    expertName: 'N V H Nikhil',
    subject: 'Business',
    consultationType: 'group',
    status: 'completed',
    paymentStatus: 'paid',
    totalAmount: 2000,
    expertRequestedAt: '2026-12-02T12:25:00.000Z',
    scheduledEndAt: '2026-12-02T12:35:00.000Z',
  });

  const timeline = await getSeekerFullTimeline(seeker);
  const completedIdx = timeline.items.findIndex((i) => i.eventType === 'onboarding_completed');
  const bookedIdx = timeline.items.findIndex((i) => i.eventType === 'session_booked');
  assert.ok(completedIdx > bookedIdx, 'Onboarding Completed must appear chronologically before (lower in newest-first list than) Session Booked');
});

