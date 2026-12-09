import {
  createBookingDispute,
  DisputeServiceError,
  getAdminDispute,
  getDisputeForBooking,
  listAdminDisputes,
  resolveAdminDispute,
} from '../services/seeker/bookingDisputeService.js';
import { invalidateAdminDashboardCache } from '../services/admin/adminDashboardService.js';

function handleDisputeError(res, error, fallbackMessage) {
  if (error instanceof DisputeServiceError) {
    return res.status(error.statusCode).json({ code: error.code, message: error.message });
  }
  console.error('Dispute Error:', error);
  return res.status(500).json({ message: fallbackMessage });
}

export async function listDisputes(req, res) {
  try {
    const result = await listAdminDisputes({
      status: req.query.status,
      raisedByRole: req.query.raisedByRole,
      search: req.query.search,
      page: req.query.page,
      limit: req.query.limit,
    });
    return res.status(200).json(result);
  } catch (error) {
    return handleDisputeError(res, error, 'Unable to list disputes.');
  }
}

export async function getDispute(req, res) {
  try {
    const result = await getAdminDispute(req.params.disputeId);
    return res.status(200).json(result);
  } catch (error) {
    return handleDisputeError(res, error, 'Unable to load dispute details.');
  }
}

export async function createDisputeByAdmin(req, res) {
  try {
    const result = await createBookingDispute({
      bookingId: req.body?.bookingId,
      raisedByRole: 'admin',
      raisedById: req.admin.id,
      reasonCode: req.body?.reasonCode,
      description: req.body?.description,
      supportTicketId: req.body?.supportTicketId,
    });
    invalidateAdminDashboardCache();
    return res.status(201).json(result);
  } catch (error) {
    return handleDisputeError(res, error, 'Unable to create dispute.');
  }
}

export async function resolveDispute(req, res) {
  try {
    const dispute = await resolveAdminDispute({
      disputeId: req.params.disputeId,
      adminId: req.admin.id,
      adminName: req.admin.fullName || 'Admin',
      adminRole: req.admin.role || 'Admin',
      action: req.body?.action,
      resolutionType: req.body?.resolutionType,
      resolutionNotes: req.body?.resolutionNotes,
      warningMessage: req.body?.warningMessage,
    });
    invalidateAdminDashboardCache();
    return res.status(200).json({ dispute });
  } catch (error) {
    return handleDisputeError(res, error, 'Unable to resolve dispute.');
  }
}

export async function createSeekerBookingDispute(req, res) {
  try {
    const seekerId = req.seeker?.id ?? req.user?.id;
    const result = await createBookingDispute({
      bookingId: req.params.bookingId,
      raisedByRole: 'seeker',
      raisedById: seekerId,
      reasonCode: req.body?.reasonCode,
      reasons: req.body?.reasons,
      description: req.body?.description,
    });
    invalidateAdminDashboardCache();
    return res.status(201).json(result);
  } catch (error) {
    return handleDisputeError(res, error, 'Unable to file booking dispute.');
  }
}

export async function getSeekerBookingDisputes(req, res) {
  try {
    const seekerId = req.seeker?.id ?? req.user?.id;
    const disputes = await getDisputeForBooking({
      bookingId: req.params.bookingId,
      role: 'seeker',
      userId: seekerId,
    });
    return res.status(200).json({ disputes });
  } catch (error) {
    return handleDisputeError(res, error, 'Unable to load booking disputes.');
  }
}

export async function createExpertBookingDispute(req, res) {
  try {
    const expertId = req.expert?.id ?? req.user?.id;
    const result = await createBookingDispute({
      bookingId: req.params.bookingId,
      raisedByRole: 'expert',
      raisedById: expertId,
      reasonCode: req.body?.reasonCode,
      reasons: req.body?.reasons,
      description: req.body?.description,
    });
    invalidateAdminDashboardCache();
    return res.status(201).json(result);
  } catch (error) {
    return handleDisputeError(res, error, 'Unable to file booking dispute.');
  }
}

export async function getExpertBookingDisputes(req, res) {
  try {
    const expertId = req.expert?.id ?? req.user?.id;
    const disputes = await getDisputeForBooking({
      bookingId: req.params.bookingId,
      role: 'expert',
      userId: expertId,
    });
    return res.status(200).json({ disputes });
  } catch (error) {
    return handleDisputeError(res, error, 'Unable to load booking disputes.');
  }
}

