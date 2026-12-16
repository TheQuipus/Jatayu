import { Op } from 'sequelize';
import Booking from '../../models/seeker/Booking.js';
import Discount from '../../models/Discount.js';
import Expert from '../../models/Expert.js';
import SessionType from '../../models/SessionType.js';
import SessionTypeAuditLog from '../../models/SessionTypeAuditLog.js';
import Setting from '../../models/Setting.js';

export const DEFAULT_SEED_SESSION_TYPES = [
  {
    id: 'video',
    name: '1:1 Video Call',
    description: 'Face-to-face video consultation for deep dives, strategy, and mentorship.',
    technicalKey: 'video',
    isOperationallySupported: true,
    aliases: [],
    status: 'active',
  },
  {
    id: 'text',
    name: 'Text Messaging',
    description: 'Send and receive messages with your expert anytime.',
    technicalKey: 'text',
    isOperationallySupported: true,
    aliases: ['written', 'chat'],
    status: 'active',
  },
  {
    id: 'shoutout',
    name: 'Video Shoutout',
    description: 'Get a personalized recorded video response to your question.',
    technicalKey: 'shoutout',
    isOperationallySupported: true,
    aliases: [],
    status: 'active',
  },
  {
    id: 'group',
    name: 'Live Chat',
    description: 'Real-time live messaging and interactive chat session.',
    technicalKey: 'group',
    isOperationallySupported: true,
    aliases: ['live'],
    status: 'active',
  },
];

const SEED_SETTING_KEY = 'SESSION_TYPES_SEEDED_V1';

export class SessionTypeError extends Error {
  constructor(message, status = 400, code = 'SESSION_TYPE_ERROR', details = undefined) {
    super(message);
    this.name = 'SessionTypeError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function cleanSessionTypeName(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

export function toNormalizedSessionTypeName(value) {
  return cleanSessionTypeName(value).toLowerCase();
}

export function slugifySessionTypeId(name) {
  const base = cleanSessionTypeName(name)
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return base || 'session-type';
}

function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseJsonObject(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

export function serializeSessionType(row) {
  if (!row) return null;
  const plain = typeof row.toJSON === 'function' ? row.toJSON() : row;
  return {
    id: plain.id,
    name: plain.name,
    description: plain.description ?? null,
    technicalKey: plain.technicalKey ?? null,
    isOperationallySupported: Boolean(plain.isOperationallySupported),
    aliases: parseJsonArray(plain.aliases),
    status: plain.status === 'inactive' ? 'inactive' : 'active',
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
  };
}

function buildActor(admin) {
  return {
    actorId: admin?.id || null,
    actorName: admin?.fullName || admin?.email || 'Admin',
    actorRole: admin?.role || 'admin',
  };
}

export function createSessionTypeService(deps = {}) {
  const SessionTypeModel = deps.SessionType || SessionType;
  const AuditLogModel = deps.SessionTypeAuditLog || SessionTypeAuditLog;
  const ExpertModel = deps.Expert || Expert;
  const BookingModel = deps.Booking || Booking;
  const DiscountModel = deps.Discount || Discount;
  const SettingModel = deps.Setting || Setting;

  async function recordAudit({ sessionTypeId, sessionTypeName, action, admin, details, metadata }) {
    if (!AuditLogModel) return null;
    const actor = buildActor(admin);
    return AuditLogModel.create({
      sessionTypeId,
      sessionTypeName,
      action,
      ...actor,
      details: details || null,
      metadata: metadata || null,
      occurredAt: new Date(),
    });
  }

  async function ensureSeededSessionTypes() {
    if (SettingModel) {
      const flag = await SettingModel.findByPk(SEED_SETTING_KEY);
      if (flag && flag.value === 'true') {
        return;
      }
    }

    const existingCount = await SessionTypeModel.count();
    if (existingCount === 0) {
      for (const item of DEFAULT_SEED_SESSION_TYPES) {
        const normalizedName = toNormalizedSessionTypeName(item.name);
        await SessionTypeModel.findOrCreate({
          where: { id: item.id },
          defaults: {
            id: item.id,
            name: item.name,
            normalizedName,
            description: item.description,
            technicalKey: item.technicalKey,
            isOperationallySupported: item.isOperationallySupported,
            aliases: item.aliases,
            status: item.status,
            isDeleted: false,
          },
        });
      }
    }

    if (SettingModel) {
      await SettingModel.upsert({
        key: SEED_SETTING_KEY,
        value: 'true',
        description: 'Tracks whether default centralized session types have been seeded',
      });
    }
  }

  async function listSessionTypes({ search = '', status = 'all', page = 1, limit = 20 } = {}) {
    await ensureSeededSessionTypes();

    const where = { isDeleted: false };
    if (status === 'active' || status === 'inactive') {
      where.status = status;
    }

    const trimmedSearch = String(search || '').trim();
    if (trimmedSearch) {
      const like = `%${trimmedSearch}%`;
      where[Op.or] = [
        { name: { [Op.like]: like } },
        { description: { [Op.like]: like } },
      ];
    }

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
    const safePage = Math.max(1, Number(page) || 1);
    const offset = (safePage - 1) * safeLimit;

    const { rows, count } = await SessionTypeModel.findAndCountAll({
      where,
      order: [['createdAt', 'DESC'], ['name', 'ASC']],
      limit: safeLimit,
      offset,
    });

    return {
      sessionTypes: rows.map(serializeSessionType),
      total: count,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(count / safeLimit)),
    };
  }

  async function listActiveSessionTypes({ onlySupported = false } = {}) {
    await ensureSeededSessionTypes();
    const where = { isDeleted: false, status: 'active' };
    if (onlySupported) {
      where.isOperationallySupported = true;
    }
    const rows = await SessionTypeModel.findAll({
      where,
      order: [['name', 'ASC']],
    });
    return rows.map(serializeSessionType);
  }

  async function createSessionType(payload = {}, admin = null) {
    await ensureSeededSessionTypes();

    const name = cleanSessionTypeName(payload.name);
    if (!name || name.length < 2) {
      throw new SessionTypeError('Session type name must be at least 2 characters.', 400, 'INVALID_NAME');
    }
    if (name.length > 120) {
      throw new SessionTypeError('Session type name must be 120 characters or fewer.', 400, 'INVALID_NAME');
    }

    const normalizedName = toNormalizedSessionTypeName(name);
    const duplicate = await SessionTypeModel.findOne({
      where: { normalizedName, isDeleted: false },
    });
    if (duplicate) {
      throw new SessionTypeError('A session type with this name already exists.', 409, 'DUPLICATE_SESSION_TYPE');
    }

    const status = payload.status === 'inactive' ? 'inactive' : 'active';
    const description = payload.description !== undefined && payload.description !== null
      ? String(payload.description).trim() || null
      : null;

    const baseId = slugifySessionTypeId(name);
    let candidateId = baseId;
    let suffix = 2;
    while (await SessionTypeModel.findByPk(candidateId)) {
      candidateId = `${baseId}-${suffix}`;
      suffix += 1;
    }

    const created = await SessionTypeModel.create({
      id: candidateId,
      name,
      normalizedName,
      description,
      technicalKey: null,
      isOperationallySupported: false,
      aliases: [],
      status,
      isDeleted: false,
    });

    await recordAudit({
      sessionTypeId: created.id,
      sessionTypeName: created.name,
      action: 'created',
      admin,
      details: `Session type "${created.name}" created with status ${created.status}.`,
      metadata: {
        status: created.status,
        description: created.description,
        isOperationallySupported: created.isOperationallySupported,
      },
    });

    return serializeSessionType(created);
  }

  async function updateSessionType(sessionTypeId, payload = {}, admin = null) {
    await ensureSeededSessionTypes();

    const existing = await SessionTypeModel.findOne({
      where: { id: sessionTypeId, isDeleted: false },
    });
    if (!existing) {
      throw new SessionTypeError('Session type not found.', 404, 'NOT_FOUND');
    }

    const previousName = existing.name;
    const previousDescription = existing.description;
    const previousStatus = existing.status;

    const nextName = payload.name !== undefined ? cleanSessionTypeName(payload.name) : existing.name;
    if (!nextName || nextName.length < 2) {
      throw new SessionTypeError('Session type name must be at least 2 characters.', 400, 'INVALID_NAME');
    }
    if (nextName.length > 120) {
      throw new SessionTypeError('Session type name must be 120 characters or fewer.', 400, 'INVALID_NAME');
    }

    const nextNormalizedName = toNormalizedSessionTypeName(nextName);
    const duplicate = await SessionTypeModel.findOne({
      where: {
        normalizedName: nextNormalizedName,
        isDeleted: false,
        id: { [Op.ne]: sessionTypeId },
      },
    });
    if (duplicate) {
      throw new SessionTypeError('A session type with this name already exists.', 409, 'DUPLICATE_SESSION_TYPE');
    }

    const nextDescription = payload.description !== undefined
      ? (payload.description === null ? null : String(payload.description).trim() || null)
      : existing.description;

    const nextStatus = payload.status !== undefined
      ? (payload.status === 'inactive' ? 'inactive' : 'active')
      : existing.status;

    existing.name = nextName;
    existing.normalizedName = nextNormalizedName;
    existing.description = nextDescription;
    existing.status = nextStatus;
    await existing.save();

    await recordAudit({
      sessionTypeId: existing.id,
      sessionTypeName: existing.name,
      action: 'updated',
      admin,
      details: `Session type "${existing.name}" updated.`,
      metadata: {
        previous: { name: previousName, description: previousDescription, status: previousStatus },
        next: { name: existing.name, description: existing.description, status: existing.status },
      },
    });

    if (previousStatus !== existing.status) {
      await recordAudit({
        sessionTypeId: existing.id,
        sessionTypeName: existing.name,
        action: existing.status === 'active' ? 'enabled' : 'disabled',
        admin,
        details: `Session type "${existing.name}" ${existing.status === 'active' ? 'enabled' : 'disabled'}.`,
        metadata: { previousStatus, nextStatus: existing.status },
      });
    }

    return serializeSessionType(existing);
  }

  async function toggleSessionTypeStatus(sessionTypeId, status, admin = null) {
    await ensureSeededSessionTypes();

    const existing = await SessionTypeModel.findOne({
      where: { id: sessionTypeId, isDeleted: false },
    });
    if (!existing) {
      throw new SessionTypeError('Session type not found.', 404, 'NOT_FOUND');
    }

    if (status !== 'active' && status !== 'inactive') {
      throw new SessionTypeError('Status must be "active" or "inactive".', 400, 'INVALID_STATUS');
    }

    const previousStatus = existing.status;
    existing.status = status;
    await existing.save();

    await recordAudit({
      sessionTypeId: existing.id,
      sessionTypeName: existing.name,
      action: status === 'active' ? 'enabled' : 'disabled',
      admin,
      details: `Session type "${existing.name}" ${status === 'active' ? 'enabled' : 'disabled'}.`,
      metadata: { previousStatus, nextStatus: status },
    });

    return serializeSessionType(existing);
  }

  function getSessionTypeMatchKeys(sessionType) {
    const keys = new Set([
      String(sessionType.id || '').trim().toLowerCase(),
      String(sessionType.name || '').trim().toLowerCase(),
    ]);
    if (sessionType.technicalKey) {
      keys.add(String(sessionType.technicalKey).trim().toLowerCase());
    }
    for (const alias of parseJsonArray(sessionType.aliases)) {
      const cleaned = String(alias || '').trim().toLowerCase();
      if (cleaned) keys.add(cleaned);
    }
    keys.delete('');
    return keys;
  }

  async function countDependencies(sessionType) {
    const keys = getSessionTypeMatchKeys(sessionType);
    let expertCount = 0;
    let bookingCount = 0;
    let discountCount = 0;

    if (ExpertModel) {
      const experts = await ExpertModel.findAll({
        attributes: ['id', 'selectedFormats', 'formatPrices'],
      });
      expertCount = experts.filter((expert) => {
        const formats = parseJsonArray(expert.selectedFormats).map((f) => String(f || '').trim().toLowerCase());
        const priceKeys = Object.keys(parseJsonObject(expert.formatPrices)).map((k) => String(k || '').trim().toLowerCase());
        return formats.some((f) => keys.has(f)) || priceKeys.some((k) => keys.has(k));
      }).length;
    }

    if (BookingModel) {
      const bookings = await BookingModel.findAll({
        attributes: ['id', 'consultationType'],
      });
      bookingCount = bookings.filter((b) => keys.has(String(b.consultationType || '').trim().toLowerCase())).length;
    }

    if (DiscountModel) {
      try {
        const discounts = await DiscountModel.findAll({
          where: { isDeleted: false },
          attributes: ['id', 'scope', 'applicableSessionTypes', 'applicableServices'],
        });
        discountCount = discounts.filter((d) => {
          const sessionTypes = parseJsonArray(d.applicableSessionTypes).map((s) => String(s || '').trim().toLowerCase());
          const services = parseJsonArray(d.applicableServices).map((s) => String(s?.consultationType || s || '').trim().toLowerCase());
          return sessionTypes.some((s) => keys.has(s)) || services.some((s) => keys.has(s));
        }).length;
      } catch (err) {
        if (err?.original?.code !== 'ER_NO_SUCH_TABLE') {
          throw err;
        }
      }
    }

    return {
      expertCount,
      bookingCount,
      discountCount,
      total: expertCount + bookingCount + discountCount,
    };
  }

  async function deleteSessionType(sessionTypeId, admin = null) {
    await ensureSeededSessionTypes();

    const existing = await SessionTypeModel.findOne({
      where: { id: sessionTypeId, isDeleted: false },
    });
    if (!existing) {
      throw new SessionTypeError('Session type not found.', 404, 'NOT_FOUND');
    }

    const dependencies = await countDependencies(existing);
    if (dependencies.total > 0) {
      await recordAudit({
        sessionTypeId: existing.id,
        sessionTypeName: existing.name,
        action: 'delete_blocked',
        admin,
        details: `Deletion of session type "${existing.name}" was blocked due to ${dependencies.total} dependent record(s).`,
        metadata: dependencies,
      });

      const parts = [];
      if (dependencies.expertCount > 0) parts.push(`${dependencies.expertCount} expert service configuration(s)`);
      if (dependencies.bookingCount > 0) parts.push(`${dependencies.bookingCount} booking(s)`);
      if (dependencies.discountCount > 0) parts.push(`${dependencies.discountCount} discount(s)`);

      throw new SessionTypeError(
        `Cannot delete "${existing.name}" because it is associated with ${parts.join(', ')}. You can disable it instead.`,
        409,
        'SESSION_TYPE_IN_USE',
        dependencies,
      );
    }

    existing.isDeleted = true;
    existing.deletedAt = new Date();
    existing.status = 'inactive';
    await existing.save();

    await recordAudit({
      sessionTypeId: existing.id,
      sessionTypeName: existing.name,
      action: 'deleted',
      admin,
      details: `Session type "${existing.name}" soft-deleted.`,
    });

    return { id: existing.id, deleted: true };
  }

  async function listSessionTypeAuditLogs({ sessionTypeId = null, limit = 50 } = {}) {
    const where = sessionTypeId ? { sessionTypeId } : {};
    return AuditLogModel.findAll({
      where,
      order: [['occurredAt', 'DESC']],
      limit: Math.min(200, Math.max(1, Number(limit) || 50)),
    });
  }

  async function buildSessionTypeLookup({ includeInactive = false } = {}) {
    await ensureSeededSessionTypes();
    const rows = await SessionTypeModel.findAll({
      where: { isDeleted: false },
      order: [['name', 'ASC']],
    });
    const all = rows.map(serializeSessionType);
    const active = all.filter((item) => item.status === 'active');

    const matchMap = new Map();
    for (const item of all) {
      for (const key of getSessionTypeMatchKeys(item)) {
        if (!matchMap.has(key)) {
          matchMap.set(key, item);
        }
      }
    }

    const findSessionType = (value) => {
      const key = String(value || '').trim().toLowerCase();
      if (!key) return null;
      const found = matchMap.get(key) || null;
      if (!found) return null;
      if (!includeInactive && found.status !== 'active') return found;
      return found;
    };

    const isActive = (value) => {
      const found = findSessionType(value);
      return Boolean(found && found.status === 'active');
    };

    const isBookable = (value) => {
      const found = findSessionType(value);
      return Boolean(found && found.status === 'active' && found.isOperationallySupported);
    };

    const resolveName = (value) => {
      const found = findSessionType(value);
      return found ? found.name : value;
    };

    const expandFilterValues = (value) => {
      const found = findSessionType(value);
      if (!found) return [String(value || '').trim()].filter(Boolean);
      return Array.from(new Set([found.id, found.technicalKey, ...(found.aliases || []), found.name].filter(Boolean)));
    };

    return {
      all,
      active,
      supportedActive: active.filter((item) => item.isOperationallySupported),
      findSessionType,
      resolveRecord: findSessionType,
      isActive,
      isBookable,
      resolveName,
      expandFilterValues,
    };
  }

  async function validateAssignableSessionType(value) {
    const lookup = await buildSessionTypeLookup({ includeInactive: true });
    const found = lookup.findSessionType(value);
    if (!found) {
      throw new SessionTypeError(`Session type "${value}" was not found.`, 400, 'INVALID_SESSION_TYPE');
    }
    if (found.status !== 'active') {
      throw new SessionTypeError(`Session type "${found.name}" is inactive and cannot be selected.`, 400, 'INACTIVE_SESSION_TYPE');
    }
    if (!found.isOperationallySupported) {
      throw new SessionTypeError(
        `Session type "${found.name}" does not have a supported communication integration yet.`,
        400,
        'UNSUPPORTED_SESSION_TYPE',
      );
    }
    return found;
  }

  return {
    listSessionTypes,
    listActiveSessionTypes,
    createSessionType,
    updateSessionType,
    toggleSessionTypeStatus,
    deleteSessionType,
    listSessionTypeAuditLogs,
    buildSessionTypeLookup,
    validateAssignableSessionType,
  };
}

const defaultSessionTypeService = createSessionTypeService();
export default defaultSessionTypeService;
