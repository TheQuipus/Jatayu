import { DataTypes } from 'sequelize';
import adminDb from '../config/db/admin.js';

const SessionTypeAuditLog = adminDb.define('SessionTypeAuditLog', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  sessionTypeId: {
    type: DataTypes.STRING(100),
    allowNull: false,
  },
  sessionTypeName: {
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
    { name: 'session_type_audit_logs_type_occurred', fields: ['sessionTypeId', 'occurredAt'] },
    { name: 'session_type_audit_logs_occurred', fields: ['occurredAt'] },
  ],
});

export default SessionTypeAuditLog;
