import {
  cancelAdminBooking,
  getAdminBookingDetail,
  listAdminBookings,
} from '../services/admin/adminBookingService.js';

const ALLOWED_STATUS_FILTERS = new Set([
  'all',
  'confirmed',
  'awaiting_expert',
  'completed',
  'cancelled',
  'payment_failed',
  'expired',
  'payment_pending',
  'declined',
  'disputed',
]);

const ALLOWED_CONSULTATION_TYPES = new Set([
  'all',
  'video',
  'text',
  'written',
  'chat',
  'shoutout',
  'audio',
  'group',
  'live',
]);

const ERROR_RESPONSES = {
  BOOKING_NOT_FOUND: [404, 'Booking not found'],
  INVALID_CANCEL_REASON: [422, 'A supported admin cancellation reasonCode is required'],
  INVALID_SETTLEMENT_HOLD_FLAG: [422, 'holdSettlementForReview must be a boolean'],
  SEEKER_NOTES_REQUIRED: [422, 'A Seeker-facing cancellation note is required'],
  EXPERT_NOTES_REQUIRED: [422, 'An Expert-facing cancellation note is required'],
  CANCEL_NOTES_TOO_LONG: [422, 'Cancellation notes cannot exceed 1000 characters'],
  BOOKING_ALREADY_CANCELLED: [409, 'This booking has already been cancelled'],
  BOOKING_ALREADY_COMPLETED: [409, 'Completed sessions cannot be cancelled'],
  BOOKING_ALREADY_DECLINED: [409, 'Declined booking requests cannot be cancelled'],
  BOOKING_NOT_CANCELLABLE: [409, 'This booking cannot be cancelled in its current status'],
  PAYMENT_NOT_CAPTURED: [409, 'The captured booking payment could not be found'],
};

function handleAdminBookingError(error, res, operation) {
  const [status, defaultMessage] = ERROR_RESPONSES[error.message] || [
    500,
    `Unable to ${operation}`,
  ];
  const message = error.policyMessage || defaultMessage;
  if (status === 500) {
    console.error(`Admin Booking ${operation} Error:`, error);
  }
  const body = { message, code: error.message };
  if (error.cutoffAt) body.cutoffAt = error.cutoffAt;
  return res.status(status).json(body);
}

export async function getAdminBookings(req, res) {
  const status = String(req.query.status || 'all').trim().toLowerCase();
  const consultationType = String(req.query.consultationType || 'all').trim().toLowerCase();
  const search = String(req.query.search || '').trim();
  const page = Number.parseInt(req.query.page || '1', 10);
  const limit = Number.parseInt(req.query.limit || '20', 10);

  if (!ALLOWED_STATUS_FILTERS.has(status)) {
    return res.status(422).json({ message: 'Invalid status filter' });
  }
  if (!ALLOWED_CONSULTATION_TYPES.has(consultationType)) {
    return res.status(422).json({ message: 'Invalid consultationType filter' });
  }
  if (!Number.isInteger(page) || page < 1) {
    return res.status(422).json({ message: 'page must be a positive integer' });
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return res.status(422).json({ message: 'limit must be between 1 and 100' });
  }

  try {
    const result = await listAdminBookings({
      status,
      consultationType,
      search,
      page,
      limit,
    });
    return res.status(200).json(result);
  } catch (error) {
    return handleAdminBookingError(error, res, 'list bookings');
  }
}

export async function getAdminBookingById(req, res) {
  try {
    const detail = await getAdminBookingDetail(req.params.bookingId);
    return res.status(200).json(detail);
  } catch (error) {
    return handleAdminBookingError(error, res, 'get booking detail');
  }
}

export async function cancelBookingByAdmin(req, res) {
  try {
    const idempotencyKey = req.body?.idempotencyKey || req.get?.('Idempotency-Key') || undefined;
    const result = await cancelAdminBooking((req.admin?.id ?? req.adminUser?.id ?? req.user?.id), req.params.bookingId, {
      ...(req.body || {}),
      idempotencyKey,
    });

    const message = result.reused
      ? 'Booking cancellation already processed'
      : result.holdSettlementForReview
        ? 'Booking cancelled and financial settlement held for review'
        : result.refundOutcome === 'completed'
          ? 'Booking cancelled and refund completed'
          : result.refundOutcome === 'retry_pending'
            ? 'Booking cancelled and gateway refund queued for manual review'
            : 'Booking cancelled and refund initiated';

    return res.status(200).json({
      message,
      booking: result.booking,
      refundOutcome: result.refundOutcome,
      holdSettlementForReview: result.holdSettlementForReview,
      reused: result.reused,
    });
  } catch (error) {
    return handleAdminBookingError(error, res, 'cancel booking');
  }
}
