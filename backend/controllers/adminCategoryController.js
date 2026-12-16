import defaultCategoryService, { CategoryError } from '../services/admin/categoryService.js';

function handleCategoryError(res, error, fallbackMessage) {
  if (error instanceof CategoryError) {
    return res.status(error.status).json({
      message: error.message,
      code: error.code,
      details: error.details,
    });
  }
  console.error(fallbackMessage, error);
  return res.status(500).json({ message: fallbackMessage, error: error.message });
}

export function createAdminCategoryController(service = defaultCategoryService) {
  return {
    listAdminCategories: async (req, res) => {
      try {
        const result = await service.listCategories({
          search: req.query.search,
          status: req.query.status,
          page: req.query.page,
          limit: req.query.limit,
        });
        return res.status(200).json(result);
      } catch (error) {
        return handleCategoryError(res, error, 'Server error retrieving categories');
      }
    },

    createAdminCategory: async (req, res) => {
      try {
        const category = await service.createCategory(req.body, req.admin);
        return res.status(201).json({ category });
      } catch (error) {
        return handleCategoryError(res, error, 'Server error creating category');
      }
    },

    updateAdminCategory: async (req, res) => {
      try {
        const category = await service.updateCategory(req.params.categoryId, req.body, req.admin);
        return res.status(200).json({ category });
      } catch (error) {
        return handleCategoryError(res, error, 'Server error updating category');
      }
    },

    toggleAdminCategoryStatus: async (req, res) => {
      try {
        const category = await service.toggleCategoryStatus(
          req.params.categoryId,
          req.body?.status,
          req.admin,
        );
        return res.status(200).json({ category });
      } catch (error) {
        return handleCategoryError(res, error, 'Server error updating category status');
      }
    },

    deleteAdminCategory: async (req, res) => {
      try {
        const result = await service.deleteCategory(req.params.categoryId, req.admin);
        return res.status(200).json(result);
      } catch (error) {
        return handleCategoryError(res, error, 'Server error deleting category');
      }
    },

    listCategoryAuditLogs: async (req, res) => {
      try {
        const logs = await service.listCategoryAuditLogs({
          categoryId: req.query.categoryId,
          limit: req.query.limit,
        });
        return res.status(200).json({ logs });
      } catch (error) {
        return handleCategoryError(res, error, 'Server error retrieving category audit logs');
      }
    },

    listPublicActiveCategories: async (req, res) => {
      try {
        const categories = await service.listActiveCategories();
        return res.status(200).json({ categories });
      } catch (error) {
        return handleCategoryError(res, error, 'Server error retrieving active categories');
      }
    },
  };
}

const controller = createAdminCategoryController();
export const {
  listAdminCategories,
  createAdminCategory,
  updateAdminCategory,
  toggleAdminCategoryStatus,
  deleteAdminCategory,
  listCategoryAuditLogs,
  listPublicActiveCategories,
} = controller;
