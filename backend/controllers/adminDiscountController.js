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

export function createAdminDiscountController(discountService = defaultDiscountService) {
  return {
    listAdminDiscounts: async (req, res) => {
      try {
        const result = await discountService.listAdminDiscounts({
          search: req.query.search,
          type: req.query.type,
          scope: req.query.scope,
          status: req.query.status,
          createdByRole: req.query.createdByRole,
          validity: req.query.validity,
          page: req.query.page,
          limit: req.query.limit,
        });
        return res.json(result);
      } catch (error) {
        return handleDiscountError(res, error, 'Unable to load discounts.');
      }
    },

    getAdminDiscountFormOptions: async (req, res) => {
      try {
        const options = await discountService.getAdminFormOptions();
        return res.json(options);
      } catch (error) {
        return handleDiscountError(res, error, 'Unable to load discount form options.');
      }
    },

    getAdminDiscountById: async (req, res) => {
      try {
        const result = await discountService.getAdminDiscountById(req.params.discountId);
        return res.json(result);
      } catch (error) {
        return handleDiscountError(res, error, 'Unable to load discount details.');
      }
    },

    createAdminDiscount: async (req, res) => {
      try {
        const discount = await discountService.createAdminDiscount(req.body, req.admin);
        return res.status(201).json({
          message: 'Discount created successfully.',
          discount,
        });
      } catch (error) {
        return handleDiscountError(res, error, 'Unable to create discount.');
      }
    },

    updateAdminDiscount: async (req, res) => {
      try {
        const discount = await discountService.updateAdminDiscount(
          req.params.discountId,
          req.body,
          req.admin,
        );
        return res.json({
          message: 'Discount updated successfully.',
          discount,
        });
      } catch (error) {
        return handleDiscountError(res, error, 'Unable to update discount.');
      }
    },

    toggleAdminDiscountStatus: async (req, res) => {
      try {
        const discount = await discountService.toggleAdminDiscountStatus(
          req.params.discountId,
          req.body?.status,
          req.admin,
        );
        return res.json({
          message: `Discount ${discount.status === 'active' ? 'enabled' : 'disabled'} successfully.`,
          discount,
        });
      } catch (error) {
        return handleDiscountError(res, error, 'Unable to update discount status.');
      }
    },

    deleteAdminDiscount: async (req, res) => {
      try {
        const result = await discountService.deleteAdminDiscount(req.params.discountId, req.admin);
        return res.json({
          message: 'Discount deleted successfully.',
          ...result,
        });
      } catch (error) {
        return handleDiscountError(res, error, 'Unable to delete discount.');
      }
    },

    listDiscountAuditLogs: async (req, res) => {
      try {
        const result = await discountService.listDiscountAuditLogs({
          discountId: req.query.discountId,
          page: req.query.page,
          limit: req.query.limit,
        });
        return res.json(result);
      } catch (error) {
        return handleDiscountError(res, error, 'Unable to load discount audit logs.');
      }
    },
  };
}

const defaultController = createAdminDiscountController();

export const {
  listAdminDiscounts,
  getAdminDiscountFormOptions,
  getAdminDiscountById,
  createAdminDiscount,
  updateAdminDiscount,
  toggleAdminDiscountStatus,
  deleteAdminDiscount,
  listDiscountAuditLogs,
} = defaultController;
