import express from 'express';
import { reviewAction, getBookingReview, submitReview } from '../../controllers/reviewController.js';
import { protectSeekerRoute } from '../../middleware/seeker/seekerAuthMiddleware.js';
import {
  cancelBooking,
  createOrder,
  getBooking,
  getBookingOptions,
  getCancellationPreview,
  listBookings,
  pokeBookingExpert,
  previewDiscount,
  verifyPayment,
} from '../../controllers/seeker/seekerBookingController.js';
import { completeSeekerAgoraSession, getSeekerAgoraSession } from '../../controllers/agoraSessionController.js';
import {
  getSeekerTranscript,
  startSeekerTranscription,
  stopSeekerTranscription,
  storeSeekerTranscriptSegment,
} from '../../controllers/agoraTranscriptionController.js';
import { verifySeekerExtensionPayment } from '../../controllers/bookingExtensionController.js';
import { seekerChat } from '../../controllers/bookingChatController.js';
import {
  createSeekerBookingDispute,
  getSeekerBookingDisputes,
} from '../../controllers/adminDisputeController.js';

const router = express.Router();

router.use(protectSeekerRoute({ exemptIdle: true }));
router.get('/bookings/:bookingId/review', reviewAction(getBookingReview));
router.post('/bookings/:bookingId/review', reviewAction(submitReview));
router.get('/experts/:expertId/booking-options', getBookingOptions);
router.get('/bookings', listBookings);
router.post('/bookings/discount-preview', previewDiscount);
router.post('/bookings/orders', createOrder);
router.get('/bookings/:bookingId', getBooking);
router.get('/bookings/:bookingId/cancellation-preview', getCancellationPreview);
router.post('/bookings/:bookingId/cancel', cancelBooking);
router.post('/bookings/:bookingId/poke', pokeBookingExpert);
router.post('/bookings/:bookingId/session/token', getSeekerAgoraSession);
router.post('/bookings/:bookingId/session/complete', completeSeekerAgoraSession);
router.post('/bookings/:bookingId/transcription/start', startSeekerTranscription);
router.post('/bookings/:bookingId/transcription/stop', stopSeekerTranscription);
router.post('/bookings/:bookingId/transcription/segments', storeSeekerTranscriptSegment);
router.get('/bookings/:bookingId/transcript', getSeekerTranscript);
router.post('/bookings/:bookingId/verify-payment', verifyPayment);
router.post('/bookings/:bookingId/extension/verify-payment', verifySeekerExtensionPayment);
router.get('/bookings/:bookingId/messages', seekerChat.list);
router.post('/bookings/:bookingId/messages', seekerChat.send);
router.patch('/bookings/:bookingId/messages/read', seekerChat.read);
router.get('/bookings/:bookingId/dispute', getSeekerBookingDisputes);
router.post('/bookings/:bookingId/dispute', createSeekerBookingDispute);

export default router;
