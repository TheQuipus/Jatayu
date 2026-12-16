import { Op } from 'sequelize';
import Booking from '../../models/seeker/Booking.js';
import Category from '../../models/Category.js';
import CategoryAuditLog from '../../models/CategoryAuditLog.js';
import Expert from '../../models/Expert.js';
import Seeker from '../../models/seeker/Seeker.js';
import Setting from '../../models/Setting.js';
import { normalizeCategoryKey } from '../../utils/expertCategory.js';

export const DEFAULT_SEED_CATEGORIES = [
  { id: 'career-work', name: 'Career & Work', description: 'Career growth, job transitions, interviews, and workplace guidance.', status: 'active' },
  { id: 'legal-compliance', name: 'Legal & Compliance', description: 'Corporate legal, regulatory compliance, and advisory.', status: 'active' },
  { id: 'business-entrepreneurship', name: 'Business & Entrepreneurship', description: 'Startup building, entrepreneurship, and scaling ventures.', status: 'active' },
  { id: 'personal-growth', name: 'Personal Growth', description: 'Personal development, coaching, and productivity.', status: 'active' },
  { id: 'finance-investment', name: 'Finance & Investment', description: 'Financial planning, wealth management, and investments.', status: 'active' },
  { id: 'software', name: 'Software & Development', description: 'Software engineering, architecture, cloud, and AI.', status: 'active' },
  { id: 'design', name: 'Design & Creative', description: 'Product design, UI/UX, branding, and creative direction.', status: 'active' },
  { id: 'business', name: 'Business & Consulting', description: 'Business strategy, operations, and management consulting.', status: 'active' },
  { id: 'marketing', name: 'Marketing & Growth', description: 'Digital marketing, SEO, brand growth, and customer acquisition.', status: 'active' },
  { id: 'finance', name: 'Finance & Tax', description: 'Taxation, accounting, fundraising, and corporate finance.', status: 'active' },
  { id: 'health', name: 'Health & Wellness', description: 'Mental wellness, nutrition, fitness, and holistic health.', status: 'active' },
  { id: 'legal', name: 'Legal & Founder Contracts', description: 'Founder agreements, contracts, IP, and startup legal.', status: 'active' },
  { id: 'product', name: 'Product Management', description: 'Product strategy, roadmapping, analytics, and execution.', status: 'active' },
  { id: 'data', name: 'Data & Analytics', description: 'Data science, BI dashboards, SQL, and analytics pipelines.', status: 'active' },
];

const SEED_SETTING_KEY = 'CATEGORIES_SEEDED_V1';

export class CategoryError extends Error {
  constructor(message, status = 400, code = 'CATEGORY_ERROR', details = undefined) {
    super(message);
    this.name = 'CategoryError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function cleanCategoryName(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

export function toNormalizedCategoryName(value) {
  return cleanCategoryName(value).toLowerCase();
}

export function slugifyCategoryId(name) {
  const base = cleanCategoryName(name)
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return base || 'category';
}

export function serializeCategory(row) {
  if (!row) return null;
  const plain = typeof row.toJSON === 'function' ? row.toJSON() : row;
  return {
    id: plain.id,
    name: plain.name,
    description: plain.description ?? null,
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

export function createCategoryService(deps = {}) {
  const CategoryModel = deps.Category || Category;
  const AuditLogModel = deps.CategoryAuditLog || CategoryAuditLog;
  const ExpertModel = deps.Expert || Expert;
  const SeekerModel = deps.Seeker || Seeker;
  const BookingModel = deps.Booking || Booking;
  const SettingModel = deps.Setting || Setting;

  async function recordAudit({ categoryId, categoryName, action, admin, details, metadata }) {
    if (!AuditLogModel) return null;
    const actor = buildActor(admin);
    return AuditLogModel.create({
      categoryId,
      categoryName,
      action,
      ...actor,
      details: details || null,
      metadata: metadata || null,
      occurredAt: new Date(),
    });
  }

  async function ensureSeededCategories() {
    if (SettingModel) {
      const flag = await SettingModel.findByPk(SEED_SETTING_KEY);
      if (flag && flag.value === 'true') {
        return;
      }
    }

    const existingCount = await CategoryModel.count();
    if (existingCount === 0) {
      for (const item of DEFAULT_SEED_CATEGORIES) {
        const normalizedName = toNormalizedCategoryName(item.name);
        await CategoryModel.findOrCreate({
          where: { id: item.id },
          defaults: {
            id: item.id,
            name: item.name,
            normalizedName,
            description: item.description,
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
        description: 'Tracks whether default centralized categories have been seeded',
      });
    }
  }

  async function listCategories({ search = '', status = 'all', page = 1, limit = 20 } = {}) {
    await ensureSeededCategories();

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

    const { rows, count } = await CategoryModel.findAndCountAll({
      where,
      order: [['createdAt', 'DESC'], ['name', 'ASC']],
      limit: safeLimit,
      offset,
    });

    return {
      categories: rows.map(serializeCategory),
      total: count,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(count / safeLimit)),
    };
  }

  async function listActiveCategories() {
    await ensureSeededCategories();
    const rows = await CategoryModel.findAll({
      where: { isDeleted: false, status: 'active' },
      order: [['name', 'ASC']],
    });
    return rows.map(serializeCategory);
  }

  async function createCategory(payload = {}, admin = null) {
    await ensureSeededCategories();

    const name = cleanCategoryName(payload.name);
    if (!name || name.length < 2) {
      throw new CategoryError('Category name must be at least 2 characters.', 400, 'INVALID_NAME');
    }
    if (name.length > 120) {
      throw new CategoryError('Category name must be 120 characters or fewer.', 400, 'INVALID_NAME');
    }

    const normalizedName = toNormalizedCategoryName(name);
    const duplicate = await CategoryModel.findOne({
      where: { normalizedName, isDeleted: false },
    });
    if (duplicate) {
      throw new CategoryError('A category with this name already exists.', 409, 'DUPLICATE_CATEGORY');
    }

    const status = payload.status === 'inactive' ? 'inactive' : 'active';
    const description = payload.description !== undefined && payload.description !== null
      ? String(payload.description).trim() || null
      : null;

    const baseId = slugifyCategoryId(name);
    let candidateId = baseId;
    let suffix = 2;
    while (await CategoryModel.findByPk(candidateId)) {
      candidateId = `${baseId}-${suffix}`;
      suffix += 1;
    }

    const created = await CategoryModel.create({
      id: candidateId,
      name,
      normalizedName,
      description,
      status,
      isDeleted: false,
    });

    await recordAudit({
      categoryId: created.id,
      categoryName: created.name,
      action: 'created',
      admin,
      details: `Category "${created.name}" created with status ${created.status}.`,
      metadata: { status: created.status, description: created.description },
    });

    return serializeCategory(created);
  }

  async function updateCategory(categoryId, payload = {}, admin = null) {
    await ensureSeededCategories();

    const existing = await CategoryModel.findOne({
      where: { id: categoryId, isDeleted: false },
    });
    if (!existing) {
      throw new CategoryError('Category not found.', 404, 'NOT_FOUND');
    }

    const previousName = existing.name;
    const previousDescription = existing.description;
    const previousStatus = existing.status;

    const nextName = payload.name !== undefined ? cleanCategoryName(payload.name) : existing.name;
    if (!nextName || nextName.length < 2) {
      throw new CategoryError('Category name must be at least 2 characters.', 400, 'INVALID_NAME');
    }
    if (nextName.length > 120) {
      throw new CategoryError('Category name must be 120 characters or fewer.', 400, 'INVALID_NAME');
    }

    const nextNormalizedName = toNormalizedCategoryName(nextName);
    const duplicate = await CategoryModel.findOne({
      where: {
        normalizedName: nextNormalizedName,
        isDeleted: false,
        id: { [Op.ne]: categoryId },
      },
    });
    if (duplicate) {
      throw new CategoryError('A category with this name already exists.', 409, 'DUPLICATE_CATEGORY');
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
      categoryId: existing.id,
      categoryName: existing.name,
      action: 'updated',
      admin,
      details: `Category "${existing.name}" updated.`,
      metadata: {
        previous: { name: previousName, description: previousDescription, status: previousStatus },
        next: { name: existing.name, description: existing.description, status: existing.status },
      },
    });

    if (previousStatus !== existing.status) {
      await recordAudit({
        categoryId: existing.id,
        categoryName: existing.name,
        action: existing.status === 'active' ? 'enabled' : 'disabled',
        admin,
        details: `Category "${existing.name}" ${existing.status === 'active' ? 'enabled' : 'disabled'}.`,
        metadata: { previousStatus, nextStatus: existing.status },
      });
    }

    return serializeCategory(existing);
  }

  async function toggleCategoryStatus(categoryId, status, admin = null) {
    await ensureSeededCategories();

    const existing = await CategoryModel.findOne({
      where: { id: categoryId, isDeleted: false },
    });
    if (!existing) {
      throw new CategoryError('Category not found.', 404, 'NOT_FOUND');
    }

    if (status !== 'active' && status !== 'inactive') {
      throw new CategoryError('Status must be "active" or "inactive".', 400, 'INVALID_STATUS');
    }

    const previousStatus = existing.status;
    existing.status = status;
    await existing.save();

    await recordAudit({
      categoryId: existing.id,
      categoryName: existing.name,
      action: status === 'active' ? 'enabled' : 'disabled',
      admin,
      details: `Category "${existing.name}" ${status === 'active' ? 'enabled' : 'disabled'}.`,
      metadata: { previousStatus, nextStatus: status },
    });

    return serializeCategory(existing);
  }

  function doesCategoryValueMatch(storedValue, category) {
    if (!storedValue) return false;
    const raw = String(storedValue).trim();
    if (!raw) return false;
    const rawLower = raw.toLowerCase();
    const idLower = String(category.id).toLowerCase();
    const nameLower = String(category.name).toLowerCase();
    if (rawLower === idLower || rawLower === nameLower) return true;

    const storedKey = normalizeCategoryKey(raw);
    const idKey = normalizeCategoryKey(category.id);
    const nameKey = normalizeCategoryKey(category.name);
    return Boolean(storedKey && (storedKey === idKey || storedKey === nameKey));
  }

  async function findDependentRecordCounts(category) {
    const experts = await ExpertModel.findAll({
      attributes: ['id', 'category'],
      where: { category: { [Op.ne]: null } },
    });
    const matchedExpertIds = experts
      .filter((expert) => doesCategoryValueMatch(expert.category, category))
      .map((expert) => expert.id);

    const seekers = await SeekerModel.findAll({
      attributes: ['id', 'category'],
      where: { category: { [Op.ne]: null } },
    });
    const matchedSeekerIds = seekers
      .filter((seeker) => doesCategoryValueMatch(seeker.category, category))
      .map((seeker) => seeker.id);

    let bookingCount = 0;
    if (matchedExpertIds.length > 0 && BookingModel) {
      bookingCount = await BookingModel.count({
        where: { expertId: { [Op.in]: matchedExpertIds } },
      });
    }

    return {
      expertCount: matchedExpertIds.length,
      seekerCount: matchedSeekerIds.length,
      bookingCount,
    };
  }

  async function deleteCategory(categoryId, admin = null) {
    await ensureSeededCategories();

    const existing = await CategoryModel.findOne({
      where: { id: categoryId, isDeleted: false },
    });
    if (!existing) {
      throw new CategoryError('Category not found.', 404, 'NOT_FOUND');
    }

    const usage = await findDependentRecordCounts(existing);
    if (usage.expertCount > 0 || usage.seekerCount > 0 || usage.bookingCount > 0) {
      await recordAudit({
        categoryId: existing.id,
        categoryName: existing.name,
        action: 'delete_blocked',
        admin,
        details: `Deletion blocked for category "${existing.name}" due to dependent records.`,
        metadata: usage,
      });

      throw new CategoryError(
        'Cannot delete this category because it is associated with existing expert profiles, seekers, or bookings. Disable it instead to preserve historical records.',
        409,
        'CATEGORY_IN_USE',
        usage,
      );
    }

    existing.isDeleted = true;
    existing.deletedAt = new Date();
    existing.status = 'inactive';
    existing.normalizedName = `${existing.normalizedName}__deleted_${Date.now()}`;
    await existing.save();

    await recordAudit({
      categoryId: existing.id,
      categoryName: existing.name,
      action: 'deleted',
      admin,
      details: `Category "${existing.name}" soft-deleted.`,
      metadata: { deletedAt: existing.deletedAt },
    });

    return { deleted: true, id: existing.id };
  }

  async function listCategoryAuditLogs({ categoryId, limit = 50 } = {}) {
    if (!AuditLogModel) return [];
    const where = {};
    if (categoryId) {
      where.categoryId = categoryId;
    }
    const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
    return AuditLogModel.findAll({
      where,
      order: [['occurredAt', 'DESC']],
      limit: safeLimit,
    });
  }

  async function buildCategoryLookup() {
    await ensureSeededCategories();
    const rows = await CategoryModel.findAll({
      where: { isDeleted: false },
    });
    const byId = new Map();
    const byNormName = new Map();
    const byCanonicalKey = new Map();

    for (const row of rows) {
      const cat = serializeCategory(row);
      byId.set(cat.id.toLowerCase(), cat);
      byNormName.set(toNormalizedCategoryName(cat.name), cat);
      const idKey = normalizeCategoryKey(cat.id);
      if (idKey && !byCanonicalKey.has(idKey)) {
        byCanonicalKey.set(idKey, cat);
      }
    }

    function findCategory(value) {
      const raw = String(value ?? '').trim();
      if (!raw) return null;
      const lower = raw.toLowerCase();
      if (byId.has(lower)) return byId.get(lower);
      const norm = toNormalizedCategoryName(raw);
      if (byNormName.has(norm)) return byNormName.get(norm);
      const canonical = normalizeCategoryKey(raw);
      if (canonical && byCanonicalKey.has(canonical)) return byCanonicalKey.get(canonical);
      return null;
    }

    function resolveName(value) {
      const matched = findCategory(value);
      return matched ? matched.name : value;
    }

    function expandFilterValues(value) {
      const raw = String(value ?? '').trim();
      if (!raw) return [];
      const matched = findCategory(raw);
      if (!matched) return [raw];
      return [...new Set([raw, matched.id, matched.name].filter(Boolean))];
    }

    return { findCategory, resolveName, expandFilterValues };
  }

  async function validateAssignableCategory(value) {
    const raw = String(value ?? '').trim();
    if (!raw || raw.toLowerCase() === 'other-not-sure' || raw.toLowerCase().startsWith('custom-')) {
      return { valid: true, category: null };
    }
    await ensureSeededCategories();

    const lookup = await buildCategoryLookup();
    const matched = lookup.findCategory(raw);
    if (matched) {
      if (matched.status !== 'active') {
        throw new CategoryError(
          'Selected category is currently inactive and cannot be assigned.',
          400,
          'CATEGORY_INACTIVE',
        );
      }
      return { valid: true, category: matched };
    }

    const deletedMatch = await CategoryModel.findOne({
      where: {
        isDeleted: true,
        [Op.or]: [
          { id: raw },
          { id: raw.toLowerCase() },
        ],
      },
    });
    if (deletedMatch) {
      throw new CategoryError(
        'Selected category is no longer available.',
        400,
        'CATEGORY_DELETED',
      );
    }

    return { valid: true, category: null };
  }

  return {
    ensureSeededCategories,
    listCategories,
    listActiveCategories,
    createCategory,
    updateCategory,
    toggleCategoryStatus,
    deleteCategory,
    listCategoryAuditLogs,
    buildCategoryLookup,
    validateAssignableCategory,
  };
}

const defaultCategoryService = createCategoryService();
export default defaultCategoryService;
