// Creates the owner account on first run. Credentials come from the
// environment so no password is committed: OWNER_USER / OWNER_PASS.
// With Supabase configured this also loads the cloud dataset first.
import { db, init, ensureOwner } from './src/db.js';

const password = process.env.OWNER_PASS ?? '';

async function main() {
  await init();
  if (db.users.some((u) => u.role === 'owner')) {
    console.log('An owner account already exists; nothing to do.');
  } else if (password.length < 6) {
    console.error('First run: set OWNER_PASS (at least 6 characters) so the owner account can be created.');
    console.error('Example: $env:OWNER_PASS="choose-a-password"; npm run seed');
    process.exit(1);
  } else {
    await ensureOwner();
  }
}

main();
