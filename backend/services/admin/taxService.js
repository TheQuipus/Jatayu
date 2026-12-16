import { Op, UniqueConstraintError } from 'sequelize';
import adminDb from '../../config/db/admin.js';
import TaxConfig from '../../models/TaxConfig.js';
import TaxCategoryMapping from '../../models/TaxCategoryMapping.js';
import TaxAuditLog from '../../models/TaxAuditLog.js';
import SessionType from '../../models/SessionType.js';
import Booking from '../../models/seeker/Booking.js';
import defaultSessionTypeService from './sessionTypeService.js';

export class TaxError extends Error {
  constructor(message, status = 400, code = 'TAX_ERROR', details = undefined) {
    super(message);
    this.name = 'TaxError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function normalizeTaxName(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function validateTaxPercentage(raw) {
  if (raw === null || raw === undefined || raw === '') {
    throw new TaxError('Tax percentage is required.', 400, 'TAX_PERCENTAGE_REQUIRED');
  }
  if (typeof raw === 'boolean') {
    throw new TaxError('Tax percentage must be a valid number.', 400, 'INVALID_TAX_PERCENTAGE');
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    throw new TaxError('Tax percentage must be a valid number.', 400, 'INVALID_TAX_PERCENTAGE');
  }
  if (num <= 0 || num > 100) {
    throw new TaxError('Tax percentage must be greater than 0 and at most 100.', 400, 'TAX_PERCENTAGE_OUT_OF_RANGE');
  }
  const rounded = Math.round(num * 100) / 100;
  return Number(rounded.toFixed(2));
}

export function calculateTaxPaise(taxableAmountPaise, taxPercentage) {
  const amount = Math.max(0, Math.round(Number(taxableAmountPaise || 0)));
  const pct = Number(taxPercentage || 0);
  if (!Number.isFinite(pct) || pct <= 0) return 0;
  const bps = Math.round(pct * 100);
  return Math.round((amount * bps) / 10000);
}

function parseJsonArray(val) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function actorInfo(actor = {}) {
  return {
    actorId: actor.id || actor.adminId || null,
    actorName: actor.fullName || actor.name || actor.email || 'Admin',
  };
}

function serializeTax(row, sessionTypeMap = new Map()) {
  if (!row) return null;
  const plain = typeof row.toJSON === 'function' ? row.toJSON() : row;
  const ids = parseJsonArray(plain.applicableSessionTypeIds);
  const categories = ids.map((id) => {
    const st = sessionTypeMap.get(id);
    return {
      id,
      name: st ? st.name : id,
      status: st ? st.status : 'unknown',
    };
  });
  return {
    id: plain.id,
    name: plain.name,
    percentage: Number(plain.percentage),
    applicableSessionTypeIds: ids,
    applicableCategories: categories,
    status: plain.status,
    isDeleted: Boolean(plain.isDeleted),
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
  };
}

function serializeAuditLog(row, sessionTypeMap = new Map()) {
  if (!row) return null;
  const plain = typeof row.toJSON === 'function' ? row.toJSON() : row;
  const mapIds = (ids) => parseJsonArray(ids).map((id) => ({
    id,
    name: sessionTypeMap.get(id)?.name || id,
  }));
  return {
    id: plain.id,
    taxConfigId: plain.taxConfigId,
    taxName: plain.taxName,
    action: plain.action,
    previousPercentage: plain.previousPercentage !== null && plain.previousPercentage !== undefined
      ? Number(plain.previousPercentage)
      : null,
    updatedPercentage: plain.updatedPercentage !== null && plain.updatedPercentage !== undefined
      ? Number(plain.updatedPercentage)
      : null,
    previousCategories: plain.previousSessionTypeIds ? mapIds(plain.previousSessionTypeIds) : null,
    updatedCategories: plain.updatedSessionTypeIds ? mapIds(plain.updatedSessionTypeIds) : null,
    previousStatus: plain.previousStatus || null,
    updatedStatus: plain.updatedStatus || null,
    actorId: plain.actorId || null,
    actorName: plain.actorName,
    createdAt: plain.createdAt,
  };
}

export function createTaxService({
  TaxConfigModel = TaxConfig,
  TaxCategoryMappingModel = TaxCategoryMapping,
  TaxAuditLogModel = TaxAuditLog,
  SessionTypeModel = SessionType,
  BookingModel = Booking,
  sessionTypeService = defaultSessionTypeService,
  db = adminDb,
} = {}) {
  async function loadSessionTypeMap() {
    const rows = await SessionTypeModel.findAll({
      where: { isDeleted: false },
      order: [['name', 'ASC']],
    });
    return new Map(rows.map((r) => [r.id, typeof r.toJSON === 'function' ? r.toJSON() : r]));
  }

  async function validateSessionTypeIds(rawIds, sessionTypeMap) {
    const ids = Array.from(new Set(parseJsonArray(rawIds).map((v) => String(v || '').trim()).filter(Boolean)));
    if (ids.length === 0) {
      throw new TaxError('At least one applicable session type category is required.', 400, 'TAX_CATEGORIES_REQUIRED');
    }
    const invalid = ids.filter((id) => !sessionTypeMap.has(id));
    if (invalid.length > 0) {
      throw new TaxError(
        `Invalid or deleted session type category selected: ${invalid.join(', ')}`,
        400,
        'INVALID_TAX_CATEGORY',
      );
    }
    return ids;
  }

  async function assertNoActiveCategoryConflict(sessionTypeIds, excludeTaxId, sessionTypeMap, transaction) {
    if (!sessionTypeIds.length) return;
    const where = {
      activeSessionTypeKey: { [Op.in]: sessionTypeIds },
    };
    if (excludeTaxId) {
      where.taxConfigId = { [Op.ne]: excludeTaxId };
    }
    const conflicts = await TaxCategoryMappingModel.findAll({ where, transaction });
    if (conflicts.length > 0) {
      const conflictIds = [...new Set(conflicts.map((c) => c.sessionTypeId))];
      const conflictNames = conflictIds.map((id) => sessionTypeMap.get(id)?.name || id);
      throw new TaxError(
        `An active tax is already configured for: ${conflictNames.join(', ')}. Disable or edit the existing tax first.`,
        409,
        'TAX_CATEGORY_CONFLICT',
        { conflictingSessionTypeIds: conflictIds },
      );
    }
  }

  async function syncCategoryMappings(taxConfigId, sessionTypeIds, isActive, transaction) {
    await TaxCategoryMappingModel.destroy({
      where: { taxConfigId },
      transaction,
    });
    if (!sessionTypeIds.length) return;
    const rows = sessionTypeIds.map((sessionTypeId) => ({
      taxConfigId,
      sessionTypeId,
      activeSessionTypeKey: isActive ? sessionTypeId : null,
    }));
    await TaxCategoryMappingModel.bulkCreate(rows, { transaction });
  }

  async function listTaxes({ search = '', status = 'all', categoryId = 'all', page = 1, limit = 10 } = {}) {
    const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
    const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 10));

    const where = { isDeleted: false };
    if (status === 'active' || status === 'inactive') {
      where.status = status;
    }
    const trimmedSearch = String(search || '').trim();
    if (trimmedSearch) {
      where.name = { [Op.like]: `%${trimmedSearch}%` };
    }

    const [rows, sessionTypeMap] = await Promise.all([
      TaxConfigModel.findAll({
        where,
        order: [['createdAt', 'DESC']],
      }),
      loadSessionTypeMap(),
    ]);

    let serialized = rows.map((r) => serializeTax(r, sessionTypeMap));
    if (categoryId && categoryId !== 'all') {
      serialized = serialized.filter((item) => item.applicableSessionTypeIds.includes(categoryId));
    }

    const total = serialized.length;
    const totalPages = Math.max(1, Math.ceil(total / safeLimit));
    const clampedPage = Math.min(safePage, totalPages);
    const offset = (clampedPage - 1) * safeLimit;
    const taxes = serialized.slice(offset, offset + safeLimit);

    return {
      taxes,
      total,
      page: clampedPage,
      limit: safeLimit,
      totalPages,
    };
  }

  async function listAvailableCategories() {
    const sessionTypeMap = await loadSessionTypeMap();
    return Array.from(sessionTypeMap.values()).map((st) => ({
      id: st.id,
      name: st.name,
      status: st.status,
      technicalKey: st.technicalKey || null,
    }));
  }

  async function createTax({ name, percentage, applicableSessionTypeIds, status = 'active', actor } = {}) {
    const trimmedName = String(name || '').trim();
    if (!trimmedName) {
      throw new TaxError('Tax name is required.', 400, 'TAX_NAME_REQUIRED');
    }
    const validPct = validateTaxPercentage(percentage);
    const desiredStatus = status === 'inactive' ? 'inactive' : 'active';
    const sessionTypeMap = await loadSessionTypeMap();
    const validIds = await validateSessionTypeIds(applicableSessionTypeIds, sessionTypeMap);
    const normalized = normalizeTaxName(trimmedName);
    const { actorId, actorName } = actorInfo(actor);

    try {
      return await db.transaction(async (transaction) => {
        const duplicateName = await TaxConfigModel.findOne({
          where: { normalizedName: normalized, isDeleted: false },
          transaction,
        });
        if (duplicateName) {
          throw new TaxError(`A tax named "${duplicateName.name}" already exists.`, 409, 'DUPLICATE_TAX_NAME');
        }

        if (desiredStatus === 'active') {
          await assertNoActiveCategoryConflict(validIds, null, sessionTypeMap, transaction);
        }

        const created = await TaxConfigModel.create({
          name: trimmedName,
          normalizedName: normalized,
          percentage: validPct,
          applicableSessionTypeIds: validIds,
          status: desiredStatus,
          isDeleted: false,
          createdByAdminId: actorId,
          updatedByAdminId: actorId,
        }, { transaction });

        await syncCategoryMappings(created.id, validIds, desiredStatus === 'active', transaction);

        await TaxAuditLogModel.create({
          taxConfigId: created.id,
          taxName: created.name,
          action: 'created',
          previousPercentage: null,
          updatedPercentage: validPct,
          previousSessionTypeIds: null,
          updatedSessionTypeIds: validIds,
          previousStatus: null,
          updatedStatus: desiredStatus,
          actorId,
          actorName,
        }, { transaction });

        return serializeTax(created, sessionTypeMap);
      });
    } catch (error) {
      if (error instanceof UniqueConstraintError || error?.name === 'SequelizeUniqueConstraintError') {
        throw new TaxError(
          'An active tax already exists for one or more selected session types.',
          409,
          'TAX_CATEGORY_CONFLICT',
        );
      }
      throw error;
    }
  }

  async function updateTax({ id, name, percentage, applicableSessionTypeIds, actor } = {}) {
    const trimmedName = String(name || '').trim();
    if (!trimmedName) {
      throw new TaxError('Tax name is required.', 400, 'TAX_NAME_REQUIRED');
    }
    const validPct = validateTaxPercentage(percentage);
    const sessionTypeMap = await loadSessionTypeMap();
    const validIds = await validateSessionTypeIds(applicableSessionTypeIds, sessionTypeMap);
    const normalized = normalizeTaxName(trimmedName);
    const { actorId, actorName } = actorInfo(actor);

    try {
      return await db.transaction(async (transaction) => {
        const existing = await TaxConfigModel.findOne({
          where: { id, isDeleted: false },
          transaction,
          lock: transaction.LOCK?.UPDATE,
        });
        if (!existing) {
          throw new TaxError('Tax configuration not found.', 404, 'TAX_NOT_FOUND');
        }

        const duplicateName = await TaxConfigModel.findOne({
          where: { normalizedName: normalized, isDeleted: false, id: { [Op.ne]: id } },
          transaction,
        });
        if (duplicateName) {
          throw new TaxError(`A tax named "${duplicateName.name}" already exists.`, 409, 'DUPLICATE_TAX_NAME');
        }

        if (existing.status === 'active') {
          await assertNoActiveCategoryConflict(validIds, existing.id, sessionTypeMap, transaction);
        }

        const prevPct = Number(existing.percentage);
        const prevIds = parseJsonArray(existing.applicableSessionTypeIds);

        existing.name = trimmedName;
        existing.normalizedName = normalized;
        existing.percentage = validPct;
        existing.applicableSessionTypeIds = validIds;
        existing.updatedByAdminId = actorId;
        await existing.save({ transaction });

        await syncCategoryMappings(existing.id, validIds, existing.status === 'active', transaction);

        await TaxAuditLogModel.create({
          taxConfigId: existing.id,
          taxName: existing.name,
          action: 'updated',
          previousPercentage: prevPct,
          updatedPercentage: validPct,
          previousSessionTypeIds: prevIds,
          updatedSessionTypeIds: validIds,
          previousStatus: existing.status,
          updatedStatus: existing.status,
          actorId,
          actorName,
        }, { transaction });

        return serializeTax(existing, sessionTypeMap);
      });
    } catch (error) {
      if (error instanceof UniqueConstraintError || error?.name === 'SequelizeUniqueConstraintError') {
        throw new TaxError(
          'An active tax already exists for one or more selected session types.',
          409,
          'TAX_CATEGORY_CONFLICT',
        );
      }
      throw error;
    }
  }

  async function toggleTaxStatus({ id, status, actor } = {}) {
    if (status !== 'active' && status !== 'inactive') {
      throw new TaxError('Status must be active or inactive.', 400, 'INVALID_TAX_STATUS');
    }
    const sessionTypeMap = await loadSessionTypeMap();
    const { actorId, actorName } = actorInfo(actor);

    try {
      return await db.transaction(async (transaction) => {
        const existing = await TaxConfigModel.findOne({
          where: { id, isDeleted: false },
          transaction,
          lock: transaction.LOCK?.UPDATE,
        });
        if (!existing) {
          throw new TaxError('Tax configuration not found.', 404, 'TAX_NOT_FOUND');
        }
        if (existing.status === status) {
          return serializeTax(existing, sessionTypeMap);
        }

        const ids = parseJsonArray(existing.applicableSessionTypeIds);
        if (status === 'active') {
          await assertNoActiveCategoryConflict(ids, existing.id, sessionTypeMap, transaction);
        }

        const prevStatus = existing.status;
        existing.status = status;
        existing.updatedByAdminId = actorId;
        await existing.save({ transaction });

        await syncCategoryMappings(existing.id, ids, status === 'active', transaction);

        await TaxAuditLogModel.create({
          taxConfigId: existing.id,
          taxName: existing.name,
          action: status === 'active' ? 'enabled' : 'disabled',
          previousPercentage: Number(existing.percentage),
          updatedPercentage: Number(existing.percentage),
          previousSessionTypeIds: ids,
          updatedSessionTypeIds: ids,
          previousStatus: prevStatus,
          updatedStatus: status,
          actorId,
          actorName,
        }, { transaction });

        return serializeTax(existing, sessionTypeMap);
      });
    } catch (error) {
      if (error instanceof UniqueConstraintError || error?.name === 'SequelizeUniqueConstraintError') {
        throw new TaxError(
          'Enabling this tax conflicts with another active tax on the same session type.',
          409,
          'TAX_CATEGORY_CONFLICT',
        );
      }
      throw error;
    }
  }

  async function deleteTax({ id, actor } = {}) {
    const { actorId, actorName } = actorInfo(actor);
    const sessionTypeMap = await loadSessionTypeMap();

    return db.transaction(async (transaction) => {
      const existing = await TaxConfigModel.findOne({
        where: { id, isDeleted: false },
        transaction,
        lock: transaction.LOCK?.UPDATE,
      });
      if (!existing) {
        throw new TaxError('Tax configuration not found.', 404, 'TAX_NOT_FOUND');
      }

      const usageCount = await BookingModel.count({
        where: { taxConfigId: existing.id },
      }).catch(() => 0);

      if (usageCount > 0) {
        throw new TaxError(
          'This tax configuration has been used in historical bookings and cannot be deleted. You may disable it instead.',
          409,
          'TAX_IN_USE',
          { usageCount },
        );
      }

      const prevStatus = existing.status;
      const ids = parseJsonArray(existing.applicableSessionTypeIds);
      existing.status = 'inactive';
      existing.isDeleted = true;
      existing.deletedAt = new Date();
      existing.updatedByAdminId = actorId;
      await existing.save({ transaction });

      await TaxCategoryMappingModel.destroy({
        where: { taxConfigId: existing.id },
        transaction,
      });

      await TaxAuditLogModel.create({
        taxConfigId: existing.id,
        taxName: existing.name,
        action: 'deleted',
        previousPercentage: Number(existing.percentage),
        updatedPercentage: null,
        previousSessionTypeIds: ids,
        updatedSessionTypeIds: null,
        previousStatus: prevStatus,
        updatedStatus: 'deleted',
        actorId,
        actorName,
      }, { transaction });

      return { id: existing.id, deleted: true };
    });
  }

  async function listTaxAuditLogs({ taxConfigId = '', page = 1, limit = 20 } = {}) {
    const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
    const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
    const offset = (safePage - 1) * safeLimit;

    const where = {};
    if (taxConfigId) {
      where.taxConfigId = taxConfigId;
    }

    const [{ rows, count }, sessionTypeMap] = await Promise.all([
      TaxAuditLogModel.findAndCountAll({
        where,
        order: [['createdAt', 'DESC']],
        limit: safeLimit,
        offset,
      }),
      loadSessionTypeMap(),
    ]);

    return {
      logs: rows.map((r) => serializeAuditLog(r, sessionTypeMap)),
      total: count,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(count / safeLimit)),
    };
  }

  async function resolveApplicableTaxForSessionType(consultationTypeOrId) {
    let resolvedSessionTypeId = null;
    if (consultationTypeOrId) {
      const lookup = await sessionTypeService.buildSessionTypeLookup().catch(() => null);
      if (lookup) {
        const record =
          typeof lookup.findSessionType === 'function'
            ? lookup.findSessionType(consultationTypeOrId)
            : typeof lookup.resolveRecord === 'function'
              ? lookup.resolveRecord(consultationTypeOrId)
              : null;
        if (record?.id) {
          resolvedSessionTypeId = record.id;
        }
      }
      if (!resolvedSessionTypeId) {
        const direct = await SessionTypeModel.findByPk(String(consultationTypeOrId)).catch(() => null);
        if (direct) resolvedSessionTypeId = direct.id;
      }
    }

    if (!resolvedSessionTypeId) {
      return { sessionTypeId: null, tax: null };
    }

    const mapping = await TaxCategoryMappingModel.findOne({
      where: { activeSessionTypeKey: resolvedSessionTypeId },
    });
    if (!mapping) {
      return { sessionTypeId: resolvedSessionTypeId, tax: null };
    }

    const tax = await TaxConfigModel.findOne({
      where: { id: mapping.taxConfigId, status: 'active', isDeleted: false },
    });
    if (!tax) {
      return { sessionTypeId: resolvedSessionTypeId, tax: null };
    }

    return {
      sessionTypeId: resolvedSessionTypeId,
      tax: {
        taxConfigId: tax.id,
        taxName: tax.name,
        taxPercentage: Number(tax.percentage),
      },
    };
  }

  return {
    listTaxes,
    listAvailableCategories,
    createTax,
    updateTax,
    toggleTaxStatus,
    deleteTax,
    listTaxAuditLogs,
    resolveApplicableTaxForSessionType,
    calculateTaxPaise,
  };
}

const defaultTaxService = createTaxService();
export default defaultTaxService;
