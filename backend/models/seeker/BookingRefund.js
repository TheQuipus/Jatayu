import { DataTypes } from 'sequelize';
import seekerDb from '../../config/db/seeker.js';

const BookingRefund = seekerDb.define('BookingRefund', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  bookingId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  paymentId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  gatewayRefundId: {
    type: DataTypes.STRING(120),
    allowNull: true,
    unique: true,
  },
  idempotencyKey: {
    type: DataTypes.STRING(120),
    allowNull: true,
    unique: true,
  },
  refundType: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'partial',
  },
  totalRefundPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
  },
  refundedServiceValuePaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  refundedCustomerTaxPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  refundedChargesPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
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
    allowNull: true,
  },
  status: {
    type: DataTypes.STRING(30),
    allowNull: false,
    defaultValue: 'requested',
  },
  approvedByAdminId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  approvedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  completedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  failureReason: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  gatewayResponse: {
    type: DataTypes.JSON,
    allowNull: true,
  },
}, {
  timestamps: true,
  indexes: [
    { name: 'br_booking_status', fields: ['bookingId', 'status'] },
    { name: 'br_payment_id', fields: ['paymentId'] },
    { name: 'br_completed_at', fields: ['completedAt'] },
  ],
});

export default BookingRefund;
