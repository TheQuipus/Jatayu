import { Op } from 'sequelize';
import {
  Booking,
  BookingAuditLog,
  BookingDispute,
  BookingPayment,
  BookingReview,
  Expert,
  Seeker,
} from '../../models/index.js';
import { getBookingCancellationConfig } from '../../config/bookingCancellation.js';
import { getAgoraConfig } from '../agoraService.js';
import {
  ADMIN_CANCEL_REASON_CODES,
  CANCELLATION_REASON_LABELS,
  calculateCancellationPolicy,
} from '../bookingCancellationPolicy.js';
import {
  completeEndedBookings,
  executeBookingCancellation,
} from '../seeker/bookingService.js';

const EXPERT_LIST_ATTRIBUTES = [
  'id',
  'fullName',
  'email',
  'phone',
  'profilePhotoSrc',
  'professionalTitle',
  'category',
  'status',
  'isBlacklisted',
];

const SEEKER_LIST_ATTRIBUTES = [
  'id',
  'fullName',
  'email',
  'phone',
  'profilePhotoSrc',
  'location',
];

const CONSULTATION_TYPE_GROUPS = {
  text: ['text', 'written', 'chat'],
  written: ['text', 'written', 'chat'],
  chat: ['text', 'written', 'chat'],
  group: ['group', 'live'],
  live: ['group', 'live'],
  shoutout: ['shoutout', 'audio'],
  audio: ['shoutout', 'audio'],
  video: ['video'],
};

function computeDurationMinutes(scheduledStartAt, scheduledEndAt) {
  const startMs = scheduledStartAt ? new Date(scheduledStartAt).getTime() : NaN;
  const endMs = scheduledEndAt ? new Date(scheduledEndAt).getTime() : NaN;
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return 30;
  }
  return Math.max(1, Math.round((endMs - startMs) / 60_000));
}

function toReferenceId(bookingId) {
  return `REF-${String(bookingId || '').slice(0, 8).toUpperCase()}`;
}

function serializeBookingListItem(booking, expertMap) {
  const data = booking.toJSON ? booking.toJSON() : booking;
  const seeker = data.seeker || null;
  const expert = expertMap.get(data.expertId) || null;
  const payment = Array.isArray(data.payments) ? data.payments[0] : null;
  const durationMinutes = computeDurationMinutes(data.scheduledStartAt, data.scheduledEndAt);

  return {
    id: data.id,
    referenceId: toReferenceId(data.id),
    status: data.status,
    paymentStatus: data.paymentStatus,
    refundReviewStatus: data.refundReviewStatus || null,
    refundStatus: payment?.refundStatus || null,
    holdSettlementForReview:
      data.paymentStatus === 'refund_held'
      || (data.cancelledByRole === 'admin' && data.refundReviewStatus === 'review_required'),
    consultationType: data.consultationType,
    subject: data.subject,
    scheduledStartAt: data.scheduledStartAt,
    scheduledEndAt: data.scheduledEndAt,
    timezone: data.timezone,
    durationMinutes,
    originalConsultationFee: data.originalConsultationFee ?? data.consultationFee,
    discountId: data.discountId || null,
    discountName: data.discountName || null,
    discountCode: data.discountCode || null,
    discountAmount: data.discountAmount || 0,
    consultationFee: data.consultationFee,
    platformFee: data.platformFee,
    gst: data.gst,
    creditsUsed: data.creditsUsed,
    creditAmount: data.creditAmount,
    totalAmount: data.totalAmount,
    payableAmount: data.payableAmount,
    currency: data.currency || 'INR',
    customerId: data.seekerId,
    customerName: seeker?.fullName || 'Client',
    customerEmail: seeker?.email || null,
    customerAvatar: seeker?.profilePhotoSrc || null,
    expertId: data.expertId,
    expertName: expert?.fullName || data.expertName || 'Expert',
    expertEmail: expert?.email || null,
    expertAvatar: expert?.profilePhotoSrc || data.expertProfilePhotoSrc || null,
    expertCategory: expert?.category || null,
    cancelledByRole: data.cancelledByRole || null,
    cancelledAt: data.cancelledAt || null,
    createdAt: data.createdAt,
  };
}

function auditActionTitle(action) {
  switch (action) {
    case 'booking.cancelled':
      return 'Booking Cancelled';
    case 'booking.accepted':
    case 'booking.confirmed':
      return 'Session Confirmed';
    case 'booking.declined':
      return 'Request Declined';
    case 'booking.poked':
      return 'Seeker Poked Expert';
    default:
      return String(action || 'booking.updated')
        .replace(/[._]/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());
  }
}

function buildBookingTimeline(bookingData, payments, review, auditLogs) {
  const events = [];
  const hasAuditAction = (actionName) => auditLogs.some((log) => log.action === actionName);

  if (bookingData.createdAt) {
    events.push({
      id: `milestone-created-${bookingData.id}`,
      action: 'booking.created',
      title: 'Booking Created',
      timestamp: bookingData.createdAt,
      actorRole: 'seeker',
      actorId: bookingData.seekerId,
      reasonCode: null,
      reasonLabel: null,
      notes: bookingData.subject ? `Consultation requested: ${bookingData.subject}` : null,
      metadata: { consultationType: bookingData.consultationType },
    });
  }

  const paidPayment = payments.find((p) => p.paidAt || p.verifiedAt);
  if (paidPayment) {
    events.push({
      id: `milestone-paid-${paidPayment.id || bookingData.id}`,
      action: 'payment.captured',
      title: 'Payment Verified',
      timestamp: paidPayment.paidAt || paidPayment.verifiedAt,
      actorRole: 'system',
      actorId: null,
      reasonCode: null,
      reasonLabel: null,
      notes: 'Gateway payment verified and captured.',
      metadata: {
        razorpayPaymentId: paidPayment.razorpayPaymentId || null,
        amount: paidPayment.amount,
      },
    });
  } else if (Number(bookingData.creditsUsed || 0) > 0 && Number(bookingData.payableAmount || 0) === 0 && bookingData.createdAt) {
    events.push({
      id: `milestone-credits-${bookingData.id}`,
      action: 'payment.credits',
      title: 'Paid with Wallet Credits',
      timestamp: bookingData.createdAt,
      actorRole: 'seeker',
      actorId: bookingData.seekerId,
      reasonCode: null,
      reasonLabel: null,
      notes: `${bookingData.creditsUsed} wallet credits applied.`,
      metadata: { creditsUsed: bookingData.creditsUsed },
    });
  }

  if (bookingData.confirmedAt) {
    events.push({
      id: `milestone-confirmed-${bookingData.id}`,
      action: 'booking.confirmed',
      title: 'Session Confirmed',
      timestamp: bookingData.confirmedAt,
      actorRole: 'expert',
      actorId: bookingData.expertId,
      reasonCode: null,
      reasonLabel: null,
      notes: 'Expert confirmed the consultation schedule.',
      metadata: null,
    });
  } else if (bookingData.status === 'declined' && bookingData.expertRespondedAt) {
    const declineLabel = bookingData.declineReasonCode
      ? CANCELLATION_REASON_LABELS[bookingData.declineReasonCode] || bookingData.declineReasonCode
      : null;
    events.push({
      id: `milestone-declined-${bookingData.id}`,
      action: 'booking.declined',
      title: 'Request Declined by Expert',
      timestamp: bookingData.expertRespondedAt,
      actorRole: 'expert',
      actorId: bookingData.expertId,
      reasonCode: bookingData.declineReasonCode || null,
      reasonLabel: declineLabel,
      notes: bookingData.declineReasonNotes || declineLabel || 'Expert declined the booking request.',
      metadata: null,
    });
  }

  if (Number(bookingData.pokeCount || 0) > 0 && bookingData.lastPokedAt) {
    events.push({
      id: `milestone-poked-${bookingData.id}`,
      action: 'booking.poked',
      title: 'Seeker Sent Reminder Poke',
      timestamp: bookingData.lastPokedAt,
      actorRole: 'seeker',
      actorId: bookingData.seekerId,
      reasonCode: null,
      reasonLabel: null,
      notes: `Reminder poke #${bookingData.pokeCount} sent to expert.`,
      metadata: { pokeCount: bookingData.pokeCount },
    });
  }

  for (const rawLog of auditLogs) {
    const log = rawLog.toJSON ? rawLog.toJSON() : rawLog;
    const reasonLabel = log.reasonCode
      ? CANCELLATION_REASON_LABELS[log.reasonCode] || log.reasonCode
      : null;
    events.push({
      id: log.id || `audit-${log.action}-${log.createdAt}`,
      action: log.action,
      title: auditActionTitle(log.action),
      timestamp: log.createdAt,
      actorRole: log.actorRole,
      actorId: log.actorId || null,
      reasonCode: log.reasonCode || null,
      reasonLabel,
      notes: log.notes || reasonLabel || null,
      metadata: log.metadata || null,
    });
  }

  if (bookingData.status === 'cancelled' && bookingData.cancelledAt && !hasAuditAction('booking.cancelled')) {
    const reasonLabel = bookingData.cancellationReasonCode
      ? CANCELLATION_REASON_LABELS[bookingData.cancellationReasonCode] || bookingData.cancellationReasonCode
      : null;
    events.push({
      id: `milestone-cancelled-${bookingData.id}`,
      action: 'booking.cancelled',
      title: 'Booking Cancelled',
      timestamp: bookingData.cancelledAt,
      actorRole: bookingData.cancelledByRole || 'system',
      actorId: bookingData.cancelledById || null,
      reasonCode: bookingData.cancellationReasonCode || null,
      reasonLabel,
      notes: bookingData.cancellationNotes || reasonLabel || 'Booking cancelled.',
      metadata: {
        tier: bookingData.cancellationTier || null,
        refundPercentage: bookingData.refundPercentage ?? null,
        holdSettlementForReview: bookingData.paymentStatus === 'refund_held',
        expertNotes: bookingData.expertCancellationNotes || null,
      },
    });
  }

  if (bookingData.status === 'completed' && bookingData.scheduledEndAt) {
    events.push({
      id: `milestone-completed-${bookingData.id}`,
      action: 'booking.completed',
      title: 'Session Completed',
      timestamp: bookingData.scheduledEndAt,
      actorRole: 'system',
      actorId: null,
      reasonCode: null,
      reasonLabel: null,
      notes: 'Scheduled consultation window completed.',
      metadata: null,
    });
  }

  if (review?.createdAt) {
    events.push({
      id: `milestone-reviewed-${review.id || bookingData.id}`,
      action: 'booking.reviewed',
      title: 'Seeker Submitted Review',
      timestamp: review.createdAt,
      actorRole: 'seeker',
      actorId: bookingData.seekerId,
      reasonCode: null,
      reasonLabel: null,
      notes: review.rating ? `Rated ${review.rating}/5` : 'Feedback submitted.',
      metadata: { rating: review.rating ?? null },
    });
  }

  return events
    .filter((event) => Boolean(event.timestamp))
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
}

function getSearchableFormatLabels(rawType) {
  const normalized = String(rawType || '').trim().toLowerCase();
  switch (normalized) {
    case 'video':
      return ['video', '1:1 video call'];
    case 'text':
    case 'written':
    case 'chat':
      return [normalized, 'text', 'text messaging', '1:1 chat'];
    case 'shoutout':
    case 'audio':
      return [normalized, 'shoutout', 'video shoutout'];
    case 'group':
    case 'live':
      return [normalized, 'group', 'live chat', 'group session'];
    default:
      return normalized ? [normalized] : [];
  }
}

function buildBookingSearchHaystack(bookingData, expert) {
  const seeker = bookingData.seeker || null;
  const durationMinutes = computeDurationMinutes(
    bookingData.scheduledStartAt,
    bookingData.scheduledEndAt,
  );
  const parts = [
    seeker?.fullName,
    seeker?.email,
    expert?.fullName || bookingData.expertName,
    expert?.email,
    expert?.category,
    expert?.professionalTitle || bookingData.expertProfessionalTitle,
    bookingData.id,
    toReferenceId(bookingData.id),
    bookingData.subject,
    bookingData.topic,
    ...getSearchableFormatLabels(bookingData.consultationType),
    `${durationMinutes} mins`,
    `${durationMinutes} min`,
  ];
  return parts
    .filter((value) => value !== null && value !== undefined && String(value).trim() !== '')
    .map((value) => String(value).toLowerCase())
    .join(' ');
}

async function getPaymentFailedWhereClause() {
  const failedPayments = await BookingPayment.findAll({
    where: { status: 'failed' },
    attributes: ['bookingId'],
  });
  const failedPaymentBookingIds = [
    ...new Set(failedPayments.map((payment) => payment.bookingId).filter(Boolean)),
  ];
  const orClauses = [
    { status: 'payment_failed' },
    { paymentStatus: 'failed' },
  ];
  if (failedPaymentBookingIds.length > 0) {
    orClauses.push({
      status: 'payment_pending',
      id: { [Op.in]: failedPaymentBookingIds },
    });
  }
  return { [Op.or]: orClauses };
}

export async function getAdminBookingKpis() {
  const paymentFailedWhere = await getPaymentFailedWhereClause();
  const [total, confirmed, awaitingExpert, completed, cancelled, paymentFailed, disputed] = await Promise.all([
    Booking.count(),
    Booking.count({ where: { status: 'confirmed' } }),
    Booking.count({ where: { status: 'awaiting_expert' } }),
    Booking.count({ where: { status: 'completed' } }),
    Booking.count({ where: { status: 'cancelled' } }),
    Booking.count({ where: paymentFailedWhere }),
    typeof BookingDispute?.count === 'function'
      ? BookingDispute.count({ where: { status: { [Op.in]: ['open', 'under_review'] } } }).catch((err) => {
          const code = err?.original?.code || err?.parent?.code || err?.code;
          if (code === 'ER_NO_SUCH_TABLE') return 0;
          throw err;
        })
      : Promise.resolve(0),
  ]);

  return {
    total,
    confirmed,
    awaiting_expert: awaitingExpert,
    completed,
    cancelled,
    payment_failed: paymentFailed,
    disputed,
  };
}

export async function listAdminBookings(options = {}) {
  await completeEndedBookings();

  const page = Math.max(1, Number.parseInt(options.page || '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(options.limit || '20', 10) || 20));
  const status = String(options.status || 'all').trim().toLowerCase();
  const consultationType = String(options.consultationType || 'all').trim().toLowerCase();
  const search = String(options.search || '').trim();

  const kpis = await getAdminBookingKpis();

  if (status === 'disputed') {
    return {
      items: [],
      total: 0,
      page,
      totalPages: 1,
      limit,
      kpis,
    };
  }

  const where = {};
  if (status === 'payment_failed') {
    const paymentFailedWhere = await getPaymentFailedWhereClause();
    where[Op.or] = paymentFailedWhere[Op.or];
  } else if (status && status !== 'all') {
    where.status = status;
  }
  if (consultationType && consultationType !== 'all') {
    const typeGroup = CONSULTATION_TYPE_GROUPS[consultationType];
    where.consultationType = typeGroup ? { [Op.in]: typeGroup } : consultationType;
  }

  const tokens = search
    ? search.toLowerCase().split(/\s+/).filter(Boolean)
    : [];

  let count = 0;
  let rows = [];
  let expertMap = null;

  if (tokens.length > 0) {
    const allRows = await Booking.findAll({
      where,
      include: [
        { model: Seeker, as: 'seeker', attributes: SEEKER_LIST_ATTRIBUTES, required: false },
        { model: BookingPayment, as: 'payments', required: false },
      ],
      order: [['createdAt', 'DESC']],
    });

    const allExpertIds = [...new Set(allRows.map((row) => row.expertId).filter(Boolean))];
    const allExperts = allExpertIds.length
      ? await Expert.findAll({
          where: { id: { [Op.in]: allExpertIds } },
          attributes: EXPERT_LIST_ATTRIBUTES,
        })
      : [];
    expertMap = new Map(
      allExperts.map((expert) => {
        const plain = expert.toJSON ? expert.toJSON() : expert;
        return [plain.id, plain];
      }),
    );

    const matchedRows = allRows.filter((row) => {
      const data = row.toJSON ? row.toJSON() : row;
      const expert = expertMap.get(data.expertId) || null;
      const haystack = buildBookingSearchHaystack(data, expert);
      return tokens.every((token) => haystack.includes(token));
    });

    count = matchedRows.length;
    rows = matchedRows.slice((page - 1) * limit, page * limit);
  } else {
    const result = await Booking.findAndCountAll({
      where,
      include: [
        { model: Seeker, as: 'seeker', attributes: SEEKER_LIST_ATTRIBUTES, required: false },
        { model: BookingPayment, as: 'payments', required: false },
      ],
      distinct: true,
      order: [['createdAt', 'DESC']],
      limit,
      offset: (page - 1) * limit,
    });
    count = result.count;
    rows = result.rows;

    const expertIds = [...new Set(rows.map((row) => row.expertId).filter(Boolean))];
    const experts = expertIds.length
      ? await Expert.findAll({
          where: { id: { [Op.in]: expertIds } },
          attributes: EXPERT_LIST_ATTRIBUTES,
        })
      : [];
    expertMap = new Map(
      experts.map((expert) => {
        const plain = expert.toJSON ? expert.toJSON() : expert;
        return [plain.id, plain];
      }),
    );
  }

  const items = rows.map((row) => serializeBookingListItem(row, expertMap));
  const totalPages = Math.max(1, Math.ceil(count / limit));

  return {
    items,
    total: count,
    page,
    totalPages,
    limit,
    kpis,
  };
}

export async function getAdminBookingDetail(bookingId) {
  await completeEndedBookings();

  const booking = await Booking.findByPk(bookingId, {
    include: [
      { model: Seeker, as: 'seeker', attributes: SEEKER_LIST_ATTRIBUTES, required: false },
      { model: BookingPayment, as: 'payments', required: false },
      { model: BookingReview, as: 'review', required: false },
    ],
  });
  if (!booking) throw new Error('BOOKING_NOT_FOUND');

  const bookingData = booking.toJSON ? booking.toJSON() : booking;
  delete bookingData.idempotencyKey;
  delete bookingData.activeSlotKey;
  delete bookingData.cancellationIdempotencyKey;

  const [expertRecord, auditLogRecords, config, agoraConfig] = await Promise.all([
    Expert.findByPk(bookingData.expertId, { attributes: EXPERT_LIST_ATTRIBUTES }),
    BookingAuditLog.findAll({
      where: { bookingId: bookingData.id },
      order: [['createdAt', 'ASC']],
    }),
    getBookingCancellationConfig(),
    getAgoraConfig(),
  ]);

  const expert = expertRecord?.toJSON ? expertRecord.toJSON() : expertRecord || null;
  const seeker = bookingData.seeker || null;
  const payments = (bookingData.payments || []).map(({ providerPayload, ...payment }) => payment);
  const review = bookingData.review || null;
  delete bookingData.seeker;
  delete bookingData.payments;
  delete bookingData.review;

  const durationMinutes = computeDurationMinutes(
    bookingData.scheduledStartAt,
    bookingData.scheduledEndAt,
  );
  const cancellationPolicy = calculateCancellationPolicy({
    booking: bookingData,
    now: new Date(),
    config,
    agoraConfig,
    actorRole: 'admin',
  });
  const timeline = buildBookingTimeline(bookingData, payments, review, auditLogRecords);
  const auditLogs = auditLogRecords.map((log) => (log.toJSON ? log.toJSON() : log));

  return {
    booking: {
      ...bookingData,
      referenceId: toReferenceId(bookingData.id),
      durationMinutes,
      refundStatus: payments[0]?.refundStatus || null,
      holdSettlementForReview:
        bookingData.paymentStatus === 'refund_held'
        || (bookingData.cancelledByRole === 'admin' && bookingData.refundReviewStatus === 'review_required'),
      cancellationReasonLabel: bookingData.cancellationReasonCode
        ? CANCELLATION_REASON_LABELS[bookingData.cancellationReasonCode] || bookingData.cancellationReasonCode
        : null,
      amounts: {
        originalConsultationFee: bookingData.originalConsultationFee ?? bookingData.consultationFee,
        discountId: bookingData.discountId || null,
        discountName: bookingData.discountName || null,
        discountCode: bookingData.discountCode || null,
        discountAmount: bookingData.discountAmount || 0,
        consultationFee: bookingData.consultationFee,
        platformFee: bookingData.platformFee,
        gst: bookingData.gst,
        creditAmount: bookingData.creditAmount,
        total: bookingData.totalAmount,
        payable: bookingData.payableAmount,
        currency: bookingData.currency || 'INR',
        unit: 'paise',
      },
    },
    seeker,
    expert: expert || {
      id: bookingData.expertId,
      fullName: bookingData.expertName,
      profilePhotoSrc: bookingData.expertProfilePhotoSrc || null,
      professionalTitle: bookingData.expertProfessionalTitle || null,
    },
    payments,
    review,
    auditLogs,
    timeline,
    cancellationPolicy,
  };
}

export async function cancelAdminBooking(adminId, bookingId, input = {}) {
  const reasonCode = String(input.reasonCode || '').trim().toLowerCase();
  const seekerNotes = String(input.seekerNotes ?? '').trim();
  const expertNotes = String(input.expertNotes ?? '').trim();
  const hasHoldFlag = Object.prototype.hasOwnProperty.call(input, 'holdSettlementForReview')
    && input.holdSettlementForReview !== undefined;
  const holdSettlementForReview = hasHoldFlag ? input.holdSettlementForReview : false;
  const idempotencyKey = input.idempotencyKey
    ? String(input.idempotencyKey).trim().slice(0, 100)
    : null;

  if (!ADMIN_CANCEL_REASON_CODES.has(reasonCode)) {
    throw new Error('INVALID_CANCEL_REASON');
  }
  if (hasHoldFlag && typeof input.holdSettlementForReview !== 'boolean') {
    throw new Error('INVALID_SETTLEMENT_HOLD_FLAG');
  }
  if (!seekerNotes) {
    throw new Error('SEEKER_NOTES_REQUIRED');
  }
  if (seekerNotes.length > 1000) {
    throw new Error('CANCEL_NOTES_TOO_LONG');
  }
  if (!expertNotes) {
    throw new Error('EXPERT_NOTES_REQUIRED');
  }
  if (expertNotes.length > 1000) {
    throw new Error('CANCEL_NOTES_TOO_LONG');
  }

  const { booking: refreshed, refundOutcome, reused } = await executeBookingCancellation({
    bookingWhere: { id: bookingId },
    actorRole: 'admin',
    actorId: adminId,
    reasonCode,
    reasonNotes: seekerNotes,
    expertReasonNotes: expertNotes,
    holdSettlementForReview,
    idempotencyKey,
  });

  const detail = await getAdminBookingDetail(refreshed.id);
  return {
    booking: detail.booking,
    detail,
    refundOutcome,
    holdSettlementForReview: detail.booking.paymentStatus === 'refund_held',
    reused,
  };
}
