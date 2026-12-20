# Gemstone Orders

**Live website:** https://vaibhavfxtrader.github.io/orderHandle/

For your computer and phone to share the same login and orders, GitHub Pages
must be connected to a Supabase project. Supabase credentials are project-specific
and were not present in the repository or environment when this was set up, so
`docs/config.js` still needs the Project URL and anon/publishable key copied from
your Supabase dashboard before shared sign-in can work. Do not put a service-role
key in Pages or this file. See the Pages setup section below; desktop `data.json`
orders must also be imported into Supabase once to appear on the phone.

Order tracking for gemstone cutting: orders are written with each stone's colour and
per-shape size, then move through five production stages, ticked one at a time.

The live GitHub Pages site opens with a sign-in screen. With Supabase filled in
`docs/config.js` it stores orders in the cloud and shares one list across phones
and tablets; without it, sign-in is intentionally blocked on the published Pages
site (legacy browser orders can still be exported for migration). The Node app in this
repo is the server-backed version with password accounts, staff permissions granted
by the owner, and one order list for everyone.

## Stages

1. Order written
2. Cutting
3. MM
4. Israil
5. Gridle
6. Ready

Stages must be ticked in order. The last one can be unticked to correct a mistake.

## An order holds

- Stone **colour**
- One or more **shape lines**, each with its own **size** and piece count
  (e.g. Oval · 8x6 mm · 12 pcs, Round · 6x6 mm · 8 pcs — all in one order)
- Optional customer name and notes
- Who wrote it, when, and who ticked each stage

## Two versions

| | Live site (`docs/`) | Node app |
|---|---|---|
| Sign-in | Supabase Auth (email + password); new accounts need owner approval | email + password |
| Staff permissions | owner approves accounts and sets add-order / mark-stage permissions | owner creates staff logins, grants each permission, removes |
| Shared order list | yes via Supabase when `docs/config.js` is filled; otherwise sign-in is disabled | yes — one list for everyone on the server |
| Needs a server | no (Supabase is the backend) | yes |

> Without Supabase configured, the published Pages site will not allow sign-in or
> show device-local data as if it were shared. Fill in `docs/config.js` (project URL
> + anon key) to turn on shared cloud mode. The service_role key must never be placed
> in `docs/`.

## Roles

- **Owner** — creates/steps in for staff, approves or switches accounts off, grants permissions, and has full access. On GitHub Pages the owner account is provisioned once (see below); on the Node app the owner is seeded from `OWNER_USER` / `OWNER_PASS`.
- **Staff** — sign in with an email and password. On GitHub Pages the owner creates accounts in Supabase Authentication > Users, then approves each account in **Staff & permissions** and chooses whether it can add orders, mark stages, or both. On the Node app the owner creates the login and sets permissions directly.
- Owners control **Approved**, **Mark stages**, and **Create orders** separately. A staff member can be allowed to mark stages without being allowed to create orders. All approved accounts on a given backend share the same order list.

## Running it

Needs Node 18 or newer.

```powershell
# first run only: create the owner account (email + password)
$env:OWNER_USER="vaibhavaiwebsite@gmail.com"   # optional, this is the default
$env:OWNER_PASS="admin123@Ji"                  # optional, this is the default
npm run seed

npm start                                     # http://localhost:3000
```

Everyone signs in with an **email and password**. The owner account is
`vaibhavaiwebsite@gmail.com`.

### Where the data lives

- **With Supabase (recommended for a shared cloud dataset):** set `SUPABASE_URL`
  and `SUPABASE_SERVICE_ROLE_KEY`. The server loads all orders/users/sessions from
  Supabase on boot and writes every change back, so any device on any host shares
  one live dataset. Server-Sent Events push updates to every connected browser
  instantly.
- **Without Supabase:** data falls back to `data.json` on the server (or
  `$DATA_DIR`, a mounted disk). Still shared by everyone connected to that one
  server instance, but it lives on that host's disk.

The owner is seeded before the server starts. `PORT`, `DB_PATH`, `DATA_DIR`,
`OWNER_USER`, `OWNER_PASS`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and
`COOKIE_SECURE=1` (for HTTPS) are read from the environment.

## Supabase setup (one time)

1. Create a project at supabase.com and open **SQL Editor**.
2. Run the contents of `supabase/schema.sql` (creates `users`, `orders`,
   `sessions`, `meta` tables).
3. Copy **Project URL** and **service_role** key from
   **Settings → API**.
4. If you already have orders in `data.json`, import them once:
   ```powershell
   npm run db:import
   ```
   (it reads `data.json` by default; pass a path as the first argument to choose another).
5. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` on your host (Render →
   Environment) and redeploy. Keep the service_role key secret — never expose it
   to the browser.

## GitHub Pages + Supabase (static, shared)

Use this when you want the public Pages site to share one order list without
running the Node server.

1. Create a Supabase project. In the SQL Editor run `supabase/pages-schema.sql`
   (creates `profiles`, `orders`, an account-profile trigger, RLS policies, and adds
   both tables to the realtime publication). It is standalone; you do not need
   `supabase/schema.sql` for the Pages app.
2. Enable Email authentication (Authentication > Providers) and disable public
   sign-ups. The Pages login screen is sign-in only; create staff accounts in
   Supabase Authentication > Users, then approve them in the app. Use the Node
   server instead if you need the owner to create email/password staff logins in-app.
3. Copy the Project URL and the **anon (publishable)** key from Settings > API into
   `docs/config.js` (these cannot be filled automatically because they are specific
   to your Supabase project):

   ```js
   window.SUPABASE_CONFIG = {
     url: "https://YOUR-PROJECT.supabase.co",
     anonKey: "YOUR-ANON-KEY",
   };
   ```

   Commit and push that file so Pages serves it. The anon key is designed to be
   public; RLS protects the data. Never put the service_role key in the browser or
   in this file. Check that the live `config.js` reports your non-empty values
   before expecting phone sign-in or shared orders.
4. Provision the owner once. Add the owner's account in Authentication > Users,
   then run the owner-profile SQL below. This is the same email/password the owner
   will use on both desktop and phone.

   ```sql
   insert into public.profiles (id, email, username, role, can_mark, can_upload, approved)
   select id, email, email, 'owner', true, true, true
   from auth.users
   where email = 'owner@example.com'
   on conflict (id) do update
     set role = 'owner', approved = true, can_mark = true, can_upload = true;
   ```

   Replace the email. Without an owner profile, nobody can approve staff.
5. Create each staff account from Authentication > Users in the Supabase dashboard
   (public sign-ups are disabled). Open the Pages URL and sign in as the owner.
   Approve staff and set their permissions in **Staff & permissions**. Changes appear
   on other devices via Supabase realtime, and refresh on focus/visibility if needed.
6. Configure Redirect URLs under Authentication > URL Configuration to include
   `https://vaibhavfxtrader.github.io/orderHandle/`. Ensure the Supabase project is
   active and its URL/anon key match the same project where you ran the Pages schema.
   A placeholder/wrong project URL will fail login on mobile and desktop alike.
6. If live updates do not arrive, check Authentication > Database > Realtime (or
   rerun the `alter publication` lines from `pages-schema.sql`) so `orders` and
   `profiles` are published.

Notes:

- The Pages app never creates public accounts. Create staff users in the Supabase
  dashboard (or use the Node server, where the owner creates staff logins), then
  approve and grant permissions in **Staff & permissions**. The old local staff
  controls are a per-browser fallback and do not synchronize across devices.
- RLS blocks staff from editing their own profile, so they cannot escalate their
  role or permissions. Only the owner has a profile-update policy.
- Writes are also enforced by RLS: add orders needs `can_upload`, ticking stages
  needs `can_mark`, and only the owner can delete.
- Old browser-local and Node `data.json` orders are not migrated automatically.
  Export browser-local orders from that browser's sign-in page. For computer orders
  stored in Node `data.json`, transfer a copy securely and import it in the Pages
  dashboard using **Import a backup** after Supabase is configured. The Pages
  importer accepts both order-backup JSON and the Node `data.json` document format.
  Confirm the imported orders appear on both devices before relying on the shared list.

## Hosting

`render.yaml` deploys the Node app to Render's free tier. Render generates the owner
password once and shows it in the service's Environment tab.

For the static site, publish the `docs/` folder with GitHub Pages: repository
Settings > Pages > Source "Deploy from a branch", branch `main`, folder `/docs`.
Fill in `docs/config.js` with the real Supabase Project URL and anon key before
relying on phone sign-in or shared data (see the Supabase Pages section above).
The Pages screen disables sign-in when those settings are missing rather than
silently creating a separate device-local account/data list.

### Sharing across phones and tablets

Every member must open the **same server URL** so all devices read and write one
shared order list. With Supabase configured, that list lives in the Supabase
database (not on any device), and Server-Sent Events push new orders, stage ticks,
and permission changes to every connected phone/tablet instantly — no reload.

1. Push this repo to GitHub.
2. In Render, create a new "Web Service" from the repo.
3. Render picks up `render.yaml` automatically: Node runtime, `npm install`
   build, `npm start` start command.
4. In **Environment**, set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (from
   Supabase), plus `OWNER_USER` / `OWNER_PASS`, and `COOKIE_SECURE=1`.
5. On first deploy the service runs `npm run seed` to create the owner account.
6. Open the Render service URL (e.g. `https://gemstone-orders.onrender.com`) on every phone/tablet.
7. Sign in as the owner, then create staff logins for each member in **Staff & permissions**.
8. Any order created or stage ticked on one phone appears on all others immediately.

Every member opens the same Render URL on their phone or tablet — no local Wi-Fi
setup needed. All devices share one Supabase-backed order list, updated live. The
currently published Pages site is separate from the computer's server `data.json`;
connect it to Supabase and migrate/import the computer's orders before expecting
those exact existing orders on the phone.

## Tests

```powershell
npm test                      # server app + GitHub Pages build + responsive checks
node scripts/two-client-check.mjs   # two clients share one order list live (local)
```
