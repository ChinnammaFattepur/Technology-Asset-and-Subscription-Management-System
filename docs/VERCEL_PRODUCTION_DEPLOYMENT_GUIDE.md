# PrimePro Vercel production deployment guide

## Readiness state

The repository now contains the application-side deployment safeguards and Vercel configuration. A production release is **BLOCKED until the owner supplies and validates** the actual production and Preview domains, dedicated Preview database, Vercel project environments, Atlas network access, and private Blob store connection. This audit did not inspect secret values or contact production services and does not assert that local documents have been migrated.

## Architecture and project setup

Create two Vercel projects from the same repository. Keep backend secrets exclusively in the backend project.

Vercel recognizes a default Express export from `src/app.js` and deploys the Express app as a Function ([Express deployment docs](https://vercel.com/docs/frameworks/backend/express)).

| Setting | Frontend project | Backend project |
|---|---|---|
| Root directory | `client` | `server` |
| Framework | Vite | Express / Node.js function |
| Build command | `npm run build` | Vercel Express autodetection; no separate build command required |
| Output directory | `dist` | Vercel Functions |
| Node.js | `24.x` | `24.x` |
| Configuration | `client/vercel.json` SPA rewrite | Vercel detects the default Express export in `server/src/app.js`; `server/vercel.json` configures Cron |

Set the frontend Production `VITE_API_URL` to the backend API origin, including or omitting `/api`. Set it separately for Preview to the Preview backend API. Production builds fail clearly if this value is missing. The browser bundle must never receive backend secrets.

## Backend environment variables

Configure these in the backend Vercel project, scoped independently to Production and Preview:

| Name | Production | Preview |
|---|---|---|
| `NODE_ENV` | `production` | `production` |
| `MONGO_URI` | Required; URI must select exactly `primepro` | Required; URI must select the exact name configured in `PRIMEPRO_PREVIEW_DATABASE` |
| `PRIMEPRO_PREVIEW_DATABASE` | Leave unset | Required; owner-created name, not `primepro` or `primepro_test` |
| `JWT_SECRET` | Required; random, at least 32 bytes | Separate random secret, at least 32 bytes |
| `CLIENT_URL` | Exact frontend origin(s), comma-separated only if multiple | Exact Preview frontend origin(s) |
| `DOCUMENT_STORAGE_PROVIDER` | `vercel-blob` | `vercel-blob` |
| `CRON_SECRET` | Required random value, at least 32 bytes | Separate value if Preview Cron is enabled |
| `ALLOW_PUBLIC_REGISTRATION` | `false` unless explicitly approved | `false` unless explicitly approved |
| `BLOB_STORE_ID` | Store ID when using Vercel OIDC | Separate Preview store ID where possible |
| `BLOB_READ_WRITE_TOKEN` | Optional backend-only credential fallback | Separate Preview credential |
| `VERCEL_OIDC_TOKEN` | Vercel-provided/request context; do not manually copy a production secret | Vercel-provided/request context |
| `DOCUMENT_STORAGE_DIR` | Legacy path only; serverless filesystem is ephemeral | Legacy path only |
| `API_RATE_LIMIT_MAX` | Optional; defaults to 500 per 15 minutes per instance | Optional |

No real values belong in templates or `VITE_` variables. `.env.example` files contain local examples/placeholders only.

## MongoDB Atlas and database isolation

Create/confirm the production Atlas database named exactly `primepro`, and use an application database user restricted to the required database and operations. Allow only the necessary Vercel egress policy supported by your Atlas plan; avoid broad public access where private networking is available. Store the URI only as backend `MONGO_URI`.

The connector validates the effective database name before opening a connection and checks the connected name after connecting. In Production, a missing, conflicting, repeated, test, or other database name fails closed unless it is exactly `primepro`. In Preview, the URI must exactly match the separately configured `PRIMEPRO_PREVIEW_DATABASE`; the application rejects `primepro` and `primepro_test`. Never use the Production URI for Preview. **Preview remains blocked until an owner-created database, URI, credentials and Atlas access policy are actually configured and verified.** Do not bypass these guards.

Tests use `primepro_test` on loopback only and do not fall back to `MONGO_URI` or a remote Atlas URI.

## Private Blob storage

Connect a **Private** Vercel Blob store to the backend project, enable Vercel OIDC for the project and provide its `BLOB_STORE_ID`, or configure the optional backend-only `BLOB_READ_WRITE_TOKEN`. Never configure either credential in the frontend project. Use a distinct Preview store. Private documents must be migrated from persistent source storage before cutover; Vercel function local storage is ephemeral. Follow the [production migration runbook](VERCEL_PRODUCTION_MIGRATION_RUNBOOK.md). No uploads, deletes or migration were performed as part of this change.

Existing authenticated downloads continue through Express and apply authentication, RBAC, department/ownership scope, checksum and content validation. API objects omit storage references. The cleanup processor rechecks active document references immediately before deletion.

## CORS and authentication policy

`CLIENT_URL` is a comma-separated allowlist of exact origins, with no path or trailing slash. Unknown origins are rejected, including localhost in production. Local origins are allowed only outside production. CORS does not enable credentialed browser requests.

Production requires a strong `JWT_SECRET`. Public registration is disabled unless `ALLOW_PUBLIC_REGISTRATION=true`; when enabled, new accounts are always Employees. Existing login, user management, token verification and token-version invalidation remain available.

Login and registration limits use the existing in-memory limiter. On Vercel these limits are per function instance, not globally shared. There is no configured shared rate-limit store; use a supported shared store or Vercel edge protection if a global limit is required.

## Scheduled document cleanup

`server/vercel.json` schedules `GET /api/internal/cron/document-storage-cleanup` hourly in the backend Production deployment. Configure `CRON_SECRET` in the backend Production environment so the Vercel Cron bearer header is accepted; keep Preview on a distinct secret and database. Vercel currently labels Cron Jobs a legacy feature and recommends its Schedules beta for new scheduled work; hourly cron requires Pro/Enterprise, while Hobby supports at most daily schedules ([Vercel Cron changelog](https://vercel.com/changelog/cron-jobs-now-support-100-per-project-on-every-plan)). Confirm the product/plan and function duration before enabling this job. The endpoint checks a strong secret before connecting to MongoDB, uses a global atomic lease, processes at most 20 records, and delegates to existing per-record leases, retries and active-reference checks. It returns aggregate counts only. Obtain owner approval before the first Production deployment that activates this cleanup schedule.

The existing manual retry CLI remains available for a specifically selected target. Scheduled cleanup is an operational deletion path; validate it in an isolated Preview environment first.

## Health, deployment order and verification

- `GET /api/health` is liveness only and does not connect to MongoDB.
- `GET /api/ready` checks database connectivity and reports only `ready` / `not_ready`.
- Confirm the frontend is configured with the matching backend API URL and exact origin allowlist.
- Deploy backend and verify readiness against its intended non-production environment first; deploy frontend Preview and exercise login, RBAC, document upload/download and route refresh with test data.
- Production rollout requires separate owner approval after Preview database, Blob, auth and migration verification.

After owner-authorized deployment, verify `/api/health`, `/api/ready`, login, scoped data access, direct SPA routes and authenticated private downloads. Avoid including tokens, query secrets or personal data in support logs.

## Rollback and security checklist

Rollback by restoring the previous Vercel deployment and previous compatible environment configuration. Keep the database backup and source document files through independent migration verification. Do not roll back by deleting database data or Blob objects.

- [ ] Backend Production `MONGO_URI` resolves to exactly `primepro`.
- [ ] Preview has a separately approved non-production database; no production URI is present in Preview.
- [ ] Production and Preview JWT secrets are distinct and strong.
- [ ] Frontend and backend origins are exact and environment-specific.
- [ ] Private Blob store/OIDC or backend token is connected and frontend has no secrets.
- [ ] Existing local document files are migrated and independently verified before production cutover.
- [ ] Registration policy is intentionally configured.
- [ ] Cron secret, plan frequency, duration and Preview behavior are verified before enabling cleanup.
- [ ] Atlas access is restricted and production backup/restore procedure is current.
