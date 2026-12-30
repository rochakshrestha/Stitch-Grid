import { resolve } from 'node:path';
import { createDb } from '../apps/api/src/db/client.ts';
import { resetUserPasswordDirect } from '../apps/api/src/auth.ts';

const [, , email] = process.argv;

let newPassword = process.env.STITCHGRID_NEW_PASSWORD ?? '';
if (!newPassword && !process.stdin.isTTY) {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  newPassword = Buffer.concat(chunks).toString('utf8').split(/\r?\n/)[0]?.trim() ?? '';
}

if (!email || !newPassword) {
  console.error(
    'Usage: STITCHGRID_NEW_PASSWORD=... bun scripts/reset-password.ts <email>\n' +
      '   or: printf "%s\\n" "$NEW_PASSWORD" | bun scripts/reset-password.ts <email>',
  );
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
