import defaultDiscountService, { DiscountError } from '../services/discount/discountService.js';

function handleDiscountError(res, error, fallbackMessage) {
  if (error instanceof DiscountError) {
    return res.status(error.status).json({
      message: error.message,
      code: error.code,
      ...(error.details ? { details: error.details } : {}),
    });
  }
  console.error(fallbackMessage, error);
  return res.status(500).json({ message: fallbackMessage });
}

export function createExpertDiscountController(discountService = defaultDiscountService) {
  return {
    listExpertDiscounts: async (req, res) => {
      try {
        const result = await discountService.listExpertDiscounts(req.user.id, {
          search: req.query.search,
          status: req.query.status,
          page: req.query.page,
          limit: req.query.limit,
        });
        return res.json(result);
      } catch (error) {
        return handleDiscountError(res, error, 'Unable to load your discounts.');
      }
    },

    createExpertDiscount: async (req, res) => {
      try {
        const discount = await discountService.createExpertDiscount(req.user, req.body);
        return res.status(201).json({
          message: 'Discount created successfully.',
          discount,
        });
      } catch (error) {
        return handleDiscountError(res, error, 'Unable to create discount.');
      }
    },

    updateExpertDiscount: async (req, res) => {
      try {
        const discount = await discountService.updateExpertDiscount(
          req.user,
          req.params.discountId,
          req.body,
        );
        return res.json({
          message: 'Discount updated successfully.',
          discount,
        });
      } catch (error) {
        return handleDiscountError(res, error, 'Unable to update discount.');
      }
    },

    toggleExpertDiscountStatus: async (req, res) => {
      try {
        const discount = await discountService.toggleExpertDiscountStatus(
          req.user,
          req.params.discountId,
          req.body?.status,
        );
        return res.json({
          message: `Discount ${discount.status === 'active' ? 'enabled' : 'disabled'} successfully.`,
          discount,
        });
      } catch (error) {
        return handleDiscountError(res, error, 'Unable to update discount status.');
      }
    },

    deleteExpertDiscount: async (req, res) => {
      try {
        const result = await discountService.deleteExpertDiscount(req.user, req.params.discountId);
        return res.json({
          message: 'Discount deleted successfully.',
          ...result,
        });
      } catch (error) {
        return handleDiscountError(res, error, 'Unable to delete discount.');
      }
    },
  };
}

const defaultController = createExpertDiscountController();

export const {
  listExpertDiscounts,
  createExpertDiscount,
  updateExpertDiscount,
  toggleExpertDiscountStatus,
  deleteExpertDiscount,
} = defaultController;
