# Builder Docs — Technical Debt and Doc/Code Mismatches

Observed by comparing the root documentation with the implementation. Source code is the source of truth. Items are recorded, not fixed.

## Documentation vs code

| Area | Documentation says | Code shows |
|---|---|---|
| Migration runner | `PROJECT_CONTEXT.md` §8 and `ARCHITECTURE.md` §10: no runner in package scripts | Root `package.json` has `npm run migrate` → `server/scripts/migrate.cjs` (psql-based, needs `DATABASE_URL`, tracks checksums in `schema_migrations`, skips `DESTRUCTIVE`/`rollback` files). Verified 2026-12-18 on the development database: `public.schema_migrations` does not exist (only Supabase's `auth.` and `realtime.` ones) and Supabase's own migration list is empty, so the runner has never been used there and its schema came from another route (likely the schema dump). Running `npm run migrate` now would try to re-apply 0001 onward. Baseline the ledger first (procedure below). |
| RLS | `PROJECT_CONTEXT.md` §8: public-table RLS policies not comprehensively implemented in migrations | `server/builderdocs_final_schema.sql` enables RLS on the `public` tables. Live DB state is not verifiable from the repo. |
| Backend build script | `ARCHITECTURE.md` §10 mentions `npm run backend` scripts | Actual scripts: `backend:dev`, `backend:build`, `backend:start`. |
| `TRUST_PROXY` | Not documented in `ARCHITECTURE.md` env list | Present in `server/.env.example`, but nothing in `server/src` reads it or sets Fastify `trustProxy`. |

## Code and repo

- **Browser-local storage (`src/lib/storage.ts`)**: `quotationRepo` is a per-user/per-company local draft cache, not the source of truth (see comment in the file; `document.service.ts` and `BuilderContext.tsx` use it for drafts and cached lists). `templateRepo` and `questionnaireRepo` are localStorage-only. `legacyStorage.ts` is a one-time migration of old `sopan.*` keys to `builderdocs.*`, imported first in `src/main.tsx`.
- **Unrouted pages**: `QuestionnairesPage.tsx` and `QuestionnaireEditor.tsx` are not routed in `src/App.tsx`.
- **Dashboard endpoints**: `/api/reports/dashboard`, `dashboard-full` and `dashboard-v2` all exist; which are used by the UI is not documented.
- **Toolchain drift**: root uses TypeScript 6 / `@types/node` 26; `server/` uses TypeScript 5 / `tsx` 3 / `@types/node` 20.
- **Tests outside CI**: `server/tests/*.check.ts` and the three `server/tests/*.test.sql` files are not run by `npm test` or CI. `tests/project-routes.test.ts` covers a few project-stage and client-access routes through Fastify `inject`; there are no other route, authorization, component or end-to-end tests.
- **Lint**: many `no-explicit-any` violations; CI lint is `continue-on-error`.
- **Security settings**: Helmet runs with `contentSecurityPolicy: false`; CORS allows any `localhost`/`127.0.0.1` origin regardless of `ALLOWED_ORIGINS`; tokens are stored in `localStorage`.
- **Stray artifacts**: `tests.zip` is committed; `README.txt` is a stale UI-update paste map; `.mcp.json` contains placeholder Supabase values; `server/.env.example` has credential-shaped values (already noted in `PROJECT_CONTEXT.md`).
- **Projects module, known limitations**:
  - Migration `0044_project_source_quotation_integrity.sql` has been applied to the development database and its SQL test passed there. Apply it to every other environment (staging, production) with the normal migration run before relying on the database-level one-project-per-quotation-chain guard; the API check exists in all environments.
  - Stage renumbering (create, move, delete) is several single-row updates, not one transaction; a failure midway can leave the order partly changed until the next stage change repairs it.
  - Deleting an investor contribution is a hard delete (left unchanged on purpose).
  - The projects list is not paged; the overdue chip and spend columns are not shown.
  - Changing a project's business type does not regenerate its stages (the edit form warns).
  - Project edits use a simple `updated_at` check, and only the Edit Project form sends it.
  - Direct expenses are paid or unpaid only: the API refuses `partially_paid` for them and reports treat a legacy `partially_paid` direct row as unpaid. No database constraint enforces this yet, and no existing record was changed.
  - Supplier payment integrity is still application-level: two simultaneous payments can both pass the overpayment check, voided payments can still be edited, and a bill with active payments can be voided. Planned for a later phase of the expense work.
  - One supplier bill in the development database (company Sohi Constructions, project Ramana Royale, bill no. 8663343, 5,00,000, 2026-11-05) is marked `paid` with no payment records and no supplier. Reports now show its full amount as supplier outstanding. It needs manual verification: record the real payment, or mark it unpaid, once the owner confirms.
  - `src/components/projects/tabs/` now holds only `ProjectInvestorsPanel.tsx` and `shared.tsx`; the other panels live in `ProjectDetailTabs.tsx`.

## Database review, 2026-12-18 (development database, read-only)

- **Migration ledger**: see the first table row. Baseline procedure: (1) confirm the database really has every migration up to 0047 (0047 `material_supply` and 0044 to 0046 objects were seen); (2) create `public.schema_migrations (filename text primary key, checksum text not null, applied_at timestamptz not null default now())`, the same DDL as `server/scripts/migrate.cjs`; (3) insert one row per file the runner would apply, using `sha256` of the exact file bytes as `checksum`; skip `0000_DESTRUCTIVE_*` and `*rollback*`; (4) leave 0048 out so the runner applies it; (5) run `npm run migrate` and confirm it applies only 0048. Do this per environment, and run it first on a copy.
- **`profiles` table**: unused Supabase-template table, not in any numbered migration (see `DATABASE_SCHEMA.md` section 2). Left in place.
- **Project types**: 8 inactive legacy types with no stage templates (`apartment_building`, `civil_only`, `DRAINAGE`, `extension`, `individual_house`, `INDUSTRIAL`, `interior`, `ROAD`), three with upper-case codes. The active type `other` has no stage templates, so projects of that type get no seeded stages. Not changed; check for references before any cleanup.
- **Function hardening**: migration 0048 revokes EXECUTE on the quota trigger function and sets `search_path` on 23 functions. The advisor still reports Auth leaked-password protection off and an outdated `index_advisor` extension; neither is used by the app.
- **Not changed on purpose**: no unique key on `payment_allocations (receipt_id, invoice_id)`.

- **Production-readiness fixes, 2026-12-18** (migrations 0049 and 0050 are written but not yet applied anywhere; their SQL tests `server/tests/0049_*.test.sql` and `0050_*.test.sql` have not been run):
  - Dashboard, report and statement loaders (`routeHelpers.ts`, `routes/reports.ts`, `customerStatement.ts`, the unpaged project, expense and receipt lists) now read every row through `server/src/fetchAll.ts`: exact count, stable order, id lists in chunks of 100, and an error instead of an empty or partial list. Before, a response was silently cut at the API's max-rows limit (1000 by default) and a failed query was treated as no rows. A very large company still loads everything into memory per request; moving the totals into SQL is the next step if that becomes slow.
  - Invoice create and draft update now call `create_invoice_with_items` / `update_invoice_with_items` (0050), one transaction each. Apply 0050 before deploying this server build. Invoice and receipt numbers are still allocated before the insert, so a failed save can leave a gap in the series.
  - `enforce_*` balance functions and their triggers exist in the development database and in `server/builderdocs_final_schema.sql`, but in no numbered migration. A database built only from migrations 0001 to 0050 will not have them, and 0048 skips them when absent.
  - Not yet done from the review: constraints and missing foreign keys, index cleanup, privilege cleanup and the refresh-token purge (planned as 0051 to 0053).

- **Expense audit trail (migration 0051, written, not applied)**: the API writes every project expense and supplier payment change through `apply_expense_change`, so this backend needs 0051 applied first: without it, expense and payment create, edit and cancel fail (missing function). The migration SQL test `server/tests/0051_expense_payment_integrity.test.sql` has not been run (no PostgreSQL was available). Pre-existing: `created_by` on expenses and payments references `users` with no ON DELETE action, so a user who created any expense or payment cannot be deleted regardless of the audit log; `expense_audit_log.company_id` is ON DELETE RESTRICT, so a company with audit history cannot be hard-deleted.

- **Company expenses (migration 0052, written, not applied)**: the `/api/company-expenses` routes and the Company Expenses page need 0051 and 0052 applied. No SQL test was written for 0052 yet, and none of Phases 3 and 4 has been run in the app or covered by unit tests (the user asked for no test runs at this stage). Not yet done: a payment method for paid direct project expenses (`project_expenses` has no column for it), and an audit-history view in the UI. The master-data category list now hides company-only categories, so they cannot be edited from the master-data screen.
- **Project spend includes GST on purchases**: `project_expenses.bill_amount` has no separate tax field, so `projectResult` compares revenue without GST to bills that may include it. Where input GST is claimed back, the result is understated. Fixing it needs a tax field on expenses.
- **`/api/reports/company-summary` (all projects) loads the full company financial source** as well as its own quotations and expenses. Fine at current sizes; merge the reads if it becomes slow.
