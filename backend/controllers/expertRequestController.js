import {
  cancelExpertBooking,
  decideExpertRequest,
  getExpertCancellationPreview,
  getExpertRequestDetail,
  listExpertRequests,
} from '../services/expert/expertRequestService.js';
import {
  BOOKING_ALREADY_STARTED_MESSAGE,
  BOOKING_USE_DECLINE_FLOW_MESSAGE,
  formatBookingSessionActiveMessage,
} from '../services/bookingCancellationPolicy.js';
import { sendNotification } from '../services/notificationService.js';

const ALLOWED_STATUSES = new Set(['all', 'new', 'pending', 'upcoming', 'completed', 'cancelled', 'accepted', 'declined']);
const ERROR_RESPONSES = {
  EXPERT_NOT_FOUND: [403, 'Authenticated expert account was not found'],
  REQUEST_NOT_FOUND: [404, 'Booking request not found'],
  INVALID_DECISION: [422, 'decision must be accepted or declined'],
  INVALID_DECLINE_REASON: [422, 'A supported reasonCode is required when declining'],
  DECLINE_NOTES_TOO_LONG: [422, 'reasonNotes cannot exceed 1000 characters'],
  INVALID_CANCEL_REASON: [422, 'A supported reasonCode is required when cancelling'],
  CANCEL_NOTES_REQUIRED: [422, 'Please provide a reason note for the client when cancelling'],
  CANCEL_NOTES_TOO_LONG: [422, 'reasonNotes cannot exceed 1000 characters'],
  REQUEST_ALREADY_DECIDED: [409, 'This request has already received the opposite decision'],
  REQUEST_NOT_DECIDABLE: [409, 'This booking is not awaiting an expert decision'],
  BOOKING_USE_DECLINE_FLOW: [409, BOOKING_USE_DECLINE_FLOW_MESSAGE],
  BOOKING_ALREADY_CANCELLED: [409, 'This booking has already been cancelled'],
  BOOKING_ALREADY_COMPLETED: [409, 'Completed sessions cannot be cancelled'],
  BOOKING_ALREADY_DECLINED: [409, 'Declined booking requests cannot be cancelled'],
  BOOKING_ALREADY_STARTED: [409, BOOKING_ALREADY_STARTED_MESSAGE],
  BOOKING_SESSION_ACTIVE: [409, formatBookingSessionActiveMessage()],
  BOOKING_NOT_CANCELLABLE: [409, 'This booking cannot be cancelled in its current status'],
  PAYMENT_NOT_CAPTURED: [409, 'The captured booking payment could not be found'],
};

function handleError(error, res, operation) {
  const [status, defaultMessage] = ERROR_RESPONSES[error.message] || [500, `Unable to ${operation}`];
  const message = error.message === 'BOOKING_SESSION_ACTIVE'
    ? formatBookingSessionActiveMessage(error.joinBeforeMinutes)
    : error.policyMessage || defaultMessage;
  if (status === 500) console.error(`Expert Request ${operation} Error:`, error);
  const body = { message, code: error.message };
  if (error.cutoffAt) body.cutoffAt = error.cutoffAt;
  return res.status(status).json(body);
}

export async function getRequest(req, res) {
  try {
    return res.status(200).json({ request: await getExpertRequestDetail(req.user.id, req.params.bookingId) });
  } catch (error) {
    return handleError(error, res, 'get request');
  }
}

export async function getRequests(req, res) {
  const status = String(req.query.status || 'all').toLowerCase();
  const sort = String(req.query.sort || 'newest').toLowerCase();
  const page = Number.parseInt(req.query.page || '1', 10);
  const limit = Number.parseInt(req.query.limit || '20', 10);
  if (!ALLOWED_STATUSES.has(status)) return res.status(422).json({ message: 'Invalid status filter' });
  if (!['newest', 'oldest'].includes(sort)) return res.status(422).json({ message: 'sort must be newest or oldest' });
  if (!Number.isInteger(page) || page < 1) return res.status(422).json({ message: 'page must be a positive integer' });
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return res.status(422).json({ message: 'limit must be between 1 and 100' });
  }
  try {
    return res.status(200).json(await listExpertRequests(req.user.id, { status, sort, page, limit }));
  } catch (error) {
    return handleError(error, res, 'list requests');
  }
}

export async function updateRequestDecision(req, res) {
  try {
    const request = await decideExpertRequest(req.user.id, req.params.bookingId, req.body || {});
    void sendNotification({ recipientType: 'seeker', recipientId: request.seekerId,
      eventType: request.requestStatus === 'accepted' ? 'booking.accepted' : 'booking.declined',
      dedupeKey: `booking.decision:${request.id}`,
      title: request.requestStatus === 'accepted' ? 'Booking accepted' : 'Booking declined',
      body: request.requestStatus === 'accepted'
        ? `${request.expertName} accepted your booking request.`
        : `${request.expertName} declined your booking request${request.declineReasonNotes ? `: ${request.declineReasonNotes}` : '.'}`,
      href: `/seeker/bookings/${request.id}/`, data: { bookingId: request.id, status: request.status } }).catch(console.error);
    return res.status(200).json({
      message: request.requestStatus === 'accepted'
        ? 'Booking request accepted'
        : request.paymentStatus === 'refunded'
          ? 'Booking request declined and refund completed'
          : 'Booking request declined and refund initiated',
      request,
    });
  } catch (error) {
    return handleError(error, res, 'update decision');
  }
}

export async function getCancellationPreview(req, res) {
  try {
    const preview = await getExpertCancellationPreview(req.user.id, req.params.bookingId);
    return res.status(200).json({ preview });
  } catch (error) {
    return handleError(error, res, 'get cancellation preview');
  }
}

export async function cancelRequest(req, res) {
  try {
    const idempotencyKey = req.body?.idempotencyKey || req.get?.('Idempotency-Key') || undefined;
    const result = await cancelExpertBooking(req.user.id, req.params.bookingId, {
      ...(req.body || {}),
      idempotencyKey,
    });
    const message = result.reused
      ? 'Booking cancellation already processed'
      : result.refundOutcome === 'retry_pending'
        ? 'Session cancelled and client gateway refund queued for review'
        : result.refundOutcome === 'completed'
          ? 'Session cancelled and client refund completed'
          : 'Session cancelled and client refund initiated';
    return res.status(200).json({
      message,
      request: result.request,
      refundOutcome: result.refundOutcome,
      reused: result.reused,
    });
  } catch (error) {
    return handleError(error, res, 'cancel session');
  }
}
