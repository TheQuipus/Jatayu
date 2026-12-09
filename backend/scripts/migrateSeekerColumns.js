import { pathToFileURL } from 'node:url';
import { DataTypes } from 'sequelize';
import seekerDb from '../config/db/seeker.js';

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

export async function ensureSeekerColumns(db = seekerDb) {
  const queryInterface = db.getQueryInterface();
  const tableMap = await listTablesMap(queryInterface);
  const seekersTable = tableMap.get('seekers');
  if (!seekersTable) return;

  const columns = await queryInterface.describeTable(seekersTable);

  if (!hasColumn(columns, 'isBlacklisted')) {
    await queryInterface.addColumn(seekersTable, 'isBlacklisted', {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    });
    console.log(`[Auto-Migrate] Added column ${seekersTable}.isBlacklisted.`);
  }

  if (!hasColumn(columns, 'blacklistedAt')) {
    await queryInterface.addColumn(seekersTable, 'blacklistedAt', {
      type: DataTypes.DATE,
      allowNull: true,
      defaultValue: null,
    });
    console.log(`[Auto-Migrate] Added column ${seekersTable}.blacklistedAt.`);
  }

  try {
    const indexes = await queryInterface.showIndex(seekersTable);
    const hasBlacklistIdx = indexes.some(
      (idx) => String(idx.name || '').toLowerCase() === 'idx_seekers_is_blacklisted',
    );
    if (!hasBlacklistIdx) {
      await queryInterface.addIndex(seekersTable, ['isBlacklisted'], {
        name: 'idx_seekers_is_blacklisted',
      });
      console.log(`[Auto-Migrate] Created index idx_seekers_is_blacklisted on ${seekersTable}.`);
    }
  } catch (idxErr) {
    if (!String(idxErr.message || '').includes('Duplicate key name')) {
      console.warn('[Auto-Migrate] Index idx_seekers_is_blacklisted warning:', idxErr.message);
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  seekerDb.authenticate()
    .then(() => ensureSeekerColumns(seekerDb))
    .then(() => {
      console.log('Seeker columns migration completed.');
    })
    .catch((error) => {
      console.error('Seeker columns migration failed:', error);
      process.exitCode = 1;
    })
    .finally(() => seekerDb.close());
}

