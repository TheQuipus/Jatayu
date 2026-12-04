import { DataTypes } from 'sequelize';
import expertDb from '../config/db/expert.js';

const ExpertLifecycleEvent = expertDb.define('ExpertLifecycleEvent', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  expertId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  category: {
    type: DataTypes.STRING(32),
    allowNull: false,
    defaultValue: 'account',
  },
  eventType: {
    type: DataTypes.STRING(64),
    allowNull: false,
  },
  title: {
    type: DataTypes.STRING(180),
    allowNull: false,
  },
  badgeLabel: {
    type: DataTypes.STRING(40),
    allowNull: false,
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  actorType: {
    type: DataTypes.STRING(24),
    allowNull: false,
    defaultValue: 'system',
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
  metadata: {
    type: DataTypes.JSON,
    allowNull: true,
  },
  dedupeKey: {
    type: DataTypes.STRING(190),
    allowNull: true,
    unique: true,
  },
  occurredAt: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  timestamps: true,
  indexes: [
    {
      name: 'expert_lifecycle_events_expert_occurred',
      fields: ['expertId', 'occurredAt'],
    },
    {
      name: 'expert_lifecycle_events_expert_category',
      fields: ['expertId', 'category', 'occurredAt'],
    },
  ],
});

export default ExpertLifecycleEvent;

