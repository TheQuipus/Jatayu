import { Op } from 'sequelize';
import {
  Booking,
  Expert,
  Notification,
  Seeker,
  SupportTicket,
} from '../../models/index.js';
import { normalizeCategoryKey } from '../../utils/expertCategory.js';
import { completeEndedBookings, expirePendingBookings } from './bookingService.js';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

const CANONICAL_CATEGORY_LABELS = new Map([
  ['finance', 'Finance'],
  ['legal', 'Legal'],
  ['software', 'Technology'],
  ['career', 'Career'],
  ['marketing', 'Marketing'],
  ['education', 'Education'],
  ['business', 'Business'],
  ['design', 'Design'],
  ['health', 'Health'],
]);

const DEFAULT_TRENDING_CATEGORIES = [
  'Finance',
  'Legal',
  'Technology',
  'Career',
  'Marketing',
  'Education',
];

function toTimestampMs(value) {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function toDisplayCategory(rawCategory) {
  const key = normalizeCategoryKey(rawCategory);
  if (!key) return null;
  return CANONICAL_CATEGORY_LABELS.get(key) || key.charAt(0).toUpperCase() + key.slice(1);
}

export async function getTrendingCategories(limit = 6, nowMs = Date.now()) {
  const safeLimit = Math.max(1, Math.min(Number(limit) || 6, 12));
  const counts = new Map();

  try {
    const experts = await Expert.findAll({
      where: {
        status: 'approved',
        isBlacklisted: { [Op.ne]: true },
      },
      attributes: ['id', 'category'],
    });

    const expertCategoryById = new Map();
    for (const expert of experts) {
      const label = toDisplayCategory(expert.category);
      if (!label) continue;
      expertCategoryById.set(expert.id, label);
      counts.set(label, (counts.get(label) || 0) + 1);
    }

    const since = new Date(nowMs - THIRTY_DAYS_MS);
    const recentBookings = await Booking.findAll({
      where: {
        status: { [Op.in]: ['confirmed', 'completed'] },
        createdAt: { [Op.gte]: since },
      },
      attributes: ['expertId'],
    });

    for (const booking of recentBookings) {
      const label = expertCategoryById.get(booking.expertId);
      if (label) {
        counts.set(label, (counts.get(label) || 0) + 3);
      }
    }
  } catch (error) {
    console.warn('[SeekerDashboard] Unable to compute dynamic trending categories:', error.message);
  }

  const ranked = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([label]) => label);

  for (const fallback of DEFAULT_TRENDING_CATEGORIES) {
    if (ranked.length >= safeLimit) break;
    if (!ranked.includes(fallback)) {
      ranked.push(fallback);
    }
  }

  return ranked.slice(0, safeLimit);
}

async function fetchOpenTicketsSummary(seekerId) {
  try {
    const tickets = await SupportTicket.findAll({
      where: {
        requesterType: 'seeker',
        requesterId: seekerId,
        status: { [Op.in]: ['open', 'in_progress'] },
      },
      attributes: ['id', 'status', 'updatedAt'],
      order: [['updatedAt', 'DESC']],
    });
    return {
      activeCount: tickets.length,
      lastUpdatedAt: tickets[0]?.updatedAt ? new Date(tickets[0].updatedAt).toISOString() : null,
    };
  } catch (error) {
    if (error?.original?.code !== 'ER_NO_SUCH_TABLE' && error?.parent?.code !== 'ER_NO_SUCH_TABLE') {
      console.warn('[SeekerDashboard] SupportTicket query failed:', error.message);
    }
    return { activeCount: 0, lastUpdatedAt: null };
  }
}

async function fetchRecentUpdates(seekerId) {
  try {
    const notifications = await Notification.findAll({
      where: {
        recipientType: 'seeker',
        recipientId: seekerId,
      },
      attributes: ['id', 'eventType', 'title', 'body', 'href', 'isRead', 'data', 'createdAt'],
      order: [['createdAt', 'DESC']],
      limit: 5,
    });
    return notifications.map((item) => ({
      id: item.id,
      eventType: item.eventType,
      title: item.title,
      body: item.body,
      href: item.href || '/seeker/bookings/',
      isRead: Boolean(item.isRead),
      createdAt: item.createdAt ? new Date(item.createdAt).toISOString() : null,
    }));
  } catch (error) {
    if (error?.original?.code !== 'ER_NO_SUCH_TABLE' && error?.parent?.code !== 'ER_NO_SUCH_TABLE') {
      console.warn('[SeekerDashboard] Notification query failed:', error.message);
    }
    return [];
  }
}

export async function getSeekerDashboardSummary(seekerId, nowMs = Date.now()) {
  try {
    await Promise.all([expirePendingBookings(), completeEndedBookings()]);
  } catch (error) {
    console.warn('[SeekerDashboard] Booking status sync failed:', error.message);
  }

  const seeker = await Seeker.findByPk(seekerId, {
    attributes: ['id', 'fullName', 'credits', 'category'],
  });
  if (!seeker) {
    throw new Error('SEEKER_NOT_FOUND');
  }

  const [bookings, tickets, trendingCategories, recentUpdates] = await Promise.all([
    Booking.findAll({
      where: {
        seekerId,
        status: { [Op.in]: ['confirmed', 'completed'] },
      },
      attributes: [
        'id',
        'expertId',
        'expertName',
        'consultationType',
        'status',
        'scheduledStartAt',
        'scheduledEndAt',
      ],
      order: [['scheduledStartAt', 'ASC']],
    }),
    fetchOpenTicketsSummary(seekerId),
    getTrendingCategories(6, nowMs),
    fetchRecentUpdates(seekerId),
  ]);

  const weekEndMs = nowMs + SEVEN_DAYS_MS;
  let upcomingThisWeekCount = 0;
  let nextCall = null;
  let completedSessions = 0;
  let totalMinutes = 0;
  const connectedExpertIds = new Set();

  for (const booking of bookings) {
    const startMs = toTimestampMs(booking.scheduledStartAt);
    const endMs = toTimestampMs(booking.scheduledEndAt);

    if (booking.status === 'confirmed' && startMs !== null && startMs >= nowMs) {
      if (!nextCall) {
        nextCall = {
          id: booking.id,
          expertId: booking.expertId,
          expertName: booking.expertName || 'Expert',
          consultationType: booking.consultationType || 'video',
          scheduledStartAt: new Date(startMs).toISOString(),
        };
      }
      if (startMs <= weekEndMs) {
        upcomingThisWeekCount += 1;
      }
    }

    if (booking.status === 'completed') {
      completedSessions += 1;
      if (booking.expertId) connectedExpertIds.add(booking.expertId);
      if (startMs !== null && endMs !== null && endMs > startMs) {
        totalMinutes += (endMs - startMs) / 60_000;
      }
    }
  }

  const hoursConsulted = Math.round((totalMinutes / 60) * 10) / 10;

  return {
    wallet: {
      balance: Number(seeker.credits || 0),
      currency: 'INR',
    },
    upcoming: {
      thisWeekCount: upcomingThisWeekCount,
      nextCall,
    },
    activity: {
      completedSessions,
      hoursConsulted,
      expertsConnected: connectedExpertIds.size,
      openTickets: tickets.activeCount,
    },
    tickets,
    trendingCategories,
    recentUpdates,
  };
}

