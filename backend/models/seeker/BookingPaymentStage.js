import { DataTypes } from 'sequelize';
import seekerDb from '../../config/db/seeker.js';

const BookingPaymentStage = seekerDb.define('BookingPaymentStage', {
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
    allowNull: false,
  },
  stageNumber: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
  },
  stageLabel: {
    type: DataTypes.STRING(100),
    allowNull: true,
  },
  amountPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
  },
  serviceComponentPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  taxComponentPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  currency: {
    type: DataTypes.CHAR(3),
    allowNull: false,
    defaultValue: 'INR',
  },
  status: {
    type: DataTypes.STRING(30),
    allowNull: false,
    defaultValue: 'pending',
  },
  dueAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  paidAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  idempotencyKey: {
    type: DataTypes.STRING(120),
    allowNull: true,
    unique: true,
  },
}, {
  timestamps: true,
  indexes: [
    { name: 'bps_booking_stage_unique', unique: true, fields: ['bookingId', 'stageNumber'] },
    { name: 'bps_snapshot_id', fields: ['snapshotId'] },
    { name: 'bps_status', fields: ['status'] },
  ],
});

export default BookingPaymentStage;
