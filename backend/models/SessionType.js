import { DataTypes } from 'sequelize';
import adminDb from '../config/db/admin.js';

const SessionType = adminDb.define('SessionType', {
  id: {
    type: DataTypes.STRING(100),
    primaryKey: true,
  },
  name: {
    type: DataTypes.STRING(120),
    allowNull: false,
  },
  normalizedName: {
    type: DataTypes.STRING(120),
    allowNull: false,
    unique: true,
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  technicalKey: {
    type: DataTypes.STRING(64),
    allowNull: true,
  },
  isOperationallySupported: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  aliases: {
    type: DataTypes.JSON,
    allowNull: true,
  },
  status: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'active',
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
    { name: 'session_types_status_deleted', fields: ['status', 'isDeleted'] },
    { name: 'session_types_normalized_name', unique: true, fields: ['normalizedName'] },
  ],
});

export default SessionType;
