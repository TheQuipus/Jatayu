import { DataTypes } from 'sequelize';
import seekerDb from '../../config/db/seeker.js';

const ExpertPayout = seekerDb.define('ExpertPayout', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  bookingId: {
    type: DataTypes.UUID,
    allowNull: false,
    unique: true,
  },
  snapshotId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  expertId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  grossConsultationFeePaise: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
  },
  extensionFeePaise: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  platformCommissionPaise: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  commissionGstPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  commissionConfigId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  commissionType: {
    type: DataTypes.STRING(20),
    allowNull: true,
  },
  commissionPercentage: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: true,
  },
  tdsPaise: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  refundAdjustmentPaise: {
    type: DataTypes.BIGINT,
    allowNull: false,
    defaultValue: 0,
  },
  netAmountPaise: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
  },
  currency: {
    type: DataTypes.STRING(3),
    allowNull: false,
    defaultValue: 'INR',
  },
  payoutEligibilityStatus: {
    type: DataTypes.STRING(30),
    allowNull: false,
    defaultValue: 'pending',
  },
  status: {
    type: DataTypes.ENUM('queued', 'on_hold', 'processing', 'paid', 'failed', 'cancelled'),
    allowNull: false,
    defaultValue: 'queued',
  },
  holdReason: {
    type: DataTypes.STRING(64),
    allowNull: true,
  },
  batchRef: {
    type: DataTypes.STRING(64),
    allowNull: true,
  },
  transferReference: {
    type: DataTypes.STRING(128),
    allowNull: true,
    unique: true,
  },
  queuedAt: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
  heldAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  processedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  paidAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  failedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  failureReason: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  processedByAdminId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  notes: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
}, {
  timestamps: true,
  indexes: [
    { name: 'expert_payouts_status_queued', fields: ['status', 'queuedAt'] },
    { name: 'expert_payouts_expert_status', fields: ['expertId', 'status'] },
  ],
});

export default ExpertPayout;

