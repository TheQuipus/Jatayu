import express from 'express';
import { getRazorpayConfig } from '../controllers/payment/razorpayController.js';
import {
  calculatePaymentFinancials,
  getPaymentBookingFinancials,
} from '../controllers/adminGmvController.js';
import { protectAdmin } from '../middleware/adminAuthMiddleware.js';

const router = express.Router();

router.get('/razorpay/config', getRazorpayConfig);
router.post('/calculate', protectAdmin, calculatePaymentFinancials);
router.get('/booking/:bookingId', protectAdmin, getPaymentBookingFinancials);

export default router;
