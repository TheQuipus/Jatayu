import express from 'express';
import {
  register,
  verifyOtp,
  resendOtp,
  resendStatus,
  login,
  googleLogin,
  linkedinLogin,
  getPublicConfig,
  expertHeartbeat,
  expertLogout,
} from '../controllers/authController.js';
import { protect, protectExpertRoute } from '../middleware/authMiddleware.js';

const router = express.Router();

router.post('/register', register);
router.post('/verify-otp', verifyOtp);
router.post('/resend-otp', resendOtp);
router.post('/resend-status', resendStatus);
router.post('/login', login);
router.post('/google', googleLogin);
router.post('/linkedin', linkedinLogin);
router.get('/config', getPublicConfig);
router.post('/heartbeat', protect, expertHeartbeat);
router.post('/logout', protectExpertRoute({ exemptIdle: true }), expertLogout);

export default router;
