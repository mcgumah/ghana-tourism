# 0001 — Foundations (M0)

Date: 8 Dec 2026

## Decisions

- **Prisma 7 with the `pg` driver adapter.** Prisma 7 no longer reads the database URL from
  `schema.prisma`; it comes from `prisma.config.ts`. The client is generated into
  `api/src/generated/prisma` (ESM, `.js` imports) and is not committed; `npm install` regenerates it.
- **First migration was written by hand.** The build environment could not download Prisma's
  schema engine, so `prisma/migrations/20261208000000_init/migration.sql` was written to match the
  schema exactly and tested against Postgres 16. CI applies it with `prisma migrate deploy` and then
  runs `prisma migrate diff --exit-code` against the schema, so any mismatch fails the build.
  If CI ever reports drift, regenerate the migration locally with `npm run db:migrate`.
- **ESLint 9, TypeScript 6.0.** `eslint-config-next` 16 does not yet support ESLint 10, and
  `typescript-eslint` supports TypeScript below 6.1. Both projects pin the same versions.
- **Two health endpoints.** `/health/live` says the process is up (for Docker restarts).
  `/health` checks Postgres and Redis and returns 503 if either is down (for load balancers
  and the status badge on the home page).
- **Request IDs.** A well-formed `x-request-id` from a proxy is reused; anything else is replaced
  with a UUID. The ID is in every log line and every error response.
- **Errors.** Known errors (`AppError`, Zod validation) keep their status and message.
  Unexpected errors are logged in full and returned as a generic 500.
- **Web security headers.** Basic headers are set now. A nonce-based Content Security Policy
  for the web app is left to M9, because it needs Next.js middleware.
- **Local storage is SeaweedFS, not MinIO.** The `minio/minio` image can no longer be pulled
  from Docker Hub. SeaweedFS (`chrislusf/seaweedfs`, pinned) serves the same S3 API on
  `localhost:9000` with dev-only credentials, so code written against S3 is unaffected.
- **Working name.** The site uses "Ghana Tourism Platform" until the brand and domain are decided.
