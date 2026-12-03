import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { Expert } from '../models/index.js';
import { isExpertBlacklisted, isExpertSuspended } from '../controllers/authController.js';
import { ExpertSessionError, validateExpertSession } from '../services/expertSessionService.js';

dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_jwt_key_change_me_in_production';

export function protectExpertRoute({ exemptIdle = false } = {}) {
  return async (req, res, next) => {
    let token;

    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith('Bearer')
    ) {
      try {
        token = req.headers.authorization.split(' ')[1];
        const decoded = jwt.verify(token, JWT_SECRET);
        if (decoded.role && decoded.role !== 'expert') {
          return res.status(403).json({ message: 'Not authorized as expert' });
        }
        if (!decoded.id) {
          return res.status(401).json({ message: 'Not authorized, invalid token payload' });
        }

        const expert = await Expert.findByPk(decoded.id, {
          attributes: ['id', 'status', 'isBlacklisted', 'onboardingMetadata'],
        });
        if (!expert) {
          return res.status(401).json({ message: 'Not authorized, expert account not found' });
        }
        if (isExpertBlacklisted(expert)) {
          return res.status(403).json({ message: 'Your profile is Marked as Blacklisted', code: 'CREDENTIALS_BLACKLISTED' });
        }
        if (isExpertSuspended(expert)) {
          return res.status(403).json({ message: 'Your Profile has been suspended. Contact Us?', code: 'ACCOUNT_SUSPENDED' });
        }

        const activityHeader = String(req.get?.('x-expert-activity') || '').toLowerCase();
        const isPassive = activityHeader === 'passive';
        const isExemptHeader = activityHeader === 'exempt';
        const isHeartbeat = req.path === '/heartbeat';

        const { session, idleConfig } = await validateExpertSession(decoded, {
          touch: !isPassive,
          forceTouch: isHeartbeat,
          exemptIdle: exemptIdle || isExemptHeader,
        });

        req.user = decoded;
        req.expertSession = session;
        req.expertIdleConfig = idleConfig;
        return next();
      } catch (error) {
        if (error instanceof ExpertSessionError) {
          return res.status(401).json({ message: error.message, code: error.code });
        }
        return res.status(401).json({ message: 'Not authorized, token validation failed' });
      }
    }

    if (!token) {
      return res.status(401).json({ message: 'Not authorized, no token provided' });
    }
  };
}

export const protect = protectExpertRoute();
