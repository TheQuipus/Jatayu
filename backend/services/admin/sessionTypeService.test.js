import test from 'node:test';
import assert from 'node:assert/strict';
import { Op } from 'sequelize';
import { createSessionTypeService, SessionTypeError } from './sessionTypeService.js';

function createMocks({ experts = [], bookings = [], discounts = [] } = {}) {
  const rows = [];
  const audits = [];
  const settings = new Map();

  const makeRow = (item) => ({
    ...item,
    createdAt: item.createdAt || new Date(),
    updatedAt: item.updatedAt || new Date(),
    toJSON() { return { ...this }; },
    async save() {
      this.updatedAt = new Date();
      return this;
    },
  });

  const SessionType = {
    async count() { return rows.length; },
    async findByPk(id) { return rows.find((r) => r.id === id) || null; },
    async findOrCreate({ where, defaults }) {
      const existing = rows.find((r) => r.id === where.id);
      if (existing) return [existing, false];
      const created = makeRow(defaults);
      rows.push(created);
      return [created, true];
    },
    async findOne({ where = {} } = {}) {
      return rows.find((r) => {
        if (where.id !== undefined) {
          if (typeof where.id === 'string' && r.id !== where.id) return false;
          if (where.id?.[Op.ne] && r.id === where.id[Op.ne]) return false;
        }
        if (where.normalizedName !== undefined && r.normalizedName !== where.normalizedName) return false;
        if (where.isDeleted !== undefined && Boolean(r.isDeleted) !== where.isDeleted) return false;
        return true;
      }) || null;
    },
    async findAll({ where = {} } = {}) {
      return rows.filter((r) => {
        if (where.isDeleted !== undefined && Boolean(r.isDeleted) !== where.isDeleted) return false;
        if (where.status !== undefined && r.status !== where.status) return false;
        if (where.isOperationallySupported !== undefined && Boolean(r.isOperationallySupported) !== where.isOperationallySupported) return false;
        return true;
      });
    },
    async findAndCountAll({ where = {}, limit = 20, offset = 0 } = {}) {
      const filtered = rows.filter((r) => {
        if (where.isDeleted !== undefined && Boolean(r.isDeleted) !== where.isDeleted) return false;
        if (where.status !== undefined && r.status !== where.status) return false;
        if (where[Op.or]) {
          const pattern = String(where[Op.or][0].name[Op.like] || '').replace(/%/g, '').toLowerCase();
          const matchName = r.name.toLowerCase().includes(pattern);
          const matchDesc = (r.description || '').toLowerCase().includes(pattern);
          if (!matchName && !matchDesc) return false;
        }
        return true;
      });
      return { rows: filtered.slice(offset, offset + limit), count: filtered.length };
    },
    async create(data) {
      const created = makeRow(data);
      rows.push(created);
      return created;
    },
  };

  const SessionTypeAuditLog = {
    async create(data) {
      audits.push(data);
      return data;
    },
    async findAll({ where = {} } = {}) {
      return audits.filter((a) => !where.sessionTypeId || a.sessionTypeId === where.sessionTypeId);
    },
  };

  const Setting = {
    async findByPk(key) { return settings.has(key) ? { key, value: settings.get(key) } : null; },
    async upsert({ key, value }) { settings.set(key, value); },
  };

  const Expert = { async findAll() { return experts; } };
  const Booking = { async findAll() { return bookings; } };
  const Discount = { async findAll() { return discounts; } };

  const service = createSessionTypeService({
    SessionType,
    SessionTypeAuditLog,
    Expert,
    Booking,
    Discount,
    Setting,
  });

  return { service, rows, audits };
}

test('createSessionType enforces case-insensitive uniqueness and marks custom modes unsupported', async () => {
  const { service, audits } = createMocks();
  const admin = { id: 'adm-1', fullName: 'Admin User' };

  const created = await service.createSessionType({
    name: 'Workshop Session',
    description: 'Group workshop',
    status: 'active',
  }, admin);

  assert.equal(created.id, 'workshop-session');
  assert.equal(created.isOperationallySupported, false);
  assert.equal(audits.some((a) => a.action === 'created' && a.sessionTypeId === 'workshop-session'), true);

  await assert.rejects(
    () => service.createSessionType({ name: '  WORKSHOP   SESSION  ' }, admin),
    (err) => err instanceof SessionTypeError && err.code === 'DUPLICATE_SESSION_TYPE',
  );
});

test('updateSessionType preserves stable ID and technicalKey, prevents duplicate rename, and records audit', async () => {
  const { service, audits } = createMocks();
  const admin = { id: 'adm-1', fullName: 'Admin User' };

  const updated = await service.updateSessionType('video', {
    name: 'Video Consultation',
    description: 'Updated description',
  }, admin);

  assert.equal(updated.id, 'video');
  assert.equal(updated.technicalKey, 'video');
  assert.equal(updated.isOperationallySupported, true);
  assert.equal(updated.name, 'Video Consultation');
  assert.equal(audits.some((a) => a.action === 'updated' && a.sessionTypeId === 'video'), true);

  await assert.rejects(
    () => service.updateSessionType('video', { name: 'TEXT MESSAGING' }, admin),
    (err) => err instanceof SessionTypeError && err.code === 'DUPLICATE_SESSION_TYPE',
  );
});

test('toggleSessionTypeStatus disables from active/bookable list while preserving lookup and re-enables cleanly', async () => {
  const { service } = createMocks();
  const admin = { id: 'adm-1', fullName: 'Admin User' };

  await service.toggleSessionTypeStatus('shoutout', 'inactive', admin);
  const active = await service.listActiveSessionTypes();
  assert.equal(active.some((s) => s.id === 'shoutout'), false);

  const lookup = await service.buildSessionTypeLookup({ includeInactive: true });
  assert.equal(lookup.isActive('shoutout'), false);
  assert.equal(lookup.isBookable('shoutout'), false);
  assert.equal(lookup.findSessionType('shoutout')?.name, 'Video Shoutout');

  await service.toggleSessionTypeStatus('shoutout', 'active', admin);
  const reEnabled = await service.listActiveSessionTypes();
  assert.equal(reEnabled.some((s) => s.id === 'shoutout'), true);
});

test('deleteSessionType blocks deletion when expert/booking/discount dependencies exist and soft-deletes unused', async () => {
  const { service, audits } = createMocks({
    experts: [{ id: 'exp-1', selectedFormats: ['video'], formatPrices: { video: 50 } }],
    bookings: [{ id: 'bk-1', consultationType: 'text' }],
  });
  const admin = { id: 'adm-1', fullName: 'Admin User' };

  await assert.rejects(
    () => service.deleteSessionType('video', admin),
    (err) => err instanceof SessionTypeError && err.code === 'SESSION_TYPE_IN_USE',
  );
  assert.equal(audits.some((a) => a.action === 'delete_blocked' && a.sessionTypeId === 'video'), true);

  const custom = await service.createSessionType({ name: 'Temp Mode' }, admin);
  const deleted = await service.deleteSessionType(custom.id, admin);
  assert.equal(deleted.deleted, true);

  const list = await service.listSessionTypes();
  assert.equal(list.sessionTypes.some((s) => s.id === custom.id), false);
});

test('buildSessionTypeLookup resolves legacy aliases written and live to text and group without duplicates', async () => {
  const { service } = createMocks();
  const lookup = await service.buildSessionTypeLookup();

  assert.equal(lookup.findSessionType('written')?.id, 'text');
  assert.equal(lookup.findSessionType('chat')?.id, 'text');
  assert.equal(lookup.findSessionType('live')?.id, 'group');
  assert.equal(lookup.all.length, 4);
});
