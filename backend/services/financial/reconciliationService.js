import { Op } from 'sequelize';
import {
  Booking,
  BookingFinancialSnapshot,
  BookingPayment,
  BookingRefund,
  ExpertPayout,
  FinancialAuditLog,
  ReconciliationException,
} from '../../models/index.js';

async function recordExceptionIfMissing({
  exceptionType,
  severity = 'medium',
  bookingId = null,
  paymentId = null,
  refundId = null,
  payoutId = null,
  description,
  expectedAmountPaise = null,
  actualAmountPaise = null,
  metadata = null,
}) {
  const existing = await ReconciliationException.findOne({
    where: {
      exceptionType,
      bookingId,
      status: 'open',
    },
  });
  if (existing) return { created: false, exception: existing };

  const created = await ReconciliationException.create({
    exceptionType,
    severity,
    bookingId,
    paymentId,
    refundId,
    payoutId,
    description,
    expectedAmountPaise,
    actualAmountPaise,
    status: 'open',
    metadata,
  });
  return { created: true, exception: created };
}

/**
 * Reconciles booking financial snapshots against payments, refunds, and expert payouts.
 * Never silently mutates financial history.
 */
export async function runFinancialReconciliation() {
  const [snapshots, paidBookings, payments, refunds, payouts] = await Promise.all([
    BookingFinancialSnapshot.findAll(),
    Booking.findAll({
      where: { paymentStatus: { [Op.in]: ['paid', 'paid_with_credits', 'refunded', 'partially_refunded'] } },
      attributes: ['id', 'paymentStatus', 'totalAmount', 'payableAmount'],
    }),
    BookingPayment.findAll({ where: { status: { [Op.in]: ['paid', 'refunded', 'partially_refunded'] } } }),
    BookingRefund.findAll({ where: { status: 'success' } }),
    ExpertPayout.findAll(),
  ]);

  const snapshotByBookingId = new Map(snapshots.map((s) => [s.bookingId, s]));
  const paymentsByBookingId = new Map();
  for (const p of payments) {
    const list = paymentsByBookingId.get(p.bookingId) || [];
    list.push(p);
    paymentsByBookingId.set(p.bookingId, list);
  }
  const refundsByBookingId = new Map();
  for (const r of refunds) {
    const list = refundsByBookingId.get(r.bookingId) || [];
    list.push(r);
    refundsByBookingId.set(r.bookingId, list);
  }
  const payoutByBookingId = new Map(payouts.map((p) => [p.bookingId, p]));

  let createdCount = 0;

  // 1. Paid bookings missing BookingFinancialSnapshot (legacy or interrupted)
  for (const b of paidBookings) {
    if (!snapshotByBookingId.has(b.id)) {
      const res = await recordExceptionIfMissing({
        exceptionType: 'missing_snapshot',
        severity: 'medium',
        bookingId: b.id,
        description: `Paid booking ${b.id} does not have an immutable BookingFinancialSnapshot (historical record requiring review).`,
        expectedAmountPaise: Number(b.totalAmount || 0),
        actualAmountPaise: 0,
      });
      if (res.created) createdCount += 1;
    }
  }

  // 2. Snapshot vs Payment collections, Refunds, and Payouts
  for (const snap of snapshots) {
    const bookingPayments = paymentsByBookingId.get(snap.bookingId) || [];
    const sumPayments = bookingPayments.reduce((s, p) => s + Number(p.amount || 0), 0);
    if (sumPayments !== Number(snap.totalCollectedPaise || 0)) {
      const res = await recordExceptionIfMissing({
        exceptionType: 'collection_mismatch',
        severity: 'high',
        bookingId: snap.bookingId,
        description: `Snapshot totalCollectedPaise (${snap.totalCollectedPaise}) differs from sum of paid BookingPayments (${sumPayments}).`,
        expectedAmountPaise: Number(snap.totalCollectedPaise || 0),
        actualAmountPaise: sumPayments,
      });
      if (res.created) createdCount += 1;
    }

    const bookingRefunds = refundsByBookingId.get(snap.bookingId) || [];
    const sumRefunds = bookingRefunds.reduce((s, r) => s + Number(r.totalRefundPaise || 0), 0);
    if (sumRefunds !== Number(snap.totalRefundedPaise || 0)) {
      const res = await recordExceptionIfMissing({
        exceptionType: 'refund_discrepancy',
        severity: 'high',
        bookingId: snap.bookingId,
        description: `Snapshot totalRefundedPaise (${snap.totalRefundedPaise}) differs from sum of successful BookingRefunds (${sumRefunds}).`,
        expectedAmountPaise: Number(snap.totalRefundedPaise || 0),
        actualAmountPaise: sumRefunds,
      });
      if (res.created) createdCount += 1;
    }

    const payout = payoutByBookingId.get(snap.bookingId);
    if (payout && Number(payout.extensionFeePaise || 0) === 0) {
      const expectedPayable = Math.max(0, Number(snap.expertPayablePaise || 0) - Number(snap.refundedServiceValuePaise || 0));
      if (Number(payout.netAmountPaise || 0) !== expectedPayable) {
        const res = await recordExceptionIfMissing({
          exceptionType: 'payout_discrepancy',
          severity: 'high',
          bookingId: snap.bookingId,
          payoutId: payout.id,
          description: `ExpertPayout netAmountPaise (${payout.netAmountPaise}) differs from snapshot expertPayablePaise (${expectedPayable}).`,
          expectedAmountPaise: expectedPayable,
          actualAmountPaise: Number(payout.netAmountPaise || 0),
        });
        if (res.created) createdCount += 1;
      }
    }
  }

  return {
    checkedSnapshots: snapshots.length,
    checkedPaidBookings: paidBookings.length,
    newExceptionsCreated: createdCount,
  };
}

export async function listReconciliationExceptions({
  status = 'open',
  severity = 'all',
  page = 1,
  limit = 20,
} = {}) {
  const where = {};
  if (status && status !== 'all') where.status = status;
  if (severity && severity !== 'all') where.severity = severity;

  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const safePage = Math.max(1, Number(page) || 1);
  const offset = (safePage - 1) * safeLimit;

  const { count, rows } = await ReconciliationException.findAndCountAll({
    where,
    order: [['createdAt', 'DESC']],
    limit: safeLimit,
    offset,
  });

  return {
    exceptions: rows,
    total: count,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(count / safeLimit)),
  };
}

export async function resolveReconciliationException(exceptionId, { status, resolutionNotes, adminId }) {
  const exception = await ReconciliationException.findByPk(exceptionId);
  if (!exception) {
    const err = new Error('Reconciliation exception not found');
    err.statusCode = 404;
    throw err;
  }

  const nextStatus = status === 'ignored' ? 'ignored' : 'resolved';
  const previousStatus = exception.status;

  await exception.update({
    status: nextStatus,
    resolutionNotes: resolutionNotes || null,
    resolvedByAdminId: adminId || null,
    resolvedAt: new Date(),
  });

  await FinancialAuditLog.create({
    entityType: 'reconciliation',
    entityId: exception.id,
    bookingId: exception.bookingId,
    eventType: `reconciliation_${nextStatus}`,
    actorRole: 'admin',
    actorId: adminId || null,
    reason: resolutionNotes || `Marked exception as ${nextStatus}`,
    previousValues: { status: previousStatus },
    updatedValues: { status: nextStatus },
    occurredAt: new Date(),
  });

  return exception;
}

export async function listFinancialAuditLogs({ bookingId = null, entityType = 'all', page = 1, limit = 25 } = {}) {
  const where = {};
  if (bookingId) where.bookingId = bookingId;
  if (entityType && entityType !== 'all') where.entityType = entityType;

  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const safePage = Math.max(1, Number(page) || 1);
  const offset = (safePage - 1) * safeLimit;

  const { count, rows } = await FinancialAuditLog.findAndCountAll({
    where,
    order: [['occurredAt', 'DESC']],
    limit: safeLimit,
    offset,
  });

  return {
    logs: rows,
    total: count,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(count / safeLimit)),
  };
}

export default {
  runFinancialReconciliation,
  listReconciliationExceptions,
  resolveReconciliationException,
  listFinancialAuditLogs,
};
