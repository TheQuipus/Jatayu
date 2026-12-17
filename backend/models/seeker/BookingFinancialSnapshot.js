import { DataTypes } from 'sequelize';
import seekerDb from '../../config/db/seeker.js';

const BookingFinancialSnapshot = seekerDb.define('BookingFinancialSnapshot', {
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
  seekerId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  expertId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  categoryId: {
    type: DataTypes.STRING(100),
    allowNull: true,
  },
  categoryName: {
    type: DataTypes.STRING(150),
    allowNull: true,
  },
  sessionTypeId: {
    type: DataTypes.STRING(100),
    allowNull: true,
  },
  sessionTypeName: {
    type: DataTypes.STRING(150),
    allowNull: true,
  },
  consultationType: {
    type: DataTypes.STRING(50),
    allowNull: false,
  },
  originalPricePaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
  },
  quantity: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
    defaultValue: 1,
  },
  grossGmvPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
  },
  selectedDiscountId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  selectedDiscountName: {
    type: DataTypes.STRING(150),
    allowNull: true,
  },
  selectedDiscountCode: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  discountCreatorRole: {
    type: DataTypes.STRING(20),
    allowNull: true,
  },
  discountCreatorId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  discountScope: {
    type: DataTypes.STRING(30),
    allowNull: true,
  },
  discountType: {
    type: DataTypes.STRING(20),
    allowNull: true,
  },
  discountValue: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: true,
  },
  appliedDiscountPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  allowExpertDiscountOverrideSnapshot: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
  },
  discountFundingSource: {
    type: DataTypes.STRING(30),
    allowNull: true,
  },
  quipusDiscountPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  expertDiscountPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  totalDiscountPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  netBookingValuePaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
  },
  taxableAmountPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
  },
  taxConfigId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  taxName: {
    type: DataTypes.STRING(150),
    allowNull: true,
  },
  customerTaxRate: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: false,
    defaultValue: 0,
  },
  customerTaxPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  customerChargesPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  totalCustomerPayablePaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
  },
  creditsAppliedPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  cashPayablePaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
  },
  commissionConfigId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  commissionType: {
    type: DataTypes.STRING(20),
    allowNull: true,
  },
  commissionRate: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: false,
    defaultValue: 0,
  },
  commissionBaseType: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  commissionBasePaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  platformCommissionPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  commissionGstRate: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: false,
    defaultValue: 0,
  },
  commissionGstPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  expertPayablePaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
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
  totalRefundedPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  netGmvPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
  },
  totalCollectedPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  netCollectedPaise: {
    type: DataTypes.BIGINT.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  currency: {
    type: DataTypes.CHAR(3),
    allowNull: false,
    defaultValue: 'INR',
  },
  paymentModel: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'single',
  },
  calculationVersion: {
    type: DataTypes.STRING(32),
    allowNull: false,
    defaultValue: 'gmv-v1',
  },
  commercialRuleVersion: {
    type: DataTypes.STRING(32),
    allowNull: false,
    defaultValue: 'rule-v1',
  },
  gmvStatus: {
    type: DataTypes.STRING(30),
    allowNull: false,
    defaultValue: 'not_recognised',
  },
  gmvRecognisedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  isFinalized: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true,
  },
  finalizedAt: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
  metadata: {
    type: DataTypes.JSON,
    allowNull: true,
  },
}, {
  timestamps: true,
  indexes: [
    { name: 'bfs_booking_id_unique', unique: true, fields: ['bookingId'] },
    { name: 'bfs_seeker_id', fields: ['seekerId'] },
    { name: 'bfs_expert_id', fields: ['expertId'] },
    { name: 'bfs_gmv_status_recognised', fields: ['gmvStatus', 'gmvRecognisedAt'] },
    { name: 'bfs_created_at', fields: ['createdAt'] },
    { name: 'bfs_payment_model', fields: ['paymentModel'] },
    { name: 'bfs_category_session', fields: ['categoryId', 'sessionTypeId'] },
  ],
});

export default BookingFinancialSnapshot;
