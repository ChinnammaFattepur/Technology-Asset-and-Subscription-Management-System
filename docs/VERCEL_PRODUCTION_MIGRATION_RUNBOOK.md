# PrimePro production document migration runbook

## Guardrails

This procedure is an owner-approved production operation. No production database connection, migration, Blob write/delete or cleanup was performed while preparing this document. Do not execute it until backups, Blob access, maintenance window and a rollback owner are confirmed. The migration script defaults to dry-run; writes require the explicit `--confirm-migration` flag and `--target=production`.

## 1. Back up production data

Use the organization’s approved MongoDB Atlas snapshot/backup procedure and verify a restorable backup is available. Record the backup identifier, time, retention and restore owner. Do not paste the production connection string into tickets, shell history, or this runbook. Store it only in the approved protected operator environment as `MONGO_URI`.

## 2. Inspect existing local document records

Inventory `Document` records that use local storage and confirm their `storedName`, expected checksum and source files exist under the configured persistent `DOCUMENT_STORAGE_DIR`. Use a read-only inspection process against an approved snapshot or isolated restored copy first. Record counts and missing/corrupt files without exposing document contents or personal data. Preserve the source directory and restrict its access.

## 3. Configure and run a production dry-run

From `server/`, configure the approved production `MONGO_URI` (exact database `primepro`), `DOCUMENT_STORAGE_DIR`, and private Blob credentials in a protected operator environment. The dry-run verifies target and source files/checksums but does not connect to Blob or mutate MongoDB; it writes a report under ignored `server/migration-reports/`.

```powershell
npm.cmd run documents:migrate:dry-run -- --target=production
```

Do not use `--confirm-migration` for this step. The script's dry-run still connects to the explicitly selected database to enumerate documents; run it only after backup and explicit owner authorization for read access.

## 4. Review the report

Review `totalRecords`, `successfullyMigrated`, `alreadyMigrated`, `missingLocalFiles`, `failedUploads`, `checksumMismatches`, `concurrentModificationSkips`, `databaseUpdateFailures`, `cleanupPending`, and `cleanupFailures`. Dry-run should report no writes; its result statuses are expected to show candidates rather than migrated records. Stop for missing files, checksum discrepancies, unexpected totals, or any target mismatch. Reports contain document IDs/statuses and must be handled as sensitive operational data even though they omit secrets and storage URLs.

## 5. Obtain approval

Have the data owner and application owner approve the reviewed report, exact `primepro` target, source directory, private Blob store, backup, maintenance window, expected counts, rollback plan and operator. Confirm no concurrent document replacement or deletion activity will invalidate the inventory.

## 6. Execute the migration

Only after approval, configure `DOCUMENT_STORAGE_PROVIDER=vercel-blob` and the private store credentials in the protected operator environment. Then use the explicit target and confirmation flag:

```powershell
npm.cmd run documents:migrate:execute -- --target=production --confirm-migration
```

The script checks source checksums, uploads privately, reads the uploaded object back for checksum verification, and updates metadata only when optimistic concurrency conditions still match. It is idempotent. Failed or concurrently changed records are reported; do not force them through.

## 7. Verify migrated checksums

Compare the completion report with the approved source inventory. Confirm each migrated object’s checksum outcome and investigate every missing file, failed upload, mismatch, concurrent modification, database update failure or cleanup queue failure. Re-run only after understanding each failure and obtaining approval if the rerun changes scope.

## 8. Verify authenticated downloads

Using authorized application accounts, test representative documents across roles, departments and ownership boundaries through `GET /api/documents/:id/download`. Confirm allowed users receive the expected file and unauthorized users remain denied. Verify audit activity, MIME handling and no-store headers. Never copy private Blob URLs or tokens into logs or reports.

## 9. Handle failures safely

Keep failed records and queued cleanup for investigation. Do not delete Blob objects manually. The cleanup mechanism checks whether an active Document still references the object before deletion. Correct source/configuration issues, preserve the report and seek approval before retrying. If database metadata changed unexpectedly, stop and reconcile against the backup and audit history.

## 10. Retain local files

Retain and protect all local source files through independent checksum verification, authenticated-download sampling or full validation as required by policy, business-owner sign-off, backup verification and the agreed rollback period. The migration script does not remove source files. Remove or archive local files only under a separate approved retention process after verification is complete.
