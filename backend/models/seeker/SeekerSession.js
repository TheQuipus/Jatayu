import { DataTypes } from 'sequelize';
import seekerDb from '../../config/db/seeker.js';

const SeekerSession = seekerDb.define('SeekerSession', {
  id: {
    type: DataTypes.UUID,
    primaryKey: true,
  },
  seekerId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  device: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  ipAddress: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  lastActivityAt: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
  expiresAt: {
    type: DataTypes.DATE,
    allowNull: false,
  },
  revokedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
}, {
  timestamps: true,
  indexes: [
    { fields: ['seekerId', 'createdAt'] },
    { fields: ['seekerId', 'revokedAt'] },
  ],
});

export default SeekerSession;

