import { getToken } from './api';
import { handleExpertApiUnauthorized } from './expertIdleSession';
import { publicApiBase } from './publicApiBase';

export type ExpertQualityKey =
  | 'expertise'
  | 'communication'
  | 'punctuality'
  | 'valueForMoney'
  | 'clarityOfGuidance'
  | 'professionalism';

export type ExpertQualityOption = 'Poor' | 'Average' | 'Good' | 'Excellent';

export type ExpertCategoryRatings = Partial<Record<ExpertQualityKey, ExpertQualityOption>>;

export type ReviewFeedbackDetails = {
  categoryRatings?: ExpertCategoryRatings | null;
  recommendationScore?: number | null;
};

export type SessionReviewSeeker = {
  id: string;
  fullName: string;
  profilePhotoSrc: string | null;
  professionalTitle: string | null;
};

export type SessionReview = {
  id: string;
  bookingId: string;
  rating: number;
  comment: string;
  categoryRatings?: ExpertCategoryRatings | null;
  recommendationScore?: number | null;
  createdAt: string;
  reply: string | null;
  repliedAt: string | null;
  clientName?: string;
  clientAvatar?: string | null;
  clientProfessionalTitle?: string | null;
  sessionTitle?: string;
  consultationType?: string | null;
  seeker?: SessionReviewSeeker;
};

export type CategoryInsightItem = {
  key: ExpertQualityKey;
  label: string;
  count: number;
  avgScore: number | null;
  maxScore: number;
  ratingLabel: ExpertQualityOption | null;
};

export type NpsSummary = {
  totalResponses: number;
  promotersCount: number;
  passivesCount: number;
  detractorsCount: number;
  promotersPercent: number;
  passivesPercent: number;
  detractorsPercent: number;
  npsPercent: number | null;
  avgRecommendationScore: number | null;
};

export type ExpertReviewResponse = {
  items: SessionReview[];
  pagination: { page: number; limit: number; total: number; pages: number };
  summary: {
    totalReviews: number;
    needsReply: number;
    overallRating: number;
    responseRatePercent: number;
    recommendationPercent?: number | null;
    avgReplyTimeHours: number;
    starDistribution: { stars: number; count: number; percent: number }[];
  };
  categoryInsights?: CategoryInsightItem[];
  npsSummary?: NpsSummary;
  trend: { rating: number; createdAt: string }[];
};

export function resolveReviewAvatarUrl(avatar?: string | null): string {
  const raw = typeof avatar === 'string' ? avatar.trim() : '';
  if (!raw) return '/assets/img/profile-placeholder.svg';
  if (raw.startsWith('/uploads/')) {
    return `${publicApiBase()}${raw}`;
  }
  return raw;
}

async function request<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const response = await fetch(`${publicApiBase()}/api/${path}`, {
    method,
    headers: { Authorization: `Bearer ${getToken() || ''}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (path.startsWith('expert/')) {
      handleExpertApiUnauthorized(response.status, typeof data?.code === 'string' ? data.code : undefined);
    }
    throw new Error(data.message || 'Unable to process review');
  }
  return data;
}

export const getBookingReview = (id: string) =>
  request<{ review: SessionReview | null; canReview: boolean }>(
    `seeker/bookings/${encodeURIComponent(id)}/review`,
  );

export const submitBookingReview = (
  id: string,
  rating: number,
  comment: string,
  details?: ReviewFeedbackDetails,
) =>
  request<{ review: SessionReview; creditsAwarded: number; creditBalance?: number }>(
    `seeker/bookings/${encodeURIComponent(id)}/review`,
    'POST',
    {
      rating,
      comment,
      ...(details?.categoryRatings !== undefined ? { categoryRatings: details.categoryRatings } : {}),
      ...(details?.recommendationScore !== undefined ? { recommendationScore: details.recommendationScore } : {}),
    },
  );

export const getExpertReviews = (page = 1, filter = 'all', sort = 'recent', limit = 20) =>
  request<ExpertReviewResponse>(
    `expert/reviews?page=${page}&limit=${limit}&filter=${encodeURIComponent(filter)}&sort=${encodeURIComponent(sort)}`,
  );

export const replyToReview = (id: string, reply: string) =>
  request<{ review: SessionReview }>(`expert/reviews/${encodeURIComponent(id)}/reply`, 'PUT', { reply });
