import { Op } from 'sequelize';
import {
  Booking,
  BookingFinancialSnapshot,
  BookingPayment,
  BookingPaymentStage,
  BookingRefund,
  Expert,
  ExpertPayout,
  FinancialAuditLog,
  Seeker,
} from '../../models/index.js';

function sanitizeCsvCell(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  // Prevent spreadsheet formula injection (CSV/Excel injection)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeExcelText(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

function paiseToRupees(paise) {
  return Number((Number(paise || 0) / 100).toFixed(2));
}

function buildDateWhere(startDate, endDate) {
  if (!startDate && !endDate) return null;
  const range = {};
  if (startDate) {
    const s = new Date(startDate);
    if (!Number.isNaN(s.getTime())) range[Op.gte] = s;
  }
  if (endDate) {
    const e = new Date(endDate);
    if (!Number.isNaN(e.getTime())) {
      // Include full end day if date-only string passed
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(endDate).trim())) {
        e.setUTCHours(23, 59, 59, 999);
      }
      range[Op.lte] = e;
    }
  }
  return Object.keys(range).length > 0 ? range : null;
}

async function fetchFilteredFinancialRecords(filters = {}) {
  const {
    startDate,
    endDate,
    bookingId,
    expertId,
    categoryId,
    sessionTypeId,
    paymentModel,
    paymentStatus,
    refundStatus,
    payoutStatus,
    search,
  } = filters;

  const where = {};
  const dateRange = buildDateWhere(startDate, endDate);
  if (dateRange) {
    where.finalizedAt = dateRange;
  }
  if (bookingId) where.bookingId = String(bookingId).trim();
  if (expertId && expertId !== 'all') where.expertId = String(expertId).trim();
  if (categoryId && categoryId !== 'all') where.categoryId = String(categoryId).trim();
  if (sessionTypeId && sessionTypeId !== 'all') where.sessionTypeId = String(sessionTypeId).trim();
  if (paymentModel && paymentModel !== 'all') where.paymentModel = String(paymentModel).trim();

  const snapshots = await BookingFinancialSnapshot.findAll({
    where,
    order: [['finalizedAt', 'DESC']],
  });

  if (snapshots.length === 0) return [];

  const bookingIds = snapshots.map((s) => s.bookingId);
  const seekerIds = [...new Set(snapshots.map((s) => s.seekerId))];
  const expertIds = [...new Set(snapshots.map((s) => s.expertId))];

  const [bookings, seekers, experts, payouts, refunds] = await Promise.all([
    Booking.findAll({
      where: { id: { [Op.in]: bookingIds } },
      attributes: ['id', 'status', 'paymentStatus', 'scheduledStartAt', 'confirmedAt', 'createdAt'],
    }),
    Seeker.findAll({
      where: { id: { [Op.in]: seekerIds } },
      attributes: ['id', 'fullName', 'email'],
    }),
    Expert.findAll({
      where: { id: { [Op.in]: expertIds } },
      attributes: ['id', 'fullName', 'email', 'category'],
    }),
    ExpertPayout.findAll({
      where: { bookingId: { [Op.in]: bookingIds } },
      attributes: ['id', 'bookingId', 'status', 'netAmountPaise', 'paidAt', 'queuedAt'],
    }),
    BookingRefund.findAll({
      where: { bookingId: { [Op.in]: bookingIds } },
      attributes: ['id', 'bookingId', 'status', 'totalRefundPaise', 'completedAt'],
      order: [['createdAt', 'DESC']],
    }),
  ]);

  const bookingMap = new Map(bookings.map((b) => [b.id, b]));
  const seekerMap = new Map(seekers.map((s) => [s.id, s]));
  const expertMap = new Map(experts.map((e) => [e.id, e]));
  const payoutMap = new Map(payouts.map((p) => [p.bookingId, p]));
  const refundMap = new Map();
  for (const r of refunds) {
    if (!refundMap.has(r.bookingId)) refundMap.set(r.bookingId, r);
  }

  const q = String(search || '').trim().toLowerCase();

  const rows = snapshots.map((snap) => {
    const booking = bookingMap.get(snap.bookingId);
    const seeker = seekerMap.get(snap.seekerId);
    const expert = expertMap.get(snap.expertId);
    const payout = payoutMap.get(snap.bookingId);
    const latestRefund = refundMap.get(snap.bookingId);

    const effectivePaymentStatus = booking?.paymentStatus || 'pending';
    const effectiveRefundStatus = latestRefund?.status
      || (Number(snap.totalRefundedPaise || 0) > 0 ? 'success' : 'none');
    const effectivePayoutStatus = payout?.status || 'not_queued';

    return {
      snapshotId: snap.id,
      bookingId: snap.bookingId,
      seekerId: snap.seekerId,
      seekerName: seeker?.fullName || 'Seeker',
      seekerEmail: seeker?.email || null,
      expertId: snap.expertId,
      expertName: expert?.fullName || 'Expert',
      expertEmail: expert?.email || null,
      categoryId: snap.categoryId || null,
      categoryName: snap.categoryName || expert?.category || 'Uncategorized',
      sessionTypeId: snap.sessionTypeId || snap.consultationType,
      sessionTypeName: snap.sessionTypeName || snap.consultationType,
      consultationType: snap.consultationType,
      originalPricePaise: Number(snap.originalPricePaise || 0),
      quantity: Number(snap.quantity || 1),
      grossGmvPaise: Number(snap.grossGmvPaise || 0),
      selectedDiscountId: snap.selectedDiscountId || null,
      selectedDiscountName: snap.selectedDiscountName || null,
      selectedDiscountCode: snap.selectedDiscountCode || null,
      discountCreatorRole: snap.discountCreatorRole || null,
      discountFundingSource: snap.discountFundingSource || 'none',
      quipusDiscountPaise: Number(snap.quipusDiscountPaise || 0),
      expertDiscountPaise: Number(snap.expertDiscountPaise || 0),
      totalDiscountPaise: Number(snap.totalDiscountPaise || 0),
      netBookingValuePaise: Number(snap.netBookingValuePaise || 0),
      taxableAmountPaise: Number(snap.taxableAmountPaise || 0),
      customerTaxRate: Number(snap.customerTaxRate || 0),
      customerTaxPaise: Number(snap.customerTaxPaise || 0),
      customerChargesPaise: Number(snap.customerChargesPaise || 0),
      totalCustomerPayablePaise: Number(snap.totalCustomerPayablePaise || 0),
      totalCollectedPaise: Number(snap.totalCollectedPaise || 0),
      netCollectedPaise: Number(snap.netCollectedPaise || 0),
      platformCommissionPaise: Number(snap.platformCommissionPaise || 0),
      commissionRate: Number(snap.commissionRate || 0),
      commissionGstRate: Number(snap.commissionGstRate || 0),
      commissionGstPaise: Number(snap.commissionGstPaise || 0),
      expertPayablePaise: Number(snap.expertPayablePaise || 0),
      refundedServiceValuePaise: Number(snap.refundedServiceValuePaise || 0),
      refundedCustomerTaxPaise: Number(snap.refundedCustomerTaxPaise || 0),
      totalRefundedPaise: Number(snap.totalRefundedPaise || 0),
      netGmvPaise: Number(snap.netGmvPaise || 0),
      currency: snap.currency || 'INR',
      paymentModel: snap.paymentModel || 'single',
      gmvStatus: snap.gmvStatus,
      gmvRecognisedAt: snap.gmvRecognisedAt,
      paymentStatus: effectivePaymentStatus,
      refundStatus: effectiveRefundStatus,
      payoutStatus: effectivePayoutStatus,
      payoutAmountPaise: payout ? Number(payout.netAmountPaise || 0) : Number(snap.expertPayablePaise || 0),
      bookingStatus: booking?.status || null,
      finalizedAt: snap.finalizedAt,
      payoutPaidAt: payout?.paidAt || null,
      refundCompletedAt: latestRefund?.completedAt || null,
      calculationVersion: snap.calculationVersion,
      commercialRuleVersion: snap.commercialRuleVersion,
    };
  });

  return rows.filter((row) => {
    if (paymentStatus && paymentStatus !== 'all' && row.paymentStatus !== paymentStatus) return false;
    if (refundStatus && refundStatus !== 'all' && row.refundStatus !== refundStatus) return false;
    if (payoutStatus && payoutStatus !== 'all' && row.payoutStatus !== payoutStatus) return false;
    if (q) {
      const hay = [
        row.bookingId,
        row.seekerName,
        row.seekerEmail || '',
        row.expertName,
        row.expertEmail || '',
        row.categoryName,
        row.sessionTypeName,
        row.selectedDiscountName || '',
        row.selectedDiscountCode || '',
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export async function getGmvSummary(filters = {}) {
  const rows = await fetchFilteredFinancialRecords(filters);

  const currencies = [...new Set(rows.map((r) => r.currency))];
  const recognisedRows = rows.filter((r) => r.gmvStatus !== 'not_recognised');

  const summary = {
    currency: currencies.length === 1 ? currencies[0] : (currencies[0] || 'INR'),
    currenciesDetected: currencies,
    multiCurrencyWarning: currencies.length > 1,
    bookingCount: rows.length,
    recognisedCount: recognisedRows.length,
    grossGmvPaise: 0,
    netGmvPaise: 0,
    totalCollectionPaise: 0,
    netCollectionPaise: 0,
    totalDiscountsPaise: 0,
    quipusDiscountsPaise: 0,
    expertDiscountsPaise: 0,
    customerTaxPaise: 0,
    platformCommissionPaise: 0,
    commissionGstPaise: 0,
    expertPayablePaise: 0,
    refundsPaise: 0,
    refundedServiceValuePaise: 0,
    refundedCustomerTaxPaise: 0,
    pendingPayoutsPaise: 0,
    completedPayoutsPaise: 0,
    dateBasis: {
      gmv: 'Snapshot finalization / GMV recognition timestamp',
      collection: 'Verified payment completion',
      refund: 'Successfully processed refund completion',
      payout: 'Expert payout settlement timestamp',
    },
  };

  for (const r of rows) {
    if (r.gmvStatus !== 'not_recognised') {
      summary.grossGmvPaise += r.grossGmvPaise;
      summary.netGmvPaise += r.netGmvPaise;
      summary.totalDiscountsPaise += r.totalDiscountPaise;
      summary.quipusDiscountsPaise += r.quipusDiscountPaise;
      summary.expertDiscountsPaise += r.expertDiscountPaise;
      summary.customerTaxPaise += r.customerTaxPaise;
      summary.platformCommissionPaise += r.platformCommissionPaise;
      summary.commissionGstPaise += r.commissionGstPaise;
      summary.expertPayablePaise += r.expertPayablePaise;
    }
    summary.totalCollectionPaise += r.totalCollectedPaise;
    summary.netCollectionPaise += r.netCollectedPaise;
    summary.refundsPaise += r.totalRefundedPaise;
    summary.refundedServiceValuePaise += r.refundedServiceValuePaise;
    summary.refundedCustomerTaxPaise += r.refundedCustomerTaxPaise;

    if (['queued', 'on_hold', 'processing', 'failed'].includes(r.payoutStatus)) {
      summary.pendingPayoutsPaise += r.payoutAmountPaise;
    } else if (r.payoutStatus === 'paid') {
      summary.completedPayoutsPaise += r.payoutAmountPaise;
    }
  }

  return summary;
}

export async function listGmvTransactions(filters = {}) {
  const {
    sortBy = 'finalizedAt',
    sortOrder = 'desc',
    page = 1,
    limit = 20,
  } = filters;

  const rows = await fetchFilteredFinancialRecords(filters);

  const allowedSortFields = new Set([
    'finalizedAt',
    'grossGmvPaise',
    'netGmvPaise',
    'totalCollectedPaise',
    'totalDiscountPaise',
    'platformCommissionPaise',
    'expertPayablePaise',
    'totalRefundedPaise',
  ]);
  const sortField = allowedSortFields.has(sortBy) ? sortBy : 'finalizedAt';
  const dir = String(sortOrder).toLowerCase() === 'asc' ? 1 : -1;

  rows.sort((a, b) => {
    const valA = sortField === 'finalizedAt' ? new Date(a.finalizedAt || 0).getTime() : Number(a[sortField] || 0);
    const valB = sortField === 'finalizedAt' ? new Date(b.finalizedAt || 0).getTime() : Number(b[sortField] || 0);
    return (valA - valB) * dir;
  });

  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const safePage = Math.min(totalPages, Math.max(1, Number(page) || 1));
  const start = (safePage - 1) * safeLimit;

  return {
    transactions: rows.slice(start, start + safeLimit),
    total,
    page: safePage,
    limit: safeLimit,
    totalPages,
  };
}

export async function getGmvBreakdown(filters = {}) {
  const rows = await fetchFilteredFinancialRecords(filters);

  const byCategoryMap = new Map();
  const bySessionTypeMap = new Map();
  const byPaymentModelMap = new Map();

  const accumulate = (map, key, label, r) => {
    const existing = map.get(key) || {
      key,
      label,
      bookings: 0,
      grossGmvPaise: 0,
      netGmvPaise: 0,
      totalDiscountPaise: 0,
      totalCollectedPaise: 0,
      platformCommissionPaise: 0,
    };
    existing.bookings += 1;
    if (r.gmvStatus !== 'not_recognised') {
      existing.grossGmvPaise += r.grossGmvPaise;
      existing.netGmvPaise += r.netGmvPaise;
      existing.totalDiscountPaise += r.totalDiscountPaise;
      existing.platformCommissionPaise += r.platformCommissionPaise;
    }
    existing.totalCollectedPaise += r.totalCollectedPaise;
    map.set(key, existing);
  };

  for (const r of rows) {
    accumulate(byCategoryMap, r.categoryId || r.categoryName, r.categoryName, r);
    accumulate(bySessionTypeMap, r.sessionTypeId, r.sessionTypeName, r);
    accumulate(byPaymentModelMap, r.paymentModel, r.paymentModel === 'multi_stage' ? 'Multi-Stage' : 'Single Payment', r);
  }

  return {
    byCategory: [...byCategoryMap.values()].sort((a, b) => b.grossGmvPaise - a.grossGmvPaise),
    bySessionType: [...bySessionTypeMap.values()].sort((a, b) => b.grossGmvPaise - a.grossGmvPaise),
    byPaymentModel: [...byPaymentModelMap.values()],
  };
}

const EXPORT_COLUMNS = [
  { header: 'Booking ID', key: 'bookingId', type: 'string' },
  { header: 'Seeker', key: 'seekerName', type: 'string' },
  { header: 'Expert', key: 'expertName', type: 'string' },
  { header: 'Professional Category', key: 'categoryName', type: 'string' },
  { header: 'Session Type', key: 'sessionTypeName', type: 'string' },
  { header: 'Payment Model', key: 'paymentModel', type: 'string' },
  { header: 'Currency', key: 'currency', type: 'string' },
  { header: 'Original Booking Value', key: 'grossGmvPaise', type: 'money' },
  { header: 'Selected Discount', key: 'selectedDiscountName', type: 'string' },
  { header: 'Quipus-Funded Discount', key: 'quipusDiscountPaise', type: 'money' },
  { header: 'Expert-Funded Discount', key: 'expertDiscountPaise', type: 'money' },
  { header: 'Total Discount', key: 'totalDiscountPaise', type: 'money' },
  { header: 'Taxable Value', key: 'taxableAmountPaise', type: 'money' },
  { header: 'Customer Tax', key: 'customerTaxPaise', type: 'money' },
  { header: 'Customer Paid Amount', key: 'totalCollectedPaise', type: 'money' },
  { header: 'Platform Commission', key: 'platformCommissionPaise', type: 'money' },
  { header: 'Commission GST', key: 'commissionGstPaise', type: 'money' },
  { header: 'Expert Payable', key: 'expertPayablePaise', type: 'money' },
  { header: 'Refund Amount', key: 'totalRefundedPaise', type: 'money' },
  { header: 'Net GMV', key: 'netGmvPaise', type: 'money' },
  { header: 'GMV Status', key: 'gmvStatus', type: 'string' },
  { header: 'Payment Status', key: 'paymentStatus', type: 'string' },
  { header: 'Refund Status', key: 'refundStatus', type: 'string' },
  { header: 'Payout Status', key: 'payoutStatus', type: 'string' },
  { header: 'Finalized At (UTC)', key: 'finalizedAt', type: 'date' },
];

export async function exportGmvTransactions(filters = {}, format = 'csv') {
  const rows = await fetchFilteredFinancialRecords(filters);
  const normalizedFormat = String(format || 'csv').trim().toLowerCase();

  if (normalizedFormat === 'excel' || normalizedFormat === 'xls' || normalizedFormat === 'xlsx') {
    const headerXml = EXPORT_COLUMNS
      .map((col) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(col.header)}</Data></Cell>`)
      .join('');

    const rowsXml = rows.map((row) => {
      const cells = EXPORT_COLUMNS.map((col) => {
        const raw = row[col.key];
        if (col.type === 'money') {
          return `<Cell><Data ss:Type="Number">${paiseToRupees(raw)}</Data></Cell>`;
        }
        if (col.type === 'date') {
          const iso = raw ? new Date(raw).toISOString() : '';
          return `<Cell><Data ss:Type="String">${escapeXml(iso)}</Data></Cell>`;
        }
        return `<Cell><Data ss:Type="String">${escapeXml(sanitizeExcelText(raw))}</Data></Cell>`;
      }).join('');
      return `<Row>${cells}</Row>`;
    }).join('');

    const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Header"><Font ss:Bold="1"/></Style>
 </Styles>
 <Worksheet ss:Name="GMV Financial Report">
  <Table>
   <Row>${headerXml}</Row>
   ${rowsXml}
  </Table>
 </Worksheet>
</Workbook>`;

    return {
      contentType: 'application/vnd.ms-excel; charset=utf-8',
      extension: 'xls',
      body: workbookXml,
      recordCount: rows.length,
    };
  }

  const headerLine = EXPORT_COLUMNS.map((c) => sanitizeCsvCell(c.header)).join(',');
  const dataLines = rows.map((row) => EXPORT_COLUMNS.map((col) => {
    const raw = row[col.key];
    if (col.type === 'money') return sanitizeCsvCell(paiseToRupees(raw));
    if (col.type === 'date') return sanitizeCsvCell(raw ? new Date(raw).toISOString() : '');
    return sanitizeCsvCell(raw);
  }).join(','));

  const csvContent = `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
  return {
    contentType: 'text/csv; charset=utf-8',
    extension: 'csv',
    body: csvContent,
    recordCount: rows.length,
  };
}

export async function getBookingFinancialDetails(bookingId) {
  const [booking, snapshot, stages, payments, refunds, payout, auditLogs] = await Promise.all([
    Booking.findByPk(bookingId),
    BookingFinancialSnapshot.findOne({ where: { bookingId } }),
    BookingPaymentStage.findAll({ where: { bookingId }, order: [['stageNumber', 'ASC']] }),
    BookingPayment.findAll({ where: { bookingId }, order: [['createdAt', 'ASC']] }),
    BookingRefund.findAll({ where: { bookingId }, order: [['createdAt', 'DESC']] }),
    ExpertPayout.findOne({ where: { bookingId } }),
    FinancialAuditLog.findAll({ where: { bookingId }, order: [['occurredAt', 'DESC']], limit: 50 }),
  ]);

  if (!booking && !snapshot) return null;

  return {
    bookingId,
    booking,
    snapshot,
    stages,
    payments,
    refunds,
    payout,
    auditLogs,
  };
}

export default {
  getGmvSummary,
  listGmvTransactions,
  getGmvBreakdown,
  exportGmvTransactions,
  getBookingFinancialDetails,
};
