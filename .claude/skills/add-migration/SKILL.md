---
name: add-migration
description: Use when adding or changing database schema in Builder Docs — new tables, columns, constraints, indexes, triggers, RPC/SQL functions, or data backfills in server/migrations/. Not for reading the schema or for application-only changes.
---

# Add a migration

Rules about never editing applied migrations, never running `0000_DESTRUCTIVE_*` or `*rollback*`, and tenant scoping are in `CLAUDE.md`. This is the procedure.

## Before writing
1. Confirm a change is needed: grep `server/migrations/` for the table, column or function. Functions are redefined across files with `CREATE OR REPLACE`, so the **highest-numbered** definition is current (for example `save_quotation` is in `0037`). Read only that one. `server/builderdocs_final_schema.sql` is a snapshot for cross-checking, not the source of truth, and isn't hand-edited.
2. Find dependents with Grep: routes in `server/src`, services in `src/services`, RPC callers, and other triggers or functions that touch the object.
3. Read the relevant section of `DATABASE_SCHEMA.md` only.

## Writing it
- File: `server/migrations/NNNN_short_description.sql`, using the next number after the highest existing file. Some numbers already have two files; don't add to that. The runner sorts by numeric prefix, then name.
- Start with a comment saying why the change exists and what it affects.
- Make it safe to re-run: `IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP TRIGGER IF EXISTS` before `CREATE TRIGGER`.
- **No `BEGIN`/`COMMIT`, and no `CREATE INDEX CONCURRENTLY`.** `server/scripts/migrate.cjs` wraps each file in one transaction, which `CONCURRENTLY` cannot run in. For large live tables, note this in the file and in your report.
- Adding a required column: backfill existing rows in the same file, or stage the rollout so existing rows stay valid.
- Tenant tables carry `company_id`. Prefer composite company keys, as `projects` does for `source_document_id`.
- `SECURITY DEFINER` functions set `search_path` explicitly, as `0040` does.
- New `RAISE EXCEPTION ... ERRCODE` values need a mapping where callers translate them (see `toSaveError` in `server/src/quotationPayload.ts`).
- Changing a function in a way that is hard to reverse: add `NNNN_rollback.sql` in the style of `0023_rollback.sql` (the runner skips files with `rollback` in the name).

## Tests
- Add `server/tests/NNNN_<topic>.test.sql` for triggers, RPCs and constraints, in the style of `0023_payment_rounding.test.sql`. These are **not** run by `npm test` or CI.
- Run them against a **test or local database only**. Never against live data.

## Finishing
- Do not run `npm run migrate` (needs `DATABASE_URL`) unless the user asks and names the target database.
- Update `DATABASE_SCHEMA.md` for new tables, columns or functions.
- Run `npm run typecheck:server` if server code changed with it.
- In the report, say which migration number was added, what is backfilled, and that it was not applied.
