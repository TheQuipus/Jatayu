import defaultCommissionService, { CommissionError } from '../services/admin/commissionService.js';

function handleCommissionError(res, error, fallbackMessage) {
  if (error instanceof CommissionError) {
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

export async function getAdminCommissionDefault(req, res) {
  try {
    const defaultCommission = await defaultCommissionService.getDefaultCommissionConfig();
    return res.status(200).json({ defaultCommission });
  } catch (error) {
    return handleCommissionError(res, error, 'Unable to load default commission.');
  }
}

export async function upsertAdminCommissionDefault(req, res) {
  try {
    const defaultCommission = await defaultCommissionService.upsertDefaultCommission({
      percentage: req.body?.percentage,
      actor: req.admin,
    });
    return res.status(200).json({
      defaultCommission,
      message: 'Default commission saved successfully.',
    });
  } catch (error) {
    return handleCommissionError(res, error, 'Unable to save default commission.');
  }
}

export async function listAdminExpertCommissions(req, res) {
  try {
    const result = await defaultCommissionService.listApprovedExpertsWithCommissions({
      search: req.query.search,
      commissionType: req.query.commissionType || 'all',
      status: req.query.status || 'all',
      page: req.query.page,
      limit: req.query.limit,
    });
    return res.status(200).json(result);
  } catch (error) {
    return handleCommissionError(res, error, 'Unable to load expert commissions.');
  }
}

export async function upsertAdminExpertCommission(req, res) {
  try {
    const commission = await defaultCommissionService.upsertIndividualCommission({
      expertId: req.params.expertId,
      percentage: req.body?.percentage,
      actor: req.admin,
    });
    return res.status(200).json({
      commission,
      message: 'Individual expert commission saved successfully.',
    });
  } catch (error) {
    return handleCommissionError(res, error, 'Unable to save individual expert commission.');
  }
}

export async function resetAdminExpertCommission(req, res) {
  try {
    const result = await defaultCommissionService.resetIndividualCommission({
      expertId: req.params.expertId,
      actor: req.admin,
    });
    return res.status(200).json({
      ...result,
      message: 'Individual commission reset to platform default.',
    });
  } catch (error) {
    return handleCommissionError(res, error, 'Unable to reset individual commission.');
  }
}

export async function listAdminCommissionAuditLogs(req, res) {
  try {
    const result = await defaultCommissionService.listCommissionAuditLogs({
      expertId: req.query.expertId || '',
      scope: req.query.scope || 'all',
      page: req.query.page,
      limit: req.query.limit,
    });
    return res.status(200).json(result);
  } catch (error) {
    return handleCommissionError(res, error, 'Unable to load commission audit logs.');
  }
}
