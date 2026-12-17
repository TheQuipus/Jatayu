import { Op } from 'sequelize';
import {
  Booking,
  BookingFinancialSnapshot,
  BookingPayment,
  BookingPaymentStage,
  BookingRefund,
  DigilockerVerification,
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

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const CATEGORY_COLORS = ['#E53B17', '#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#14B8A6'];

function toIstDateKey(dateInput) {
  const ms = new Date(dateInput).getTime();
  if (Number.isNaN(ms)) return null;
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function parseIsoDayUtcRange(startDay, endDay) {
  const todayIst = toIstDateKey(Date.now());
  const defaultEnd = todayIst || new Date().toISOString().slice(0, 10);
  const endMs = new Date(`${endDay || defaultEnd}T00:00:00Z`).getTime();
  const safeEndKey = Number.isNaN(endMs) ? defaultEnd : (endDay || defaultEnd);
  const defaultStart = new Date(new Date(`${safeEndKey}T00:00:00Z`).getTime() - 29 * DAY_MS).toISOString().slice(0, 10);
  const safeStartKey = startDay && !Number.isNaN(new Date(`${startDay}T00:00:00Z`).getTime())
    ? startDay
    : defaultStart;

  const startUtc = new Date(new Date(`${safeStartKey}T00:00:00Z`).getTime() - IST_OFFSET_MS);
  const endUtc = new Date(new Date(`${safeEndKey}T23:59:59.999Z`).getTime() - IST_OFFSET_MS);
  const spanDays = Math.max(1, Math.round((endUtc.getTime() - startUtc.getTime()) / DAY_MS));
  const prevEndUtc = new Date(startUtc.getTime() - 1);
  const prevStartUtc = new Date(startUtc.getTime() - spanDays * DAY_MS);

  return { safeStartKey, safeEndKey, startUtc, endUtc, prevStartUtc, prevEndUtc, spanDays };
}

function computeGrowthPct(current, previous) {
  if (!previous || previous <= 0) return null;
  return Number((((current - previous) / previous) * 100).toFixed(1));
}

export async function getGmvOverview({ startDate, endDate } = {}) {
  const {
    safeStartKey,
    safeEndKey,
    startUtc,
    endUtc,
    prevStartUtc,
    prevEndUtc,
    spanDays,
  } = parseIsoDayUtcRange(startDate, endDate);

  const [
    allSnapshots,
    allPayouts,
    allRefunds,
    allPayments,
    allBookings,
    allExperts,
    allSeekers,
    allVerifications,
  ] = await Promise.all([
    BookingFinancialSnapshot.findAll({ order: [['finalizedAt', 'DESC']] }),
    ExpertPayout.findAll({ order: [['queuedAt', 'DESC']] }),
    BookingRefund.findAll({ order: [['createdAt', 'DESC']] }),
    BookingPayment.findAll({ order: [['createdAt', 'DESC']] }),
    Booking.findAll({ attributes: ['id', 'seekerId', 'expertId', 'status', 'paymentStatus', 'subject', 'consultationType', 'createdAt'] }),
    Expert.findAll({ attributes: ['id', 'fullName', 'email', 'category'] }),
    Seeker.findAll({ attributes: ['id', 'fullName', 'email'] }),
    DigilockerVerification.findAll({ attributes: ['expertId', 'status'] }).catch(() => []),
  ]);

  const bookingMap = new Map(allBookings.map((b) => [b.id, b]));
  const expertMap = new Map(allExperts.map((e) => [e.id, e]));
  const seekerMap = new Map(allSeekers.map((s) => [s.id, s]));
  const verificationMap = new Map(allVerifications.map((v) => [v.expertId, v.status]));
  const snapshotByBookingId = new Map(allSnapshots.map((s) => [s.bookingId, s]));

  const inRange = (dateVal, from, to) => {
    if (!dateVal) return false;
    const t = new Date(dateVal).getTime();
    return !Number.isNaN(t) && t >= from.getTime() && t <= to.getTime();
  };

  // Current & previous period recognised snapshots
  let totalGmvPaise = 0;
  let prevGmvPaise = 0;
  let commissionPaise = 0;
  let prevCommissionPaise = 0;
  let commissionBasePaise = 0;
  let totalCollectedInRangePaise = 0;
  let pendingPaise = 0;

  const categoryAgg = new Map();
  const dailyMap = new Map();
  for (let i = 0; i < spanDays; i += 1) {
    const key = new Date(new Date(`${safeStartKey}T00:00:00Z`).getTime() + i * DAY_MS).toISOString().slice(0, 10);
    const d = new Date(`${key}T00:00:00Z`);
    dailyMap.set(key, {
      key,
      label: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
      tooltipLabel: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }),
      gmvPaise: 0,
      settledPaise: 0,
      commissionPaise: 0,
    });
  }

  for (const snap of allSnapshots) {
    const booking = bookingMap.get(snap.bookingId);
    const isRecognised = snap.gmvStatus !== 'not_recognised';
    const eventDate = snap.gmvRecognisedAt || snap.finalizedAt;

    if (!['cancelled', 'declined', 'payment_failed', 'expired'].includes(booking?.status || '')) {
      const payable = Number(snap.totalCustomerPayablePaise || 0);
      const collected = Number(snap.totalCollectedPaise || 0);
      if (payable > collected) {
        pendingPaise += (payable - collected);
      }
    }

    if (!isRecognised) continue;

    if (inRange(eventDate, startUtc, endUtc)) {
      const gmv = Number(snap.grossGmvPaise || 0);
      const comm = Number(snap.platformCommissionPaise || 0);
      const commBase = Number(snap.commissionBasePaise || 0);
      totalGmvPaise += gmv;
      commissionPaise += comm;
      commissionBasePaise += commBase;
      totalCollectedInRangePaise += Number(snap.totalCollectedPaise || 0);

      const dayKey = toIstDateKey(eventDate);
      if (dayKey && dailyMap.has(dayKey)) {
        const pt = dailyMap.get(dayKey);
        pt.gmvPaise += gmv;
        pt.commissionPaise += comm;
      }

      const expert = expertMap.get(snap.expertId);
      const catName = snap.categoryName || expert?.category || 'Uncategorized';
      const existingCat = categoryAgg.get(catName) || { category: catName, commissionPaise: 0, gmvPaise: 0, bookings: 0 };
      existingCat.commissionPaise += comm;
      existingCat.gmvPaise += gmv;
      existingCat.bookings += 1;
      categoryAgg.set(catName, existingCat);
    } else if (inRange(eventDate, prevStartUtc, prevEndUtc)) {
      prevGmvPaise += Number(snap.grossGmvPaise || 0);
      prevCommissionPaise += Number(snap.platformCommissionPaise || 0);
    }
  }

  let settledPaise = 0;
  let prevSettledPaise = 0;
  let pendingPayoutAmountPaise = 0;
  let pendingPayoutCount = 0;
  let inEscrowPaise = 0;
  let inEscrowCount = 0;

  for (const payout of allPayouts) {
    const net = Number(payout.netAmountPaise || 0);
    if (payout.status === 'paid') {
      if (inRange(payout.paidAt, startUtc, endUtc)) {
        settledPaise += net;
        const dayKey = toIstDateKey(payout.paidAt);
        if (dayKey && dailyMap.has(dayKey)) {
          dailyMap.get(dayKey).settledPaise += net;
        }
      } else if (inRange(payout.paidAt, prevStartUtc, prevEndUtc)) {
        prevSettledPaise += net;
      }
    } else if (['queued', 'on_hold', 'processing', 'failed'].includes(payout.status)) {
      pendingPayoutAmountPaise += net;
      pendingPayoutCount += 1;
      if (payout.status === 'on_hold') {
        inEscrowPaise += net;
        inEscrowCount += 1;
      }
    }
  }

  let refundsPaise = 0;
  let openRefundCount = 0;
  for (const rf of allRefunds) {
    if (rf.status === 'success' && inRange(rf.completedAt || rf.updatedAt, startUtc, endUtc)) {
      refundsPaise += Number(rf.totalRefundPaise || 0);
    } else if (['requested', 'approved', 'processing'].includes(rf.status)) {
      openRefundCount += 1;
    }
  }

  const avgCommissionRatePct = commissionBasePaise > 0
    ? Number(((commissionPaise / commissionBasePaise) * 100).toFixed(2))
    : null;
  const refundRatePct = totalCollectedInRangePaise > 0
    ? Number(((refundsPaise / totalCollectedInRangePaise) * 100).toFixed(2))
    : null;

  const totalCategoryCommission = [...categoryAgg.values()].reduce((s, c) => s + c.commissionPaise, 0);
  const categories = [...categoryAgg.values()]
    .sort((a, b) => b.commissionPaise - a.commissionPaise)
    .map((c, idx) => ({
      ...c,
      sharePercent: totalCategoryCommission > 0
        ? Number(((c.commissionPaise / totalCategoryCommission) * 100).toFixed(1))
        : 0,
      color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
    }));

  const payouts = allPayouts.map((p) => {
    const expert = expertMap.get(p.expertId);
    const snap = snapshotByBookingId.get(p.bookingId);
    const schedDate = p.queuedAt || p.createdAt;
    return {
      id: p.id,
      bookingId: p.bookingId,
      expertId: p.expertId,
      expertName: expert?.fullName || 'Expert',
      expertCategory: snap?.categoryName || expert?.category || 'Uncategorized',
      kycVerified: verificationMap.get(p.expertId) === 'verified',
      method: p.transferReference ? 'Bank Transfer' : 'Razorpay Payout',
      methodDetail: p.transferReference || p.batchRef || p.bookingId.slice(0, 8),
      totalAmountPaise: Number(p.netAmountPaise || 0),
      commissionPaise: Number(p.platformCommissionPaise || snap?.platformCommissionPaise || 0),
      commissionRate: Number(p.commissionPercentage ?? snap?.commissionRate ?? 0),
      scheduledDate: schedDate ? new Date(schedDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—',
      scheduledDateIso: schedDate ? toIstDateKey(schedDate) : null,
      status: p.status === 'paid' ? 'processed' : p.status === 'queued' ? 'pending' : p.status,
      holdReason: p.holdReason || null,
    };
  });

  const transactions = allPayments.slice(0, 50).map((pay) => {
    const booking = bookingMap.get(pay.bookingId);
    const seeker = booking ? seekerMap.get(booking.seekerId) : null;
    const snap = snapshotByBookingId.get(pay.bookingId);
    const dateVal = pay.paidAt || pay.createdAt;
    return {
      id: pay.razorpayPaymentId || pay.razorpayOrderId || pay.id,
      bookingId: pay.bookingId,
      bookingTitle: booking?.subject || 'Consultation',
      userName: seeker?.fullName || 'Seeker',
      amountPaise: Number(pay.amount || 0),
      gstPaise: Number(snap?.customerTaxPaise || 0),
      gateway: pay.provider === 'razorpay' ? 'Razorpay' : (pay.provider || 'Razorpay'),
      settlementStatus: pay.status === 'paid' ? 'settled' : pay.status === 'failed' ? 'not_settled' : 'awaiting',
      status: pay.status === 'paid' ? 'success' : pay.status,
      dateKey: dateVal ? toIstDateKey(dateVal) : null,
    };
  });

  const refunds = allRefunds.slice(0, 50).map((rf) => {
    const booking = bookingMap.get(rf.bookingId);
    const seeker = booking ? seekerMap.get(booking.seekerId) : null;
    const expert = booking ? expertMap.get(booking.expertId) : null;
    const dateVal = rf.completedAt || rf.createdAt;
    return {
      id: rf.gatewayRefundId || rf.id,
      bookingId: rf.bookingId,
      bookingTitle: booking?.subject || 'Consultation',
      userName: seeker?.fullName || 'Seeker',
      expertName: expert?.fullName || 'Expert',
      amountPaise: Number(rf.totalRefundPaise || 0),
      refundedServiceValuePaise: Number(rf.refundedServiceValuePaise || 0),
      refundedCustomerTaxPaise: Number(rf.refundedCustomerTaxPaise || 0),
      reason: rf.reason || 'Booking cancellation / refund',
      status: rf.status,
      requestedDateIso: dateVal ? toIstDateKey(dateVal) : null,
    };
  });

  const paidCollections = allPayments.filter((p) => p.status === 'paid');
  const paidPayouts = allPayouts.filter((p) => p.status === 'paid');
  const queuedPayouts = allPayouts.filter((p) => ['queued', 'processing'].includes(p.status));
  const heldPayouts = allPayouts.filter((p) => p.status === 'on_hold');

  const settlementCards = [
    {
      id: 'captured_collections',
      label: 'Captured Collections',
      statusLabel: 'SETTLED',
      tone: 'success',
      amountPaise: paidCollections.reduce((s, p) => s + Number(p.amount || 0), 0),
      count: paidCollections.length,
    },
    {
      id: 'completed_payouts',
      label: 'Completed Payouts',
      statusLabel: 'PAID',
      tone: 'success',
      amountPaise: paidPayouts.reduce((s, p) => s + Number(p.netAmountPaise || 0), 0),
      count: paidPayouts.length,
    },
    {
      id: 'pending_payouts',
      label: 'Queued / Processing',
      statusLabel: 'QUEUED',
      tone: 'warning',
      amountPaise: queuedPayouts.reduce((s, p) => s + Number(p.netAmountPaise || 0), 0),
      count: queuedPayouts.length,
    },
    {
      id: 'held_escrow',
      label: 'On Hold / Dispute Reserve',
      statusLabel: 'HELD',
      tone: 'info',
      amountPaise: heldPayouts.reduce((s, p) => s + Number(p.netAmountPaise || 0), 0),
      count: heldPayouts.length,
    },
  ];

  return {
    range: { start: safeStartKey, end: safeEndKey },
    kpis: {
      totalGmvPaise,
      gmvGrowthPct: computeGrowthPct(totalGmvPaise, prevGmvPaise),
      commissionPaise,
      avgCommissionRatePct,
      commissionGrowthPct: computeGrowthPct(commissionPaise, prevCommissionPaise),
      settledPaise,
      settledGrowthPct: computeGrowthPct(settledPaise, prevSettledPaise),
      pendingPaise,
      pendingPayoutAmountPaise,
      pendingPayoutCount,
      refundsPaise,
      openRefundCount,
      refundRatePct,
      inEscrowPaise,
      inEscrowCount,
      escrowAvailable: true,
    },
    trendSeries: [...dailyMap.values()],
    categories,
    payouts,
    transactions,
    refunds,
    settlementCards,
  };
}

export default {
  getGmvOverview,
  getGmvSummary,
  listGmvTransactions,
  getGmvBreakdown,
  exportGmvTransactions,
  getBookingFinancialDetails,
};
