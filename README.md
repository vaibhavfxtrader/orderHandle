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
| Shared order list | yes — one list per browser/device, shared by owner and staff | yes — one list for everyone, on the server |
| Needs a server | no | yes |

## Roles (Node app)

- **Owner** — creates staff logins (email + password), approves or switches them off, grants permissions, and has full access.
- **Staff (new)** — sign in with the email and password created by the owner. The login is approved as soon as the owner creates it and starts view-only; the owner can tick **Allow this staff member to add new orders** while creating it.
- The owner controls **Approved**, **Mark stages**, and **Create orders** separately in Staff & permissions. A staff member can be allowed to mark stages without being allowed to create orders. All approved accounts use the same server-backed order list.

## Running it

Needs Node 18 or newer. There are no npm dependencies to install.

```powershell
# first run only: create the owner account (email + password)
$env:OWNER_USER="vaibhavaiwebsite@gmail.com"   # optional, this is the default
$env:OWNER_PASS="admin123@Ji"                  # optional, this is the default
npm run seed

npm start                                     # http://localhost:3000
```

Everyone signs in with an **email and password**. The owner account is
`vaibhavaiwebsite@gmail.com`. On the Pages site a new staff email signs in right
away in view mode — no approval step — and the owner can change its mode or
remove it. On the Node app the owner creates the staff login (email + password)
and chooses its permissions when creating it.

The owner is seeded before the server starts, because the data file is read once
at startup. Data lives in `data.json` in the project folder — or in `$DATA_DIR`
(a mounted disk) when set. Back it up by copying that file. `PORT`,
`DB_PATH`, `DATA_DIR`, `OWNER_USER`, `OWNER_PASS` and `COOKIE_SECURE=1` (for
HTTPS deployments) are read from the environment.

## Hosting

`render.yaml` deploys this to Render's free tier: a web service plus a 1 GB disk
so `data.json` survives restarts. Render generates the owner password once and
shows it in the service's Environment tab.

## Tests

```powershell
npm test                      # server app + GitHub Pages build + responsive checks
node scripts/live-check.mjs   # confirms the published Pages site is up to date
```
