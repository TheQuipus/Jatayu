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

async function indexNameSet(queryInterface, tableName) {
  try {
    const indexes = await queryInterface.showIndex(tableName);
    return new Set(indexes.map((index) => String(index.name || '').toLowerCase()));
  } catch {
    return new Set();
  }
}

function hasColumn(columns, columnName) {
  return Boolean(columns?.[columnName] || columns?.[columnName.toLowerCase()]);
}

export async function ensureBookingCancellationSchema(db = seekerDb) {
  const queryInterface = db.getQueryInterface();
  const tableMap = await listTablesMap(queryInterface);
  const bookingsTable = tableMap.get('bookings') || null;

  if (bookingsTable) {
    const bookingColumns = await queryInterface.describeTable(bookingsTable);
    const bookingAdditions = {
      cancelledAt: { type: DataTypes.DATE, allowNull: true },
      cancelledByRole: { type: DataTypes.STRING(20), allowNull: true },
      cancelledById: { type: DataTypes.UUID, allowNull: true },
      cancellationReasonCode: { type: DataTypes.STRING(50), allowNull: true },
      cancellationNotes: { type: DataTypes.TEXT, allowNull: true },
      expertCancellationNotes: { type: DataTypes.TEXT, allowNull: true },
      cancellationIdempotencyKey: { type: DataTypes.STRING(100), allowNull: true },
      cancellationTier: { type: DataTypes.STRING(30), allowNull: true },
      refundPercentage: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      refundCashAmount: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      refundCreditsAmount: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      refundReviewStatus: { type: DataTypes.STRING(30), allowNull: true },
    };

    for (const [columnName, definition] of Object.entries(bookingAdditions)) {
      if (!hasColumn(bookingColumns, columnName)) {
        await queryInterface.addColumn(bookingsTable, columnName, definition);
        console.log(`[Auto-Migrate] Added column ${bookingsTable}.${columnName}.`);
      }
    }

    const bookingIndexes = await indexNameSet(queryInterface, bookingsTable);
    if (!bookingIndexes.has('bookings_cancel_idempotency_key')) {
      try {
        await queryInterface.addIndex(bookingsTable, ['id', 'cancellationIdempotencyKey'], {
          name: 'bookings_cancel_idempotency_key',
        });
        console.log(`[Auto-Migrate] Created index bookings_cancel_idempotency_key on ${bookingsTable}.`);
      } catch (err) {
        if (!String(err.message || '').includes('Duplicate key name')) {
          console.warn('[Auto-Migrate] Index bookings_cancel_idempotency_key warning:', err.message);
        }
      }
    }
  }

  let auditTable = tableMap.get('bookingauditlogs') || null;
  if (!auditTable) {
    if (!bookingsTable) {
      return;
    }
    await queryInterface.createTable('BookingAuditLogs', {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      bookingId: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
          model: bookingsTable,
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      actorRole: {
        type: DataTypes.STRING(20),
        allowNull: false,
      },
      actorId: {
        type: DataTypes.UUID,
        allowNull: true,
      },
      action: {
        type: DataTypes.STRING(60),
        allowNull: false,
      },
      previousStatus: {
        type: DataTypes.STRING(40),
        allowNull: true,
      },
      newStatus: {
        type: DataTypes.STRING(40),
        allowNull: true,
      },
      reasonCode: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      notes: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      metadata: {
        type: DataTypes.JSON,
        allowNull: true,
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
      },
    });
    const refreshedMap = await listTablesMap(queryInterface);
    auditTable = refreshedMap.get('bookingauditlogs') || 'BookingAuditLogs';
    console.log(`[Auto-Migrate] Created table ${auditTable}.`);
  } else {
    const auditColumns = await queryInterface.describeTable(auditTable);
    const auditAdditions = {
      bookingId: { type: DataTypes.UUID, allowNull: false },
      actorRole: { type: DataTypes.STRING(20), allowNull: false },
      actorId: { type: DataTypes.UUID, allowNull: true },
      action: { type: DataTypes.STRING(60), allowNull: false },
      previousStatus: { type: DataTypes.STRING(40), allowNull: true },
      newStatus: { type: DataTypes.STRING(40), allowNull: true },
      reasonCode: { type: DataTypes.STRING(50), allowNull: true },
      notes: { type: DataTypes.TEXT, allowNull: true },
      metadata: { type: DataTypes.JSON, allowNull: true },
    };

    for (const [columnName, definition] of Object.entries(auditAdditions)) {
      if (!hasColumn(auditColumns, columnName)) {
        await queryInterface.addColumn(auditTable, columnName, definition);
        console.log(`[Auto-Migrate] Added column ${auditTable}.${columnName}.`);
      }
    }
  }

  const auditIndexes = await indexNameSet(queryInterface, auditTable);
  if (!auditIndexes.has('booking_audit_logs_booking_created')) {
    try {
      await queryInterface.addIndex(auditTable, ['bookingId', 'createdAt'], {
        name: 'booking_audit_logs_booking_created',
      });
      console.log(`[Auto-Migrate] Created index booking_audit_logs_booking_created on ${auditTable}.`);
    } catch (err) {
      if (!String(err.message || '').includes('Duplicate key name')) {
        console.warn('[Auto-Migrate] Index booking_audit_logs_booking_created warning:', err.message);
      }
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  seekerDb.authenticate()
    .then(() => ensureBookingCancellationSchema(seekerDb))
    .then(() => {
      console.log('Booking cancellation migration complete.');
    })
    .catch((error) => {
      console.error('Booking cancellation migration failed:', error);
      process.exitCode = 1;
    })
    .finally(() => seekerDb.close());
}
