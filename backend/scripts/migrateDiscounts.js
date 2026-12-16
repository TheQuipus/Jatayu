import { pathToFileURL } from 'node:url';
import { DataTypes } from 'sequelize';
import adminDb from '../config/db/admin.js';
import seekerDb from '../config/db/seeker.js';
import Discount from '../models/Discount.js';
import DiscountUsage from '../models/DiscountUsage.js';
import DiscountAuditLog from '../models/DiscountAuditLog.js';

async function listTablesMap(queryInterface) {
  const tables = await queryInterface.showAllTables();
  const map = new Map();
  for (const entry of tables || []) {
    const name = typeof entry === 'string'
      ? entry
      : String(entry?.tableName || entry?.TABLE_NAME || entry?.name || '');
    if (name) map.set(name.toLowerCase(), name);
  }
  return map;
}

function hasColumn(columns, name) {
  return Boolean(columns?.[name] || columns?.[name.toLowerCase()]);
}

export async function ensureDiscountsSchema(admin = adminDb, seeker = seekerDb) {
  await Discount.sync();
  await DiscountUsage.sync();
  await DiscountAuditLog.sync();

  const adminQI = admin.getQueryInterface();
  const adminTables = await listTablesMap(adminQI);
  const discountsTable = adminTables.get('discounts');
  if (discountsTable) {
    const discountCols = await adminQI.describeTable(discountsTable);
    if (!hasColumn(discountCols, 'allowExpertDiscountOverride')) {
      await adminQI.addColumn(discountsTable, 'allowExpertDiscountOverride', {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      });
      console.log(`[Auto-Migrate] Added ${discountsTable}.allowExpertDiscountOverride.`);
    }
  }

  const queryInterface = seeker.getQueryInterface();
  const tableMap = await listTablesMap(queryInterface);
  const bookingsTable = tableMap.get('bookings');
  if (!bookingsTable) return;

  const columns = await queryInterface.describeTable(bookingsTable);

  const columnsToAdd = [
    ['originalConsultationFee', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true }],
    ['discountId', { type: DataTypes.UUID, allowNull: true }],
    ['discountName', { type: DataTypes.STRING(150), allowNull: true }],
    ['discountCode', { type: DataTypes.STRING(50), allowNull: true }],
    ['discountSource', { type: DataTypes.STRING(20), allowNull: true }],
    ['discountScope', { type: DataTypes.STRING(30), allowNull: true }],
    ['discountType', { type: DataTypes.STRING(20), allowNull: true }],
    ['discountValue', { type: DataTypes.DECIMAL(10, 2), allowNull: true }],
    ['discountAmount', { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 }],
  ];

  for (const [colName, colDef] of columnsToAdd) {
    if (!hasColumn(columns, colName)) {
      await queryInterface.addColumn(bookingsTable, colName, colDef);
      console.log(`[Auto-Migrate] Added ${bookingsTable}.${colName}.`);
    }
  }
}

async function main() {
  await adminDb.authenticate();
  await seekerDb.authenticate();
  await ensureDiscountsSchema(adminDb, seekerDb);
  console.log('Discounts schema migrated successfully.');
}

const isDirectRun = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isDirectRun) {
  main()
    .catch((error) => {
      console.error('Discounts migration failed:', error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await Promise.allSettled([adminDb.close(), seekerDb.close()]);
    });
}
