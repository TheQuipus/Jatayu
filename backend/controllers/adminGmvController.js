import {
  exportGmvTransactions,
  getBookingFinancialDetails,
  getGmvBreakdown,
  getGmvOverview,
  getGmvSummary,
  listGmvTransactions,
} from '../services/financial/gmvReportingService.js';
import {
  listFinancialAuditLogs,
  listReconciliationExceptions,
  resolveReconciliationException,
  runFinancialReconciliation,
} from '../services/financial/reconciliationService.js';
import { calculateBookingFinancials } from '../services/financial/financialCalculationEngine.js';
import { BookingRefund } from '../models/index.js';

function extractFilters(query = {}) {
  return {
    startDate: query.startDate || undefined,
    endDate: query.endDate || undefined,
    bookingId: query.bookingId || undefined,
    expertId: query.expertId || undefined,
    categoryId: query.categoryId || undefined,
    sessionTypeId: query.sessionTypeId || undefined,
    paymentModel: query.paymentModel || undefined,
    paymentStatus: query.paymentStatus || undefined,
    refundStatus: query.refundStatus || undefined,
    payoutStatus: query.payoutStatus || undefined,
    search: query.search || undefined,
    sortBy: query.sortBy || undefined,
    sortOrder: query.sortOrder || undefined,
    page: query.page || 1,
    limit: query.limit || 20,
  };
}

export async function getAdminGmvOverview(req, res) {
  try {
    const overview = await getGmvOverview({
      startDate: req.query.startDate || undefined,
      endDate: req.query.endDate || undefined,
    });
    return res.status(200).json({ overview });
  } catch (error) {
    console.error('Admin GMV overview error:', error);
    return res.status(500).json({ message: 'Unable to fetch finance overview.' });
  }
}

export async function getAdminGmvSummary(req, res) {
  try {
    const summary = await getGmvSummary(extractFilters(req.query));
    return res.status(200).json({ summary });
  } catch (error) {
    console.error('Admin GMV summary error:', error);
    return res.status(500).json({ message: 'Unable to fetch GMV summary.' });
  }
}

export async function listAdminGmvTransactions(req, res) {
  try {
    const result = await listGmvTransactions(extractFilters(req.query));
    return res.status(200).json(result);
  } catch (error) {
    console.error('Admin GMV transactions error:', error);
    return res.status(500).json({ message: 'Unable to fetch GMV transactions.' });
  }
}

export async function getAdminGmvBreakdown(req, res) {
  try {
    const breakdown = await getGmvBreakdown(extractFilters(req.query));
    return res.status(200).json({ breakdown });
  } catch (error) {
    console.error('Admin GMV breakdown error:', error);
    return res.status(500).json({ message: 'Unable to fetch GMV breakdown.' });
  }
}

export async function exportAdminGmvTransactions(req, res) {
  try {
    const format = String(req.query.format || 'csv').trim().toLowerCase();
    const exported = await exportGmvTransactions(extractFilters(req.query), format);
    const dateStamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', exported.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="quipus-gmv-report-${dateStamp}.${exported.extension}"`,
    );
    return res.status(200).send(exported.body);
  } catch (error) {
    console.error('Admin GMV export error:', error);
    return res.status(500).json({ message: 'Unable to export GMV report.' });
  }
}

export async function listAdminRefunds(req, res) {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const where = {};
    if (req.query.status && req.query.status !== 'all') where.status = String(req.query.status);
    if (req.query.bookingId) where.bookingId = String(req.query.bookingId).trim();

    const { count, rows } = await BookingRefund.findAndCountAll({
      where,
      order: [['createdAt', 'DESC']],
      limit,
      offset: (page - 1) * limit,
    });

    return res.status(200).json({
      refunds: rows,
      total: count,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(count / limit)),
    });
  } catch (error) {
    console.error('Admin refunds list error:', error);
    return res.status(500).json({ message: 'Unable to fetch refund records.' });
  }
}

export async function getAdminFinancialAuditLogs(req, res) {
  try {
    const result = await listFinancialAuditLogs({
      bookingId: req.query.bookingId || null,
      entityType: req.query.entityType || 'all',
      page: req.query.page || 1,
      limit: req.query.limit || 25,
    });
    return res.status(200).json(result);
  } catch (error) {
    console.error('Admin financial audit logs error:', error);
    return res.status(500).json({ message: 'Unable to fetch financial audit logs.' });
  }
}

export async function getAdminReconciliationExceptions(req, res) {
  try {
    const result = await listReconciliationExceptions({
      status: req.query.status || 'open',
      severity: req.query.severity || 'all',
      page: req.query.page || 1,
      limit: req.query.limit || 20,
    });
    return res.status(200).json(result);
  } catch (error) {
    console.error('Admin reconciliation list error:', error);
    return res.status(500).json({ message: 'Unable to fetch reconciliation exceptions.' });
  }
}

export async function triggerAdminReconciliation(req, res) {
  try {
    const summary = await runFinancialReconciliation();
    return res.status(200).json({ summary });
  } catch (error) {
    console.error('Admin reconciliation run error:', error);
    return res.status(500).json({ message: 'Unable to run financial reconciliation.' });
  }
}

export async function updateAdminReconciliationException(req, res) {
  try {
    const updated = await resolveReconciliationException(req.params.exceptionId, {
      status: req.body?.status,
      resolutionNotes: req.body?.resolutionNotes,
      adminId: req.admin?.id || req.user?.id || null,
    });
    return res.status(200).json({ exception: updated });
  } catch (error) {
    const status = error.statusCode || 500;
    return res.status(status).json({ message: error.message || 'Unable to update reconciliation exception.' });
  }
}

export async function calculatePaymentFinancials(req, res) {
  try {
    const breakdown = calculateBookingFinancials(req.body || {});
    return res.status(200).json({ breakdown });
  } catch (error) {
    const status = error.statusCode || 400;
    return res.status(status).json({ message: error.message, code: error.code });
  }
}

export async function getPaymentBookingFinancials(req, res) {
  try {
    const details = await getBookingFinancialDetails(req.params.bookingId);
    if (!details) {
      return res.status(404).json({ message: 'Booking financial details not found.' });
    }
    return res.status(200).json(details);
  } catch (error) {
    console.error('Get booking financials error:', error);
    return res.status(500).json({ message: 'Unable to fetch booking financial details.' });
  }
}
