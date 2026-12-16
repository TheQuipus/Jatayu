import express from 'express';
import { listPublicActiveSessionTypes } from '../controllers/adminSessionTypeController.js';

const router = express.Router();

router.get('/', listPublicActiveSessionTypes);

export default router;
