import { Op, UniqueConstraintError } from 'sequelize';
import {
  Booking,
  BookingDispute,
  BookingExtension,
  BookingFinancialSnapshot,
  Expert,
  ExpertPayout,
  seekerDb,
} from '../models/index.js';
import { getDatabaseSetting } from '../utils/settingsHelper.js';
import { completeEndedBookings } from './seeker/bookingService.js';
import { sendNotification } from './notificationService.js';
import defaultCommissionService from './admin/commissionService.js';

export class PayoutServiceError extends Error {
  constructor(code, message, statusCode = 400) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

async function getCommissionBps() {
  const raw = await getDatabaseSetting('EXPERT_PLATFORM_COMMISSION_BPS', '0');
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10000) return 0;
  return Math.round(parsed);
}

function computeNetPaise(grossConsultationFeePaise, extensionFeePaise, commissionBps) {
  const gross = Math.max(0, Math.round(Number(grossConsultationFeePaise || 0)));
  const ext = Math.max(0, Math.round(Number(extensionFeePaise || 0)));
  const totalGross = gross + ext;
  const platformCommissionPaise = Math.round((totalGross * commissionBps) / 10000);
  const netAmountPaise = Math.max(0, totalGross - platformCommissionPaise);
  return {
    grossConsultationFeePaise: gross,
    extensionFeePaise: ext,
    platformCommissionPaise,
    netAmountPaise,
  };
}

/**
 * Idempotently enqueue ExpertPayout rows for all completed, paid bookings.
 * Safe under concurrent execution via unique bookingId constraint.
 */
export async function syncQueuedPayouts({ expertId = null } = {}) {
  await completeEndedBookings();

  const commissionBps = await getCommissionBps();
  const bookingWhere = {
    status: 'completed',
    paymentStatus: { [Op.in]: ['paid', 'paid_with_credits'] },
    [Op.or]: [
      { '$payout.id$': null },
      { '$payout.status$': { [Op.in]: ['queued', 'on_hold'] } },
    ],
  };
  if (expertId) {
    bookingWhere.expertId = expertId;
  }

  const bookings = await Booking.findAll({
    where: bookingWhere,
    include: [
      { model: BookingExtension, as: 'extension', required: false },
      {
        model: ExpertPayout,
        as: 'payout',
        required: false,
        attributes: ['id', 'bookingId', 'status', 'extensionFeePaise', 'holdReason'],
      },
    ],
    attributes: [
      'id',
      'expertId',
      'consultationFee',
      'scheduledEndAt',
      'commissionConfigId',
      'commissionType',
      'commissionPercentage',
      'commissionAmount',
    ],
    subQuery: false,
  });

  if (!bookings.length) {
    return { created: 0, updated: 0 };
  }

  const bookingIds = bookings.map((b) => b.id);
  const expertIds = [...new Set(bookings.map((b) => b.expertId))];

  const [existingPayouts, activeDisputes, experts, snapshots] = await Promise.all([
    ExpertPayout.findAll({ where: { bookingId: { [Op.in]: bookingIds } } }),
    BookingDispute.findAll({
      where: {
        bookingId: { [Op.in]: bookingIds },
        status: { [Op.in]: ['open', 'under_review'] },
      },
      attributes: ['bookingId'],
    }).catch((err) => {
      if (err?.original?.code === 'ER_NO_SUCH_TABLE') return [];
      throw err;
    }),
    Expert.findAll({
      where: { id: { [Op.in]: expertIds } },
      attributes: ['id', 'status', 'isBlacklisted'],
    }).catch(() => []),
    BookingFinancialSnapshot.findAll({
      where: { bookingId: { [Op.in]: bookingIds } },
    }).catch(() => []),
  ]);

  const payoutByBookingId = new Map(existingPayouts.map((p) => [p.bookingId, p]));
  const disputedBookingIds = new Set(activeDisputes.map((d) => d.bookingId));
  const expertById = new Map(experts.map((e) => [e.id, e]));
  const snapshotByBookingId = new Map(snapshots.map((s) => [s.bookingId, s]));

  let created = 0;
  let updated = 0;

  for (const booking of bookings) {
    const extensionFee =
      booking.extension?.status === 'paid' ? Number(booking.extension.consultationFee || 0) : 0;

    const snapshot = snapshotByBookingId.get(booking.id);

    // Prefer immutable BookingFinancialSnapshot; fallback to booking snapshot or commission service for legacy rows
    let effectiveCommissionBps = commissionBps;
    let commissionConfigId = snapshot?.commissionConfigId || booking.commissionConfigId || null;
    let commissionType = snapshot?.commissionType || booking.commissionType || null;
    let commissionPercentage = snapshot
      ? Number(snapshot.commissionRate)
      : (booking.commissionPercentage !== null && booking.commissionPercentage !== undefined
        ? Number(booking.commissionPercentage)
        : null);

    if (commissionPercentage !== null && Number.isFinite(commissionPercentage)) {
      effectiveCommissionBps = Math.round(commissionPercentage * 100);
    } else {
      const resolved = await defaultCommissionService
        .resolveApplicableCommission(booking.expertId)
        .catch(() => null);
      if (resolved) {
        commissionConfigId = resolved.configId;
        commissionType = resolved.commissionType;
        commissionPercentage = resolved.percentage;
        effectiveCommissionBps = Math.round(resolved.percentage * 100);
      }
    }

    let amounts;
    let commissionGstPaise = 0;
    if (snapshot) {
      const extCommission = extensionFee > 0 ? Math.round((extensionFee * effectiveCommissionBps) / 10000) : 0;
      const extNet = Math.max(0, extensionFee - extCommission);
      amounts = {
        grossConsultationFeePaise: Number(snapshot.netBookingValuePaise),
        extensionFeePaise: extensionFee,
        platformCommissionPaise: Number(snapshot.platformCommissionPaise) + extCommission,
        netAmountPaise: Math.max(0, Number(snapshot.expertPayablePaise) + extNet - Number(snapshot.refundedServiceValuePaise || 0)),
      };
      commissionGstPaise = Number(snapshot.commissionGstPaise || 0);
    } else {
      amounts = computeNetPaise(booking.consultationFee, extensionFee, effectiveCommissionBps);
    }

    const hasDispute = disputedBookingIds.has(booking.id);
    const expert = expertById.get(booking.expertId);
    const isBlacklisted = Boolean(expert?.isBlacklisted);
    const isSuspended = expert?.status === 'suspended';

    let desiredHoldReason = null;
    if (hasDispute) desiredHoldReason = 'open_dispute';
    else if (isBlacklisted) desiredHoldReason = 'expert_blacklisted';
    else if (isSuspended) desiredHoldReason = 'expert_suspended';

    const existing = payoutByBookingId.get(booking.id);
    if (!existing) {
      try {
        await ExpertPayout.create({
          bookingId: booking.id,
          snapshotId: snapshot?.id || null,
          expertId: booking.expertId,
          ...amounts,
          commissionGstPaise,
          commissionConfigId,
          commissionType,
          commissionPercentage,
          payoutEligibilityStatus: desiredHoldReason ? 'on_hold' : 'eligible',
          status: desiredHoldReason ? 'on_hold' : 'queued',
          holdReason: desiredHoldReason,
          queuedAt: booking.scheduledEndAt || new Date(),
          heldAt: desiredHoldReason ? new Date() : null,
        });
        created += 1;
      } catch (err) {
        if (err instanceof UniqueConstraintError || err?.name === 'SequelizeUniqueConstraintError') {
          continue;
        }
        throw err;
      }
      continue;
    }

    // Only update mutable queued/on_hold payouts if extension fee changed or automatic hold applies
    if (['queued', 'on_hold'].includes(existing.status)) {
      const feeChanged = existing.extensionFeePaise !== amounts.extensionFeePaise;
      const shouldAutoHold = existing.status === 'queued' && Boolean(desiredHoldReason);
      if (feeChanged || shouldAutoHold) {
        await existing.update({
          ...amounts,
          ...(shouldAutoHold
            ? { status: 'on_hold', holdReason: desiredHoldReason, heldAt: new Date() }
            : {}),
        });
        updated += 1;
      }
    }
  }

  return { created, updated };
}

export async function getPayoutQueueSummary() {
  const rows = await ExpertPayout.findAll({
    where: { status: { [Op.in]: ['queued', 'on_hold', 'processing'] } },
    attributes: ['status', 'netAmountPaise'],
    raw: true,
  });

  let queuedPaise = 0;
  let queuedCount = 0;
  let holdCount = 0;
  let processingCount = 0;

  for (const row of rows) {
    const amount = Number(row.netAmountPaise || 0);
    if (row.status === 'queued') {
      queuedPaise += amount;
      queuedCount += 1;
    } else if (row.status === 'on_hold') {
      queuedPaise += amount;
      holdCount += 1;
    } else if (row.status === 'processing') {
      processingCount += 1;
    }
  }

  return { queuedPaise, queuedCount, holdCount, processingCount };
}

export async function listAdminPayouts({ status = 'all', expertId = null, page = 1, limit = 25 } = {}) {
  const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 25));

  const where = {};
  if (status && status !== 'all') where.status = status;
  if (expertId) where.expertId = expertId;

  const [{ rows, count }, summary] = await Promise.all([
    ExpertPayout.findAndCountAll({
      where,
      include: [
        {
          model: Booking,
          as: 'booking',
          required: false,
          attributes: ['id', 'subject', 'consultationType', 'scheduledStartAt', 'scheduledEndAt'],
        },
      ],
      order: [['queuedAt', 'DESC']],
      limit: safeLimit,
      offset: (safePage - 1) * safeLimit,
    }),
    getPayoutQueueSummary(),
  ]);

  return {
    items: rows,
    summary,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total: count,
      totalPages: Math.max(1, Math.ceil(count / safeLimit)),
    },
  };
}

export async function holdAdminPayout({ payoutId, adminId, reason = 'admin_hold', notes = '' }) {
  return seekerDb.transaction(async (transaction) => {
    const payout = await ExpertPayout.findByPk(payoutId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!payout) throw new PayoutServiceError('PAYOUT_NOT_FOUND', 'Payout not found.', 404);
    if (payout.status !== 'queued') {
      throw new PayoutServiceError(
        'INVALID_PAYOUT_STATE',
        `Cannot hold a payout in "${payout.status}" status.`,
        409,
      );
    }

    await payout.update(
      {
        status: 'on_hold',
        holdReason: String(reason || 'admin_hold').slice(0, 64),
        heldAt: new Date(),
        processedByAdminId: adminId,
        notes: notes ? String(notes).trim() : payout.notes,
      },
      { transaction },
    );
    return payout;
  });
}

export async function releaseAdminPayout({ payoutId, adminId }) {
  return seekerDb.transaction(async (transaction) => {
    const payout = await ExpertPayout.findByPk(payoutId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!payout) throw new PayoutServiceError('PAYOUT_NOT_FOUND', 'Payout not found.', 404);
    if (payout.status !== 'on_hold') {
      throw new PayoutServiceError(
        'INVALID_PAYOUT_STATE',
        `Cannot release a payout in "${payout.status}" status.`,
        409,
      );
    }

    const activeDispute = await BookingDispute.findOne({
      where: { bookingId: payout.bookingId, status: { [Op.in]: ['open', 'under_review'] } },
      transaction,
    });
    if (activeDispute) {
      throw new PayoutServiceError(
        'OPEN_DISPUTE_BLOCK',
        'Cannot release payout while an open dispute exists for this booking.',
        409,
      );
    }

    const expert = await Expert.findByPk(payout.expertId, {
      attributes: ['id', 'status', 'isBlacklisted'],
    }).catch(() => null);
    if (expert && (expert.isBlacklisted || expert.status === 'suspended')) {
      throw new PayoutServiceError(
        'EXPERT_RESTRICTED',
        'Cannot release payout while the expert account is suspended or blacklisted.',
        409,
      );
    }

    await payout.update(
      {
        status: 'queued',
        holdReason: null,
        heldAt: null,
        processedByAdminId: adminId,
      },
      { transaction },
    );
    return payout;
  });
}

export async function processAdminPayout({
  payoutId,
  adminId,
  action = 'mark_paid',
  transferReference = null,
  notes = '',
}) {
  const normalizedAction = String(action || 'mark_paid').trim().toLowerCase();
  if (!['mark_processing', 'mark_paid', 'mark_failed'].includes(normalizedAction)) {
    throw new PayoutServiceError('INVALID_ACTION', 'Unsupported payout action.', 422);
  }

  const updated = await seekerDb.transaction(async (transaction) => {
    const payout = await ExpertPayout.findByPk(payoutId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!payout) throw new PayoutServiceError('PAYOUT_NOT_FOUND', 'Payout not found.', 404);

    if (['on_hold', 'cancelled', 'paid'].includes(payout.status)) {
      throw new PayoutServiceError(
        'INVALID_PAYOUT_STATE',
        `Cannot process a payout in "${payout.status}" status.`,
        409,
      );
    }

    const now = new Date();
    const patch = {
      processedByAdminId: adminId,
      notes: notes ? String(notes).trim() : payout.notes,
    };

    if (normalizedAction === 'mark_processing') {
      patch.status = 'processing';
      patch.processedAt = now;
    } else if (normalizedAction === 'mark_paid') {
      patch.status = 'paid';
      patch.processedAt = payout.processedAt || now;
      patch.paidAt = now;
      if (transferReference) patch.transferReference = String(transferReference).trim();
    } else if (normalizedAction === 'mark_failed') {
      patch.status = 'failed';
      patch.processedAt = now;
    }

    try {
      await payout.update(patch, { transaction });
    } catch (err) {
      if (err instanceof UniqueConstraintError || err?.name === 'SequelizeUniqueConstraintError') {
        throw new PayoutServiceError(
          'DUPLICATE_TRANSFER_REFERENCE',
          'Transfer reference is already used by another payout.',
          409,
        );
      }
      throw err;
    }

    return payout;
  });

  if (updated.status === 'paid') {
    void sendNotification({
      recipientType: 'expert',
      recipientId: updated.expertId,
      eventType: 'payout.settled',
      title: 'Payout settled',
      body: `₹${(updated.netAmountPaise / 100).toLocaleString('en-IN')} has been settled.`,
      href: '/expert/earnings',
      data: { payoutId: updated.id, bookingId: updated.bookingId },
    }).catch(() => {});
  }

  return updated;
}

