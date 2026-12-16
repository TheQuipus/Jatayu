import { pathToFileURL } from 'node:url';
import { DataTypes } from 'sequelize';
import seekerDb from '../config/db/seeker.js';
import BookingFinancialSnapshot from '../models/seeker/BookingFinancialSnapshot.js';
import BookingPaymentStage from '../models/seeker/BookingPaymentStage.js';
import BookingRefund from '../models/seeker/BookingRefund.js';
import FinancialAuditLog from '../models/seeker/FinancialAuditLog.js';
import FinancialAdjustment from '../models/seeker/FinancialAdjustment.js';
import ReconciliationException from '../models/seeker/ReconciliationException.js';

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

async function addColumnsIfMissing(queryInterface, tableName, columnsToAdd) {
  if (!tableName) return;
  const columns = await queryInterface.describeTable(tableName).catch(() => null);
  if (!columns) return;

  for (const [colName, colDef] of columnsToAdd) {
    if (!hasColumn(columns, colName)) {
      await queryInterface.addColumn(tableName, colName, colDef);
      console.log(`[Auto-Migrate] Added ${tableName}.${colName}.`);
    }
  }
}

export async function ensureGmvFinancialsSchema(seekerConn = seekerDb) {
  await BookingFinancialSnapshot.sync();
  await BookingPaymentStage.sync();
  await BookingRefund.sync();
  await FinancialAuditLog.sync();
  await FinancialAdjustment.sync();
  await ReconciliationException.sync();

  if (!seekerConn) return;

  const seekerQI = seekerConn.getQueryInterface();
  const tableMap = await listTablesMap(seekerQI);

  const paymentsTable = tableMap.get('bookingpayments');
  await addColumnsIfMissing(seekerQI, paymentsTable, [
    ['stageId', { type: DataTypes.UUID, allowNull: true }],
    ['paymentType', { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'full' }],
    ['paymentMethod', { type: DataTypes.STRING(40), allowNull: true }],
    ['idempotencyKey', { type: DataTypes.STRING(120), allowNull: true, unique: true }],
    ['initiatedAt', { type: DataTypes.DATE, allowNull: true }],
  ]);

  const payoutsTable = tableMap.get('expertpayouts');
  await addColumnsIfMissing(seekerQI, payoutsTable, [
    ['snapshotId', { type: DataTypes.UUID, allowNull: true }],
    ['commissionGstPaise', { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, defaultValue: 0 }],
    ['refundAdjustmentPaise', { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 }],
    ['payoutEligibilityStatus', { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'pending' }],
    ['failedAt', { type: DataTypes.DATE, allowNull: true }],
    ['failureReason', { type: DataTypes.TEXT, allowNull: true }],
  ]);
}

async function main() {
  await seekerDb.authenticate();
  await ensureGmvFinancialsSchema(seekerDb);
  console.log('GMV financial schema migrated successfully.');
}

const isDirectRun = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isDirectRun) {
  main()
    .catch((error) => {
      console.error('GMV financial migration failed:', error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await Promise.allSettled([seekerDb.close()]);
    });
}
