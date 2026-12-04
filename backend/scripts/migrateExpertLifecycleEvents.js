import expertDb from '../config/db/expert.js';
import ExpertLifecycleEvent from '../models/ExpertLifecycleEvent.js';

async function migrate() {
  await expertDb.authenticate();
  await ExpertLifecycleEvent.sync();
  console.log('Expert lifecycle events table migrated successfully.');
}

migrate()
  .catch((error) => {
    console.error('Expert lifecycle events migration failed:', error);
    process.exitCode = 1;
  })
  .finally(() => expertDb.close());

