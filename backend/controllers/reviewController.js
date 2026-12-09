import { Op } from 'sequelize';
import { Booking, BookingReview, Seeker, SeekerCreditTransaction, seekerDb } from '../models/index.js';
import { sendNotification } from '../services/notificationService.js';

const CATEGORY_DEFINITIONS = [
  { key: 'expertise', label: 'Expertise' },
  { key: 'communication', label: 'Communication' },
  { key: 'punctuality', label: 'Punctuality' },
  { key: 'valueForMoney', label: 'Value for Money' },
  { key: 'clarityOfGuidance', label: 'Clarity of Guidance' },
  { key: 'professionalism', label: 'Professionalism' },
];
const ALLOWED_CATEGORY_KEYS = new Set(CATEGORY_DEFINITIONS.map((item) => item.key));
const CATEGORY_POINTS = { Poor: 1, Average: 2, Good: 3, Excellent: 4 };
const ALLOWED_CATEGORY_LABELS = new Set(Object.keys(CATEGORY_POINTS));

function parseJsonObject(raw) {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

function scoreToCategoryLabel(avgScore) {
  if (avgScore === null) return null;
  if (avgScore < 1.5) return 'Poor';
  if (avgScore < 2.5) return 'Average';
  if (avgScore < 3.5) return 'Good';
  return 'Excellent';
}

function computeCategoryInsights(stats) {
  return CATEGORY_DEFINITIONS.map(({ key, label }) => {
    let sum = 0;
    let count = 0;
    for (const row of stats) {
      const ratings = parseJsonObject(row.categoryRatings);
      const pts = CATEGORY_POINTS[ratings?.[key]];
      if (pts) {
        sum += pts;
        count += 1;
      }
    }
    const avgScore = count > 0 ? Number((sum / count).toFixed(2)) : null;
    return {
      key,
      label,
      count,
      avgScore,
      maxScore: 4,
      ratingLabel: scoreToCategoryLabel(avgScore),
    };
  });
}

function computeNpsSummary(stats) {
  const validScores = stats
    .map((row) => row.recommendationScore)
    .filter((score) => Number.isInteger(score) && score >= 0 && score <= 10);
  const totalResponses = validScores.length;
  let promotersCount = 0;
  let passivesCount = 0;
  let detractorsCount = 0;
  let sum = 0;

  for (const score of validScores) {
    sum += score;
    if (score >= 9) promotersCount += 1;
    else if (score >= 7) passivesCount += 1;
    else detractorsCount += 1;
  }

  return {
    totalResponses,
    promotersCount,
    passivesCount,
    detractorsCount,
    promotersPercent: totalResponses > 0 ? Math.round((promotersCount / totalResponses) * 100) : 0,
    passivesPercent: totalResponses > 0 ? Math.round((passivesCount / totalResponses) * 100) : 0,
    detractorsPercent: totalResponses > 0 ? Math.round((detractorsCount / totalResponses) * 100) : 0,
    npsPercent: totalResponses > 0 ? Math.round(((promotersCount - detractorsCount) / totalResponses) * 100) : null,
    avgRecommendationScore: totalResponses > 0 ? Number((sum / totalResponses).toFixed(2)) : null,
  };
}

const fail = (status, message) => Object.assign(new Error(message), { status });

function normalizeCategoryRatings(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw fail(422, 'Category ratings must be an object');
  }
  const cleaned = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!ALLOWED_CATEGORY_KEYS.has(key)) {
      throw fail(422, 'Invalid category rating key');
    }
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string' || !ALLOWED_CATEGORY_LABELS.has(value)) {
      throw fail(422, 'Category rating must be Poor, Average, Good, or Excellent');
    }
    cleaned[key] = value;
  }
  return Object.keys(cleaned).length > 0 ? cleaned : null;
}

function normalizeRecommendationScore(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (!Number.isInteger(raw) || raw < 0 || raw > 10) {
    throw fail(422, 'Recommendation score must be an integer from 0 to 10');
  }
  return raw;
}

function sameCategoryRatings(existingValue, nextValue) {
  const a = existingValue && typeof existingValue === 'object' ? existingValue : null;
  const b = nextValue && typeof nextValue === 'object' ? nextValue : null;
  if (!a && !b) return true;
  if (!a || !b) return false;
  const keysA = Object.keys(a).filter((k) => a[k] !== undefined && a[k] !== null);
  const keysB = Object.keys(b).filter((k) => b[k] !== undefined && b[k] !== null);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => a[key] === b[key]);
}

function extractSeekerProfessionalTitle(onboardingMetadata) {
  let metadata = onboardingMetadata;
  if (typeof metadata === 'string') {
    try {
      metadata = JSON.parse(metadata);
    } catch {
      return null;
    }
  }
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const raw = metadata.professionalTitle;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}
export const reviewAction = (handler) => async (req, res) => {
  try { await handler(req, res); }
  catch (error) {
    if (!error.status) console.error('Review operation failed:', error.message);
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to process review' });
  }
};

export async function getBookingReview(req, res) {
  const booking = await Booking.findOne({ where: { id: req.params.bookingId, seekerId: req.user.id } });
  if (!booking) throw fail(404, 'Booking not found');
  let review;
  try {
    review = await BookingReview.findOne({ where: { bookingId: booking.id } });
  } catch (error) {
    if (error?.original?.code === 'ER_BAD_FIELD_ERROR' || error?.parent?.code === 'ER_BAD_FIELD_ERROR') {
      review = await BookingReview.findOne({
        where: { bookingId: booking.id },
        attributes: ['id', 'bookingId', 'seekerId', 'expertId', 'rating', 'comment', 'reply', 'repliedAt', 'createdAt', 'updatedAt'],
      });
    } else {
      throw error;
    }
  }
  res.json({ review, canReview: booking.status === 'completed' && !review });
}

export async function submitReview(req, res) {
  const { rating, comment = '' } = req.body;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw fail(422, 'Select a rating from 1 to 5');
  if (typeof comment !== 'string' || comment.trim().length > 5000) throw fail(422, 'Review must be at most 5000 characters');
  const categoryRatings = normalizeCategoryRatings(req.body.categoryRatings);
  const recommendationScore = normalizeRecommendationScore(req.body.recommendationScore);
  const result = await seekerDb.transaction(async (transaction) => {
    const booking = await Booking.findOne({ where: { id: req.params.bookingId, seekerId: req.user.id }, transaction, lock: transaction.LOCK.UPDATE });
    if (!booking) throw fail(404, 'Booking not found');
    if (booking.status !== 'completed') throw fail(409, 'Only completed sessions can be reviewed');
    const existing = await BookingReview.findOne({ where: { bookingId: booking.id }, transaction });
    if (existing) {
      if (
        existing.rating !== rating ||
        existing.comment !== comment.trim() ||
        !sameCategoryRatings(existing.categoryRatings ?? null, categoryRatings) ||
        (existing.recommendationScore ?? null) !== recommendationScore
      ) {
        throw fail(409, 'You have already reviewed this session');
      }
      return { review: existing, created: false, creditsAwarded: 0 };
    }
    const review = await BookingReview.create({
      bookingId: booking.id,
      seekerId: booking.seekerId,
      expertId: booking.expertId,
      rating,
      comment: comment.trim(),
      categoryRatings,
      recommendationScore,
    }, { transaction });
    const seeker = await Seeker.findByPk(booking.seekerId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!seeker) throw fail(404, 'Seeker not found');
    const balanceAfter = Number(seeker.credits || 0) + 15;
    await SeekerCreditTransaction.create({
      seekerId: seeker.id, amount: 15, balanceAfter, type: 'credit',
      source: 'booking_review', reference: booking.id,
      description: 'Reward for reviewing a completed session',
      metadata: { bookingId: booking.id, reviewId: review.id },
    }, { transaction });
    await seeker.update({ credits: balanceAfter }, { transaction });
    return { review, created: true, creditsAwarded: 15, creditBalance: balanceAfter };
  });
  if (result.created) void sendNotification({ recipientType: 'expert', recipientId: result.review.expertId,
    eventType: 'review.created', dedupeKey: `review:${result.review.id}`, title: 'New session review',
    body: `A seeker rated your session ${rating}/5.`, href: '/expert/reviews/', data: { reviewId: result.review.id, bookingId: result.review.bookingId },
  }).catch((error) => console.error('Review notification failed:', error.message));
  res.status(result.created ? 201 : 200).json({ review: result.review, creditsAwarded: result.creditsAwarded, ...(result.creditBalance !== undefined ? { creditBalance: result.creditBalance } : {}) });
}

export async function expertReviews(req, res) {
  const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(req.query.limit) || 20)));
  const where = { expertId: req.user.id };
  if (req.query.filter === 'needsReply') where.reply = null;
  if (req.query.filter === 'fiveStar') where.rating = 5;
  if (req.query.filter === 'recent') where.createdAt = { [Op.gte]: new Date(Date.now() - 30 * 86400000) };
  const { rows, count } = await BookingReview.findAndCountAll({
    where,
    include: [{ model: Booking, as: 'booking', attributes: ['subject', 'consultationType'] }],
    order: req.query.sort === 'highest'
      ? [['rating', 'DESC'], ['createdAt', 'DESC']]
      : req.query.sort === 'lowest'
        ? [['rating', 'ASC'], ['createdAt', 'DESC']]
        : [['createdAt', 'DESC']],
    limit,
    offset: (page - 1) * limit,
  });
  const seekers = await Seeker.findAll({
    where: { id: { [Op.in]: rows.map((row) => row.seekerId) } },
    attributes: ['id', 'fullName', 'profilePhotoSrc', 'onboardingMetadata'],
  });
  const seekersById = new Map(seekers.map((seeker) => [seeker.id, seeker]));
  const stats = await BookingReview.findAll({
    where: { expertId: req.user.id },
    attributes: ['rating', 'categoryRatings', 'recommendationScore', 'createdAt', 'repliedAt'],
  });
  const total = stats.length;
  const replied = stats.filter((item) => item.repliedAt);
  const categoryInsights = computeCategoryInsights(stats);
  const npsSummary = computeNpsSummary(stats);
  res.json({
    items: rows.map((row) => {
      const json = typeof row.toJSON === 'function' ? row.toJSON() : { ...row };
      const seeker = seekersById.get(row.seekerId);
      const fullName = seeker?.fullName || 'Seeker';
      const profilePhotoSrc = seeker?.profilePhotoSrc || null;
      const professionalTitle = extractSeekerProfessionalTitle(seeker?.onboardingMetadata);
      return {
        ...json,
        categoryRatings: json.categoryRatings ?? row.categoryRatings ?? null,
        recommendationScore: json.recommendationScore ?? row.recommendationScore ?? null,
        clientName: fullName,
        clientAvatar: profilePhotoSrc,
        clientProfessionalTitle: professionalTitle,
        sessionTitle: row.booking?.subject || json.booking?.subject || 'Consultation',
        consultationType: row.booking?.consultationType || json.booking?.consultationType || null,
        seeker: {
          id: row.seekerId,
          fullName,
          profilePhotoSrc,
          professionalTitle,
        },
      };
    }),
    pagination: { page, limit, total: count, pages: Math.ceil(count / limit) },
    summary: { totalReviews: total, overallRating: total ? Number((stats.reduce((sum, row) => sum + row.rating, 0) / total).toFixed(1)) : 0,
      needsReply: total - replied.length,
      responseRatePercent: total ? Math.round(replied.length / total * 100) : 0,
      recommendationPercent: npsSummary.npsPercent,
      avgReplyTimeHours: replied.length ? Number((replied.reduce((sum, row) => sum + (new Date(row.repliedAt) - new Date(row.createdAt)) / 3600000, 0) / replied.length).toFixed(1)) : 0,
      starDistribution: [5, 4, 3, 2, 1].map((stars) => { const count = stats.filter((row) => row.rating === stars).length; return { stars, count, percent: total ? Math.round(count / total * 100) : 0 }; }),
    },
    categoryInsights,
    npsSummary,
    trend: stats.map((row) => ({ rating: row.rating, createdAt: row.createdAt })),
  });
}

export async function replyToReview(req, res) {
  const text = req.body.reply;
  if (typeof text !== 'string' || !text.trim() || text.trim().length > 5000) throw fail(422, 'Reply must contain 1 to 5000 characters');
  const review = await BookingReview.findOne({ where: { id: req.params.reviewId, expertId: req.user.id } });
  if (!review) throw fail(404, 'Review not found');
  await review.update({ reply: text.trim(), repliedAt: review.repliedAt || new Date() });
  void sendNotification({ recipientType: 'seeker', recipientId: review.seekerId, eventType: 'review.replied', dedupeKey: `review.reply:${review.id}`,
    title: 'Expert replied to your review', body: 'Your expert has responded to your session feedback.', href: `/seeker/bookings/${review.bookingId}/`, data: { bookingId: review.bookingId },
  }).catch((error) => console.error('Review reply notification failed:', error.message));
  res.json({ review });
}
