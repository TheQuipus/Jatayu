import crypto from 'crypto';
import { expertTimeOffSlots } from '../../utils/expertTimeOff.js';
import { Op, UniqueConstraintError } from 'sequelize';
import {
  Admin,
  Availability,
  Booking,
  BookingAuditLog,
  BookingFinancialSnapshot,
  BookingPayment,
  BookingPaymentStage,
  BookingRefund,
  Expert,
  FinancialAuditLog,
  ReconciliationException,
  Seeker,
  SeekerCreditTransaction,
  seekerDb,
} from '../../models/index.js';
import { getRazorpayClient } from '../../config/razorpay.js';
import { verifyRazorpayPaymentSignature } from '../payment/razorpayService.js';
import { getBookingRules } from '../../config/bookingRules.js';
import { getBookingCancellationConfig } from '../../config/bookingCancellation.js';
import {
  effectiveExpertLeadTimeMinutes,
  getExpertBookingPreferences,
} from '../../config/expertBookingPreferences.js';
import { getAgoraConfig, getAgoraSessionAccess } from '../agoraService.js';
import { sendNotification } from '../notificationService.js';
import { triggerNotification } from '../../utils/templateNotificationService.js';
import {
  cancelBookingExternalCalendars,
  syncBookingToExternalCalendars,
} from '../expertCalendarService.js';
import { creditWalletFromRazorpay } from './seekerWalletService.js';
import {
  CANCELLATION_REASON_LABELS,
  SEEKER_CANCEL_REASON_CODES,
  calculateCancellationPolicy,
} from '../bookingCancellationPolicy.js';
import {
  DEFAULT_BOOKING_POKE_CONFIG,
  getBookingPokeConfig,
} from '../../config/bookingPokes.js';
import defaultDiscountService from '../discount/discountService.js';
import defaultSessionTypeService from '../admin/sessionTypeService.js';
import defaultTaxService from '../admin/taxService.js';
import defaultCommissionService from '../admin/commissionService.js';
import defaultCategoryService from '../admin/categoryService.js';
import {
  allocateMultiStagePayments,
  calculateBookingFinancials,
} from '../financial/financialCalculationEngine.js';
import {
  applyRefundToSnapshot,
  createImmutableBookingSnapshot,
  recogniseBookingGmv,
} from '../financial/financialSnapshotService.js';

const ACTIVE_BOOKING_STATUSES = ['payment_pending', 'payment_verified', 'awaiting_expert', 'confirmed'];
const SLOT_DURATION_MINUTES = 30;
const BOOKING_EXPIRY_MINUTES = 15;
const SUPPORTED_TYPES = new Set(['text', 'video', 'shoutout', 'group']);

function parseJson(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

const TYPE_ALIASES = {
  written: 'text',
  chat: 'text',
  live: 'group',
};

function normalizeType(value) {
  if (typeof value !== 'string') return '';
  const normalized = value.trim().toLowerCase();
  return TYPE_ALIASES[normalized] || normalized;
}

function parseTime(value) {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 1 || hour > 12 || minute < 0 || minute > 59) return null;
  if (match[3].toUpperCase() === 'PM' && hour !== 12) hour += 12;
  if (match[3].toUpperCase() === 'AM' && hour === 12) hour = 0;
  return hour * 60 + minute;
}

function zonedParts(date, timezone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.map(({ type, value }) => [type, value]));
}

function isWithinExpertAvailability(expert, scheduledStartAt, durationMinutes = SLOT_DURATION_MINUTES) {
  const startMs = new Date(scheduledStartAt).getTime();
  const endMs = startMs + durationMinutes * 60000;
  if (expertTimeOffSlots(expert).some(({ startAt, endAt }) => startMs < Date.parse(endAt) && endMs > Date.parse(startAt))) return false;
  const timezone = expert.timezone || 'Asia/Kolkata';
  let parts;
  try { parts = zonedParts(scheduledStartAt, timezone); } catch { return false; }
  const weekday = parts.weekday.toLowerCase();
  const startMinute = Number(parts.hour) * 60 + Number(parts.minute);
  const endMinute = startMinute + durationMinutes;

  return (expert.availabilities || []).some((availability) => {
    const days = parseJson(availability.days, []);
    const from = parseTime(availability.fromTime);
    const to = parseTime(availability.toTime);
    return Array.isArray(days)
      && days.some((day) => String(day).toLowerCase().slice(0, 3) === weekday)
      && from !== null && to !== null
      && startMinute >= from && endMinute <= to;
  });
}

async function resolveApprovedExpert(identifier) {
  const include = [{ model: Availability, as: 'availabilities', required: false }];
  const direct = await Expert.findOne({ where: { id: identifier, status: 'approved' }, include }).catch(() => null);
  if (direct) return direct;

  const normalizedSlug = String(identifier || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const experts = await Expert.findAll({ where: { status: 'approved' }, include });
  return experts.find((expert) => expert.fullName
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') === normalizedSlug) || null;
}

function priceFor(expert, consultationType) {
  const targetType = normalizeType(consultationType);
  const prices = parseJson(expert.formatPrices, {});
  const entry = Object.entries(prices || {}).find(([key]) => normalizeType(key) === targetType);
  const rupees = Number(entry?.[1]);
  return Number.isFinite(rupees) && rupees > 0 ? Math.round(rupees * 100) : null;
}

function serializeBooking(booking, pokeConfig = DEFAULT_BOOKING_POKE_CONFIG) {
  const data = booking.toJSON();
  delete data.idempotencyKey;
  delete data.activeSlotKey;
  delete data.cancellationIdempotencyKey;
  delete data.expertCancellationNotes;
  data.payments = (data.payments || []).map(({ providerPayload, ...payment }) => payment);
  const refundStatus = data.payments[0]?.refundStatus || null;
  const pokeCount = Number(data.pokeCount || 0);
  const lastPokedAtMs = data.lastPokedAt ? new Date(data.lastPokedAt).getTime() : null;
  const pokeInitialAtMs = new Date(data.expertRequestedAt || data.createdAt).getTime()
    + pokeConfig.initialDelayMs;
  const pokeNextAtMs = lastPokedAtMs ? lastPokedAtMs + pokeConfig.cooldownMs : pokeInitialAtMs;
  return {
    ...data,
    refundStatus,
    poke: {
      count: pokeCount,
      maxCount: pokeConfig.maxCount,
      lastPokedAt: data.lastPokedAt || null,
      nextAllowedAt: new Date(pokeNextAtMs).toISOString(),
      canPoke: data.status === 'awaiting_expert'
        && pokeCount < pokeConfig.maxCount
        && Date.now() >= pokeNextAtMs,
    },
    amounts: {
      consultationFee: data.consultationFee,
      platformFee: data.platformFee,
      gst: data.gst,
      taxAmount: data.taxAmount ?? data.gst,
      taxName: data.taxName || null,
      taxPercentage: data.taxPercentage !== null && data.taxPercentage !== undefined ? Number(data.taxPercentage) : null,
      creditAmount: data.creditAmount,
      total: data.totalAmount,
      payable: data.payableAmount,
      currency: data.currency,
      unit: 'paise',
    },
  };
}

export async function pokeExpert(seekerId, bookingId) {
  const pokeConfig = await getBookingPokeConfig();
  return seekerDb.transaction(async (transaction) => {
    const booking = await Booking.findOne({
      where: { id: bookingId, seekerId }, transaction, lock: transaction.LOCK.UPDATE,
    });
    if (!booking) throw new Error('BOOKING_NOT_FOUND');
    if (booking.status !== 'awaiting_expert') throw new Error('BOOKING_NOT_AWAITING_EXPERT');
    if (Number(booking.pokeCount || 0) >= pokeConfig.maxCount) throw new Error('POKE_LIMIT_REACHED');

    const now = Date.now();
    const requestedAt = new Date(booking.expertRequestedAt || booking.createdAt).getTime();
    const nextAllowedAt = booking.lastPokedAt
      ? new Date(booking.lastPokedAt).getTime() + pokeConfig.cooldownMs
      : requestedAt + pokeConfig.initialDelayMs;
    if (now < nextAllowedAt) {
      const error = new Error('POKE_TOO_EARLY');
      error.nextAllowedAt = new Date(nextAllowedAt).toISOString();
      throw error;
    }

    booking.pokeCount = Number(booking.pokeCount || 0) + 1;
    booking.lastPokedAt = new Date(now);
    await booking.save({ transaction });
    return serializeBooking(booking, pokeConfig);
  });
}

export async function refundBookingCredits(
  booking,
  transaction,
  reason,
  creditsToRefund = booking.creditsUsed,
) {
  const amountToRefund = Math.min(
    Number(booking.creditsUsed || 0),
    Math.max(0, Math.floor(Number(creditsToRefund ?? booking.creditsUsed ?? 0))),
  );
  if (!amountToRefund) return;
  const seeker = await Seeker.findByPk(booking.seekerId, { transaction, lock: transaction.LOCK.UPDATE });
  if (!seeker) return;
  const reference = `${booking.id}:refund`;
  const existing = await SeekerCreditTransaction.findOne({
    where: { seekerId: booking.seekerId, source: 'booking_refund', reference },
    transaction,
  });
  if (existing) return;
  seeker.credits = Number(seeker.credits) + amountToRefund;
  await seeker.save({ transaction });
  await SeekerCreditTransaction.create({
    seekerId: seeker.id,
    amount: amountToRefund,
    balanceAfter: seeker.credits,
    type: 'credit',
    source: 'booking_refund',
    reference,
    description: amountToRefund < Number(booking.creditsUsed || 0)
      ? 'Partial booking credit refund'
      : 'Booking credit refund',
    metadata: {
      bookingId: booking.id,
      reason,
      creditsRefunded: amountToRefund,
      originalCreditsUsed: Number(booking.creditsUsed || 0),
    },
  }, { transaction });
}

export async function expirePendingBookings() {
  const expired = await Booking.findAll({
    where: { status: 'payment_pending', expiresAt: { [Op.lt]: new Date() } },
  });
  for (const candidate of expired) {
    await seekerDb.transaction(async (transaction) => {
      const booking = await Booking.findByPk(candidate.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!booking || booking.status !== 'payment_pending' || booking.expiresAt >= new Date()) return;
      booking.status = 'expired';
      booking.paymentStatus = 'expired';
      booking.activeSlotKey = null;
      await refundBookingCredits(booking, transaction, 'payment_timeout');
      await booking.save({ transaction });
    });
    if (candidate.discountId) {
      await defaultDiscountService.releaseDiscountUsage(candidate.id).catch(() => null);
    }
  }
}

export async function completeEndedBookings() {
  await Booking.update({ status: 'completed', activeSlotKey: null }, {
    where: {
      status: 'confirmed',
      scheduledEndAt: { [Op.lte]: new Date() },
    },
  });
}

export async function getExpertBookingOptions(expertIdentifier, from, days = 28) {
  const expert = await resolveApprovedExpert(expertIdentifier);
  if (!expert) return null;
  await expirePendingBookings();
  const start = from ? new Date(from) : new Date();
  if (Number.isNaN(start.getTime())) throw new Error('INVALID_FROM_DATE');
  const bookingRules = await getBookingRules();
  const preferences = getExpertBookingPreferences(expert);
  const effectiveDays = Math.min(days, preferences.advanceBookingWindowDays);
  const minimumLeadTimeMinutes = effectiveExpertLeadTimeMinutes(
    expert,
    bookingRules.minimumLeadTimeMinutes,
  );
  const end = new Date(start.getTime() + effectiveDays * 86400000);
  const occupied = await Booking.findAll({
    where: {
      expertId: expert.id,
      status: { [Op.in]: ACTIVE_BOOKING_STATUSES },
      scheduledStartAt: { [Op.gte]: start, [Op.lt]: end },
    },
    attributes: ['scheduledStartAt', 'scheduledEndAt'],
    order: [['scheduledStartAt', 'ASC']],
  });
  const rawPrices = parseJson(expert.formatPrices, {});
  const prices = {};
  for (const [key, val] of Object.entries(rawPrices || {})) {
    const canonical = normalizeType(key);
    if (canonical && prices[canonical] === undefined) {
      prices[canonical] = val;
    }
    if (prices[key] === undefined) {
      prices[key] = val;
    }
  }
  const sessionTypeLookup = await defaultSessionTypeService.buildSessionTypeLookup().catch(() => null);
  const formats = Array.from(new Set(
    (parseJson(expert.selectedFormats, []) || [])
      .map(normalizeType)
      .filter((type) => SUPPORTED_TYPES.has(type) && (!sessionTypeLookup || sessionTypeLookup.isBookable(type))),
  ));
  const discountMap = await defaultDiscountService.getPublicDiscountsForExperts([expert]).catch(() => new Map());
  const discountInfo = discountMap.get(expert.id) || { activeDiscount: null, serviceDiscounts: {} };
  return {
    expertId: expert.id,
    timezone: expert.timezone || 'Asia/Kolkata',
    slotDurationMinutes: SLOT_DURATION_MINUTES,
    minimumLeadTimeMinutes,
    advanceBookingWindowDays: preferences.advanceBookingWindowDays,
    autoAcceptBookings: preferences.autoAcceptBookings,
    allowInstantBookings: preferences.allowInstantBookings,
    formats,
    formatPrices: prices,
    sessionTypes: sessionTypeLookup ? sessionTypeLookup.supportedActive : undefined,
    activeDiscount: discountInfo.activeDiscount,
    serviceDiscounts: discountInfo.serviceDiscounts,
    availabilities: (expert.availabilities || []).map((item) => ({
      id: item.id,
      days: parseJson(item.days, []),
      fromTime: item.fromTime,
      toTime: item.toTime,
    })),
    occupiedSlots: [...expertTimeOffSlots(expert), ...occupied.map((item) => ({
      startAt: item.scheduledStartAt,
      endAt: item.scheduledEndAt,
    }))],
  };
}

export async function previewBookingDiscount(seekerId, input) {
  const consultationType = normalizeType(input.consultationType);
  const requestedDuration = input.durationMinutes === undefined
    ? SLOT_DURATION_MINUTES
    : Number(input.durationMinutes);
  if (!SUPPORTED_TYPES.has(consultationType)) throw new Error('INVALID_CONSULTATION_TYPE');
  const sessionTypeLookup = await defaultSessionTypeService.buildSessionTypeLookup().catch(() => null);
  if (sessionTypeLookup && !sessionTypeLookup.isBookable(consultationType)) {
    throw new Error('SESSION_TYPE_UNAVAILABLE');
  }
  if (!Number.isInteger(requestedDuration) || requestedDuration < 1 || requestedDuration > 360) {
    throw new Error('INVALID_BOOKING_DURATION');
  }
  const expert = await resolveApprovedExpert(input.expertId);
  if (!expert) throw new Error('EXPERT_NOT_FOUND');
  const perMinutePaise = priceFor(expert, consultationType);
  if (!perMinutePaise) throw new Error('FORMAT_NOT_OFFERED');

  const originalConsultationFee = perMinutePaise * requestedDuration;
  const discountResolution = await defaultDiscountService.resolveEligibleDiscountsForBooking({
    expert,
    consultationType,
    originalFeePaise: originalConsultationFee,
    seekerId: seekerId || null,
    couponCode: input.couponCode || input.discountCode || null,
    selectedDiscountId: input.selectedDiscountId || null,
    selectedDiscountIds: input.selectedDiscountIds || null,
  });

  const resolvedDiscount = discountResolution.selectedDiscount;
  const platformFee = Math.max(0, Number.parseInt(process.env.BOOKING_PLATFORM_FEE_PAISE || '0', 10) || 0);
  const { sessionTypeId, tax } = await defaultTaxService
    .resolveApplicableTaxForSessionType(consultationType)
    .catch(() => ({ sessionTypeId: null, tax: null }));

  const financials = calculateBookingFinancials({
    originalPricePaise: originalConsultationFee,
    quantity: 1,
    selectedDiscount: resolvedDiscount?.discount || null,
    discountAmountPaise: resolvedDiscount ? resolvedDiscount.discountAmountPaise : 0,
    customerChargesPaise: platformFee,
    taxConfig: tax ? { id: tax.taxConfigId, name: tax.taxName, percentage: tax.taxPercentage } : null,
    commissionConfig: null,
    currency: 'INR',
  });

  return {
    originalConsultationFee: financials.grossGmvPaise,
    discountAmount: financials.totalDiscountPaise,
    quipusDiscountAmount: financials.quipusDiscountPaise,
    expertDiscountAmount: financials.expertDiscountPaise,
    consultationFee: financials.netBookingValuePaise,
    platformFee: financials.customerChargesPaise,
    gst: financials.customerTaxPaise,
    taxAmount: financials.customerTaxPaise,
    taxName: financials.taxName,
    taxPercentage: financials.customerTaxRate,
    taxConfigId: financials.taxConfigId,
    sessionTypeId,
    taxableAmount: financials.taxableAmountPaise,
    totalAmount: financials.totalCustomerPayablePaise,
    availableDiscounts: discountResolution.availableDiscounts.map((item) => ({
      id: item.discount.id,
      name: item.discount.name,
      code: item.discount.code || null,
      source: item.discount.createdByRole,
      scope: item.discount.scope,
      discountType: item.discount.discountType,
      discountValue: Number(item.discount.discountValue),
      discountAmountPaise: item.discountAmountPaise,
      finalFeePaise: item.finalFeePaise,
      startDate: item.discount.startDate,
      endDate: item.discount.endDate,
      label: defaultDiscountService.formatDiscountBadgeLabel(item.discount),
    })),
    invalidSelectedDiscount: discountResolution.invalidSelectedDiscount || null,
    appliedDiscount: resolvedDiscount ? {
      id: resolvedDiscount.discount.id,
      name: resolvedDiscount.discount.name,
      code: resolvedDiscount.discount.code || null,
      source: resolvedDiscount.discount.createdByRole,
      scope: resolvedDiscount.discount.scope,
      discountType: resolvedDiscount.discount.discountType,
      discountValue: Number(resolvedDiscount.discount.discountValue),
      discountAmountPaise: resolvedDiscount.discountAmountPaise,
      label: defaultDiscountService.formatDiscountBadgeLabel(resolvedDiscount.discount),
    } : null,
  };
}

export async function createBookingOrder(seekerId, input) {
  const consultationType = normalizeType(input.consultationType);
  const requestedDuration = input.durationMinutes === undefined
    ? SLOT_DURATION_MINUTES
    : Number(input.durationMinutes);
  if (!SUPPORTED_TYPES.has(consultationType)) throw new Error('INVALID_CONSULTATION_TYPE');
  const sessionTypeLookup = await defaultSessionTypeService.buildSessionTypeLookup().catch(() => null);
  if (sessionTypeLookup && !sessionTypeLookup.isBookable(consultationType)) {
    throw new Error('SESSION_TYPE_UNAVAILABLE');
  }
  if (!input.expertId || !input.idempotencyKey || !input.subject?.trim() || !input.context?.trim()) {
    throw new Error('MISSING_BOOKING_FIELDS');
  }
  if (input.idempotencyKey.length > 100 || input.subject.trim().length > 255 || input.context.trim().length > 5000) {
    throw new Error('INVALID_BOOKING_FIELDS');
  }
  if (!Number.isInteger(requestedDuration) || requestedDuration < 1 || requestedDuration > 360) {
    throw new Error('INVALID_BOOKING_DURATION');
  }
  const startAt = new Date(input.scheduledStartAt);
  const expert = await resolveApprovedExpert(input.expertId);
  if (!expert) throw new Error('EXPERT_NOT_FOUND');
  const bookingRules = await getBookingRules();
  const preferences = getExpertBookingPreferences(expert);
  const effectiveLeadTimeMinutes = effectiveExpertLeadTimeMinutes(
    expert,
    bookingRules.minimumLeadTimeMinutes,
  );
  const now = Date.now();
  const earliestStartAt = now + effectiveLeadTimeMinutes * 60 * 1000;
  if (Number.isNaN(startAt.getTime())) {
    throw new Error('INVALID_BOOKING_TIME');
  }
  if (startAt.getTime() <= now) {
    const error = new Error('BOOKING_TIME_PASSED');
    error.serverNow = new Date(now).toISOString();
    error.minimumLeadTimeMinutes = effectiveLeadTimeMinutes;
    error.earliestStartAt = new Date(earliestStartAt).toISOString();
    throw error;
  }
  if (startAt.getTime() < earliestStartAt) {
    const error = new Error('BOOKING_LEAD_TIME_NOT_MET');
    error.serverNow = new Date(now).toISOString();
    error.minimumLeadTimeMinutes = effectiveLeadTimeMinutes;
    error.earliestStartAt = new Date(earliestStartAt).toISOString();
    throw error;
  }
  const latestStartAt = now + preferences.advanceBookingWindowDays * 86400000;
  if (startAt.getTime() >= latestStartAt) {
    const error = new Error('BOOKING_OUTSIDE_ADVANCE_WINDOW');
    error.advanceBookingWindowDays = preferences.advanceBookingWindowDays;
    error.latestStartAt = new Date(latestStartAt).toISOString();
    throw error;
  }
  const endAt = new Date(startAt.getTime() + requestedDuration * 60000);
  if (!isWithinExpertAvailability(expert, startAt, requestedDuration)) throw new Error('EXPERT_UNAVAILABLE');
  const perMinutePaise = priceFor(expert, consultationType);
  if (!perMinutePaise) throw new Error('FORMAT_NOT_OFFERED');
  const originalConsultationFee = perMinutePaise * requestedDuration;
  await expirePendingBookings();

  const existing = await Booking.findOne({ where: { seekerId, idempotencyKey: input.idempotencyKey }, include: ['payments'] });
  if (existing) return { booking: existing, payment: existing.payments?.[0], reused: true };

  const inputCouponCode = input.couponCode || input.discountCode || null;
  const inputSelectedDiscountId = input.selectedDiscountId || null;
  const inputSelectedDiscountIds = input.selectedDiscountIds || null;
  const discountResolution = await defaultDiscountService.resolveEligibleDiscountsForBooking({
    expert,
    consultationType,
    originalFeePaise: originalConsultationFee,
    seekerId,
    couponCode: inputCouponCode,
    selectedDiscountId: inputSelectedDiscountId,
    selectedDiscountIds: inputSelectedDiscountIds,
  }).catch((err) => {
    if (!inputCouponCode && !inputSelectedDiscountId && (err?.original?.code === 'ER_NO_SUCH_TABLE' || err?.name === 'SequelizeAccessDeniedError')) {
      return { availableDiscounts: [], suppressedAdminDiscounts: [], selectedDiscount: null, invalidSelectedDiscount: null };
    }
    throw err;
  });

  if (discountResolution.invalidSelectedDiscount) {
    const err = new Error(discountResolution.invalidSelectedDiscount.reason);
    err.statusCode = 409;
    err.code = discountResolution.invalidSelectedDiscount.reason;
    throw err;
  }

  const resolvedDiscount = discountResolution.selectedDiscount;
  const platformFee = Math.max(0, Number.parseInt(process.env.BOOKING_PLATFORM_FEE_PAISE || '0', 10) || 0);
  const { sessionTypeId, tax } = await defaultTaxService
    .resolveApplicableTaxForSessionType(consultationType)
    .catch(() => ({ sessionTypeId: null, tax: null }));
  const resolvedCommission = await defaultCommissionService.resolveApplicableCommission(expert.id);
  const paymentModel = input.paymentModel === 'multi_stage' ? 'multi_stage' : 'single';

  const baseFinancials = calculateBookingFinancials({
    originalPricePaise: originalConsultationFee,
    quantity: 1,
    selectedDiscount: resolvedDiscount?.discount || null,
    discountAmountPaise: resolvedDiscount ? resolvedDiscount.discountAmountPaise : 0,
    customerChargesPaise: platformFee,
    taxConfig: tax ? { id: tax.taxConfigId, name: tax.taxName, percentage: tax.taxPercentage } : null,
    commissionConfig: resolvedCommission,
    paymentModel,
    currency: 'INR',
  });

  const discountAmount = baseFinancials.totalDiscountPaise;
  const consultationFee = baseFinancials.netBookingValuePaise;
  const taxableAmount = baseFinancials.taxableAmountPaise;
  const taxAmount = baseFinancials.customerTaxPaise;
  const gst = taxAmount;
  const totalAmount = baseFinancials.totalCustomerPayablePaise;
  const commissionAmount = baseFinancials.platformCommissionPaise;

  const [catLookup, stLookup] = await Promise.all([
    defaultCategoryService.buildCategoryLookup({ includeInactive: true }).catch(() => null),
    sessionTypeLookup ? Promise.resolve(sessionTypeLookup) : defaultSessionTypeService.buildSessionTypeLookup({ includeInactive: true }).catch(() => null),
  ]);
  const resolvedCategory = expert.category ? catLookup?.findCategory(expert.category) : null;
  const resolvedSessionType = stLookup?.findSessionType(consultationType) || null;

  const creditValue = Math.max(1, Number.parseInt(process.env.SEEKER_CREDIT_VALUE_PAISE || '100', 10) || 100);
  const bookingId = crypto.randomUUID();

  if (resolvedDiscount) {
    await defaultDiscountService.reserveAndRecordDiscountUsage({
      discountId: resolvedDiscount.discount.id,
      seekerId,
      bookingId,
      expertId: expert.id,
      originalFeePaise: originalConsultationFee,
      discountAmountPaise: discountAmount,
      finalFeePaise: consultationFee,
    });
  }

  let booking;
  try {
    booking = await seekerDb.transaction(async (transaction) => {
      const seeker = await Seeker.findByPk(seekerId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!seeker) throw new Error('SEEKER_NOT_FOUND');
      const conflict = await Booking.findOne({
        where: {
          expertId: expert.id,
          status: { [Op.in]: ACTIVE_BOOKING_STATUSES },
          scheduledStartAt: { [Op.lt]: endAt },
          scheduledEndAt: { [Op.gt]: startAt },
        },
        transaction,
      });
      if (conflict) throw new Error('SLOT_UNAVAILABLE');

      const creditsUsed = input.useCredits
        ? Math.min(Number(seeker.credits), Math.floor(totalAmount / creditValue))
        : 0;
      const creditAmount = creditsUsed * creditValue;
      const payableAmount = totalAmount - creditAmount;
      const paidWithCredits = payableAmount === 0;
      const autoConfirmed = paidWithCredits && preferences.autoAcceptBookings;
      const created = await Booking.create({
        id: bookingId,
        seekerId,
        expertId: expert.id,
        activeSlotKey: `${expert.id}|${startAt.toISOString()}`,
        idempotencyKey: input.idempotencyKey,
        consultationType,
        sessionTypeId,
        subject: input.subject.trim(),
        context: input.context.trim(),
        scheduledStartAt: startAt,
        scheduledEndAt: endAt,
        timezone: expert.timezone || 'Asia/Kolkata',
        expertName: expert.fullName,
        expertProfessionalTitle: expert.professionalTitle,
        expertProfilePhotoSrc: expert.profilePhotoSrc,
        consultationFee,
        originalConsultationFee,
        discountId: resolvedDiscount ? resolvedDiscount.discount.id : null,
        discountName: resolvedDiscount ? resolvedDiscount.discount.name : null,
        discountCode: resolvedDiscount ? (resolvedDiscount.discount.code || null) : null,
        discountSource: resolvedDiscount ? resolvedDiscount.discount.createdByRole : null,
        discountScope: resolvedDiscount ? resolvedDiscount.discount.scope : null,
        discountType: resolvedDiscount ? resolvedDiscount.discount.discountType : null,
        discountValue: resolvedDiscount ? Number(resolvedDiscount.discount.discountValue) : null,
        discountAmount,
        platformFee,
        gst,
        taxConfigId: tax ? tax.taxConfigId : null,
        taxName: tax ? tax.taxName : null,
        taxPercentage: tax ? tax.taxPercentage : 0,
        taxableAmount,
        taxAmount,
        commissionConfigId: resolvedCommission.configId,
        commissionType: resolvedCommission.commissionType,
        commissionPercentage: resolvedCommission.percentage,
        commissionAmount,
        creditsUsed,
        creditAmount,
        totalAmount,
        payableAmount,
        status: paidWithCredits ? (autoConfirmed ? 'confirmed' : 'awaiting_expert') : 'payment_pending',
        paymentStatus: paidWithCredits ? 'paid_with_credits' : 'pending',
        expertRequestedAt: paidWithCredits ? new Date() : null,
        expertRespondedAt: autoConfirmed ? new Date() : null,
        confirmedAt: autoConfirmed ? new Date() : null,
        expiresAt: paidWithCredits ? null : new Date(Date.now() + BOOKING_EXPIRY_MINUTES * 60000),
      }, { transaction });

      if (creditsUsed > 0) {
        seeker.credits = Number(seeker.credits) - creditsUsed;
        await seeker.save({ transaction });
        await SeekerCreditTransaction.create({
          seekerId,
          amount: -creditsUsed,
          balanceAfter: seeker.credits,
          type: 'debit',
          source: 'booking',
          reference: bookingId,
          description: 'Credits applied to expert booking',
          metadata: { bookingId, creditValuePaise: creditValue },
        }, { transaction });
      }

      const finalSnapshotFinancials = {
        ...baseFinancials,
        creditsAppliedPaise: creditAmount,
        cashPayablePaise: payableAmount,
      };
      const snapshot = await createImmutableBookingSnapshot({
        bookingId: created.id,
        seekerId,
        expertId: expert.id,
        categoryId: resolvedCategory?.id || null,
        categoryName: resolvedCategory?.name || expert.category || null,
        sessionTypeId: resolvedSessionType?.id || sessionTypeId || consultationType,
        sessionTypeName: resolvedSessionType?.name || consultationType,
        consultationType,
        financials: finalSnapshotFinancials,
        actor: { role: 'seeker', id: seekerId },
        transaction,
      });

      if (paymentModel === 'multi_stage' && payableAmount > 0) {
        const weights = Array.isArray(input.stageWeightsBps) && input.stageWeightsBps.length > 0
          ? input.stageWeightsBps
          : [5000, 5000];
        const allocatedStages = allocateMultiStagePayments({
          totalPayablePaise: payableAmount,
          netBookingValuePaise: finalSnapshotFinancials.netBookingValuePaise,
          customerTaxPaise: finalSnapshotFinancials.customerTaxPaise,
          stageWeightsBps: weights,
          stageLabels: Array.isArray(input.stageLabels) ? input.stageLabels : [],
          currency: created.currency,
        });
        for (const st of allocatedStages) {
          await BookingPaymentStage.create({
            bookingId: created.id,
            snapshotId: snapshot.id,
            stageNumber: st.stageNumber,
            stageLabel: st.stageLabel,
            amountPaise: st.amountPaise,
            serviceComponentPaise: st.serviceComponentPaise,
            taxComponentPaise: st.taxComponentPaise,
            currency: st.currency,
            status: 'pending',
          }, { transaction });
        }
      }

      if (paidWithCredits) {
        await recogniseBookingGmv({
          bookingId: created.id,
          collectedAmountPaise: 0,
          transactionReference: `credits:${created.id}`,
          actor: { role: 'seeker', id: seekerId },
          externalTransaction: transaction,
        });
      }

      return created;
    });
  } catch (error) {
    if (resolvedDiscount) {
      await defaultDiscountService.releaseDiscountUsage(bookingId).catch(() => null);
    }
    if (error instanceof UniqueConstraintError) {
      const duplicate = await Booking.findOne({ where: { seekerId, idempotencyKey: input.idempotencyKey }, include: ['payments'] });
      if (duplicate) return { booking: duplicate, payment: duplicate.payments?.[0], reused: true };
      throw new Error('SLOT_UNAVAILABLE');
    }
    throw error;
  }

  if (booking.payableAmount === 0) {
    if (booking.status === 'confirmed') void syncBookingToExternalCalendars(booking).catch((error) => console.error('Calendar sync error:', error.message));
    return { booking, payment: null, reused: false };
  }

  let firstStage = null;
  if (paymentModel === 'multi_stage') {
    firstStage = await BookingPaymentStage.findOne({
      where: { bookingId: booking.id, stageNumber: 1 },
    });
  }
  const orderAmountPaise = firstStage ? Number(firstStage.amountPaise) : booking.payableAmount;

  try {
    const order = await getRazorpayClient().orders.create({
      amount: orderAmountPaise,
      currency: booking.currency,
      receipt: `booking_${booking.id.replace(/-/g, '').slice(0, 30)}`,
      notes: {
        bookingId: booking.id,
        seekerId,
        expertId: expert.id,
        ...(firstStage ? { stageId: firstStage.id, stageNumber: String(firstStage.stageNumber) } : {}),
      },
    });
    const payment = await BookingPayment.create({
      bookingId: booking.id,
      stageId: firstStage ? firstStage.id : null,
      paymentType: firstStage ? 'stage' : 'full',
      idempotencyKey: `${booking.id}:${firstStage ? `stage:${firstStage.stageNumber}` : 'full'}:${order.id}`,
      razorpayOrderId: order.id,
      amount: orderAmountPaise,
      currency: booking.currency,
      status: 'order_created',
      initiatedAt: new Date(),
      providerPayload: { order },
    });
    if (firstStage) {
      await firstStage.update({ status: 'initiated' });
    }
    return { booking, payment, reused: false };
  } catch (error) {
    await failBookingPayment(booking.id, { code: 'ORDER_CREATION_FAILED', description: error.message });
    throw new Error('PAYMENT_ORDER_FAILED');
  }
}

export async function verifyBookingPayment(seekerId, bookingId, input) {
  if (!input.razorpayOrderId || !input.razorpayPaymentId || !input.razorpaySignature) {
    throw new Error('MISSING_PAYMENT_FIELDS');
  }
  const booking = await Booking.findOne({ where: { id: bookingId, seekerId }, include: ['payments'] });
  if (!booking) throw new Error('BOOKING_NOT_FOUND');
  const payment = booking.payments.find((item) => item.razorpayOrderId === input.razorpayOrderId);
  if (!payment || payment.amount !== booking.payableAmount) throw new Error('PAYMENT_MISMATCH');
  if (!verifyRazorpayPaymentSignature({
    orderId: payment.razorpayOrderId,
    paymentId: input.razorpayPaymentId,
    signature: input.razorpaySignature,
  })) throw new Error('INVALID_PAYMENT_SIGNATURE');

  const providerPayment = await getRazorpayClient().payments.fetch(input.razorpayPaymentId);
  if (providerPayment.order_id !== payment.razorpayOrderId
    || Number(providerPayment.amount) !== payment.amount
    || providerPayment.currency !== payment.currency) throw new Error('PAYMENT_MISMATCH');
  payment.razorpayPaymentId = providerPayment.id;
  payment.status = 'verified';
  payment.verifiedAt = new Date();
  payment.paidAt = providerPayment.status === 'captured' ? new Date() : null;
  payment.providerPayload = { payment: providerPayment };
  await payment.save();
  if (providerPayment.status === 'captured') await confirmBookingPayment(booking.id, providerPayment.id, {
    orderId: payment.razorpayOrderId,
    paymentMethod: providerPayment.method || null,
  });
  else {
    booking.status = 'payment_verified';
    booking.paymentStatus = providerPayment.status;
    await booking.save();
  }
  return Booking.findByPk(booking.id, { include: ['payments'] });
}

export async function confirmBookingPayment(bookingId, paymentId, options = {}) {
  const { orderId = null, paymentMethod = null } = options;
  const pendingBooking = await Booking.findByPk(bookingId, { attributes: ['expertId'] });
  const expert = pendingBooking
    ? await Expert.findByPk(pendingBooking.expertId, { attributes: ['id', 'onboardingMetadata'] })
    : null;
  const autoAcceptBookings = getExpertBookingPreferences(expert).autoAcceptBookings;
  const booking = await seekerDb.transaction(async (transaction) => {
    const booking = await Booking.findByPk(bookingId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!booking || ['declined', 'cancelled'].includes(booking.status)) return booking;
    const paymentWhere = orderId ? { bookingId, razorpayOrderId: orderId } : { bookingId };
    const payment = await BookingPayment.findOne({ where: paymentWhere, transaction, lock: transaction.LOCK.UPDATE });
    if (!payment) return null;

    // Idempotency: if both payment and booking were already finalized, never double-recognise GMV or collection
    if (payment.status === 'paid' && ['awaiting_expert', 'confirmed'].includes(booking.status)) {
      return booking;
    }

    const paidAt = payment.paidAt || new Date();
    payment.status = 'paid';
    payment.razorpayPaymentId = paymentId || payment.razorpayPaymentId;
    if (paymentMethod) payment.paymentMethod = paymentMethod;
    payment.paidAt = paidAt;
    await payment.save({ transaction });

    if (payment.stageId) {
      const stage = await BookingPaymentStage.findByPk(payment.stageId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (stage && stage.status !== 'paid') {
        await stage.update({ status: 'paid', paidAt }, { transaction });
      }
    }

    if (!['awaiting_expert', 'confirmed'].includes(booking.status)) {
      booking.status = autoAcceptBookings ? 'confirmed' : 'awaiting_expert';
      booking.paymentStatus = 'paid';
      booking.expertRequestedAt = booking.expertRequestedAt || new Date();
      booking.expertRespondedAt = autoAcceptBookings ? (booking.expertRespondedAt || new Date()) : null;
      booking.confirmedAt = autoAcceptBookings ? (booking.confirmedAt || new Date()) : null;
      booking.expiresAt = null;
      await booking.save({ transaction });
    }

    await recogniseBookingGmv({
      bookingId: booking.id,
      collectedAmountPaise: payment.amount,
      transactionReference: payment.razorpayPaymentId || payment.razorpayOrderId || payment.id,
      actor: { role: 'system', id: null },
      externalTransaction: transaction,
    });

    await FinancialAuditLog.create({
      entityType: 'payment',
      entityId: payment.id,
      bookingId: booking.id,
      eventType: 'payment_succeeded',
      actorRole: 'system',
      actorId: null,
      reason: payment.stageId ? 'Stage payment confirmed' : 'Single payment confirmed',
      previousValues: { status: 'order_created' },
      updatedValues: { status: 'paid', amountPaise: Number(payment.amount), stageId: payment.stageId || null },
      transactionReference: payment.razorpayPaymentId || payment.razorpayOrderId,
      occurredAt: paidAt,
    }, { transaction });

    return booking;
  });
  if (booking?.status === 'awaiting_expert') {
    const seeker = await Seeker.findByPk(booking.seekerId, { attributes: ['fullName'] });
    await sendNotification({ recipientType: 'expert', recipientId: booking.expertId,
      eventType: 'booking.requested', dedupeKey: `booking.requested:${booking.id}`,
      title: 'New booking request', body: `${seeker?.fullName || 'A seeker'} requested a ${booking.consultationType} consultation.`,
      href: `/expert/requests/${booking.id}/`, data: { bookingId: booking.id } });
  } else if (booking?.status === 'confirmed') {
    const seeker = await Seeker.findByPk(booking.seekerId, { attributes: ['fullName'] });
    await Promise.all([
      sendNotification({ recipientType: 'expert', recipientId: booking.expertId,
        eventType: 'booking.confirmed', dedupeKey: `booking.auto_confirmed:expert:${booking.id}`,
        title: 'Booking automatically confirmed', body: `${seeker?.fullName || 'A seeker'} booked an available ${booking.consultationType} session.`,
        href: `/expert/requests/${booking.id}/`, data: { bookingId: booking.id } }),
      sendNotification({ recipientType: 'seeker', recipientId: booking.seekerId,
        eventType: 'booking.accepted', dedupeKey: `booking.auto_confirmed:seeker:${booking.id}`,
        title: 'Booking confirmed', body: 'Your booking was automatically accepted by the expert.',
        href: `/seeker/bookings/${booking.id}/`, data: { bookingId: booking.id } }),
    ]);
    void syncBookingToExternalCalendars(booking).catch((error) => console.error('Calendar sync error:', error.message));
  }
  return booking;
}

export async function failBookingPayment(bookingId, failure = {}) {
  const result = await seekerDb.transaction(async (transaction) => {
    const booking = await Booking.findByPk(bookingId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!booking || ['awaiting_expert', 'confirmed', 'declined', 'payment_failed'].includes(booking.status)) return booking;
    booking.status = 'payment_failed';
    booking.paymentStatus = 'failed';
    booking.activeSlotKey = null;
    const payment = await BookingPayment.findOne({ where: { bookingId }, transaction, lock: transaction.LOCK.UPDATE });
    if (payment) {
      payment.status = 'failed';
      payment.failureCode = failure.code || null;
      payment.failureDescription = failure.description || null;
      payment.providerPayload = failure.payload || payment.providerPayload;
      await payment.save({ transaction });
      if (payment.stageId) {
        await BookingPaymentStage.update(
          { status: 'failed' },
          { where: { id: payment.stageId }, transaction },
        );
      }
      await FinancialAuditLog.create({
        entityType: 'payment',
        entityId: payment.id,
        bookingId: booking.id,
        eventType: 'payment_failed',
        actorRole: 'system',
        actorId: null,
        reason: failure.description || failure.code || 'Payment failed',
        updatedValues: { status: 'failed', failureCode: failure.code || null },
        transactionReference: payment.razorpayOrderId,
        occurredAt: new Date(),
      }, { transaction });
    }
    await refundBookingCredits(booking, transaction, failure.code || 'payment_failed');
    await booking.save({ transaction });
    return booking;
  });
  await defaultDiscountService.releaseDiscountUsage(bookingId).catch(() => null);
  return result;
}

function refundReceipt(bookingId, failedRefundId = '') {
  const retrySuffix = failedRefundId ? `_${failedRefundId.slice(-6)}` : '';
  return `booking_refund_${bookingId.replace(/-/g, '').slice(0, 18)}${retrySuffix}`;
}

function refundState(providerStatus) {
  if (providerStatus === 'processed') return 'refunded';
  if (providerStatus === 'failed') return 'refund_failed';
  return 'refund_pending';
}

export async function applyBookingRefund(refundEntity) {
  if (!refundEntity?.id || !refundEntity.payment_id) return null;
  return seekerDb.transaction(async (transaction) => {
    const payment = await BookingPayment.findOne({
      where: {
        [Op.or]: [
          { razorpayRefundId: refundEntity.id },
          { razorpayPaymentId: refundEntity.payment_id },
        ],
      },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!payment) return null;
    if (payment.razorpayRefundId
      && payment.razorpayRefundId !== refundEntity.id
      && payment.refundStatus !== 'refund_failed') return payment;
    const booking = await Booking.findByPk(payment.bookingId, { transaction, lock: transaction.LOCK.UPDATE });
    const incomingStatus = refundState(refundEntity.status);
    const status = payment.refundStatus === 'refunded' ? 'refunded' : incomingStatus;
    const refundedAmount = Number(refundEntity.amount || payment.refundedAmount || payment.amount || 0);
    const isPartial = status === 'refunded'
      && refundedAmount > 0
      && refundedAmount < Number(payment.amount || 0);
    const bookingPaymentStatus = isPartial ? 'partially_refunded' : status;

    payment.razorpayRefundId = refundEntity.id;
    payment.refundStatus = status;
    payment.refundedAmount = refundedAmount;
    payment.refundRequestedAt = payment.refundRequestedAt || new Date();
    payment.refundedAt = status === 'refunded' ? (payment.refundedAt || new Date()) : null;
    payment.refundFailureCode = status === 'refund_failed' ? 'RAZORPAY_REFUND_FAILED' : null;
    payment.refundFailureDescription = status === 'refund_failed'
      ? 'Razorpay reported that the refund failed'
      : null;
    payment.status = bookingPaymentStatus;
    await payment.save({ transaction });

    // Record structured BookingRefund & apply to Net GMV only when refund succeeds
    const snapshot = await BookingFinancialSnapshot.findOne({
      where: { bookingId: payment.bookingId },
      transaction,
    });
    const totalPayableRef = snapshot ? Number(snapshot.totalCustomerPayablePaise || 0) : Number(payment.amount || 0);
    const taxRef = snapshot ? Number(snapshot.customerTaxPaise || 0) : 0;
    let refundedTaxPaise = 0;
    let refundedServicePaise = refundedAmount;
    if (totalPayableRef > 0 && taxRef > 0) {
      refundedTaxPaise = Math.min(refundedAmount, Math.round((refundedAmount * taxRef) / totalPayableRef));
      refundedServicePaise = Math.max(0, refundedAmount - refundedTaxPaise);
    }

    const mappedRefundStatus = status === 'refunded'
      ? 'success'
      : status === 'refund_failed'
        ? 'failed'
        : 'processing';

    let refundRecord = await BookingRefund.findOne({
      where: { gatewayRefundId: refundEntity.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const wasAlreadySuccess = refundRecord?.status === 'success';

    if (!refundRecord) {
      refundRecord = await BookingRefund.create({
        bookingId: payment.bookingId,
        paymentId: payment.id,
        gatewayRefundId: refundEntity.id,
        idempotencyKey: `refund:${refundEntity.id}`,
        refundType: isPartial ? 'partial' : 'full',
        totalRefundPaise: refundedAmount,
        refundedServiceValuePaise: refundedServicePaise,
        refundedCustomerTaxPaise: refundedTaxPaise,
        refundedChargesPaise: 0,
        currency: payment.currency || 'INR',
        status: mappedRefundStatus,
        completedAt: mappedRefundStatus === 'success' ? new Date() : null,
        failureReason: mappedRefundStatus === 'failed' ? 'Razorpay reported that the refund failed' : null,
        gatewayResponse: refundEntity,
      }, { transaction });
    } else {
      await refundRecord.update({
        status: wasAlreadySuccess ? 'success' : mappedRefundStatus,
        completedAt: mappedRefundStatus === 'success' ? (refundRecord.completedAt || new Date()) : refundRecord.completedAt,
        failureReason: mappedRefundStatus === 'failed' ? 'Razorpay reported that the refund failed' : refundRecord.failureReason,
        gatewayResponse: refundEntity,
      }, { transaction });
    }

    if (mappedRefundStatus === 'success' && !wasAlreadySuccess) {
      await applyRefundToSnapshot({
        bookingId: payment.bookingId,
        refundedServiceValuePaise: refundedServicePaise,
        refundedCustomerTaxPaise: refundedTaxPaise,
        refundedChargesPaise: 0,
        transactionReference: refundEntity.id,
        actor: { role: 'system', id: null },
        externalTransaction: transaction,
      });
    }

    if (booking && ['declined', 'cancelled'].includes(booking.status)) {
      booking.paymentStatus = bookingPaymentStatus;
      if (booking.status === 'cancelled') {
        booking.refundReviewStatus = status === 'refunded'
          ? 'completed'
          : status === 'refund_failed'
            ? 'review_required'
            : 'pending';
      }
      await booking.save({ transaction });
      if (booking.status === 'cancelled' && (status === 'refunded' || status === 'refund_failed')) {
        await BookingAuditLog.create({
          bookingId: booking.id,
          actorRole: 'system',
          actorId: null,
          action: status === 'refunded' ? 'refund.completed' : 'refund.failed',
          previousStatus: booking.status,
          newStatus: booking.status,
          reasonCode: status === 'refund_failed' ? 'RAZORPAY_REFUND_FAILED' : null,
          notes: status === 'refund_failed'
            ? 'Razorpay reported that the refund failed'
            : 'Razorpay refund processed',
          metadata: {
            paymentId: payment.id,
            razorpayRefundId: payment.razorpayRefundId,
            refundedAmount,
          },
        }, { transaction });
      }
    }
    return payment;
  });
}

export async function requestBookingRefund(bookingId, options = {}) {
  const { refundAmountPaise } = options;
  const claimed = await seekerDb.transaction(async (transaction) => {
    const payment = await BookingPayment.findOne({ where: { bookingId }, transaction, lock: transaction.LOCK.UPDATE });
    if (!payment || !payment.razorpayPaymentId || payment.amount <= 0) return null;
    const targetAmount = refundAmountPaise !== undefined && refundAmountPaise !== null
      ? Math.min(Number(payment.amount), Math.max(0, Math.round(Number(refundAmountPaise))))
      : Number(payment.amount);
    if (targetAmount <= 0) return null;
    if (payment.refundStatus === 'refunded'
      || (payment.razorpayRefundId && payment.refundStatus !== 'refund_failed')) {
      return { payment, targetAmount, skip: true };
    }
    const claimIsFresh = payment.refundStatus === 'refund_creating'
      && payment.refundRequestedAt
      && Date.now() - new Date(payment.refundRequestedAt).getTime() < 60_000;
    if (claimIsFresh) return { payment, targetAmount, skip: true };
    const failedRefundId = payment.refundStatus === 'refund_failed' ? payment.razorpayRefundId : null;
    if (failedRefundId) payment.razorpayRefundId = null;
    payment.refundStatus = 'refund_creating';
    payment.status = 'refund_pending';
    payment.refundRequestedAt = new Date();
    payment.refundFailureCode = null;
    payment.refundFailureDescription = null;
    await payment.save({ transaction });
    return { payment, targetAmount, failedRefundId, skip: false };
  });
  if (!claimed || claimed.skip) return claimed?.payment || null;

  const payment = claimed.payment;
  const targetAmount = claimed.targetAmount;
  const receipt = refundReceipt(bookingId, claimed.failedRefundId || '');
  try {
    const existingRefunds = await getRazorpayClient().payments.fetchMultipleRefund(payment.razorpayPaymentId, { count: 100 });
    const existing = existingRefunds.items?.find((refund) => (
      refund.status !== 'failed'
      && (refund.receipt === receipt || refund.notes?.bookingId === bookingId)
    ));
    const refund = existing || await getRazorpayClient().payments.refund(payment.razorpayPaymentId, {
      amount: targetAmount,
      speed: 'normal',
      receipt,
      notes: { bookingId, paymentRecordId: payment.id },
    });
    return applyBookingRefund({ ...refund, amount: refund.amount ?? targetAmount });
  } catch (error) {
    await seekerDb.transaction(async (transaction) => {
      const current = await BookingPayment.findByPk(payment.id, { transaction, lock: transaction.LOCK.UPDATE });
      const booking = await Booking.findByPk(bookingId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!current || current.razorpayRefundId) return;
      current.status = 'refund_failed';
      current.refundStatus = 'refund_failed';
      current.refundFailureCode = error.error?.code || error.code || 'REFUND_REQUEST_FAILED';
      current.refundFailureDescription = error.error?.description || error.message;
      await current.save({ transaction });
      if (booking && ['declined', 'cancelled'].includes(booking.status)) {
        booking.paymentStatus = 'refund_failed';
        if (booking.status === 'cancelled') {
          booking.refundReviewStatus = 'review_required';
          await BookingAuditLog.create({
            bookingId: booking.id,
            actorRole: 'system',
            actorId: null,
            action: 'refund.failed',
            previousStatus: booking.status,
            newStatus: booking.status,
            reasonCode: current.refundFailureCode,
            notes: current.refundFailureDescription,
            metadata: {
              paymentId: current.id,
              refundAmountPaise: targetAmount,
            },
          }, { transaction });
        }
        await booking.save({ transaction });
      }
    });
    return BookingPayment.findByPk(payment.id);
  }
}

export async function processBookingWebhook(payload) {
  const refundEntity = payload?.payload?.refund?.entity;
  if (['refund.created', 'refund.processed', 'refund.failed'].includes(payload.event)) {
    const payment = await applyBookingRefund(refundEntity);
    if (payment) {
      const booking = await Booking.findByPk(payment.bookingId);
      if (booking) await sendNotification({ recipientType: 'seeker', recipientId: booking.seekerId,
        eventType: `payment.${payment.refundStatus}`, dedupeKey: `payment.${payment.refundStatus}:${payment.id}`,
        title: payment.refundStatus === 'refunded' ? 'Refund completed' : payment.refundStatus === 'refund_failed' ? 'Refund needs attention' : 'Refund processing',
        body: payment.refundStatus === 'refunded' ? 'Your booking payment refund has been completed.' : payment.refundStatus === 'refund_failed' ? 'Your refund could not be completed automatically. Our team will review it.' : 'Your booking refund is being processed.',
        href: `/seeker/bookings/${booking.id}/`, data: { bookingId: booking.id, refundStatus: payment.refundStatus } });
    }
    return payment
      ? { processed: true }
      : { processed: false, reason: 'No booking payment matches this refund' };
  }
  const paymentEntity = payload?.payload?.payment?.entity;
  const orderEntity = payload?.payload?.order?.entity;
  const orderId = paymentEntity?.order_id || orderEntity?.id;
  const notes = paymentEntity?.notes || orderEntity?.notes || {};
  if (
    (payload.event === 'payment.captured' || payload.event === 'order.paid')
    && notes?.type === 'wallet_topup'
    && notes?.seekerId
    && paymentEntity?.id
  ) {
    await creditWalletFromRazorpay({
      seekerId: notes.seekerId,
      paymentId: paymentEntity.id,
      orderId,
      amountPaise: paymentEntity.amount,
      notes,
    });
    return { processed: true };
  }
  if (!orderId) return { processed: false, reason: 'No Razorpay order ID in event' };
  const payment = await BookingPayment.findOne({ where: { razorpayOrderId: orderId } });
  if (!payment) return { processed: false, reason: 'No booking payment matches this order' };
  if (payload.event === 'payment.captured' || payload.event === 'order.paid') {
    const gatewayAmount = paymentEntity?.amount ?? orderEntity?.amount_paid ?? orderEntity?.amount;
    const gatewayCurrency = String(paymentEntity?.currency || orderEntity?.currency || payment.currency || 'INR').toUpperCase();
    if (
      gatewayAmount !== undefined
      && gatewayAmount !== null
      && (Number(gatewayAmount) !== Number(payment.amount) || gatewayCurrency !== String(payment.currency).toUpperCase())
    ) {
      await ReconciliationException.create({
        exceptionType: 'collection_mismatch',
        severity: 'high',
        bookingId: payment.bookingId,
        paymentId: payment.id,
        description: `Webhook amount/currency (${gatewayCurrency} ${gatewayAmount}) mismatched expected (${payment.currency} ${payment.amount}).`,
        expectedAmountPaise: Number(payment.amount),
        actualAmountPaise: Number(gatewayAmount),
        status: 'open',
        metadata: { event: payload.event, orderId, paymentId: paymentEntity?.id || null },
      }).catch(() => null);
      return { processed: false, reason: 'Payment amount or currency mismatch' };
    }
    await confirmBookingPayment(payment.bookingId, paymentEntity?.id, {
      orderId,
      paymentMethod: paymentEntity?.method || null,
    });
    return { processed: true };
  }
  if (payload.event === 'payment.failed') {
    await failBookingPayment(payment.bookingId, {
      code: paymentEntity?.error_code || 'PAYMENT_FAILED',
      description: paymentEntity?.error_description,
      payload: { payment: paymentEntity },
    });
    const booking = await Booking.findByPk(payment.bookingId);
    if (booking) await sendNotification({ recipientType: 'seeker', recipientId: booking.seekerId,
      eventType: 'payment.failed', dedupeKey: `payment.failed:${payment.id}`, title: 'Booking payment failed',
      body: 'Your booking payment was not completed. You can try booking the slot again.', href: `/seeker/bookings/${booking.id}/`, data: { bookingId: booking.id } });
    return { processed: true };
  }
  return { processed: false, reason: `Event ${payload.event} does not change a booking` };
}

export async function listSeekerBookings(seekerId) {
  await Promise.all([expirePendingBookings(), completeEndedBookings()]);
  const bookings = await Booking.findAll({
    where: { seekerId }, include: ['payments'], order: [['createdAt', 'DESC']],
  });
  const pokeConfig = await getBookingPokeConfig();
  return Promise.all(bookings.map(async (booking) => ({
    ...serializeBooking(booking, pokeConfig),
    sessionAccess: await getAgoraSessionAccess(booking),
  })));
}

export async function getSeekerBooking(seekerId, bookingId) {
  await Promise.all([expirePendingBookings(), completeEndedBookings()]);
  const booking = await Booking.findOne({ where: { id: bookingId, seekerId }, include: ['payments'] });
  if (!booking) return null;
  return {
    ...serializeBooking(booking, await getBookingPokeConfig()),
    sessionAccess: await getAgoraSessionAccess(booking),
  };
}

function formatRupees(paise) {
  return `₹${(Number(paise || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function buildRefundSummaryText(booking, refundOutcome, walletOwner = 'your Jatayu Wallet') {
  if (refundOutcome === 'settlement_held') {
    return 'Financial settlement is held for manual review';
  }
  const parts = [];
  if (Number(booking.refundCashAmount || 0) > 0) {
    if (refundOutcome === 'retry_pending') {
      parts.push(`${formatRupees(booking.refundCashAmount)} gateway refund queued for manual review`);
    } else if (refundOutcome === 'completed') {
      parts.push(`${formatRupees(booking.refundCashAmount)} refunded to original payment method`);
    } else {
      parts.push(`${formatRupees(booking.refundCashAmount)} refund initiated to original payment method (5–7 business days)`);
    }
  }
  if (Number(booking.refundCreditsAmount || 0) > 0) {
    parts.push(`${booking.refundCreditsAmount} credits restored to ${walletOwner}`);
  }
  return parts.length ? parts.join(' and ') : 'No refund applicable under cancellation policy';
}

async function notifyAdminsRefundReviewRequired(booking, payment) {
  const admins = await Admin.findAll({ attributes: ['id'] });
  if (!admins.length) return;
  await Promise.allSettled(admins.map((admin) => sendNotification({
    recipientType: 'admin',
    recipientId: admin.id,
    eventType: 'payment.refund_review_required',
    dedupeKey: `payment.refund_review_required:${booking.id}:${admin.id}`,
    title: 'Booking refund needs manual review',
    body: `Razorpay refund failed for cancelled booking ${booking.id.slice(0, 8).toUpperCase()} (${formatRupees(booking.refundCashAmount)}).`,
    href: `/admin/users/`,
    data: {
      bookingId: booking.id,
      seekerId: booking.seekerId,
      expertId: booking.expertId,
      paymentId: payment?.id || null,
      refundCashAmount: booking.refundCashAmount,
      refundFailureCode: payment?.refundFailureCode || null,
    },
  })));
}

async function sendBookingCancellationNotifications(booking, { reasonCode, reasonNotes, refundOutcome }) {
  const [seeker, expert] = await Promise.all([
    Seeker.findByPk(booking.seekerId, { attributes: ['id', 'fullName', 'email', 'phone'] }),
    Expert.findByPk(booking.expertId, { attributes: ['id', 'fullName'] }),
  ]);
  const frontendBase = String(process.env.FRONTEND_URL || process.env.CORS_ORIGIN || 'https://jatayuconnect.in')
    .split(',')[0]
    .replace(/\/$/, '');
  const reasonLabel = CANCELLATION_REASON_LABELS[reasonCode] || reasonCode;
  const reasonDisplay = reasonNotes ? `${reasonLabel}: ${reasonNotes}` : reasonLabel;
  const refundSummary = buildRefundSummaryText(booking, refundOutcome);
  const scheduledAtText = new Date(booking.scheduledStartAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: booking.timezone || 'Asia/Kolkata',
  });

  const tasks = [
    sendNotification({
      recipientType: 'seeker',
      recipientId: booking.seekerId,
      eventType: 'booking.cancelled',
      dedupeKey: `booking.cancelled:seeker:${booking.id}`,
      title: 'Booking cancelled',
      body: `Your ${booking.consultationType} consultation with ${booking.expertName} was cancelled. ${refundSummary}.`,
      href: `/seeker/bookings/${booking.id}/`,
      data: {
        bookingId: booking.id,
        status: booking.status,
        refundOutcome,
        refundCashAmount: booking.refundCashAmount,
        refundCreditsAmount: booking.refundCreditsAmount,
      },
    }),
    sendNotification({
      recipientType: 'expert',
      recipientId: booking.expertId,
      eventType: 'booking.cancelled',
      dedupeKey: `booking.cancelled:expert:${booking.id}`,
      title: 'Booking cancelled by seeker',
      body: `${seeker?.fullName || 'A seeker'} cancelled the ${booking.consultationType} consultation scheduled for ${scheduledAtText}.`,
      href: `/expert/requests/${booking.id}/`,
      data: {
        bookingId: booking.id,
        status: booking.status,
        cancelledByRole: 'seeker',
      },
      templateTriggerKey: 'BOOKING_CANCELLED_EXPERT',
      templateData: {
        seeker_name: seeker?.fullName || 'A seeker',
        session_type: booking.consultationType,
        scheduled_at: scheduledAtText,
        reason: reasonDisplay,
        booking_link: `${frontendBase}/expert/requests/${booking.id}/`,
      },
    }),
  ];

  if (seeker?.email || seeker?.phone) {
    tasks.push(triggerNotification('BOOKING_CANCELLED_SEEKER', {
      email: seeker.email || null,
      phone: seeker.phone || null,
      name: seeker.fullName || 'there',
      data: {
        expert_name: expert?.fullName || booking.expertName,
        session_type: booking.consultationType,
        scheduled_at: scheduledAtText,
        refund_summary: refundSummary,
        reason: reasonDisplay,
        booking_link: `${frontendBase}/seeker/bookings/${booking.id}/`,
      },
    }));
  }

  await Promise.allSettled(tasks);
}

async function sendExpertCancellationNotifications(
  booking,
  { reasonCode, reasonNotes, refundOutcome, penaltyFlagged = false, minNoticeHours = 24 },
) {
  const [seeker, expert] = await Promise.all([
    Seeker.findByPk(booking.seekerId, { attributes: ['id', 'fullName', 'email', 'phone'] }),
    Expert.findByPk(booking.expertId, { attributes: ['id', 'fullName'] }),
  ]);
  const frontendBase = String(process.env.FRONTEND_URL || process.env.CORS_ORIGIN || 'https://jatayuconnect.in')
    .split(',')[0]
    .replace(/\/$/, '');
  const expertDisplayName = expert?.fullName || booking.expertName || 'your expert';
  const seekerDisplayName = seeker?.fullName || 'Client';
  const reasonLabel = CANCELLATION_REASON_LABELS[reasonCode] || reasonCode;
  const reasonDisplay = reasonNotes ? `${reasonLabel}: ${reasonNotes}` : reasonLabel;
  const seekerRefundSummary = buildRefundSummaryText(booking, refundOutcome);
  const expertRefundSummary = buildRefundSummaryText(booking, refundOutcome, "the seeker's Jatayu Wallet");
  const scheduledAtText = new Date(booking.scheduledStartAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: booking.timezone || 'Asia/Kolkata',
  });
  const lateNoticeWarning = penaltyFlagged
    ? `<p style="color: #b45309;"><strong>Late Cancellation Notice:</strong> This session was cancelled within ${minNoticeHours} hours of the scheduled start time and has been logged under platform reliability rules.</p>`
    : '';

  const tasks = [
    sendNotification({
      recipientType: 'seeker',
      recipientId: booking.seekerId,
      eventType: 'booking.cancelled',
      dedupeKey: `booking.cancelled:seeker:${booking.id}`,
      title: 'Session cancelled by expert',
      body: `${expertDisplayName} cancelled your ${booking.consultationType} consultation scheduled for ${scheduledAtText}. ${seekerRefundSummary}.`,
      href: `/seeker/bookings/${booking.id}/`,
      data: {
        bookingId: booking.id,
        status: booking.status,
        cancelledByRole: 'expert',
        refundOutcome,
        refundCashAmount: booking.refundCashAmount,
        refundCreditsAmount: booking.refundCreditsAmount,
      },
    }),
    sendNotification({
      recipientType: 'expert',
      recipientId: booking.expertId,
      eventType: 'booking.cancelled',
      dedupeKey: `booking.cancelled:expert:${booking.id}`,
      title: 'Session cancellation confirmed',
      body: `You cancelled your ${booking.consultationType} consultation with ${seekerDisplayName} scheduled for ${scheduledAtText}. ${expertRefundSummary}.`,
      href: `/expert/requests/${booking.id}/`,
      data: {
        bookingId: booking.id,
        status: booking.status,
        cancelledByRole: 'expert',
        penaltyFlagged: Boolean(penaltyFlagged),
      },
      templateTriggerKey: 'BOOKING_CANCELLED_BY_EXPERT_EXPERT',
      templateData: {
        seeker_name: seekerDisplayName,
        session_type: booking.consultationType,
        scheduled_at: scheduledAtText,
        refund_summary: expertRefundSummary,
        reason: reasonDisplay,
        late_notice_warning: lateNoticeWarning,
        booking_link: `${frontendBase}/expert/requests/${booking.id}/`,
      },
    }),
  ];

  if (seeker?.email || seeker?.phone) {
    tasks.push(triggerNotification('BOOKING_CANCELLED_BY_EXPERT_SEEKER', {
      email: seeker.email || null,
      phone: seeker.phone || null,
      name: seeker.fullName || 'there',
      data: {
        expert_name: expertDisplayName,
        session_type: booking.consultationType,
        scheduled_at: scheduledAtText,
        refund_summary: seekerRefundSummary,
        reason: reasonDisplay,
        booking_link: `${frontendBase}/seeker/bookings/${booking.id}/`,
      },
    }));
  }

  await Promise.allSettled(tasks);
}

async function sendAdminCancellationNotifications(
  booking,
  { reasonCode, seekerNotes = '', expertNotes = '', holdSettlementForReview = false, refundOutcome },
) {
  const [seeker, expert] = await Promise.all([
    Seeker.findByPk(booking.seekerId, { attributes: ['id', 'fullName', 'email', 'phone'] }),
    Expert.findByPk(booking.expertId, { attributes: ['id', 'fullName'] }),
  ]);
  const frontendBase = String(process.env.FRONTEND_URL || process.env.CORS_ORIGIN || 'https://jatayuconnect.in')
    .split(',')[0]
    .replace(/\/$/, '');
  const expertDisplayName = expert?.fullName || booking.expertName || 'the expert';
  const seekerDisplayName = seeker?.fullName || 'Client';
  const reasonLabel = CANCELLATION_REASON_LABELS[reasonCode] || reasonCode;
  const seekerNoteDisplay = seekerNotes?.trim() || reasonLabel;
  const expertNoteDisplay = expertNotes?.trim() || reasonLabel;
  const seekerRefundSummary = holdSettlementForReview
    ? 'Financial settlement is held for review by our team.'
    : buildRefundSummaryText(booking, refundOutcome);
  const expertRefundSummary = holdSettlementForReview
    ? 'Financial settlement for this booking is held for review by Jatayu Admin.'
    : buildRefundSummaryText(booking, refundOutcome, "the seeker's Jatayu Wallet");
  const scheduledAtText = new Date(booking.scheduledStartAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: booking.timezone || 'Asia/Kolkata',
  });

  const tasks = [
    sendNotification({
      recipientType: 'seeker',
      recipientId: booking.seekerId,
      eventType: 'booking.cancelled',
      dedupeKey: `booking.cancelled:seeker:${booking.id}`,
      title: 'Session cancelled by Jatayu Admin',
      body: `Your ${booking.consultationType} consultation with ${expertDisplayName} scheduled for ${scheduledAtText} was cancelled by Admin. ${seekerNoteDisplay} — ${seekerRefundSummary}`,
      href: `/seeker/bookings/${booking.id}/`,
      data: {
        bookingId: booking.id,
        status: booking.status,
        cancelledByRole: 'admin',
        holdSettlementForReview: Boolean(holdSettlementForReview),
        refundOutcome,
        refundCashAmount: booking.refundCashAmount,
        refundCreditsAmount: booking.refundCreditsAmount,
      },
    }),
    sendNotification({
      recipientType: 'expert',
      recipientId: booking.expertId,
      eventType: 'booking.cancelled',
      dedupeKey: `booking.cancelled:expert:${booking.id}`,
      title: 'Session cancelled by Jatayu Admin',
      body: `Jatayu Admin cancelled the ${booking.consultationType} consultation with ${seekerDisplayName} scheduled for ${scheduledAtText}. ${expertNoteDisplay} — ${expertRefundSummary}`,
      href: `/expert/requests/${booking.id}/`,
      data: {
        bookingId: booking.id,
        status: booking.status,
        cancelledByRole: 'admin',
        holdSettlementForReview: Boolean(holdSettlementForReview),
      },
      templateTriggerKey: 'BOOKING_CANCELLED_BY_ADMIN_EXPERT',
      templateData: {
        seeker_name: seekerDisplayName,
        session_type: booking.consultationType,
        scheduled_at: scheduledAtText,
        refund_summary: expertRefundSummary,
        reason: reasonLabel,
        admin_note: expertNoteDisplay,
        booking_link: `${frontendBase}/expert/requests/${booking.id}/`,
      },
    }),
  ];

  if (seeker?.email || seeker?.phone) {
    tasks.push(triggerNotification('BOOKING_CANCELLED_BY_ADMIN_SEEKER', {
      email: seeker.email || null,
      phone: seeker.phone || null,
      name: seeker.fullName || 'there',
      data: {
        expert_name: expertDisplayName,
        session_type: booking.consultationType,
        scheduled_at: scheduledAtText,
        refund_summary: seekerRefundSummary,
        reason: reasonLabel,
        admin_note: seekerNoteDisplay,
        booking_link: `${frontendBase}/seeker/bookings/${booking.id}/`,
      },
    }));
  }

  await Promise.allSettled(tasks);
}

export async function getSeekerCancellationPreview(seekerId, bookingId) {
  const booking = await Booking.findOne({ where: { id: bookingId, seekerId } });
  if (!booking) throw new Error('BOOKING_NOT_FOUND');
  const [config, agoraConfig] = await Promise.all([
    getBookingCancellationConfig(),
    getAgoraConfig(),
  ]);
  const policy = calculateCancellationPolicy({
    booking,
    now: new Date(),
    config,
    agoraConfig,
    actorRole: 'seeker',
  });
  return {
    bookingId: booking.id,
    status: booking.status,
    ...policy,
  };
}

export async function executeBookingCancellation({
  bookingWhere,
  actorRole,
  actorId,
  reasonCode,
  reasonNotes = '',
  expertReasonNotes = null,
  holdSettlementForReview = false,
  idempotencyKey = null,
}) {
  const [config, agoraConfig] = await Promise.all([
    getBookingCancellationConfig(),
    getAgoraConfig(),
  ]);

  let bookingId = bookingWhere.id;
  let reused = false;
  let needsGatewayRefund = false;
  let policy = null;
  const effectiveHoldSettlement = actorRole === 'admin' && Boolean(holdSettlementForReview);

  await seekerDb.transaction(async (transaction) => {
    const booking = await Booking.findOne({
      where: bookingWhere,
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!booking) throw new Error(actorRole === 'expert' ? 'REQUEST_NOT_FOUND' : 'BOOKING_NOT_FOUND');
    bookingId = booking.id;

    if (booking.status === 'cancelled') {
      if (booking.cancelledByRole === actorRole
        && (!idempotencyKey || booking.cancellationIdempotencyKey === idempotencyKey)) {
        reused = true;
        return;
      }
      throw new Error('BOOKING_ALREADY_CANCELLED');
    }

    policy = calculateCancellationPolicy({
      booking,
      now: new Date(),
      config,
      agoraConfig,
      actorRole,
      holdSettlementForReview: effectiveHoldSettlement,
    });
    if (!policy.eligible) {
      const error = new Error(policy.ineligibleReasonCode);
      error.cutoffAt = policy.cutoffAt;
      error.joinBeforeMinutes = policy.joinBeforeMinutes;
      error.policyMessage = policy.ineligibleMessage;
      throw error;
    }

    const previousStatus = booking.status;
    booking.status = 'cancelled';
    booking.activeSlotKey = null;
    booking.cancelledAt = new Date();
    booking.cancelledByRole = actorRole;
    booking.cancelledById = actorId;
    booking.cancellationReasonCode = reasonCode;
    booking.cancellationNotes = reasonNotes || null;
    booking.expertCancellationNotes = expertReasonNotes ?? null;
    booking.cancellationIdempotencyKey = idempotencyKey;
    booking.cancellationTier = policy.tier;
    booking.refundPercentage = effectiveHoldSettlement ? 0 : policy.refundPercentage;
    booking.refundCashAmount = effectiveHoldSettlement ? 0 : policy.refundCashPaise;
    booking.refundCreditsAmount = effectiveHoldSettlement ? 0 : policy.refundCredits;

    if (effectiveHoldSettlement) {
      booking.paymentStatus = 'refund_held';
      booking.refundReviewStatus = 'review_required';
    } else {
      if (policy.refundCredits > 0) {
        await refundBookingCredits(
          booking,
          transaction,
          actorRole === 'expert'
            ? 'expert_cancelled'
            : actorRole === 'admin'
              ? 'admin_cancelled'
              : 'seeker_cancelled',
          policy.refundCredits,
        );
      }

      if (policy.refundCashPaise > 0) {
        const payment = await BookingPayment.findOne({
          where: { bookingId: booking.id },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!payment?.razorpayPaymentId || !['paid', 'refund_pending'].includes(payment.status)) {
          throw new Error('PAYMENT_NOT_CAPTURED');
        }
        payment.status = 'refund_pending';
        payment.refundStatus = 'refund_pending';
        payment.refundRequestedAt = payment.refundRequestedAt || new Date();
        await payment.save({ transaction });
        booking.paymentStatus = 'refund_pending';
        booking.refundReviewStatus = 'pending';
        needsGatewayRefund = true;
      } else if (policy.refundCredits > 0) {
        booking.paymentStatus = policy.refundPercentage >= 100 ? 'refunded' : 'partially_refunded';
        booking.refundReviewStatus = 'completed';
      } else {
        booking.refundReviewStatus = 'not_applicable';
      }
    }

    await booking.save({ transaction });
    await BookingAuditLog.create({
      bookingId: booking.id,
      actorRole,
      actorId,
      action: 'booking.cancelled',
      previousStatus,
      newStatus: 'cancelled',
      reasonCode,
      notes: reasonNotes || null,
      metadata: {
        tier: policy.tier,
        refundPercentage: booking.refundPercentage,
        refundCashPaise: booking.refundCashAmount,
        refundCredits: booking.refundCreditsAmount,
        deductionPaise: policy.deductionPaise,
        idempotencyKey,
        ...(actorRole === 'expert' ? {
          minNoticeHours: policy.minNoticeHours,
          isLateCancellation: policy.isLateCancellation,
          penaltyFlagged: policy.penaltyFlagged,
        } : {}),
        ...(actorRole === 'admin' ? {
          holdSettlementForReview: effectiveHoldSettlement,
          expertNotes: expertReasonNotes || null,
        } : {}),
      },
    }, { transaction });
  });

  let refundPayment = null;
  if (needsGatewayRefund) {
    refundPayment = await requestBookingRefund(bookingId, {
      refundAmountPaise: policy.refundCashPaise,
    });
  }

  const refreshed = await Booking.findOne({
    where: bookingWhere,
    include: ['payments'],
  });

  let refundOutcome = 'not_applicable';
  if (refreshed.paymentStatus === 'refund_held') {
    refundOutcome = 'settlement_held';
  } else if (refreshed.refundReviewStatus === 'review_required' || refundPayment?.refundStatus === 'refund_failed') {
    refundOutcome = 'retry_pending';
  } else if (refreshed.refundReviewStatus === 'completed' || refundPayment?.refundStatus === 'refunded') {
    refundOutcome = 'completed';
  } else if (refreshed.refundReviewStatus === 'pending' || refundPayment?.refundStatus === 'refund_pending') {
    refundOutcome = 'pending';
  }

  if (!reused) {
    await defaultDiscountService.releaseDiscountUsage(bookingId).catch(() => null);
    if (refundOutcome === 'retry_pending') {
      void notifyAdminsRefundReviewRequired(refreshed, refundPayment).catch((error) => {
        console.error('Admin refund review alert error:', error.message);
      });
    }
    void cancelBookingExternalCalendars(refreshed).catch((error) => {
      console.error('Calendar cancel sync error:', error.message);
    });
    const notifyPromise = actorRole === 'admin'
      ? sendAdminCancellationNotifications(refreshed, {
        reasonCode,
        seekerNotes: reasonNotes,
        expertNotes: expertReasonNotes ?? '',
        holdSettlementForReview: effectiveHoldSettlement,
        refundOutcome,
      })
      : actorRole === 'expert'
        ? sendExpertCancellationNotifications(refreshed, {
          reasonCode,
          reasonNotes,
          refundOutcome,
          penaltyFlagged: policy?.penaltyFlagged,
          minNoticeHours: policy?.minNoticeHours,
        })
        : sendBookingCancellationNotifications(refreshed, {
          reasonCode,
          reasonNotes,
          refundOutcome,
        });
    void notifyPromise.catch((error) => {
      console.error('Cancellation notification error:', error.message);
    });
  }

  return {
    booking: refreshed,
    refundOutcome,
    reused,
    policy,
  };
}

export async function cancelSeekerBooking(seekerId, bookingId, input = {}) {
  const reasonCode = String(input.reasonCode || '').trim().toLowerCase();
  const reasonNotes = String(input.reasonNotes || '').trim();
  const idempotencyKey = input.idempotencyKey ? String(input.idempotencyKey).trim().slice(0, 100) : null;

  if (!SEEKER_CANCEL_REASON_CODES.has(reasonCode)) {
    throw new Error('INVALID_CANCEL_REASON');
  }
  if (reasonCode === 'other' && !reasonNotes) {
    throw new Error('CANCEL_NOTES_REQUIRED');
  }
  if (reasonNotes.length > 1000) {
    throw new Error('CANCEL_NOTES_TOO_LONG');
  }

  const pokeConfig = await getBookingPokeConfig();
  const { booking: refreshed, refundOutcome, reused } = await executeBookingCancellation({
    bookingWhere: { id: bookingId, seekerId },
    actorRole: 'seeker',
    actorId: seekerId,
    reasonCode,
    reasonNotes,
    idempotencyKey,
  });

  return {
    booking: {
      ...serializeBooking(refreshed, pokeConfig),
      sessionAccess: await getAgoraSessionAccess(refreshed),
    },
    refundOutcome,
    reused,
  };
}

export { serializeBooking };
