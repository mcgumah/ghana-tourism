# Ghana Tourism Platform — Implementation Plan

Exported from the planning doc on 8 Dec 2026. The doc is the source of truth; re-export this file when it changes.

## How to use this plan

This plan tells Claude Code what to build for the pilot of the Ghana tourism platform described in the concept note: a public tourism data portal, direct booking with licensed Ghanaian operators, campaign analytics and the security around them.

1. Settle the decisions in the last section first. Claude Code should not guess them.
2. Create the repository and copy the CLAUDE.md section into a `CLAUDE.md` file at its root.
3. Export this doc as Markdown and save it in the repository as `docs/PLAN.md`.
4. Build one milestone per session. Start each with: "Read docs/PLAN.md and build milestone M*n*. Plan first, then implement, then show me the acceptance checks passing."
5. Review and merge each milestone before starting the next.

## Scope of the first release

The first release is the six-month pilot: one region, 30 to 50 operators, the first official datasets and the Democracy Cup as the first campaign.

**In scope**

- Public tourism data portal with datasets, sources, downloads and a read-only API.
- Direct booking for rooms, tours and attraction tickets, paid by card or mobile money through a licensed Ghanaian payment provider.
- Operator onboarding with licence verification, and a phone-friendly dashboard for listings, availability and bookings.
- Campaign tracking (QR codes and tracked links) and dashboards for sponsors and government.
- Democracy Cup fan module: fixtures, results, polls and a prize-draw registration.
- Brand protection: monitoring for lookalike domains, with an alert and takedown log.
- Admin console for verification, dataset approval, disputes and refunds.

**Out of scope for the pilot**

- Native iOS and Android apps. The web app is a progressive web app.
- Languages other than English, and pricing in currencies other than cedis (cards can still be charged from abroad).
- Flights, car hire and visa applications.
- Holding customer funds. The payment provider holds and settles all money.

## Architecture

```
Visitors · Operators · Agencies, sponsors · Admins
                    │
        Web app (Next.js progressive web app)
   Portal, booking · Operator tools · Sponsor insights · Admin console
                    │  HTTPS API
          API (Node.js, Fastify, TypeScript)
   Auth and roles · Operators and listings · Bookings and payments
   Datasets and public API · Campaigns and analytics · Brand protection jobs
          │ Prisma, job queue                 │
   Data and jobs                       External services
   PostgreSQL · Redis and job workers  Payment provider · SMS and email
   · Object storage                    · Agency data imports
```

Everyone uses one web app. Only the API touches the database, the job queue, the payment provider, SMS and email, and the agency data imports.

## Tech stack

The stack uses Node.js and TypeScript throughout, managed with npm, so one team can work on every part.

| Layer | Choice | Why |
| --- | --- | --- |
| Backend API | Node.js 22 LTS, TypeScript, Fastify | Fast, typed, simple to test |
| Database | PostgreSQL 16 with Prisma ORM | Relational data with transactions for bookings; migrations under version control |
| Background jobs | Redis with BullMQ | Payment webhooks, data imports, payouts, domain monitoring |
| Web app | Next.js (React), TypeScript, set up as a progressive web app | One codebase for the public portal, booking, operator dashboard and admin |
| Charts | Recharts | Dashboards and portal charts |
| File storage | S3-compatible object storage | Operator documents, listing photos, dataset files |
| Payments | Paystack for cards and mobile money, with split payments to operators | Card and mobile money, split settlement to operators |
| SMS and email | Arkesel for SMS; email provider to be chosen | One-time passwords, booking confirmations |
| Validation | Zod | One schema shared by API inputs and forms |
| Tests | Vitest, Supertest, Playwright | Unit, API and end-to-end tests |
| Local setup | Docker Compose | Postgres, Redis and storage on one command |
| CI | GitHub Actions | Lint, type-check, test and build on every pull request |

## Repository structure

One repository holds two separate npm projects, `api` and `web`. Each has its own `package.json`; there is no monorepo tooling.

```
ghana-tourism/
  CLAUDE.md
  docker-compose.yml
  .github/workflows/ci.yml
  docs/
    PLAN.md
    decisions/          # one short note per architecture decision
  api/
    package.json
    prisma/schema.prisma
    src/
      modules/
        auth/
        operators/
        listings/
        bookings/
        payments/
        reviews/
        datasets/
        analytics/
        campaigns/
        brand-protection/
        admin/
      jobs/             # BullMQ workers
      lib/              # config, logging, errors, audit log
    test/
  web/
    package.json
    src/app/
      (public)/         # home, data portal, search, booking
      operator/         # operator dashboard
      insights/         # sponsor and government dashboards
      admin/            # admin console
      democracy-cup/    # fan module
    tests/e2e/
```

Each API module keeps its routes, service, schemas and tests together.

## Data model

These are the core tables. Claude Code should model them in Prisma in M0 and extend them milestone by milestone. All money is stored as integer pesewas with a currency code. Every table has `id`, `createdAt` and `updatedAt`.

| Entity | Key fields | Notes |
| --- | --- | --- |
| User | email, phone, name, role, mfaEnabled, consentFlags | Roles: visitor, operator_staff, agency_editor, insights_viewer, admin |
| Operator | legalName, type, gtaLicenceNo, licenceExpiry, region, status, payoutAccountRef | Status: pending, verified, suspended. Payout details are held by the payment provider; only a reference is stored |
| OperatorDocument | operatorId, kind, fileKey, reviewedBy, reviewedAt | Licence, registration certificate, ID of signatory |
| Listing | operatorId, kind, title, description, location, photos, status | Kind: room, tour, ticket |
| AvailabilitySlot | listingId, date, startTime, capacity, priceMinor, heldCount, bookedCount | One row per date or session |
| Booking | reference, userId, listingId, slotId, quantity, totalMinor, feeMinor, status | Status: held, paid, confirmed, completed, cancelled, refunded, disputed |
| Payment | bookingId, provider, providerRef, method, amountMinor, status, rawWebhookId | Method: card, mobile_money |
| Payout | operatorId, bookingIds, amountMinor, providerRef, status | Released after the service date |
| Review | bookingId, rating, text, status | Only for completed bookings |
| Dispute | bookingId, reason, status, resolution, handledBy | |
| Dataset | slug, title, description, sourceAgency, licence, updateFrequency | |
| DatasetVersion | datasetId, version, fileKey, rowCount, status, approvedBy, publishedAt | Status: draft, approved_official, published_platform, superseded |
| Campaign | name, sponsor, startDate, endDate | Visit Ghana, Democracy Cup |
| TrackedLink | campaignId, code, channel, targetUrl | Backs QR codes and short links |
| Event | type, trackedLinkId, sessionId, country, occurredAt | No personal data; only consented sessions are linked to a user |
| BrandAlert | kind, value, detectedAt, status, takedownRef | Lookalike domains and fake accounts |
| AuditLog | actorId, action, entity, entityId, before, after | Written for every admin and money action |

## Build milestones

There are ten milestones, built in order. Each ends with checks that must pass before the next starts. If the Democracy Cup starts early, M7 can move ahead of M4.

### M0 — Foundations

- Create the repository layout, both npm projects, TypeScript, ESLint, Prettier and Docker Compose (Postgres, Redis, storage).
- Add config loading with validation, structured logging, a central error handler and request IDs.
- Add the first Prisma schema and migration, a seed script and a `/health` endpoint.
- Set up GitHub Actions to lint, type-check, test and build both projects.

Done when: `docker compose up` plus `npm run dev` in each project runs locally, CI passes on a pull request, and the health check returns OK.

### M1 — Accounts and roles

- Sign-up and sign-in by email or phone with one-time passwords; sessions in secure, HTTP-only cookies.
- Role-based access control for the five roles, enforced in the API, never only in the UI.
- Authenticator-app MFA required for admin and agency_editor.
- Consent capture for analytics and marketing, with a page to view and withdraw consent.
- Audit log for sign-ins and role changes.

Done when: tests prove each role can reach only its own routes, admins cannot sign in without MFA, and consent changes are recorded.

### M2 — Operator onboarding and verification

- Operator registration with licence number, expiry, region and document upload.
- Admin review queue to approve, reject or request more information, with reasons recorded.
- Only verified operators can publish listings; listings are hidden automatically when a licence expires.

Done when: an operator can register and upload documents, an admin can verify them, and expired or unverified operators cannot list.

### M3 — Listings and availability

- Create and edit rooms, tours and tickets, with photos, descriptions and location.
- Availability calendar with capacity and price per date or session, and bulk editing for operators on a phone.
- Public search and listing pages filtered by region, type, date and price.

Done when: an operator can publish a listing with availability from a phone, and a visitor can find it in search.

**Home page visuals**

- **Parallax hero:** the hero's background image layers scroll more slowly than the headline and search bar in front of them, giving a sense of depth.
- **Spiral gallery:** destination photos arranged along a 3D spiral that turns as the visitor scrolls or swipes. Tapping a photo opens that destination and its listings.
- **How to build them:** scroll-linked animation with the Motion library for React, and the spiral with CSS 3D transforms. No WebGL, so it runs on low-end phones.
- **Accessibility:** both respect the device's reduced-motion setting, showing a still hero and a plain photo grid instead. The gallery works with a keyboard, and every photo has alt text.
- **Performance:** images lazy-loaded in WebP or AVIF; animations use transforms only, never layout properties.

Done when (visuals): the parallax and spiral run smoothly on a mid-range Android phone, the home page's largest image loads in under 2.5 seconds over 4G, and reduced-motion mode shows the still versions.

### M4 — Booking and payments

- Booking flow: choose a slot, hold capacity for 15 minutes, pay, confirm.
- Payment provider integration in sandbox mode for card and mobile money.
- Webhook endpoint that verifies the provider's signature, stores the raw event and processes it idempotently in a background job.
- Booking confirmation by email and SMS, with a booking reference.
- Cancellation and refund rules per listing, refunds issued through the provider.

Done when: end-to-end tests cover a card booking, a mobile money booking, a failed payment, a duplicated webhook and a refund; capacity is never oversold under concurrent bookings.

### M5 — Payouts, reviews and disputes

- Payout job that releases funds to operators after the service date, less the platform fee, through the provider.
- Operator view of bookings, payouts and fees.
- Reviews allowed only on completed bookings; admin moderation.
- Dispute flow for visitors, with admin resolution and refund or payout adjustments.

Done when: tests show payouts only after the service date, correct fee arithmetic in pesewas, and no review without a completed booking.

### M6 — Tourism data portal

- Dataset catalogue with source agency, licence, update frequency and last update.
- CSV and Excel import with a schema check per dataset, and a preview before saving.
- Approval workflow: an agency_editor approves a version to carry the "official" label; platform-generated data is labelled separately.
- Public pages with charts, tables, and downloads in CSV and Excel.
- Read-only public API with API keys, rate limits and documentation.
- Version history; a new version never overwrites a published one.

Done when: a dataset can be imported, approved and published; every figure on the page shows its source and date; earlier versions stay available.

### M7 — Campaigns, analytics and the Democracy Cup

- Campaign and tracked link management, with QR codes generated for each link.
- Event capture for link visits, sign-ups and bookings, linked to a user only with consent.
- Insights dashboards by campaign, channel, country and region, showing only totals; any group smaller than 10 people is hidden.
- Democracy Cup module: fixtures, results, polls and prize-draw registration.

Done when: a scan of a QR code appears on the dashboard within one minute, no dashboard exposes an individual, and the fan module works on a low-end Android phone.

### M8 — Brand protection

- Scheduled job that generates lookalike spellings of the platform's domains and checks registrations and new certificates.
- Alert queue for admins, with status and takedown references.
- Manual entry for fake social accounts reported by staff or the public, plus a public "report a scam" form.

Done when: a test lookalike domain raises an alert, and each alert can be tracked through to closure.

### M9 — Hardening and launch

- Security review against the OWASP Top 10, dependency scanning and secret scanning in CI.
- Load test of search and booking at expected pilot traffic plus headroom.
- Backups with a tested restore, uptime and error monitoring, and alerting.
- Privacy notice, terms of use and cookie notice published.
- Independent penetration test, with findings fixed before launch.

Done when: the penetration test has no open high or critical findings, a restore from backup has been tested, and the launch checklist is signed off.

## Security and compliance requirements

These rules apply to every milestone. Claude Code must treat a breach of any of them as a failing build.

- **Law:** Ghana's Data Protection Act, 2012 (Act 843) for all users; UK GDPR for visitors in the UK; payments only through a provider licensed under the Payment Systems and Services Act, 2019 (Act 987).
- **No card data:** card and mobile money details are entered only on the payment provider's hosted page or SDK, never sent to or stored by our API.
- **Webhooks:** verify every payment webhook signature, reject replays, and process each event exactly once.
- **Money:** integers in pesewas, database transactions around every booking and payout change, and an audit log entry for each.
- **Access:** deny by default, checks in the API for every route, MFA for admin and agency_editor accounts.
- **Data:** TLS everywhere, encryption at rest for the database and storage, personal data kept to the minimum, and insights shown only as totals with small groups hidden.
- **Inputs:** validate every input with Zod, use parameterised queries through Prisma only, and set security headers including a Content Security Policy.
- **Secrets:** environment variables only, never committed; secret scanning in CI.
- **Abuse:** rate limits on sign-in, one-time passwords, search, booking and the public API.
- **Retention:** a written retention period for each kind of personal data, and a job that deletes or anonymises data when it expires.

## Testing, environments and deployment

Every change reaches production through a pull request, passing CI and a staging check.

| Environment | Purpose | Payments | Data |
| --- | --- | --- | --- |
| Local | Development with Docker Compose | Provider sandbox | Seed data only |
| Staging | Review each milestone before release | Provider sandbox | Seed and anonymised test data |
| Production | Live pilot | Live keys | Real data, backed up daily |

- **Unit tests** for services, especially fees, availability and permissions.
- **API tests** for every route, including the permission checks for each role.
- **End-to-end tests** in Playwright for sign-up, operator onboarding, booking and payment, refund and dataset publishing.
- **Coverage** of at least 80% on the bookings, payments, payouts and auth modules.
- **Deployment** from the main branch to staging automatically, and to production by a manual approval step.
- **Database migrations** run automatically on deploy and must be backward compatible with the previous release.

Demos and staging run on a Contabo VPS with Docker Compose, using sandbox payment keys and test data only. Production hosting is a separate decision.

## CLAUDE.md

The repository's `CLAUDE.md` holds the working rules. Keep it in step with this section of the doc.

## Decisions needed before building

These choices are for the team to make, not Claude Code. Each affects the code from M0 or M4.

| Decision | Options | Needed by |
| --- | --- | --- |
| Payment provider | Decided: Paystack, for cards and mobile money, using split payments to pay operators | M4 |
| Where data is hosted | Demos: Contabo VPS (decided). Production: still open; check with the Data Protection Commission | M0 |
| SMS and email provider | SMS: Arkesel (decided). Email: still open | M1 |
| Platform fee | Percentage per booking, charged to operators | M5 |
| Refund and cancellation policy | Platform default, or set by each operator within limits | M4 |
| Who approves "official" data | Named officers at the Ministry of Tourism and the Ghana Tourism Authority | M6 |
| Domain name and brand | A name not owned by the Visit Ghana campaign, unless agreed with its owners | M0 |

Open question: the 2027 Democracy Cup dates, which decide whether M7 moves ahead of M4.
