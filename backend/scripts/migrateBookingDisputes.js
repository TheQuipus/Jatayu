import { pathToFileURL } from 'node:url';
import { DataTypes } from 'sequelize';
import seekerDb from '../config/db/seeker.js';
import BookingDispute from '../models/seeker/BookingDispute.js';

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

function readColumnMeta(columns, name) {
  return columns?.[name] || columns?.[name.toLowerCase()] || null;
}

export async function ensureBookingDisputesSchema(db = seekerDb) {
  await BookingDispute.sync();

  const queryInterface = db.getQueryInterface();
  const tableMap = await listTablesMap(queryInterface);
  const tableName = tableMap.get('bookingdisputes') || 'BookingDisputes';
  const columns = await queryInterface.describeTable(tableName);

  const activeDisputeMeta = readColumnMeta(columns, 'activeDisputeKey');
  const activeKeyType = String(activeDisputeMeta?.type || '').toUpperCase();
  if (activeDisputeMeta && !activeKeyType.includes('VARCHAR(80)')) {
    await queryInterface.changeColumn(tableName, 'activeDisputeKey', {
      type: DataTypes.STRING(80),
      allowNull: true,
    });
    console.log(`[Auto-Migrate] Updated ${tableName}.activeDisputeKey to VARCHAR(80).`);
  }

  if (!hasColumn(columns, 'reasonLabels')) {
    await queryInterface.addColumn(tableName, 'reasonLabels', {
      type: DataTypes.JSON,
      allowNull: true,
      defaultValue: null,
    });
    console.log(`[Auto-Migrate] Added column ${tableName}.reasonLabels.`);
  }

  if (!hasColumn(columns, 'actionTaken')) {
    await queryInterface.addColumn(tableName, 'actionTaken', {
      type: DataTypes.STRING(32),
      allowNull: true,
      defaultValue: null,
    });
    console.log(`[Auto-Migrate] Added column ${tableName}.actionTaken.`);
  }

  if (!hasColumn(columns, 'warningMessage')) {
    await queryInterface.addColumn(tableName, 'warningMessage', {
      type: DataTypes.TEXT,
      allowNull: true,
      defaultValue: null,
    });
    console.log(`[Auto-Migrate] Added column ${tableName}.warningMessage.`);
  }

  const statusMeta = readColumnMeta(columns, 'status');
  const statusType = String(statusMeta?.type || '').toLowerCase();
  const requiredStatuses = ['open', 'under_review', 'dismissed', 'warned', 'suspended', 'blacklisted', 'resolved'];
  const missingStatusValue = requiredStatuses.some((val) => !statusType.includes(`'${val}'`));
  if (statusMeta && missingStatusValue) {
    await db.query(
      `ALTER TABLE \`${tableName}\` MODIFY COLUMN \`status\` ENUM('open','under_review','dismissed','warned','suspended','blacklisted','resolved') NOT NULL DEFAULT 'open'`,
    );
    console.log(`[Auto-Migrate] Expanded ${tableName}.status ENUM.`);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  seekerDb.authenticate()
    .then(() => ensureBookingDisputesSchema(seekerDb))
    .then(() => {
      console.log('Booking disputes table migrated successfully.');
    })
    .catch((error) => {
      console.error('Booking disputes migration failed:', error);
      process.exitCode = 1;
    })
    .finally(() => seekerDb.close());
}
