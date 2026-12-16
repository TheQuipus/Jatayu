import { Op } from 'sequelize';
import adminDb from '../../config/db/admin.js';
import CommissionConfig from '../../models/CommissionConfig.js';
import CommissionAuditLog from '../../models/CommissionAuditLog.js';
import Expert from '../../models/Expert.js';

export const APPROVED_EXPERT_STATUSES = ['approved', 'active', 'on_hold', 'suspended'];

export class CommissionError extends Error {
  constructor(message, status = 400, code = 'COMMISSION_ERROR', details = undefined) {
    super(message);
    this.name = 'CommissionError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function validateCommissionPercentage(raw) {
  if (raw === null || raw === undefined || raw === '') {
    throw new CommissionError('Commission percentage is required.', 400, 'COMMISSION_PERCENTAGE_REQUIRED');
  }
  if (typeof raw === 'boolean') {
    throw new CommissionError('Commission percentage must be a valid number.', 400, 'INVALID_COMMISSION_PERCENTAGE');
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    throw new CommissionError('Commission percentage must be a valid number.', 400, 'INVALID_COMMISSION_PERCENTAGE');
  }
  if (num < 0 || num > 100) {
    throw new CommissionError('Commission percentage must be between 0 and 100.', 400, 'COMMISSION_OUT_OF_RANGE');
  }
  const rounded = Math.round(num * 100) / 100;
  return Number(rounded.toFixed(2));
}

export function calculateCommissionPaise(commissionableAmountPaise, percentage) {
  const amount = Math.max(0, Math.round(Number(commissionableAmountPaise || 0)));
  const pct = Number(percentage);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
    throw new CommissionError('Invalid commission percentage for calculation.', 400, 'INVALID_COMMISSION_PERCENTAGE');
  }
  const bps = Math.round(pct * 100);
  return Math.round((amount * bps) / 10000);
}

export function normalizeExpertLifecycleStatus(expert) {
  if (!expert) return 'inactive';
  if (expert.isBlacklisted) return 'inactive';
  if (expert.status === 'approved' || expert.status === 'active') return 'active';
  return 'inactive';
}

function actorInfo(actor = {}) {
  return {
    actorId: actor.id || actor.adminId || null,
    actorName: actor.fullName || actor.name || actor.email || 'Admin',
  };
}

function serializeConfig(row) {
  if (!row) return null;
  const plain = typeof row.toJSON === 'function' ? row.toJSON() : row;
  return {
    id: plain.id,
    scope: plain.scope,
    expertId: plain.expertId || null,
    percentage: Number(plain.percentage),
    status: plain.status,
    updatedByAdminId: plain.updatedByAdminId || null,
    updatedByAdminName: plain.updatedByAdminName || null,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
  };
}

function serializeAuditLog(row) {
  if (!row) return null;
  const plain = typeof row.toJSON === 'function' ? row.toJSON() : row;
  return {
    id: plain.id,
    commissionConfigId: plain.commissionConfigId || null,
    scope: plain.scope,
    expertId: plain.expertId || null,
    expertName: plain.expertName || null,
    action: plain.action,
    previousPercentage: plain.previousPercentage !== null && plain.previousPercentage !== undefined
      ? Number(plain.previousPercentage)
      : null,
    updatedPercentage: plain.updatedPercentage !== null && plain.updatedPercentage !== undefined
      ? Number(plain.updatedPercentage)
      : null,
    previousType: plain.previousType || null,
    updatedType: plain.updatedType || null,
    actorId: plain.actorId || null,
    actorName: plain.actorName,
    notes: plain.notes || null,
    createdAt: plain.createdAt,
  };
}

export function createCommissionService({
  CommissionConfigModel = CommissionConfig,
  CommissionAuditLogModel = CommissionAuditLog,
  ExpertModel = Expert,
  db = adminDb,
} = {}) {
  async function getDefaultCommissionConfig({ transaction } = {}) {
    const row = await CommissionConfigModel.findOne({
      where: {
        scope: 'default',
        status: 'active',
        activeScopeKey: 'default',
      },
      transaction,
    });
    return serializeConfig(row);
  }

  async function upsertDefaultCommission({ percentage, actor } = {}) {
    const validPct = validateCommissionPercentage(percentage);
    const { actorId, actorName } = actorInfo(actor);

    return db.transaction(async (transaction) => {
      const existing = await CommissionConfigModel.findOne({
        where: { scope: 'default', status: 'active', activeScopeKey: 'default' },
        transaction,
        lock: transaction.LOCK?.UPDATE,
      });

      let saved;
      let action;
      let previousPercentage = null;

      if (existing) {
        previousPercentage = Number(existing.percentage);
        existing.percentage = validPct;
        existing.updatedByAdminId = actorId;
        existing.updatedByAdminName = actorName;
        await existing.save({ transaction });
        saved = existing;
        action = 'updated';
      } else {
        saved = await CommissionConfigModel.create({
          scope: 'default',
          expertId: null,
          percentage: validPct,
          status: 'active',
          activeScopeKey: 'default',
          updatedByAdminId: actorId,
          updatedByAdminName: actorName,
        }, { transaction });
        action = 'created';
      }

      await CommissionAuditLogModel.create({
        commissionConfigId: saved.id,
        scope: 'default',
        expertId: null,
        expertName: null,
        action,
        previousPercentage,
        updatedPercentage: validPct,
        previousType: existing ? 'default' : null,
        updatedType: 'default',
        actorId,
        actorName,
        notes: existing
          ? `Platform default commission updated from ${previousPercentage}% to ${validPct}%`
          : `Platform default commission created at ${validPct}%`,
      }, { transaction });

      return serializeConfig(saved);
    });
  }

  async function upsertIndividualCommission({ expertId, percentage, actor } = {}) {
    if (!expertId) {
      throw new CommissionError('Expert ID is required.', 400, 'EXPERT_ID_REQUIRED');
    }
    const validPct = validateCommissionPercentage(percentage);
    const { actorId, actorName } = actorInfo(actor);

    const expert = await ExpertModel.findByPk(expertId, {
      attributes: ['id', 'fullName', 'email', 'status', 'isBlacklisted'],
    });
    if (!expert || !APPROVED_EXPERT_STATUSES.includes(expert.status)) {
      throw new CommissionError('Approved expert not found.', 404, 'EXPERT_NOT_FOUND');
    }

    const activeKey = `expert:${expert.id}`;

    return db.transaction(async (transaction) => {
      const existingIndividual = await CommissionConfigModel.findOne({
        where: { scope: 'individual', expertId: expert.id, status: 'active', activeScopeKey: activeKey },
        transaction,
        lock: transaction.LOCK?.UPDATE,
      });
      const currentDefault = await getDefaultCommissionConfig({ transaction });

      let saved;
      let action;
      let previousPercentage = null;
      let previousType = null;

      if (existingIndividual) {
        previousPercentage = Number(existingIndividual.percentage);
        previousType = 'individual';
        existingIndividual.percentage = validPct;
        existingIndividual.updatedByAdminId = actorId;
        existingIndividual.updatedByAdminName = actorName;
        await existingIndividual.save({ transaction });
        saved = existingIndividual;
        action = 'updated';
      } else {
        previousPercentage = currentDefault ? currentDefault.percentage : null;
        previousType = currentDefault ? 'default' : null;
        saved = await CommissionConfigModel.create({
          scope: 'individual',
          expertId: expert.id,
          percentage: validPct,
          status: 'active',
          activeScopeKey: activeKey,
          updatedByAdminId: actorId,
          updatedByAdminName: actorName,
        }, { transaction });
        action = 'created';
      }

      await CommissionAuditLogModel.create({
        commissionConfigId: saved.id,
        scope: 'individual',
        expertId: expert.id,
        expertName: expert.fullName,
        action,
        previousPercentage,
        updatedPercentage: validPct,
        previousType,
        updatedType: 'individual',
        actorId,
        actorName,
        notes: `Individual commission set to ${validPct}% for ${expert.fullName}`,
      }, { transaction });

      return serializeConfig(saved);
    });
  }

  async function resetIndividualCommission({ expertId, actor } = {}) {
    if (!expertId) {
      throw new CommissionError('Expert ID is required.', 400, 'EXPERT_ID_REQUIRED');
    }
    const { actorId, actorName } = actorInfo(actor);

    const expert = await ExpertModel.findByPk(expertId, {
      attributes: ['id', 'fullName', 'email', 'status', 'isBlacklisted'],
    });
    if (!expert || !APPROVED_EXPERT_STATUSES.includes(expert.status)) {
      throw new CommissionError('Approved expert not found.', 404, 'EXPERT_NOT_FOUND');
    }

    const activeKey = `expert:${expert.id}`;

    return db.transaction(async (transaction) => {
      const existingIndividual = await CommissionConfigModel.findOne({
        where: { scope: 'individual', expertId: expert.id, status: 'active', activeScopeKey: activeKey },
        transaction,
        lock: transaction.LOCK?.UPDATE,
      });

      if (!existingIndividual) {
        throw new CommissionError(
          'This expert does not have an active individual commission override.',
          404,
          'INDIVIDUAL_COMMISSION_NOT_FOUND',
        );
      }

      const currentDefault = await getDefaultCommissionConfig({ transaction });
      if (!currentDefault) {
        throw new CommissionError(
          'Cannot reset to default because no platform-wide default commission is configured.',
          400,
          'NO_DEFAULT_COMMISSION_CONFIGURED',
        );
      }

      const previousPercentage = Number(existingIndividual.percentage);
      existingIndividual.status = 'inactive';
      existingIndividual.activeScopeKey = null;
      existingIndividual.updatedByAdminId = actorId;
      existingIndividual.updatedByAdminName = actorName;
      await existingIndividual.save({ transaction });

      await CommissionAuditLogModel.create({
        commissionConfigId: existingIndividual.id,
        scope: 'individual',
        expertId: expert.id,
        expertName: expert.fullName,
        action: 'reset',
        previousPercentage,
        updatedPercentage: currentDefault.percentage,
        previousType: 'individual',
        updatedType: 'default',
        actorId,
        actorName,
        notes: `Reset individual commission (${previousPercentage}%) to platform default (${currentDefault.percentage}%)`,
      }, { transaction });

      return {
        expertId: expert.id,
        applicableCommission: currentDefault.percentage,
        commissionType: 'default',
        defaultCommission: currentDefault.percentage,
      };
    });
  }

  async function resolveApplicableCommission(expertId, { transaction } = {}) {
    if (expertId) {
      const individual = await CommissionConfigModel.findOne({
        where: {
          scope: 'individual',
          expertId,
          status: 'active',
          activeScopeKey: `expert:${expertId}`,
        },
        transaction,
      });
      if (individual) {
        return {
          configId: individual.id,
          commissionType: 'individual',
          percentage: Number(individual.percentage),
          updatedAt: individual.updatedAt,
        };
      }
    }

    const defaultCfg = await CommissionConfigModel.findOne({
      where: {
        scope: 'default',
        status: 'active',
        activeScopeKey: 'default',
      },
      transaction,
    });
    if (defaultCfg) {
      return {
        configId: defaultCfg.id,
        commissionType: 'default',
        percentage: Number(defaultCfg.percentage),
        updatedAt: defaultCfg.updatedAt,
      };
    }

    throw new CommissionError(
      'Platform commission is not configured for this expert. Please configure a default or individual commission.',
      422,
      'COMMISSION_NOT_CONFIGURED',
    );
  }

  async function listApprovedExpertsWithCommissions({
    search = '',
    commissionType = 'all',
    status = 'all',
    page = 1,
    limit = 10,
  } = {}) {
    const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
    const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 10));

    const where = {
      status: { [Op.in]: APPROVED_EXPERT_STATUSES },
    };

    const trimmedSearch = String(search || '').trim();
    if (trimmedSearch) {
      where[Op.or] = [
        { fullName: { [Op.like]: `%${trimmedSearch}%` } },
        { email: { [Op.like]: `%${trimmedSearch}%` } },
        { id: { [Op.like]: `%${trimmedSearch}%` } },
      ];
    }

    const [experts, defaultConfig, activeIndividuals] = await Promise.all([
      ExpertModel.findAll({
        where,
        attributes: ['id', 'fullName', 'email', 'status', 'isBlacklisted', 'approvedAt', 'createdAt', 'updatedAt'],
        order: [['approvedAt', 'DESC'], ['createdAt', 'DESC']],
      }),
      getDefaultCommissionConfig(),
      CommissionConfigModel.findAll({
        where: { scope: 'individual', status: 'active' },
      }),
    ]);

    const individualByExpertId = new Map(
      activeIndividuals.map((row) => [row.expertId, serializeConfig(row)]),
    );

    const rows = experts.map((exp) => {
      const plain = typeof exp.toJSON === 'function' ? exp.toJSON() : exp;
      const individual = individualByExpertId.get(plain.id) || null;
      const effectiveType = individual ? 'individual' : 'default';
      const defaultPct = defaultConfig ? defaultConfig.percentage : null;
      const individualPct = individual ? individual.percentage : null;
      const applicablePct = individual ? individual.percentage : defaultPct;
      const normalizedStatus = normalizeExpertLifecycleStatus(plain);
      const lastUpdated = individual
        ? individual.updatedAt
        : (defaultConfig ? defaultConfig.updatedAt : plain.updatedAt);

      return {
        expertId: plain.id,
        expertName: plain.fullName,
        email: plain.email,
        rawStatus: plain.status,
        status: normalizedStatus,
        defaultCommission: defaultPct,
        individualCommission: individualPct,
        applicableCommission: applicablePct,
        commissionType: effectiveType,
        isConfigured: applicablePct !== null,
        lastUpdated,
      };
    });

    const filtered = rows.filter((item) => {
      if (commissionType !== 'all' && item.commissionType !== commissionType) {
        return false;
      }
      if (status !== 'all' && item.status !== status) {
        return false;
      }
      return true;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / safeLimit));
    const clampedPage = Math.min(safePage, totalPages);
    const offset = (clampedPage - 1) * safeLimit;
    const items = filtered.slice(offset, offset + safeLimit);

    return {
      defaultCommission: defaultConfig,
      experts: items,
      total,
      page: clampedPage,
      limit: safeLimit,
      totalPages,
    };
  }

  async function listCommissionAuditLogs({
    expertId = '',
    scope = 'all',
    page = 1,
    limit = 20,
  } = {}) {
    const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
    const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
    const offset = (safePage - 1) * safeLimit;

    const where = {};
    if (expertId) {
      // Include both expert-specific logs and platform-wide default logs
      where[Op.or] = [{ expertId }, { scope: 'default' }];
    } else if (scope !== 'all') {
      where.scope = scope;
    }

    const { rows, count } = await CommissionAuditLogModel.findAndCountAll({
      where,
      order: [['createdAt', 'DESC']],
      limit: safeLimit,
      offset,
    });

    return {
      logs: rows.map(serializeAuditLog),
      total: count,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(count / safeLimit)),
    };
  }

  return {
    getDefaultCommissionConfig,
    upsertDefaultCommission,
    upsertIndividualCommission,
    resetIndividualCommission,
    resolveApplicableCommission,
    listApprovedExpertsWithCommissions,
    listCommissionAuditLogs,
    calculateCommissionPaise,
    validateCommissionPercentage,
  };
}

const defaultCommissionService = createCommissionService();
export default defaultCommissionService;
