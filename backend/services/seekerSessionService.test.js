import assert from 'node:assert/strict';
import test from 'node:test';
import { SeekerSession, Setting } from '../models/index.js';
import {
  DEFAULT_SEEKER_IDLE_TIMEOUT_MINUTES,
  getEffectiveSeekerWarningSeconds,
  getSeekerIdleConfig,
  invalidateSeekerIdleConfigCache,
  issueSeekerSessionAndToken,
  revokeSeekerSession,
  SeekerSessionError,
  validateSeekerSession,
} from './seekerSessionService.js';

test('default seeker idle timeout is 15 minutes and clamps warning for 1 min testing', () => {
  assert.equal(DEFAULT_SEEKER_IDLE_TIMEOUT_MINUTES, 15);
  assert.equal(getEffectiveSeekerWarningSeconds(1, 60), 20);
  assert.equal(getEffectiveSeekerWarningSeconds(15, 60), 60);
  assert.equal(getEffectiveSeekerWarningSeconds(0, 60), 0);
});

test('getSeekerIdleConfig reads Setting values and supports Disabled (0)', async (t) => {
  invalidateSeekerIdleConfigCache();
  t.mock.method(Setting, 'findByPk', async (key) => {
    if (key === 'SEEKER_IDLE_TIMEOUT_MINUTES') return { value: '0' };
    if (key === 'SEEKER_IDLE_WARNING_SECONDS') return { value: '30' };
    return null;
  });

  const config = await getSeekerIdleConfig();
  assert.equal(config.idleTimeoutMinutes, 0);
  assert.equal(config.idleWarningSeconds, 30);
  assert.equal(config.effectiveWarningSeconds, 0);
  invalidateSeekerIdleConfigCache();
});

test('issueSeekerSessionAndToken enforces idle timeout on timed calls but exempts booking calls', async (t) => {
  invalidateSeekerIdleConfigCache();
  t.mock.method(Setting, 'findByPk', async (key) => {
    if (key === 'SEEKER_IDLE_TIMEOUT_MINUTES') return { value: '5' };
    if (key === 'SEEKER_IDLE_WARNING_SECONDS') return { value: '60' };
    return null;
  });

  const sessions = new Map();
  t.mock.method(SeekerSession, 'create', async (data) => {
    const record = {
      ...data,
      save: async () => {
        sessions.set(record.id, record);
        return record;
      },
    };
    sessions.set(record.id, record);
    return record;
  });
  t.mock.method(SeekerSession, 'findByPk', async (id) => sessions.get(id) || null);
  t.mock.method(SeekerSession, 'update', async (values, { where }) => {
    const existing = sessions.get(where.id);
    if (!existing || existing.revokedAt) return [0];
    Object.assign(existing, values);
    return [1];
  });

  const seeker = { id: 'seeker-1', email: 'seeker@jatayu.in', fullName: 'Test Seeker' };
  const req = { get: () => 'Chrome', ip: '127.0.0.1' };
  const { token, sessionId } = await issueSeekerSessionAndToken(seeker, req);
  assert.ok(token);
  assert.ok(sessions.has(sessionId));

  // Even when past idle window, exemptIdle (e.g., /api/seeker/bookings/*) succeeds and refreshes lastActivityAt
  const stored = sessions.get(sessionId);
  stored.lastActivityAt = new Date(Date.now() - (5 * 60_000 + 45_000));
  await validateSeekerSession({ id: seeker.id, jti: sessionId }, { exemptIdle: true, touch: true });
  assert.equal(stored.revokedAt, undefined);
  assert.ok(Date.now() - stored.lastActivityAt.getTime() < 5000);

  // Non-exempt call beyond 5m + 30s grace revokes session and throws SEEKER_SESSION_IDLE_TIMEOUT
  stored.lastActivityAt = new Date(Date.now() - (5 * 60_000 + 35_000));
  await assert.rejects(
    () => validateSeekerSession({ id: seeker.id, jti: sessionId }, { exemptIdle: false }),
    (err) => err instanceof SeekerSessionError && err.code === 'SEEKER_SESSION_IDLE_TIMEOUT',
  );
  assert.ok(stored.revokedAt);

  // Manual revocation still blocks even exempt calls
  const { sessionId: session2 } = await issueSeekerSessionAndToken(seeker, req);
  assert.equal(await revokeSeekerSession(session2), 1);
  await assert.rejects(
    () => validateSeekerSession({ id: seeker.id, jti: session2 }, { exemptIdle: true }),
    (err) => err instanceof SeekerSessionError && err.code === 'SEEKER_SESSION_REVOKED',
  );

  invalidateSeekerIdleConfigCache();
});

