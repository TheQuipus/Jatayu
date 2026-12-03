import { Op, UniqueConstraintError } from 'sequelize';
import {
  Booking,
  BookingExtension,
  BookingPayment,
  BookingReview,
  DigilockerVerification,
  ExpertCalendarConnection,
  ExpertLifecycleEvent,
  Seeker,
  SupportTicket,
} from '../../models/index.js';
import {
  cleanAndDeduplicateAuditLogs,
  synthesizeLegacyAuditLogs,
} from '../../utils/applicationAuditLog.js';
import {
  analyzeExpertSections,
  synthesizeOnboardingMilestoneLogs,
} from '../../utils/expertDropoutAnalysis.js';

const ONBOARDING_ACTIONS = new Set([
  'account_verified',
  'section_submitted',
  'section_skipped',
  'dropout',
  'dropout_followup_sent',
  'application_submitted',
]);

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

function formatInr(paise) {
  const rupees = Number(paise || 0) / 100;
  return `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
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

function decodeOnboardingMetadata(raw) {
  let metadata = raw;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) break;
    const keys = Object.keys(metadata);
    if (keys.length === 0 || !keys.every((key, index) => key === String(index))) break;
    if (!keys.every((key) => typeof metadata[key] === 'string')) break;
    try {
      metadata = JSON.parse(keys.map((key) => metadata[key]).join(''));
    } catch {
      break;
    }
  }
  if (typeof metadata === 'string') {
    try {
      metadata = JSON.parse(metadata);
    } catch {
      return {};
    }
  }
  return metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? { ...metadata } : {};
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

function defaultPreApprovalDescription(action, sectionTitle) {
  switch (action) {
    case 'approve':
      return `Marked ${sectionTitle} as Approved.`;
    case 'approved':
      return 'Application officially approved.';
    case 'clarification':
      return `Requested clarification for ${sectionTitle}.`;
    case 'reject':
      return `Marked ${sectionTitle} as Rejected.`;
    case 'rejected':
      return 'Application rejected.';
    case 'on_hold':
      return 'Application put on hold.';
    case 'in_review':
      return 'Application marked In Review.';
    case 'cleared':
      return `Cleared review decision for ${sectionTitle}.`;
    case 'clarification_response':
      return `Expert submitted updated information for ${sectionTitle}.`;
    case 'account_verified':
      return 'Account and contact details verified via OTP.';
    case 'section_submitted':
      return `Completed and submitted ${sectionTitle}.`;
    case 'section_skipped':
      return `Skipped optional ${sectionTitle} section during onboarding.`;
    case 'dropout':
      return `Applicant abandoned onboarding at ${sectionTitle}.`;
    case 'dropout_followup_sent':
      return `Sent onboarding follow-up email to applicant regarding ${sectionTitle}.`;
    case 'application_submitted':
      return 'Expert onboarding completed. Application submitted for review.';
    default:
      return `Updated review for ${sectionTitle}.`;
  }
}

/**
 * Safely appends a post-approval lifecycle event without mutating onboardingMetadata.
 * Uses dedupeKey to prevent duplicate entries under concurrent requests or retries.
 */
export async function recordExpertLifecycleEvent(input) {
  if (!input?.expertId || !input?.eventType || !input?.title || !input?.badgeLabel) {
    return null;
  }

  const payload = {
    expertId: input.expertId,
    category: input.category || 'account',
    eventType: input.eventType,
    title: String(input.title).slice(0, 180),
    badgeLabel: String(input.badgeLabel).slice(0, 40),
    description: input.description || null,
    actorType: input.actorType || 'system',
    actorId: input.actorId || null,
    actorName: input.actorName || null,
    actorRole: input.actorRole || null,
    metadata: input.metadata || null,
    dedupeKey: input.dedupeKey ? String(input.dedupeKey).slice(0, 190) : null,
    occurredAt: input.occurredAt ? new Date(input.occurredAt) : new Date(),
  };

  try {
    if (payload.dedupeKey) {
      const [record] = await ExpertLifecycleEvent.findOrCreate({
        where: { dedupeKey: payload.dedupeKey },
        defaults: payload,
      });
      return record;
    }
    return await ExpertLifecycleEvent.create(payload);
  } catch (error) {
    if (error instanceof UniqueConstraintError && payload.dedupeKey) {
      return ExpertLifecycleEvent.findOne({ where: { dedupeKey: payload.dedupeKey } });
    }
    if (isMissingTableError(error)) {
      console.warn('[ExpertLifecycleEvent] Table not yet migrated; skipping event write.');
      return null;
    }
    console.warn('[ExpertLifecycleEvent] Could not record event:', error.message);
    return null;
  }
}

function buildPreApprovalAndApprovalEvents(expertData) {
  const metadata = decodeOnboardingMetadata(expertData.onboardingMetadata);
  const onboardingAnalytics = analyzeExpertSections(expertData);
  const onboardingMilestones = synthesizeOnboardingMilestoneLogs(expertData, onboardingAnalytics);

  const storedLogs = Array.isArray(metadata.sectionAuditLogs) && metadata.sectionAuditLogs.length > 0
    ? metadata.sectionAuditLogs
    : synthesizeLegacyAuditLogs(metadata);

  const combined = [...storedLogs, ...onboardingMilestones].sort(
    (a, b) => toEpochMs(b.timestamp) - toEpochMs(a.timestamp),
  );
  const dedupedPreLogs = cleanAndDeduplicateAuditLogs(combined);

  const events = [];
  let approvalRecorded = false;

  for (let idx = 0; idx < dedupedPreLogs.length; idx += 1) {
    const entry = dedupedPreLogs[idx];
    const timestamp = toIso(entry.timestamp) || toIso(expertData.createdAt) || new Date().toISOString();

    if (entry.action === 'approved') {
      if (approvalRecorded) continue;
      approvalRecorded = true;
      events.push({
        id: entry.id || `milestone-app-approved-${expertData.id}`,
        phase: 'approval',
        category: 'approval',
        filterGroup: 'pre_approval',
        eventType: 'application_approved',
        title: 'Application Approved',
        badgeLabel: 'APPROVED',
        action: 'application_approved',
        timestamp,
        actor: entry.actor || { name: 'Super Admin', role: 'Admin' },
        description: entry.note?.trim() || 'Application officially approved.',
        sectionId: 'application',
      });
      continue;
    }

    const isOnboarding = ONBOARDING_ACTIONS.has(entry.action);
    events.push({
      id: entry.id || `pre-${entry.sectionId || 'application'}-${entry.action}-${idx}`,
      phase: 'pre_approval',
      category: isOnboarding ? 'onboarding' : 'section_review',
      filterGroup: 'pre_approval',
      eventType: entry.action,
      title: entry.sectionTitle || 'Application Overall',
      badgeLabel: entry.badgeLabel || String(entry.action || 'UPDATE').toUpperCase(),
      action: entry.action,
      timestamp,
      actor: entry.actor || { name: 'Super Admin', role: 'Admin' },
      description: entry.note?.trim() || defaultPreApprovalDescription(entry.action, entry.sectionTitle || 'Section'),
      sectionId: entry.sectionId || 'application',
    });
  }

  const isApprovedExpert =
    Boolean(expertData.approvedAt) ||
    ['approved', 'active', 'on_hold', 'suspended'].includes(expertData.status);

  if (!approvalRecorded && isApprovedExpert) {
    const approvedTs =
      toIso(expertData.approvedAt) ||
      toIso(expertData.closedAt) ||
      toIso(expertData.updatedAt) ||
      toIso(expertData.createdAt);
    if (approvedTs) {
      events.push({
        id: `milestone-app-approved-${expertData.id}`,
        phase: 'approval',
        category: 'approval',
        filterGroup: 'pre_approval',
        eventType: 'application_approved',
        title: 'Application Approved',
        badgeLabel: 'APPROVED',
        action: 'application_approved',
        timestamp: approvedTs,
        actor: { name: 'Super Admin', role: 'Admin' },
        description: expertData.reviewerNote?.trim() || 'Application officially approved.',
        sectionId: 'application',
      });
    }
  }

  return events;
}

function buildBookingTimelineEvents(bookings = []) {
  const events = [];

  for (const raw of bookings) {
    const booking = raw?.toJSON ? raw.toJSON() : raw;
    if (!booking?.id) continue;

    const seekerName = booking.seeker?.fullName || booking.seekerName || 'Seeker';
    const subject = booking.subject || '1-on-1 Consultation';
    const consultationType = booking.consultationType || 'consultation';
    const payment = Array.isArray(booking.payments) ? booking.payments[0] : null;
    const extension = booking.extension || null;
    const review = booking.review || null;
    const feePaise = Number(booking.consultationFee || 0);

    const requestedIso = toIso(booking.expertRequestedAt)
      || (['paid', 'paid_with_credits'].includes(booking.paymentStatus) ? toIso(booking.createdAt) : null);

    if (requestedIso) {
      events.push({
        id: `booking:${booking.id}:requested`,
        phase: 'post_approval',
        category: 'sessions',
        filterGroup: 'sessions',
        eventType: 'session_requested',
        title: 'Session Requested',
        badgeLabel: 'REQUESTED',
        action: 'session_requested',
        timestamp: requestedIso,
        actor: { id: booking.seekerId, name: seekerName, role: 'Seeker' },
        description: `${seekerName} requested a ${consultationType} session: "${subject}" (${formatInr(feePaise)}).`,
        bookingId: booking.id,
        amountPaise: feePaise,
      });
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
            : { id: booking.expertId, name: booking.expertName || 'Expert', role: 'Expert' },
          description: `${isAutoAccepted ? 'Automatically accepted' : 'Accepted'} "${subject}" with ${seekerName}.`,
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
          title: 'Session Rejected',
          badgeLabel: 'REJECTED',
          action: 'session_rejected',
          timestamp: rejectedIso,
          actor: { id: booking.expertId, name: booking.expertName || 'Expert', role: 'Expert' },
          description: `Declined "${subject}" with ${seekerName}${reasonParts.length ? ` (${reasonParts.join(' — ')})` : ''}.`,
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
          actor: { name: booking.expertName || 'Expert', role: 'Expert' },
          description: `Completed ${consultationType} session "${subject}" with ${seekerName}.`,
          bookingId: booking.id,
        });

        if (['paid', 'paid_with_credits'].includes(booking.paymentStatus) && feePaise > 0) {
          events.push({
            id: `wallet:booking:${booking.id}`,
            phase: 'post_approval',
            category: 'wallet',
            filterGroup: 'wallet',
            eventType: 'wallet_credited',
            title: 'Wallet Credited',
            badgeLabel: 'CREDITED',
            action: 'wallet_credited',
            timestamp: completedIso,
            actor: { name: 'Jatayu Payout Ledger', role: 'System' },
            description: `${formatInr(feePaise)} credited for "${subject}" with ${seekerName}.`,
            bookingId: booking.id,
            amountPaise: feePaise,
            metadata: {
              paymentMethod: payment?.provider || (booking.paymentStatus === 'paid_with_credits' ? 'credits' : 'razorpay'),
              reference: payment?.razorpayPaymentId || booking.id,
            },
          });
        }
      }
    }

    if (extension?.status === 'paid') {
      const extIso = toIso(extension.paidAt) || toIso(extension.updatedAt);
      const extFee = Number(extension.consultationFee || 0);
      if (extIso) {
        events.push({
          id: `booking:${booking.id}:extended`,
          phase: 'post_approval',
          category: 'sessions',
          filterGroup: 'sessions',
          eventType: 'session_extended',
          title: `Session Extended (+${extension.approvedMinutes || extension.requestedMinutes}m)`,
          badgeLabel: 'EXTENDED',
          action: 'session_extended',
          timestamp: extIso,
          actor: { id: booking.seekerId, name: seekerName, role: 'Seeker' },
          description: `Extended "${subject}" by ${extension.approvedMinutes || extension.requestedMinutes} mins.`,
          bookingId: booking.id,
        });

        if (extFee > 0) {
          events.push({
            id: `wallet:extension:${extension.id || booking.id}`,
            phase: 'post_approval',
            category: 'wallet',
            filterGroup: 'wallet',
            eventType: 'wallet_credited',
            title: 'Extension Earnings Credited',
            badgeLabel: 'CREDITED',
            action: 'wallet_credited',
            timestamp: extIso,
            actor: { name: 'Jatayu Payout Ledger', role: 'System' },
            description: `${formatInr(extFee)} credited for ${extension.approvedMinutes || extension.requestedMinutes}-min extension on "${subject}".`,
            bookingId: booking.id,
            amountPaise: extFee,
            metadata: {
              reference: extension.razorpayPaymentId || booking.id,
            },
          });
        }
      }
    }

    if (payment?.refundStatus === 'refunded') {
      const refundIso = toIso(payment.refundedAt) || toIso(payment.updatedAt);
      if (refundIso) {
        events.push({
          id: `wallet:refund:${payment.id || booking.id}`,
          phase: 'post_approval',
          category: 'wallet',
          filterGroup: 'wallet',
          eventType: 'wallet_reversed',
          title: 'Booking Refunded',
          badgeLabel: 'REFUNDED',
          action: 'wallet_reversed',
          timestamp: refundIso,
          actor: { name: 'Razorpay', role: 'System' },
          description: `Refunded ${formatInr(payment.refundedAmount || payment.amount)} to ${seekerName} for declined "${subject}".`,
          bookingId: booking.id,
          amountPaise: -Number(payment.refundedAmount || payment.amount || 0),
        });
      }
    }

    if (review) {
      const reviewIso = toIso(review.createdAt);
      if (reviewIso) {
        const snippet = review.comment ? ` — "${String(review.comment).slice(0, 100)}"` : '';
        events.push({
          id: `review:${review.id}`,
          phase: 'post_approval',
          category: 'sessions',
          filterGroup: 'sessions',
          eventType: 'review_received',
          title: `Review Received (${review.rating}★)`,
          badgeLabel: `${review.rating}★ REVIEW`,
          action: 'review_received',
          timestamp: reviewIso,
          actor: { id: booking.seekerId, name: seekerName, role: 'Seeker' },
          description: `${seekerName} rated "${subject}" ${review.rating}/5${snippet}`,
          bookingId: booking.id,
        });
      }
      if (review.reply && review.repliedAt) {
        const replyIso = toIso(review.repliedAt);
        if (replyIso) {
          events.push({
            id: `review:${review.id}:reply`,
            phase: 'post_approval',
            category: 'sessions',
            filterGroup: 'sessions',
            eventType: 'review_replied',
            title: 'Replied to Review',
            badgeLabel: 'REPLIED',
            action: 'review_replied',
            timestamp: replyIso,
            actor: { id: booking.expertId, name: booking.expertName || 'Expert', role: 'Expert' },
            description: String(review.reply).slice(0, 140),
            bookingId: booking.id,
          });
        }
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
        actor: { id: ticket.requesterId, name: ticket.requesterName || 'Expert', role: 'Expert' },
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

export async function getExpertFullTimeline(expert, options = {}) {
  const expertData = expert?.toJSON ? expert.toJSON() : expert;
  if (!expertData?.id) {
    return {
      items: [],
      total: 0,
      hasMore: false,
      counts: { all: 0, pre_approval: 0, sessions: 0, wallet: 0, account: 0 },
      warnings: [],
    };
  }

  const category = String(options.category || 'all').toLowerCase();
  const parsedLimit = Number.parseInt(options.limit, 10);
  const parsedOffset = Number.parseInt(options.offset, 10);
  const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), MAX_LIMIT) : DEFAULT_LIMIT;
  const offset = Number.isFinite(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0;

  const warnings = [];
  const preApprovalEvents = buildPreApprovalAndApprovalEvents(expertData);

  const loadBookingsWithDetails = async () => {
    const baseBookings = Array.isArray(options.preloadedBookings)
      ? options.preloadedBookings
      : await Booking.findAll({
          where: { expertId: expertData.id },
          order: [['scheduledStartAt', 'DESC']],
        });

    const plainBookings = baseBookings.map((b) => (b?.toJSON ? b.toJSON() : { ...b }));
    if (plainBookings.length === 0) return [];

    const bookingIds = plainBookings.map((b) => b.id).filter(Boolean);
    const seekerIds = Array.from(new Set(plainBookings.map((b) => b.seekerId).filter(Boolean)));

    const [seekersRes, paymentsRes, extensionsRes, reviewsRes] = await Promise.allSettled([
      seekerIds.length
        ? Seeker.findAll({ where: { id: { [Op.in]: seekerIds } }, attributes: ['id', 'fullName'], raw: true })
        : Promise.resolve([]),
      BookingPayment.findAll({
        where: { bookingId: { [Op.in]: bookingIds } },
        attributes: ['id', 'bookingId', 'provider', 'razorpayPaymentId', 'amount', 'status', 'paidAt', 'refundStatus', 'refundedAmount', 'refundedAt', 'updatedAt'],
        raw: true,
      }),
      BookingExtension.findAll({
        where: { bookingId: { [Op.in]: bookingIds } },
        attributes: ['id', 'bookingId', 'requestedMinutes', 'approvedMinutes', 'status', 'consultationFee', 'razorpayPaymentId', 'paidAt', 'updatedAt'],
        raw: true,
      }),
      BookingReview.findAll({
        where: { bookingId: { [Op.in]: bookingIds } },
        attributes: ['id', 'bookingId', 'rating', 'comment', 'reply', 'repliedAt', 'createdAt'],
        raw: true,
      }),
    ]);

    const seekerMap = new Map(
      (seekersRes.status === 'fulfilled' ? seekersRes.value : []).map((s) => [s.id, s]),
    );
    const paymentMap = new Map();
    if (paymentsRes.status === 'fulfilled') {
      for (const p of paymentsRes.value) {
        const list = paymentMap.get(p.bookingId) || [];
        list.push(p);
        paymentMap.set(p.bookingId, list);
      }
    }
    const extensionMap = new Map(
      (extensionsRes.status === 'fulfilled' ? extensionsRes.value : []).map((e) => [e.bookingId, e]),
    );
    const reviewMap = new Map(
      (reviewsRes.status === 'fulfilled' ? reviewsRes.value : []).map((r) => [r.bookingId, r]),
    );

    return plainBookings.map((b) => ({
      ...b,
      seeker: b.seeker || seekerMap.get(b.seekerId) || null,
      payments: Array.isArray(b.payments) ? b.payments : (paymentMap.get(b.id) || []),
      extension: b.extension !== undefined ? b.extension : (extensionMap.get(b.id) || null),
      review: b.review !== undefined ? b.review : (reviewMap.get(b.id) || null),
    }));
  };

  const [bookingsRes, lifecycleRes, digilockerRes, calendarRes, supportRes] = await Promise.allSettled([
    loadBookingsWithDetails(),
    ExpertLifecycleEvent.findAll({
      where: { expertId: expertData.id },
      order: [['occurredAt', 'DESC']],
    }),
    DigilockerVerification.findOne({
      where: { expertId: expertData.id, status: 'verified' },
      attributes: ['id', 'verifiedAt', 'digilockerAccountId'],
    }),
    ExpertCalendarConnection.findAll({
      where: { expertId: expertData.id, status: 'connected' },
      attributes: ['id', 'provider', 'accountEmail', 'createdAt'],
    }),
    SupportTicket.findAll({
      where: { requesterType: 'expert', requesterId: expertData.id },
      order: [['createdAt', 'DESC']],
    }),
  ]);

  const postApprovalEvents = [];

  if (bookingsRes.status === 'fulfilled') {
    postApprovalEvents.push(...buildBookingTimelineEvents(bookingsRes.value));
  } else {
    warnings.push('Unable to load session and wallet events');
    console.warn('[ExpertTimeline] Booking query failed:', bookingsRes.reason?.message);
  }

  if (lifecycleRes.status === 'fulfilled') {
    postApprovalEvents.push(...buildLifecycleModelEvents(lifecycleRes.value));
  } else if (!isMissingTableError(lifecycleRes.reason)) {
    warnings.push('Unable to load account lifecycle events');
    console.warn('[ExpertTimeline] Lifecycle query failed:', lifecycleRes.reason?.message);
  }

  if (digilockerRes.status === 'fulfilled' && digilockerRes.value?.verifiedAt) {
    const kycIso = toIso(digilockerRes.value.verifiedAt);
    if (kycIso) {
      postApprovalEvents.push({
        id: `kyc:digilocker:${digilockerRes.value.id}`,
        phase: 'post_approval',
        category: 'account',
        filterGroup: 'account',
        eventType: 'kyc_verified',
        title: 'DigiLocker KYC Verified',
        badgeLabel: 'KYC VERIFIED',
        action: 'kyc_verified',
        timestamp: kycIso,
        actor: { name: 'DigiLocker', role: 'System' },
        description: 'Identity verified via DigiLocker.',
      });
    }
  }

  if (calendarRes.status === 'fulfilled' && Array.isArray(calendarRes.value)) {
    for (const conn of calendarRes.value) {
      const connIso = toIso(conn.createdAt);
      if (connIso) {
        postApprovalEvents.push({
          id: `calendar:${conn.id}`,
          phase: 'post_approval',
          category: 'account',
          filterGroup: 'account',
          eventType: 'calendar_connected',
          title: `${String(conn.provider || 'Calendar').toUpperCase()} Calendar Connected`,
          badgeLabel: 'CALENDAR SYNC',
          action: 'calendar_connected',
          timestamp: connIso,
          actor: { id: expertData.id, name: expertData.fullName || 'Expert', role: 'Expert' },
          description: `Connected ${conn.provider} calendar${conn.accountEmail ? ` (${conn.accountEmail})` : ''}.`,
        });
      }
    }
  }

  if (supportRes.status === 'fulfilled') {
    postApprovalEvents.push(...buildSupportTicketEvents(supportRes.value));
  } else {
    warnings.push('Unable to load support ticket history');
    console.warn('[ExpertTimeline] SupportTicket query failed:', supportRes.reason?.message);
  }

  // Deduplicate strictly by unique event ID so distinct bookings/credits never collapse
  const byId = new Map();
  for (const event of [...preApprovalEvents, ...postApprovalEvents]) {
    if (!event?.id || byId.has(event.id)) continue;
    byId.set(event.id, event);
  }

  const allEvents = Array.from(byId.values()).sort((a, b) => {
    const diff = toEpochMs(b.timestamp) - toEpochMs(a.timestamp);
    return diff !== 0 ? diff : String(b.id).localeCompare(String(a.id));
  });

  const counts = {
    all: allEvents.length,
    pre_approval: 0,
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

