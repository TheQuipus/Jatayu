import { DataTypes } from 'sequelize';
import adminDb from '../config/db/admin.js';

const DiscountAuditLog = adminDb.define('DiscountAuditLog', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  discountId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  discountName: {
    type: DataTypes.STRING(150),
    allowNull: false,
  },
  action: {
    type: DataTypes.STRING(50),
    allowNull: false,
  },
  actorId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  actorName: {
    type: DataTypes.STRING(180),
    allowNull: true,
  },
  actorRole: {
    type: DataTypes.STRING(32),
    allowNull: true,
  },
  details: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  metadata: {
    type: DataTypes.JSON,
    allowNull: true,
  },
  occurredAt: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  timestamps: true,
  indexes: [
    { name: 'discount_audit_logs_discount_occurred', fields: ['discountId', 'occurredAt'] },
    { name: 'discount_audit_logs_occurred', fields: ['occurredAt'] },
  ],
});

export default DiscountAuditLog;
