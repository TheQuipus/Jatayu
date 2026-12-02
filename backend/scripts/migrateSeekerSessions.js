import seekerDb from '../config/db/seeker.js';
import SeekerSession from '../models/seeker/SeekerSession.js';

async function migrate() {
  await seekerDb.authenticate();
  await SeekerSession.sync();
  console.log('Seeker session tables migrated successfully.');
}

migrate()
  .catch((error) => {
    console.error('Seeker session migration failed:', error);
    process.exitCode = 1;
  })
  .finally(() => seekerDb.close());

