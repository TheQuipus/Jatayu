import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { SeekerSession } from '../models/index.js';
import { getDatabaseSetting } from '../utils/settingsHelper.js';

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_jwt_key_change_me_in_production';

export const SEEKER_IDLE_TIMEOUT_PRESETS = [0, 1, 5, 10, 15, 30, 60];
export const DEFAULT_SEEKER_IDLE_TIMEOUT_MINUTES = 15;
export const DEFAULT_SEEKER_IDLE_WARNING_SECONDS = 60;
export const SEEKER_SERVER_IDLE_GRACE_MS = 30_000;
export const SEEKER_ACTIVITY_TOUCH_THROTTLE_MS = 30_000;
const CONFIG_CACHE_TTL_MS = 5_000;
const SEEKER_SESSION_TTL_MS = 30 * 86_400_000;

let cachedSeekerIdleConfig = null;
let cachedSeekerIdleConfigAt = 0;

export class SeekerSessionError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'SeekerSessionError';
    this.code = code;
  }
}

function deviceName(userAgent = '') {
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /Firefox\//.test(userAgent)
      ? 'Firefox'
      : /Chrome\//.test(userAgent)
        ? 'Chrome'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : 'Browser';
  const platform = /iPhone|iPad/.test(userAgent)
    ? 'iOS'
    : /Android/.test(userAgent)
      ? 'Android'
      : /Windows/.test(userAgent)
        ? 'Windows'
        : /Mac OS/.test(userAgent)
          ? 'macOS'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : 'Unknown device';
  return `${browser} on ${platform}`;
}

export function parseSeekerIdleTimeoutMinutes(raw, fallback = DEFAULT_SEEKER_IDLE_TIMEOUT_MINUTES) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const parsed = Number(String(raw).trim());
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1440) return fallback;
  return parsed;
}

export function parseSeekerIdleWarningSeconds(raw, fallback = DEFAULT_SEEKER_IDLE_WARNING_SECONDS) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const parsed = Number(String(raw).trim());
  if (!Number.isInteger(parsed) || parsed < 10 || parsed > 300) return fallback;
  return parsed;
}

export function getEffectiveSeekerWarningSeconds(timeoutMinutes, warningSeconds) {
  if (timeoutMinutes <= 0) return 0;
  return Math.min(warningSeconds, Math.max(10, Math.floor((timeoutMinutes * 60) / 3)));
}

export function invalidateSeekerIdleConfigCache() {
  cachedSeekerIdleConfig = null;
  cachedSeekerIdleConfigAt = 0;
}

export async function getSeekerIdleConfig() {
  const now = Date.now();
  if (cachedSeekerIdleConfig && now - cachedSeekerIdleConfigAt < CONFIG_CACHE_TTL_MS) {
    return cachedSeekerIdleConfig;
  }

  const [rawTimeout, rawWarning] = await Promise.all([
    getDatabaseSetting('SEEKER_IDLE_TIMEOUT_MINUTES', String(DEFAULT_SEEKER_IDLE_TIMEOUT_MINUTES)),
    getDatabaseSetting('SEEKER_IDLE_WARNING_SECONDS', String(DEFAULT_SEEKER_IDLE_WARNING_SECONDS)),
  ]);

  const idleTimeoutMinutes = parseSeekerIdleTimeoutMinutes(rawTimeout);
  const idleWarningSeconds = parseSeekerIdleWarningSeconds(rawWarning);

  cachedSeekerIdleConfig = {
    idleTimeoutMinutes,
    idleWarningSeconds,
    effectiveWarningSeconds: getEffectiveSeekerWarningSeconds(idleTimeoutMinutes, idleWarningSeconds),
  };
  cachedSeekerIdleConfigAt = now;
  return cachedSeekerIdleConfig;
}

export async function issueSeekerSessionAndToken(seeker, req) {
  const id = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SEEKER_SESSION_TTL_MS);

  const token = jwt.sign(
    {
      id: seeker.id,
      email: seeker.email,
      fullName: seeker.fullName,
      role: 'seeker',
      jti: id,
    },
    JWT_SECRET,
    { expiresIn: '30d' },
  );

  await SeekerSession.create({
    id,
    seekerId: seeker.id,
    device: deviceName(req?.get?.('user-agent') || ''),
    ipAddress: req?.ip || req?.socket?.remoteAddress || null,
    lastActivityAt: now,
    expiresAt,
  });

  const idleConfig = await getSeekerIdleConfig();
  return { token, idleConfig, sessionId: id };
}

export async function validateSeekerSession(
  decoded,
  { touch = true, forceTouch = false, exemptIdle = false } = {},
) {
  const idleConfig = await getSeekerIdleConfig();

  if (!decoded?.jti) {
    if (process.env.SEEKER_REQUIRE_SESSION_JTI === 'true') {
      throw new SeekerSessionError(
        'SEEKER_SESSION_REVOKED',
        'Seeker session is invalid or expired. Please log in again.',
      );
    }
    return { session: null, idleConfig, legacy: true };
  }

  const session = await SeekerSession.findByPk(decoded.jti);
  if (!session || session.revokedAt || new Date(session.expiresAt).getTime() <= Date.now()) {
    throw new SeekerSessionError(
      'SEEKER_SESSION_REVOKED',
      'Seeker session has been revoked or expired. Please log in again.',
    );
  }

  const nowMs = Date.now();
  const lastActivityMs = new Date(session.lastActivityAt).getTime();

  if (!exemptIdle && idleConfig.idleTimeoutMinutes > 0) {
    const timeoutMs = idleConfig.idleTimeoutMinutes * 60_000;
    if (nowMs - lastActivityMs > timeoutMs + SEEKER_SERVER_IDLE_GRACE_MS) {
      session.revokedAt = new Date(nowMs);
      await session.save().catch(() => {});
      throw new SeekerSessionError(
        'SEEKER_SESSION_IDLE_TIMEOUT',
        'Your seeker session expired due to inactivity. Please log in again.',
      );
    }
  }

  if (forceTouch || (touch && nowMs - lastActivityMs >= SEEKER_ACTIVITY_TOUCH_THROTTLE_MS)) {
    session.lastActivityAt = new Date(nowMs);
    await session.save();
  }

  return { session, idleConfig, legacy: false };
}

export async function revokeSeekerSession(jti) {
  if (!jti) return 0;
  const [updated] = await SeekerSession.update(
    { revokedAt: new Date() },
    { where: { id: jti, revokedAt: null } },
  );
  return updated;
}

export async function revokeAllSeekerSessions(seekerId) {
  if (!seekerId) return 0;
  try {
    const [updated] = await SeekerSession.update(
      { revokedAt: new Date() },
      { where: { seekerId, revokedAt: null } },
    );
    return updated;
  } catch (err) {
    console.warn(`[Seeker Session Revoke Warning] Could not revoke sessions for seeker ${seekerId}:`, err.message);
    return 0;
  }
}

