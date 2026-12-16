import defaultTaxService, { TaxError } from '../services/admin/taxService.js';

function handleTaxError(res, error, fallbackMessage) {
  if (error instanceof TaxError) {
    return res.status(error.status).json({
      message: error.message,
      code: error.code,
      details: error.details,
    });
  }
  return res.status(500).json({
    message: fallbackMessage,
    error: error.message,
  });
}

export async function listAdminTaxes(req, res) {
  try {
    const result = await defaultTaxService.listTaxes({
      search: req.query.search,
      status: req.query.status || 'all',
      categoryId: req.query.categoryId || 'all',
      page: req.query.page,
      limit: req.query.limit,
    });
    return res.status(200).json(result);
  } catch (error) {
    return handleTaxError(res, error, 'Unable to load tax configurations.');
  }
}

export async function listAdminTaxCategories(req, res) {
  try {
    const categories = await defaultTaxService.listAvailableCategories();
    return res.status(200).json({ categories });
  } catch (error) {
    return handleTaxError(res, error, 'Unable to load available session type categories.');
  }
}

export async function createAdminTax(req, res) {
  try {
    const tax = await defaultTaxService.createTax({
      name: req.body?.name,
      percentage: req.body?.percentage,
      applicableSessionTypeIds: req.body?.applicableSessionTypeIds,
      status: req.body?.status,
      actor: req.admin,
    });
    return res.status(201).json({
      tax,
      message: 'Tax configuration created successfully.',
    });
  } catch (error) {
    return handleTaxError(res, error, 'Unable to create tax configuration.');
  }
}

export async function updateAdminTax(req, res) {
  try {
    const tax = await defaultTaxService.updateTax({
      id: req.params.id,
      name: req.body?.name,
      percentage: req.body?.percentage,
      applicableSessionTypeIds: req.body?.applicableSessionTypeIds,
      actor: req.admin,
    });
    return res.status(200).json({
      tax,
      message: 'Tax configuration updated successfully.',
    });
  } catch (error) {
    return handleTaxError(res, error, 'Unable to update tax configuration.');
  }
}

export async function toggleAdminTaxStatus(req, res) {
  try {
    const tax = await defaultTaxService.toggleTaxStatus({
      id: req.params.id,
      status: req.body?.status,
      actor: req.admin,
    });
    return res.status(200).json({
      tax,
      message: `Tax ${tax.status === 'active' ? 'enabled' : 'disabled'} successfully.`,
    });
  } catch (error) {
    return handleTaxError(res, error, 'Unable to update tax status.');
  }
}

export async function deleteAdminTax(req, res) {
  try {
    const result = await defaultTaxService.deleteTax({
      id: req.params.id,
      actor: req.admin,
    });
    return res.status(200).json({
      ...result,
      message: 'Tax configuration deleted successfully.',
    });
  } catch (error) {
    return handleTaxError(res, error, 'Unable to delete tax configuration.');
  }
}

export async function listAdminTaxAuditLogs(req, res) {
  try {
    const result = await defaultTaxService.listTaxAuditLogs({
      taxConfigId: req.query.taxConfigId || '',
      page: req.query.page,
      limit: req.query.limit,
    });
    return res.status(200).json(result);
  } catch (error) {
    return handleTaxError(res, error, 'Unable to load tax audit logs.');
  }
}
