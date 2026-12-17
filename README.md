# Gemstone Orders

**Live website:** https://vaibhavfxtrader.github.io/orderHandle/

Order tracking for gemstone cutting: orders are written with each stone's colour and
per-shape size, then move through five production stages, ticked one at a time.

The live GitHub Pages site opens with a sign-in screen and saves orders in your own
browser. The Node app in this repo is the shared version: password accounts, staff
permissions granted by the owner, and one order list for everyone.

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
| Sign-in | email + password, owner approves on the device | email + password |
| Staff permissions | on that device: owner creates staff logins, sets mode, removes | owner creates staff logins, grants each permission, removes |
| Shared order list | no — one list per browser/device | yes — one list for everyone on the server |
| Needs a server | no | yes |

> The GitHub Pages site is static and stores data per browser. It cannot share
> data across phones. Use the Node app (below) for one shared list.

## Roles (Node app)

- **Owner** — creates staff logins (email + password), approves or switches them off, grants permissions, and has full access.
- **Staff (new)** — sign in with the email and password created by the owner. The login is approved as soon as the owner creates it and starts view-only; the owner can tick **Allow this staff member to add new orders** while creating it.
- The owner controls **Approved**, **Mark stages**, and **Create orders** separately in Staff & permissions. A staff member can be allowed to mark stages without being allowed to create orders. All approved accounts use the same server-backed order list.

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

## Hosting

`render.yaml` deploys this to Render's free tier. Render generates the owner
password once and shows it in the service's Environment tab.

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
setup needed. All devices share one Supabase-backed order list, updated live.

## Tests

```powershell
npm test                      # server app + GitHub Pages build + responsive checks
node scripts/two-client-check.mjs   # two clients share one order list live (local)
```
