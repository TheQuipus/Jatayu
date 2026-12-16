import { pathToFileURL } from 'node:url';
import { DataTypes } from 'sequelize';
import adminDb from '../config/db/admin.js';
import seekerDb from '../config/db/seeker.js';
import CommissionConfig from '../models/CommissionConfig.js';
import CommissionAuditLog from '../models/CommissionAuditLog.js';
import TaxConfig from '../models/TaxConfig.js';
import TaxCategoryMapping from '../models/TaxCategoryMapping.js';
import TaxAuditLog from '../models/TaxAuditLog.js';

async function addColumnIfMissing(queryInterface, tableName, columnName, definition) {
  const tableDesc = await queryInterface.describeTable(tableName).catch(() => null);
  if (!tableDesc) return false;
  if (!tableDesc[columnName]) {
    await queryInterface.addColumn(tableName, columnName, definition);
    return true;
  }
  return false;
}

export async function ensureCommissionAndTaxSchema(
  adminConn = adminDb,
  seekerConn = seekerDb,
) {
  await CommissionConfig.sync();
  await CommissionAuditLog.sync();
  await TaxConfig.sync();
  await TaxCategoryMapping.sync();
  await TaxAuditLog.sync();

  if (seekerConn) {
    const seekerQI = seekerConn.getQueryInterface();
    await addColumnIfMissing(seekerQI, 'Bookings', 'sessionTypeId', {
      type: DataTypes.STRING(100),
      allowNull: true,
    });
    await addColumnIfMissing(seekerQI, 'Bookings', 'taxConfigId', {
      type: DataTypes.UUID,
      allowNull: true,
    });
    await addColumnIfMissing(seekerQI, 'Bookings', 'taxName', {
      type: DataTypes.STRING(150),
      allowNull: true,
    });
    await addColumnIfMissing(seekerQI, 'Bookings', 'taxPercentage', {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: true,
    });
    await addColumnIfMissing(seekerQI, 'Bookings', 'taxableAmount', {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
    });
    await addColumnIfMissing(seekerQI, 'Bookings', 'taxAmount', {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 0,
    });
    await addColumnIfMissing(seekerQI, 'Bookings', 'commissionConfigId', {
      type: DataTypes.UUID,
      allowNull: true,
    });
    await addColumnIfMissing(seekerQI, 'Bookings', 'commissionType', {
      type: DataTypes.STRING(20),
      allowNull: true,
    });
    await addColumnIfMissing(seekerQI, 'Bookings', 'commissionPercentage', {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: true,
    });
    await addColumnIfMissing(seekerQI, 'Bookings', 'commissionAmount', {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
    });

    await addColumnIfMissing(seekerQI, 'ExpertPayouts', 'commissionConfigId', {
      type: DataTypes.UUID,
      allowNull: true,
    });
    await addColumnIfMissing(seekerQI, 'ExpertPayouts', 'commissionType', {
      type: DataTypes.STRING(20),
      allowNull: true,
    });
    await addColumnIfMissing(seekerQI, 'ExpertPayouts', 'commissionPercentage', {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: true,
    });
  }
}

async function main() {
  await adminDb.authenticate();
  await seekerDb.authenticate();
  await ensureCommissionAndTaxSchema(adminDb, seekerDb);
  console.log('Commission and tax schema migrated successfully.');
}

const isDirectRun = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isDirectRun) {
  main()
    .catch((error) => {
      console.error('Commission and tax migration failed:', error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await Promise.all([adminDb.close(), seekerDb.close()]);
    });
}
