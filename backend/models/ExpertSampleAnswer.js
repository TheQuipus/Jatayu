import { DataTypes } from 'sequelize';
import expertDb from '../config/db/expert.js';

const ExpertSampleAnswer = expertDb.define('ExpertSampleAnswer', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
    allowNull: false,
  },
  expertId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  question: {
    type: DataTypes.STRING(300),
    allowNull: false,
  },
  answer: {
    type: DataTypes.TEXT,
    allowNull: true,
    defaultValue: null,
  },
  isPublished: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  source: {
    type: DataTypes.STRING(24),
    allowNull: false,
    defaultValue: 'ai',
  },
  sortOrder: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  publishedAt: {
    type: DataTypes.DATE,
    allowNull: true,
    defaultValue: null,
  },
}, {
  tableName: 'ExpertSampleAnswers',
  timestamps: true,
  indexes: [
    {
      name: 'idx_expert_sample_answers_expert_sort',
      fields: ['expertId', 'sortOrder', 'createdAt'],
    },
    {
      name: 'idx_expert_sample_answers_expert_pub',
      fields: ['expertId', 'isPublished', 'sortOrder'],
    },
  ],
});

export default ExpertSampleAnswer;
