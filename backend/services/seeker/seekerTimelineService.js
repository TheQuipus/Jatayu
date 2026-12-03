import { Op } from 'sequelize';
import {
  Admin,
  Booking,
  BookingExtension,
  BookingPayment,
  BookingReview,
  SeekerCreditTransaction,
  SeekerLifecycleEvent,
  SupportTicket,
} from '../../models/index.js';
import { analyzeSeekerDropout } from '../../utils/seekerDropoutAnalysis.js';
export { recordSeekerLifecycleEvent } from './seekerLifecycleRecorder.js';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

function formatInr(paise) {
  const rupees = Number(paise || 0) / 100;
  return `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function formatCredits(amount) {
  const abs = Math.abs(Number(amount || 0));
  const sign = Number(amount || 0) >= 0 ? '+' : '-';
  return `${sign}${abs.toLocaleString('en-IN')} credit${abs === 1 ? '' : 's'}`;
}

function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toEpochMs(iso) {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function isMissingTableError(error) {
  const code = error?.parent?.code || error?.original?.code || error?.code;
  return code === 'ER_NO_SUCH_TABLE' || String(error?.message || '').includes("doesn't exist");
}

function mapLifecycleFilterGroup(category) {
  if (category === 'sessions') return 'sessions';
  if (category === 'wallet') return 'wallet';
  return 'account';
}

function buildOnboardingEvents(seekerData, creditTransactions = [], bookings = []) {
  const events = [];
  const analysis = analyzeSeekerDropout(seekerData);
  const seekerName = seekerData.fullName || 'Seeker';
  const actor = { id: seekerData.id, name: seekerName, role: 'Applicant' };

  const onboardingCreditTimestamps = new Map();
  let latestOnboardingCreditMs = 0;
  for (const rawTx of creditTransactions) {
    const tx = rawTx?.toJSON ? rawTx.toJSON() : rawTx;
    if (tx?.source === 'onboarding' && tx?.reference && tx?.createdAt) {
      const iso = toIso(tx.createdAt);
      if (iso) {
        onboardingCreditTimestamps.set(String(tx.reference), iso);
        const ms = toEpochMs(iso);
        if (ms > latestOnboardingCreditMs) latestOnboardingCreditMs = ms;
      }
    }
  }

  let earliestSessionMs = 0;
  for (const rawBooking of bookings) {
    const b = rawBooking?.toJSON ? rawBooking.toJSON() : rawBooking;
    const candidateMs = toEpochMs(toIso(b?.expertRequestedAt) || toIso(b?.createdAt));
    if (candidateMs > 0 && (earliestSessionMs === 0 || candidateMs < earliestSessionMs)) {
      earliestSessionMs = candidateMs;
    }
  }

  const baseCreatedIso = toIso(seekerData.createdAt);
  const baseCreatedMs = baseCreatedIso ? toEpochMs(baseCreatedIso) : Date.now() - 3600_000;
  const updatedIso = toIso(seekerData.updatedAt) || baseCreatedIso;
  const reviewCreditIso = onboardingCreditTimestamps.get('review') || null;
  const termsIso = toIso(seekerData.termsAcceptedAt);
  const onboardedIso = toIso(seekerData.onboardingCompletedAt);
  const totalSteps = analysis.steps.length || 6;

  let doneMs = 0;
  if (analysis.isComplete) {
    const candidateIso =
      reviewCreditIso ||
      termsIso ||
      onboardedIso ||
      (latestOnboardingCreditMs > 0 ? new Date(latestOnboardingCreditMs + 1000).toISOString() : null);

    doneMs = candidateIso
      ? toEpochMs(candidateIso)
      : (earliestSessionMs > 0
          ? Math.max(baseCreatedMs, earliestSessionMs - 60_000)
          : baseCreatedMs + totalSteps * 60_000);

    // Onboarding completion must precede sessions booked by the seeker even if
    // legacy data had onboardingCompletedAt backfilled/overwritten later.
    if (earliestSessionMs > 0 && doneMs >= earliestSessionMs) {
      const gap = Math.min(60_000, Math.max(1000, Math.floor((earliestSessionMs - baseCreatedMs) / 4)));
      doneMs = Math.max(baseCreatedMs, earliestSessionMs - gap);
    }
  }

  const endMs = analysis.isComplete ? doneMs : toEpochMs(updatedIso);
  const spanMs = Math.max(0, endMs - baseCreatedMs);
  const stepDeltaMs = spanMs > 0 ? Math.floor(spanMs / (totalSteps + 1)) : 60_000;

  if (baseCreatedIso) {
    const authProviders = [
      seekerData.googleId ? 'Google OAuth' : null,
      seekerData.linkedinId ? 'LinkedIn OAuth' : null,
    ].filter(Boolean);
    const verifiedParts = [
      seekerData.isEmailVerified ? `Email (${seekerData.email || 'linked'})` : null,
      seekerData.isPhoneVerified && seekerData.phone ? `Phone (${seekerData.phone})` : null,
      ...authProviders,
    ].filter(Boolean);

    const isVerified = verifiedParts.length > 0;
    events.push({
      id: `seeker:registered:${seekerData.id}`,
      phase: 'pre_approval',
      category: 'onboarding',
      filterGroup: 'onboarding',
      eventType: isVerified ? 'account_verified' : 'account_registered',
      title: isVerified ? 'Account Verified' : 'Account Registered',
      badgeLabel: isVerified ? 'VERIFIED' : 'REGISTERED',
      action: isVerified ? 'account_verified' : 'account_registered',
      timestamp: baseCreatedIso,
      actor,
      description: isVerified
        ? `Account registered and verified via ${verifiedParts.join(' & ')}.`
        : 'Seeker registered; OTP verification pending.',
    });
  }

  analysis.steps.forEach((step, idx) => {
    if (step.id === 'review' && analysis.isComplete) {
      return;
    }

    const exactTs = onboardingCreditTimestamps.get(step.id);
    const fallbackTs = new Date(baseCreatedMs + stepDeltaMs * (idx + 1)).toISOString();
    const stepTs = exactTs || fallbackTs;

    if (step.status === 'submitted') {
      events.push({
        id: `seeker:step:${step.id}:submitted`,
        phase: 'pre_approval',
        category: 'onboarding',
        filterGroup: 'onboarding',
        eventType: 'section_submitted',
        title: step.title,
        badgeLabel: 'SUBMITTED',
        action: 'section_submitted',
        timestamp: stepTs,
        actor,
        description: step.details || `Completed ${step.title}.`,
        sectionId: step.id,
      });
    } else if (step.status === 'skipped') {
      events.push({
        id: `seeker:step:${step.id}:skipped`,
        phase: 'pre_approval',
        category: 'onboarding',
        filterGroup: 'onboarding',
        eventType: 'section_skipped',
        title: step.title,
        badgeLabel: 'SKIPPED',
        action: 'section_skipped',
        timestamp: stepTs,
        actor,
        description: step.details || `Skipped ${step.title} during onboarding.`,
        sectionId: step.id,
      });
    }
  });

  if (analysis.isDropout && analysis.dropoutStep) {
    const dropoutTs = toIso(analysis.lastActiveAt) || updatedIso;
    if (dropoutTs) {
      events.push({
        id: `seeker:dropout:${analysis.dropoutStep}`,
        phase: 'pre_approval',
        category: 'onboarding',
        filterGroup: 'onboarding',
        eventType: 'dropout',
        title: analysis.dropoutStepTitle || analysis.dropoutStep,
        badgeLabel: 'DROPPED OUT',
        action: 'dropout',
        timestamp: dropoutTs,
        actor,
        description: `Seeker paused onboarding at ${analysis.dropoutStepTitle || analysis.dropoutStep} (${analysis.idleMinutes}m idle).`,
        sectionId: analysis.dropoutStep,
      });
    }
  }

  if (analysis.isComplete) {
    const doneTs = doneMs > 0 ? new Date(doneMs).toISOString() : (baseCreatedIso || updatedIso);
    if (doneTs) {
      events.push({
        id: `seeker:onboarding:completed:${seekerData.id}`,
        phase: 'approval',
        category: 'approval',
        filterGroup: 'onboarding',
        eventType: 'onboarding_completed',
        title: 'Onboarding Completed',
        badgeLabel: 'COMPLETED',
        action: 'onboarding_completed',
        timestamp: doneTs,
        actor,
        description: 'Seeker accepted terms, completed onboarding, and activated account.',
      });
    }
  }

  return events;
}

function buildCreditWalletEvents(creditTransactions = [], adminNameMap = new Map()) {
  const events = [];

  for (const raw of creditTransactions) {
    const tx = raw?.toJSON ? raw.toJSON() : raw;
    if (!tx?.id || !tx?.createdAt) continue;

    const amount = Number(tx.amount || 0);
    const createdIso = toIso(tx.createdAt);
    if (!createdIso) continue;

    const source = String(tx.source || '');
    const balanceNote = tx.balanceAfter !== undefined && tx.balanceAfter !== null
      ? ` Balance after: ${Number(tx.balanceAfter).toLocaleString('en-IN')} credits.`
      : '';

    let title = 'Wallet Transaction';
    let badgeLabel = amount >= 0 ? 'CREDITED' : 'DEBITED';
    let eventType = amount >= 0 ? 'wallet_credited' : 'wallet_debited';
    let actor = { name: 'Jatayu Credits', role: 'System' };

    if (source === 'onboarding') {
      title = 'Onboarding Credit Reward';
      badgeLabel = 'CREDITED';
      eventType = 'wallet_credited';
    } else if (source === 'booking_review') {
      title = 'Review Credit Reward';
      badgeLabel = 'CREDITED';
      eventType = 'wallet_credited';
    } else if (source === 'admin_adjustment') {
      title = 'Admin Added Credits';
      badgeLabel = 'ADMIN CREDIT';
      eventType = 'wallet_credited';
      const adminId = tx.metadata?.adminId;
      const adminName = (adminId && adminNameMap.get(adminId)) || 'Admin';
      actor = { id: adminId || null, name: adminName, role: 'Admin' };
    } else if (source === 'booking') {
      title = 'Credits Applied to Booking';
      badgeLabel = 'CREDITS USED';
      eventType = 'wallet_debited';
    } else if (source.includes('refund')) {
      title = 'Credits Refunded';
      badgeLabel = 'REFUNDED';
      eventType = 'wallet_refunded';
    }

    events.push({
      id: `credit:${tx.id}`,
      phase: 'post_approval',
      category: 'wallet',
      filterGroup: 'wallet',
      eventType,
      title,
      badgeLabel,
      action: eventType,
      timestamp: createdIso,
      actor,
      description: `${tx.description || title}.${balanceNote}`.trim(),
      amountDisplay: formatCredits(amount),
      amountTone: amount >= 0 ? 'positive' : 'negative',
      bookingId: tx.metadata?.bookingId || (source === 'booking' ? tx.reference : undefined),
    });
  }

  return events;
}

function buildBookingAndPaymentEvents(bookings = [], seekerName = 'Seeker') {
  const events = [];

  for (const raw of bookings) {
    const booking = raw?.toJSON ? raw.toJSON() : raw;
    if (!booking?.id) continue;

    const expertName = booking.expertName || 'Expert';
    const subject = booking.subject || '1-on-1 Consultation';
    const consultationType = booking.consultationType || 'consultation';
    const payment = Array.isArray(booking.payments) ? booking.payments[0] : null;
    const extension = booking.extension || null;
    const review = booking.review || null;
    const totalPaise = Number(booking.totalAmount || 0);
    const creditsUsed = Number(booking.creditsUsed || 0);

    const bookedIso = toIso(booking.expertRequestedAt) || toIso(booking.createdAt);
    if (bookedIso) {
      const creditSuffix = creditsUsed > 0 ? `, ${creditsUsed} credits used` : '';
      events.push({
        id: `booking:${booking.id}:booked`,
        phase: 'post_approval',
        category: 'sessions',
        filterGroup: 'sessions',
        eventType: 'session_booked',
        title: 'Session Booked',
        badgeLabel: 'BOOKED',
        action: 'session_booked',
        timestamp: bookedIso,
        actor: { id: booking.seekerId, name: seekerName, role: 'Seeker' },
        description: `Booked ${consultationType} session "${subject}" with ${expertName} (${formatInr(totalPaise)}${creditSuffix}).`,
        bookingId: booking.id,
        amountPaise: totalPaise > 0 ? -totalPaise : undefined,
      });
    }

    if (payment?.paidAt) {
      const paidIso = toIso(payment.paidAt);
      if (paidIso) {
        events.push({
          id: `payment:${payment.id || booking.id}:captured`,
          phase: 'post_approval',
          category: 'wallet',
          filterGroup: 'wallet',
          eventType: 'payment_captured',
          title: 'Payment Captured',
          badgeLabel: 'PAID',
          action: 'payment_captured',
          timestamp: paidIso,
          actor: { name: payment.provider || 'Razorpay', role: 'System' },
          description: `Paid ${formatInr(payment.amount)} for "${subject}" with ${expertName}.`,
          bookingId: booking.id,
          amountDisplay: formatInr(payment.amount),
          amountTone: 'neutral',
        });
      }
    }

    if (booking.confirmedAt || ['confirmed', 'completed'].includes(booking.status)) {
      const acceptedIso = toIso(booking.confirmedAt) || toIso(booking.expertRespondedAt) || toIso(booking.updatedAt);
      const isAutoAccepted = Boolean(
        booking.confirmedAt &&
        booking.expertRequestedAt &&
        Math.abs(toEpochMs(booking.confirmedAt) - toEpochMs(booking.expertRequestedAt)) <= 2000,
      );
      if (acceptedIso) {
        events.push({
          id: `booking:${booking.id}:accepted`,
          phase: 'post_approval',
          category: 'sessions',
          filterGroup: 'sessions',
          eventType: 'session_accepted',
          title: 'Session Accepted',
          badgeLabel: isAutoAccepted ? 'AUTO-ACCEPTED' : 'ACCEPTED',
          action: 'session_accepted',
          timestamp: acceptedIso,
          actor: isAutoAccepted
            ? { name: 'Auto-Accept', role: 'System' }
            : { id: booking.expertId, name: expertName, role: 'Expert' },
          description: `${expertName} ${isAutoAccepted ? 'automatically accepted' : 'accepted'} "${subject}".`,
          bookingId: booking.id,
        });
      }
    }

    if (booking.status === 'declined') {
      const rejectedIso = toIso(booking.expertRespondedAt) || toIso(booking.updatedAt);
      if (rejectedIso) {
        const reasonParts = [
          booking.declineReasonCode ? booking.declineReasonCode.replace(/_/g, ' ') : null,
          booking.declineReasonNotes?.trim() || null,
        ].filter(Boolean);
        events.push({
          id: `booking:${booking.id}:rejected`,
          phase: 'post_approval',
          category: 'sessions',
          filterGroup: 'sessions',
          eventType: 'session_rejected',
          title: 'Session Declined by Expert',
          badgeLabel: 'DECLINED',
          action: 'session_rejected',
          timestamp: rejectedIso,
          actor: { id: booking.expertId, name: expertName, role: 'Expert' },
          description: `${expertName} declined "${subject}"${reasonParts.length ? ` (${reasonParts.join(' — ')})` : ''}.`,
          bookingId: booking.id,
        });
      }
    }

    if (booking.status === 'payment_failed') {
      const failIso = toIso(booking.updatedAt) || toIso(booking.createdAt);
      if (failIso) {
        events.push({
          id: `booking:${booking.id}:payment_failed`,
          phase: 'post_approval',
          category: 'sessions',
          filterGroup: 'sessions',
          eventType: 'session_payment_failed',
          title: 'Booking Payment Failed',
          badgeLabel: 'FAILED',
          action: 'session_payment_failed',
          timestamp: failIso,
          actor: { name: 'Razorpay', role: 'System' },
          description: `Payment failed for "${subject}" with ${expertName}.`,
          bookingId: booking.id,
        });
      }
    }

    if (booking.status === 'expired') {
      const expIso = toIso(booking.expiresAt) || toIso(booking.updatedAt);
      if (expIso) {
        events.push({
          id: `booking:${booking.id}:expired`,
          phase: 'post_approval',
          category: 'sessions',
          filterGroup: 'sessions',
          eventType: 'session_expired',
          title: 'Booking Hold Expired',
          badgeLabel: 'EXPIRED',
          action: 'session_expired',
          timestamp: expIso,
          actor: { name: 'Booking System', role: 'System' },
          description: `Unpaid checkout reservation for "${subject}" with ${expertName} expired.`,
          bookingId: booking.id,
        });
      }
    }

    if (booking.status === 'completed') {
      const completedIso = toIso(booking.scheduledEndAt) || toIso(booking.updatedAt);
      if (completedIso) {
        events.push({
          id: `booking:${booking.id}:completed`,
          phase: 'post_approval',
          category: 'sessions',
          filterGroup: 'sessions',
          eventType: 'session_completed',
          title: 'Session Completed',
          badgeLabel: 'COMPLETED',
          action: 'session_completed',
          timestamp: completedIso,
          actor: { id: booking.expertId, name: expertName, role: 'Expert' },
          description: `Completed ${consultationType} session "${subject}" with ${expertName}.`,
          bookingId: booking.id,
        });
      }
    }

    if (extension?.status === 'paid') {
      const extIso = toIso(extension.paidAt) || toIso(extension.updatedAt);
      if (extIso) {
        const mins = extension.approvedMinutes || extension.requestedMinutes;
        events.push({
          id: `booking:${booking.id}:extended`,
          phase: 'post_approval',
          category: 'sessions',
          filterGroup: 'sessions',
          eventType: 'session_extended',
          title: `Session Extended (+${mins}m)`,
          badgeLabel: 'EXTENDED',
          action: 'session_extended',
          timestamp: extIso,
          actor: { id: booking.seekerId, name: seekerName, role: 'Seeker' },
          description: `Extended "${subject}" with ${expertName} by ${mins} mins (${formatInr(extension.totalAmount)}).`,
          bookingId: booking.id,
        });
      }
    }

    if (payment?.refundStatus === 'refunded') {
      const refundIso = toIso(payment.refundedAt) || toIso(payment.updatedAt);
      if (refundIso) {
        const refundAmt = Number(payment.refundedAmount || payment.amount || 0);
        events.push({
          id: `payment:${payment.id || booking.id}:refunded`,
          phase: 'post_approval',
          category: 'wallet',
          filterGroup: 'wallet',
          eventType: 'wallet_refunded',
          title: 'Payment Refunded',
          badgeLabel: 'REFUNDED',
          action: 'wallet_refunded',
          timestamp: refundIso,
          actor: { name: 'Razorpay', role: 'System' },
          description: `Refunded ${formatInr(refundAmt)} for "${subject}" with ${expertName}.`,
          bookingId: booking.id,
          amountDisplay: `+${formatInr(refundAmt)}`,
          amountTone: 'positive',
        });
      }
    }

    if (review?.createdAt) {
      const reviewIso = toIso(review.createdAt);
      if (reviewIso) {
        const snippet = review.comment ? ` — "${String(review.comment).slice(0, 100)}"` : '';
        events.push({
          id: `review:${review.id}`,
          phase: 'post_approval',
          category: 'sessions',
          filterGroup: 'sessions',
          eventType: 'review_submitted',
          title: `Review Submitted (${review.rating}★)`,
          badgeLabel: `${review.rating}★ REVIEW`,
          action: 'review_submitted',
          timestamp: reviewIso,
          actor: { id: booking.seekerId, name: seekerName, role: 'Seeker' },
          description: `Rated "${subject}" with ${expertName} ${review.rating}/5${snippet}`,
          bookingId: booking.id,
        });
      }
    }
  }

  return events;
}

function buildLifecycleModelEvents(rows = []) {
  return rows.map((raw) => {
    const item = raw?.toJSON ? raw.toJSON() : raw;
    return {
      id: `lifecycle:${item.id}`,
      phase: 'post_approval',
      category: item.category || 'account',
      filterGroup: mapLifecycleFilterGroup(item.category),
      eventType: item.eventType,
      title: item.title,
      badgeLabel: item.badgeLabel,
      action: item.eventType,
      timestamp: toIso(item.occurredAt) || toIso(item.createdAt) || new Date().toISOString(),
      actor: {
        id: item.actorId || null,
        name: item.actorName || (item.actorType === 'admin' ? 'Admin' : 'System'),
        role: item.actorRole || item.actorType || 'System',
      },
      description: item.description || item.title,
      metadata: item.metadata || undefined,
    };
  });
}

function buildSupportTicketEvents(tickets = []) {
  const events = [];
  for (const raw of tickets) {
    const ticket = raw?.toJSON ? raw.toJSON() : raw;
    if (!ticket?.id) continue;
    const createdIso = toIso(ticket.createdAt);
    if (createdIso) {
      events.push({
        id: `support:${ticket.id}:opened`,
        phase: 'post_approval',
        category: 'account',
        filterGroup: 'account',
        eventType: 'support_ticket_opened',
        title: `Support Ticket ${ticket.ticketNumber || ''}`.trim(),
        badgeLabel: 'TICKET OPENED',
        action: 'support_ticket_opened',
        timestamp: createdIso,
        actor: { id: ticket.requesterId, name: ticket.requesterName || 'Seeker', role: 'Seeker' },
        description: ticket.subject || ticket.description || 'Opened a support ticket.',
        ticketId: ticket.id,
      });
    }
    if (ticket.status === 'closed' && ticket.closedAt) {
      const closedIso = toIso(ticket.closedAt);
      if (closedIso) {
        events.push({
          id: `support:${ticket.id}:closed`,
          phase: 'post_approval',
          category: 'account',
          filterGroup: 'account',
          eventType: 'support_ticket_closed',
          title: `Ticket ${ticket.ticketNumber || ''} Closed`.trim(),
          badgeLabel: 'TICKET CLOSED',
          action: 'support_ticket_closed',
          timestamp: closedIso,
          actor: { id: ticket.closedByAdminId || null, name: 'Support Admin', role: 'Admin' },
          description: `Support ticket "${ticket.subject}" was resolved and closed.`,
          ticketId: ticket.id,
        });
      }
    }
  }
  return events;
}

export async function getSeekerFullTimeline(seeker, options = {}) {
  const seekerData = seeker?.toJSON ? seeker.toJSON() : seeker;
  if (!seekerData?.id) {
    return {
      items: [],
      total: 0,
      hasMore: false,
      counts: { all: 0, onboarding: 0, sessions: 0, wallet: 0, account: 0 },
      warnings: [],
    };
  }

  const category = String(options.category || 'all').toLowerCase();
  const parsedLimit = Number.parseInt(options.limit, 10);
  const parsedOffset = Number.parseInt(options.offset, 10);
  const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), MAX_LIMIT) : DEFAULT_LIMIT;
  const offset = Number.isFinite(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0;

  const warnings = [];

  const loadBookingsWithDetails = async () => {
    const baseBookings = Array.isArray(options.preloadedBookings)
      ? options.preloadedBookings
      : await Booking.findAll({
          where: { seekerId: seekerData.id },
          order: [['scheduledStartAt', 'DESC']],
        });

    const plainBookings = baseBookings.map((b) => (b?.toJSON ? b.toJSON() : { ...b }));
    if (plainBookings.length === 0) return [];

    const bookingIds = plainBookings.map((b) => b.id).filter(Boolean);
    if (bookingIds.length === 0) return plainBookings;

    const [paymentsRes, extensionsRes, reviewsRes] = await Promise.allSettled([
      typeof BookingPayment?.findAll === 'function'
        ? BookingPayment.findAll({
            where: { bookingId: { [Op.in]: bookingIds } },
            attributes: ['id', 'bookingId', 'provider', 'razorpayPaymentId', 'amount', 'status', 'paidAt', 'refundStatus', 'refundedAmount', 'refundedAt', 'updatedAt'],
            raw: true,
          })
        : Promise.resolve([]),
      typeof BookingExtension?.findAll === 'function'
        ? BookingExtension.findAll({
            where: { bookingId: { [Op.in]: bookingIds } },
            attributes: ['id', 'bookingId', 'requestedMinutes', 'approvedMinutes', 'status', 'totalAmount', 'paidAt', 'updatedAt'],
            raw: true,
          })
        : Promise.resolve([]),
      typeof BookingReview?.findAll === 'function'
        ? BookingReview.findAll({
            where: { bookingId: { [Op.in]: bookingIds } },
            attributes: ['id', 'bookingId', 'rating', 'comment', 'reply', 'repliedAt', 'createdAt'],
            raw: true,
          })
        : Promise.resolve([]),
    ]);

    const paymentMap = new Map();
    if (paymentsRes.status === 'fulfilled' && Array.isArray(paymentsRes.value)) {
      for (const p of paymentsRes.value) {
        const list = paymentMap.get(p.bookingId) || [];
        list.push(p);
        paymentMap.set(p.bookingId, list);
      }
    }
    const extensionMap = new Map(
      (extensionsRes.status === 'fulfilled' && Array.isArray(extensionsRes.value) ? extensionsRes.value : []).map((e) => [e.bookingId, e]),
    );
    const reviewMap = new Map(
      (reviewsRes.status === 'fulfilled' && Array.isArray(reviewsRes.value) ? reviewsRes.value : []).map((r) => [r.bookingId, r]),
    );

    return plainBookings.map((b) => ({
      ...b,
      payments: Array.isArray(b.payments) ? b.payments : (paymentMap.get(b.id) || []),
      extension: b.extension !== undefined ? b.extension : (extensionMap.get(b.id) || null),
      review: b.review !== undefined ? b.review : (reviewMap.get(b.id) || null),
    }));
  };

  const loadCredits = async () => {
    if (Array.isArray(options.preloadedCreditTransactions)) {
      return options.preloadedCreditTransactions;
    }
    return SeekerCreditTransaction.findAll({
      where: { seekerId: seekerData.id },
      order: [['createdAt', 'DESC']],
    });
  };

  const [bookingsRes, creditsRes, lifecycleRes, supportRes] = await Promise.allSettled([
    loadBookingsWithDetails(),
    loadCredits(),
    typeof SeekerLifecycleEvent?.findAll === 'function'
      ? SeekerLifecycleEvent.findAll({
          where: { seekerId: seekerData.id },
          order: [['occurredAt', 'DESC']],
        })
      : Promise.resolve([]),
    typeof SupportTicket?.findAll === 'function'
      ? SupportTicket.findAll({
          where: { requesterType: 'seeker', requesterId: seekerData.id },
          order: [['createdAt', 'DESC']],
        })
      : Promise.resolve([]),
  ]);

  const creditTransactions = creditsRes.status === 'fulfilled' ? creditsRes.value : [];
  if (creditsRes.status === 'rejected') {
    warnings.push('Unable to load wallet credit transactions');
    console.warn('[SeekerTimeline] Credit query failed:', creditsRes.reason?.message);
  }

  const adminIds = Array.from(new Set(
    creditTransactions
      .map((tx) => (tx?.toJSON ? tx.toJSON() : tx)?.metadata?.adminId)
      .filter(Boolean),
  ));
  const adminNameMap = new Map();
  if (adminIds.length > 0 && typeof Admin?.findAll === 'function') {
    try {
      const admins = await Admin.findAll({
        where: { id: { [Op.in]: adminIds } },
        attributes: ['id', 'fullName'],
        raw: true,
      });
      for (const a of admins) {
        if (a.id && a.fullName) adminNameMap.set(a.id, a.fullName);
      }
    } catch {
      // Non-fatal; falls back to 'Admin'
    }
  }

  const loadedBookings = bookingsRes.status === 'fulfilled' ? bookingsRes.value : [];
  const onboardingEvents = buildOnboardingEvents(seekerData, creditTransactions, loadedBookings);
  const walletEvents = buildCreditWalletEvents(creditTransactions, adminNameMap);

  const sessionEvents = [];
  if (bookingsRes.status === 'fulfilled') {
    sessionEvents.push(...buildBookingAndPaymentEvents(loadedBookings, seekerData.fullName || 'Seeker'));
  } else {
    warnings.push('Unable to load session history events');
    console.warn('[SeekerTimeline] Booking query failed:', bookingsRes.reason?.message);
  }

  const accountEvents = [];
  if (lifecycleRes.status === 'fulfilled') {
    accountEvents.push(...buildLifecycleModelEvents(lifecycleRes.value));
  } else if (!isMissingTableError(lifecycleRes.reason)) {
    warnings.push('Unable to load account lifecycle events');
    console.warn('[SeekerTimeline] Lifecycle query failed:', lifecycleRes.reason?.message);
  }

  if (supportRes.status === 'fulfilled') {
    accountEvents.push(...buildSupportTicketEvents(supportRes.value));
  } else if (!isMissingTableError(supportRes.reason)) {
    warnings.push('Unable to load support ticket history');
    console.warn('[SeekerTimeline] SupportTicket query failed:', supportRes.reason?.message);
  }

  const byId = new Map();
  for (const event of [...onboardingEvents, ...walletEvents, ...sessionEvents, ...accountEvents]) {
    if (!event?.id || byId.has(event.id)) continue;
    byId.set(event.id, event);
  }

  const allEvents = Array.from(byId.values()).sort((a, b) => {
    const diff = toEpochMs(b.timestamp) - toEpochMs(a.timestamp);
    return diff !== 0 ? diff : String(b.id).localeCompare(String(a.id));
  });

  const counts = {
    all: allEvents.length,
    onboarding: 0,
    sessions: 0,
    wallet: 0,
    account: 0,
  };
  for (const ev of allEvents) {
    if (ev.filterGroup in counts) {
      counts[ev.filterGroup] += 1;
    }
  }

  const filtered = category === 'all'
    ? allEvents
    : allEvents.filter((ev) => ev.filterGroup === category);

  const items = filtered.slice(offset, offset + limit);

  return {
    items,
    total: filtered.length,
    hasMore: offset + items.length < filtered.length,
    counts,
    warnings,
  };
}
