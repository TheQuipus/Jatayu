import { DataTypes } from 'sequelize';
import seekerDb from '../../config/db/seeker.js';

const FinancialAuditLog = seekerDb.define('FinancialAuditLog', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  entityType: {
    type: DataTypes.STRING(50),
    allowNull: false,
  },
  entityId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  bookingId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  eventType: {
    type: DataTypes.STRING(60),
    allowNull: false,
  },
  actorRole: {
    type: DataTypes.STRING(30),
    allowNull: false,
  },
  actorId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  reason: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  previousValues: {
    type: DataTypes.JSON,
    allowNull: true,
  },
  updatedValues: {
    type: DataTypes.JSON,
    allowNull: true,
  },
  transactionReference: {
    type: DataTypes.STRING(120),
    allowNull: true,
  },
  calculationVersion: {
    type: DataTypes.STRING(32),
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
    { name: 'fal_entity_occurred', fields: ['entityType', 'entityId', 'occurredAt'] },
    { name: 'fal_booking_occurred', fields: ['bookingId', 'occurredAt'] },
    { name: 'fal_event_type', fields: ['eventType', 'occurredAt'] },
  ],
});

export default FinancialAuditLog;
