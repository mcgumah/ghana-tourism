# 0003 — Operator onboarding and verification (M2)

Date: 10 Dec 2026

## Decisions

- **Documents are stored on the VPS, not Cloudinary.** The signatory's ID is personal data under
  Act 843, and nobody needs these files to load fast. They live in SeaweedFS (already in
  `docker-compose.yml`) on the same server as the database, through the S3 API
  (`@aws-sdk/client-s3`), so moving to another S3-compatible store later is a settings change
  (`STORAGE_*`). The bucket is private: anonymous reads and wrong credentials are refused.
  Cloudinary stays an option for public listing photos in M3.
- **Uploads go through the API.** `@fastify/multipart`, one file per request, at most 5 MB (lowered from 10 MB at review).
  The type is read from the file's first bytes (PDF, PNG or JPEG only); the file name and the type
  the browser sent are ignored. Storage keys are random (`operators/<id>/documents/<uuid>`); the
  uploader's file name is cleaned and kept for display only. Each document records its size and
  SHA-256. Every upload is kept; the newest of each kind is the one under review.
- **Size limit enforced by the API itself.** Through the web proxy, the multipart plugin once
  returned a file 26 bytes over the (then 10 MB) limit cut short to exactly the limit, with no error. The plugin now
  reads one byte past the limit and the route refuses anything longer. Reproduced through the proxy
  before the fix, refused after it.
- **Downloads are checked and recorded.** Files are only served by API routes: staff see their own
  operator's documents, admins see all, and every admin view writes `operator.document_viewed` to
  the audit log. Responses carry `Cache-Control: private, no-store`, `nosniff` and a sandboxed
  Content Security Policy. Images open in the browser; PDFs download, because PDF viewers can run
  scripts.
- **Cross-site uploads.** `multipart/form-data` is a "simple" request a hostile page could send,
  unlike the JSON-only bodies of M1. It is still refused: the session cookie is `SameSite=Lax`, so
  it is not sent on a cross-site POST, and state-changing requests from an `Origin` outside
  `CORS_ORIGIN` are refused before the route runs.
- **Statuses.** `draft` (registered) → `pending` (sent for review) → `verified`, `info_requested`
  (back to the operator with a reason) or `rejected` (final). Admins can `suspend` a verified
  operator and `reinstate` a suspended one. Every decision except approval needs a reason, which the
  operator sees on their dashboard; the text message only says that a decision was made. Decisions
  are stored in the append-only `OperatorReview` table and the audit log. A decision only moves the
  operator from the status the admin saw, so two admins deciding at once cannot both succeed.
- **Changes after verification go back to review.** A verified operator who edits their details or
  uploads a document returns to `draft` and must send it for review again. Operators cannot edit
  while `pending`, `rejected` or `suspended`.
- **Approval needs all three documents and a valid licence.** Licence, business registration
  certificate and signatory ID.
- **One rule for who may list, checked when read.** `verified` and licence expiry on or after today
  (a date; Ghana keeps UTC all year). It is checked when a listing is published and in every public
  listing query, so listings disappear the day a licence expires and come back on reinstatement,
  with no job to run. Listings keep their own status; the operator's dashboard shows "published, but
  hidden" when the rule fails. BullMQ is not needed yet.
- **Registration.** Any signed-in visitor can register one business and becomes its first
  `operator_staff` member, in one transaction with a `user.role_changed` audit entry. Staff accounts
  (admins, editors, viewers) cannot register. Licence numbers are unique, stored upper-case.
- **Bare listings only.** Operators can create a draft listing and publish or unpublish it, and the
  public `GET /listings` and `GET /listings/:id` apply the rule. The full editor, photos,
  availability and search are M3.
- **Web proxy body limit.** Next.js buffers at most 10 MB of a proxied request body by default and
  cuts off the rest. With a 5 MB limit that is enough: files up to 10 MB reach the API and get a
  clear "too large" answer, and the browser checks the size before uploading anything bigger. If the
  limit ever rises towards 10 MB, set `experimental.proxyClientMaxBodySize` above it.

## Known limits

- No virus scanning of uploads. Files are never shown in our pages, images are sandboxed and PDFs
  download. Add scanning in M9.
- No retention period yet for operator documents, including ID cards. To be set with the other
  retention periods in M9.
- Back up the VPS (Contabo snapshots or a nightly copy elsewhere): documents live only on its disk.
- One staff member per operator for now; inviting more staff comes later.
- Arkesel is not switched on yet (sender ID not registered), so decision texts go to the dev outbox.
