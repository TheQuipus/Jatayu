import { UniqueConstraintError } from 'sequelize';
import SeekerLifecycleEvent from '../../models/seeker/SeekerLifecycleEvent.js';

function isMissingTableError(error) {
  const code = error?.parent?.code || error?.original?.code || error?.code;
  return code === 'ER_NO_SUCH_TABLE' || String(error?.message || '').includes("doesn't exist");
}

/**
 * Safely appends a post-onboarding seeker lifecycle event without mutating onboardingMetadata.
 * Uses dedupeKey to prevent duplicate writes under concurrent requests or retries.
 */
export async function recordSeekerLifecycleEvent(input) {
  if (!input?.seekerId || !input?.eventType || !input?.title || !input?.badgeLabel) {
    return null;
  }

  const payload = {
    seekerId: input.seekerId,
    category: input.category || 'account',
    eventType: input.eventType,
    title: String(input.title).slice(0, 180),
    badgeLabel: String(input.badgeLabel).slice(0, 40),
    description: input.description || null,
    actorType: input.actorType || 'system',
    actorId: input.actorId || null,
    actorName: input.actorName || null,
    actorRole: input.actorRole || null,
    metadata: input.metadata || null,
    dedupeKey: input.dedupeKey ? String(input.dedupeKey).slice(0, 190) : null,
    occurredAt: input.occurredAt ? new Date(input.occurredAt) : new Date(),
  };

  try {
    if (payload.dedupeKey) {
      const [record] = await SeekerLifecycleEvent.findOrCreate({
        where: { dedupeKey: payload.dedupeKey },
        defaults: payload,
      });
      return record;
    }
    return await SeekerLifecycleEvent.create(payload);
  } catch (error) {
    if (error instanceof UniqueConstraintError && payload.dedupeKey) {
      return SeekerLifecycleEvent.findOne({ where: { dedupeKey: payload.dedupeKey } });
    }
    if (isMissingTableError(error)) {
      console.warn('[SeekerLifecycleEvent] Table not yet migrated; skipping event write.');
      return null;
    }
    console.warn('[SeekerLifecycleEvent] Could not record event:', error.message);
    return null;
  }
}

