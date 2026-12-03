import assert from 'node:assert/strict';
import test from 'node:test';
import { ExpertSession, Setting } from '../models/index.js';
import {
  DEFAULT_EXPERT_IDLE_TIMEOUT_MINUTES,
  ExpertSessionError,
  getEffectiveExpertWarningSeconds,
  getExpertIdleConfig,
  invalidateExpertIdleConfigCache,
  issueExpertToken,
  revokeExpertSession,
  touchExpertSessions,
  validateExpertSession,
} from './expertSessionService.js';

test('default expert idle timeout is 5 minutes and clamps warning for 1 min testing', () => {
  assert.equal(DEFAULT_EXPERT_IDLE_TIMEOUT_MINUTES, 5);
  assert.equal(getEffectiveExpertWarningSeconds(1, 60), 20);
  assert.equal(getEffectiveExpertWarningSeconds(5, 60), 60);
  assert.equal(getEffectiveExpertWarningSeconds(0, 60), 0);
});

test('getExpertIdleConfig reads Setting values and supports Disabled (0)', async (t) => {
  invalidateExpertIdleConfigCache();
  t.mock.method(Setting, 'findByPk', async (key) => {
    if (key === 'EXPERT_IDLE_TIMEOUT_MINUTES') return { value: '0' };
    if (key === 'EXPERT_IDLE_WARNING_SECONDS') return { value: '30' };
    return null;
  });

  const config = await getExpertIdleConfig();
  assert.equal(config.idleTimeoutMinutes, 0);
  assert.equal(config.idleWarningSeconds, 30);
  assert.equal(config.effectiveWarningSeconds, 0);
  invalidateExpertIdleConfigCache();
});

test('validateExpertSession enforces idle timeout on timed calls, exempts booking/call calls, and respects passive touch', async (t) => {
  invalidateExpertIdleConfigCache();
  t.mock.method(Setting, 'findByPk', async (key) => {
    if (key === 'EXPERT_IDLE_TIMEOUT_MINUTES') return { value: '5' };
    if (key === 'EXPERT_IDLE_WARNING_SECONDS') return { value: '60' };
    return null;
  });

  const sessions = new Map();
  t.mock.method(ExpertSession, 'create', async (data) => {
    const record = {
      revokedAt: null,
      ...data,
      save: async () => {
        sessions.set(record.id, record);
        return record;
      },
    };
    sessions.set(record.id, record);
    return record;
  });
  t.mock.method(ExpertSession, 'findByPk', async (id) => sessions.get(id) || null);
  t.mock.method(ExpertSession, 'update', async (values, { where }) => {
    let updated = 0;
    for (const record of sessions.values()) {
      const idMatches = !where.id || record.id === where.id;
      const expertMatches = !where.expertId || record.expertId === where.expertId;
      const revokedMatches = where.revokedAt === undefined || record.revokedAt === where.revokedAt;
      if (idMatches && expertMatches && revokedMatches) {
        Object.assign(record, values);
        updated += 1;
      }
    }
    return [updated];
  });

  const expert = { id: 'expert-1', email: 'expert@jatayu.in', fullName: 'Test Expert' };
  const req = { get: () => 'Chrome', ip: '127.0.0.1' };
  const token = await issueExpertToken(expert, req, 'password');
  assert.ok(token);
  const [sessionId] = [...sessions.keys()];
  const stored = sessions.get(sessionId);

  // Passive polls on timed routes must not refresh lastSeenAt
  const staleAt = new Date(Date.now() - 120_000);
  stored.lastSeenAt = staleAt;
  await validateExpertSession({ id: expert.id, jti: sessionId }, { touch: false });
  assert.equal(stored.lastSeenAt.getTime(), staleAt.getTime());

  // Even past idle window, exemptIdle (/api/expert/requests*) succeeds and forceTouch refreshes lastSeenAt
  stored.lastSeenAt = new Date(Date.now() - (5 * 60_000 + 45_000));
  await validateExpertSession({ id: expert.id, jti: sessionId }, { exemptIdle: true, forceTouch: true });
  assert.equal(stored.revokedAt, null);
  assert.ok(Date.now() - stored.lastSeenAt.getTime() < 5000);

  // Non-exempt call beyond 5m + 30s grace revokes session and throws EXPERT_SESSION_IDLE_TIMEOUT
  stored.lastSeenAt = new Date(Date.now() - (5 * 60_000 + 35_000));
  await assert.rejects(
    () => validateExpertSession({ id: expert.id, jti: sessionId }, { exemptIdle: false }),
    (err) => err instanceof ExpertSessionError && err.code === 'EXPERT_SESSION_IDLE_TIMEOUT',
  );
  assert.ok(stored.revokedAt);

  // Touching active expert sessions (OAuth callback return) keeps session fresh, while manual revocation blocks even exempt calls
  const token2 = await issueExpertToken(expert, req, 'password');
  assert.ok(token2);
  const session2 = [...sessions.keys()].find((id) => id !== sessionId);
  sessions.get(session2).lastSeenAt = new Date(Date.now() - 4 * 60_000);
  await touchExpertSessions(expert.id);
  assert.ok(Date.now() - sessions.get(session2).lastSeenAt.getTime() < 5000);

  assert.equal(await revokeExpertSession(session2), 1);
  await assert.rejects(
    () => validateExpertSession({ id: expert.id, jti: session2 }, { exemptIdle: true }),
    (err) => err instanceof ExpertSessionError && err.code === 'EXPERT_SESSION_REVOKED',
  );

  invalidateExpertIdleConfigCache();
});
