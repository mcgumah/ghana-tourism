# Ghana Tourism Platform

Official tourism data for Ghana and direct booking with licensed Ghanaian operators.
See [docs/PLAN.md](docs/PLAN.md) for the full plan and [CLAUDE.md](CLAUDE.md) for working rules.

## Run it locally

You need Node.js 22 and Docker.

```bash
# 1. Start Postgres, Redis and storage
docker compose up -d

# 2. API (http://localhost:4000)
cd api
cp .env.example .env
npm install
npm run db:deploy    # apply migrations
npm run db:seed      # demo data
npm run dev

# 3. Web app (http://localhost:3000), in a second terminal
cd web
cp .env.example .env.local
npm install
npm run dev
```

Check it works:

- http://localhost:4000/health returns `{"status":"ok", ...}`
- http://localhost:3000 shows "All systems running"

## Checks

Run these in `api` and in `web` before opening a pull request. CI runs the same checks.

```bash
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
```

In `api`, `INTEGRATION=1 npm test` also runs the tests against real Postgres and Redis.

## Status

| Milestone | Status |
| --- | --- |
| M0 Foundations | Done (merged without the CI check on a pull request) |
| M1 Accounts and roles | Next |
