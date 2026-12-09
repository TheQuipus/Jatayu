import crypto from 'crypto';
import { Op, UniqueConstraintError } from 'sequelize';
import {
  Admin,
  Booking,
  BookingAuditLog,
  BookingDispute,
  BookingPayment,
  BookingReview,
  Expert,
  ExpertPayout,
  Seeker,
  seekerDb,
} from '../../models/index.js';
import { refundBookingCredits, requestBookingRefund } from './bookingService.js';
import { forceDisconnectUser, sendNotification } from '../notificationService.js';
import { revokeAllSeekerSessions } from '../seekerSessionService.js';
import { revokeAndExpelExpertSessions } from '../expertSessionService.js';
import { recordSeekerLifecycleEvent } from './seekerLifecycleRecorder.js';
import { recordExpertLifecycleEvent } from '../expert/expertTimelineService.js';
import { sendGenericEmail } from '../../utils/emailService.js';

const VALID_REASON_CODES = new Set([
  'session_no_show',
  'quality_issue',
  'billing_discrepancy',
  'misconduct',
  'other',
]);

const VALID_RESOLUTION_TYPES = new Set(['refund_seeker', 'release_payout', 'no_action']);
const VALID_MODERATION_ACTIONS = new Set(['dismiss', 'warn', 'suspend']);
const DISPUTABLE_BOOKING_STATUSES = new Set(['awaiting_expert', 'confirmed', 'completed', 'cancelled']);
const PAID_PAYMENT_STATUSES = new Set(['paid', 'paid_with_credits', 'refunded', 'refund_pending', 'refund_held']);

function generateDisputeNumber() {
  const token = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `DSP-${token}`;
}

function toSessionReferenceId(bookingId) {
  return `REF-${String(bookingId || '').slice(0, 8).toUpperCase()}`;
}

function computeDurationMinutes(scheduledStartAt, scheduledEndAt) {
  const startMs = scheduledStartAt ? new Date(scheduledStartAt).getTime() : NaN;
  const endMs = scheduledEndAt ? new Date(scheduledEndAt).getTime() : NaN;
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 30;
  return Math.max(1, Math.round((endMs - startMs) / 60_000));
}

function parseJsonObject(value) {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof value === 'object' && !Array.isArray(value) ? { ...value } : {};
}

function normalizeReasonsList(reasons) {
  if (!Array.isArray(reasons)) return [];
  const seen = new Set();
  const out = [];
  for (const item of reasons) {
    const label = String(item || '').trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label.slice(0, 120));
    if (out.length >= 10) break;
  }
  return out;
}

function deriveReasonCode(explicitReasonCode, reasonLabels = []) {
  const normalizedExplicit = String(explicitReasonCode || '').trim().toLowerCase();
  if (VALID_REASON_CODES.has(normalizedExplicit)) {
    return normalizedExplicit;
  }
  const joined = reasonLabels.join(' ').toLowerCase();
  if (!joined) return 'other';
  if (/no-show|no_show|abandoned/.test(joined)) return 'session_no_show';
  if (/payment|billing|refund/.test(joined)) return 'billing_discrepancy';
  if (/quality|dangerous|fake|credentials|inappropriate/.test(joined)) return 'quality_issue';
  if (/harass|abuse|hate|spam|fraud|safety|privacy|misconduct/.test(joined)) return 'misconduct';
  return 'other';
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function buildParticipantSummary(role, seeker, expert, booking) {
  if (role === 'seeker') {
    return {
      id: seeker?.id || booking?.seekerId || null,
      role: 'seeker',
      roleLabel: 'Client',
      name: seeker?.fullName || 'Client',
      email: seeker?.email || null,
      phone: seeker?.phone || null,
      avatar: seeker?.profilePhotoSrc || null,
      accountStatus: seeker?.isBlacklisted ? 'blacklisted' : (seeker?.status || 'active'),
      isBlacklisted: Boolean(seeker?.isBlacklisted),
    };
  }
  return {
    id: expert?.id || booking?.expertId || null,
    role: 'expert',
    roleLabel: 'Expert',
    name: expert?.fullName || booking?.expertName || 'Expert',
    email: expert?.email || null,
    phone: expert?.phone || null,
    avatar: expert?.profilePhotoSrc || booking?.expertProfilePhotoSrc || null,
    accountStatus: expert?.isBlacklisted ? 'blacklisted' : (expert?.status || 'active'),
    isBlacklisted: Boolean(expert?.isBlacklisted),
  };
}

function serializeAdminDisputeItem(dispute, { bookingMap, seekerMap, expertMap } = {}) {
  const data = dispute?.toJSON ? dispute.toJSON() : { ...dispute };
  const booking = data.booking || bookingMap?.get(data.bookingId) || null;
  const seeker = seekerMap?.get(data.seekerId) || null;
  const expert = expertMap?.get(data.expertId) || null;

  const isByExpert = data.raisedByRole === 'expert';
  const complainer = isByExpert
    ? buildParticipantSummary('expert', seeker, expert, booking)
    : buildParticipantSummary('seeker', seeker, expert, booking);
  const complainee = isByExpert
    ? buildParticipantSummary('seeker', seeker, expert, booking)
    : buildParticipantSummary('expert', seeker, expert, booking);

  const labels = Array.isArray(data.reasonLabels)
    ? data.reasonLabels
    : typeof data.reasonLabels === 'string'
      ? (() => { try { return JSON.parse(data.reasonLabels); } catch { return []; } })()
      : [];

  return {
    id: data.id,
    disputeNumber: data.disputeNumber,
    bookingId: data.bookingId,
    sessionReferenceId: toSessionReferenceId(data.bookingId),
    raisedByRole: data.raisedByRole,
    raisedById: data.raisedById,
    reasonCode: data.reasonCode,
    reasonLabels: Array.isArray(labels) ? labels : [],
    description: data.description,
    status: data.status,
    actionTaken: data.actionTaken || null,
    resolutionType: data.resolutionType || null,
    resolutionNotes: data.resolutionNotes || null,
    warningMessage: data.warningMessage || null,
    resolvedByAdminId: data.resolvedByAdminId || null,
    resolvedAt: data.resolvedAt || null,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    complainer,
    complainee,
    session: booking
      ? {
          id: booking.id,
          referenceId: toSessionReferenceId(booking.id),
          subject: booking.subject || 'Consultation Session',
          consultationType: booking.consultationType || 'video',
          scheduledStartAt: booking.scheduledStartAt,
          scheduledEndAt: booking.scheduledEndAt,
          durationMinutes: computeDurationMinutes(booking.scheduledStartAt, booking.scheduledEndAt),
          status: booking.status,
          paymentStatus: booking.paymentStatus,
          totalAmount: Number(booking.totalAmount || 0),
        }
      : null,
  };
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
  reasonCode,
  reasons = [],
  description,
  supportTicketId = null,
}) {
  const normalizedRole = String(raisedByRole || '').trim().toLowerCase();
  if (!['seeker', 'expert', 'admin'].includes(normalizedRole)) {
    throw new DisputeServiceError('INVALID_ROLE', 'Invalid dispute creator role.', 400);
  }

  const normalizedLabels = normalizeReasonsList(reasons);
  const normalizedReason = deriveReasonCode(reasonCode, normalizedLabels);
  if (reasonCode && !VALID_REASON_CODES.has(String(reasonCode).trim().toLowerCase()) && normalizedLabels.length === 0) {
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
          activeDisputeKey: `${booking.id}:${normalizedRole}`,
          seekerId: booking.seekerId,
          expertId: booking.expertId,
          raisedByRole: normalizedRole,
          raisedById,
          supportTicketId: supportTicketId || null,
          reasonCode: normalizedReason,
          reasonLabels: normalizedLabels.length > 0 ? normalizedLabels : null,
          description: trimmedDescription,
          status: 'open',
        },
        { transaction },
      );
    } catch (error) {
      if (error instanceof UniqueConstraintError || error?.name === 'SequelizeUniqueConstraintError') {
        throw new DisputeServiceError(
          'DISPUTE_ALREADY_OPEN',
          'An active complaint is already open for this session.',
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

export async function listAdminDisputes({
  status = 'all',
  raisedByRole = 'all',
  search = '',
  page = 1,
  limit = 25,
} = {}) {
  const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 25));
  const normalizedStatus = String(status || 'all').trim().toLowerCase();
  const normalizedRole = String(raisedByRole || 'all').trim().toLowerCase();
  const searchTokens = String(search || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const baseWhere = {};
  if (['expert', 'seeker', 'admin'].includes(normalizedRole)) {
    baseWhere.raisedByRole = normalizedRole;
  }

  const allDisputes = await BookingDispute.findAll({
    where: baseWhere,
    include: [
      {
        model: Booking,
        as: 'booking',
        required: false,
        attributes: [
          'id',
          'seekerId',
          'expertId',
          'subject',
          'consultationType',
          'totalAmount',
          'status',
          'paymentStatus',
          'scheduledStartAt',
          'scheduledEndAt',
          'expertName',
          'expertProfilePhotoSrc',
        ],
      },
    ],
    order: [['createdAt', 'DESC']],
  });

  const seekerIds = [...new Set(allDisputes.map((d) => d.seekerId).filter(Boolean))];
  const expertIds = [...new Set(allDisputes.map((d) => d.expertId).filter(Boolean))];

  const [seekersRes, expertsRes] = await Promise.allSettled([
    seekerIds.length && typeof Seeker?.findAll === 'function'
      ? Seeker.findAll({
          where: { id: { [Op.in]: seekerIds } },
          attributes: ['id', 'fullName', 'email', 'phone', 'profilePhotoSrc', 'status', 'isBlacklisted'],
        })
      : Promise.resolve([]),
    expertIds.length && typeof Expert?.findAll === 'function'
      ? Expert.findAll({
          where: { id: { [Op.in]: expertIds } },
          attributes: ['id', 'fullName', 'email', 'phone', 'profilePhotoSrc', 'status', 'isBlacklisted'],
        })
      : Promise.resolve([]),
  ]);

  const seekerMap = new Map(
    (seekersRes.status === 'fulfilled' ? seekersRes.value : []).map((s) => [s.id, s]),
  );
  const expertMap = new Map(
    (expertsRes.status === 'fulfilled' ? expertsRes.value : []).map((e) => [e.id, e]),
  );

  const serializedAll = allDisputes.map((row) =>
    serializeAdminDisputeItem(row, { seekerMap, expertMap }),
  );

  const searchFiltered = searchTokens.length > 0
    ? serializedAll.filter((item) => {
        const haystack = [
          item.disputeNumber,
          item.bookingId,
          item.sessionReferenceId,
          item.reasonCode,
          ...(item.reasonLabels || []),
          item.description,
          item.status,
          item.complainer?.name,
          item.complainer?.email,
          item.complainee?.name,
          item.complainee?.email,
          item.session?.subject,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return searchTokens.every((token) => haystack.includes(token));
      })
    : serializedAll;

  const counts = {
    total: searchFiltered.length,
    open: 0,
    dismissed: 0,
    warned: 0,
    suspended: 0,
    blacklisted: 0,
    resolved: 0,
    byExperts: 0,
    bySeekers: 0,
  };

  for (const item of searchFiltered) {
    if (item.status === 'open' || item.status === 'under_review') counts.open += 1;
    else if (item.status === 'dismissed') counts.dismissed += 1;
    else if (item.status === 'warned') counts.warned += 1;
    else if (item.status === 'suspended') counts.suspended += 1;
    else if (item.status === 'blacklisted') counts.blacklisted += 1;
    else if (item.status === 'resolved') counts.resolved += 1;

    if (item.raisedByRole === 'expert') counts.byExperts += 1;
    else if (item.raisedByRole === 'seeker') counts.bySeekers += 1;
  }

  const statusFiltered = normalizedStatus !== 'all'
    ? searchFiltered.filter((item) => (
        normalizedStatus === 'open'
          ? item.status === 'open' || item.status === 'under_review'
          : item.status === normalizedStatus
      ))
    : searchFiltered;

  const total = statusFiltered.length;
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const offset = (safePage - 1) * safeLimit;
  const items = statusFiltered.slice(offset, offset + safeLimit);

  return {
    items,
    counts,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages,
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

  const [seekerRes, expertRes, payoutRes, paymentsRes, reviewRes, auditRes, adminRes] = await Promise.allSettled([
    Seeker.findByPk(dispute.seekerId, {
      attributes: ['id', 'fullName', 'email', 'phone', 'profilePhotoSrc', 'location', 'status', 'isBlacklisted'],
    }),
    Expert.findByPk(dispute.expertId, {
      attributes: ['id', 'fullName', 'email', 'phone', 'profilePhotoSrc', 'professionalTitle', 'category', 'status', 'isBlacklisted'],
    }),
    ExpertPayout.findOne({ where: { bookingId: dispute.bookingId } }),
    typeof BookingPayment?.findAll === 'function'
      ? BookingPayment.findAll({ where: { bookingId: dispute.bookingId }, order: [['createdAt', 'DESC']] })
      : Promise.resolve([]),
    typeof BookingReview?.findOne === 'function'
      ? BookingReview.findOne({ where: { bookingId: dispute.bookingId }, attributes: ['id', 'rating', 'comment', 'createdAt'] })
      : Promise.resolve(null),
    typeof BookingAuditLog?.findAll === 'function'
      ? BookingAuditLog.findAll({ where: { bookingId: dispute.bookingId }, order: [['createdAt', 'ASC']] })
      : Promise.resolve([]),
    dispute.resolvedByAdminId && typeof Admin?.findByPk === 'function'
      ? Admin.findByPk(dispute.resolvedByAdminId, { attributes: ['id', 'fullName', 'email'] })
      : Promise.resolve(null),
  ]);

  const seeker = seekerRes.status === 'fulfilled' ? seekerRes.value : null;
  const expert = expertRes.status === 'fulfilled' ? expertRes.value : null;
  const payout = payoutRes.status === 'fulfilled' ? payoutRes.value : null;
  const payments = paymentsRes.status === 'fulfilled' ? paymentsRes.value : [];
  const review = reviewRes.status === 'fulfilled' ? reviewRes.value : null;
  const auditLogs = auditRes.status === 'fulfilled' ? auditRes.value : [];
  const resolvedByAdmin = adminRes.status === 'fulfilled' ? adminRes.value : null;

  const serialized = serializeAdminDisputeItem(dispute, {
    seekerMap: new Map(seeker ? [[seeker.id, seeker]] : []),
    expertMap: new Map(expert ? [[expert.id, expert]] : []),
  });

  const bookingData = dispute.booking?.toJSON ? dispute.booking.toJSON() : dispute.booking;
  const timeline = [];
  if (bookingData?.createdAt) {
    timeline.push({
      id: `booking-created-${bookingData.id}`,
      action: 'booking.created',
      title: 'Session Booked',
      timestamp: bookingData.createdAt,
      actorRole: 'seeker',
      notes: bookingData.subject || null,
    });
  }
  for (const rawLog of auditLogs) {
    const log = rawLog?.toJSON ? rawLog.toJSON() : rawLog;
    timeline.push({
      id: log.id || `audit-${log.action}-${log.createdAt}`,
      action: log.action,
      title: String(log.action || 'booking.updated').replace(/[._]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      timestamp: log.createdAt,
      actorRole: log.actorRole || 'system',
      notes: log.notes || null,
    });
  }
  timeline.push({
    id: `dispute-opened-${dispute.id}`,
    action: 'dispute.opened',
    title: `Complaint Filed (${dispute.disputeNumber})`,
    timestamp: dispute.createdAt,
    actorRole: dispute.raisedByRole,
    notes: dispute.description,
  });
  if (dispute.resolvedAt) {
    timeline.push({
      id: `dispute-resolved-${dispute.id}`,
      action: `dispute.${dispute.actionTaken || dispute.status}`,
      title: `Status Updated to ${String(dispute.status).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}`,
      timestamp: dispute.resolvedAt,
      actorRole: 'admin',
      notes: dispute.warningMessage || dispute.resolutionNotes || null,
    });
  }
  timeline.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  return {
    dispute: {
      ...serialized,
      resolvedByAdmin: resolvedByAdmin
        ? { id: resolvedByAdmin.id, fullName: resolvedByAdmin.fullName, email: resolvedByAdmin.email }
        : null,
    },
    booking: bookingData
      ? {
          ...bookingData,
          referenceId: toSessionReferenceId(bookingData.id),
          durationMinutes: computeDurationMinutes(bookingData.scheduledStartAt, bookingData.scheduledEndAt),
        }
      : null,
    seeker,
    expert,
    payout,
    payments,
    review,
    timeline,
  };
}

async function applyTargetModerationConsequence({
  dispute,
  action,
  targetRole,
  targetId,
  notes,
  warningText,
  adminId,
  adminName,
  adminRole,
}) {
  const now = new Date();
  const bucket = Math.floor(Date.now() / 2000);
  let targetProfile = null;

  if (targetRole === 'seeker') {
    const seeker = await Seeker.findByPk(targetId);
    targetProfile = seeker;
    if (!seeker) return;

    const metadata = parseJsonObject(seeker.onboardingMetadata);

    if (action === 'suspend') {
      if (seeker.status !== 'suspended') {
        metadata.preSuspendStatus = seeker.status;
      }
      metadata.suspendedAt = now.toISOString();
      seeker.onboardingMetadata = metadata;
      seeker.status = 'suspended';
      await seeker.save();
      await revokeAllSeekerSessions(seeker.id);
      forceDisconnectUser('seeker', seeker.id, {
        reason: 'ACCOUNT_SUSPENDED',
        message: 'Your Profile has been suspended. Contact Us?',
      });
      await recordSeekerLifecycleEvent({
        seekerId: seeker.id,
        category: 'account',
        eventType: 'account_suspended',
        title: 'Account Suspended via Dispute',
        badgeLabel: 'SUSPENDED',
        description: notes || `Suspended following dispute ${dispute.disputeNumber}.`,
        actorType: 'admin',
        actorId: adminId,
        actorName: adminName,
        actorRole: adminRole,
        metadata: { disputeId: dispute.id, disputeNumber: dispute.disputeNumber },
        dedupeKey: `dispute_suspend:${seeker.id}:${dispute.id}:${bucket}`,
      });
    } else if (action === 'warn') {
      await recordSeekerLifecycleEvent({
        seekerId: seeker.id,
        category: 'account',
        eventType: 'account_warned',
        title: `Official Warning Issued (${dispute.disputeNumber})`,
        badgeLabel: 'WARNED',
        description: warningText || notes || 'Official conduct warning issued by administrator.',
        actorType: 'admin',
        actorId: adminId,
        actorName: adminName,
        actorRole: adminRole,
        metadata: { disputeId: dispute.id, disputeNumber: dispute.disputeNumber },
        dedupeKey: `dispute_warn:${seeker.id}:${dispute.id}:${bucket}`,
      });
    }
  } else if (targetRole === 'expert') {
    const expert = await Expert.findByPk(targetId);
    targetProfile = expert;
    if (!expert) return;

    const metadata = parseJsonObject(expert.onboardingMetadata);

    if (action === 'suspend') {
      if (expert.status !== 'suspended') {
        metadata.preSuspendStatus = expert.status === 'active' ? 'approved' : expert.status;
      }
      metadata.suspendedAt = now.toISOString();
      expert.onboardingMetadata = metadata;
      expert.status = 'suspended';
      await expert.save();
      await revokeAndExpelExpertSessions(
        expert.id,
        'ACCOUNT_SUSPENDED',
        'Your Profile has been suspended. Contact Us?',
      );
      await ExpertPayout.update(
        {
          status: 'on_hold',
          holdReason: 'expert_suspended',
          heldAt: now,
        },
        { where: { bookingId: dispute.bookingId, status: 'queued' } },
      ).catch(() => {});
      await recordExpertLifecycleEvent({
        expertId: expert.id,
        category: 'account',
        eventType: 'account_suspended',
        title: 'Account Suspended via Dispute',
        badgeLabel: 'SUSPENDED',
        description: notes || `Suspended following dispute ${dispute.disputeNumber}.`,
        actorType: 'admin',
        actorId: adminId,
        actorName: adminName,
        actorRole: adminRole,
        metadata: { disputeId: dispute.id, disputeNumber: dispute.disputeNumber },
        dedupeKey: `dispute_suspend:${expert.id}:${dispute.id}:${bucket}`,
      });
    } else if (action === 'warn') {
      await recordExpertLifecycleEvent({
        expertId: expert.id,
        category: 'account',
        eventType: 'account_warned',
        title: `Official Warning Issued (${dispute.disputeNumber})`,
        badgeLabel: 'WARNED',
        description: warningText || notes || 'Official conduct warning issued by administrator.',
        actorType: 'admin',
        actorId: adminId,
        actorName: adminName,
        actorRole: adminRole,
        metadata: { disputeId: dispute.id, disputeNumber: dispute.disputeNumber },
        dedupeKey: `dispute_warn:${expert.id}:${dispute.id}:${bucket}`,
      });
    }
  }

  if (action === 'warn' && targetProfile) {
    const messageBody = warningText || notes;
    const href = targetRole === 'seeker'
      ? `/seeker/bookings/${dispute.bookingId}`
      : `/expert/requests/${dispute.bookingId}`;

    await sendNotification({
      recipientType: targetRole,
      recipientId: targetId,
      eventType: 'dispute.warning',
      dedupeKey: `dispute.warning:${dispute.id}`,
      title: `Official Conduct Warning (${dispute.disputeNumber})`,
      body: messageBody,
      href,
      data: { disputeId: dispute.id, bookingId: dispute.bookingId },
    }).catch(() => {});

    if (targetProfile.email) {
      void sendGenericEmail({
        recipientEmail: targetProfile.email,
        recipientName: targetProfile.fullName || 'User',
        subject: `Jatayu Trust & Safety Warning (${dispute.disputeNumber})`,
        htmlContent: `<p>Hello ${escapeHtml(targetProfile.fullName || 'there')},</p><p>Our Trust &amp; Safety team reviewed complaint <strong>${escapeHtml(dispute.disputeNumber)}</strong> and issued an official warning:</p><blockquote style="border-left:3px solid #E53B17;padding-left:12px;color:#333;">${escapeHtml(messageBody)}</blockquote><p>Please ensure all future interactions adhere to Jatayu platform guidelines.</p>`,
        textContent: `Official warning regarding ${dispute.disputeNumber}: ${messageBody}`,
      }).catch((err) => {
        console.warn('[Dispute Warning Email] Skipped or failed:', err.message);
      });
    }
  }
}

export async function resolveAdminDispute({
  disputeId,
  adminId,
  adminName = 'Admin',
  adminRole = 'Admin',
  action,
  resolutionType,
  resolutionNotes = '',
  warningMessage = '',
}) {
  const normalizedAction = action ? String(action).trim().toLowerCase() : null;
  const normalizedResolution = resolutionType
    ? String(resolutionType).trim().toLowerCase()
    : normalizedAction
      ? 'no_action'
      : '';

  if (normalizedAction && !VALID_MODERATION_ACTIONS.has(normalizedAction)) {
    throw new DisputeServiceError('INVALID_MODERATION_ACTION', 'Unsupported moderation action.', 422);
  }
  if (!normalizedAction && !VALID_RESOLUTION_TYPES.has(normalizedResolution)) {
    throw new DisputeServiceError('INVALID_RESOLUTION_TYPE', 'Invalid dispute resolution type.', 422);
  }

  const trimmedNotes = String(resolutionNotes || '').trim();
  const trimmedWarning = String(warningMessage || '').trim();
  const effectiveNotes = trimmedNotes || trimmedWarning;

  if (effectiveNotes.length > 2000 || trimmedWarning.length > 2000) {
    throw new DisputeServiceError('NOTES_TOO_LONG', 'Resolution notes must not exceed 2000 characters.', 422);
  }

  if (normalizedAction && ['warn', 'suspend'].includes(normalizedAction) && effectiveNotes.length < 5) {
    throw new DisputeServiceError(
      'NOTES_REQUIRED',
      'Please provide a reason or note (at least 5 characters) for this moderation action.',
      422,
    );
  }

  let shouldRequestRazorpayRefund = false;
  let bookingIdForRefund = null;
  let expertIdToCheck = null;
  let seekerIdToNotify = null;
  let disputeNumberForNotify = null;
  let shouldCheckPayoutRelease = false;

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

    let nextStatus = 'resolved';
    let nextActionTaken = normalizedResolution;
    if (normalizedAction === 'dismiss') {
      nextStatus = 'dismissed';
      nextActionTaken = 'dismiss';
    } else if (normalizedAction === 'warn') {
      nextStatus = 'warned';
      nextActionTaken = 'warn';
    } else if (normalizedAction === 'suspend') {
      nextStatus = 'suspended';
      nextActionTaken = 'suspend';
    } else if (normalizedResolution === 'no_action') {
      nextStatus = 'dismissed';
      nextActionTaken = 'dismiss';
    }

    await dispute.update(
      {
        status: nextStatus,
        actionTaken: nextActionTaken,
        activeDisputeKey: null,
        resolutionType: normalizedResolution || 'no_action',
        resolutionNotes: trimmedNotes || trimmedWarning || null,
        warningMessage: normalizedAction === 'warn' ? (trimmedWarning || trimmedNotes || null) : null,
        resolvedByAdminId: adminId,
        resolvedAt: new Date(),
      },
      { transaction },
    );

    if (!normalizedAction && normalizedResolution === 'refund_seeker' && booking) {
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
    } else {
      const otherOpenCount = typeof BookingDispute.count === 'function'
        ? await BookingDispute.count({
            where: {
              bookingId: dispute.bookingId,
              id: { [Op.ne]: dispute.id },
              status: { [Op.in]: ['open', 'under_review'] },
            },
            transaction,
          })
        : 0;

      const releasingFromHold =
        payout &&
        payout.status === 'on_hold' &&
        payout.holdReason === 'open_dispute' &&
        otherOpenCount === 0 &&
        (normalizedResolution === 'release_payout' ||
          normalizedAction === 'dismiss' ||
          (normalizedAction === 'warn' && dispute.raisedByRole === 'expert'));

      if (releasingFromHold) {
        shouldCheckPayoutRelease = true;
        await payout.update(
          {
            status: 'queued',
            holdReason: null,
            heldAt: null,
          },
          { transaction },
        );
      }
    }

    seekerIdToNotify = dispute.seekerId;
    expertIdToCheck = dispute.expertId;
    disputeNumberForNotify = dispute.disputeNumber;
    return dispute;
  });

  if (normalizedAction && ['warn', 'suspend'].includes(normalizedAction)) {
    const targetRole = updatedDispute.raisedByRole === 'expert' ? 'seeker' : 'expert';
    const targetId = targetRole === 'seeker' ? updatedDispute.seekerId : updatedDispute.expertId;
    await applyTargetModerationConsequence({
      dispute: updatedDispute,
      action: normalizedAction,
      targetRole,
      targetId,
      notes: trimmedNotes,
      warningText: trimmedWarning,
      adminId,
      adminName,
      adminRole,
    });
  }

  if (shouldCheckPayoutRelease && expertIdToCheck) {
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
    const complainerRole = updatedDispute.raisedByRole === 'expert' ? 'expert' : 'seeker';
    const complainerId = complainerRole === 'expert' ? expertIdToCheck : seekerIdToNotify;
    const href = complainerRole === 'expert'
      ? `/expert/requests/${updatedDispute.bookingId}`
      : `/seeker/bookings/${updatedDispute.bookingId}`;

    if (normalizedAction) {
      void sendNotification({
        recipientType: complainerRole,
        recipientId: complainerId,
        eventType: 'dispute.resolved',
        title: `Complaint ${disputeNumberForNotify} ${updatedDispute.status}`,
        body: `Your complaint has been reviewed and marked as ${updatedDispute.status}.`,
        href,
        data: { disputeId: updatedDispute.id, bookingId: updatedDispute.bookingId },
      }).catch(() => {});
    } else {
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
  }

  return updatedDispute;
}
