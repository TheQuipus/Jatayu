import { DataTypes } from 'sequelize';
import adminDb from '../config/db/admin.js';

const TaxConfig = adminDb.define('TaxConfig', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  name: {
    type: DataTypes.STRING(150),
    allowNull: false,
  },
  normalizedName: {
    type: DataTypes.STRING(150),
    allowNull: false,
  },
  percentage: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: false,
  },
  applicableSessionTypeIds: {
    type: DataTypes.JSON,
    allowNull: false,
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
  createdByAdminId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  updatedByAdminId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
}, {
  timestamps: true,
  indexes: [
    { name: 'tax_configs_status_deleted', fields: ['status', 'isDeleted'] },
    { name: 'tax_configs_normalized_name', fields: ['normalizedName', 'isDeleted'] },
  ],
});

export default TaxConfig;
