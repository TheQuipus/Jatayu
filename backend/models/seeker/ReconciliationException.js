import { DataTypes } from 'sequelize';
import seekerDb from '../../config/db/seeker.js';

const ReconciliationException = seekerDb.define('ReconciliationException', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  exceptionType: {
    type: DataTypes.STRING(50),
    allowNull: false,
  },
  severity: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'medium',
  },
  bookingId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  paymentId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  refundId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  payoutId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  expectedAmountPaise: {
    type: DataTypes.BIGINT,
    allowNull: true,
  },
  actualAmountPaise: {
    type: DataTypes.BIGINT,
    allowNull: true,
  },
  status: {
    type: DataTypes.STRING(30),
    allowNull: false,
    defaultValue: 'open',
  },
  resolutionNotes: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  resolvedByAdminId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  resolvedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  metadata: {
    type: DataTypes.JSON,
    allowNull: true,
  },
}, {
  timestamps: true,
  indexes: [
    { name: 're_status_severity', fields: ['status', 'severity'] },
    { name: 're_type_status', fields: ['exceptionType', 'status'] },
    { name: 're_booking_id', fields: ['bookingId'] },
  ],
});

export default ReconciliationException;
