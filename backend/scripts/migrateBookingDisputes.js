import seekerDb from '../config/db/seeker.js';
import BookingDispute from '../models/seeker/BookingDispute.js';

async function migrate() {
  await seekerDb.authenticate();
  await BookingDispute.sync();
  console.log('Booking disputes table migrated successfully.');
}

migrate()
  .catch((error) => {
    console.error('Booking disputes migration failed:', error);
    process.exitCode = 1;
  })
  .finally(() => seekerDb.close());

