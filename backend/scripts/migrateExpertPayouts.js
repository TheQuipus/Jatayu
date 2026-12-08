import seekerDb from '../config/db/seeker.js';
import ExpertPayout from '../models/seeker/ExpertPayout.js';

async function migrate() {
  await seekerDb.authenticate();
  await ExpertPayout.sync();
  console.log('Expert payouts table migrated successfully.');
}

migrate()
  .catch((error) => {
    console.error('Expert payouts migration failed:', error);
    process.exitCode = 1;
  })
  .finally(() => seekerDb.close());

