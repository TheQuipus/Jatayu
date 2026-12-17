import express from 'express';
import { getSettings, updateSettings } from '../controllers/adminController.js';
import {
  listApplications,
  getApplication,
  updateApplicationStatus,
  updateApplicationSectionDecision,
  sendDropoutFollowUp,
  getApplicationStats,
} from '../controllers/adminApplicationController.js';
import { adminHeartbeat, adminLogin, adminLogout, getAdminMe } from '../controllers/adminAuthController.js';
import { protectAdmin } from '../middleware/adminAuthMiddleware.js';
import {
  getApplicationDigilockerDocumentFile,
  listApplicationDigilockerDocuments,
} from '../controllers/adminDigilockerDocumentController.js';
import { getAdminTranscript } from '../controllers/agoraTranscriptionController.js';
import {
  cancelBookingByAdmin,
  getAdminBookingById,
  getAdminBookings,
} from '../controllers/adminBookingController.js';
import { adminSeekerAction, getAdminSeeker, getAdminSeekerTimeline, grantAdminSeekerCredits, listAdminSeekerNotifications, listAdminSeekers, markAdminSeekerNotificationRead, updateAdminSeekerStatus } from '../controllers/adminSeekerController.js';
import { adminExpertAction, listAdminExperts, getAdminExpert, getAdminExpertTimeline, updateAdminExpertStatus } from '../controllers/adminExpertController.js';
import {
  closeAdminSupportTicket,
  getAdminSupportTicket,
  listAdminSupportTickets,
  reopenAdminSupportTicket,
  replyAdminSupportTicket,
} from '../controllers/supportController.js';
import { getDashboardOverview } from '../controllers/adminDashboardController.js';
import {
  createDisputeByAdmin,
  getDispute,
  listDisputes,
  resolveDispute,
} from '../controllers/adminDisputeController.js';
import {
  holdPayout,
  listPayouts,
  processPayout,
  releasePayout,
  syncPayouts,
} from '../controllers/adminPayoutController.js';
import {
  createAdminCategory,
  deleteAdminCategory,
  listAdminCategories,
  listCategoryAuditLogs,
  toggleAdminCategoryStatus,
  updateAdminCategory,
} from '../controllers/adminCategoryController.js';
import {
  createAdminDiscount,
  deleteAdminDiscount,
  getAdminDiscountById,
  getAdminDiscountFormOptions,
  listAdminDiscounts,
  listDiscountAuditLogs,
  toggleAdminDiscountStatus,
  updateAdminDiscount,
} from '../controllers/adminDiscountController.js';
import {
  createAdminSessionType,
  deleteAdminSessionType,
  listAdminSessionTypes,
  listSessionTypeAuditLogs,
  toggleAdminSessionTypeStatus,
  updateAdminSessionType,
} from '../controllers/adminSessionTypeController.js';
import {
  getAdminCommissionDefault,
  listAdminCommissionAuditLogs,
  listAdminExpertCommissions,
  resetAdminExpertCommission,
  upsertAdminCommissionDefault,
  upsertAdminExpertCommission,
} from '../controllers/adminCommissionController.js';
import {
  createAdminTax,
  deleteAdminTax,
  listAdminTaxAuditLogs,
  listAdminTaxCategories,
  listAdminTaxes,
  toggleAdminTaxStatus,
  updateAdminTax,
} from '../controllers/adminTaxController.js';
import {
  exportAdminGmvTransactions,
  getAdminFinancialAuditLogs,
  getAdminGmvBreakdown,
  getAdminGmvOverview,
  getAdminGmvSummary,
  getAdminReconciliationExceptions,
  listAdminGmvTransactions,
  listAdminRefunds,
  triggerAdminReconciliation,
  updateAdminReconciliationException,
} from '../controllers/adminGmvController.js';

const router = express.Router();

router.post('/auth/login', adminLogin);
router.get('/auth/me', protectAdmin, getAdminMe);
router.post('/auth/heartbeat', protectAdmin, adminHeartbeat);
router.post('/auth/logout', protectAdmin, adminLogout);

router.get('/settings', protectAdmin, getSettings);
router.put('/settings', protectAdmin, updateSettings);
router.get('/bookings', protectAdmin, getAdminBookings);
router.get('/bookings/:bookingId', protectAdmin, getAdminBookingById);
router.post('/bookings/:bookingId/cancel', protectAdmin, cancelBookingByAdmin);
router.get('/bookings/:bookingId/transcript', protectAdmin, getAdminTranscript);

// Managed Experts (User Management -> Expert)
router.get('/experts', protectAdmin, adminExpertAction(listAdminExperts));
router.get('/experts/:expertId', protectAdmin, adminExpertAction(getAdminExpert));
router.get('/experts/:expertId/timeline', protectAdmin, adminExpertAction(getAdminExpertTimeline));
router.patch('/experts/:expertId/status', protectAdmin, adminExpertAction(updateAdminExpertStatus));

// Managed Seekers (User Management -> Seeker)
router.get('/seekers', protectAdmin, adminSeekerAction(listAdminSeekers));
router.get('/seekers/:seekerId', protectAdmin, adminSeekerAction(getAdminSeeker));
router.get('/seekers/:seekerId/timeline', protectAdmin, adminSeekerAction(getAdminSeekerTimeline));
router.patch('/seekers/:seekerId/status', protectAdmin, adminSeekerAction(updateAdminSeekerStatus));
router.post('/seekers/:seekerId/credits', protectAdmin, adminSeekerAction(grantAdminSeekerCredits));
router.get('/seekers/:seekerId/notifications', protectAdmin, adminSeekerAction(listAdminSeekerNotifications));
router.patch('/seekers/:seekerId/notifications/:notificationId/read', protectAdmin, adminSeekerAction(markAdminSeekerNotificationRead));

router.get('/applications/stats', protectAdmin, getApplicationStats);
router.get('/applications', protectAdmin, listApplications);
router.get('/applications/:id/digilocker-documents', protectAdmin, listApplicationDigilockerDocuments);
router.get('/applications/:id/digilocker-documents/:documentId/file', protectAdmin, getApplicationDigilockerDocumentFile);
router.get('/applications/:id', protectAdmin, getApplication);
router.patch('/applications/:id/status', protectAdmin, updateApplicationStatus);
router.patch('/applications/:id/section-decision', protectAdmin, updateApplicationSectionDecision);
router.post('/applications/:id/dropout-followup', protectAdmin, sendDropoutFollowUp);

// Admin Dashboard Overview
router.get('/dashboard/overview', protectAdmin, getDashboardOverview);

// Admin Disputes
router.get('/disputes', protectAdmin, listDisputes);
router.post('/disputes', protectAdmin, createDisputeByAdmin);
router.get('/disputes/:disputeId', protectAdmin, getDispute);
router.patch('/disputes/:disputeId/resolve', protectAdmin, resolveDispute);

// Admin Payouts
router.get('/payouts', protectAdmin, listPayouts);
router.post('/payouts/sync', protectAdmin, syncPayouts);
router.patch('/payouts/:payoutId/hold', protectAdmin, holdPayout);
router.patch('/payouts/:payoutId/release', protectAdmin, releasePayout);
router.patch('/payouts/:payoutId/process', protectAdmin, processPayout);

// Admin Support Tickets
router.get('/support/tickets', protectAdmin, listAdminSupportTickets);
router.get('/support/tickets/:ticketId', protectAdmin, getAdminSupportTicket);
router.post('/support/tickets/:ticketId/reply', protectAdmin, replyAdminSupportTicket);
router.post('/support/tickets/:ticketId/close', protectAdmin, closeAdminSupportTicket);
router.post('/support/tickets/:ticketId/reopen', protectAdmin, reopenAdminSupportTicket);

// Admin Category Management
router.get('/categories', protectAdmin, listAdminCategories);
router.post('/categories', protectAdmin, createAdminCategory);
router.patch('/categories/:categoryId', protectAdmin, updateAdminCategory);
router.patch('/categories/:categoryId/status', protectAdmin, toggleAdminCategoryStatus);
router.delete('/categories/:categoryId', protectAdmin, deleteAdminCategory);
router.get('/categories/audit-logs', protectAdmin, listCategoryAuditLogs);

// Admin Session Type Management
router.get('/session-types', protectAdmin, listAdminSessionTypes);
router.get('/session-types/audit-logs', protectAdmin, listSessionTypeAuditLogs);
router.post('/session-types', protectAdmin, createAdminSessionType);
router.patch('/session-types/:sessionTypeId', protectAdmin, updateAdminSessionType);
router.patch('/session-types/:sessionTypeId/status', protectAdmin, toggleAdminSessionTypeStatus);
router.delete('/session-types/:sessionTypeId', protectAdmin, deleteAdminSessionType);

// Admin Discount Management
router.get('/discounts', protectAdmin, listAdminDiscounts);
router.get('/discounts/options', protectAdmin, getAdminDiscountFormOptions);
router.get('/discounts/audit-logs', protectAdmin, listDiscountAuditLogs);
router.get('/discounts/:discountId', protectAdmin, getAdminDiscountById);
router.post('/discounts', protectAdmin, createAdminDiscount);
router.patch('/discounts/:discountId', protectAdmin, updateAdminDiscount);
router.patch('/discounts/:discountId/status', protectAdmin, toggleAdminDiscountStatus);
router.delete('/discounts/:discountId', protectAdmin, deleteAdminDiscount);

// Admin Commission Management
router.get('/commissions/default', protectAdmin, getAdminCommissionDefault);
router.put('/commissions/default', protectAdmin, upsertAdminCommissionDefault);
router.get('/commissions/experts', protectAdmin, listAdminExpertCommissions);
router.put('/commissions/experts/:expertId', protectAdmin, upsertAdminExpertCommission);
router.post('/commissions/experts/:expertId/reset', protectAdmin, resetAdminExpertCommission);
router.get('/commissions/audit-logs', protectAdmin, listAdminCommissionAuditLogs);

// Admin Tax Management
router.get('/taxes', protectAdmin, listAdminTaxes);
router.get('/taxes/categories', protectAdmin, listAdminTaxCategories);
router.get('/taxes/audit-logs', protectAdmin, listAdminTaxAuditLogs);
router.post('/taxes', protectAdmin, createAdminTax);
router.patch('/taxes/:id', protectAdmin, updateAdminTax);
router.patch('/taxes/:id/status', protectAdmin, toggleAdminTaxStatus);
router.delete('/taxes/:id', protectAdmin, deleteAdminTax);

// Admin GMV & Financial Reporting
router.get('/gmv/overview', protectAdmin, getAdminGmvOverview);
router.get('/gmv/summary', protectAdmin, getAdminGmvSummary);
router.get('/gmv/transactions', protectAdmin, listAdminGmvTransactions);
router.get('/gmv/breakdown', protectAdmin, getAdminGmvBreakdown);
router.get('/gmv/export', protectAdmin, exportAdminGmvTransactions);
router.get('/gmv/audit-logs', protectAdmin, getAdminFinancialAuditLogs);
router.get('/gmv/reconciliation', protectAdmin, getAdminReconciliationExceptions);
router.post('/gmv/reconciliation/run', protectAdmin, triggerAdminReconciliation);
router.patch('/gmv/reconciliation/:exceptionId', protectAdmin, updateAdminReconciliationException);
router.get('/refunds', protectAdmin, listAdminRefunds);

export default router;
