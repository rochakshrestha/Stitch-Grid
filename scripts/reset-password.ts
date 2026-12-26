import { resolve } from 'node:path';
import { createDb } from '../apps/api/src/db/client.ts';
import { resetUserPasswordDirect } from '../apps/api/src/auth.ts';

const [, , email, newPassword] = process.argv;

if (!email || !newPassword) {
  console.error('Usage: bun scripts/reset-password.ts <email> <new-password>');
  process.exit(1);
}

const dbPath = process.env.STITCHGRID_DB || resolve(import.meta.dir, '../data/stitchgrid.sqlite');
const { db, sqlite } = createDb(dbPath);

try {
  const user = await resetUserPasswordDirect(db, email, newPassword);
  console.log(`Password updated for ${user.email}. All existing sessions have been signed out.`);
} catch (err) {
  console.error((err as Error)?.message || err);
  process.exitCode = 1;
} finally {
  sqlite.close();
}
