import { Op } from 'sequelize';
import { Availability, Credential, Expert, ExpertSampleAnswer } from '../models/index.js';
import { normalizeCategoryKey } from '../utils/expertCategory.js';
import defaultCategoryService from './admin/categoryService.js';
import defaultSessionTypeService from './admin/sessionTypeService.js';
import defaultDiscountService from './discount/discountService.js';

function parseJson(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== 'string') return value;

  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function asStringArray(value) {
  const parsed = parseJson(value, []);
  return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
}

function asObject(value) {
  const parsed = parseJson(value, {});
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') return {};
  const numericKeys = Object.keys(parsed).filter((key) => /^\d+$/.test(key));
  if (numericKeys.length === Object.keys(parsed).length && numericKeys.length > 0) {
    const reconstructed = numericKeys
      .sort((left, right) => Number(left) - Number(right))
      .map((key) => parsed[key])
      .join('');
    return asObject(reconstructed);
  }
  return parsed;
}

function uniqueStrings(values) {
  return [...new Set(values.filter((value) => typeof value === 'string' && value.trim()).map((value) => value.trim()))];
}

function publicExpertValues(expert) {
  const metadata = asObject(expert.onboardingMetadata);
  const skills = asStringArray(expert.skills);
  const focusAreas = asStringArray(expert.focusAreas);
  const languages = uniqueStrings([
    ...asStringArray(metadata.languages),
    ...asStringArray(metadata.selectedLanguages),
    ...asStringArray(metadata.spokenLanguages),
  ]);
  const formatPrices = asObject(expert.formatPrices);
  const validPrices = Object.values(formatPrices)
    .map(Number)
    .filter((price) => Number.isFinite(price) && price >= 0);
  const price = validPrices.length > 0 ? Math.min(...validPrices) : null;
  const replyTimeMinutesValue = Number(metadata.replyTimeMinutes ?? metadata.responseTimeMinutes);
  const replyTimeMinutes = Number.isFinite(replyTimeMinutesValue) && replyTimeMinutesValue >= 0
    ? replyTimeMinutesValue
    : null;
  const replyTime = typeof metadata.replyTime === 'string'
    ? metadata.replyTime
    : replyTimeMinutes === null ? null : `${replyTimeMinutes} min`;
  return { metadata, skills, focusAreas, languages, formatPrices, price, replyTime, replyTimeMinutes };
}

function serializeCredential(credential) {
  return {
    id: credential.id,
    type: credential.type,
    title: credential.title,
    institution: credential.institution,
    startYear: credential.startYear,
    endYear: credential.endYear,
    description: credential.description,
  };
}

function serializeAvailability(availability) {
  return {
    id: availability.id,
    days: asStringArray(availability.days),
    fromTime: availability.fromTime,
    toTime: availability.toTime,
  };
}

function serializePublicSampleAnswers(items = []) {
  if (!Array.isArray(items)) return [];
  return [...items]
    .filter((item) => item && item.isPublished === true)
    .map((item) => ({
      id: item.id,
      question: String(item.question || '').trim(),
      answer: String(item.answer || '').trim(),
      publishedAtMs: item.publishedAt ? new Date(item.publishedAt).getTime() : Number.MAX_SAFE_INTEGER,
      sortOrder: Number.isFinite(Number(item.sortOrder)) ? Number(item.sortOrder) : 0,
      createdAtMs: item.createdAt ? new Date(item.createdAt).getTime() : 0,
    }))
    .filter((item) => item.question.length > 0 && item.answer.length > 0)
    .sort((a, b) => (
      a.publishedAtMs - b.publishedAtMs
      || a.sortOrder - b.sortOrder
      || a.createdAtMs - b.createdAtMs
    ))
    .slice(0, 5)
    .map(({ id, question, answer }) => ({ id, question, answer }));
}

export function serializePublicExpert(
  expert,
  {
    includeCredentials = true,
    includeSampleAnswers = false,
    categoryLookup = null,
    sessionTypeLookup = null,
    discountInfo = null,
  } = {},
) {
  const values = publicExpertValues(expert);
  const matchedCategory = categoryLookup && expert.category
    ? categoryLookup.findCategory(expert.category)
    : null;
  const resolvedCategory = matchedCategory ? matchedCategory.name : expert.category;
  const serviceDiscounts = discountInfo?.serviceDiscounts || {};
  const activeDiscount = discountInfo?.activeDiscount || null;
  let discountedPrice = null;
  if (values.price !== null && activeDiscount) {
    const discountedCandidates = Object.values(serviceDiscounts)
      .map((s) => s?.discountedPerMinutePrice)
      .filter((p) => typeof p === 'number' && Number.isFinite(p));
    if (discountedCandidates.length > 0) {
      discountedPrice = Math.min(...discountedCandidates);
    }
  }
  return {
    id: expert.id,
    fullName: expert.fullName,
    professionalTitle: expert.professionalTitle,
    tagLine: expert.tagLine,
    bio: expert.bio,
    profilePhotoSrc: expert.profilePhotoSrc,
    categoryId: matchedCategory ? matchedCategory.id : undefined,
    category: resolvedCategory,
    skills: values.skills,
    focusAreas: values.focusAreas,
    topics: uniqueStrings([...values.skills, ...values.focusAreas]),
    languages: values.languages,
    experienceLevel: expert.experienceLevel,
    targetAudience: parseJson(expert.targetAudience, expert.targetAudience),
    timezone: expert.timezone,
    selectedFormats: asStringArray(expert.selectedFormats),
    activeFormats: (() => {
      const raw = asStringArray(expert.selectedFormats);
      if (!sessionTypeLookup) return raw;
      return uniqueStrings(
        raw
          .filter((fmt) => sessionTypeLookup.isBookable(fmt))
          .map((fmt) => sessionTypeLookup.findSessionType(fmt)?.id || fmt),
      );
    })(),
    sessionTypeLabels: sessionTypeLookup
      ? Object.fromEntries(sessionTypeLookup.active.map((st) => [st.id, st.name]))
      : undefined,
    selectedLengths: asStringArray(expert.selectedLengths),
    formatPrices: values.formatPrices,
    price: values.price,
    discountedPrice,
    activeDiscount,
    serviceDiscounts,
    replyTime: values.replyTime,
    replyTimeMinutes: values.replyTimeMinutes,
    rating: expert.rating ?? null,
    credentials: includeCredentials
      ? (expert.credentials || []).map(serializeCredential)
      : undefined,
    availabilities: (expert.availabilities || []).map(serializeAvailability),
    sampleAnswers: includeSampleAnswers
      ? serializePublicSampleAnswers(expert.sampleAnswers || [])
      : undefined,
  };
}

function queryValues(value) {
  const source = Array.isArray(value) ? value : value === undefined ? [] : [value];
  return uniqueStrings(source.flatMap((item) => String(item).split(',')));
}

function normalized(value) {
  return String(value || '').trim().toLowerCase();
}

function matchesAny(selected, available) {
  if (selected.length === 0) return true;
  const normalizedAvailable = available.map(normalized);
  return selected.some((value) => normalizedAvailable.includes(normalized(value)));
}

function matchesCategoryFilter(selectedCategories, expert) {
  if (selectedCategories.length === 0) return true;
  const expertCategoryKey = normalizeCategoryKey(expert.category);
  const expertRawFields = [expert.category, ...expert.topics].map(normalized).filter(Boolean);

  return selectedCategories.some((selected) => {
    const selectedRaw = normalized(selected);
    if (selectedRaw && expertRawFields.includes(selectedRaw)) return true;
    const selectedKey = normalizeCategoryKey(selected);
    return Boolean(selectedKey && expertCategoryKey && selectedKey === expertCategoryKey);
  });
}

export function matchesNonSearchFilters(expert, filters) {
  if (!matchesCategoryFilter(filters.categories, expert)) return false;
  if (filters.sessionTypes && filters.sessionTypes.length > 0) {
    const expertFormats = (expert.activeFormats || expert.selectedFormats || []).map(normalized);
    if (!filters.sessionTypes.some((st) => expertFormats.includes(normalized(st)))) return false;
  }
  if (!matchesAny(filters.languages, expert.languages)) return false;
  if (filters.ratings.length > 0 && !filters.ratings.some((minimumRating) => expert.rating >= minimumRating)) return false;
  if (filters.minPrice !== null && (expert.price === null || expert.price < filters.minPrice)) return false;
  if (filters.maxPrice !== null && (expert.price === null || expert.price > filters.maxPrice)) return false;
  if (filters.availability.length > 0 && (
    expert.replyTimeMinutes === null
    || !filters.availability.some((maximum) => expert.replyTimeMinutes <= maximum)
  )) return false;
  return true;
}

function searchTerms(value) {
  return new Set(normalized(value).replace(/[^a-z0-9]+/g, ' ').split(/\s+/).filter((term) => term.length > 1));
}

function fallbackScore(expert, queryTerms, search) {
  const fields = [
    { values: [expert.category], weight: 8 },
    { values: [...expert.skills, ...expert.topics, ...expert.focusAreas], weight: 7 },
    { values: [expert.professionalTitle], weight: 6 },
    { values: [expert.tagLine], weight: 5 },
    { values: expert.languages, weight: 5 },
    { values: [expert.fullName], weight: 4 },
    { values: [expert.targetAudience, expert.experienceLevel], weight: 3 },
    { values: [expert.bio], weight: 2 },
  ];
  const matchedTerms = new Map();

  for (const field of fields) {
    const fieldTerms = searchTerms(field.values.filter(Boolean).join(' '));
    for (const term of queryTerms) {
      if (fieldTerms.has(term)) {
        matchedTerms.set(term, Math.max(matchedTerms.get(term) || 0, field.weight));
      }
    }
  }

  const exactCategoryMatch = normalized(expert.category) === normalized(search);
  return [...matchedTerms.values()].reduce((total, weight) => total + weight, 0)
    + (exactCategoryMatch ? 20 : 0);
}

function findFallbackSuggestions(experts, filters) {
  const queryTerms = searchTerms(filters.search);
  if (queryTerms.size === 0) return [];

  const seenIds = new Set();
  return experts
    .filter((expert) => matchesNonSearchFilters(expert, filters))
    .map((expert, index) => ({
      expert,
      index,
      score: fallbackScore(expert, queryTerms, filters.search),
    }))
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .filter(({ expert }) => {
      const id = String(expert.id);
      if (seenIds.has(id)) return false;
      seenIds.add(id);
      return true;
    })
    .slice(0, filters.limit)
    .map(({ expert }) => expert);
}

export function parsePublicExpertListQuery(query) {
  const page = query.page === undefined ? 1 : Number.parseInt(query.page, 10);
  const limit = query.limit === undefined ? 12 : Number.parseInt(query.limit, 10);
  const minPrice = query.minPrice === undefined ? null : Number(query.minPrice);
  const maxPrice = query.maxPrice === undefined ? null : Number(query.maxPrice);
  const search = String(query.search || '').trim();
  const categories = queryValues(query.category);
  const sessionTypes = queryValues(query.sessionType);
  const languages = queryValues(query.language);
  const availability = queryValues(query.availability).map(Number);
  const ratings = queryValues(query.ratings)
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value >= 1 && value <= 5);
  const allowedSorts = new Set(['popularity', 'price-asc', 'price-desc', 'alphabetical', 'newest']);
  const sort = String(query.sort || 'popularity');
  const errors = [];
  if (!Number.isInteger(page) || page < 1) errors.push('page must be a positive integer');
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) errors.push('limit must be between 1 and 100');
  if (search.length > 100) errors.push('search must not exceed 100 characters');
  if (minPrice !== null && (!Number.isFinite(minPrice) || minPrice < 0)) errors.push('minPrice must be a non-negative number');
  if (maxPrice !== null && (!Number.isFinite(maxPrice) || maxPrice < 0)) errors.push('maxPrice must be a non-negative number');
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) errors.push('minPrice must not exceed maxPrice');
  if (availability.some((value) => ![15, 30, 120].includes(value))) {
    errors.push('availability values must be 15, 30, or 120');
  }
  if (query.ratings !== undefined && ratings.length === 0) {
    errors.push('ratings values must be between 1 and 5');
  }
  if (!allowedSorts.has(sort)) errors.push('sort is invalid');
  return { page, limit, minPrice, maxPrice, search, categories, sessionTypes, languages, availability, ratings, sort, errors };
}

export async function findPublicExperts(filters) {
  const [expertsRaw, categoryLookup, sessionTypeLookup] = await Promise.all([
    Expert.findAll({
      where: { status: 'approved' },
      include: [{ model: Availability, as: 'availabilities', required: false }],
    }),
    defaultCategoryService.buildCategoryLookup().catch(() => null),
    defaultSessionTypeService.buildSessionTypeLookup().catch(() => null),
  ]);
  // Sort in memory to avoid MySQL ER_OUT_OF_SORTMEMORY when Expert rows contain large TEXT/JSON fields.
  const experts = [...expertsRaw].sort(
    (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime(),
  );
  const discountMap = await defaultDiscountService.getPublicDiscountsForExperts(experts, categoryLookup).catch(() => new Map());
  const all = experts.map((expert) => serializePublicExpert(expert, {
    includeCredentials: false,
    categoryLookup,
    sessionTypeLookup,
    discountInfo: discountMap.get(expert.id) || null,
  }));
  const activeSessionFilterValues = sessionTypeLookup && filters.sessionTypes?.length > 0
    ? uniqueStrings(
        filters.sessionTypes
          .filter((st) => sessionTypeLookup.isBookable(st))
          .flatMap((st) => sessionTypeLookup.expandFilterValues(st)),
      )
    : (filters.sessionTypes || []);
  const effectiveFilters = {
    ...filters,
    categories: categoryLookup && filters.categories.length > 0
      ? uniqueStrings(filters.categories.flatMap((cat) => categoryLookup.expandFilterValues(cat)))
      : filters.categories,
    sessionTypes: activeSessionFilterValues,
  };
  const search = normalized(effectiveFilters.search);
  const filtered = all.filter((expert) => {
    if (search) {
      const searchable = [
        expert.fullName, expert.professionalTitle, expert.tagLine, expert.bio,
        expert.category, ...expert.topics, ...expert.languages,
      ].map(normalized).join(' ');
      if (!searchable.includes(search)) return false;
    }
    return matchesNonSearchFilters(expert, effectiveFilters);
  });

  filtered.sort((left, right) => {
    if (filters.sort === 'price-asc') return (left.price ?? Infinity) - (right.price ?? Infinity);
    if (filters.sort === 'price-desc') return (right.price ?? -1) - (left.price ?? -1);
    if (filters.sort === 'alphabetical') return left.fullName.localeCompare(right.fullName);
    if (filters.sort === 'newest') return 0;
    return 0;
  });

  const total = filtered.length;
  const offset = (filters.page - 1) * filters.limit;
  const response = {
    experts: filtered.slice(offset, offset + filters.limit),
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.ceil(total / filters.limit),
      hasNextPage: offset + filters.limit < total,
      hasPreviousPage: filters.page > 1,
    },
    filters: {
      categories: uniqueStrings(all.flatMap((expert) => [expert.category, ...expert.topics])),
      languages: uniqueStrings(all.flatMap((expert) => expert.languages)).sort(),
      price: (() => {
        const prices = all.map((expert) => expert.price).filter((price) => price !== null);
        return { min: prices.length > 0 ? Math.min(...prices) : null, max: prices.length > 0 ? Math.max(...prices) : null };
      })(),
      availability: [
        { value: 15, label: 'Under 15 min' },
        { value: 30, label: 'Under 30 min' },
        { value: 120, label: 'Under 2 hours' },
      ],
    },
  };

  if (search && filtered.length === 0 && effectiveFilters.page === 1) {
    response.suggestions = findFallbackSuggestions(all, effectiveFilters);
  }

  return response;
}

function slugifyExpertName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export async function findPublicExpertById(expertId) {
  const identifier = String(expertId || '').trim();
  if (!identifier) return null;

  const publicWhere = {
    status: { [Op.in]: ['approved', 'active'] },
    isBlacklisted: false,
  };
  const detailInclude = [
    { model: Credential, as: 'credentials', required: false },
    { model: Availability, as: 'availabilities', required: false },
    {
      model: ExpertSampleAnswer,
      as: 'sampleAnswers',
      where: { isPublished: true },
      required: false,
    },
  ];

  const direct = await Expert.findOne({
    where: {
      id: identifier,
      ...publicWhere,
    },
    include: detailInclude,
  }).catch(() => null);
  if (direct) return direct;

  const targetSlug = slugifyExpertName(identifier);
  if (!targetSlug) return null;

  const candidates = await Expert.findAll({
    attributes: ['id', 'fullName', 'approvedAt', 'updatedAt'],
    where: publicWhere,
    order: [['approvedAt', 'DESC'], ['updatedAt', 'DESC']],
  });

  const match = candidates.find((candidate) => slugifyExpertName(candidate.fullName) === targetSlug);
  if (!match) return null;

  return Expert.findOne({
    where: {
      id: match.id,
      ...publicWhere,
    },
    include: detailInclude,
  });
}
