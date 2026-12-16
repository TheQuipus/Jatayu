import {
  cancelSeekerBooking,
  createBookingOrder,
  getExpertBookingOptions,
  getSeekerBooking,
  getSeekerCancellationPreview,
  listSeekerBookings,
  pokeExpert,
  previewBookingDiscount,
  serializeBooking,
  verifyBookingPayment,
} from '../../services/seeker/bookingService.js';
import { DiscountError } from '../../services/discount/discountService.js';
import { CommissionError } from '../../services/admin/commissionService.js';
import { getBookingPokeConfig } from '../../config/bookingPokes.js';
import { sendNotification } from '../../services/notificationService.js';
import {
  BOOKING_ALREADY_STARTED_MESSAGE,
  formatBookingSessionActiveMessage,
} from '../../services/bookingCancellationPolicy.js';

function notifyBookingCreated(booking, seekerName) {
  if (booking.status === 'awaiting_expert') {
    return sendNotification({ recipientType: 'expert', recipientId: booking.expertId,
      eventType: 'booking.requested', dedupeKey: `booking.requested:${booking.id}`,
      title: 'New booking request', body: `${seekerName || 'A seeker'} requested a ${booking.consultationType} consultation.`,
      href: `/expert/requests/${booking.id}/`, data: { bookingId: booking.id } });
  }
  if (booking.status === 'confirmed') {
    return Promise.all([
      sendNotification({ recipientType: 'expert', recipientId: booking.expertId,
        eventType: 'booking.confirmed', dedupeKey: `booking.auto_confirmed:expert:${booking.id}`,
        title: 'Booking automatically confirmed', body: `${seekerName || 'A seeker'} booked an available ${booking.consultationType} session.`,
        href: `/expert/requests/${booking.id}/`, data: { bookingId: booking.id } }),
      sendNotification({ recipientType: 'seeker', recipientId: booking.seekerId,
        eventType: 'booking.accepted', dedupeKey: `booking.auto_confirmed:seeker:${booking.id}`,
        title: 'Booking confirmed', body: 'Your booking was automatically accepted by the expert.',
        href: `/seeker/bookings/${booking.id}/`, data: { bookingId: booking.id } }),
    ]);
  }
  return Promise.resolve();
}

const ERROR_RESPONSES = {
  MISSING_BOOKING_FIELDS: [400, 'expertId, idempotencyKey, subject, context, and scheduledStartAt are required'],
  INVALID_BOOKING_FIELDS: [422, 'Booking fields exceed their allowed length'],
  INVALID_CONSULTATION_TYPE: [422, 'Unsupported consultation type'],
  SESSION_TYPE_UNAVAILABLE: [422, 'This session type is currently unavailable for booking'],
  INVALID_BOOKING_TIME: [422, 'scheduledStartAt must be a valid future ISO date'],
  BOOKING_TIME_PASSED: [422, 'The selected session start time has already passed. Please select a new slot.'],
  BOOKING_LEAD_TIME_NOT_MET: [422, 'The selected slot no longer meets the expert minimum notice period. Please select a new slot.'],
  INVALID_BOOKING_DURATION: [422, 'durationMinutes must be a whole number between 1 and 360'],
  INVALID_FROM_DATE: [422, 'from must be a valid date'],
  EXPERT_NOT_FOUND: [404, 'Approved expert not found'],
  SEEKER_NOT_FOUND: [404, 'Seeker not found'],
  BOOKING_NOT_FOUND: [404, 'Booking not found'],
  EXPERT_UNAVAILABLE: [409, 'Expert is not available at the requested time'],
  SLOT_UNAVAILABLE: [409, 'This slot is no longer available'],
  FORMAT_NOT_OFFERED: [422, 'The expert does not offer the selected consultation type'],
  BOOKING_OUTSIDE_ADVANCE_WINDOW: [422, 'The requested time is outside the expert booking window'],
  MISSING_PAYMENT_FIELDS: [400, 'Razorpay order ID, payment ID, and signature are required'],
  INVALID_PAYMENT_SIGNATURE: [400, 'Invalid Razorpay payment signature'],
  PAYMENT_MISMATCH: [409, 'Payment does not match this booking'],
  PAYMENT_ORDER_FAILED: [502, 'Unable to create Razorpay payment order'],
  BOOKING_NOT_AWAITING_EXPERT: [409, 'This booking is no longer awaiting the expert response'],
  POKE_LIMIT_REACHED: [409, 'Maximum number of pokes reached for this booking'],
  POKE_TOO_EARLY: [429, 'Please wait before poking the expert again'],
  INVALID_CANCEL_REASON: [422, 'Please select a valid cancellation reason'],
  CANCEL_NOTES_REQUIRED: [422, 'Please provide additional details when selecting Other'],
  CANCEL_NOTES_TOO_LONG: [422, 'Cancellation notes cannot exceed 1000 characters'],
  BOOKING_SESSION_ACTIVE: [409, formatBookingSessionActiveMessage(15)],
  BOOKING_ALREADY_STARTED: [409, BOOKING_ALREADY_STARTED_MESSAGE],
  BOOKING_ALREADY_CANCELLED: [409, 'This booking has already been cancelled'],
  BOOKING_ALREADY_COMPLETED: [409, 'Completed sessions cannot be cancelled'],
  BOOKING_ALREADY_DECLINED: [409, 'Declined bookings cannot be cancelled'],
  BOOKING_NOT_CANCELLABLE: [409, 'This booking cannot be cancelled in its current state'],
  PAYMENT_NOT_CAPTURED: [409, 'The captured booking payment could not be found'],
  DISCOUNT_OVERRIDDEN_BY_EXPERT: [409, 'The selected Admin discount is overridden by an eligible Expert discount.'],
  SELECTED_DISCOUNT_UNAVAILABLE: [409, 'The selected discount is invalid, expired, or no longer eligible.'],
  MULTIPLE_DISCOUNTS_NOT_ALLOWED: [400, 'Only one discount can be applied per booking.'],
};

function handleBookingError(error, res, operation) {
  if (error instanceof DiscountError || error instanceof CommissionError) {
    return res.status(error.status).json({
      message: error.message,
      code: error.code,
      ...(error.details ? { details: error.details } : {}),
    });
  }
  const [status, defaultMessage] = ERROR_RESPONSES[error.message] || [500, `Unable to ${operation}`];
  const message = error.message === 'BOOKING_SESSION_ACTIVE'
    ? formatBookingSessionActiveMessage(error.joinBeforeMinutes ?? 15)
    : defaultMessage;
  if (status === 500) console.error(`Seeker Booking ${operation} Error:`, error);
  return res.status(status).json({
    message,
    code: error.message,
    ...(error.nextAllowedAt ? { nextAllowedAt: error.nextAllowedAt } : {}),
    ...(error.cutoffAt ? { cutoffAt: error.cutoffAt } : {}),
    ...(error.serverNow ? { serverNow: error.serverNow } : {}),
    ...(error.minimumLeadTimeMinutes !== undefined
      ? { minimumLeadTimeMinutes: error.minimumLeadTimeMinutes, earliestStartAt: error.earliestStartAt }
      : {}),
    ...(error.advanceBookingWindowDays !== undefined
      ? { advanceBookingWindowDays: error.advanceBookingWindowDays, latestStartAt: error.latestStartAt }
      : {}),
  });
}

export async function getBookingOptions(req, res) {
  try {
    const requestedDays = req.query.days === undefined ? 28 : Number.parseInt(req.query.days, 10);
    if (!Number.isInteger(requestedDays) || requestedDays < 1 || requestedDays > 90) {
      return res.status(422).json({ message: 'days must be between 1 and 90' });
    }
    const options = await getExpertBookingOptions(req.params.expertId, req.query.from, requestedDays);
    if (!options) return res.status(404).json({ message: 'Approved expert not found' });
    return res.status(200).json({ bookingOptions: options });
  } catch (error) {
    return handleBookingError(error, res, 'retrieve booking options');
  }
}

export async function previewDiscount(req, res) {
  try {
    const preview = await previewBookingDiscount(req.user?.id || null, req.body);
    return res.status(200).json({ preview });
  } catch (error) {
    return handleBookingError(error, res, 'preview discount');
  }
}

export async function createOrder(req, res) {
  try {
    const result = await createBookingOrder(req.user.id, req.body);
    const payment = result.payment;
    if (!result.reused) void notifyBookingCreated(result.booking, req.user.fullName).catch(console.error);
    return res.status(result.reused ? 200 : 201).json({
      booking: serializeBooking(result.booking, await getBookingPokeConfig()),
      checkoutRequired: result.booking.payableAmount > 0
        && !['paid', 'paid_with_credits'].includes(result.booking.paymentStatus),
      razorpayOrder: payment ? {
        id: payment.razorpayOrderId,
        amount: payment.amount,
        currency: payment.currency,
      } : null,
      reused: result.reused,
    });
  } catch (error) {
    return handleBookingError(error, res, 'create booking');
  }
}

export async function verifyPayment(req, res) {
  try {
    const booking = await verifyBookingPayment(req.user.id, req.params.bookingId, req.body);
    return res.status(200).json({
      message: booking.status === 'confirmed'
        ? 'Payment confirmed and booking automatically accepted'
        : booking.status === 'awaiting_expert'
          ? 'Payment confirmed and booking request sent to the expert'
          : 'Payment verified and awaiting capture confirmation',
      booking: serializeBooking(booking, await getBookingPokeConfig()),
    });
  } catch (error) {
    return handleBookingError(error, res, 'verify payment');
  }
}

export async function listBookings(req, res) {
  try {
    return res.status(200).json({ bookings: await listSeekerBookings(req.user.id) });
  } catch (error) {
    return handleBookingError(error, res, 'list bookings');
  }
}

export async function getBooking(req, res) {
  try {
    const booking = await getSeekerBooking(req.user.id, req.params.bookingId);
    if (!booking) return res.status(404).json({ message: 'Booking not found' });
    return res.status(200).json({ booking });
  } catch (error) {
    return handleBookingError(error, res, 'retrieve booking');
  }
}

export async function pokeBookingExpert(req, res) {
  try {
    const booking = await pokeExpert(req.user.id, req.params.bookingId);
    void sendNotification({ recipientType: 'expert', recipientId: booking.expertId,
      eventType: 'booking.poked', dedupeKey: `booking.poked:${booking.id}:${booking.pokeCount}`,
      title: 'Booking reminder', body: `${req.user.fullName || 'A seeker'} reminded you about a booking request.`,
      href: `/expert/requests/${booking.id}/`, data: { bookingId: booking.id } }).catch(console.error);
    return res.status(200).json({ message: 'Expert poked successfully', booking });
  } catch (error) {
    return handleBookingError(error, res, 'poke expert');
  }
}

export async function getCancellationPreview(req, res) {
  try {
    const preview = await getSeekerCancellationPreview(req.user.id, req.params.bookingId);
    return res.status(200).json({ preview });
  } catch (error) {
    return handleBookingError(error, res, 'preview booking cancellation');
  }
}

export async function cancelBooking(req, res) {
  try {
    const body = req.body || {};
    const idempotencyKey = body.idempotencyKey || req.get?.('Idempotency-Key') || null;
    const result = await cancelSeekerBooking(req.user.id, req.params.bookingId, {
      reasonCode: body.reasonCode,
      reasonNotes: body.reasonNotes,
      idempotencyKey,
    });
    let message = 'Booking cancelled successfully';
    if (result.refundOutcome === 'completed') {
      message = 'Booking cancelled and refund completed';
    } else if (result.refundOutcome === 'pending') {
      message = 'Booking cancelled and refund initiated';
    } else if (result.refundOutcome === 'retry_pending') {
      message = 'Booking cancelled; gateway refund has been queued for review';
    }
    return res.status(200).json({
      message,
      booking: result.booking,
      refundOutcome: result.refundOutcome,
      reused: result.reused,
    });
  } catch (error) {
    return handleBookingError(error, res, 'cancel booking');
  }
}
