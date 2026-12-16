import test from 'node:test';
import assert from 'node:assert/strict';
import { Op } from 'sequelize';
import { createDiscountService, DiscountError } from './discountService.js';

function createInMemoryStores() {
  const discounts = [];
  const usages = [];
  const audits = [];
  const categories = [
    { id: 'software', name: 'Software & Development', status: 'active', isDeleted: false },
    { id: 'inactive-cat', name: 'Inactive Cat', status: 'inactive', isDeleted: false },
  ];
  const sessionTypes = [
    { id: 'video', name: '1:1 Video Call', technicalKey: 'video', isOperationallySupported: true, aliases: [], status: 'active' },
    { id: 'text', name: 'Text Messaging', technicalKey: 'text', isOperationallySupported: true, aliases: ['written', 'chat'], status: 'active' },
    { id: 'shoutout', name: 'Video Shoutout', technicalKey: 'shoutout', isOperationallySupported: true, aliases: [], status: 'inactive' },
    { id: 'workshop', name: 'Workshop', technicalKey: null, isOperationallySupported: false, aliases: [], status: 'active' },
  ];
  const experts = [
    {
      id: 'exp-1',
      fullName: 'Dr. A. Sharma',
      email: 'sharma@example.com',
      status: 'approved',
      category: 'software',
      selectedFormats: ['video', 'written'],
      formatPrices: { video: 100, written: 40 },
    },
    {
      id: 'exp-2',
      fullName: 'Ms. Priya Nair',
      email: 'priya@example.com',
      status: 'approved',
      category: 'Finance & Tax',
      selectedFormats: ['video'],
      formatPrices: { video: 80 },
    },
  ];

  const makeRow = (obj) => ({
    ...obj,
    toJSON() { return { ...this }; },
    async update(patch) { Object.assign(this, patch, { updatedAt: new Date() }); return this; },
    async increment(field, { by = 1 } = {}) { this[field] = Number(this[field] || 0) + by; return this; },
  });

  const Discount = {
    async findAll({ where = {} } = {}) {
      return discounts.filter((d) => {
        if (where.isDeleted !== undefined && Boolean(d.isDeleted) !== where.isDeleted) return false;
        if (where.status !== undefined && d.status !== where.status) return false;
        if (where.expertId !== undefined && d.expertId !== where.expertId) return false;
        if (where.createdByRole !== undefined && d.createdByRole !== where.createdByRole) return false;
        if (where.startDate?.[Op.lte] && new Date(d.startDate) > new Date(where.startDate[Op.lte])) return false;
        if (where.endDate?.[Op.gt] && new Date(d.endDate) <= new Date(where.endDate[Op.gt])) return false;
        return true;
      });
    },
    async findOne({ where = {} } = {}) {
      return discounts.find((d) => {
        if (where.id && typeof where.id === 'string' && d.id !== where.id) return false;
        if (where.normalizedCode && d.normalizedCode !== where.normalizedCode) return false;
        if (where.isDeleted !== undefined && Boolean(d.isDeleted) !== where.isDeleted) return false;
        return true;
      }) || null;
    },
    async create(data) {
      const row = makeRow({
        id: `disc-${discounts.length + 1}`,
        usageCount: 0,
        isDeleted: false,
        overriddenByAdmin: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      });
      discounts.push(row);
      return row;
    },
    async decrement(field, { by = 1, where = {} } = {}) {
      const target = discounts.find((d) => d.id === where.id);
      if (target && Number(target[field] || 0) > 0) {
        target[field] = Math.max(0, Number(target[field]) - by);
      }
    },
  };

  const DiscountUsage = {
    async findAll({ where = {} } = {}) {
      return usages.filter((u) => {
        if (where.seekerId && u.seekerId !== where.seekerId) return false;
        if (where.status && u.status !== where.status) return false;
        return true;
      });
    },
    async findOne({ where = {} } = {}) {
      return usages.find((u) => {
        if (where.bookingId && u.bookingId !== where.bookingId) return false;
        if (where.status && u.status !== where.status) return false;
        return true;
      }) || null;
    },
    async count({ where = {} } = {}) {
      return usages.filter((u) => {
        if (where.discountId && u.discountId !== where.discountId) return false;
        if (where.seekerId && u.seekerId !== where.seekerId) return false;
        if (where.status && u.status !== where.status) return false;
        return true;
      }).length;
    },
    async create(data) {
      const row = makeRow({ id: `usage-${usages.length + 1}`, ...data });
      usages.push(row);
      return row;
    },
  };

  const DiscountAuditLog = {
    async create(data) {
      const row = { id: `audit-${audits.length + 1}`, ...data };
      audits.push(row);
      return row;
    },
    async findAll({ where = {} } = {}) {
      return audits.filter((a) => !where.discountId || a.discountId === where.discountId);
    },
    async findAndCountAll({ where = {} } = {}) {
      const rows = audits.filter((a) => !where.discountId || a.discountId === where.discountId);
      return { count: rows.length, rows };
    },
  };

  const Category = {
    async findAll() { return categories; },
  };
  const Expert = {
    async findAll({ where = {} } = {}) {
      if (where.id) {
        const ids = Array.isArray(where.id) ? where.id : (where.id[Op.in] || []);
        return experts.filter((e) => ids.includes(e.id));
      }
      return experts;
    },
  };

  const categoryService = {
    async listActiveCategories() { return categories.filter((c) => c.status === 'active'); },
    async buildCategoryLookup() {
      return {
        findCategory(val) {
          const lower = String(val || '').trim().toLowerCase();
          return categories.find((c) => c.id.toLowerCase() === lower || c.name.toLowerCase() === lower) || null;
        },
      };
    },
  };

  const sessionTypeService = {
    async listActiveSessionTypes({ onlySupported = false } = {}) {
      return sessionTypes.filter((st) => st.status === 'active' && (!onlySupported || st.isOperationallySupported));
    },
    async buildSessionTypeLookup() {
      const findSessionType = (val) => {
        const lower = String(val || '').trim().toLowerCase();
        return sessionTypes.find(
          (st) =>
            st.id.toLowerCase() === lower ||
            st.name.toLowerCase() === lower ||
            (st.technicalKey && st.technicalKey.toLowerCase() === lower) ||
            st.aliases.some((a) => a.toLowerCase() === lower),
        ) || null;
      };
      return {
        active: sessionTypes.filter((st) => st.status === 'active'),
        supportedActive: sessionTypes.filter((st) => st.status === 'active' && st.isOperationallySupported),
        findSessionType,
        isBookable(val) {
          const m = findSessionType(val);
          return Boolean(m && m.status === 'active' && m.isOperationallySupported);
        },
        resolveName(val) {
          return findSessionType(val)?.name || val;
        },
      };
    },
  };

  const service = createDiscountService({
    Discount,
    DiscountUsage,
    DiscountAuditLog,
    Category,
    Expert,
    categoryService,
    sessionTypeService,
    runTransaction: async (fn) => fn({ LOCK: { UPDATE: 'UPDATE' } }),
  });

  return { service, discounts, usages, audits, experts, categories, sessionTypes };
}

test('Admin can create all 5 discount scopes and audit logs are recorded', async () => {
  const { service, audits } = createInMemoryStores();
  const admin = { id: 'adm-1', fullName: 'Super Admin', email: 'admin@jatayu.in' };
  const startDate = new Date(Date.now() - 3600_000).toISOString();
  const endDate = new Date(Date.now() + 86400_000).toISOString();

  const overall = await service.createAdminDiscount({
    name: 'Platform Launch', discountType: 'percentage', discountValue: 10, scope: 'overall', startDate, endDate,
  }, admin);
  const category = await service.createAdminDiscount({
    name: 'Tech Promo', discountType: 'fixed', discountValue: 200, scope: 'category', applicableCategoryIds: ['software'], startDate, endDate,
  }, admin);
  const session = await service.createAdminDiscount({
    name: 'Video Special', discountType: 'percentage', discountValue: 15, scope: 'session', applicableSessionTypes: ['video'], startDate, endDate,
  }, admin);
  const expertDisc = await service.createAdminDiscount({
    name: 'Sharma Offer', discountType: 'percentage', discountValue: 20, scope: 'expert', applicableExpertIds: ['exp-1'], startDate, endDate,
  }, admin);
  const product = await service.createAdminDiscount({
    name: 'Sharma Video Deal', discountType: 'fixed', discountValue: 300, scope: 'product', applicableServices: [{ expertId: 'exp-1', consultationType: 'video' }], startDate, endDate,
  }, admin);

  assert.equal(overall.scope, 'overall');
  assert.equal(category.scope, 'category');
  assert.equal(session.scope, 'session');
  assert.equal(expertDisc.scope, 'expert');
  assert.equal(product.scope, 'product');
  assert.equal(audits.length, 5);
  assert.ok(audits.every((a) => a.action === 'created' && a.actorRole === 'admin'));
});

test('Admin-controlled Expert Discount Override and seeker-driven single-discount selection', async () => {
  const { service, experts } = createInMemoryStores();
  const admin = { id: 'adm-1', fullName: 'Admin One' };
  const startDate = new Date(Date.now() - 3600_000).toISOString();
  const endDate = new Date(Date.now() + 86400_000).toISOString();

  // 1. Override disabled: both Admin (20%) and Expert (10%) remain available; seeker can choose either
  const adminDisabled = await service.createAdminDiscount({
    name: 'Admin Special 20%',
    discountType: 'percentage',
    discountValue: 20,
    scope: 'overall',
    startDate,
    endDate,
    allowExpertDiscountOverride: false,
  }, admin);

  const expertSmall = await service.createExpertDiscount(experts[0], {
    name: 'Expert Special 10%',
    discountType: 'percentage',
    discountValue: 10,
    scope: 'overall',
    startDate,
    endDate,
  });

  const bothRes = await service.resolveEligibleDiscountsForBooking({
    expert: experts[0],
    consultationType: 'video',
    originalFeePaise: 100000,
    seekerId: 'seeker-1',
    selectedDiscountId: expertSmall.id,
  });
  assert.equal(bothRes.availableDiscounts.length, 2);
  assert.equal(bothRes.suppressedAdminDiscounts.length, 0);
  assert.equal(bothRes.selectedDiscount.discount.id, expertSmall.id);
  assert.equal(bothRes.selectedDiscount.discountAmountPaise, 10000);

  // 2. Override enabled with smaller Expert discount (10% vs Admin 20%): Admin is suppressed
  await service.updateAdminDiscount(adminDisabled.id, {
    name: 'Admin Special 20%',
    discountType: 'percentage',
    discountValue: 20,
    scope: 'overall',
    startDate,
    endDate,
    allowExpertDiscountOverride: true,
  }, admin);

  const overriddenSmallRes = await service.resolveEligibleDiscountsForBooking({
    expert: experts[0],
    consultationType: 'video',
    originalFeePaise: 100000,
    seekerId: 'seeker-1',
  });
  assert.equal(overriddenSmallRes.availableDiscounts.length, 1);
  assert.equal(overriddenSmallRes.availableDiscounts[0].discount.id, expertSmall.id);
  assert.equal(overriddenSmallRes.suppressedAdminDiscounts.length, 1);
  assert.equal(overriddenSmallRes.suppressedAdminDiscounts[0].discount.id, adminDisabled.id);

  // Direct API submission of suppressed Admin discount is rejected
  await assert.rejects(
    () => service.resolveBestDiscountForBooking({
      expert: experts[0],
      consultationType: 'video',
      originalFeePaise: 100000,
      seekerId: 'seeker-1',
      selectedDiscountId: adminDisabled.id,
    }),
    (err) => err instanceof DiscountError && err.code === 'DISCOUNT_OVERRIDDEN_BY_EXPERT',
  );

  // Multiple discount IDs submitted for one booking is rejected
  await assert.rejects(
    () => service.resolveEligibleDiscountsForBooking({
      expert: experts[0],
      consultationType: 'video',
      originalFeePaise: 100000,
      seekerId: 'seeker-1',
      selectedDiscountIds: [adminDisabled.id, expertSmall.id],
    }),
    (err) => err instanceof DiscountError && err.code === 'MULTIPLE_DISCOUNTS_NOT_ALLOWED',
  );

  // 3. Multiple Admin discounts: one override=true (suppressed), one override=false (remains available)
  const adminExpertSpecific = await service.createAdminDiscount({
    name: 'Admin Expert 15%',
    discountType: 'percentage',
    discountValue: 15,
    scope: 'expert',
    applicableExpertIds: ['exp-1'],
    startDate,
    endDate,
    allowExpertDiscountOverride: false,
  }, admin);

  // Multiple eligible Expert discounts (10% and 20% equal/larger)
  const expertLarger = await service.createExpertDiscount(experts[0], {
    name: 'Expert Video 20%',
    discountType: 'percentage',
    discountValue: 20,
    scope: 'product',
    applicableServices: [{ expertId: 'exp-1', consultationType: 'video' }],
    startDate,
    endDate,
  });

  const multiRes = await service.resolveEligibleDiscountsForBooking({
    expert: experts[0],
    consultationType: 'video',
    originalFeePaise: 100000,
    seekerId: 'seeker-1',
  });
  const availableIds = multiRes.availableDiscounts.map((d) => d.discount.id);
  assert.ok(!availableIds.includes(adminDisabled.id), 'Overridden Admin overall discount must be excluded');
  assert.ok(availableIds.includes(adminExpertSpecific.id), 'Non-overridden Admin discount must remain');
  assert.ok(availableIds.includes(expertSmall.id), 'First Expert discount must remain');
  assert.ok(availableIds.includes(expertLarger.id), 'Second Expert discount must remain');

  // 4. When Expert discounts are disabled, Admin discount with override=true becomes available again
  await service.toggleExpertDiscountStatus(experts[0], expertSmall.id, 'inactive');
  await service.toggleExpertDiscountStatus(experts[0], expertLarger.id, 'inactive');

  const noExpertRes = await service.resolveEligibleDiscountsForBooking({
    expert: experts[0],
    consultationType: 'video',
    originalFeePaise: 100000,
    seekerId: 'seeker-1',
  });
  const noExpertIds = noExpertRes.availableDiscounts.map((d) => d.discount.id);
  assert.ok(noExpertIds.includes(adminDisabled.id), 'Admin discount must reappear when no eligible Expert discount exists');
  assert.ok(noExpertIds.includes(adminExpertSpecific.id));
});

test('Inactive and operationally unsupported session types are rejected for discount creation', async () => {
  const { service } = createInMemoryStores();
  const admin = { id: 'adm-1', fullName: 'Admin One' };
  const startDate = new Date(Date.now() - 3600_000).toISOString();
  const endDate = new Date(Date.now() + 86400_000).toISOString();

  await assert.rejects(
    () => service.createAdminDiscount({
      name: 'Inactive Mode', discountType: 'percentage', discountValue: 10, scope: 'session', applicableSessionTypes: ['shoutout'], startDate, endDate,
    }, admin),
    (err) => err instanceof DiscountError && err.code === 'INACTIVE_SESSION_TYPE',
  );

  await assert.rejects(
    () => service.createAdminDiscount({
      name: 'Unsupported Mode', discountType: 'percentage', discountValue: 10, scope: 'session', applicableSessionTypes: ['workshop'], startDate, endDate,
    }, admin),
    (err) => err instanceof DiscountError && err.code === 'UNSUPPORTED_SESSION_TYPE',
  );
});

test('Future-dated and expired discounts are excluded from booking resolution', async () => {
  const { service, experts } = createInMemoryStores();
  const admin = { id: 'adm-1', fullName: 'Admin One' };

  // Future discount
  await service.createAdminDiscount({
    name: 'Future Offer',
    discountType: 'percentage',
    discountValue: 25,
    scope: 'overall',
    startDate: new Date(Date.now() + 3600_000).toISOString(),
    endDate: new Date(Date.now() + 86400_000).toISOString(),
  }, admin);

  // Expired discount
  await service.createAdminDiscount({
    name: 'Expired Offer',
    discountType: 'percentage',
    discountValue: 40,
    scope: 'overall',
    startDate: new Date(Date.now() - 86400_000).toISOString(),
    endDate: new Date(Date.now() - 3600_000).toISOString(),
  }, admin);

  const resolved = await service.resolveBestDiscountForBooking({
    expert: experts[0],
    consultationType: 'video',
    originalFeePaise: 300000,
    seekerId: 'seeker-1',
  });
  assert.equal(resolved, null);
});

test('Expert ownership is enforced and Admin edit preserves original Expert creator attribution', async () => {
  const { service, experts } = createInMemoryStores();
  const admin = { id: 'adm-1', fullName: 'Admin One' };
  const startDate = new Date(Date.now() - 3600_000).toISOString();
  const endDate = new Date(Date.now() + 86400_000).toISOString();

  const created = await service.createExpertDiscount(experts[0], {
    name: 'My Video Offer',
    discountType: 'percentage',
    discountValue: 15,
    scope: 'product',
    applicableServices: ['video'],
    startDate,
    endDate,
  });
  assert.equal(created.createdByRole, 'expert');
  assert.equal(created.createdByName, 'Dr. A. Sharma');

  await assert.rejects(
    () => service.updateExpertDiscount(experts[1], created.id, {
      name: 'Hijack', discountType: 'percentage', discountValue: 50, scope: 'overall', startDate, endDate,
    }),
    (err) => err instanceof DiscountError && err.status === 403,
  );

  const adminEdited = await service.updateAdminDiscount(created.id, {
    name: 'Admin Tweaked Offer',
    discountType: 'percentage',
    discountValue: 12,
    scope: 'product',
    applicableServices: [{ expertId: 'exp-1', consultationType: 'video' }],
    startDate,
    endDate,
    status: 'active',
  }, admin);
  assert.equal(adminEdited.createdByRole, 'expert');
  assert.equal(adminEdited.createdByName, 'Dr. A. Sharma');
});

test('Usage limits, per-user limits, Admin override, and fixed amount clamping are enforced', async () => {
  const { service, experts } = createInMemoryStores();
  const admin = { id: 'adm-1', fullName: 'Admin One' };
  const startDate = new Date(Date.now() - 3600_000).toISOString();
  const endDate = new Date(Date.now() + 86400_000).toISOString();

  const expertDisc = await service.createExpertDiscount(experts[0], {
    name: 'Expert Offer', discountType: 'percentage', discountValue: 20, scope: 'overall', startDate, endDate,
  });
  const overridden = await service.toggleAdminDiscountStatus(expertDisc.id, 'inactive', admin);
  assert.equal(overridden.overriddenByAdmin, true);

  await assert.rejects(
    () => service.toggleExpertDiscountStatus(experts[0], expertDisc.id, 'active'),
    (err) => err instanceof DiscountError && err.code === 'DISCOUNT_ADMIN_OVERRIDDEN',
  );

  const disc = await service.createAdminDiscount({
    name: 'Huge Flat Off',
    code: 'SAVE5000',
    discountType: 'fixed',
    discountValue: 5000,
    scope: 'overall',
    startDate,
    endDate,
    usageLimit: 2,
    perUserLimit: 1,
  }, admin);

  const resolved = await service.resolveBestDiscountForBooking({
    expert: experts[0],
    consultationType: 'video',
    originalFeePaise: 300000,
    seekerId: 'seeker-1',
    couponCode: 'save5000',
  });
  assert.equal(resolved.discountAmountPaise, 300000);
  assert.equal(resolved.finalFeePaise, 0);

  await service.reserveAndRecordDiscountUsage({
    discountId: disc.id,
    seekerId: 'seeker-1',
    bookingId: 'bk-1',
    expertId: 'exp-1',
    originalFeePaise: 300000,
    discountAmountPaise: 300000,
    finalFeePaise: 0,
  });

  await assert.rejects(
    () => service.reserveAndRecordDiscountUsage({
      discountId: disc.id,
      seekerId: 'seeker-1',
      bookingId: 'bk-2',
      expertId: 'exp-1',
      originalFeePaise: 300000,
      discountAmountPaise: 300000,
      finalFeePaise: 0,
    }),
    (err) => err instanceof DiscountError && err.code === 'DISCOUNT_PER_USER_LIMIT_REACHED',
  );

  await service.releaseDiscountUsage('bk-1');
  const afterRelease = await service.getAdminDiscountById(disc.id);
  assert.equal(afterRelease.discount.usageCount, 0);
});
