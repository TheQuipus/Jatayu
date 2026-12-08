import { DataTypes } from 'sequelize';
import seekerDb from '../../config/db/seeker.js';

const BookingAuditLog = seekerDb.define('BookingAuditLog', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  bookingId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  actorRole: {
    type: DataTypes.STRING(20),
    allowNull: false,
  },
  actorId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  action: {
    type: DataTypes.STRING(60),
    allowNull: false,
  },
  previousStatus: {
    type: DataTypes.STRING(40),
    allowNull: true,
  },
  newStatus: {
    type: DataTypes.STRING(40),
    allowNull: true,
  },
  reasonCode: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  notes: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  metadata: {
    type: DataTypes.JSON,
    allowNull: true,
  },
}, {
  timestamps: true,
  indexes: [
    {
      name: 'booking_audit_logs_booking_created',
      fields: ['bookingId', 'createdAt'],
    },
  ],
});

export default BookingAuditLog;
