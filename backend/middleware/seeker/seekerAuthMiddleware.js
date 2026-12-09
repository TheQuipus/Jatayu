import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { Seeker } from '../../models/index.js';
import { isSeekerBlacklisted, isSeekerSuspended } from '../../controllers/seeker/seekerAuthController.js';
import { SeekerSessionError, validateSeekerSession } from '../../services/seekerSessionService.js';

dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_jwt_key_change_me_in_production';

export function protectSeekerRoute({ exemptIdle = false } = {}) {
  return async (req, res, next) => {
    let token;

    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith('Bearer')
    ) {
      try {
        token = req.headers.authorization.split(' ')[1];
        const decoded = jwt.verify(token, JWT_SECRET);

        if (decoded.role !== 'seeker') {
          return res.status(403).json({ message: 'Not authorized as seeker' });
        }

        if (!decoded.id) {
          return res.status(401).json({ message: 'Not authorized, invalid token payload' });
        }

        const seeker = await Seeker.findByPk(decoded.id, {
          attributes: ['id', 'status', 'isBlacklisted', 'onboardingMetadata'],
        });
        if (!seeker) {
          return res.status(401).json({ message: 'Not authorized, seeker account not found' });
        }
        if (isSeekerBlacklisted(seeker)) {
          return res.status(403).json({
            message: 'Your profile has been blacklisted. Contact Us?',
            code: 'CREDENTIALS_BLACKLISTED',
          });
        }
        if (isSeekerSuspended(seeker)) {
          return res.status(403).json({
            message: 'Your Profile has been suspended. Contact Us?',
            code: 'ACCOUNT_SUSPENDED',
          });
        }
        if (seeker.status === 'deleted') {
          return res.status(403).json({
            message: 'Your account has been deleted.',
            code: 'ACCOUNT_DELETED',
          });
        }

        const activityHeader = String(req.get?.('x-seeker-activity') || '').toLowerCase();
        const isPassive = activityHeader === 'passive';
        const isExemptHeader = activityHeader === 'exempt';
        const isHeartbeat = req.path === '/heartbeat';

        const { session, idleConfig } = await validateSeekerSession(decoded, {
          touch: !isPassive,
          forceTouch: isHeartbeat,
          exemptIdle: exemptIdle || isExemptHeader,
        });

        req.user = decoded;
        req.seeker = seeker;
        req.seekerSession = session;
        req.seekerIdleConfig = idleConfig;
        return next();
      } catch (error) {
        if (error instanceof SeekerSessionError) {
          return res.status(401).json({ message: error.message, code: error.code });
        }
        return res.status(401).json({ message: 'Not authorized, token validation failed' });
      }
    }

    return res.status(401).json({ message: 'Not authorized, no token provided' });
  };
}

export const protectSeeker = protectSeekerRoute();

export const optionalProtectSeeker = async (req, res, next) => {
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    try {
      const token = req.headers.authorization.split(' ')[1];
      const decoded = jwt.verify(token, JWT_SECRET);
      if (decoded.role === 'seeker' && decoded.id) {
        const seeker = await Seeker.findByPk(decoded.id, {
          attributes: ['id', 'status', 'isBlacklisted', 'onboardingMetadata'],
        });
        if (seeker && !isSeekerBlacklisted(seeker) && !isSeekerSuspended(seeker) && seeker.status !== 'deleted') {
          req.user = decoded;
          req.seeker = seeker;
        }
      }
    } catch {
      // Continue without user if token invalid
    }
  }
  return next();
};
