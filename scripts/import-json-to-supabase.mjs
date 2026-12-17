// One-time import: push an existing data.json into Supabase so the live shared
// app picks up current orders/users/sessions. Uses the service role key.
// Usage: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/import-json-to-supabase.mjs [path/to/data.json]
import fs from 'node:fs';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}

const file = process.argv[2] ?? process.env.DB_PATH ?? 'data.json';
const db = JSON.parse(fs.readFileSync(file, 'utf8'));

const { createClient } = await import('@supabase/supabase-js');
const supabase = createClient(url, key, { auth: { persistSession: false } });

const meta = [
  { key: 'stageLayout', value: db.stageLayout ?? 6 },
  { key: 'approvalLayout', value: db.approvalLayout ?? 1 },
];
const userRows = (db.users ?? []).map((u) => ({
  id: u.id,
  username: u.username,
  password_hash: u.password_hash,
  role: u.role,
  can_mark: !!u.can_mark,
  can_upload: !!u.can_upload,
  approved: u.approved !== false,
  created_at: u.created_at,
  removed: !!u.removed,
}));
const orderRows = (db.orders ?? []).map((o) => ({
  id: o.id,
  order_no: o.order_no,
  customer: o.customer ?? '',
  color: o.color,
  size: o.size ?? '',
  notes: o.notes ?? '',
  urgent: !!o.urgent,
  stage: o.stage,
  created_by: o.created_by,
  created_at: o.created_at,
  updated_at: o.updated_at,
  lines: o.lines ?? [],
  events: o.events ?? [],
}));
const sessionRows = (db.sessions ?? []).map((s) => ({
  token: s.token,
  user_id: s.user_id,
  expires_at: Number(s.expires_at),
}));

for (const [table, rows] of [['meta', meta], ['users', userRows], ['orders', orderRows], ['sessions', sessionRows]]) {
  if (!rows.length) continue;
  const { error } = await supabase.from(table).upsert(rows, { onConflict: table === 'meta' ? 'key' : 'id' });
  if (error) {
    console.error(`Failed to import ${table}: ${error.message}`);
    process.exit(1);
  }
  console.log(`Imported ${rows.length} ${table}(s).`);
}
console.log('Done. Your data is now in Supabase.');
