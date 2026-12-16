import express from 'express';
import { reviewAction, expertReviews, replyToReview } from '../controllers/reviewController.js';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import {
  getProfile,
  updateProfile,
  submitOnboarding,
  suggestOnboardingIdentity,
  recommendOnboardingSkills,
} from '../controllers/expertController.js';
import { protect, protectExpertRoute } from '../middleware/authMiddleware.js';
import {
  cancelRequest,
  getCancellationPreview,
  getRequest,
  getRequests,
  updateRequestDecision,
} from '../controllers/expertRequestController.js';
import {
  getDigilockerKycStatus,
  handleDigilockerCallback,
  startDigilockerKyc,
} from '../controllers/digilockerController.js';
import { connectLinkedin } from '../controllers/linkedinController.js';
import { completeExpertAgoraSession, getExpertAgoraSession } from '../controllers/agoraSessionController.js';
import {
  getExpertTranscript,
  startExpertTranscription,
  stopExpertTranscription,
  storeExpertTranscriptSegment,
} from '../controllers/agoraTranscriptionController.js';
import { expertChat } from '../controllers/bookingChatController.js';
import { exportAccountData, logoutCurrentSession, softDeleteAccount } from '../controllers/expertAccountController.js';
import { getSecurity, updateTwoFactor, updatePassword, logoutOtherSessions, revokeSession, requestContactVerification, verifyContact, getNotificationPreferences, updateNotificationPreferences } from '../controllers/expertSecurityController.js';
import { calendarCallback, connectCalendar, getCalendarConnections, removeCalendarConnection, syncCalendarNow } from '../controllers/expertCalendarController.js';
import { getEarnings } from '../controllers/expertEarningsController.js';
import {
  createExpertDiscount,
  deleteExpertDiscount,
  listExpertDiscounts,
  toggleExpertDiscountStatus,
  updateExpertDiscount,
} from '../controllers/expertDiscountController.js';
import {
  createExpertBookingDispute,
  getExpertBookingDisputes,
} from '../controllers/adminDisputeController.js';
import { getDashboardSummary } from '../controllers/expertDashboardController.js';
import {
  createSampleAnswer,
  deleteSampleAnswer,
  getSampleAnswers,
  improveSampleAnswer,
  setSampleAnswerPublishStatus,
  updateSampleAnswer,
} from '../controllers/expertSampleAnswerController.js';

const router = express.Router();
const securityAction = (handler) => async (req, res, next) => {
  try {
    await handler(req, res, next);
  } catch (error) {
    console.error('Expert Security Error:', error.message);
    if (!res.headersSent) res.status(500).json({ message: 'Unable to process security request' });
  }
};

// Configure multer disk storage for profile photo uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = './uploads';
    // Ensure upload directory exists
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname);
    cb(null, `profile-${uniqueSuffix}${ext}`);
  }
});

// File filter validation
const upload = multer({
  storage: storage,
  fileFilter: (req, file, cb) => {
    const filetypes = /jpeg|jpg|png|webp/;
    const mimetype = filetypes.test(file.mimetype);
    const extname = filetypes.test(path.extname(file.originalname).toLowerCase());
    
    if (mimetype && extname) {
      return cb(null, true);
    }
    cb(new Error('Only image files (jpeg, jpg, png, webp) are allowed!'));
  },
  limits: {
    fileSize: 5 * 1024 * 1024,
    fieldSize: 256 * 1024,
    fields: 50,
  }
});

const protectIdleExempt = protectExpertRoute({ exemptIdle: true });

// Profile endpoints
router.get('/me', protect, getProfile);
router.get('/dashboard-summary', protect, getDashboardSummary);
router.get('/sample-answers', protect, getSampleAnswers);
router.post('/sample-answers/ai-improve', protect, improveSampleAnswer);
router.post('/sample-answers', protect, createSampleAnswer);
router.put('/sample-answers/:sampleAnswerId', protect, updateSampleAnswer);
router.patch('/sample-answers/:sampleAnswerId/publish', protect, setSampleAnswerPublishStatus);
router.delete('/sample-answers/:sampleAnswerId', protect, deleteSampleAnswer);
router.get('/reviews', protect, reviewAction(expertReviews));
router.put('/reviews/:reviewId/reply', protect, reviewAction(replyToReview));
router.get('/security', protect, securityAction(getSecurity));
router.patch('/security/two-factor', protect, securityAction(updateTwoFactor));
router.patch('/security/password', protect, securityAction(updatePassword));
router.post('/security/sessions/logout-others', protect, securityAction(logoutOtherSessions));
router.delete('/security/sessions/:sessionId', protect, securityAction(revokeSession));
router.post('/security/contact/request', protect, securityAction(requestContactVerification));
router.post('/security/contact/verify', protect, securityAction(verifyContact));
router.get('/notification-preferences', protect, securityAction(getNotificationPreferences));
router.put('/notification-preferences', protect, securityAction(updateNotificationPreferences));
router.get('/account/export', protect, securityAction(exportAccountData));
router.post('/account/logout', protectIdleExempt, securityAction(logoutCurrentSession));
router.delete('/account', protect, securityAction(softDeleteAccount));
router.get('/earnings', protect, getEarnings);
router.get('/discounts', protect, listExpertDiscounts);
router.post('/discounts', protect, createExpertDiscount);
router.patch('/discounts/:discountId', protect, updateExpertDiscount);
router.patch('/discounts/:discountId/status', protect, toggleExpertDiscountStatus);
router.delete('/discounts/:discountId', protect, deleteExpertDiscount);
router.get('/calendar-connections', protect, getCalendarConnections);
router.post('/calendar-connections/:provider/connect', protect, connectCalendar);
router.delete('/calendar-connections/:provider', protect, removeCalendarConnection);
router.post('/calendar-connections/:provider/sync', protect, syncCalendarNow);
router.get('/calendar-connections/:provider/callback', calendarCallback);
router.put('/profile', protect, upload.single('profilePhoto'), updateProfile);
router.post('/submit', protect, submitOnboarding);
router.post('/onboarding/ai-suggest', protectIdleExempt, suggestOnboardingIdentity);
router.post('/ai-suggest', protectIdleExempt, suggestOnboardingIdentity);
router.post('/onboarding/recommend-skills', protectIdleExempt, recommendOnboardingSkills);
router.post('/recommend-skills', protectIdleExempt, recommendOnboardingSkills);
router.post('/onboarding/linkedin/connect', protectIdleExempt, connectLinkedin);
router.get('/requests', protectIdleExempt, getRequests);
router.get('/requests/:bookingId', protectIdleExempt, getRequest);
router.patch('/requests/:bookingId/decision', protectIdleExempt, updateRequestDecision);
router.get('/requests/:bookingId/cancellation-preview', protectIdleExempt, getCancellationPreview);
router.post('/requests/:bookingId/cancel', protectIdleExempt, cancelRequest);
router.post('/requests/:bookingId/session/token', protectIdleExempt, getExpertAgoraSession);
router.post('/requests/:bookingId/session/complete', protectIdleExempt, completeExpertAgoraSession);
router.post('/requests/:bookingId/transcription/start', protectIdleExempt, startExpertTranscription);
router.post('/requests/:bookingId/transcription/stop', protectIdleExempt, stopExpertTranscription);
router.post('/requests/:bookingId/transcription/segments', protectIdleExempt, storeExpertTranscriptSegment);
router.get('/requests/:bookingId/transcript', protectIdleExempt, getExpertTranscript);
router.get('/requests/:bookingId/messages', protectIdleExempt, expertChat.list);
router.post('/requests/:bookingId/messages', protectIdleExempt, expertChat.send);
router.patch('/requests/:bookingId/messages/read', protectIdleExempt, expertChat.read);
router.get('/requests/:bookingId/dispute', protectIdleExempt, getExpertBookingDisputes);
router.post('/requests/:bookingId/dispute', protectIdleExempt, createExpertBookingDispute);
router.post('/kyc/digilocker/start', protectIdleExempt, startDigilockerKyc);
router.get('/kyc/digilocker/status', protectIdleExempt, getDigilockerKycStatus);
router.get('/kyc/digilocker/callback', handleDigilockerCallback);

export default router;
