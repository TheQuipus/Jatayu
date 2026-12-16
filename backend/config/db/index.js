import expertDb from './expert.js';
import seekerDb from './seeker.js';
import adminDb from './admin.js';
import { ensureExpertColumns } from '../../scripts/migrateExpertColumns.js';
import { ensureExpertSampleAnswersTable } from '../../scripts/migrateExpertSampleAnswers.js';
import { ensureBookingCancellationSchema } from '../../scripts/migrateBookingCancellation.js';
import { migrateBookingReviews } from '../../scripts/migrateBookingReviews.js';
import { ensureSeekerColumns } from '../../scripts/migrateSeekerColumns.js';
import { ensureBookingDisputesSchema } from '../../scripts/migrateBookingDisputes.js';
import { ensureDiscountsSchema } from '../../scripts/migrateDiscounts.js';
import { ensureSessionTypesSchema } from '../../scripts/migrateSessionTypes.js';
import { ensureCommissionAndTaxSchema } from '../../scripts/migrateCommissionAndTax.js';
import { ensureGmvFinancialsSchema } from '../../scripts/migrateGmvFinancials.js';

export { expertDb, seekerDb, adminDb };

/** @deprecated Use expertDb — kept for backward compatibility with existing imports. */
export const sequelize = expertDb;

const databases = [
  { name: 'expert', db: expertDb, envVar: 'EXPERT_DB_NAME', defaultName: 'jatayu_expert_db' },
  { name: 'seeker', db: seekerDb, envVar: 'SEEKER_DB_NAME', defaultName: 'jatayu_seeker_db' },
  { name: 'admin', db: adminDb, envVar: 'ADMIN_DB_NAME', defaultName: 'jatayu_admin_db' },
];

export async function connectAllDatabases() {
  for (const { name, db, envVar, defaultName } of databases) {
    const dbName = process.env[envVar] || process.env.DB_NAME || defaultName;
    await db.authenticate();
    console.log(`MySQL ${name} database (${dbName}) connection established successfully.`);
  }
}

export async function syncAllDatabases(syncOptions = {}) {
  await expertDb.sync(syncOptions);
  await ensureExpertColumns(expertDb);
  await ensureExpertSampleAnswersTable(expertDb);
  console.log('Expert database tables synchronized.');

  await ensureBookingCancellationSchema(seekerDb);
  await seekerDb.sync(syncOptions);
  await ensureBookingCancellationSchema(seekerDb);
  await migrateBookingReviews(seekerDb);
  await ensureSeekerColumns(seekerDb);
  await ensureBookingDisputesSchema(seekerDb);
  await ensureGmvFinancialsSchema(seekerDb);
  console.log('Seeker database tables synchronized.');

  await adminDb.sync(syncOptions);
  await ensureDiscountsSchema(adminDb, seekerDb);
  await ensureSessionTypesSchema();
  await ensureCommissionAndTaxSchema(adminDb, seekerDb);
  console.log('Admin database tables synchronized.');
}

export async function closeAllDatabases() {
  await Promise.all([expertDb.close(), seekerDb.close(), adminDb.close()]);
}
