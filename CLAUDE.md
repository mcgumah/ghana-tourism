# Ghana Tourism Platform

National tourism platform for Ghana: official tourism data portal, direct booking
with licensed Ghanaian operators, campaign analytics and brand protection.
The full plan is in docs/PLAN.md. Build one milestone at a time.

## Stack
- api/: Node.js 22, TypeScript, Fastify, Prisma 7 (with the pg driver adapter), PostgreSQL, BullMQ
- web/: Next.js 16, React 19, TypeScript, progressive web app
- npm only. Two separate npm projects. No monorepo tooling, no pnpm.
- Payments: Paystack (cards and mobile money, split payments to operators). SMS: Arkesel.
- Demo hosting: Contabo VPS with Docker Compose.

## Commands
- docker compose up -d        # Postgres, Redis, storage
- cd api && npm install && npm run db:deploy && npm run db:seed
- cd api && npm run dev       # API on :4000
- cd web && npm run dev       # web on :3000
- npm test / npm run lint / npm run typecheck / npm run format:check   (in each project)
- cd api && npm run db:migrate -- --name <change>   # new migration after a schema change
- cd api && INTEGRATION=1 npm test                  # include tests against real Postgres, Redis and storage
- cd api && npm run admin:create -- --phone <number> # make the first admin

## How to work
- Start each milestone by writing a short plan and waiting for approval.
- Write tests with the code. A milestone is done only when its checks in PLAN.md pass.
- Small commits, one pull request per milestone.
- Record any architecture decision in docs/decisions/ as a short note.
- Ask before adding a new dependency, changing the schema of money tables,
  or changing anything in auth or payments outside the current milestone.
- The Prisma client is generated into api/src/generated/ and is not committed.
- Never edit a migration that has been merged; add a new one.

## Rules that must never be broken
- Money is integer pesewas. Never floats.
- Never store or log card numbers, mobile money PINs, passwords or OTPs.
- Card and mobile money details go only to the payment provider's hosted page or SDK.
- Verify every payment webhook signature and process each event once.
- Check permissions in the API for every route. Deny by default.
- Validate all input with Zod. Database access only through Prisma.
- Secrets come from environment variables. Never commit .env files.
- Dashboards show totals only; hide any group smaller than 10.
- Every admin and money action writes to the audit log.
- Use provider sandbox keys only. Never use live keys in code or tests.
- Every animation respects prefers-reduced-motion and animates transforms only.
