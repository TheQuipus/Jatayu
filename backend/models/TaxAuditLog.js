import { DataTypes } from 'sequelize';
import adminDb from '../config/db/admin.js';

const TaxAuditLog = adminDb.define('TaxAuditLog', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  taxConfigId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  taxName: {
    type: DataTypes.STRING(150),
    allowNull: false,
  },
  action: {
    type: DataTypes.STRING(20),
    allowNull: false, // 'created' | 'updated' | 'enabled' | 'disabled' | 'deleted'
  },
  previousPercentage: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: true,
  },
  updatedPercentage: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: true,
  },
  previousSessionTypeIds: {
    type: DataTypes.JSON,
    allowNull: true,
  },
  updatedSessionTypeIds: {
    type: DataTypes.JSON,
    allowNull: true,
  },
  previousStatus: {
    type: DataTypes.STRING(20),
    allowNull: true,
  },
  updatedStatus: {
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
}, {
  timestamps: true,
  indexes: [
    { name: 'tax_audit_logs_tax_created', fields: ['taxConfigId', 'createdAt'] },
  ],
});

export default TaxAuditLog;
