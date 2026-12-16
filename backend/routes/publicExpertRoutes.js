import express from 'express';
import { getPublicExpert, getPublicExperts, previewPublicExpertDiscount } from '../controllers/publicExpertController.js';

const router = express.Router();

router.get('/', getPublicExperts);
router.get('/:expertId', getPublicExpert);
router.post('/:expertId/discount-preview', previewPublicExpertDiscount);

export default router;
