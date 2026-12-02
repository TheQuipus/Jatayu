import { pathToFileURL } from 'node:url';
import { DataTypes } from 'sequelize';
import BookingReview from '../models/seeker/BookingReview.js';
import seekerDb from '../config/db/seeker.js';

function hasColumn(columns, name) {
  return Boolean(columns?.[name] || columns?.[name.toLowerCase()]);
}

export async function migrateBookingReviews(db = seekerDb) {
  await db.authenticate();
  await BookingReview.sync();

  const queryInterface = db.getQueryInterface();
  const tableName = 'BookingReviews';
  const columns = await queryInterface.describeTable(tableName);

  if (!hasColumn(columns, 'categoryRatings')) {
    await queryInterface.addColumn(tableName, 'categoryRatings', {
      type: DataTypes.JSON,
      allowNull: true,
      defaultValue: null,
    });
    console.log('[Booking Reviews] Added column BookingReviews.categoryRatings.');
  }

  if (!hasColumn(columns, 'recommendationScore')) {
    await queryInterface.addColumn(tableName, 'recommendationScore', {
      type: DataTypes.INTEGER,
      allowNull: true,
      defaultValue: null,
    });
    console.log('[Booking Reviews] Added column BookingReviews.recommendationScore.');
  }

  console.log('Booking reviews table ready.');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  migrateBookingReviews()
    .catch((error) => {
      console.error('Review migration failed:', error.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      await seekerDb.close();
    });
}
