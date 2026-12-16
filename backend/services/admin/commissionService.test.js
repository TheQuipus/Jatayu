import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CommissionError,
  calculateCommissionPaise,
  createCommissionService,
  validateCommissionPercentage,
} from './commissionService.js';

function createMemoryCommissionHarness({ experts = [] } = {}) {
  const configs = [];
  const auditLogs = [];
  let seq = 1;

  const clone = (row) => (row ? { ...row, toJSON: () => ({ ...row }) } : null);

  const CommissionConfigModel = {
    async findOne({ where = {} } = {}) {
      const found = configs.find((item) => {
        if (where.scope && item.scope !== where.scope) return false;
        if (where.status && item.status !== where.status) return false;
        if (where.activeScopeKey !== undefined && item.activeScopeKey !== where.activeScopeKey) return false;
        if (where.expertId !== undefined && item.expertId !== where.expertId) return false;
        return true;
      });
      return found
        ? {
            ...found,
            async save() {
              found.updatedAt = new Date();
              Object.assign(found, {
                percentage: this.percentage,
                status: this.status,
                activeScopeKey: this.activeScopeKey,
                updatedByAdminId: this.updatedByAdminId,
                updatedByAdminName: this.updatedByAdminName,
              });
              return this;
            },
            toJSON() {
              return { ...found };
            },
          }
        : null;
    },
    async findAll({ where = {} } = {}) {
      return configs
        .filter((item) => {
          if (where.scope && item.scope !== where.scope) return false;
          if (where.status && item.status !== where.status) return false;
          return true;
        })
        .map(clone);
    },
    async create(payload) {
      if (payload.activeScopeKey) {
        const dup = configs.find((c) => c.activeScopeKey === payload.activeScopeKey);
        if (dup) throw new Error('Duplicate activeScopeKey');
      }
      const now = new Date();
      const row = {
        id: `cfg-${seq++}`,
        ...payload,
        createdAt: now,
        updatedAt: now,
      };
      configs.push(row);
      return clone(row);
    },
  };

  const CommissionAuditLogModel = {
    async create(payload) {
      const row = {
        id: `aud-${seq++}`,
        ...payload,
        createdAt: new Date(),
      };
      auditLogs.push(row);
      return clone(row);
    },
    async findAndCountAll({ where = {}, limit = 20, offset = 0 } = {}) {
      let filtered = [...auditLogs];
      if (where.scope) {
        filtered = filtered.filter((l) => l.scope === where.scope);
      }
      const rows = filtered.slice(offset, offset + limit).map(clone);
      return { rows, count: filtered.length };
    },
  };

  const ExpertModel = {
    async findByPk(id) {
      const found = experts.find((e) => e.id === id);
      return found ? clone(found) : null;
    },
    async findAll() {
      return experts.filter((e) => ['approved', 'active', 'on_hold', 'suspended'].includes(e.status)).map(clone);
    },
  };

  const db = {
    async transaction(fn) {
      return fn({ LOCK: { UPDATE: 'UPDATE' } });
    },
  };

  const service = createCommissionService({
    CommissionConfigModel,
    CommissionAuditLogModel,
    ExpertModel,
    db,
  });

  return { service, configs, auditLogs };
}

test('validateCommissionPercentage accepts 0, 100, decimals and rejects invalid values', () => {
  assert.equal(validateCommissionPercentage(0), 0);
  assert.equal(validateCommissionPercentage('0'), 0);
  assert.equal(validateCommissionPercentage(100), 100);
  assert.equal(validateCommissionPercentage(12.55), 12.55);
  assert.throws(() => validateCommissionPercentage(-1), CommissionError);
  assert.throws(() => validateCommissionPercentage(100.01), CommissionError);
  assert.throws(() => validateCommissionPercentage('abc'), CommissionError);
  assert.throws(() => validateCommissionPercentage(''), CommissionError);
});

test('calculateCommissionPaise computes accurate integer paise without float drift', () => {
  assert.equal(calculateCommissionPaise(100000, 15), 15000);
  assert.equal(calculateCommissionPaise(90000, 15), 13500);
  assert.equal(calculateCommissionPaise(100000, 0), 0);
  assert.equal(calculateCommissionPaise(100000, 100), 100000);
  assert.equal(calculateCommissionPaise(99999, 12.5), 12500);
});

test('default commission applies to approved experts, individual overrides default, and reset restores default', async () => {
  const { service, auditLogs } = createMemoryCommissionHarness({
    experts: [
      { id: 'exp-1', fullName: 'Dr. A', email: 'a@example.com', status: 'approved', isBlacklisted: false },
      { id: 'exp-2', fullName: 'Dr. B', email: 'b@example.com', status: 'approved', isBlacklisted: false },
      { id: 'exp-pending', fullName: 'Pending', email: 'p@example.com', status: 'pending_review', isBlacklisted: false },
    ],
  });

  // Unconfigured initially throws on resolution
  await assert.rejects(() => service.resolveApplicableCommission('exp-1'), {
    code: 'COMMISSION_NOT_CONFIGURED',
  });

  // Create default 15%
  await service.upsertDefaultCommission({ percentage: 15, actor: { id: 'adm-1', fullName: 'Admin' } });

  // Pending expert is excluded from listing
  let list = await service.listApprovedExpertsWithCommissions();
  assert.equal(list.experts.length, 2);
  assert.equal(list.experts[0].applicableCommission, 15);
  assert.equal(list.experts[0].commissionType, 'default');

  // Set individual 10% on exp-2
  await service.upsertIndividualCommission({ expertId: 'exp-2', percentage: 10, actor: { id: 'adm-1', fullName: 'Admin' } });
  const res2 = await service.resolveApplicableCommission('exp-2');
  assert.equal(res2.commissionType, 'individual');
  assert.equal(res2.percentage, 10);

  // Update default to 18% -> exp-1 becomes 18%, exp-2 stays 10%
  await service.upsertDefaultCommission({ percentage: 18, actor: { id: 'adm-1', fullName: 'Admin' } });
  const res1After = await service.resolveApplicableCommission('exp-1');
  const res2After = await service.resolveApplicableCommission('exp-2');
  assert.equal(res1After.percentage, 18);
  assert.equal(res2After.percentage, 10);

  // Reset exp-2 -> resolves latest default 18%
  const resetResult = await service.resetIndividualCommission({ expertId: 'exp-2', actor: { id: 'adm-1', fullName: 'Admin' } });
  assert.equal(resetResult.commissionType, 'default');
  assert.equal(resetResult.applicableCommission, 18);

  const res2Final = await service.resolveApplicableCommission('exp-2');
  assert.equal(res2Final.commissionType, 'default');
  assert.equal(res2Final.percentage, 18);

  // Audit logs recorded: default created, individual created, default updated, reset
  assert.equal(auditLogs.length, 4);
  assert.equal(auditLogs[3].action, 'reset');
  assert.equal(auditLogs[3].previousType, 'individual');
  assert.equal(auditLogs[3].updatedType, 'default');
});
