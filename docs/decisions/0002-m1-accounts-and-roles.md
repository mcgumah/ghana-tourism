# 0002 — Accounts and roles (M1)

Date: 10 Dec 2026

## Decisions

- **Phone sign-in only, for now.** Sign-in and sign-up are one flow: a 6-digit code by SMS.
  Email sign-in waits until an email provider is chosen; `User.email` stays in the schema, unused.
- **Codes never stored or logged.** Redis holds an HMAC of each code (keyed with `OTP_SECRET`)
  under a key derived from an HMAC of the phone number, so it holds neither in clear. A code lasts
  5 minutes, works once (checked and deleted in one Lua script), and is destroyed after 5 wrong
  tries. Limits: 3 code requests per number and 10 per address per 15 minutes; 30 code checks per
  address per 15 minutes. The answer to a code request is the same whether or not the number has an
  account. Failed sign-ins for unknown numbers are audited against the same keyed reference.
- **Server-side sessions.** The cookie `gt_session` holds a random 256-bit token
  (`HttpOnly`, `Secure`, `SameSite=Lax`); the `Session` table holds only its SHA-256. Sessions last
  7 days from sign-in (`SESSION_TTL_DAYS`), matching the cookie. Roles are read from the user on
  every request, so a role change applies at once without signing out.
- **Same-site API.** The web app forwards `/api/<prefix>/*` to the API (Next.js rewrites) for the
  API's own route prefixes, so the browser sees one site and the cookie is first-party. Against
  cross-site request forgery: `SameSite=Lax`, a refused `Origin` on any state-changing request from
  a site not in `CORS_ORIGIN`, and JSON-only bodies (the `text/plain` parser is removed, so no
  "simple" cross-site request can carry a body).
- **Deny by default, enforced at startup.** Every route declares `config.access`
  (`"public"`, `"session"`, `"signed_in"` or `{ roles }`). Registering a route without one throws,
  so the API cannot start with an unprotected route. A hand-written permission matrix in
  `api/test/permissions.integration.test.ts` calls every route as every role; a new route that is
  missing from the matrix fails the build.
- **Authenticator app for `admin` and `agency_editor`.** TOTP via `otplib`, one step of clock drift
  allowed, each code accepted once (`mfaLastTimeStep`, updated conditionally so two requests cannot
  both use a code). Secrets are encrypted with AES-256-GCM (`MFA_ENCRYPTION_KEY`). Until the check
  passes, these roles' sessions can only reach "session" routes (who am I, set up or enter a code,
  sign out); everything else returns `403 mfa_required`. Once set up, an authenticator can only be
  replaced by another admin's reset, which is audited and signs the user out everywhere.
  Backup codes are not in M1.
- **The first admin comes from a script:** `npm run admin:create -- --phone <number>`, audited as a
  system action (`actorId` null). Admins cannot change their own role or reset their own
  authenticator, so nobody can lock out the admin console alone.
- **Consent is an append-only history** (`ConsentRecord`: analytics, marketing). The latest record
  per kind is the current choice; no record means no consent. Replaces `User.consentFlags`.
- **SMS through Arkesel, or a fake.** `SMS_PROVIDER=fake` keeps texts in memory; in development the
  API serves them at `http://localhost:4000/dev/outbox`, only to requests from the same machine
  (checked on the socket address, not `X-Forwarded-For`), and the web app does not forward that
  path. Config refuses the fake sender in production. Arkesel is called at
  `POST https://sms.arkesel.com/api/v2/sms/send` with the key in the `api-key` header.
  **To check with a real key:** how Arkesel's sandbox is switched on (we send `"sandbox": true` in
  the body, `ARKESEL_SANDBOX`) and the recipient format (we send `233…` without `+`).
- **Placeholder areas per role** (`/operator`, `/data-editor`, `/insights`, `/admin`) exist now so
  the permission tests prove each role reaches only its own area. Admins can see every area.
- **Local ports moved** to 5433 (Postgres), 6380 (Redis) and 9010 (storage), bound to 127.0.0.1,
  so this stack runs beside other projects that use the default ports.

## Known limits, for later milestones

- `trustProxy` is `true`, so per-address limits trust `X-Forwarded-For`. Behind the production
  proxy it must name that proxy only (M9); per-number limits do not depend on it.
- Sessions are not listed or revocable by the user yet ("sign out other devices").
- Playwright end-to-end tests are not set up yet; M1 is covered by API integration tests and
  web component tests, and was checked by hand through the web proxy.
