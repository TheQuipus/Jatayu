import { DataTypes } from 'sequelize';
import adminDb from '../config/db/admin.js';

const CategoryAuditLog = adminDb.define('CategoryAuditLog', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  categoryId: {
    type: DataTypes.STRING(100),
    allowNull: false,
  },
  categoryName: {
    type: DataTypes.STRING(120),
    allowNull: false,
  },
  action: {
    type: DataTypes.STRING(40),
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
    type: DataTypes.STRING(64),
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
    { name: 'category_audit_logs_category_occurred', fields: ['categoryId', 'occurredAt'] },
    { name: 'category_audit_logs_occurred', fields: ['occurredAt'] },
  ],
});

export default CategoryAuditLog;
