import { DataTypes } from 'sequelize';
import adminDb from '../config/db/admin.js';

const Discount = adminDb.define('Discount', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  name: {
    type: DataTypes.STRING(150),
    allowNull: false,
  },
  code: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  normalizedCode: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  discountType: {
    type: DataTypes.STRING(20),
    allowNull: false,
  },
  discountValue: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
  },
  scope: {
    type: DataTypes.STRING(30),
    allowNull: false,
  },
  applicableCategoryIds: {
    type: DataTypes.JSON,
    allowNull: true,
  },
  applicableSessionTypes: {
    type: DataTypes.JSON,
    allowNull: true,
  },
  applicableExpertIds: {
    type: DataTypes.JSON,
    allowNull: true,
  },
  applicableServices: {
    type: DataTypes.JSON,
    allowNull: true,
  },
  createdByRole: {
    type: DataTypes.STRING(20),
    allowNull: false,
  },
  createdById: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  createdByName: {
    type: DataTypes.STRING(180),
    allowNull: false,
  },
  expertId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  startDate: {
    type: DataTypes.DATE,
    allowNull: false,
  },
  endDate: {
    type: DataTypes.DATE,
    allowNull: false,
  },
  usageLimit: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: true,
  },
  perUserLimit: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: true,
  },
  usageCount: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  status: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'active',
  },
  overriddenByAdmin: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  allowExpertDiscountOverride: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  isDeleted: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  deletedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
}, {
  timestamps: true,
  indexes: [
    { name: 'discounts_status_deleted_dates', fields: ['status', 'isDeleted', 'startDate', 'endDate'] },
    { name: 'discounts_scope_status', fields: ['scope', 'status', 'isDeleted'] },
    { name: 'discounts_expert_id', fields: ['expertId', 'isDeleted'] },
    { name: 'discounts_created_by_role', fields: ['createdByRole', 'isDeleted'] },
    { name: 'discounts_normalized_code', fields: ['normalizedCode'] },
  ],
});

export default Discount;
