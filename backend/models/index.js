import { expertDb, seekerDb, adminDb, sequelize } from '../config/db/index.js';
import Expert from './Expert.js';
import Seeker from './seeker/Seeker.js';
import SeekerSession from './seeker/SeekerSession.js';
import SeekerLifecycleEvent from './seeker/SeekerLifecycleEvent.js';
import Credential from './Credential.js';
import Availability from './Availability.js';
import Setting from './Setting.js';
import Admin from './Admin.js';
import AdminSession from './AdminSession.js';
import SeekerCreditTransaction from './seeker/SeekerCreditTransaction.js';
import RazorpayWebhookEvent from './seeker/RazorpayWebhookEvent.js';
import Booking from './seeker/Booking.js';
import BookingAuditLog from './seeker/BookingAuditLog.js';
import BookingReview from './seeker/BookingReview.js';
import BookingPayment from './seeker/BookingPayment.js';
import BookingTranscriptSession from './seeker/BookingTranscriptSession.js';
import BookingTranscriptSegment from './seeker/BookingTranscriptSegment.js';
import BookingExtension from './seeker/BookingExtension.js';
import BookingMessage from './seeker/BookingMessage.js';
import DigilockerVerification from './DigilockerVerification.js';
import DigilockerDocument from './DigilockerDocument.js';
import Notification from './Notification.js';
import ExpertSession from './ExpertSession.js';
import ExpertSecurityChallenge from './ExpertSecurityChallenge.js';
import ExpertCalendarConnection from './ExpertCalendarConnection.js';
import ExpertLifecycleEvent from './ExpertLifecycleEvent.js';
import ExpertSampleAnswer from './ExpertSampleAnswer.js';
import BookingCalendarEvent from './seeker/BookingCalendarEvent.js';
import BookingDispute from './seeker/BookingDispute.js';
import ExpertPayout from './seeker/ExpertPayout.js';
import SupportTicket from './SupportTicket.js';
import SupportReply from './SupportReply.js';
import Category from './Category.js';
import CategoryAuditLog from './CategoryAuditLog.js';
import Discount from './Discount.js';
import DiscountUsage from './DiscountUsage.js';
import DiscountAuditLog from './DiscountAuditLog.js';
import SessionType from './SessionType.js';
import SessionTypeAuditLog from './SessionTypeAuditLog.js';
import CommissionConfig from './CommissionConfig.js';
import CommissionAuditLog from './CommissionAuditLog.js';
import TaxConfig from './TaxConfig.js';
import TaxCategoryMapping from './TaxCategoryMapping.js';
import TaxAuditLog from './TaxAuditLog.js';
import BookingFinancialSnapshot from './seeker/BookingFinancialSnapshot.js';
import BookingPaymentStage from './seeker/BookingPaymentStage.js';
import BookingRefund from './seeker/BookingRefund.js';
import FinancialAuditLog from './seeker/FinancialAuditLog.js';
import FinancialAdjustment from './seeker/FinancialAdjustment.js';
import ReconciliationException from './seeker/ReconciliationException.js';

// Expert-module relationships (same database connection)
Expert.hasMany(Credential, { foreignKey: 'expertId', as: 'credentials', onDelete: 'CASCADE' });
Credential.belongsTo(Expert, { foreignKey: 'expertId', as: 'expert' });

Expert.hasMany(Availability, { foreignKey: 'expertId', as: 'availabilities', onDelete: 'CASCADE' });
Availability.belongsTo(Expert, { foreignKey: 'expertId', as: 'expert' });
Expert.hasMany(ExpertSession, { foreignKey: 'expertId', as: 'sessions', onDelete: 'CASCADE' });
ExpertSession.belongsTo(Expert, { foreignKey: 'expertId', as: 'expert' });
Expert.hasMany(ExpertSecurityChallenge, { foreignKey: 'expertId', as: 'securityChallenges', onDelete: 'CASCADE' });
ExpertSecurityChallenge.belongsTo(Expert, { foreignKey: 'expertId', as: 'expert' });
Expert.hasMany(ExpertCalendarConnection, { foreignKey: 'expertId', as: 'calendarConnections', onDelete: 'CASCADE' });
ExpertCalendarConnection.belongsTo(Expert, { foreignKey: 'expertId', as: 'expert' });
Expert.hasMany(ExpertLifecycleEvent, { foreignKey: 'expertId', as: 'lifecycleEvents', onDelete: 'CASCADE' });
ExpertLifecycleEvent.belongsTo(Expert, { foreignKey: 'expertId', as: 'expert' });
Expert.hasMany(ExpertSampleAnswer, { foreignKey: 'expertId', as: 'sampleAnswers', onDelete: 'CASCADE' });
ExpertSampleAnswer.belongsTo(Expert, { foreignKey: 'expertId', as: 'expert' });

Expert.hasOne(DigilockerVerification, {
  foreignKey: 'expertId',
  as: 'digilockerVerification',
  onDelete: 'CASCADE',
});
DigilockerVerification.belongsTo(Expert, { foreignKey: 'expertId', as: 'expert' });
DigilockerVerification.hasMany(DigilockerDocument, {
  foreignKey: 'verificationId',
  as: 'documents',
  onDelete: 'CASCADE',
});
DigilockerDocument.belongsTo(DigilockerVerification, {
  foreignKey: 'verificationId',
  as: 'verification',
});

Seeker.hasMany(SeekerCreditTransaction, {
  foreignKey: 'seekerId',
  as: 'creditTransactions',
  onDelete: 'CASCADE',
});
SeekerCreditTransaction.belongsTo(Seeker, { foreignKey: 'seekerId', as: 'seeker' });
Seeker.hasMany(SeekerSession, {
  foreignKey: 'seekerId',
  as: 'sessions',
  onDelete: 'CASCADE',
});
SeekerSession.belongsTo(Seeker, { foreignKey: 'seekerId', as: 'seeker' });
Seeker.hasMany(SeekerLifecycleEvent, {
  foreignKey: 'seekerId',
  as: 'lifecycleEvents',
  onDelete: 'CASCADE',
});
SeekerLifecycleEvent.belongsTo(Seeker, { foreignKey: 'seekerId', as: 'seeker' });

Seeker.hasMany(Booking, { foreignKey: 'seekerId', as: 'bookings', onDelete: 'CASCADE' });
Booking.belongsTo(Seeker, { foreignKey: 'seekerId', as: 'seeker' });
Booking.hasOne(BookingReview, { foreignKey: 'bookingId', as: 'review' });
BookingReview.belongsTo(Booking, { foreignKey: 'bookingId', as: 'booking' });
Booking.hasMany(BookingPayment, { foreignKey: 'bookingId', as: 'payments', onDelete: 'CASCADE' });
BookingPayment.belongsTo(Booking, { foreignKey: 'bookingId', as: 'booking' });
Booking.hasOne(BookingTranscriptSession, { foreignKey: 'bookingId', as: 'transcriptSession', onDelete: 'CASCADE' });
BookingTranscriptSession.belongsTo(Booking, { foreignKey: 'bookingId', as: 'booking' });
Booking.hasMany(BookingTranscriptSegment, { foreignKey: 'bookingId', as: 'transcriptSegments', onDelete: 'CASCADE' });
BookingTranscriptSegment.belongsTo(Booking, { foreignKey: 'bookingId', as: 'booking' });
Booking.hasOne(BookingExtension, { foreignKey: 'bookingId', as: 'extension', onDelete: 'CASCADE' });
BookingExtension.belongsTo(Booking, { foreignKey: 'bookingId', as: 'booking' });
Booking.hasMany(BookingMessage, { foreignKey: 'bookingId', as: 'messages', onDelete: 'CASCADE' });
BookingMessage.belongsTo(Booking, { foreignKey: 'bookingId', as: 'booking' });
Booking.hasMany(BookingCalendarEvent, { foreignKey: 'bookingId', as: 'calendarEvents', onDelete: 'CASCADE' });
BookingCalendarEvent.belongsTo(Booking, { foreignKey: 'bookingId', as: 'booking' });
Booking.hasMany(BookingDispute, { foreignKey: 'bookingId', as: 'disputes', onDelete: 'CASCADE' });
BookingDispute.belongsTo(Booking, { foreignKey: 'bookingId', as: 'booking' });
Booking.hasOne(ExpertPayout, { foreignKey: 'bookingId', as: 'payout', onDelete: 'CASCADE' });
ExpertPayout.belongsTo(Booking, { foreignKey: 'bookingId', as: 'booking' });
Booking.hasMany(BookingAuditLog, { foreignKey: 'bookingId', as: 'auditLogs', onDelete: 'CASCADE' });
BookingAuditLog.belongsTo(Booking, { foreignKey: 'bookingId', as: 'booking' });
Booking.hasOne(BookingFinancialSnapshot, { foreignKey: 'bookingId', as: 'financialSnapshot', onDelete: 'CASCADE' });
BookingFinancialSnapshot.belongsTo(Booking, { foreignKey: 'bookingId', as: 'booking' });
Booking.hasMany(BookingPaymentStage, { foreignKey: 'bookingId', as: 'paymentStages', onDelete: 'CASCADE' });
BookingPaymentStage.belongsTo(Booking, { foreignKey: 'bookingId', as: 'booking' });
BookingFinancialSnapshot.hasMany(BookingPaymentStage, { foreignKey: 'snapshotId', as: 'paymentStages', onDelete: 'CASCADE' });
BookingPaymentStage.belongsTo(BookingFinancialSnapshot, { foreignKey: 'snapshotId', as: 'snapshot' });
BookingPaymentStage.hasMany(BookingPayment, { foreignKey: 'stageId', as: 'payments' });
BookingPayment.belongsTo(BookingPaymentStage, { foreignKey: 'stageId', as: 'stage' });
Booking.hasMany(BookingRefund, { foreignKey: 'bookingId', as: 'refunds', onDelete: 'CASCADE' });
BookingRefund.belongsTo(Booking, { foreignKey: 'bookingId', as: 'booking' });
BookingPayment.hasMany(BookingRefund, { foreignKey: 'paymentId', as: 'refunds' });
BookingRefund.belongsTo(BookingPayment, { foreignKey: 'paymentId', as: 'payment' });
Booking.hasMany(FinancialAdjustment, { foreignKey: 'bookingId', as: 'financialAdjustments', onDelete: 'CASCADE' });
FinancialAdjustment.belongsTo(Booking, { foreignKey: 'bookingId', as: 'booking' });

// Admin-module relationships (same database connection)
Admin.hasMany(AdminSession, { foreignKey: 'adminId', as: 'sessions', onDelete: 'CASCADE' });
AdminSession.belongsTo(Admin, { foreignKey: 'adminId', as: 'admin' });
SupportTicket.hasMany(SupportReply, { foreignKey: 'ticketId', as: 'replies', onDelete: 'CASCADE' });
SupportReply.belongsTo(SupportTicket, { foreignKey: 'ticketId', as: 'ticket' });
Discount.hasMany(DiscountUsage, { foreignKey: 'discountId', as: 'usages', onDelete: 'CASCADE' });
DiscountUsage.belongsTo(Discount, { foreignKey: 'discountId', as: 'discount' });
Discount.hasMany(DiscountAuditLog, { foreignKey: 'discountId', as: 'auditLogs', onDelete: 'CASCADE' });
DiscountAuditLog.belongsTo(Discount, { foreignKey: 'discountId', as: 'discount' });
TaxConfig.hasMany(TaxCategoryMapping, { foreignKey: 'taxConfigId', as: 'categoryMappings', onDelete: 'CASCADE' });
TaxCategoryMapping.belongsTo(TaxConfig, { foreignKey: 'taxConfigId', as: 'taxConfig' });
TaxConfig.hasMany(TaxAuditLog, { foreignKey: 'taxConfigId', as: 'auditLogs', onDelete: 'CASCADE' });
TaxAuditLog.belongsTo(TaxConfig, { foreignKey: 'taxConfigId', as: 'taxConfig' });

export {
  expertDb,
  seekerDb,
  adminDb,
  sequelize,
  Expert,
  Seeker,
  SeekerSession,
  SeekerLifecycleEvent,
  Credential,
  Availability,
  Setting,
  Admin,
  AdminSession,
  SeekerCreditTransaction,
  RazorpayWebhookEvent,
  Booking,
  BookingAuditLog,
  BookingReview,
  BookingPayment,
  BookingTranscriptSession,
  BookingTranscriptSegment,
  BookingExtension,
  BookingMessage,
  DigilockerVerification,
  DigilockerDocument,
  Notification,
  ExpertSession,
  ExpertSecurityChallenge,
  ExpertCalendarConnection,
  ExpertLifecycleEvent,
  ExpertSampleAnswer,
  BookingCalendarEvent,
  BookingDispute,
  ExpertPayout,
  SupportTicket,
  SupportReply,
  Category,
  CategoryAuditLog,
  Discount,
  DiscountUsage,
  DiscountAuditLog,
  SessionType,
  SessionTypeAuditLog,
  CommissionConfig,
  CommissionAuditLog,
  TaxConfig,
  TaxCategoryMapping,
  TaxAuditLog,
  BookingFinancialSnapshot,
  BookingPaymentStage,
  BookingRefund,
  FinancialAuditLog,
  FinancialAdjustment,
  ReconciliationException,
};
