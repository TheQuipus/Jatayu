import { DataTypes } from 'sequelize';
import adminDb from '../config/db/admin.js';

const CommissionAuditLog = adminDb.define('CommissionAuditLog', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  commissionConfigId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  scope: {
    type: DataTypes.STRING(20),
    allowNull: false, // 'default' | 'individual'
  },
  expertId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  expertName: {
    type: DataTypes.STRING(180),
    allowNull: true,
  },
  action: {
    type: DataTypes.STRING(20),
    allowNull: false, // 'created' | 'updated' | 'reset'
  },
  previousPercentage: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: true,
  },
  updatedPercentage: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: true,
  },
  previousType: {
    type: DataTypes.STRING(20),
    allowNull: true,
  },
  updatedType: {
    type: DataTypes.STRING(20),
    allowNull: true,
  },
  actorId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  actorName: {
    type: DataTypes.STRING(180),
    allowNull: false,
  },
  notes: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
}, {
  timestamps: true,
  indexes: [
    { name: 'commission_audit_logs_expert_created', fields: ['expertId', 'createdAt'] },
    { name: 'commission_audit_logs_scope_created', fields: ['scope', 'createdAt'] },
  ],
});

export default CommissionAuditLog;
