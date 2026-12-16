import express from 'express';
import { listPublicActiveCategories } from '../controllers/adminCategoryController.js';

const router = express.Router();

router.get('/', listPublicActiveCategories);

export default router;
