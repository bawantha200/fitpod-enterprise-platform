# Café sample menu import

This package prepares three sample categories and 12 menu items. Prices are illustrative LKR amounts approved for the university demonstration.

## Backend contract

The importer follows the fields written by `src/modules/cafe/repositories/cafeRepository.js`:

- `cafe_categories`: `name`, nullable `description`, `is_active`, and integer `sort_order`. Database-generated IDs and timestamp defaults are retained.
- `cafe_items`: `category_id`, the existing denormalized `category` text, `name`, `description`, `selling_price`, nullable `image_url`, and `is_available`. Database-generated IDs and timestamp defaults are retained.

New categories are active with a null description and sort order zero. New items are available with no image URL. This import makes no schema changes and does not alter orders, payment, inventory, or existing records.

## Duplicate and preservation rules

Category identity is its trimmed, case-insensitive name. Item identity is the resolved category ID plus a trimmed, case-insensitive item name. Existing matches are reported and skipped, including soft-deleted items; their prices, descriptions, availability, activation, image URLs, and other fields are not changed. Multiple existing matches block apply mode. A missing item under a matching inactive category also blocks apply mode.

Existing rows whose denormalized category text matches a sample category but whose `category_id` is null are reported as orphans and block that category's import until reconciled. Name-based matching makes repeated runs idempotent while names remain stable. Review the preview if existing records may have been renamed.

## Database target configuration

The CLI loads `backend/.env` through dotenv without printing its contents. The normal dry-run and apply modes use `TEST_DATABASE_URL` as their only connection source. They require `TEST_DATABASE_NEON_BRANCH_ID`, and require `DATABASE_URL` plus `DATABASE_NEON_BRANCH_ID` as comparison metadata. The primary URL is parsed for endpoint comparison and is never used by those modes to open an importer connection.

The non-production preflight requires `sslmode=verify-full`, certificate verification, test branch and endpoint IDs distinct from the configured primary, and rejects the repository's known production branch and endpoint. It also requires independent `FITPOD_APPROVED_DB_HOST` and `FITPOD_APPROVED_DB_NAME` pins matching the test URL. Obtain those values from the database owner's approved target record. Non-production mode never falls back to `DATABASE_URL`.

The separate production preview uses `DATABASE_URL` and the shared `databasePoolOptions(DATABASE_URL)` TLS configuration. The shared pool removes libpq TLS query parameters before passing the connection string to `pg` and sets `rejectUnauthorized: true`, so certificate-chain and hostname verification remain enabled without requiring a particular literal `sslmode` query parameter. The preview additionally requires an encrypted TLS socket with `authorized === true` before issuing any database identity query. It proceeds only when the configured database name, endpoint ID, and branch ID exactly match the production identity pinned by `cafe-schema-preflight.cjs`; it then checks the live database identity and rejects replicas. It cannot apply data. Neither mode prints a connection string or credential.

Before reading catalogue rows, each mode checks the TLS socket and live database identity. The importer checks required columns, UUID defaults, primary keys, category foreign key, and relevant types inside a bounded transaction.

## Read-only non-production preview

From `backend/`, run after configuring the approved non-production target and independent pins:

```powershell
node scripts/import-cafe-sample-menu.cjs
```

This uses a `REPEATABLE READ READ ONLY` transaction with bounded lock and statement timeouts. It reports categories/items to create, existing matches, skipped items, ambiguous matches, orphan records, and validation/schema errors. It performs no writes, DDL, or migrations.

## Read-only production preview

The production preview has no write mode. From `backend/`, run:

```powershell
node scripts/import-cafe-sample-menu.cjs --production-preview
```

It connects only through `DATABASE_URL`, verifies the pinned production identity and TLS, then checks schema and reads the catalogue for a plan in a read-only transaction. It reports exactly which category and item records would be created or skipped. No recovery evidence is needed for this read-only preview.

## Guarded production apply

Production apply is a separate mode. It cannot be selected with ordinary `--apply` or `--production-preview`. Before running it, the operator must verify that a restorable database backup exists or that an explicitly approved recovery plan is ready. The CLI's `--recovery-ready` flag is an operator acknowledgement; it does not verify a backup or prove a recovery plan exists. Do not claim backup coverage unless the backup and restore capability have been independently confirmed. If that prerequisite has not been satisfied, do not run the command.

From `backend/`, after reviewing the successful production preview and satisfying the recovery prerequisite, the exact command format is:

```powershell
node scripts/import-cafe-sample-menu.cjs --production-apply --confirm=I_APPROVE_CAFE_SAMPLE_CATALOGUE_PRODUCTION_fitpod_db --recovery-ready
```

The confirmation names the Café sample catalogue and the pinned production database. Production apply uses the same `DATABASE_URL`, shared verified TLS configuration, configured and live identity checks, schema validation, bounded timeouts, and transaction locks as the importer. Under those locks it requires the reviewed preview shape (3 new categories, 12 new items, zero existing matches/skips, zero duplicates and zero orphan records). Any schema discrepancy, identity mismatch, conflict, or changed plan aborts before inserts. The 3 active categories and 12 available items are inserted in one transaction; any pre-commit failure rolls back the transaction. Existing rows are never changed. After commit, a separate bounded read-only transaction verifies inserted category names and active state, plus item names, descriptions, prices, category relationships, null image URLs and availability. If post-commit verification fails, the tool reports that records may already be committed and requires manual inspection; it does not attempt destructive repair. A later preview should show zero categories/items to create and 3 matched categories/12 skipped items.

Do not run this command until the production preview has been reviewed, the live database identity is confirmed, and the backup/recovery prerequisite is verified. This task does not execute production apply.

## Non-production apply command for later use

The `--apply` command is limited to the separately pinned non-production target. It cannot apply a production preview. Do not apply until the preview is clean and reviewed. Apply requires `NODE_ENV=development`, expected database and host values matching the verified test target, and the explicit confirmation phrase. Replace placeholders with non-secret identity values from the approved test-target record:

```powershell
$env:NODE_ENV = 'development'
$env:CAFE_SAMPLE_MENU_IMPORT_EXPECTED_DATABASE = '<approved test database name>'
$env:CAFE_SAMPLE_MENU_IMPORT_EXPECTED_HOST = '<approved test endpoint hostname>'
$env:CAFE_SAMPLE_MENU_IMPORT_CONFIRM = 'I_APPROVE_CAFE_SAMPLE_MENU_IMPORT'
node scripts/import-cafe-sample-menu.cjs --apply
```

Non-production apply verifies schema inside the transaction, sets bounded lock and statement timeouts, locks both Café catalogue tables against concurrent writes, rebuilds the plan under those locks, then inserts only unmatched rows atomically. Schema mismatches, ambiguous/orphan matches, or failed writes roll the transaction back. Existing rows are never updated.
