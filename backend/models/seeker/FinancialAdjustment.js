import { DataTypes } from 'sequelize';
import seekerDb from '../../config/db/seeker.js';

const FinancialAdjustment = seekerDb.define('FinancialAdjustment', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  bookingId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  snapshotId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  adjustmentType: {
    type: DataTypes.STRING(40),
    allowNull: false,
  },
  amountPaise: {
    type: DataTypes.BIGINT,
    allowNull: false,
    defaultValue: 0,
  },
  currency: {
    type: DataTypes.CHAR(3),
    allowNull: false,
    defaultValue: 'INR',
  },
  reason: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  status: {
    type: DataTypes.STRING(30),
    allowNull: false,
    defaultValue: 'applied',
  },
  createdByAdminId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  metadata: {
    type: DataTypes.JSON,
    allowNull: true,
  },
}, {
  timestamps: true,
  indexes: [
    { name: 'fa_booking_id', fields: ['bookingId'] },
    { name: 'fa_snapshot_id', fields: ['snapshotId'] },
    { name: 'fa_type_status', fields: ['adjustmentType', 'status'] },
  ],
});

export default FinancialAdjustment;
