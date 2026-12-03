import { pathToFileURL } from 'node:url';
import { DataTypes } from 'sequelize';
import expertDb from '../config/db/expert.js';

async function resolveTableName(db, preferredName) {
  const queryInterface = db.getQueryInterface();
  for (const candidate of [preferredName, preferredName.toLowerCase()]) {
    try {
      await queryInterface.describeTable(candidate);
      return candidate;
    } catch {
      // try next candidate
    }
  }

  const dbName = db.config?.database || process.env.EXPERT_DB_NAME || process.env.DB_NAME;
  const [rows] = await db.query(
    `SELECT TABLE_NAME AS tableName
     FROM INFORMATION_SCHEMA.TABLES
     WHERE (TABLE_SCHEMA = ? OR TABLE_SCHEMA = DATABASE())
       AND LOWER(TABLE_NAME) = LOWER(?)
     LIMIT 1`,
    { replacements: [dbName, preferredName] },
  );
  return rows?.[0]?.tableName || null;
}

async function indexNameSet(db, tableName) {
  try {
    const queryInterface = db.getQueryInterface();
    const indexes = await queryInterface.showIndex(tableName);
    return new Set(indexes.map((index) => String(index.name || '').toLowerCase()));
  } catch {
    return new Set();
  }
}

function hasColumn(columns, columnName) {
  return Boolean(columns?.[columnName] || columns?.[columnName.toLowerCase()]);
}

export async function ensureExpertSampleAnswersTable(db = expertDb) {
  const queryInterface = db.getQueryInterface();
  let tableName = await resolveTableName(db, 'ExpertSampleAnswers');

  if (!tableName) {
    const expertsTable = (await resolveTableName(db, 'Experts')) || 'Experts';
    await queryInterface.createTable('ExpertSampleAnswers', {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      expertId: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
          model: expertsTable,
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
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
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
      },
    });
    tableName = (await resolveTableName(db, 'ExpertSampleAnswers')) || 'ExpertSampleAnswers';
    console.log(`[Auto-Migrate] Created table ${tableName}.`);
  } else {
    const columns = await queryInterface.describeTable(tableName);
    const additions = {
      expertId: { type: DataTypes.UUID, allowNull: false },
      question: { type: DataTypes.STRING(300), allowNull: false },
      answer: { type: DataTypes.TEXT, allowNull: true, defaultValue: null },
      isPublished: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      source: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'ai' },
      sortOrder: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      publishedAt: { type: DataTypes.DATE, allowNull: true, defaultValue: null },
    };

    for (const [columnName, definition] of Object.entries(additions)) {
      if (!hasColumn(columns, columnName)) {
        await queryInterface.addColumn(tableName, columnName, definition);
        console.log(`[Auto-Migrate] Added column ${tableName}.${columnName}.`);
      }
    }
  }

  const indexes = await indexNameSet(db, tableName);

  const requiredIndexes = [
    {
      name: 'idx_expert_sample_answers_expert_sort',
      fields: ['expertId', 'sortOrder', 'createdAt'],
    },
    {
      name: 'idx_expert_sample_answers_expert_pub',
      fields: ['expertId', 'isPublished', 'sortOrder'],
    },
  ];

  for (const idx of requiredIndexes) {
    if (!indexes.has(idx.name.toLowerCase())) {
      try {
        await queryInterface.addIndex(tableName, idx.fields, { name: idx.name });
        console.log(`[Auto-Migrate] Created index ${idx.name} on ${tableName}.`);
      } catch (err) {
        if (!String(err.message || '').includes('Duplicate key name')) {
          console.warn(`[Auto-Migrate] Index ${idx.name} warning:`, err.message);
        }
      }
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  expertDb.authenticate()
    .then(() => ensureExpertSampleAnswersTable(expertDb))
    .then(() => {
      console.log('ExpertSampleAnswers migration complete.');
    })
    .catch((error) => {
      console.error('ExpertSampleAnswers migration failed:', error);
      process.exitCode = 1;
    })
    .finally(() => expertDb.close());
}
