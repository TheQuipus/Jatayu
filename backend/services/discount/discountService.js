import { Op } from 'sequelize';
import adminDb from '../../config/db/admin.js';
import Category from '../../models/Category.js';
import Discount from '../../models/Discount.js';
import DiscountAuditLog from '../../models/DiscountAuditLog.js';
import DiscountUsage from '../../models/DiscountUsage.js';
import Expert from '../../models/Expert.js';
import defaultCategoryService from '../admin/categoryService.js';
import defaultSessionTypeService from '../admin/sessionTypeService.js';

export const DISCOUNT_TYPES = new Set(['percentage', 'fixed']);
export const ADMIN_DISCOUNT_SCOPES = new Set(['overall', 'category', 'session', 'expert', 'product']);
export const EXPERT_DISCOUNT_SCOPES = new Set(['overall', 'product']);

// Proposed specificity-based priority hierarchy (Section 7):
// 1 (Highest): Admin Product/Service-Specific
// 2: Admin Expert-Specific
// 3: Admin Category / Session-Specific
// 4: Admin Overall Platform
// 5: Expert Product/Service-Specific
// 6 (Lowest): Expert Overall
// Note: Category-specific and Session-specific share priority rank 3;
// requires business confirmation against the conflicting numbered table in the original story.
export const DISCOUNT_PRIORITY_RANK = {
  'admin:product': 1,
  'admin:expert': 2,
  'admin:category': 3,
  'admin:session': 3,
  'admin:overall': 4,
  'expert:product': 5,
  'expert:overall': 6,
};

export class DiscountError extends Error {
  constructor(message, status = 400, code = 'DISCOUNT_ERROR', details = undefined) {
    super(message);
    this.name = 'DiscountError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function normalizeDiscountCode(value) {
  if (value === null || value === undefined) return null;
  const cleaned = String(value).trim().toUpperCase().replace(/\s+/g, '');
  return cleaned.length > 0 ? cleaned : null;
}

export function toNormalizedCodeKey(code) {
  const cleaned = normalizeDiscountCode(code);
  return cleaned ? cleaned.toLowerCase() : null;
}

export function parseJsonValue(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function getDiscountPriorityRank(discount) {
  const key = `${discount.createdByRole}:${discount.scope}`;
  return DISCOUNT_PRIORITY_RANK[key] ?? 99;
}

export function computeEffectiveStatus(discount, now = new Date()) {
  if (!discount || discount.isDeleted) return 'deleted';
  if (discount.status === 'inactive') return 'inactive';
  const endMs = new Date(discount.endDate).getTime();
  if (Number.isFinite(endMs) && endMs <= now.getTime()) return 'expired';
  return 'active';
}

export function formatDiscountBadgeLabel(discount) {
  if (!discount) return '';
  const val = Number(discount.discountValue || 0);
  const formatted = Number.isInteger(val) ? String(val) : val.toFixed(2).replace(/\.?0+$/, '');
  if (discount.discountType === 'percentage') {
    return `${formatted}% OFF`;
  }
  return `₹${formatted} OFF`;
}

export function calculateDiscountAmountPaise(discount, originalFeePaise) {
  const original = Math.max(0, Math.round(Number(originalFeePaise || 0)));
  if (!discount || original <= 0) return 0;

  const value = Number(discount.discountValue || 0);
  if (!Number.isFinite(value) || value <= 0) return 0;

  let rawDiscount = 0;
  if (discount.discountType === 'percentage') {
    rawDiscount = Math.round((original * value) / 100);
  } else if (discount.discountType === 'fixed') {
    rawDiscount = Math.round(value * 100);
  }

  return Math.max(0, Math.min(original, rawDiscount));
}

export function serializeDiscount(
  row,
  { now = new Date(), categoryMap = null, expertMap = null, sessionTypeLookup = null } = {},
) {
  if (!row) return null;
  const plain = typeof row.toJSON === 'function' ? row.toJSON() : row;
  const effectiveStatus = computeEffectiveStatus(plain, now);
  const startMs = new Date(plain.startDate).getTime();
  const endMs = new Date(plain.endDate).getTime();
  const nowMs = now.getTime();

  const applicableCategoryIds = parseJsonValue(plain.applicableCategoryIds, []) || [];
  const applicableSessionTypes = parseJsonValue(plain.applicableSessionTypes, []) || [];
  const applicableExpertIds = parseJsonValue(plain.applicableExpertIds, []) || [];
  const applicableServices = parseJsonValue(plain.applicableServices, []) || [];

  const applicableCategories = categoryMap
    ? applicableCategoryIds.map((id) => ({
      id,
      name: categoryMap.get(id)?.name || id,
    }))
    : undefined;

  const applicableExperts = expertMap
    ? applicableExpertIds.map((id) => ({
      id,
      fullName: expertMap.get(id)?.fullName || id,
    }))
    : undefined;

  const applicableSessionTypeDetails = sessionTypeLookup
    ? applicableSessionTypes.map((id) => {
      const matched = sessionTypeLookup.findSessionType(id);
      return {
        id: matched?.id || id,
        name: matched?.name || id,
      };
    })
    : undefined;

  const applicableServiceDetails = (expertMap || sessionTypeLookup)
    ? applicableServices.map((svc) => {
      const eId = svc?.expertId || plain.expertId || null;
      const cType = svc?.consultationType || svc;
      const st = sessionTypeLookup?.findSessionType(cType);
      return {
        expertId: eId,
        expertName: eId ? (expertMap?.get(eId)?.fullName || eId) : null,
        consultationType: st?.id || cType,
        sessionTypeName: st?.name || cType,
      };
    })
    : undefined;

  return {
    id: plain.id,
    name: plain.name,
    code: plain.code || null,
    description: plain.description || null,
    discountType: plain.discountType,
    discountValue: Number(plain.discountValue),
    scope: plain.scope,
    applicableCategoryIds,
    applicableSessionTypes,
    applicableExpertIds,
    applicableServices,
    ...(applicableCategories ? { applicableCategories } : {}),
    ...(applicableExperts ? { applicableExperts } : {}),
    ...(applicableSessionTypeDetails ? { applicableSessionTypeDetails } : {}),
    ...(applicableServiceDetails ? { applicableServiceDetails } : {}),
    createdByRole: plain.createdByRole,
    createdById: plain.createdById || null,
    createdByName: plain.createdByName,
    expertId: plain.expertId || null,
    startDate: plain.startDate,
    endDate: plain.endDate,
    usageLimit: plain.usageLimit ?? null,
    perUserLimit: plain.perUserLimit ?? null,
    usageCount: Number(plain.usageCount || 0),
    status: plain.status === 'inactive' ? 'inactive' : 'active',
    effectiveStatus,
    isScheduled: effectiveStatus === 'active' && Number.isFinite(startMs) && startMs > nowMs,
    isCurrentlyActive: effectiveStatus === 'active' && Number.isFinite(startMs) && startMs <= nowMs && endMs > nowMs,
    overriddenByAdmin: Boolean(plain.overriddenByAdmin),
    allowExpertDiscountOverride: plain.createdByRole === 'admin' ? Boolean(plain.allowExpertDiscountOverride) : false,
    label: formatDiscountBadgeLabel(plain),
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
  };
}

function buildActor(actor, role) {
  return {
    actorId: actor?.id || null,
    actorName: actor?.fullName || actor?.email || (role === 'admin' ? 'Admin' : 'Expert'),
    actorRole: role,
  };
}

function snapshotFields(row) {
  return {
    name: row.name,
    code: row.code || null,
    discountType: row.discountType,
    discountValue: Number(row.discountValue),
    scope: row.scope,
    startDate: row.startDate,
    endDate: row.endDate,
    usageLimit: row.usageLimit ?? null,
    perUserLimit: row.perUserLimit ?? null,
    status: row.status,
    allowExpertDiscountOverride: Boolean(row.allowExpertDiscountOverride),
  };
}

export function createDiscountService(deps = {}) {
  const DiscountModel = deps.Discount || Discount;
  const UsageModel = deps.DiscountUsage || DiscountUsage;
  const AuditModel = deps.DiscountAuditLog || DiscountAuditLog;
  const CategoryModel = deps.Category || Category;
  const ExpertModel = deps.Expert || Expert;
  const categoryService = deps.categoryService || defaultCategoryService;
  const sessionTypeService = deps.sessionTypeService || defaultSessionTypeService;
  const txRunner = deps.runTransaction || ((fn) => adminDb.transaction(fn));

  async function recordAudit({ discountId, discountName, action, actor, role, details, metadata }) {
    if (!AuditModel) return null;
    const actorInfo = buildActor(actor, role);
    return AuditModel.create({
      discountId,
      discountName,
      action,
      ...actorInfo,
      details: details || null,
      metadata: metadata || null,
      occurredAt: new Date(),
    });
  }

  async function validateCodeUniqueness(code, excludeId = null) {
    const normalizedCode = toNormalizedCodeKey(code);
    if (!normalizedCode) return { code: null, normalizedCode: null };

    const where = { normalizedCode, isDeleted: false };
    if (excludeId) {
      where.id = { [Op.ne]: excludeId };
    }
    const existing = await DiscountModel.findOne({ where });
    if (existing) {
      throw new DiscountError('A discount with this code already exists.', 409, 'DUPLICATE_DISCOUNT_CODE');
    }
    return {
      code: normalizeDiscountCode(code),
      normalizedCode,
    };
  }

  async function resolveAndValidateSessionType(rawType, stLookup) {
    const matched = stLookup.findSessionType(rawType);
    if (!matched) {
      throw new DiscountError(`Session type "${rawType}" was not found.`, 400, 'INVALID_SESSION_TYPE');
    }
    if (matched.status !== 'active') {
      throw new DiscountError(`Session type "${matched.name}" is inactive and cannot be selected.`, 400, 'INACTIVE_SESSION_TYPE');
    }
    if (!matched.isOperationallySupported) {
      throw new DiscountError(
        `Session type "${matched.name}" is not operationally supported for bookings.`,
        400,
        'UNSUPPORTED_SESSION_TYPE',
      );
    }
    return matched.id;
  }

  async function validateAndNormalizePayload(payload = {}, { role, expert = null, existingId = null }) {
    const name = String(payload.name ?? '').trim();
    if (!name) {
      throw new DiscountError('Discount name is required.', 400, 'DISCOUNT_NAME_REQUIRED');
    }
    if (name.length > 150) {
      throw new DiscountError('Discount name must be 150 characters or fewer.', 400, 'DISCOUNT_NAME_TOO_LONG');
    }

    const description = payload.description === undefined || payload.description === null
      ? null
      : String(payload.description).trim() || null;

    const discountType = String(payload.discountType ?? '').trim().toLowerCase();
    if (!DISCOUNT_TYPES.has(discountType)) {
      throw new DiscountError('Discount type must be percentage or fixed.', 400, 'INVALID_DISCOUNT_TYPE');
    }

    const discountValue = Number(payload.discountValue);
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      throw new DiscountError('Discount value must be greater than 0.', 400, 'INVALID_DISCOUNT_VALUE');
    }
    if (discountType === 'percentage' && discountValue > 100) {
      throw new DiscountError('Percentage discount cannot exceed 100%.', 400, 'INVALID_PERCENTAGE_VALUE');
    }

    const allowedScopes = role === 'admin' ? ADMIN_DISCOUNT_SCOPES : EXPERT_DISCOUNT_SCOPES;
    const scope = String(payload.scope ?? '').trim().toLowerCase();
    if (!allowedScopes.has(scope)) {
      throw new DiscountError(`Invalid discount scope for ${role}.`, 400, 'INVALID_DISCOUNT_SCOPE');
    }

    const startDate = new Date(payload.startDate);
    const endDate = new Date(payload.endDate);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      throw new DiscountError('Valid start date and end date are required.', 400, 'INVALID_DATE_RANGE');
    }
    if (endDate.getTime() <= startDate.getTime()) {
      throw new DiscountError('End date must be after start date.', 400, 'INVALID_DATE_RANGE');
    }

    const parseOptionalLimit = (val, label) => {
      if (val === undefined || val === null || val === '') return null;
      const num = Number(val);
      if (!Number.isInteger(num) || num < 1) {
        throw new DiscountError(`${label} must be a positive whole number.`, 400, 'INVALID_USAGE_LIMIT');
      }
      return num;
    };

    const usageLimit = parseOptionalLimit(payload.usageLimit, 'Usage limit');
    const perUserLimit = role === 'admin'
      ? parseOptionalLimit(payload.perUserLimit, 'Per-user limit')
      : null;

    if (usageLimit !== null && perUserLimit !== null && perUserLimit > usageLimit) {
      throw new DiscountError('Per-user limit cannot exceed total usage limit.', 400, 'INVALID_USAGE_LIMIT');
    }

    const status = payload.status === 'inactive' ? 'inactive' : 'active';

    const { code, normalizedCode } = role === 'admin'
      ? await validateCodeUniqueness(payload.code, existingId)
      : { code: null, normalizedCode: null };

    let applicableCategoryIds = null;
    let applicableSessionTypes = null;
    let applicableExpertIds = null;
    let applicableServices = null;

    if (scope === 'category') {
      const rawIds = Array.isArray(payload.applicableCategoryIds) ? payload.applicableCategoryIds : [];
      const uniqueIds = [...new Set(rawIds.map((id) => String(id).trim()).filter(Boolean))];
      if (uniqueIds.length === 0) {
        throw new DiscountError('Select at least one category.', 400, 'CATEGORY_SELECTION_REQUIRED');
      }
      const categories = await CategoryModel.findAll({
        where: { id: { [Op.in]: uniqueIds }, isDeleted: false },
      });
      const foundMap = new Map(categories.map((c) => [c.id, c]));
      for (const id of uniqueIds) {
        const cat = foundMap.get(id);
        if (!cat) {
          throw new DiscountError(`Category "${id}" was not found.`, 400, 'INVALID_CATEGORY_REFERENCE');
        }
        if (cat.status !== 'active') {
          throw new DiscountError(`Category "${cat.name}" is inactive and cannot be selected.`, 400, 'INACTIVE_CATEGORY_REFERENCE');
        }
      }
      applicableCategoryIds = uniqueIds;
    } else if (scope === 'session') {
      const rawTypes = Array.isArray(payload.applicableSessionTypes) ? payload.applicableSessionTypes : [];
      const stLookup = await sessionTypeService.buildSessionTypeLookup({ includeInactive: true });
      const resolvedIds = [];
      const seen = new Set();
      for (const rawType of rawTypes) {
        const cleaned = String(rawType ?? '').trim();
        if (!cleaned) continue;
        const canonicalId = await resolveAndValidateSessionType(cleaned, stLookup);
        if (!seen.has(canonicalId)) {
          seen.add(canonicalId);
          resolvedIds.push(canonicalId);
        }
      }
      if (resolvedIds.length === 0) {
        throw new DiscountError('Select at least one active, supported session type.', 400, 'SESSION_SELECTION_REQUIRED');
      }
      applicableSessionTypes = resolvedIds;
    } else if (scope === 'expert') {
      const rawIds = Array.isArray(payload.applicableExpertIds) ? payload.applicableExpertIds : [];
      const uniqueIds = [...new Set(rawIds.map((id) => String(id).trim()).filter(Boolean))];
      if (uniqueIds.length === 0) {
        throw new DiscountError('Select at least one expert.', 400, 'EXPERT_SELECTION_REQUIRED');
      }
      const experts = await ExpertModel.findAll({
        where: { id: { [Op.in]: uniqueIds } },
        attributes: ['id'],
      });
      if (experts.length !== uniqueIds.length) {
        throw new DiscountError('One or more selected experts were not found.', 400, 'INVALID_EXPERT_REFERENCE');
      }
      applicableExpertIds = uniqueIds;
    } else if (scope === 'product') {
      const stLookup = await sessionTypeService.buildSessionTypeLookup({ includeInactive: true });

      if (role === 'expert') {
        if (!expert?.id) {
          throw new DiscountError('Expert account is required.', 403, 'EXPERT_REQUIRED');
        }
        const selectedFormats = parseJsonValue(expert.selectedFormats, []) || [];
        const formatPrices = parseJsonValue(expert.formatPrices, {}) || {};
        const enabledCanonicalFormats = new Set(
          [...selectedFormats, ...Object.keys(formatPrices)]
            .map((fmt) => stLookup.findSessionType(fmt)?.id)
            .filter(Boolean),
        );

        const rawServices = Array.isArray(payload.applicableServices) ? payload.applicableServices : [];
        const normalizedServices = [];
        const seen = new Set();
        for (const item of rawServices) {
          const rawType = typeof item === 'string' ? item : item?.consultationType;
          if (!rawType) continue;
          const canonicalId = await resolveAndValidateSessionType(rawType, stLookup);
          if (enabledCanonicalFormats.size > 0 && !enabledCanonicalFormats.has(canonicalId)) {
            throw new DiscountError(
              `Service "${stLookup.resolveName(canonicalId)}" is not enabled on your profile.`,
              400,
              'INVALID_EXPERT_SERVICE',
            );
          }
          if (!seen.has(canonicalId)) {
            seen.add(canonicalId);
            normalizedServices.push({ expertId: expert.id, consultationType: canonicalId });
          }
        }
        if (normalizedServices.length === 0) {
          throw new DiscountError('Select at least one eligible service.', 400, 'SERVICE_SELECTION_REQUIRED');
        }
        applicableServices = normalizedServices;
      } else {
        const rawServices = Array.isArray(payload.applicableServices) ? payload.applicableServices : [];
        const normalizedServices = [];
        const seen = new Set();
        const expertIdsToCheck = new Set();
        for (const item of rawServices) {
          const eId = String(item?.expertId ?? '').trim();
          const rawType = item?.consultationType;
          if (!eId || !rawType) continue;
          const canonicalId = await resolveAndValidateSessionType(rawType, stLookup);
          const key = `${eId}:${canonicalId}`;
          if (!seen.has(key)) {
            seen.add(key);
            expertIdsToCheck.add(eId);
            normalizedServices.push({ expertId: eId, consultationType: canonicalId });
          }
        }
        if (normalizedServices.length === 0) {
          throw new DiscountError('Select at least one expert service/offering.', 400, 'SERVICE_SELECTION_REQUIRED');
        }
        const experts = await ExpertModel.findAll({
          where: { id: { [Op.in]: [...expertIdsToCheck] } },
          attributes: ['id'],
        });
        if (experts.length !== expertIdsToCheck.size) {
          throw new DiscountError('One or more selected experts for services were not found.', 400, 'INVALID_EXPERT_REFERENCE');
        }
        applicableServices = normalizedServices;
      }
    }

    return {
      name,
      code,
      normalizedCode,
      description,
      discountType,
      discountValue: Number(discountValue.toFixed(2)),
      scope,
      applicableCategoryIds,
      applicableSessionTypes,
      applicableExpertIds,
      applicableServices,
      startDate,
      endDate,
      usageLimit,
      perUserLimit,
      status,
      allowExpertDiscountOverride: role === 'admin' ? Boolean(payload.allowExpertDiscountOverride) : false,
    };
  }

  async function buildReferenceMaps(rows) {
    const catIds = new Set();
    const expIds = new Set();
    for (const row of rows) {
      for (const id of parseJsonValue(row.applicableCategoryIds, []) || []) catIds.add(id);
      for (const id of parseJsonValue(row.applicableExpertIds, []) || []) expIds.add(id);
      for (const svc of parseJsonValue(row.applicableServices, []) || []) {
        if (svc?.expertId) expIds.add(svc.expertId);
      }
    }
    const [categories, experts, sessionTypeLookup] = await Promise.all([
      catIds.size > 0
        ? CategoryModel.findAll({ where: { id: { [Op.in]: [...catIds] } }, attributes: ['id', 'name'] })
        : [],
      expIds.size > 0
        ? ExpertModel.findAll({ where: { id: { [Op.in]: [...expIds] } }, attributes: ['id', 'fullName'] })
        : [],
      sessionTypeService.buildSessionTypeLookup({ includeInactive: true }).catch(() => null),
    ]);
    return {
      categoryMap: new Map(categories.map((c) => [c.id, c])),
      expertMap: new Map(experts.map((e) => [e.id, e])),
      sessionTypeLookup,
    };
  }

  async function listAdminDiscounts({
    search = '',
    type = 'all',
    scope = 'all',
    status = 'all',
    createdByRole = 'all',
    validity = 'all',
    page = 1,
    limit = 10,
  } = {}) {
    const now = new Date();
    const rows = await DiscountModel.findAll({
      where: { isDeleted: false },
      order: [['createdAt', 'DESC']],
    });

    const { categoryMap, expertMap, sessionTypeLookup } = await buildReferenceMaps(rows);
    const serialized = rows.map((r) => serializeDiscount(r, { now, categoryMap, expertMap, sessionTypeLookup }));

    const stats = {
      total: serialized.length,
      active: serialized.filter((d) => d.effectiveStatus === 'active').length,
      inactive: serialized.filter((d) => d.effectiveStatus === 'inactive').length,
      expired: serialized.filter((d) => d.effectiveStatus === 'expired').length,
      totalUsage: serialized.reduce((sum, d) => sum + d.usageCount, 0),
    };

    const q = String(search || '').trim().toLowerCase();
    const filtered = serialized.filter((item) => {
      if (type !== 'all' && item.discountType !== type) return false;
      if (scope !== 'all' && item.scope !== scope) return false;
      if (status !== 'all' && item.effectiveStatus !== status) return false;
      if (createdByRole !== 'all' && item.createdByRole !== createdByRole) return false;
      if (validity === 'running' && !item.isCurrentlyActive) return false;
      if (validity === 'scheduled' && !item.isScheduled) return false;
      if (validity === 'expired' && item.effectiveStatus !== 'expired') return false;
      if (q) {
        const hay = [
          item.name,
          item.code || '',
          item.createdByName || '',
          item.scope,
          item.description || '',
        ].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 10));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / safeLimit));
    const safePage = Math.min(totalPages, Math.max(1, Number(page) || 1));
    const start = (safePage - 1) * safeLimit;

    return {
      discounts: filtered.slice(start, start + safeLimit),
      total,
      page: safePage,
      limit: safeLimit,
      totalPages,
      stats,
    };
  }

  async function getAdminDiscountById(id) {
    const row = await DiscountModel.findOne({ where: { id, isDeleted: false } });
    if (!row) {
      throw new DiscountError('Discount not found.', 404, 'DISCOUNT_NOT_FOUND');
    }
    const { categoryMap, expertMap, sessionTypeLookup } = await buildReferenceMaps([row]);
    const auditLogs = await AuditModel.findAll({
      where: { discountId: id },
      order: [['occurredAt', 'DESC']],
      limit: 25,
    });
    return {
      discount: serializeDiscount(row, { categoryMap, expertMap, sessionTypeLookup }),
      auditLogs,
    };
  }

  async function createAdminDiscount(payload, admin) {
    const validated = await validateAndNormalizePayload(payload, { role: 'admin' });
    const row = await DiscountModel.create({
      ...validated,
      createdByRole: 'admin',
      createdById: admin?.id || null,
      createdByName: admin?.fullName || admin?.email || 'Admin',
      expertId: null,
      overriddenByAdmin: false,
    });

    await recordAudit({
      discountId: row.id,
      discountName: row.name,
      action: 'created',
      actor: admin,
      role: 'admin',
      details: `Created ${row.scope} discount "${row.name}" (${formatDiscountBadgeLabel(row)}).`,
      metadata: { next: snapshotFields(row) },
    });

    const { categoryMap, expertMap, sessionTypeLookup } = await buildReferenceMaps([row]);
    return serializeDiscount(row, { categoryMap, expertMap, sessionTypeLookup });
  }

  async function updateAdminDiscount(id, payload, admin) {
    const row = await DiscountModel.findOne({ where: { id, isDeleted: false } });
    if (!row) {
      throw new DiscountError('Discount not found.', 404, 'DISCOUNT_NOT_FOUND');
    }

    const previous = snapshotFields(row);
    // Preserve original creator attribution (createdByRole, createdById, createdByName, expertId)
    const validated = await validateAndNormalizePayload(payload, {
      role: 'admin',
      existingId: row.id,
    });
    if (row.createdByRole === 'expert') {
      validated.allowExpertDiscountOverride = false;
    }

    await row.update(validated);

    await recordAudit({
      discountId: row.id,
      discountName: row.name,
      action: 'updated',
      actor: admin,
      role: 'admin',
      details: `Updated discount "${row.name}".`,
      metadata: { previous, next: snapshotFields(row) },
    });

    const { categoryMap, expertMap, sessionTypeLookup } = await buildReferenceMaps([row]);
    return serializeDiscount(row, { categoryMap, expertMap, sessionTypeLookup });
  }

  async function toggleAdminDiscountStatus(id, status, admin) {
    const row = await DiscountModel.findOne({ where: { id, isDeleted: false } });
    if (!row) {
      throw new DiscountError('Discount not found.', 404, 'DISCOUNT_NOT_FOUND');
    }
    const previousStatus = row.status;
    const nextStatus = status === 'inactive' ? 'inactive' : 'active';
    const isExpertDiscount = row.createdByRole === 'expert';
    const overriddenByAdmin = isExpertDiscount && nextStatus === 'inactive';

    await row.update({
      status: nextStatus,
      overriddenByAdmin,
    });

    await recordAudit({
      discountId: row.id,
      discountName: row.name,
      action: overriddenByAdmin ? 'admin_override' : (nextStatus === 'active' ? 'enabled' : 'disabled'),
      actor: admin,
      role: 'admin',
      details: overriddenByAdmin
        ? `Admin disabled Expert-created discount "${row.name}".`
        : `${nextStatus === 'active' ? 'Enabled' : 'Disabled'} discount "${row.name}".`,
      metadata: { previousStatus, nextStatus, overriddenByAdmin },
    });

    const { categoryMap, expertMap, sessionTypeLookup } = await buildReferenceMaps([row]);
    return serializeDiscount(row, { categoryMap, expertMap, sessionTypeLookup });
  }

  async function deleteAdminDiscount(id, admin) {
    const row = await DiscountModel.findOne({ where: { id, isDeleted: false } });
    if (!row) {
      throw new DiscountError('Discount not found.', 404, 'DISCOUNT_NOT_FOUND');
    }
    await row.update({
      isDeleted: true,
      deletedAt: new Date(),
      status: 'inactive',
    });

    await recordAudit({
      discountId: row.id,
      discountName: row.name,
      action: 'deleted',
      actor: admin,
      role: 'admin',
      details: `Deleted discount "${row.name}".`,
    });

    return { id: row.id, deleted: true };
  }

  async function listDiscountAuditLogs({ discountId = null, page = 1, limit = 20 } = {}) {
    const where = discountId ? { discountId } : {};
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
    const safePage = Math.max(1, Number(page) || 1);
    const { count, rows } = await AuditModel.findAndCountAll({
      where,
      order: [['occurredAt', 'DESC']],
      limit: safeLimit,
      offset: (safePage - 1) * safeLimit,
    });
    return {
      logs: rows,
      total: count,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(count / safeLimit)),
    };
  }

  async function getAdminFormOptions() {
    const [categories, experts, sessionTypes, stLookup, catLookup] = await Promise.all([
      categoryService.listActiveCategories(),
      ExpertModel.findAll({
        where: { status: 'approved' },
        attributes: ['id', 'fullName', 'email', 'category', 'selectedFormats', 'formatPrices'],
        order: [['fullName', 'ASC']],
      }),
      sessionTypeService.listActiveSessionTypes({ onlySupported: true }),
      sessionTypeService.buildSessionTypeLookup().catch(() => null),
      categoryService.buildCategoryLookup({ includeInactive: true }).catch(() => null),
    ]);

    const normalizedExperts = experts.map((e) => {
      const formatPrices = parseJsonValue(e.formatPrices, {}) || {};
      const selectedFormats = parseJsonValue(e.selectedFormats, []) || [];
      const seen = new Set();
      const services = [];

      for (const rawFmt of [...selectedFormats, ...Object.keys(formatPrices)]) {
        const matched = stLookup?.findSessionType(rawFmt);
        if (!matched || matched.status !== 'active' || !matched.isOperationallySupported) continue;
        if (seen.has(matched.id)) continue;
        seen.add(matched.id);
        const priceVal = formatPrices[matched.id] ?? formatPrices[rawFmt];
        services.push({
          consultationType: matched.id,
          label: matched.name,
          pricePerMinute: Number(priceVal || 0) || null,
        });
      }

      const matchedCat = e.category ? catLookup?.findCategory(e.category) : null;

      return {
        id: e.id,
        fullName: e.fullName,
        email: e.email,
        category: matchedCat ? matchedCat.name : (e.category || null),
        services,
      };
    });

    return {
      categories,
      experts: normalizedExperts,
      sessionTypes: sessionTypes.map((st) => ({
        id: st.id,
        label: st.name,
      })),
    };
  }

  // ---- Expert Panel Methods ----
  async function listExpertDiscounts(expertId, { search = '', status = 'all', page = 1, limit = 10 } = {}) {
    const now = new Date();
    const [rows, sessionTypeLookup] = await Promise.all([
      DiscountModel.findAll({
        where: {
          expertId,
          createdByRole: 'expert',
          isDeleted: false,
        },
        order: [['createdAt', 'DESC']],
      }),
      sessionTypeService.buildSessionTypeLookup({ includeInactive: true }).catch(() => null),
    ]);

    const serialized = rows.map((r) => serializeDiscount(r, { now, sessionTypeLookup }));
    const q = String(search || '').trim().toLowerCase();
    const filtered = serialized.filter((item) => {
      if (status !== 'all' && item.effectiveStatus !== status) return false;
      if (q && !item.name.toLowerCase().includes(q) && !(item.description || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 10));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / safeLimit));
    const safePage = Math.min(totalPages, Math.max(1, Number(page) || 1));
    const start = (safePage - 1) * safeLimit;

    return {
      discounts: filtered.slice(start, start + safeLimit),
      total,
      page: safePage,
      limit: safeLimit,
      totalPages,
    };
  }

  async function requireOwnedExpertDiscount(expertId, discountId) {
    const row = await DiscountModel.findOne({
      where: { id: discountId, isDeleted: false },
    });
    if (!row) {
      throw new DiscountError('Discount not found.', 404, 'DISCOUNT_NOT_FOUND');
    }
    if (row.createdByRole !== 'expert' || row.expertId !== expertId) {
      throw new DiscountError('You do not have permission to manage this discount.', 403, 'FORBIDDEN_DISCOUNT_ACCESS');
    }
    return row;
  }

  async function createExpertDiscount(expert, payload) {
    const validated = await validateAndNormalizePayload(payload, { role: 'expert', expert });
    const row = await DiscountModel.create({
      ...validated,
      createdByRole: 'expert',
      createdById: expert.id,
      createdByName: expert.fullName || expert.email || 'Expert',
      expertId: expert.id,
      overriddenByAdmin: false,
    });

    await recordAudit({
      discountId: row.id,
      discountName: row.name,
      action: 'created',
      actor: expert,
      role: 'expert',
      details: `Expert created ${row.scope} discount "${row.name}" (${formatDiscountBadgeLabel(row)}).`,
      metadata: { next: snapshotFields(row) },
    });

    const sessionTypeLookup = await sessionTypeService.buildSessionTypeLookup({ includeInactive: true }).catch(() => null);
    return serializeDiscount(row, { sessionTypeLookup });
  }

  async function updateExpertDiscount(expert, discountId, payload) {
    const row = await requireOwnedExpertDiscount(expert.id, discountId);
    const previous = snapshotFields(row);
    const validated = await validateAndNormalizePayload(payload, {
      role: 'expert',
      expert,
      existingId: row.id,
    });

    if (row.overriddenByAdmin && validated.status === 'active') {
      throw new DiscountError(
        'This discount was disabled by an administrator and cannot be re-enabled.',
        403,
        'DISCOUNT_ADMIN_OVERRIDDEN',
      );
    }

    await row.update(validated);

    await recordAudit({
      discountId: row.id,
      discountName: row.name,
      action: 'updated',
      actor: expert,
      role: 'expert',
      details: `Expert updated discount "${row.name}".`,
      metadata: { previous, next: snapshotFields(row) },
    });

    const sessionTypeLookup = await sessionTypeService.buildSessionTypeLookup({ includeInactive: true }).catch(() => null);
    return serializeDiscount(row, { sessionTypeLookup });
  }

  async function toggleExpertDiscountStatus(expert, discountId, status) {
    const row = await requireOwnedExpertDiscount(expert.id, discountId);
    const previousStatus = row.status;
    const nextStatus = status === 'inactive' ? 'inactive' : 'active';
    if (row.overriddenByAdmin && nextStatus === 'active') {
      throw new DiscountError(
        'This discount was disabled by an administrator and cannot be re-enabled.',
        403,
        'DISCOUNT_ADMIN_OVERRIDDEN',
      );
    }
    await row.update({ status: nextStatus });

    await recordAudit({
      discountId: row.id,
      discountName: row.name,
      action: nextStatus === 'active' ? 'enabled' : 'disabled',
      actor: expert,
      role: 'expert',
      details: `Expert ${nextStatus === 'active' ? 'enabled' : 'disabled'} discount "${row.name}".`,
      metadata: { previousStatus, nextStatus },
    });

    const sessionTypeLookup = await sessionTypeService.buildSessionTypeLookup({ includeInactive: true }).catch(() => null);
    return serializeDiscount(row, { sessionTypeLookup });
  }

  async function deleteExpertDiscount(expert, discountId) {
    const row = await requireOwnedExpertDiscount(expert.id, discountId);
    await row.update({
      isDeleted: true,
      deletedAt: new Date(),
      status: 'inactive',
    });

    await recordAudit({
      discountId: row.id,
      discountName: row.name,
      action: 'deleted',
      actor: expert,
      role: 'expert',
      details: `Expert deleted discount "${row.name}".`,
    });

    return { id: row.id, deleted: true };
  }

  // ---- Eligibility & Resolution ----
  function resolveCanonicalSessionId(rawType, sessionTypeLookup) {
    if (!rawType) return '';
    if (sessionTypeLookup) {
      return sessionTypeLookup.findSessionType(rawType)?.id || String(rawType).trim().toLowerCase();
    }
    return String(rawType).trim().toLowerCase();
  }

  function doesDiscountMatchTarget(
    discount,
    { expertId, expertCategoryId, consultationType, sessionTypeLookup = null },
  ) {
    const canonicalType = resolveCanonicalSessionId(consultationType, sessionTypeLookup);
    if (sessionTypeLookup && canonicalType && !sessionTypeLookup.isBookable(canonicalType)) {
      return false;
    }

    if (discount.scope === 'overall') {
      if (discount.createdByRole === 'expert') {
        return discount.expertId === expertId;
      }
      return true;
    }
    if (discount.scope === 'category') {
      if (!expertCategoryId) return false;
      const catIds = parseJsonValue(discount.applicableCategoryIds, []) || [];
      return catIds.includes(expertCategoryId);
    }
    if (discount.scope === 'session') {
      if (!canonicalType) return false;
      const types = (parseJsonValue(discount.applicableSessionTypes, []) || [])
        .map((t) => resolveCanonicalSessionId(t, sessionTypeLookup));
      return types.includes(canonicalType);
    }
    if (discount.scope === 'expert') {
      const expIds = parseJsonValue(discount.applicableExpertIds, []) || [];
      return expIds.includes(expertId);
    }
    if (discount.scope === 'product') {
      if (!canonicalType) return false;
      const services = parseJsonValue(discount.applicableServices, []) || [];
      return services.some((svc) => {
        const sExpId = svc?.expertId || discount.expertId;
        const sType = resolveCanonicalSessionId(svc?.consultationType || svc, sessionTypeLookup);
        return sExpId === expertId && sType === canonicalType;
      });
    }
    return false;
  }

  async function loadActiveDiscounts(now = new Date()) {
    return DiscountModel.findAll({
      where: {
        isDeleted: false,
        status: 'active',
        startDate: { [Op.lte]: now },
        endDate: { [Op.gt]: now },
      },
      order: [['createdAt', 'DESC']],
    });
  }

  function applyAdminOverrideRules(candidates = []) {
    const eligibleExperts = candidates.filter((item) => item.discount?.createdByRole === 'expert');
    const hasEligibleExpert = eligibleExperts.length > 0;
    const available = [];
    const suppressedAdmin = [];

    for (const item of candidates) {
      if (
        item.discount?.createdByRole === 'admin'
        && Boolean(item.discount?.allowExpertDiscountOverride)
        && hasEligibleExpert
      ) {
        suppressedAdmin.push(item);
      } else {
        available.push(item);
      }
    }

    return { available, suppressedAdmin };
  }

  async function resolveEligibleDiscountsForBooking({
    expert,
    categoryId = null,
    consultationType,
    originalFeePaise,
    seekerId = null,
    couponCode = null,
    selectedDiscountId = null,
    selectedDiscountIds = null,
    now = new Date(),
  }) {
    if (Array.isArray(selectedDiscountIds) && selectedDiscountIds.length > 1) {
      throw new DiscountError(
        'Only one discount can be applied per booking.',
        400,
        'MULTIPLE_DISCOUNTS_NOT_ALLOWED',
      );
    }

    const effectiveSelectedId = selectedDiscountId
      || (Array.isArray(selectedDiscountIds) && selectedDiscountIds.length === 1 ? selectedDiscountIds[0] : null);

    const original = Math.max(0, Math.round(Number(originalFeePaise || 0)));
    if (!expert?.id || original <= 0) {
      return {
        availableDiscounts: [],
        suppressedAdminDiscounts: [],
        selectedDiscount: null,
        invalidSelectedDiscount: null,
      };
    }

    const [catLookup, stLookup, activeDiscounts] = await Promise.all([
      categoryId ? null : categoryService.buildCategoryLookup({ includeInactive: true }).catch(() => null),
      sessionTypeService.buildSessionTypeLookup({ includeInactive: true }).catch(() => null),
      loadActiveDiscounts(now),
    ]);

    const resolvedCategory = categoryId
      ? null
      : (expert.category ? catLookup?.findCategory(expert.category) : null);
    const resolvedCategoryId = categoryId || (resolvedCategory?.status === 'active' ? resolvedCategory.id : null);

    if (stLookup && !stLookup.isBookable(consultationType)) {
      return {
        availableDiscounts: [],
        suppressedAdminDiscounts: [],
        selectedDiscount: null,
        invalidSelectedDiscount: effectiveSelectedId
          ? { discountId: effectiveSelectedId, reason: 'SESSION_TYPE_NOT_BOOKABLE' }
          : null,
      };
    }

    const normalizedInputCode = toNormalizedCodeKey(couponCode);

    let userUsageMap = new Map();
    if (seekerId && activeDiscounts.some((d) => d.perUserLimit !== null && d.perUserLimit !== undefined)) {
      const usages = await UsageModel.findAll({
        where: {
          seekerId,
          status: 'applied',
          discountId: { [Op.in]: activeDiscounts.map((d) => d.id) },
        },
        attributes: ['discountId'],
      });
      userUsageMap = usages.reduce((acc, u) => {
        acc.set(u.discountId, (acc.get(u.discountId) || 0) + 1);
        return acc;
      }, new Map());
    }

    const eligible = [];
    for (const discount of activeDiscounts) {
      if (discount.usageLimit !== null && discount.usageLimit !== undefined) {
        if (Number(discount.usageCount || 0) >= Number(discount.usageLimit)) continue;
      }
      if (discount.perUserLimit !== null && discount.perUserLimit !== undefined && seekerId) {
        if ((userUsageMap.get(discount.id) || 0) >= Number(discount.perUserLimit)) continue;
      }

      const hasCode = Boolean(discount.normalizedCode);
      if (hasCode) {
        if (!normalizedInputCode || discount.normalizedCode !== normalizedInputCode) continue;
      }

      if (!doesDiscountMatchTarget(discount, {
        expertId: expert.id,
        expertCategoryId: resolvedCategoryId,
        consultationType,
        sessionTypeLookup: stLookup,
      })) {
        continue;
      }

      const discountAmountPaise = calculateDiscountAmountPaise(discount, original);
      if (discountAmountPaise <= 0) continue;

      eligible.push({
        discount,
        priorityRank: getDiscountPriorityRank(discount),
        discountAmountPaise,
        finalFeePaise: Math.max(0, original - discountAmountPaise),
      });
    }

    const { available, suppressedAdmin } = applyAdminOverrideRules(eligible);

    if (normalizedInputCode) {
      const codeMatched = available.find((item) => item.discount.normalizedCode === normalizedInputCode);
      if (!codeMatched) {
        const suppressedCoupon = suppressedAdmin.find((item) => item.discount.normalizedCode === normalizedInputCode);
        throw new DiscountError(
          suppressedCoupon
            ? 'This promo code is overridden by an active expert discount for this session.'
            : 'Discount code is invalid, expired, or not applicable to this booking.',
          400,
          'INVALID_COUPON_CODE',
        );
      }
    }

    // Sort for deterministic display only (never auto-prioritizing Admin over Expert)
    available.sort((a, b) => {
      if (b.discountAmountPaise !== a.discountAmountPaise) return b.discountAmountPaise - a.discountAmountPaise;
      return new Date(b.discount.createdAt).getTime() - new Date(a.discount.createdAt).getTime();
    });

    let selectedDiscount = null;
    let invalidSelectedDiscount = null;

    if (effectiveSelectedId) {
      const matched = available.find((item) => item.discount.id === effectiveSelectedId);
      if (matched) {
        selectedDiscount = matched;
      } else {
        const wasSuppressed = suppressedAdmin.some((item) => item.discount.id === effectiveSelectedId);
        invalidSelectedDiscount = {
          discountId: effectiveSelectedId,
          reason: wasSuppressed ? 'DISCOUNT_OVERRIDDEN_BY_EXPERT' : 'SELECTED_DISCOUNT_UNAVAILABLE',
        };
      }
    } else if (normalizedInputCode) {
      selectedDiscount = available.find((item) => item.discount.normalizedCode === normalizedInputCode) || null;
    }

    return {
      availableDiscounts: available,
      suppressedAdminDiscounts: suppressedAdmin,
      selectedDiscount,
      invalidSelectedDiscount,
    };
  }

  async function resolveBestDiscountForBooking({
    expert,
    categoryId = null,
    consultationType,
    originalFeePaise,
    seekerId = null,
    couponCode = null,
    selectedDiscountId = null,
    selectedDiscountIds = null,
    now = new Date(),
  }) {
    const resolution = await resolveEligibleDiscountsForBooking({
      expert,
      categoryId,
      consultationType,
      originalFeePaise,
      seekerId,
      couponCode,
      selectedDiscountId,
      selectedDiscountIds,
      now,
    });

    if (resolution.invalidSelectedDiscount) {
      throw new DiscountError(
        resolution.invalidSelectedDiscount.reason === 'DISCOUNT_OVERRIDDEN_BY_EXPERT'
          ? 'The selected Admin discount is overridden by an eligible Expert discount.'
          : 'The selected discount is invalid, expired, or no longer eligible.',
        409,
        resolution.invalidSelectedDiscount.reason,
      );
    }

    if (resolution.selectedDiscount) {
      return resolution.selectedDiscount;
    }

    if (resolution.availableDiscounts.length === 0) return null;
    return resolution.availableDiscounts[0];
  }

  async function reserveAndRecordDiscountUsage({
    discountId,
    seekerId,
    bookingId,
    expertId,
    originalFeePaise,
    discountAmountPaise,
    finalFeePaise,
    now = new Date(),
  }) {
    if (!discountId) return null;

    return txRunner(async (transaction) => {
      const discount = await DiscountModel.findOne({
        where: { id: discountId, isDeleted: false },
        lock: transaction.LOCK?.UPDATE,
        transaction,
      });

      if (!discount || discount.status !== 'active') {
        throw new DiscountError('The applied discount is no longer active.', 409, 'DISCOUNT_UNAVAILABLE');
      }
      const startMs = new Date(discount.startDate).getTime();
      const endMs = new Date(discount.endDate).getTime();
      if (startMs > now.getTime() || endMs <= now.getTime()) {
        throw new DiscountError('The applied discount is expired or not yet active.', 409, 'DISCOUNT_EXPIRED');
      }
      if (discount.usageLimit !== null && discount.usageLimit !== undefined) {
        if (Number(discount.usageCount || 0) >= Number(discount.usageLimit)) {
          throw new DiscountError('This discount has reached its usage limit.', 409, 'DISCOUNT_USAGE_LIMIT_REACHED');
        }
      }
      if (discount.perUserLimit !== null && discount.perUserLimit !== undefined) {
        const userUsed = await UsageModel.count({
          where: { discountId, seekerId, status: 'applied' },
          transaction,
        });
        if (userUsed >= Number(discount.perUserLimit)) {
          throw new DiscountError('You have reached the usage limit for this discount.', 409, 'DISCOUNT_PER_USER_LIMIT_REACHED');
        }
      }

      await discount.increment('usageCount', { by: 1, transaction });
      const usage = await UsageModel.create({
        discountId,
        seekerId,
        bookingId,
        expertId,
        originalFeePaise,
        discountAmountPaise,
        finalFeePaise,
        status: 'applied',
        appliedAt: now,
      }, { transaction });

      return usage;
    });
  }

  async function releaseDiscountUsage(bookingId) {
    if (!bookingId) return null;
    return txRunner(async (transaction) => {
      const usage = await UsageModel.findOne({
        where: { bookingId, status: 'applied' },
        lock: transaction.LOCK?.UPDATE,
        transaction,
      });
      if (!usage) return null;

      await usage.update({ status: 'released' }, { transaction });
      await DiscountModel.decrement('usageCount', {
        by: 1,
        where: { id: usage.discountId, usageCount: { [Op.gt]: 0 } },
        transaction,
      });
      return usage;
    });
  }

  async function getPublicDiscountsForExperts(
    experts = [],
    categoryLookup = null,
    now = new Date(),
    { seekerId = null, sessionTypeLookup = null } = {},
  ) {
    const resultMap = new Map();
    if (!Array.isArray(experts) || experts.length === 0) return resultMap;

    const [activeDiscounts, lookup, stLookup] = await Promise.all([
      loadActiveDiscounts(now),
      categoryLookup || categoryService.buildCategoryLookup({ includeInactive: true }).catch(() => null),
      sessionTypeLookup || sessionTypeService.buildSessionTypeLookup().catch(() => null),
    ]);

    // Only automatic discounts (no coupon code) with remaining global quota appear on listings
    let automaticDiscounts = activeDiscounts.filter((d) => {
      if (d.normalizedCode) return false;
      if (d.usageLimit !== null && d.usageLimit !== undefined && Number(d.usageCount || 0) >= Number(d.usageLimit)) {
        return false;
      }
      return true;
    });

    if (seekerId && automaticDiscounts.some((d) => d.perUserLimit !== null && d.perUserLimit !== undefined)) {
      const usages = await UsageModel.findAll({
        where: {
          seekerId,
          status: 'applied',
          discountId: { [Op.in]: automaticDiscounts.map((d) => d.id) },
        },
        attributes: ['discountId'],
      });
      const userUsageMap = usages.reduce((acc, u) => {
        acc.set(u.discountId, (acc.get(u.discountId) || 0) + 1);
        return acc;
      }, new Map());
      automaticDiscounts = automaticDiscounts.filter((d) => {
        if (d.perUserLimit === null || d.perUserLimit === undefined) return true;
        return (userUsageMap.get(d.id) || 0) < Number(d.perUserLimit);
      });
    }

    const bookableSupportedIds = stLookup
      ? stLookup.supportedActive.map((st) => st.id)
      : ['text', 'video', 'shoutout', 'group'];

    for (const expert of experts) {
      const expertId = expert.id;
      const matchedCat = expert.category ? lookup?.findCategory(expert.category) : null;
      const expertCategoryId = matchedCat?.status === 'active' ? matchedCat.id : null;
      const formatPrices = parseJsonValue(expert.formatPrices, {}) || {};
      const selectedFormats = parseJsonValue(expert.selectedFormats, []) || [];

      const expertFormats = [...new Set(
        [...selectedFormats, ...Object.keys(formatPrices)]
          .map((fmt) => resolveCanonicalSessionId(fmt, stLookup))
          .filter((id) => !stLookup || stLookup.isBookable(id)),
      )];

      const formatsToEvaluate = expertFormats.length > 0 ? expertFormats : bookableSupportedIds;
      const serviceDiscounts = {};
      let bestOverall = null;

      for (const cType of formatsToEvaluate) {
        const perMinRupees = Number(formatPrices[cType] ?? formatPrices[cType === 'text' ? 'written' : cType === 'group' ? 'live' : cType] ?? 0);
        const refOriginalPaise = perMinRupees > 0 ? Math.round(perMinRupees * 30 * 100) : 100000;

        const candidates = [];
        for (const d of automaticDiscounts) {
          if (doesDiscountMatchTarget(d, {
            expertId,
            expertCategoryId,
            consultationType: cType,
            sessionTypeLookup: stLookup,
          })) {
            const amountPaise = calculateDiscountAmountPaise(d, refOriginalPaise);
            if (amountPaise > 0) {
              candidates.push({
                discount: d,
                priorityRank: getDiscountPriorityRank(d),
                amountPaise,
              });
            }
          }
        }
        if (candidates.length === 0) continue;

        const { available } = applyAdminOverrideRules(candidates);
        if (available.length === 0) continue;

        available.sort((a, b) => {
          if (b.amountPaise !== a.amountPaise) return b.amountPaise - a.amountPaise;
          return new Date(b.discount.createdAt).getTime() - new Date(a.discount.createdAt).getTime();
        });

        const winner = available[0].discount;
        const discountedPerMinutePrice = perMinRupees > 0
          ? Number(((perMinRupees * 100 - calculateDiscountAmountPaise(winner, Math.round(perMinRupees * 100))) / 100).toFixed(2))
          : null;

        const summary = {
          id: winner.id,
          name: winner.name,
          discountType: winner.discountType,
          discountValue: Number(winner.discountValue),
          scope: winner.scope,
          source: winner.createdByRole,
          label: formatDiscountBadgeLabel(winner),
          hasPerUserLimit: Boolean(winner.perUserLimit),
          originalPerMinutePrice: perMinRupees > 0 ? perMinRupees : null,
          discountedPerMinutePrice,
          availableOfferCount: available.length,
          hasMultipleOffers: available.length > 1,
        };
        serviceDiscounts[cType] = summary;

        if (!bestOverall || available[0].amountPaise > (bestOverall.amountPaise || 0)) {
          bestOverall = {
            ...summary,
            amountPaise: available[0].amountPaise,
          };
        }
      }

      let activeDiscount = null;
      if (bestOverall) {
        const { amountPaise, ...cleanSummary } = bestOverall;
        activeDiscount = cleanSummary;
      }

      resultMap.set(expertId, {
        activeDiscount,
        serviceDiscounts,
      });
    }

    return resultMap;
  }

  return {
    listAdminDiscounts,
    getAdminDiscountById,
    createAdminDiscount,
    updateAdminDiscount,
    toggleAdminDiscountStatus,
    deleteAdminDiscount,
    listDiscountAuditLogs,
    getAdminFormOptions,
    listExpertDiscounts,
    createExpertDiscount,
    updateExpertDiscount,
    toggleExpertDiscountStatus,
    deleteExpertDiscount,
    resolveEligibleDiscountsForBooking,
    resolveBestDiscountForBooking,
    reserveAndRecordDiscountUsage,
    releaseDiscountUsage,
    getPublicDiscountsForExperts,
    calculateDiscountAmountPaise,
    formatDiscountBadgeLabel,
    computeEffectiveStatus,
    getDiscountPriorityRank,
  };
}

const defaultDiscountService = createDiscountService();
export default defaultDiscountService;
