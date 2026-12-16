import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TaxError,
  calculateTaxPaise,
  createTaxService,
  validateTaxPercentage,
} from './taxService.js';

function createMemoryTaxHarness({ sessionTypes = [], bookingUsageByTaxId = {} } = {}) {
  const taxes = [];
  const mappings = [];
  const auditLogs = [];
  let seq = 1;

  const clone = (row) => (row ? { ...row, toJSON: () => ({ ...row }) } : null);

  const TaxConfigModel = {
    async findOne({ where = {} } = {}) {
      const found = taxes.find((t) => {
        if (where.id && typeof where.id === 'string' && t.id !== where.id) return false;
        if (where.id && typeof where.id === 'object') {
          const keys = Object.getOwnPropertySymbols(where.id);
          for (const sym of keys) {
            if (t.id === where.id[sym]) return false;
          }
        }
        if (where.normalizedName && t.normalizedName !== where.normalizedName) return false;
        if (where.status && t.status !== where.status) return false;
        if (where.isDeleted !== undefined && t.isDeleted !== where.isDeleted) return false;
        return true;
      });
      if (!found) return null;
      return {
        ...found,
        async save() {
          found.updatedAt = new Date();
          Object.assign(found, {
            name: this.name,
            normalizedName: this.normalizedName,
            percentage: this.percentage,
            applicableSessionTypeIds: this.applicableSessionTypeIds,
            status: this.status,
            isDeleted: this.isDeleted,
            deletedAt: this.deletedAt,
            updatedByAdminId: this.updatedByAdminId,
          });
          return this;
        },
        toJSON() {
          return { ...found };
        },
      };
    },
    async findAll({ where = {} } = {}) {
      return taxes
        .filter((t) => {
          if (where.isDeleted !== undefined && t.isDeleted !== where.isDeleted) return false;
          if (where.status && t.status !== where.status) return false;
          return true;
        })
        .map(clone);
    },
    async create(payload) {
      const now = new Date();
      const row = {
        id: `tax-${seq++}`,
        ...payload,
        createdAt: now,
        updatedAt: now,
      };
      taxes.push(row);
      return clone(row);
    },
  };

  const TaxCategoryMappingModel = {
    async findOne({ where = {} } = {}) {
      const found = mappings.find((m) => m.activeSessionTypeKey === where.activeSessionTypeKey);
      return clone(found);
    },
    async findAll({ where = {} } = {}) {
      return mappings
        .filter((m) => {
          if (where.activeSessionTypeKey) {
            const syms = Object.getOwnPropertySymbols(where.activeSessionTypeKey);
            if (syms.length > 0) {
              const allowed = where.activeSessionTypeKey[syms[0]];
              if (!allowed.includes(m.activeSessionTypeKey)) return false;
            }
          }
          if (where.taxConfigId) {
            const syms = Object.getOwnPropertySymbols(where.taxConfigId);
            if (syms.length > 0 && m.taxConfigId === where.taxConfigId[syms[0]]) return false;
          }
          return true;
        })
        .map(clone);
    },
    async destroy({ where = {} } = {}) {
      for (let i = mappings.length - 1; i >= 0; i -= 1) {
        if (mappings[i].taxConfigId === where.taxConfigId) {
          mappings.splice(i, 1);
        }
      }
    },
    async bulkCreate(rows) {
      for (const r of rows) {
        mappings.push({ id: `map-${seq++}`, ...r });
      }
    },
  };

  const TaxAuditLogModel = {
    async create(payload) {
      const row = { id: `taud-${seq++}`, ...payload, createdAt: new Date() };
      auditLogs.push(row);
      return clone(row);
    },
    async findAndCountAll({ where = {}, limit = 20, offset = 0 } = {}) {
      const filtered = where.taxConfigId ? auditLogs.filter((l) => l.taxConfigId === where.taxConfigId) : auditLogs;
      return { rows: filtered.slice(offset, offset + limit).map(clone), count: filtered.length };
    },
  };

  const SessionTypeModel = {
    async findAll() {
      return sessionTypes.map(clone);
    },
    async findByPk(id) {
      return clone(sessionTypes.find((s) => s.id === id));
    },
  };

  const BookingModel = {
    async count({ where = {} } = {}) {
      return bookingUsageByTaxId[where.taxConfigId] || 0;
    },
  };

  const sessionTypeService = {
    async buildSessionTypeLookup() {
      return {
        resolveRecord(val) {
          const norm = String(val || '').trim().toLowerCase();
          return sessionTypes.find(
            (s) => s.id === val || s.technicalKey === norm || s.name.toLowerCase() === norm,
          ) || null;
        },
      };
    },
  };

  const db = {
    async transaction(fn) {
      return fn({ LOCK: { UPDATE: 'UPDATE' } });
    },
  };

  const service = createTaxService({
    TaxConfigModel,
    TaxCategoryMappingModel,
    TaxAuditLogModel,
    SessionTypeModel,
    BookingModel,
    sessionTypeService,
    db,
  });

  return { service, taxes, mappings, auditLogs, bookingUsageByTaxId };
}

test('validateTaxPercentage requires strictly > 0 and <= 100', () => {
  assert.equal(validateTaxPercentage(18), 18);
  assert.equal(validateTaxPercentage(5.5), 5.5);
  assert.equal(validateTaxPercentage(100), 100);
  assert.throws(() => validateTaxPercentage(0), TaxError);
  assert.throws(() => validateTaxPercentage(-5), TaxError);
  assert.throws(() => validateTaxPercentage(101), TaxError);
  assert.throws(() => validateTaxPercentage('abc'), TaxError);
});

test('calculateTaxPaise computes exact integer paise', () => {
  assert.equal(calculateTaxPaise(100000, 18), 18000);
  assert.equal(calculateTaxPaise(90000, 18), 16200);
  assert.equal(calculateTaxPaise(100000, 0), 0);
});

test('createTax prevents overlapping active taxes on same session type and resolves active taxes only', async () => {
  const sessionTypes = [
    { id: 'st-video', name: 'Video Call', technicalKey: 'video', status: 'active', isDeleted: false },
    { id: 'st-text', name: 'Text Chat', technicalKey: 'text', status: 'active', isDeleted: false },
  ];
  const { service, bookingUsageByTaxId, auditLogs } = createMemoryTaxHarness({ sessionTypes });

  const gst = await service.createTax({
    name: 'GST 18%',
    percentage: 18,
    applicableSessionTypeIds: ['st-video'],
    actor: { id: 'adm-1', fullName: 'Admin' },
  });
  assert.equal(gst.percentage, 18);

  // Conflict when creating another active tax on st-video
  await assert.rejects(
    () =>
      service.createTax({
        name: 'Service Tax',
        percentage: 10,
        applicableSessionTypeIds: ['st-video', 'st-text'],
        actor: { id: 'adm-1', fullName: 'Admin' },
      }),
    { code: 'TAX_CATEGORY_CONFLICT' },
  );

  // Resolve tax for video -> 18%, text -> null (0 tax)
  const videoRes = await service.resolveApplicableTaxForSessionType('video');
  assert.equal(videoRes.tax.taxPercentage, 18);
  const textRes = await service.resolveApplicableTaxForSessionType('text');
  assert.equal(textRes.tax, null);

  // Disable GST -> no longer resolves
  await service.toggleTaxStatus({ id: gst.id, status: 'inactive', actor: { id: 'adm-1', fullName: 'Admin' } });
  const videoAfterDisable = await service.resolveApplicableTaxForSessionType('video');
  assert.equal(videoAfterDisable.tax, null);

  // Used tax cannot be deleted
  bookingUsageByTaxId[gst.id] = 3;
  await assert.rejects(
    () => service.deleteTax({ id: gst.id, actor: { id: 'adm-1', fullName: 'Admin' } }),
    { code: 'TAX_IN_USE' },
  );

  // Unused tax can be soft-deleted
  bookingUsageByTaxId[gst.id] = 0;
  const delRes = await service.deleteTax({ id: gst.id, actor: { id: 'adm-1', fullName: 'Admin' } });
  assert.equal(delRes.deleted, true);
  assert.equal(auditLogs.length, 3);
});

test('resolveApplicableTaxForSessionType works with buildSessionTypeLookup().findSessionType and calculates 18% GST on ₹1,200', async () => {
  const sessionTypes = [
    { id: 'video', name: '1:1 Video Call', technicalKey: 'video', aliases: [], status: 'active', isDeleted: false },
    { id: 'text', name: 'Text Messaging', technicalKey: 'text', aliases: ['written'], status: 'active', isDeleted: false },
  ];
  const { taxes, mappings, auditLogs, bookingUsageByTaxId } = createMemoryTaxHarness({ sessionTypes });
  const { createTaxService } = await import('./taxService.js');

  const findSessionType = (value) => {
    const q = String(value || '').toLowerCase();
    return sessionTypes.find(
      (s) => s.id === q || s.technicalKey === q || s.aliases.includes(q) || s.name.toLowerCase() === q,
    ) || null;
  };

  // Override sessionTypeService with the real buildSessionTypeLookup shape (findSessionType, no resolveRecord)
  const realShapeHarness = createMemoryTaxHarness({ sessionTypes });
  const service = createTaxService({
    TaxConfigModel: {
      findOne: async ({ where }) => taxes.find((t) => Object.entries(where).every(([k, v]) => t[k] === v)) || null,
      findByPk: async (id) => taxes.find((t) => t.id === id) || null,
      findAndCountAll: async () => ({ rows: [], count: 0 }),
      create: async (row) => {
        const created = { id: `tax-${taxes.length + 1}`, ...row, createdAt: new Date(), updatedAt: new Date() };
        taxes.push(created);
        return created;
      },
    },
    TaxCategoryMappingModel: {
      findAll: async ({ where }) => mappings.filter((m) => (!where?.activeSessionTypeKey || m.activeSessionTypeKey === where.activeSessionTypeKey)),
      findOne: async ({ where }) => mappings.find((m) => Object.entries(where).every(([k, v]) => m[k] === v)) || null,
      destroy: async ({ where }) => {
        for (let i = mappings.length - 1; i >= 0; i--) {
          if (mappings[i].taxConfigId === where.taxConfigId) mappings.splice(i, 1);
        }
      },
      bulkCreate: async (rows) => {
        for (const r of rows) mappings.push({ id: `map-${mappings.length + 1}`, ...r });
      },
    },
    TaxAuditLogModel: {
      create: async (row) => auditLogs.push(row),
      findAndCountAll: async () => ({ rows: [], count: 0 }),
    },
    SessionTypeModel: {
      findAll: async () => sessionTypes,
      findByPk: async (id) => sessionTypes.find((s) => s.id === id) || null,
    },
    BookingModel: {
      count: async ({ where }) => bookingUsageByTaxId[where.taxConfigId] || 0,
    },
    sessionTypeService: {
      buildSessionTypeLookup: async () => ({ findSessionType }),
    },
    adminDb: { transaction: async (fn) => fn({}) },
  });
  void realShapeHarness;

  await service.createTax({
    name: 'GST',
    percentage: 18,
    applicableSessionTypeIds: ['video', 'text'],
    actor: { id: 'adm-1', fullName: 'Admin' },
  });

  const resolvedVideo = await service.resolveApplicableTaxForSessionType('video');
  assert.equal(resolvedVideo.sessionTypeId, 'video');
  assert.equal(resolvedVideo.tax.taxName, 'GST');
  assert.equal(resolvedVideo.tax.taxPercentage, 18);
  assert.equal(calculateTaxPaise(120000, resolvedVideo.tax.taxPercentage), 21600);

  const resolvedAlias = await service.resolveApplicableTaxForSessionType('written');
  assert.equal(resolvedAlias.sessionTypeId, 'text');
  assert.equal(resolvedAlias.tax.taxPercentage, 18);
});
