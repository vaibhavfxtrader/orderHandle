# Gemstone Orders

**Live website:** https://vaibhavfxtrader.github.io/orderHandle/

Order tracking for gemstone cutting: orders are written with each stone's colour and
per-shape size, then move through five production stages, ticked one at a time.

The live GitHub Pages site needs no sign-in and saves orders in your own browser.
The Node app in this repo is the shared version: accounts, staff permissions, and one
order list for everyone.

## Stages

1. Order written
2. Raw cutting
3. MM done
4. On machine
5. Gone for girdle
6. Stone ready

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
| Sign-in & staff permissions | no | yes |
| Shared order list | no — per browser | yes |
| Needs a server | no | yes |

## Roles (Node app)

- **Owner** — always can upload, manages staff, can grant or revoke each staff member's upload permission, can untick and delete.
- **Staff** — can sign in and tick stages. Can upload orders only if the owner granted them upload permission.

## Running it

Needs Node 18 or newer. There are no npm dependencies to install.

```powershell
# first run only: create the owner account
$env:OWNER_PASS="choose-a-password"          # optionally $env:OWNER_USER="owner"
npm run seed

npm start                                     # http://localhost:3000
```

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
