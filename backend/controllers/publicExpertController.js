import {
  findPublicExpertById,
  findPublicExperts,
  parsePublicExpertListQuery,
  serializePublicExpert,
} from '../services/publicExpertService.js';
import defaultCategoryService from '../services/admin/categoryService.js';
import defaultSessionTypeService from '../services/admin/sessionTypeService.js';
import defaultDiscountService, { DiscountError } from '../services/discount/discountService.js';
import { previewBookingDiscount } from '../services/seeker/bookingService.js';

export const getPublicExperts = async (req, res) => {
  const filters = parsePublicExpertListQuery(req.query);
  if (filters.errors.length > 0) {
    return res.status(422).json({ message: 'Invalid expert filters', errors: filters.errors });
  }
  try {
    return res.status(200).json(await findPublicExperts(filters));
  } catch (error) {
    console.error('Get Public Experts Error:', error);
    return res.status(500).json({ message: 'Server error retrieving experts' });
  }
};

export const getPublicExpert = async (req, res) => {
  try {
    const expert = await findPublicExpertById(req.params.expertId);

    if (!expert) {
      return res.status(404).json({ message: 'Expert not found' });
    }

    const [categoryLookup, sessionTypeLookup] = await Promise.all([
      defaultCategoryService.buildCategoryLookup().catch(() => null),
      defaultSessionTypeService.buildSessionTypeLookup().catch(() => null),
    ]);
    const discountMap = await defaultDiscountService.getPublicDiscountsForExperts([expert], categoryLookup).catch(() => new Map());
    return res.status(200).json({
      expert: serializePublicExpert(expert, {
        includeCredentials: true,
        includeSampleAnswers: true,
        categoryLookup,
        sessionTypeLookup,
        discountInfo: discountMap.get(expert.id) || null,
      }),
    });
  } catch (error) {
    console.error('Get Public Expert Error:', error);
    return res.status(500).json({
      message: 'Server error retrieving expert details',
      error: error.message,
    });
  }
};

export const previewPublicExpertDiscount = async (req, res) => {
  try {
    const preview = await previewBookingDiscount(null, {
      ...req.body,
      expertId: req.params.expertId,
    });
    return res.status(200).json({ preview });
  } catch (error) {
    if (error instanceof DiscountError) {
      return res.status(error.status).json({ message: error.message, code: error.code });
    }
    if (error.message === 'EXPERT_NOT_FOUND') {
      return res.status(404).json({ message: 'Approved expert not found' });
    }
    if (error.message === 'INVALID_CONSULTATION_TYPE' || error.message === 'INVALID_BOOKING_DURATION' || error.message === 'FORMAT_NOT_OFFERED') {
      return res.status(422).json({ message: error.message });
    }
    console.error('Public Discount Preview Error:', error);
    return res.status(500).json({ message: 'Unable to preview discount' });
  }
};
