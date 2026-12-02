import express from 'express';
import {
  register,
  verifyOtp,
  resendOtp,
  login,
  googleLogin,
  linkedinLogin,
  getPublicConfig,
  seekerHeartbeat,
  seekerLogout,
} from '../../controllers/seeker/seekerAuthController.js';
import { protectSeeker, protectSeekerRoute } from '../../middleware/seeker/seekerAuthMiddleware.js';

const router = express.Router();

router.post('/register', register);
router.post('/verify-otp', verifyOtp);
router.post('/resend-otp', resendOtp);
router.post('/login', login);
router.post('/google', googleLogin);
router.post('/linkedin', linkedinLogin);
router.get('/config', getPublicConfig);
router.post('/heartbeat', protectSeeker, seekerHeartbeat);
router.post('/logout', protectSeekerRoute({ exemptIdle: true }), seekerLogout);

export default router;
