import { DataTypes } from 'sequelize';
import adminDb from '../config/db/admin.js';

const TaxCategoryMapping = adminDb.define('TaxCategoryMapping', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  taxConfigId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  sessionTypeId: {
    type: DataTypes.STRING(100),
    allowNull: false,
  },
  activeSessionTypeKey: {
    type: DataTypes.STRING(120),
    allowNull: true,
    unique: true,
  },
}, {
  timestamps: true,
  indexes: [
    { name: 'tax_category_mappings_tax_id', fields: ['taxConfigId'] },
    { name: 'tax_category_mappings_session_type_id', fields: ['sessionTypeId'] },
    { name: 'tax_category_mappings_active_session_type', unique: true, fields: ['activeSessionTypeKey'] },
  ],
});

export default TaxCategoryMapping;
