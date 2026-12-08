import crypto from 'crypto';
import { Op, UniqueConstraintError } from 'sequelize';
import {
  Booking,
  BookingDispute,
  BookingPayment,
  Expert,
  ExpertPayout,
  Seeker,
  seekerDb,
} from '../../models/index.js';
import { refundBookingCredits, requestBookingRefund } from './bookingService.js';
import { sendNotification } from '../notificationService.js';

const VALID_REASON_CODES = new Set([
  'session_no_show',
  'quality_issue',
  'billing_discrepancy',
  'misconduct',
  'other',
]);

const VALID_RESOLUTION_TYPES = new Set(['refund_seeker', 'release_payout', 'no_action']);
const DISPUTABLE_BOOKING_STATUSES = new Set(['awaiting_expert', 'confirmed', 'completed']);
const PAID_PAYMENT_STATUSES = new Set(['paid', 'paid_with_credits']);

function generateDisputeNumber() {
  const token = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `DSP-${token}`;
}

export class DisputeServiceError extends Error {
  constructor(code, message, statusCode = 400) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export async function createBookingDispute({
  bookingId,
  raisedByRole,
  raisedById,
  reasonCode = 'other',
  description,
  supportTicketId = null,
}) {
  const normalizedRole = String(raisedByRole || '').trim().toLowerCase();
  if (!['seeker', 'expert', 'admin'].includes(normalizedRole)) {
    throw new DisputeServiceError('INVALID_ROLE', 'Invalid dispute creator role.', 400);
  }

  const normalizedReason = String(reasonCode || 'other').trim().toLowerCase();
  if (!VALID_REASON_CODES.has(normalizedReason)) {
    throw new DisputeServiceError('INVALID_REASON_CODE', 'Unsupported dispute reason code.', 422);
  }

  const trimmedDescription = String(description || '').trim();
  if (!trimmedDescription || trimmedDescription.length < 5 || trimmedDescription.length > 2000) {
    throw new DisputeServiceError(
      'INVALID_DESCRIPTION',
      'Dispute description must be between 5 and 2000 characters.',
      422,
    );
  }

  let payoutAlreadySettled = false;

  const dispute = await seekerDb.transaction(async (transaction) => {
    const booking = await Booking.findByPk(bookingId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!booking) {
      throw new DisputeServiceError('BOOKING_NOT_FOUND', 'Booking not found.', 404);
    }

    if (normalizedRole === 'seeker' && booking.seekerId !== raisedById) {
      throw new DisputeServiceError('FORBIDDEN', 'You do not have access to this booking.', 403);
    }
    if (normalizedRole === 'expert' && booking.expertId !== raisedById) {
      throw new DisputeServiceError('FORBIDDEN', 'You do not have access to this booking.', 403);
    }

    if (!PAID_PAYMENT_STATUSES.has(booking.paymentStatus)) {
      throw new DisputeServiceError(
        'BOOKING_NOT_PAID',
        'Disputes can only be opened for paid bookings.',
        422,
      );
    }
    if (!DISPUTABLE_BOOKING_STATUSES.has(booking.status)) {
      throw new DisputeServiceError(
        'BOOKING_NOT_DISPUTABLE',
        `Cannot open a dispute for a booking in "${booking.status}" status.`,
        422,
      );
    }

    let createdDispute;
    try {
      createdDispute = await BookingDispute.create(
        {
          disputeNumber: generateDisputeNumber(),
          bookingId: booking.id,
          activeDisputeKey: booking.id,
          seekerId: booking.seekerId,
          expertId: booking.expertId,
          raisedByRole: normalizedRole,
          raisedById,
          supportTicketId: supportTicketId || null,
          reasonCode: normalizedReason,
          description: trimmedDescription,
          status: 'open',
        },
        { transaction },
      );
    } catch (error) {
      if (error instanceof UniqueConstraintError || error?.name === 'SequelizeUniqueConstraintError') {
        throw new DisputeServiceError(
          'DISPUTE_ALREADY_OPEN',
          'An active dispute is already open for this booking.',
          409,
        );
      }
      throw error;
    }

    const payout = await ExpertPayout.findOne({
      where: { bookingId: booking.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (payout) {
      if (payout.status === 'queued') {
        await payout.update(
          {
            status: 'on_hold',
            holdReason: 'open_dispute',
            heldAt: new Date(),
          },
          { transaction },
        );
      } else if (payout.status === 'paid') {
        payoutAlreadySettled = true;
      }
    }

    return createdDispute;
  });

  return { dispute, payoutAlreadySettled };
}

export async function getDisputeForBooking({ bookingId, role, userId }) {
  const booking = await Booking.findByPk(bookingId, {
    attributes: ['id', 'seekerId', 'expertId'],
  });
  if (!booking) {
    throw new DisputeServiceError('BOOKING_NOT_FOUND', 'Booking not found.', 404);
  }
  if (role === 'seeker' && booking.seekerId !== userId) {
    throw new DisputeServiceError('FORBIDDEN', 'Access denied.', 403);
  }
  if (role === 'expert' && booking.expertId !== userId) {
    throw new DisputeServiceError('FORBIDDEN', 'Access denied.', 403);
  }

  return BookingDispute.findAll({
    where: { bookingId },
    order: [['createdAt', 'DESC']],
  });
}

export async function listAdminDisputes({ status = 'all', search = '', page = 1, limit = 25 } = {}) {
  const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 25));

  const where = {};
  if (status && status !== 'all') {
    where.status = status;
  }
  if (search) {
    const term = `%${String(search).trim().replace(/[\\%_]/g, '\\$&')}%`;
    where[Op.or] = [
      { disputeNumber: { [Op.like]: term } },
      { reasonCode: { [Op.like]: term } },
      { description: { [Op.like]: term } },
    ];
  }

  const { rows, count } = await BookingDispute.findAndCountAll({
    where,
    include: [
      {
        model: Booking,
        as: 'booking',
        required: false,
        attributes: ['id', 'subject', 'consultationType', 'totalAmount', 'status', 'paymentStatus', 'scheduledStartAt'],
      },
    ],
    order: [['createdAt', 'DESC']],
    limit: safeLimit,
    offset: (safePage - 1) * safeLimit,
  });

  return {
    items: rows,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total: count,
      totalPages: Math.max(1, Math.ceil(count / safeLimit)),
    },
  };
}

export async function getAdminDispute(disputeId) {
  const dispute = await BookingDispute.findOne({
    where: {
      [Op.or]: [{ id: disputeId }, { disputeNumber: disputeId }],
    },
    include: [
      {
        model: Booking,
        as: 'booking',
        required: false,
      },
    ],
  });
  if (!dispute) {
    throw new DisputeServiceError('DISPUTE_NOT_FOUND', 'Dispute not found.', 404);
  }

  const [seeker, expert, payout] = await Promise.all([
    Seeker.findByPk(dispute.seekerId, { attributes: ['id', 'fullName', 'email'] }).catch(() => null),
    Expert.findByPk(dispute.expertId, { attributes: ['id', 'fullName', 'email', 'status', 'isBlacklisted'] }).catch(() => null),
    ExpertPayout.findOne({ where: { bookingId: dispute.bookingId } }).catch(() => null),
  ]);

  return { dispute, seeker, expert, payout };
}

export async function resolveAdminDispute({
  disputeId,
  adminId,
  resolutionType,
  resolutionNotes = '',
}) {
  const normalizedResolution = String(resolutionType || '').trim().toLowerCase();
  if (!VALID_RESOLUTION_TYPES.has(normalizedResolution)) {
    throw new DisputeServiceError('INVALID_RESOLUTION_TYPE', 'Invalid dispute resolution type.', 422);
  }

  const trimmedNotes = String(resolutionNotes || '').trim();
  if (trimmedNotes.length > 2000) {
    throw new DisputeServiceError('NOTES_TOO_LONG', 'Resolution notes must not exceed 2000 characters.', 422);
  }

  let shouldRequestRazorpayRefund = false;
  let bookingIdForRefund = null;
  let expertIdToCheck = null;
  let seekerIdToNotify = null;
  let disputeNumberForNotify = null;

  const updatedDispute = await seekerDb.transaction(async (transaction) => {
    const dispute = await BookingDispute.findOne({
      where: {
        [Op.or]: [{ id: disputeId }, { disputeNumber: disputeId }],
      },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!dispute) {
      throw new DisputeServiceError('DISPUTE_NOT_FOUND', 'Dispute not found.', 404);
    }
    if (!['open', 'under_review'].includes(dispute.status)) {
      throw new DisputeServiceError('DISPUTE_ALREADY_CLOSED', 'This dispute has already been resolved.', 409);
    }

    const booking = await Booking.findByPk(dispute.bookingId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const payout = await ExpertPayout.findOne({
      where: { bookingId: dispute.bookingId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    const nextStatus = normalizedResolution === 'no_action' ? 'dismissed' : 'resolved';
    await dispute.update(
      {
        status: nextStatus,
        activeDisputeKey: null,
        resolutionType: normalizedResolution,
        resolutionNotes: trimmedNotes || null,
        resolvedByAdminId: adminId,
        resolvedAt: new Date(),
      },
      { transaction },
    );

    if (normalizedResolution === 'refund_seeker' && booking) {
      await refundBookingCredits(booking, transaction, 'dispute_resolved_refund');
      if (booking.payableAmount > 0 && booking.paymentStatus !== 'refunded') {
        const payment = await BookingPayment.findOne({
          where: { bookingId: booking.id },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (payment && payment.razorpayPaymentId && payment.refundStatus !== 'refunded') {
          await payment.update(
            {
              status: 'refund_pending',
              refundStatus: 'refund_pending',
              refundRequestedAt: payment.refundRequestedAt || new Date(),
            },
            { transaction },
          );
          await booking.update({ paymentStatus: 'refund_pending' }, { transaction });
          shouldRequestRazorpayRefund = true;
          bookingIdForRefund = booking.id;
        }
      } else if (booking.paymentStatus !== 'refunded') {
        await booking.update({ paymentStatus: 'refunded' }, { transaction });
      }

      if (payout && ['queued', 'on_hold'].includes(payout.status)) {
        await payout.update(
          {
            status: 'cancelled',
            notes: `Cancelled due to dispute ${dispute.disputeNumber} refund.`,
          },
          { transaction },
        );
      }
    } else if (normalizedResolution === 'release_payout' && payout && payout.status === 'on_hold') {
      expertIdToCheck = dispute.expertId;
      // Expert suspension check is performed below; default to queued if not suspended
      await payout.update(
        {
          status: 'queued',
          holdReason: null,
          heldAt: null,
        },
        { transaction },
      );
    }

    seekerIdToNotify = dispute.seekerId;
    expertIdToCheck = dispute.expertId;
    disputeNumberForNotify = dispute.disputeNumber;
    return dispute;
  });

  // Post-commit: if release_payout was chosen, ensure suspended/blacklisted experts stay on hold
  if (normalizedResolution === 'release_payout' && expertIdToCheck) {
    const expert = await Expert.findByPk(expertIdToCheck, {
      attributes: ['id', 'status', 'isBlacklisted'],
    }).catch(() => null);
    if (expert && (expert.isBlacklisted || expert.status === 'suspended')) {
      await ExpertPayout.update(
        {
          status: 'on_hold',
          holdReason: expert.isBlacklisted ? 'expert_blacklisted' : 'expert_suspended',
          heldAt: new Date(),
        },
        {
          where: {
            bookingId: updatedDispute.bookingId,
            status: 'queued',
          },
        },
      );
    }
  }

  if (shouldRequestRazorpayRefund && bookingIdForRefund) {
    void requestBookingRefund(bookingIdForRefund).catch((err) => {
      console.error('[Dispute] Razorpay refund initiation failed:', err.message);
    });
  }

  if (seekerIdToNotify && expertIdToCheck) {
    const title = `Dispute ${disputeNumberForNotify} ${updatedDispute.status}`;
    const body = `Resolution: ${normalizedResolution.replace(/_/g, ' ')}.`;
    void Promise.allSettled([
      sendNotification({
        recipientType: 'seeker',
        recipientId: seekerIdToNotify,
        eventType: 'dispute.resolved',
        title,
        body,
        href: `/seeker/bookings/${updatedDispute.bookingId}`,
        data: { disputeId: updatedDispute.id, bookingId: updatedDispute.bookingId },
      }),
      sendNotification({
        recipientType: 'expert',
        recipientId: expertIdToCheck,
        eventType: 'dispute.resolved',
        title,
        body,
        href: `/expert/requests/${updatedDispute.bookingId}`,
        data: { disputeId: updatedDispute.id, bookingId: updatedDispute.bookingId },
      }),
    ]);
  }

  return updatedDispute;
}

