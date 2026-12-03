import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { ExpertSession } from '../models/index.js';
import { forceDisconnectUser } from './notificationService.js';
import { getDatabaseSetting } from '../utils/settingsHelper.js';

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_jwt_key_change_me_in_production';

export const EXPERT_IDLE_TIMEOUT_PRESETS = [0, 1, 5, 10, 15, 30, 60];
export const DEFAULT_EXPERT_IDLE_TIMEOUT_MINUTES = 5;
export const DEFAULT_EXPERT_IDLE_WARNING_SECONDS = 60;
export const EXPERT_SERVER_IDLE_GRACE_MS = 30_000;
export const EXPERT_ACTIVITY_TOUCH_THROTTLE_MS = 30_000;
const CONFIG_CACHE_TTL_MS = 5_000;

let cachedExpertIdleConfig = null;
let cachedExpertIdleConfigAt = 0;

export class ExpertSessionError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ExpertSessionError';
    this.code = code;
  }
}

export function parseExpertIdleTimeoutMinutes(raw, fallback = DEFAULT_EXPERT_IDLE_TIMEOUT_MINUTES) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const parsed = Number(String(raw).trim());
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1440) return fallback;
  return parsed;
}

export function parseExpertIdleWarningSeconds(raw, fallback = DEFAULT_EXPERT_IDLE_WARNING_SECONDS) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const parsed = Number(String(raw).trim());
  if (!Number.isInteger(parsed) || parsed < 10 || parsed > 300) return fallback;
  return parsed;
}

export function getEffectiveExpertWarningSeconds(timeoutMinutes, warningSeconds) {
  if (timeoutMinutes <= 0) return 0;
  return Math.min(warningSeconds, Math.max(10, Math.floor((timeoutMinutes * 60) / 3)));
}

export function invalidateExpertIdleConfigCache() {
  cachedExpertIdleConfig = null;
  cachedExpertIdleConfigAt = 0;
}

export async function getExpertIdleConfig() {
  const now = Date.now();
  if (cachedExpertIdleConfig && now - cachedExpertIdleConfigAt < CONFIG_CACHE_TTL_MS) {
    return cachedExpertIdleConfig;
  }

  const [rawTimeout, rawWarning] = await Promise.all([
    getDatabaseSetting('EXPERT_IDLE_TIMEOUT_MINUTES', String(DEFAULT_EXPERT_IDLE_TIMEOUT_MINUTES)),
    getDatabaseSetting('EXPERT_IDLE_WARNING_SECONDS', String(DEFAULT_EXPERT_IDLE_WARNING_SECONDS)),
  ]);

  const idleTimeoutMinutes = parseExpertIdleTimeoutMinutes(rawTimeout);
  const idleWarningSeconds = parseExpertIdleWarningSeconds(rawWarning);

  cachedExpertIdleConfig = {
    idleTimeoutMinutes,
    idleWarningSeconds,
    effectiveWarningSeconds: getEffectiveExpertWarningSeconds(idleTimeoutMinutes, idleWarningSeconds),
  };
  cachedExpertIdleConfigAt = now;
  return cachedExpertIdleConfig;
}

function deviceName(userAgent = '') {
  const browser = /Edg\//.test(userAgent) ? 'Edge' : /Firefox\//.test(userAgent) ? 'Firefox'
    : /Chrome\//.test(userAgent) ? 'Chrome' : /Safari\//.test(userAgent) ? 'Safari' : 'Browser';
  const platform = /iPhone|iPad/.test(userAgent) ? 'iOS' : /Android/.test(userAgent) ? 'Android'
    : /Windows/.test(userAgent) ? 'Windows' : /Mac OS/.test(userAgent) ? 'macOS' : /Linux/.test(userAgent) ? 'Linux' : 'Unknown device';
  return `${browser} on ${platform}`;
}

export async function issueExpertToken(expert, req, loginMethod = 'password') {
  const id = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 30 * 86400000);
  const token = jwt.sign(
    { id: expert.id, email: expert.email, fullName: expert.fullName, jti: id },
    JWT_SECRET,
    { expiresIn: '30d' },
  );
  await ExpertSession.create({
    id,
    expertId: expert.id,
    device: deviceName(req?.get?.('user-agent') || ''),
    ipAddress: req?.ip || req?.socket?.remoteAddress || null,
    loginMethod,
    lastSeenAt: now,
    expiresAt,
  });
  return token;
}

export async function issueExpertSessionAndToken(expert, req, loginMethod = 'password') {
  const token = await issueExpertToken(expert, req, loginMethod);
  const idleConfig = await getExpertIdleConfig();
  return { token, idleConfig };
}

export async function validateExpertSession(
  decoded,
  { touch = true, forceTouch = false, exemptIdle = false } = {},
) {
  const idleConfig = await getExpertIdleConfig();

  if (!decoded?.jti) {
    if (process.env.EXPERT_REQUIRE_SESSION_JTI === 'true') {
      throw new ExpertSessionError(
        'EXPERT_SESSION_REVOKED',
        'Expert session is invalid or expired. Please log in again.',
      );
    }
    return { session: null, idleConfig, legacy: true };
  }

  const session = await ExpertSession.findByPk(decoded.jti);
  if (!session || session.revokedAt || new Date(session.expiresAt).getTime() <= Date.now()) {
    throw new ExpertSessionError(
      'EXPERT_SESSION_REVOKED',
      'Session has expired or was revoked',
    );
  }

  const nowMs = Date.now();
  const parsedLastSeen = session.lastSeenAt ? new Date(session.lastSeenAt).getTime() : NaN;
  const lastActivityMs = Number.isFinite(parsedLastSeen) ? parsedLastSeen : nowMs;

  if (!exemptIdle && idleConfig.idleTimeoutMinutes > 0) {
    const timeoutMs = idleConfig.idleTimeoutMinutes * 60_000;
    if (nowMs - lastActivityMs > timeoutMs + EXPERT_SERVER_IDLE_GRACE_MS) {
      session.revokedAt = new Date(nowMs);
      if (typeof session.save === 'function') {
        await session.save().catch(() => {});
      } else {
        await ExpertSession.update(
          { revokedAt: new Date(nowMs) },
          { where: { id: decoded.jti, revokedAt: null } },
        ).catch(() => {});
      }
      throw new ExpertSessionError(
        'EXPERT_SESSION_IDLE_TIMEOUT',
        'Your expert session expired due to inactivity. Please log in again.',
      );
    }
  }

  if (forceTouch || (touch && nowMs - lastActivityMs >= EXPERT_ACTIVITY_TOUCH_THROTTLE_MS)) {
    const nextDate = new Date(nowMs);
    session.lastSeenAt = nextDate;
    if (typeof session.save === 'function') {
      await session.save();
    } else if (typeof ExpertSession.update === 'function') {
      await ExpertSession.update({ lastSeenAt: nextDate }, { where: { id: decoded.jti } }).catch(() => {});
    }
  }

  return { session, idleConfig, legacy: false };
}

export async function revokeExpertSession(jti) {
  if (!jti) return 0;
  const [updated] = await ExpertSession.update(
    { revokedAt: new Date() },
    { where: { id: jti, revokedAt: null } },
  );
  return updated;
}

export async function touchExpertSessions(expertId) {
  if (!expertId) return 0;
  const [updated] = await ExpertSession.update(
    { lastSeenAt: new Date() },
    { where: { expertId, revokedAt: null } },
  );
  return updated;
}

export async function revokeAndExpelExpertSessions(
  expertId,
  reason = 'CREDENTIALS_BLACKLISTED',
  message = 'Your profile is Marked as Blacklisted',
) {
  try {
    await ExpertSession.update(
      { revokedAt: new Date() },
      { where: { expertId, revokedAt: null } }
    );
  } catch (err) {
    console.warn(`[Session Revoke Warning] Could not revoke sessions for expert ${expertId}:`, err.message);
  }

  try {
    forceDisconnectUser('expert', expertId, { reason, message });
  } catch (err) {
    console.warn(`[Force Disconnect Warning] Could not disconnect sockets for expert ${expertId}:`, err.message);
  }
}
