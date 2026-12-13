// Creates the owner account on first run. Credentials come from the
// environment so no password is committed: OWNER_USER / OWNER_PASS.
import { db, save, nextId, nowIso } from './src/db.js';
import { hashPassword } from './src/auth.js';

const username = (process.env.OWNER_USER ?? 'owner').trim();
const password = process.env.OWNER_PASS ?? '';

if (db.users.some((u) => u.role === 'owner')) {
  console.log('An owner account already exists; nothing to do.');
} else if (password.length < 6) {
  console.error('First run: set OWNER_PASS (at least 6 characters) so the owner account can be created.');
  console.error('Example: $env:OWNER_PASS="choose-a-password"; npm run seed');
  process.exit(1);
} else {
  db.users.push({
    id: nextId('users'),
    username,
    password_hash: hashPassword(password),
    role: 'owner',
    can_upload: true,
    created_at: nowIso(),
  });
  save();
  console.log(`Owner account created: ${username}`);
}
