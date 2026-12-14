import test from 'node:test';
import assert from 'node:assert/strict';
import { Op } from 'sequelize';
import { createCategoryService, CategoryError } from './categoryService.js';

function createInMemoryStores() {
  const categories = new Map();
  const auditLogs = [];
  const settings = new Map();
  const experts = [];
  const seekers = [];
  const bookings = [];

  function matchesWhere(row, where = {}) {
    for (const key of Object.keys(where)) {
      const cond = where[key];
      if (key === Op.or || key === Symbol.for('or')) continue;
      if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
        if (Op.ne in cond && row[key] === cond[Op.ne]) return false;
        if (Op.in in cond && !cond[Op.in].includes(row[key])) return false;
        if (Op.like in cond) {
          const needle = String(cond[Op.like]).replace(/%/g, '').toLowerCase();
          if (!String(row[key] || '').toLowerCase().includes(needle)) return false;
        }
      } else if (row[key] !== cond) {
        return false;
      }
    }
    if (where[Op.or]) {
      const anyMatch = where[Op.or].some((sub) => matchesWhere(row, sub));
      if (!anyMatch) return false;
    }
    return true;
  }

  function wrapCategory(row) {
    return {
      ...row,
      toJSON() {
        return { ...this };
      },
      async save() {
        this.updatedAt = new Date();
        categories.set(this.id, { ...this });
        return this;
      },
    };
  }

  const CategoryModel = {
    async count({ where } = {}) {
      const all = [...categories.values()];
      return where ? all.filter((r) => matchesWhere(r, where)).length : all.length;
    },
    async findByPk(id) {
      const row = categories.get(id);
      return row ? wrapCategory(row) : null;
    },
    async findOne({ where } = {}) {
      for (const row of categories.values()) {
        if (matchesWhere(row, where)) return wrapCategory(row);
      }
      return null;
    },
    async findOrCreate({ where, defaults }) {
      const found = await this.findOne({ where });
      if (found) return [found, false];
      const created = await this.create(defaults);
      return [created, true];
    },
    async create(data) {
      const now = new Date();
      const row = {
        ...data,
        isDeleted: data.isDeleted ?? false,
        deletedAt: data.deletedAt ?? null,
        createdAt: data.createdAt ?? now,
        updatedAt: data.updatedAt ?? now,
      };
      categories.set(row.id, row);
      return wrapCategory(row);
    },
    async findAll({ where } = {}) {
      return [...categories.values()]
        .filter((r) => matchesWhere(r, where))
        .map(wrapCategory);
    },
    async findAndCountAll({ where, limit = 20, offset = 0 } = {}) {
      const matched = [...categories.values()]
        .filter((r) => matchesWhere(r, where))
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      return {
        count: matched.length,
        rows: matched.slice(offset, offset + limit).map(wrapCategory),
      };
    },
  };

  const CategoryAuditLogModel = {
    async create(entry) {
      const row = { id: `audit-${auditLogs.length + 1}`, ...entry };
      auditLogs.push(row);
      return row;
    },
    async findAll({ where } = {}) {
      return auditLogs
        .filter((r) => matchesWhere(r, where))
        .sort((a, b) => new Date(b.occurredAt) - new Date(a.occurredAt));
    },
  };

  const SettingModel = {
    async findByPk(key) {
      return settings.has(key) ? { key, value: settings.get(key) } : null;
    },
    async upsert({ key, value }) {
      settings.set(key, value);
    },
  };

  const ExpertModel = {
    async findAll({ where } = {}) {
      return experts.filter((e) => matchesWhere(e, where));
    },
  };

  const SeekerModel = {
    async findAll({ where } = {}) {
      return seekers.filter((s) => matchesWhere(s, where));
    },
  };

  const BookingModel = {
    async count({ where } = {}) {
      return bookings.filter((b) => matchesWhere(b, where)).length;
    },
  };

  const service = createCategoryService({
    Category: CategoryModel,
    CategoryAuditLog: CategoryAuditLogModel,
    Setting: SettingModel,
    Expert: ExpertModel,
    Seeker: SeekerModel,
    Booking: BookingModel,
  });

  return { service, categories, auditLogs, experts, seekers, bookings };
}

const adminActor = { id: 'admin-1', fullName: 'Super Admin', role: 'super_admin' };

test('createCategory enforces case-insensitive uniqueness and logs creation', async () => {
  const { service, auditLogs } = createInMemoryStores();

  const created = await service.createCategory(
    { name: 'Cloud Architecture', description: 'AWS, GCP, Azure', status: 'active' },
    adminActor,
  );
  assert.equal(created.id, 'cloud-architecture');
  assert.equal(created.name, 'Cloud Architecture');
  assert.equal(created.status, 'active');

  await assert.rejects(
    () => service.createCategory({ name: '  cloud   ARCHITECTURE  ' }, adminActor),
    (err) => err instanceof CategoryError && err.status === 409 && err.code === 'DUPLICATE_CATEGORY',
  );

  assert.equal(auditLogs.length, 1);
  assert.equal(auditLogs[0].action, 'created');
  assert.equal(auditLogs[0].categoryId, 'cloud-architecture');
});

test('updateCategory preserves category ID, restricts duplicates, and records audit', async () => {
  const { service, auditLogs } = createInMemoryStores();

  const created = await service.createCategory({ name: 'AI Advisory' }, adminActor);
  const updated = await service.updateCategory(
    created.id,
    { name: 'AI & ML Advisory', description: 'Applied AI strategy' },
    adminActor,
  );

  assert.equal(updated.id, created.id);
  assert.equal(updated.name, 'AI & ML Advisory');
  assert.equal(updated.description, 'Applied AI strategy');

  await assert.rejects(
    () => service.updateCategory(created.id, { name: 'Software & Development' }, adminActor),
    (err) => err instanceof CategoryError && err.status === 409,
  );

  assert.equal(auditLogs.at(-1).action, 'updated');
  assert.equal(auditLogs.at(-1).categoryId, created.id);
});

test('toggleCategoryStatus hides disabled categories from active list and re-enables them', async () => {
  const { service, auditLogs } = createInMemoryStores();

  const disabled = await service.toggleCategoryStatus('software', 'inactive', adminActor);
  assert.equal(disabled.status, 'inactive');

  const activeAfterDisable = await service.listActiveCategories();
  assert.equal(activeAfterDisable.some((c) => c.id === 'software'), false);

  const reEnabled = await service.toggleCategoryStatus('software', 'active', adminActor);
  assert.equal(reEnabled.status, 'active');

  const activeAfterEnable = await service.listActiveCategories();
  assert.equal(activeAfterEnable.some((c) => c.id === 'software'), true);

  assert.equal(auditLogs[0].action, 'disabled');
  assert.equal(auditLogs[1].action, 'enabled');
});

test('deleteCategory blocks deletion when dependent expert/booking exists and soft-deletes eligible category', async () => {
  const { service, auditLogs, experts, bookings } = createInMemoryStores();

  experts.push({ id: 'exp-1', category: 'software' });
  bookings.push({ id: 'book-1', expertId: 'exp-1' });

  await assert.rejects(
    () => service.deleteCategory('software', adminActor),
    (err) => err instanceof CategoryError && err.status === 409 && err.code === 'CATEGORY_IN_USE',
  );
  assert.equal(auditLogs[0].action, 'delete_blocked');

  const custom = await service.createCategory({ name: 'Quantum Computing' }, adminActor);
  const deleted = await service.deleteCategory(custom.id, adminActor);
  assert.equal(deleted.deleted, true);
  assert.equal(auditLogs.at(-1).action, 'deleted');

  const listing = await service.listCategories({ search: 'Quantum' });
  assert.equal(listing.total, 0);
});

test('validateAssignableCategory rejects inactive or deleted categories and allows active ones', async () => {
  const { service } = createInMemoryStores();

  const activeCheck = await service.validateAssignableCategory('software');
  assert.equal(activeCheck.valid, true);

  await service.toggleCategoryStatus('software', 'inactive', adminActor);
  await assert.rejects(
    () => service.validateAssignableCategory('software'),
    (err) => err instanceof CategoryError && err.status === 400 && err.code === 'CATEGORY_INACTIVE',
  );

  const custom = await service.createCategory({ name: 'Temp Category' }, adminActor);
  await service.deleteCategory(custom.id, adminActor);
  await assert.rejects(
    () => service.validateAssignableCategory(custom.id),
    (err) => err instanceof CategoryError && err.status === 400 && err.code === 'CATEGORY_DELETED',
  );
});

test('buildCategoryLookup resolves renamed category names and expands filter values', async () => {
  const { service } = createInMemoryStores();

  await service.updateCategory('software', { name: 'Software & Cloud' }, adminActor);
  const lookup = await service.buildCategoryLookup();

  assert.equal(lookup.resolveName('software'), 'Software & Cloud');
  assert.equal(lookup.resolveName('Software Engineering'), 'Software & Cloud');
  assert.deepEqual(
    lookup.expandFilterValues('Software & Cloud').sort(),
    ['Software & Cloud', 'software'].sort(),
  );
});
