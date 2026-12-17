import {
  BookingFinancialSnapshot,
  FinancialAuditLog,
  seekerDb,
} from '../../models/index.js';
import { calculateNetGmvPaise } from './financialCalculationEngine.js';

/**
 * Creates or returns the existing immutable BookingFinancialSnapshot for a booking.
 * Never overwrites an already-finalized snapshot.
 */
export async function createImmutableBookingSnapshot({
  bookingId,
  seekerId,
  expertId,
  categoryId = null,
  categoryName = null,
  sessionTypeId = null,
  sessionTypeName = null,
  consultationType,
  financials,
  actor = { role: 'system', id: null },
  transaction = null,
}) {
  const existing = await BookingFinancialSnapshot.findOne({
    where: { bookingId },
    transaction,
  });
  if (existing) {
    return existing;
  }

  const snapshot = await BookingFinancialSnapshot.create({
    bookingId,
    seekerId,
    expertId,
    categoryId,
    categoryName,
    sessionTypeId,
    sessionTypeName,
    consultationType,
    ...financials,
    gmvStatus: 'not_recognised',
    isFinalized: true,
    finalizedAt: new Date(),
  }, { transaction });

  await FinancialAuditLog.create({
    entityType: 'booking_snapshot',
    entityId: snapshot.id,
    bookingId,
    eventType: 'snapshot_created',
    actorRole: actor.role || 'system',
    actorId: actor.id || null,
    reason: 'Booking financial snapshot finalized',
    previousValues: null,
    updatedValues: {
      grossGmvPaise: Number(snapshot.grossGmvPaise),
      totalDiscountPaise: Number(snapshot.totalDiscountPaise),
      quipusDiscountPaise: Number(snapshot.quipusDiscountPaise),
      expertDiscountPaise: Number(snapshot.expertDiscountPaise),
      netBookingValuePaise: Number(snapshot.netBookingValuePaise),
      customerTaxPaise: Number(snapshot.customerTaxPaise),
      totalCustomerPayablePaise: Number(snapshot.totalCustomerPayablePaise),
      platformCommissionPaise: Number(snapshot.platformCommissionPaise),
      commissionGstPaise: Number(snapshot.commissionGstPaise),
      expertPayablePaise: Number(snapshot.expertPayablePaise),
      paymentModel: snapshot.paymentModel,
    },
    calculationVersion: snapshot.calculationVersion,
    occurredAt: new Date(),
  }, { transaction });

  return snapshot;
}

/**
 * Recognises GMV at most once per qualifying booking using row-level locking.
 */
export async function recogniseBookingGmv({
  bookingId,
  collectedAmountPaise = 0,
  transactionReference = null,
  actor = { role: 'system', id: null },
  externalTransaction = null,
}) {
  const run = async (t) => {
    const snapshot = await BookingFinancialSnapshot.findOne({
      where: { bookingId },
      lock: t.LOCK?.UPDATE,
      transaction: t,
    });
    if (!snapshot) return null;

    const alreadyRecognised = snapshot.gmvStatus !== 'not_recognised' && Boolean(snapshot.gmvRecognisedAt);
    const prevCollected = Number(snapshot.totalCollectedPaise || 0);
    const nextCollected = prevCollected + Math.max(0, Math.round(Number(collectedAmountPaise || 0)));
    const nextNetCollected = Math.max(0, nextCollected - Number(snapshot.totalRefundedPaise || 0));

    const updates = {
      totalCollectedPaise: nextCollected,
      netCollectedPaise: nextNetCollected,
    };

    if (!alreadyRecognised) {
      updates.gmvStatus = 'recognised';
      updates.gmvRecognisedAt = new Date();
    }

    await snapshot.update(updates, { transaction: t });

    await FinancialAuditLog.create({
      entityType: 'booking_snapshot',
      entityId: snapshot.id,
      bookingId,
      eventType: alreadyRecognised ? 'collection_recorded' : 'gmv_recognised',
      actorRole: actor.role || 'system',
      actorId: actor.id || null,
      reason: alreadyRecognised
        ? 'Subsequent payment collection recorded against recognised booking'
        : 'GMV recognised once for qualifying booking',
      previousValues: {
        gmvStatus: snapshot.gmvStatus,
        totalCollectedPaise: prevCollected,
      },
      updatedValues: {
        gmvStatus: updates.gmvStatus || snapshot.gmvStatus,
        totalCollectedPaise: nextCollected,
      },
      transactionReference,
      calculationVersion: snapshot.calculationVersion,
      occurredAt: new Date(),
    }, { transaction: t });

    return snapshot;
  };

  if (externalTransaction) return run(externalTransaction);
  return seekerDb.transaction(run);
}

/**
 * Applies a successfully processed refund to Net GMV and net collections
 * without mutating original Gross GMV, discounts, or tax rates.
 */
export async function applyRefundToSnapshot({
  bookingId,
  refundedServiceValuePaise = 0,
  refundedCustomerTaxPaise = 0,
  refundedChargesPaise = 0,
  transactionReference = null,
  actor = { role: 'system', id: null },
  externalTransaction = null,
}) {
  const run = async (t) => {
    const snapshot = await BookingFinancialSnapshot.findOne({
      where: { bookingId },
      lock: t.LOCK?.UPDATE,
      transaction: t,
    });
    if (!snapshot) return null;

    const addService = Math.max(0, Math.round(Number(refundedServiceValuePaise || 0)));
    const addTax = Math.max(0, Math.round(Number(refundedCustomerTaxPaise || 0)));
    const addCharges = Math.max(0, Math.round(Number(refundedChargesPaise || 0)));
    const addTotal = addService + addTax + addCharges;

    const nextRefundedService = Number(snapshot.refundedServiceValuePaise || 0) + addService;
    const nextRefundedTax = Number(snapshot.refundedCustomerTaxPaise || 0) + addTax;
    const nextRefundedCharges = Number(snapshot.refundedChargesPaise || 0) + addCharges;
    const nextTotalRefunded = Number(snapshot.totalRefundedPaise || 0) + addTotal;

    const nextNetGmv = calculateNetGmvPaise({
      grossGmvPaise: snapshot.grossGmvPaise,
      totalDiscountPaise: snapshot.totalDiscountPaise,
      refundedServiceValuePaise: nextRefundedService,
    });

    const nextNetCollected = Math.max(0, Number(snapshot.totalCollectedPaise || 0) - nextTotalRefunded);
    const nextGmvStatus = nextNetGmv === 0 && nextTotalRefunded > 0
      ? 'fully_adjusted'
      : nextTotalRefunded > 0
        ? 'partially_adjusted'
        : snapshot.gmvStatus;

    const prevValues = {
      refundedServiceValuePaise: Number(snapshot.refundedServiceValuePaise || 0),
      refundedCustomerTaxPaise: Number(snapshot.refundedCustomerTaxPaise || 0),
      totalRefundedPaise: Number(snapshot.totalRefundedPaise || 0),
      netGmvPaise: Number(snapshot.netGmvPaise || 0),
      gmvStatus: snapshot.gmvStatus,
    };

    await snapshot.update({
      refundedServiceValuePaise: nextRefundedService,
      refundedCustomerTaxPaise: nextRefundedTax,
      refundedChargesPaise: nextRefundedCharges,
      totalRefundedPaise: nextTotalRefunded,
      netGmvPaise: nextNetGmv,
      netCollectedPaise: nextNetCollected,
      gmvStatus: nextGmvStatus,
    }, { transaction: t });

    await FinancialAuditLog.create({
      entityType: 'booking_snapshot',
      entityId: snapshot.id,
      bookingId,
      eventType: 'refund_applied_to_snapshot',
      actorRole: actor.role || 'system',
      actorId: actor.id || null,
      reason: 'Successful refund applied to Net GMV and net collections',
      previousValues: prevValues,
      updatedValues: {
        refundedServiceValuePaise: nextRefundedService,
        refundedCustomerTaxPaise: nextRefundedTax,
        totalRefundedPaise: nextTotalRefunded,
        netGmvPaise: nextNetGmv,
        gmvStatus: nextGmvStatus,
      },
      transactionReference,
      calculationVersion: snapshot.calculationVersion,
      occurredAt: new Date(),
    }, { transaction: t });

    return snapshot;
  };

  if (externalTransaction) return run(externalTransaction);
  return seekerDb.transaction(run);
}

export async function getBookingFinancialSnapshot(bookingId) {
  if (!bookingId) return null;
  return BookingFinancialSnapshot.findOne({ where: { bookingId } });
}

export default {
  createImmutableBookingSnapshot,
  recogniseBookingGmv,
  applyRefundToSnapshot,
  getBookingFinancialSnapshot,
};
