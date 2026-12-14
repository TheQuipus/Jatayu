import { pathToFileURL } from 'node:url';
import adminDb from '../config/db/admin.js';
import SessionType from '../models/SessionType.js';
import SessionTypeAuditLog from '../models/SessionTypeAuditLog.js';

export async function ensureSessionTypesSchema() {
  await SessionType.sync();
  await SessionTypeAuditLog.sync();
}

async function main() {
  await adminDb.authenticate();
  await ensureSessionTypesSchema();
  console.log('Session types schema migrated successfully.');
}

const isDirectRun = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isDirectRun) {
  main()
    .catch((error) => {
      console.error('Session types migration failed:', error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await adminDb.close();
    });
}
