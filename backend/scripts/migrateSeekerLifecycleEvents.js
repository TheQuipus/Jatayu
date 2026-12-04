import seekerDb from '../config/db/seeker.js';
import SeekerLifecycleEvent from '../models/seeker/SeekerLifecycleEvent.js';

async function migrate() {
  await seekerDb.authenticate();
  await SeekerLifecycleEvent.sync();
  console.log('Seeker lifecycle events table migrated successfully.');
}

migrate()
  .catch((error) => {
    console.error('Seeker lifecycle events migration failed:', error);
    process.exitCode = 1;
  })
  .finally(() => seekerDb.close());

