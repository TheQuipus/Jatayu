import { Op, fn, col } from 'sequelize';
import {
  Booking,
  BookingDispute,
  BookingExtension,
  BookingFinancialSnapshot,
  BookingPayment,
  Expert,
  ExpertPayout,
  Seeker,
  SupportTicket,
} from '../../models/index.js';
import { computeApplicationStats } from './applicationStatsService.js';
import { getPayoutQueueSummary, syncQueuedPayouts } from '../payoutService.js';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const RANGE_DAYS = { '14D': 14, '30D': 30, '90D': 90 };
const CACHE_TTL_MS = 5_000;

const CONSULTATION_LABELS = {
  video: '1:1 Video Call',
  text: 'Text Messaging',
  shoutout: 'Video Shoutout',
  group: 'Live Chat',
};

const overviewCache = new Map();
const inFlightRequests = new Map();

export function invalidateAdminDashboardCache() {
  overviewCache.clear();
}

function toIstDateKey(dateInput) {
  const ms = new Date(dateInput).getTime();
  if (Number.isNaN(ms)) return null;
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function formatDayLabel(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  return utcDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function getIstBoundaries(now = new Date()) {
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const year = istNow.getUTCFullYear();
  const month = istNow.getUTCMonth();
  const day = istNow.getUTCDate();

  const thisMonthStart = new Date(Date.UTC(year, month, 1) - IST_OFFSET_MS);
  const prevMonthStart = new Date(Date.UTC(year, month - 1, 1) - IST_OFFSET_MS);
  const todayStart = new Date(Date.UTC(year, month, day) - IST_OFFSET_MS);
  const thisWeekStart = new Date(todayStart.getTime() - 6 * DAY_MS);

  return { thisMonthStart, prevMonthStart, todayStart, thisWeekStart };
}

function roundPercentagesLargestRemainder(items) {
  const total = items.reduce((sum, item) => sum + item.count, 0);
  if (total <= 0) return items.map((item) => ({ ...item, percent: 0 }));

  const exact = items.map((item) => {
    const raw = (item.count / total) * 100;
    return { ...item, floor: Math.floor(raw), remainder: raw - Math.floor(raw) };
  });
  let remaining = 100 - exact.reduce((sum, item) => sum + item.floor, 0);
  const sorted = [...exact].sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < sorted.length && remaining > 0; i += 1) {
    sorted[i].floor += 1;
    remaining -= 1;
  }
  const percentByType = new Map(sorted.map((item) => [item.type, item.floor]));
  return items.map((item) => ({
    type: item.type,
    label: item.label,
    count: item.count,
    percent: percentByType.get(item.type) || 0,
  }));
}

function isMissingTableError(error) {
  return error?.original?.code === 'ER_NO_SUCH_TABLE' || error?.parent?.code === 'ER_NO_SUCH_TABLE';
}

async function safeQuery(fn, fallback, degradedSections, sectionName) {
  try {
    return await fn();
  } catch (error) {
    if (!isMissingTableError(error)) {
      console.warn(`[AdminDashboard] ${sectionName} query failed:`, error.message);
    }
    degradedSections.push(sectionName);
    return fallback;
  }
}

async function computeOverviewUncached(rangeKey) {
  const days = RANGE_DAYS[rangeKey] || 14;
  const now = new Date();
  const { thisMonthStart, prevMonthStart, todayStart, thisWeekStart } = getIstBoundaries(now);
  const trendStart = new Date(todayStart.getTime() - (days - 1) * DAY_MS);
  const gmvWindowStart = prevMonthStart < trendStart ? prevMonthStart : trendStart;
  const degradedSections = [];

  await safeQuery(() => syncQueuedPayouts(), null, degradedSections, 'payoutSync');

  const [
    paidBookings,
    paidExtensions,
    allValidBookings,
    seekersStats,
    expertsStats,
    applicationStats,
    disputeRows,
    refundPayments,
    creditRefundBookings,
    payoutSummary,
    recentExperts,
    recentBookings,
    recentRefunds,
    recentDisputes,
    recentPayouts,
    recentTickets,
    recognisedSnapshots,
  ] = await Promise.all([
    safeQuery(
      () =>
        Booking.findAll({
          where: {
            paymentStatus: { [Op.in]: ['paid', 'paid_with_credits'] },
            createdAt: { [Op.gte]: gmvWindowStart },
          },
          attributes: ['id', 'totalAmount', 'createdAt'],
          raw: true,
        }),
      [],
      degradedSections,
      'gmvBookings',
    ),
    safeQuery(
      () =>
        BookingExtension.findAll({
          where: {
            status: 'paid',
            paidAt: { [Op.gte]: gmvWindowStart },
          },
          attributes: ['id', 'totalAmount', 'paidAt'],
          raw: true,
        }),
      [],
      degradedSections,
      'gmvExtensions',
    ),
    safeQuery(
      () =>
        Booking.findAll({
          where: {
            status: { [Op.notIn]: ['payment_pending', 'expired', 'payment_failed'] },
          },
          attributes: [
            'consultationType',
            [fn('COUNT', col('id')), 'count'],
          ],
          group: ['consultationType'],
          raw: true,
        }),
      [],
      degradedSections,
      'sessionsByType',
    ),
    safeQuery(
      async () => {
        const [total, newWeek] = await Promise.all([
          Seeker.count({ where: { status: { [Op.ne]: 'deleted' } } }),
          Seeker.count({ where: { status: { [Op.ne]: 'deleted' }, createdAt: { [Op.gte]: thisWeekStart } } }),
        ]);
        return { total, newWeek };
      },
      { total: 0, newWeek: 0 },
      degradedSections,
      'seekers',
    ),
    safeQuery(
      async () => {
        const [total, newWeek, active, approved, rejected] = await Promise.all([
          Expert.count(),
          Expert.count({ where: { createdAt: { [Op.gte]: thisWeekStart } } }),
          Expert.count({ where: { status: { [Op.in]: ['approved', 'active'] }, isBlacklisted: false } }),
          Expert.count({ where: { status: { [Op.in]: ['approved', 'active'] } } }),
          Expert.count({ where: { status: 'rejected' } }),
        ]);
        const decided = approved + rejected;
        const approvalRatePercent = decided > 0 ? Math.round((approved / decided) * 1000) / 10 : null;
        return { total, newWeek, active, approvalRatePercent };
      },
      { total: 0, newWeek: 0, active: 0, approvalRatePercent: null },
      degradedSections,
      'experts',
    ),
    safeQuery(
      () => computeApplicationStats(),
      { all: 0, not_submitted: 0, pending: 0, in_review: 0, on_hold: 0, approved: 0, rejected: 0, overdue: 0 },
      degradedSections,
      'applications',
    ),
    safeQuery(
      () =>
        BookingDispute.findAll({
          where: { status: { [Op.in]: ['open', 'under_review'] } },
          attributes: ['status'],
          raw: true,
        }),
      [],
      degradedSections,
      'disputes',
    ),
    safeQuery(
      () =>
        BookingPayment.findAll({
          where: {
            refundStatus: 'refunded',
            refundedAt: { [Op.gte]: thisMonthStart },
          },
          attributes: ['refundedAmount'],
          raw: true,
        }),
      [],
      degradedSections,
      'refundPayments',
    ),
    safeQuery(
      () =>
        Booking.findAll({
          where: {
            paymentStatus: 'refunded',
            payableAmount: 0,
            creditAmount: { [Op.gt]: 0 },
            updatedAt: { [Op.gte]: thisMonthStart },
          },
          attributes: ['creditAmount'],
          raw: true,
        }),
      [],
      degradedSections,
      'creditRefunds',
    ),
    safeQuery(
      () => getPayoutQueueSummary(),
      { queuedPaise: 0, queuedCount: 0, holdCount: 0, processingCount: 0 },
      degradedSections,
      'payouts',
    ),
    safeQuery(
      () =>
        Expert.findAll({
          attributes: ['id', 'fullName', 'status', 'approvedAt', 'submittedAt', 'createdAt', 'updatedAt'],
          order: [['updatedAt', 'DESC']],
          limit: 5,
          raw: true,
        }),
      [],
      degradedSections,
      'recentExperts',
    ),
    safeQuery(
      () =>
        Booking.findAll({
          where: { status: { [Op.in]: ['awaiting_expert', 'confirmed', 'completed'] } },
          attributes: ['id', 'subject', 'expertName', 'status', 'createdAt', 'updatedAt'],
          order: [['updatedAt', 'DESC']],
          limit: 5,
          raw: true,
        }),
      [],
      degradedSections,
      'recentBookings',
    ),
    safeQuery(
      () =>
        BookingPayment.findAll({
          where: { refundStatus: { [Op.in]: ['refund_pending', 'refunded'] } },
          attributes: ['id', 'bookingId', 'refundStatus', 'refundedAmount', 'refundedAt', 'refundRequestedAt', 'updatedAt'],
          order: [['updatedAt', 'DESC']],
          limit: 4,
          raw: true,
        }),
      [],
      degradedSections,
      'recentRefunds',
    ),
    safeQuery(
      () =>
        BookingDispute.findAll({
          attributes: ['id', 'disputeNumber', 'status', 'reasonCode', 'updatedAt', 'createdAt'],
          order: [['updatedAt', 'DESC']],
          limit: 4,
          raw: true,
        }),
      [],
      degradedSections,
      'recentDisputes',
    ),
    safeQuery(
      () =>
        ExpertPayout.findAll({
          where: { status: { [Op.in]: ['on_hold', 'paid'] } },
          attributes: ['id', 'status', 'netAmountPaise', 'holdReason', 'paidAt', 'heldAt', 'updatedAt'],
          order: [['updatedAt', 'DESC']],
          limit: 4,
          raw: true,
        }),
      [],
      degradedSections,
      'recentPayouts',
    ),
    safeQuery(
      () =>
        SupportTicket.findAll({
          attributes: ['id', 'ticketNumber', 'subject', 'status', 'createdAt', 'updatedAt'],
          order: [['updatedAt', 'DESC']],
          limit: 4,
          raw: true,
        }),
      [],
      degradedSections,
      'recentTickets',
    ),
    safeQuery(
      () =>
        BookingFinancialSnapshot.findAll({
          where: {
            gmvStatus: { [Op.ne]: 'not_recognised' },
            gmvRecognisedAt: { [Op.gte]: gmvWindowStart },
          },
          attributes: ['bookingId', 'grossGmvPaise', 'gmvRecognisedAt'],
          raw: true,
        }),
      [],
      degradedSections,
      'gmvSnapshots',
    ),
  ]);

  // 1. GMV calculations & daily trend
  const dailyMap = new Map();
  for (let i = 0; i < days; i += 1) {
    const key = toIstDateKey(trendStart.getTime() + i * DAY_MS);
    if (key) dailyMap.set(key, 0);
  }

  let currentMonthPaise = 0;
  let previousMonthPaise = 0;
  const snapshotByBookingId = new Map((recognisedSnapshots || []).map((s) => [s.bookingId, s]));
  const gmvEntries = [
    ...paidBookings.map((b) => {
      const snap = snapshotByBookingId.get(b.id);
      return {
        amount: snap ? Number(snap.grossGmvPaise || 0) : Number(b.totalAmount || 0),
        at: snap?.gmvRecognisedAt || b.createdAt,
      };
    }),
    ...paidExtensions.map((e) => ({ amount: Number(e.totalAmount || 0), at: e.paidAt })),
  ];

  for (const entry of gmvEntries) {
    const ts = new Date(entry.at).getTime();
    if (Number.isNaN(ts)) continue;
    if (ts >= thisMonthStart.getTime()) currentMonthPaise += entry.amount;
    else if (ts >= prevMonthStart.getTime()) previousMonthPaise += entry.amount;

    const key = toIstDateKey(ts);
    if (key && dailyMap.has(key)) {
      dailyMap.set(key, dailyMap.get(key) + entry.amount);
    }
  }

  const gmvDeltaPercent =
    previousMonthPaise > 0
      ? Math.round(((currentMonthPaise - previousMonthPaise) / previousMonthPaise) * 1000) / 10
      : null;

  const trend = Array.from(dailyMap.entries()).map(([date, amountPaise]) => ({
    date,
    label: formatDayLabel(date),
    amountPaise,
  }));

  // 2. Disputes & Refunds
  const openCount = disputeRows.filter((d) => d.status === 'open').length;
  const underReviewCount = disputeRows.filter((d) => d.status === 'under_review').length;

  const mtdPaise =
    refundPayments.reduce((sum, p) => sum + Number(p.refundedAmount || 0), 0) +
    creditRefundBookings.reduce((sum, b) => sum + Number(b.creditAmount || 0), 0);
  const mtdCount = refundPayments.length + creditRefundBookings.length;

  // 3. Sessions by Type
  const typeCounts = new Map();
  for (const row of allValidBookings) {
    const type = String(row.consultationType || 'other').toLowerCase();
    const rowCount = Number(row.count ?? 1);
    if (rowCount > 0) {
      typeCounts.set(type, (typeCounts.get(type) || 0) + rowCount);
    }
  }
  const rawSlices = Array.from(typeCounts.entries())
    .map(([type, count]) => ({
      type,
      label: CONSULTATION_LABELS[type] || type.charAt(0).toUpperCase() + type.slice(1),
      count,
    }))
    .sort((a, b) => b.count - a.count);
  const sessionsByType = roundPercentagesLargestRemainder(rawSlices);

  // 4. Recent Activity
  const activityEvents = [];
  for (const exp of recentExperts) {
    if (exp.status === 'approved') {
      activityEvents.push({
        id: `exp-app-${exp.id}`,
        text: `Expert ${exp.fullName} approved`,
        timestamp: exp.approvedAt || exp.updatedAt,
        icon: 'check',
      });
    } else if (exp.status === 'pending_review') {
      activityEvents.push({
        id: `exp-sub-${exp.id}`,
        text: `New expert application from ${exp.fullName}`,
        timestamp: exp.submittedAt || exp.createdAt,
        icon: 'user',
      });
    }
  }
  for (const b of recentBookings) {
    activityEvents.push({
      id: `bk-${b.id}`,
      text:
        b.status === 'completed'
          ? `Session "${b.subject}" with ${b.expertName} completed`
          : `New booking "${b.subject}" for ${b.expertName}`,
      timestamp: b.updatedAt || b.createdAt,
      icon: b.status === 'completed' ? 'check' : 'user',
    });
  }
  for (const r of recentRefunds) {
    activityEvents.push({
      id: `ref-${r.id}`,
      text:
        r.refundStatus === 'refunded'
          ? `Refund of ₹${Math.round(Number(r.refundedAmount || 0) / 100).toLocaleString('en-IN')} completed`
          : `Refund initiated for booking`,
      timestamp: r.refundedAt || r.refundRequestedAt || r.updatedAt,
      icon: 'refund',
    });
  }
  for (const d of recentDisputes) {
    activityEvents.push({
      id: `dsp-${d.id}`,
      text: `Dispute ${d.disputeNumber} (${d.status.replace(/_/g, ' ')})`,
      timestamp: d.updatedAt || d.createdAt,
      icon: d.status === 'resolved' ? 'check' : 'alert',
    });
  }
  for (const p of recentPayouts) {
    activityEvents.push({
      id: `pay-${p.id}`,
      text:
        p.status === 'paid'
          ? `Payout of ₹${Math.round(Number(p.netAmountPaise || 0) / 100).toLocaleString('en-IN')} settled`
          : `Payout of ₹${Math.round(Number(p.netAmountPaise || 0) / 100).toLocaleString('en-IN')} placed on hold`,
      timestamp: p.paidAt || p.heldAt || p.updatedAt,
      icon: p.status === 'paid' ? 'check' : 'alert',
    });
  }
  for (const t of recentTickets) {
    activityEvents.push({
      id: `tkt-${t.id}`,
      text: `Support ticket ${t.ticketNumber}: ${t.subject}`,
      timestamp: t.updatedAt || t.createdAt,
      icon: t.status === 'closed' ? 'check' : 'alert',
    });
  }

  const recentActivity = activityEvents
    .filter((item) => item.timestamp && !Number.isNaN(new Date(item.timestamp).getTime()))
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 8)
    .map((item) => ({
      ...item,
      timestamp: new Date(item.timestamp).toISOString(),
    }));

  return {
    range: rangeKey,
    generatedAt: now.toISOString(),
    degradedSections,
    gmv: {
      currentMonthPaise,
      previousMonthPaise,
      deltaPercent: gmvDeltaPercent,
      trend,
    },
    users: {
      totalUsers: seekersStats.total + expertsStats.total,
      newThisWeek: seekersStats.newWeek + expertsStats.newWeek,
      seekersCount: seekersStats.total,
      expertsCount: expertsStats.total,
    },
    experts: {
      activeExperts: expertsStats.active,
      newThisWeek: expertsStats.newWeek,
      approvalRatePercent: expertsStats.approvalRatePercent,
    },
    applications: {
      pending: applicationStats.pending,
      inReview: applicationStats.in_review,
      onHold: applicationStats.on_hold,
      notSubmitted: applicationStats.not_submitted,
      overdue: applicationStats.overdue,
      rejected: applicationStats.rejected,
    },
    disputes: {
      openCount: openCount + underReviewCount,
      newOpenCount: openCount,
      underReviewCount,
    },
    refunds: {
      mtdPaise,
      mtdCount,
    },
    payouts: payoutSummary,
    sessionsByType,
    recentActivity,
  };
}

export async function getAdminDashboardOverview({ range = '14D' } = {}) {
  const normalizedRange = String(range || '14D').toUpperCase();
  if (!RANGE_DAYS[normalizedRange]) {
    const err = new Error('Invalid range. Expected 14D, 30D, or 90D.');
    err.statusCode = 400;
    throw err;
  }

  const cached = overviewCache.get(normalizedRange);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.data;
  }

  if (inFlightRequests.has(normalizedRange)) {
    return inFlightRequests.get(normalizedRange);
  }

  const promise = computeOverviewUncached(normalizedRange)
    .then((data) => {
      overviewCache.set(normalizedRange, { data, cachedAt: Date.now() });
      return data;
    })
    .finally(() => {
      inFlightRequests.delete(normalizedRange);
    });

  inFlightRequests.set(normalizedRange, promise);
  return promise;
}

