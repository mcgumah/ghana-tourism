# Ghana Tourism Platform

Official tourism data for Ghana and direct booking with licensed Ghanaian operators.
See [docs/PLAN.md](docs/PLAN.md) for the full plan and [CLAUDE.md](CLAUDE.md) for working rules.

## Run it locally

You need Node.js 22 and Docker.

```bash
# 1. Start Postgres (port 5433), Redis (6380) and storage (9010)
docker compose up -d

# 2. API (http://localhost:4000)
cd api
cp .env.example .env   # then fill in OTP_SECRET and MFA_ENCRYPTION_KEY (openssl rand -base64 32)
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

## Sign in locally

Sign-in uses a code sent by SMS. With `SMS_PROVIDER=fake` (the default) nothing is sent:
read the code at http://localhost:4000/dev/outbox, which only answers on your own machine.
To send real texts, set `SMS_PROVIDER=arkesel` with `ARKESEL_API_KEY` and `ARKESEL_SENDER_ID`.

To make yourself the first admin:

```bash
cd api
npm run admin:create -- --phone 024XXXXXXX
```

Then sign in with that number. Admins and agency editors set up an authenticator app
(Google Authenticator, Microsoft Authenticator or similar) at their first sign-in.

## Try operator onboarding locally

1. Sign in with a second number and open **Operator tools** (http://localhost:3000/operator).
   Register a business, upload the three documents (PDF, JPEG or PNG, up to 5 MB) and send them
   for review.
2. As the admin, open **Admin console → Operator review**, open the documents and decide.
3. Once verified, the operator can publish a listing; it appears at
   http://localhost:4000/listings until the licence expires.

Documents are stored in SeaweedFS (the `storage` service, `STORAGE_*` settings). The API creates
the bucket on start-up outside production.

## Checks

Run these in `api` and in `web` before opening a pull request. CI runs the same checks.

```bash
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
```

In `api`, `INTEGRATION=1 npm test` also runs the tests against real Postgres, Redis and storage.

## Status

| Milestone | Status |
| --- | --- |
| M0 Foundations | Done (merged without the CI check on a pull request) |
| M1 Accounts and roles | Done (merged without CI; real SMS via Arkesel not switched on yet) |
| M2 Operator onboarding and verification | Done (merged without CI) |
| M3 Listings and availability | Next |
