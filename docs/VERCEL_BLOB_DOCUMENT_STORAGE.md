# Vercel Blob document storage

## Architecture

Production uploads use the official `@vercel/blob` SDK and a **private** Blob store. MongoDB stores document metadata, provider, private pathname, MIME type, size, checksum, and version. API responses omit internal storage references. Downloads pass through the authenticated Express route and retain existing RBAC, department, and employee ownership checks. The route streams private content with its validated MIME type, safe content disposition, `nosniff`, and `private, no-store` headers.

Existing local records remain readable while their files are available. The migration retains local files for rollback. Production never falls back to local storage for new uploads.

Vercel supports private stores and authenticated `get()` delivery through Functions. This project uses `@vercel/blob` 2.9, which supports Vercel OIDC. See [Vercel private storage](https://vercel.com/docs/vercel-blob/private-storage) and the [Blob SDK reference](https://vercel.com/docs/vercel-blob/using-blob-sdk).

## Dependency and environment

The backend dependency is `@vercel/blob` 2.9. Environment variables are documented in `server/.env.example`:

- `BLOB_READ_WRITE_TOKEN`: read-write credential for local development or a connected Vercel environment using a token.
- `DOCUMENT_STORAGE_PROVIDER`: `local` for local filesystem development, `vercel-blob` for Blob storage. Production defaults to Blob and rejects local storage.
- `DOCUMENT_STORAGE_DIR`: local legacy/development file directory.
- `BLOB_STORE_ID`: identifies the store when using OIDC.
- `VERCEL_OIDC_TOKEN`: optional local OIDC token. Deployed Vercel Functions obtain OIDC from the request context.

Create/connect a Blob store in Vercel Project Settings → Storage and select **Private** access. Local development can set `BLOB_READ_WRITE_TOKEN` or use `vercel env pull`. For production, connect the private store and either configure its read-write token or use OIDC with the connected store ID. `VERCEL=1` alone is not treated as credentials. Never put any token in a `VITE_` variable.

When `cacheControlMaxAge` is specified, the SDK requires at least 60 seconds. Uploads use 60 seconds and unique immutable object names. Express responses for private files are `private, no-store`.

Example local setup in PowerShell (run from `server`):

```powershell
Copy-Item .env.example .env
Add-Content .env 'DOCUMENT_STORAGE_PROVIDER=local'
# For local Blob development, set a private-store credential in .env:
# BLOB_READ_WRITE_TOKEN=...
```

Root and server ignore rules exclude `.env` files. Never add credentials to source control.

## Normal document operations

Uploads preserve the existing JSON/base64 request and 650 KB limit. MIME, signature, metadata, relationship, and access checks run before an unpredictable object name is uploaded. If MongoDB creation fails, storage cleanup is attempted; failures are recorded in the cleanup queue without replacing the original error.

Downloads and previews use `GET /api/documents/:id/download` and `?inline=1`. The browser receives bytes from Express, never a Blob URL or token.

Replacement uploads a fresh object, updates metadata/version, and resets review fields. The prior file is retained until MongoDB saves. Failed cleanup is queued. Deletion leases a cleanup record before removing the document. If database deletion fails, the cleanup record is cancelled; if cancellation persistence also fails, retry's active-reference check prevents deletion of a still referenced object.

## Migrate existing local files

Migration is opt in and non-destructive. It requires an explicit target and uses only that target's URI:

- `--target=test`: `MONGO_TEST_URI`, exactly `primepro_test`, validated by the existing test DB safeguard.
- `--target=local`: `MONGO_MIGRATION_URI`, a local Mongo host, and `DOCUMENT_MIGRATION_LOCAL_DATABASE` matching the explicitly approved database. `primepro` and `primepro_test` are refused.
- `--target=production`: `MONGO_URI`, exactly the `primepro` database. This remains a separate, explicitly reviewed operational action.

The migration checks local paths and source checksums, uploads and reads back each file, then conditionally updates MongoDB only if the original stored filename, checksum, version, provider, and Blob reference still match. Concurrently changed records are skipped, and uploaded objects are queued for cleanup. Local files are never removed.

Each run writes a timestamped JSON report under ignored `server/migration-reports/`. It contains the target/database name and counts/statuses, but no connection strings, file contents, tokens, headers, or URLs. Dry-run performs no MongoDB or Blob mutations; it writes only this report file.

Dry-run against the isolated test database (from the project root):

```powershell
Set-Location .\server
$env:MONGO_TEST_URI = 'mongodb://127.0.0.1:27017/primepro_test'
npm.cmd run documents:migrate:dry-run -- --target=test
```

Execute only after reviewing the dry-run report and configuring a private Blob credential:

```powershell
$env:DOCUMENT_STORAGE_PROVIDER = 'vercel-blob'
$env:BLOB_READ_WRITE_TOKEN = '<local-private-store-token>'
npm.cmd run documents:migrate:execute -- --target=test --confirm-migration
```

For a separately approved local database:

```powershell
$env:MONGO_MIGRATION_URI = 'mongodb://127.0.0.1:27017/primepro_local'
$env:DOCUMENT_MIGRATION_LOCAL_DATABASE = 'primepro_local'
npm.cmd run documents:migrate:dry-run -- --target=local
```

Execution requires `--confirm-migration`. Production migration is not automatic or run at application startup.

## Verification and cleanup retry

Review total records, migrated, already migrated, missing local files, failed uploads, checksum mismatches, concurrent modification skips, database update failures, cleanup pending, and cleanup failures. Confirm migrated files through authenticated app downloads and retain the source files through the rollback period.

Cleanup retry processes at most 100 records per run. It atomically leases items, recovers expired leases, checks active document references before deletion, and leaves referenced or failed items pending.

```powershell
npm.cmd run documents:cleanup:retry -- --target=test
```

For local cleanup, set both `MONGO_MIGRATION_URI` and `DOCUMENT_MIGRATION_LOCAL_DATABASE`. Production cleanup requires `MONGO_URI` targeting exactly `primepro`.

## Rollback and troubleshooting

To roll back an individual migration, restore its local provider metadata from a reviewed backup; the retained `storedName` remains the local source. Verify references before removing any stored files. Missing Blob credentials fail safely instead of writing to ephemeral production disk.

- Missing local `BLOB_READ_WRITE_TOKEN`: configure a token for the connected private store or use a local OIDC token plus `BLOB_STORE_ID`.
- Blob authorization errors: verify the store is private and connected to the correct project/environment.
- Missing source file or checksum mismatch: restore/investigate the source and do not force migration.
- Cleanup remains pending: inspect the cleanup record ID and rerun the bounded retry command after confirming the target.
- Test URI rejected: use only `primepro_test`; `MONGO_URI` is never a test fallback.
