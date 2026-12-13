# Gemstone Orders

Order tracking for gemstone cutting: the owner (or staff the owner permits) uploads an
order, and everyone with an account ticks off the five production stages one by one.

## Stages

1. Order written
2. MM done
3. On machine
4. Gone for girdle
5. Stone ready

Stages must be ticked in order. The owner can untick the last one to correct a mistake.

## An order holds

- Stone **color** and **size**
- A list of **shape + pcs** lines (e.g. Oval 12 pcs, Round 8 pcs)
- Optional customer name and notes
- Who wrote it, when, and who ticked each stage

## Roles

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
npm test
```
