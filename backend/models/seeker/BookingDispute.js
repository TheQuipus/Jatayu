import { DataTypes } from 'sequelize';
import seekerDb from '../../config/db/seeker.js';

const BookingDispute = seekerDb.define('BookingDispute', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  disputeNumber: {
    type: DataTypes.STRING(32),
    allowNull: false,
    unique: true,
  },
  bookingId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  activeDisputeKey: {
    type: DataTypes.STRING(80),
    allowNull: true,
    unique: true,
  },
  seekerId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  expertId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  raisedByRole: {
    type: DataTypes.ENUM('seeker', 'expert', 'admin'),
    allowNull: false,
  },
  raisedById: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  supportTicketId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  reasonCode: {
    type: DataTypes.STRING(64),
    allowNull: false,
  },
  reasonLabels: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: null,
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  status: {
    type: DataTypes.ENUM(
      'open',
      'under_review',
      'dismissed',
      'warned',
      'suspended',
      'blacklisted',
      'resolved',
    ),
    allowNull: false,
    defaultValue: 'open',
  },
  actionTaken: {
    type: DataTypes.STRING(32),
    allowNull: true,
    defaultValue: null,
  },
  resolutionType: {
    type: DataTypes.ENUM('refund_seeker', 'release_payout', 'no_action'),
    allowNull: true,
    defaultValue: null,
  },
  resolutionNotes: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  warningMessage: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  resolvedByAdminId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  resolvedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
}, {
  timestamps: true,
  indexes: [
    { name: 'booking_disputes_status_created', fields: ['status', 'createdAt'] },
    { name: 'booking_disputes_expert_status', fields: ['expertId', 'status'] },
    { name: 'booking_disputes_seeker_status', fields: ['seekerId', 'status'] },
    { name: 'booking_disputes_booking_created', fields: ['bookingId', 'createdAt'] },
  ],
});

export default BookingDispute;

