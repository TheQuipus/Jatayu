import { findExpertsForAdmin, Op } from '../expertDataService.js';

const BACKEND_TO_FRONTEND_STATUS = {
  draft: 'not_submitted',
  pending_review: 'pending',
  in_review: 'in_review',
  on_hold: 'on_hold',
  approved: 'approved',
  rejected: 'rejected',
};

const QUEUE_STATUSES = ['pending_review', 'in_review', 'on_hold', 'rejected'];
const SIGNUP_COMPLETE_DRAFT_WHERE = { status: 'draft' };
const SLA_MS = 48 * 60 * 60 * 1000;

export async function computeApplicationStats() {
  const experts = await findExpertsForAdmin(
    { [Op.or]: [{ status: { [Op.in]: QUEUE_STATUSES } }, SIGNUP_COMPLETE_DRAFT_WHERE] },
    { attributes: ['status', 'submittedAt', 'createdAt', 'isBlacklisted', 'closedAt'], include: [] },
  );

  const counts = {
    all: experts.length,
    not_submitted: 0,
    pending: 0,
    in_review: 0,
    on_hold: 0,
    approved: 0,
    rejected: 0,
    overdue: 0,
  };

  const now = Date.now();
  for (const expert of experts) {
    const frontendStatus = BACKEND_TO_FRONTEND_STATUS[expert.status] || 'pending';
    if (frontendStatus in counts) {
      counts[frontendStatus] += 1;
    }
    const isTerminal =
      frontendStatus === 'rejected' ||
      Boolean(expert.isBlacklisted) ||
      frontendStatus === 'approved' ||
      Boolean(expert.closedAt);
    const isDraft = frontendStatus === 'not_submitted' || expert.status === 'draft';
    if (!isTerminal && !isDraft && expert.submittedAt && now - new Date(expert.submittedAt).getTime() >= SLA_MS) {
      counts.overdue += 1;
    }
  }

  return counts;
}

