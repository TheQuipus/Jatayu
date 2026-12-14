import { DataTypes } from 'sequelize';
import adminDb from '../config/db/admin.js';

const Category = adminDb.define('Category', {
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
    { name: 'categories_status_deleted', fields: ['status', 'isDeleted'] },
    { name: 'categories_normalized_name', unique: true, fields: ['normalizedName'] },
  ],
});

export default Category;
