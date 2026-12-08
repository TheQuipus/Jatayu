import {
  holdAdminPayout,
  listAdminPayouts,
  PayoutServiceError,
  processAdminPayout,
  releaseAdminPayout,
  syncQueuedPayouts,
} from '../services/payoutService.js';
import { invalidateAdminDashboardCache } from '../services/admin/adminDashboardService.js';

function handlePayoutError(res, error, fallbackMessage) {
  if (error instanceof PayoutServiceError) {
    return res.status(error.statusCode).json({ code: error.code, message: error.message });
  }
  console.error('Payout Error:', error);
  return res.status(500).json({ message: fallbackMessage });
}

export async function listPayouts(req, res) {
  try {
    const result = await listAdminPayouts({
      status: req.query.status,
      expertId: req.query.expertId,
      page: req.query.page,
      limit: req.query.limit,
    });
    return res.status(200).json(result);
  } catch (error) {
    return handlePayoutError(res, error, 'Unable to list payouts.');
  }
}

export async function syncPayouts(req, res) {
  try {
    const result = await syncQueuedPayouts({ expertId: req.body?.expertId || null });
    invalidateAdminDashboardCache();
    return res.status(200).json(result);
  } catch (error) {
    return handlePayoutError(res, error, 'Unable to sync queued payouts.');
  }
}

export async function holdPayout(req, res) {
  try {
    const payout = await holdAdminPayout({
      payoutId: req.params.payoutId,
      adminId: req.admin.id,
      reason: req.body?.reason,
      notes: req.body?.notes,
    });
    invalidateAdminDashboardCache();
    return res.status(200).json({ payout });
  } catch (error) {
    return handlePayoutError(res, error, 'Unable to hold payout.');
  }
}

export async function releasePayout(req, res) {
  try {
    const payout = await releaseAdminPayout({
      payoutId: req.params.payoutId,
      adminId: req.admin.id,
    });
    invalidateAdminDashboardCache();
    return res.status(200).json({ payout });
  } catch (error) {
    return handlePayoutError(res, error, 'Unable to release payout.');
  }
}

export async function processPayout(req, res) {
  try {
    const payout = await processAdminPayout({
      payoutId: req.params.payoutId,
      adminId: req.admin.id,
      action: req.body?.action,
      transferReference: req.body?.transferReference,
      notes: req.body?.notes,
    });
    invalidateAdminDashboardCache();
    return res.status(200).json({ payout });
  } catch (error) {
    return handlePayoutError(res, error, 'Unable to process payout.');
  }
}

