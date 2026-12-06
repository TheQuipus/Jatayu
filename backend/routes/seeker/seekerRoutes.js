import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import {
  getProfile,
  updateProfile,
  submitOnboarding,
  improveSeekerNeeds,
} from '../../controllers/seeker/seekerController.js';
import { protectSeeker, optionalProtectSeeker } from '../../middleware/seeker/seekerAuthMiddleware.js';
import { getFeaturedMatches, getSeekerDiscover } from '../../controllers/seeker/seekerMatchController.js';
import {
  getDashboardSummary,
  getTrendingCategoriesHandler,
} from '../../controllers/seeker/seekerDashboardController.js';
import {
  createTopupOrder,
  getWallet,
  verifyTopupPayment,
} from '../../controllers/seeker/seekerWalletController.js';

const router = express.Router();

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = './uploads';
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname);
    cb(null, `seeker-profile-${uniqueSuffix}${ext}`);
  },
});

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    const filetypes = /jpeg|jpg|png|webp/;
    const mimetype = filetypes.test(file.mimetype);
    const extname = filetypes.test(path.extname(file.originalname).toLowerCase());

    if (mimetype && extname) {
      return cb(null, true);
    }
    cb(new Error('Only image files (jpeg, jpg, png, webp) are allowed!'));
  },
  limits: { fileSize: 5 * 1024 * 1024 },
});

router.get('/me', protectSeeker, getProfile);
router.get('/dashboard-summary', protectSeeker, getDashboardSummary);
router.get('/trending-categories', protectSeeker, getTrendingCategoriesHandler);
router.get('/wallet', protectSeeker, getWallet);
router.post('/wallet/topup/order', protectSeeker, createTopupOrder);
router.post('/wallet/topup/verify', protectSeeker, verifyTopupPayment);
router.get('/featured-matches', protectSeeker, getFeaturedMatches);
router.get('/discover', protectSeeker, getSeekerDiscover);
router.put('/profile', protectSeeker, upload.single('profilePhoto'), updateProfile);
router.post('/submit', protectSeeker, upload.single('profilePhoto'), submitOnboarding);
router.post('/ai-improve-needs', optionalProtectSeeker, improveSeekerNeeds);
router.post('/onboarding/ai-improve-needs', optionalProtectSeeker, improveSeekerNeeds);

export default router;

