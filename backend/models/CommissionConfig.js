import { DataTypes } from 'sequelize';
import adminDb from '../config/db/admin.js';

const CommissionConfig = adminDb.define('CommissionConfig', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  scope: {
    type: DataTypes.STRING(20),
    allowNull: false, // 'default' | 'individual'
  },
  expertId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  percentage: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: false,
  },
  status: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'active',
  },
  activeScopeKey: {
    type: DataTypes.STRING(120),
    allowNull: true,
    unique: true,
  },
  updatedByAdminId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  updatedByAdminName: {
    type: DataTypes.STRING(180),
    allowNull: true,
  },
}, {
  timestamps: true,
  indexes: [
    { name: 'commission_configs_scope_status', fields: ['scope', 'status'] },
    { name: 'commission_configs_expert_status', fields: ['expertId', 'status'] },
    { name: 'commission_configs_active_scope_key', unique: true, fields: ['activeScopeKey'] },
  ],
});

export default CommissionConfig;
