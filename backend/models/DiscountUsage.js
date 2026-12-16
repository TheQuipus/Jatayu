import { DataTypes } from 'sequelize';
import adminDb from '../config/db/admin.js';

const DiscountUsage = adminDb.define('DiscountUsage', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  discountId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  seekerId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  bookingId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  expertId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  originalFeePaise: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
  },
  discountAmountPaise: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
  },
  finalFeePaise: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
  },
  status: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'applied',
  },
  appliedAt: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  timestamps: true,
  indexes: [
    { name: 'discount_usages_discount_seeker_status', fields: ['discountId', 'seekerId', 'status'] },
    { name: 'discount_usages_booking_unique', unique: true, fields: ['bookingId'] },
  ],
});

export default DiscountUsage;
