import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

const mockBookings = [];
const mockLifecycle = [];
const mockSupport = [];
let rejectBookings = false;

await mock.module('../../models/index.js', {
  namedExports: {
    Booking: {
      findAll: async () => {
        if (rejectBookings) throw new Error('seekerDb unreachable');
        return mockBookings;
      },
    },
    BookingExtension: { findAll: async () => [] },
    BookingPayment: { findAll: async () => [] },
    BookingReview: { findAll: async () => [] },
    DigilockerVerification: { findOne: async () => null },
    ExpertCalendarConnection: { findAll: async () => [] },
    ExpertLifecycleEvent: {
      findAll: async () => mockLifecycle,
      findOrCreate: async ({ defaults }) => [defaults, true],
      create: async (d) => d,
    },
    Seeker: { findAll: async () => [] },
    SupportTicket: { findAll: async () => mockSupport },
  },
});

const { getExpertFullTimeline } = await import('./expertTimelineService.js');

const baseExpert = {
  id: 'exp-1',
  fullName: 'N V H Nikhil',
  email: 'nikhil@example.com',
  phone: '9014431938',
  status: 'approved',
  onboardingStep: 'success',
  createdAt: '2026-10-20T10:00:00.000Z',
  submittedAt: '2026-10-21T10:00:00.000Z',
  approvedAt: '2026-10-28T12:00:00.000Z',
  onboardingMetadata: {
    sectionAuditLogs: [
      {
        id: 'audit-cat-1',
        sectionId: 'category',
        sectionTitle: 'Category & Skills',
        action: 'approve',
        badgeLabel: 'APPROVED',
        note: 'Looks good',
        actor: { name: 'Rahul Sharma', role: 'Super Admin' },
        timestamp: '2026-10-22T09:00:00.000Z',
      },
      {
        id: 'audit-approved-1',
        sectionId: 'application',
        sectionTitle: 'Application Overall',
        action: 'approved',
        badgeLabel: 'APPROVED',
        note: 'Welcome aboard',
        actor: { name: 'Rahul Sharma', role: 'Super Admin' },
        timestamp: '2026-10-28T12:00:00.000Z',
      },
    ],
  },
};

test('includes pre-approval logs, single Application Approved, and post-approval session/wallet events without collapsing duplicates', async () => {
  rejectBookings = false;
  mockBookings.length = 0;
  mockLifecycle.length = 0;
  mockSupport.length = 0;

  mockBookings.push(
    {
      id: 'b-1',
      expertId: 'exp-1',
      seekerId: 's-1',
      expertName: 'N V H Nikhil',
      seeker: { id: 's-1', fullName: 'Aarav' },
      subject: 'Career Guidance',
      consultationType: 'video',
      status: 'completed',
      paymentStatus: 'paid',
      consultationFee: 150000,
      expertRequestedAt: '2026-11-01T10:00:00.000Z',
      confirmedAt: '2026-11-01T10:15:00.000Z',
      expertRespondedAt: '2026-11-01T10:15:00.000Z',
      scheduledEndAt: '2026-11-02T11:00:00.000Z',
      payments: [{ provider: 'razorpay', razorpayPaymentId: 'pay_1' }],
      extension: { id: 'ext-1', status: 'paid', approvedMinutes: 15, consultationFee: 50000, paidAt: '2026-11-02T10:55:00.000Z' },
      review: { id: 'rev-1', rating: 5, comment: 'Great session', createdAt: '2026-11-02T11:05:00.000Z' },
    },
    {
      id: 'b-2',
      expertId: 'exp-1',
      seekerId: 's-2',
      expertName: 'N V H Nikhil',
      seeker: { id: 's-2', fullName: 'Meera' },
      subject: 'Portfolio Review',
      consultationType: 'text',
      status: 'confirmed',
      paymentStatus: 'paid',
      consultationFee: 100000,
      expertRequestedAt: '2026-11-03T09:00:00.000Z',
      confirmedAt: '2026-11-03T09:10:00.000Z',
      expertRespondedAt: '2026-11-03T09:10:00.000Z',
      payments: [{ provider: 'razorpay' }],
    },
    {
      id: 'b-3',
      expertId: 'exp-1',
      seekerId: 's-3',
      expertName: 'N V H Nikhil',
      seeker: { id: 's-3', fullName: 'Rohan' },
      subject: 'Urgent Call',
      consultationType: 'video',
      status: 'declined',
      paymentStatus: 'refunded',
      consultationFee: 150000,
      expertRequestedAt: '2026-11-04T09:00:00.000Z',
      expertRespondedAt: '2026-11-04T09:30:00.000Z',
      declineReasonCode: 'scheduling_conflict',
      declineReasonNotes: 'Travelling',
      payments: [{ provider: 'razorpay', refundStatus: 'refunded', refundedAmount: 150000, refundedAt: '2026-11-04T09:35:00.000Z' }],
    },
  );

  mockLifecycle.push({
    id: 'life-1',
    category: 'account',
    eventType: 'account_suspended',
    title: 'Account Suspended',
    badgeLabel: 'SUSPENDED',
    description: 'Suspended by admin',
    actorType: 'admin',
    actorName: 'Quipus',
    actorRole: 'Admin',
    occurredAt: '2026-11-05T12:00:00.000Z',
  });

  const timeline = await getExpertFullTimeline(baseExpert);
  assert.equal(timeline.warnings.length, 0);

  const approvals = timeline.items.filter((i) => i.eventType === 'application_approved');
  assert.equal(approvals.length, 1);
  assert.equal(approvals[0].title, 'Application Approved');
  assert.equal(approvals[0].description, 'Welcome aboard');

  const accepted = timeline.items.filter((i) => i.eventType === 'session_accepted');
  assert.equal(accepted.length, 2); // Two distinct bookings must NOT collapse

  const rejected = timeline.items.filter((i) => i.eventType === 'session_rejected');
  assert.equal(rejected.length, 1);

  const credited = timeline.items.filter((i) => i.eventType === 'wallet_credited');
  assert.equal(credited.length, 2); // 1 booking + 1 extension

  // Verify newest-first ordering
  assert.equal(timeline.items[0].eventType, 'account_suspended');
});

test('synthesizes Application Approved for legacy experts without an approved audit log and handles partial DB failure', async () => {
  rejectBookings = true;
  const legacyExpert = {
    ...baseExpert,
    id: 'exp-legacy',
    onboardingMetadata: {},
  };

  const timeline = await getExpertFullTimeline(legacyExpert);
  assert.equal(timeline.warnings.length, 1);
  const approvals = timeline.items.filter((i) => i.eventType === 'application_approved');
  assert.equal(approvals.length, 1);
  assert.equal(approvals[0].timestamp, '2026-10-28T12:00:00.000Z');
});

