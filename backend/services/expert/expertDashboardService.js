import { Op } from 'sequelize';
import {
  Availability,
  Booking,
  BookingReview,
  Expert,
} from '../../models/index.js';
import { EXPERT_REQUEST_NEW_WINDOW_MS } from '../../config/expertRequests.js';
import { completeEndedBookings } from '../seeker/bookingService.js';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const DASHBOARD_BOOKING_STATUSES = [
  'awaiting_expert',
  'confirmed',
  'completed',
  'declined',
  'cancelled',
];

function asStringArray(value) {
  let parsed = value;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return parsed
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    }
  }
  return Array.isArray(parsed)
    ? parsed.filter((item) => typeof item === 'string').map((item) => item.trim()).filter(Boolean)
    : [];
}

/**
 * Parses "10:00 AM", "05:30 PM", or 24-hour "14:30" into minutes from midnight [0, 1440].
 * Returns null if the string cannot be parsed cleanly.
 */
export function parseTimeToMinutes(rawTime) {
  if (typeof rawTime !== 'string') return null;
  const trimmed = rawTime.trim();
  if (!trimmed) return null;

  const amPmMatch = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (amPmMatch) {
    let hours = Number(amPmMatch[1]);
    const minutes = Number(amPmMatch[2]);
    const period = amPmMatch[3].toUpperCase();
    if (hours < 1 || hours > 12 || minutes < 0 || minutes > 59) return null;
    if (period === 'AM') {
      if (hours === 12) hours = 0;
    } else if (hours !== 12) {
      hours += 12;
    }
    return hours * 60 + minutes;
  }

  const h24Match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (h24Match) {
    const hours = Number(h24Match[1]);
    const minutes = Number(h24Match[2]);
    if (hours < 0 || hours > 24 || minutes < 0 || minutes > 59) return null;
    if (hours === 24 && minutes !== 0) return null;
    return hours * 60 + minutes;
  }

  return null;
}

/**
 * Computes total weekly available hours while merging overlapping intervals per day
 * so duplicate/overlapping availability rows never double-count hours.
 */
export function computeWeeklyHours(availabilities = []) {
  const intervalsByDay = new Map();

  for (const slot of availabilities) {
    const fromMins = parseTimeToMinutes(slot?.fromTime);
    const toMins = parseTimeToMinutes(slot?.toTime);
    if (fromMins === null || toMins === null || toMins <= fromMins) continue;

    const days = asStringArray(slot?.days);
    for (const day of days) {
      const key = day.toLowerCase();
      if (!intervalsByDay.has(key)) intervalsByDay.set(key, []);
      intervalsByDay.get(key).push([fromMins, toMins]);
    }
  }

  let totalMinutes = 0;
  for (const intervals of intervalsByDay.values()) {
    intervals.sort((a, b) => a[0] - b[0]);
    let [curStart, curEnd] = intervals[0];
    for (let i = 1; i < intervals.length; i += 1) {
      const [nextStart, nextEnd] = intervals[i];
      if (nextStart <= curEnd) {
        curEnd = Math.max(curEnd, nextEnd);
      } else {
        totalMinutes += curEnd - curStart;
        curStart = nextStart;
        curEnd = nextEnd;
      }
    }
    totalMinutes += curEnd - curStart;
  }

  return Math.round((totalMinutes / 60) * 10) / 10;
}

function toTimestampMs(value) {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export async function getExpertDashboardSummary(expertId, nowMs = Date.now()) {
  try {
    await completeEndedBookings();
  } catch (err) {
    console.error('[ExpertDashboard] completeEndedBookings failed:', err.message);
  }

  const expert = await Expert.findByPk(expertId, { attributes: ['id'] });
  if (!expert) throw new Error('EXPERT_NOT_FOUND');

  const [availabilities, bookings, reviews] = await Promise.all([
    Availability.findAll({
      where: { expertId },
      attributes: ['days', 'fromTime', 'toTime'],
    }),
    Booking.findAll({
      where: {
        expertId,
        status: { [Op.in]: DASHBOARD_BOOKING_STATUSES },
      },
      attributes: [
        'status',
        'seekerId',
        'expertRequestedAt',
        'expertRespondedAt',
        'scheduledEndAt',
        'createdAt',
      ],
    }),
    BookingReview.findAll({
      where: { expertId },
      attributes: ['rating', 'createdAt'],
    }),
  ]);

  const currentWindowStart = nowMs - THIRTY_DAYS_MS;
  const previousWindowStart = nowMs - 2 * THIRTY_DAYS_MS;
  const newCutoffMs = nowMs - EXPERT_REQUEST_NEW_WINDOW_MS;

  let completedTotal = 0;
  let completedLast30d = 0;
  let completedPrev30d = 0;

  let confirmedTotal = 0;
  let declinedOrCancelledTotal = 0;

  let pendingRequestsTotal = 0;
  let newRequestsCount = 0;

  let responseSumMs = 0;
  let responseCount = 0;

  // Track earliest completed booking timestamp per unique seekerId
  const earliestCompletedBySeeker = new Map();

  for (const row of bookings) {
    const booking = typeof row.toJSON === 'function' ? row.toJSON() : row;
    const status = booking.status;

    if (status === 'completed') {
      completedTotal += 1;
      const completedAtMs = toTimestampMs(booking.scheduledEndAt) ?? toTimestampMs(booking.createdAt);
      if (completedAtMs !== null) {
        if (completedAtMs >= currentWindowStart) completedLast30d += 1;
        else if (completedAtMs >= previousWindowStart) completedPrev30d += 1;

        if (booking.seekerId) {
          const prevEarliest = earliestCompletedBySeeker.get(booking.seekerId);
          if (prevEarliest === undefined || completedAtMs < prevEarliest) {
            earliestCompletedBySeeker.set(booking.seekerId, completedAtMs);
          }
        }
      } else if (booking.seekerId && !earliestCompletedBySeeker.has(booking.seekerId)) {
        earliestCompletedBySeeker.set(booking.seekerId, 0);
      }
    } else if (status === 'confirmed') {
      confirmedTotal += 1;
    } else if (status === 'declined' || status === 'cancelled') {
      declinedOrCancelledTotal += 1;
    } else if (status === 'awaiting_expert') {
      pendingRequestsTotal += 1;
      const requestedAtMs = toTimestampMs(booking.expertRequestedAt) ?? toTimestampMs(booking.createdAt);
      if (requestedAtMs !== null && requestedAtMs >= newCutoffMs) {
        newRequestsCount += 1;
      }
    }

    const reqMs = toTimestampMs(booking.expertRequestedAt);
    const respMs = toTimestampMs(booking.expertRespondedAt);
    if (reqMs !== null && respMs !== null && respMs >= reqMs) {
      responseSumMs += respMs - reqMs;
      responseCount += 1;
    }
  }

  // 1. Sessions Done & 30d delta
  const sessionsDeltaPercent =
    completedPrev30d > 0
      ? Math.round(((completedLast30d - completedPrev30d) / completedPrev30d) * 100)
      : null;

  // 2. Avg Rating & 30d delta
  const totalReviews = reviews.length;
  let ratingSum = 0;
  let priorRatingSum = 0;
  let priorRatingCount = 0;
  for (const row of reviews) {
    const r = typeof row.toJSON === 'function' ? row.toJSON() : row;
    const val = Number(r.rating);
    if (!Number.isFinite(val)) continue;
    ratingSum += val;
    const createdMs = toTimestampMs(r.createdAt);
    if (createdMs !== null && createdMs < currentWindowStart) {
      priorRatingSum += val;
      priorRatingCount += 1;
    }
  }
  const avgRatingValue = totalReviews > 0 ? Number((ratingSum / totalReviews).toFixed(1)) : null;
  const priorAvgRating = priorRatingCount > 0 ? priorRatingSum / priorRatingCount : null;
  const avgRatingDelta =
    avgRatingValue !== null && priorAvgRating !== null
      ? Number((avgRatingValue - priorAvgRating).toFixed(1))
      : null;

  // 3. Total Clients (completed bookings only, unique seekerId)
  const totalClientsValue = earliestCompletedBySeeker.size;
  let newClientsLast30d = 0;
  for (const earliestMs of earliestCompletedBySeeker.values()) {
    if (earliestMs >= currentWindowStart) newClientsLast30d += 1;
  }

  // 4. Weekly hours
  const weeklyHoursValue = computeWeeklyHours(availabilities);

  // 5. Average response (in minutes)
  const avgResponseMinutes =
    responseCount > 0 ? Math.round(responseSumMs / responseCount / 60_000) : null;

  // 6. Booking rate (%)
  const acceptedOrCompleted = confirmedTotal + completedTotal;
  const totalDecided = acceptedOrCompleted + declinedOrCancelledTotal;
  const bookingRatePercent =
    totalDecided > 0 ? Math.round((acceptedOrCompleted / totalDecided) * 100) : null;

  return {
    kpis: {
      sessionsDone: {
        value: completedTotal,
        deltaPercent: sessionsDeltaPercent,
      },
      avgRating: {
        value: avgRatingValue,
        totalReviews,
        delta: avgRatingDelta,
      },
      totalClients: {
        value: totalClientsValue,
        newLast30Days: newClientsLast30d,
      },
      pendingRequests: {
        value: pendingRequestsTotal,
        newCount: newRequestsCount,
      },
      weeklyHours: {
        value: weeklyHoursValue,
      },
      avgResponseMinutes: {
        value: avgResponseMinutes,
      },
      bookingRatePercent: {
        value: bookingRatePercent,
      },
    },
  };
}

