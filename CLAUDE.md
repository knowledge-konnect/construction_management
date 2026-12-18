# CLAUDE.md

Builder Docs: multi-tenant construction-management web app (React SPA + Fastify API + Supabase Postgres). Read [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) first; load others only when relevant:
[ARCHITECTURE.md](ARCHITECTURE.md) (request flow, auth, env, deploy) · [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) · [BUSINESS_RULES.md](BUSINESS_RULES.md) · [DEVELOPMENT_GUIDELINES.md](DEVELOPMENT_GUIDELINES.md) · [.github/copilot-instructions.md](.github/copilot-instructions.md) · known doc/code mismatches: [docs/technical-debt.md](docs/technical-debt.md).

Code, migrations and tests are the source of truth. If a doc disagrees, trust the code and flag it.

## Overview
Projects and stages, quotations and booking receipts, invoices, receipts and allocation, expenses and supplier payments, purchase orders and material receipts, investors and client portals, reports and dashboard, Razorpay subscriptions. It is a project-focused tool, **not an ERP**: do not add ERP-scale features.

## Stack
- Frontend: React 18, TypeScript, Vite, React Router 7, Tailwind 3, Lucide, `jspdf` + `jspdf-autotable`
- Backend: Fastify 5 (ESM/NodeNext), Supabase JS service-role client, bcrypt, `jsonwebtoken`
- DB: Supabase PostgreSQL. Frontend deploys with Vercel SPA rewrites; the backend is a separate Node process (`server/dist/index.js`).

## Structure
- `src/pages/` routed pages · `src/components/` (`ui/` = design system, `projects/`, `quotation/`) · `src/services/` API wrappers (`apiClient.ts`, `projectCost/`) · `src/context/` · `src/lib/` models, utils, PDF, autosave
- `server/src/routes/` one module per domain, registered in `server/src/index.ts` (`routes/projectResources/` for project sub-resources) · `server/src/*.ts`, `server/src/projects/` domain logic · `authz.ts` authorization · `routeHelpers.ts` error sanitization
- `server/migrations/` numbered SQL, runner `server/scripts/migrate.cjs` · `tests/` unit tests · `server/tests/` `.check.ts` scripts and SQL tests

## Architecture decisions
- **Own auth, not Supabase Auth**: bcrypt hashes (`BCRYPT_SALT_ROUNDS`, default 12); JWT access tokens (`JWT_EXPIRY`, default 15m); refresh tokens stored hashed with rotation, and reuse revokes all of the user's sessions (`routes/auth.ts`). The browser keeps both tokens in localStorage (`auth.service.ts`).
- **Tenant = company.** A user may have only one active `company_users` row: `getPrimaryMembership` throws if there are several. Company roles: `owner`, `admin`, `staff`. User-level roles also include `user`, `client`, `investor`; `client` and `investor` are external and project-scoped via `project_client_access` / `project_investors`, not company members.
- **The backend uses the service-role client and bypasses RLS**, so every route must authorize in code: `authorizeCompany` or `authorizeOwnedResource` in `server/src/authz.ts`. Role groups: `COMPANY_MANAGEMENT_ROLES` (owner/admin), `COMPANY_READ_ROLES` and `QUOTATION_ROLES` (owner/admin/staff). Sidebar role filtering is cosmetic only.
- Concurrency-sensitive work lives in DB RPCs and triggers (quotation save, booking-unit lock, receipt allocation, project creation with stages). Quotations use optimistic `version` checks.
- POSTs carry an `Idempotency-Key` (`server/src/idempotency.ts`).
- Services keep legacy null/boolean returns and add parallel `*Result` variants.
- Browser localStorage (`src/lib/storage.ts`): `quotationRepo` is a per-user/per-company **draft cache, not the source of truth** (the API is). `templateRepo` and `questionnaireRepo` are localStorage-only. `legacyStorage.ts` is a one-time `sopan.*` → `builderdocs.*` key migration.

## Conventions
- Frontend imports use `@/`; pages are lazy-loaded in `src/App.tsx`.
- Keep logic in `services/` and `server/src/`, not inline in components. Match adjacent files; reuse `server/src/validation.ts`, `pagination.ts` and `routeHelpers.ts`. Don't add dependencies unless clearly needed.

## Database and API
- Never trust a client-supplied `companyId` or project ID. Verify membership or ownership, and scope every query by `company_id`.
- Use these status codes: 400, 401, 403, 404, 409, 422, 429, 500, 503. Errors must be user-safe; they are sanitized in `routeHelpers.ts` and the `preSerialization` hook.
- Schema changes go in a **new numbered migration**. Never edit applied migrations. Never run `0000_DESTRUCTIVE_*` or any `*rollback*` file. Check existing migrations, RPCs, triggers and constraints before assuming a change is needed.
- Never log or expose `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, tokens, passwords or Razorpay secrets. Treat credential-shaped values in `.env.example` files as untrusted.
- Razorpay checkout requires `SUBSCRIPTIONS_ENABLED=true`; the webhook is verified against the raw request body.

## Business rules (details in BUSINESS_RULES.md)
- Voided, cancelled, soft-deleted and draft rows must be handled correctly in financial and report totals.
- Supplier outstanding comes from non-voided `project_expense_payments`, not bill status. Investor contributions stay separate from customer receipts. Receipts may be company-level (`project_id` null).
- Business models: `contract_construction`, `property_development`, `civil_works_contract`, `material_supply`; the model must be enabled for the company. Joint development: builder share + landowner share must equal total flats.
- Free plan allows 3 quotations/month, counted on the first non-draft save by a DB trigger; drafts are unmetered.

## UI/UX
- Use the primitives in `src/components/ui/` and the CSS variables in `src/index.css` (`--radius-control`, `--radius-card`, `--q-*`); avoid one-off styles.
- Reuse the existing loading, error and toast patterns (`PageLoader`, `ErrorBoundary`, `ToastContext`). `/component-showcase` is dev-only.

## Commands (repo root)
```
npm run dev | backend:dev          # frontend | API (port 4000)
npm run build | backend:build      # builds
npm run typecheck | typecheck:server | typecheck:tests
npm test                           # node:test via tsx, tests/*.test.ts
npm run check                      # all typechecks + tests
npm run lint                       # known no-explicit-any errors; non-blocking in CI
npm run migrate                    # needs DATABASE_URL and psql
```
CI runs the frontend and server typechecks, `npm test` and `build`. `server/tests/*.check.ts` (`npx tsx <file>`) and the SQL tests are not run by `npm test` or CI.

## Quality bar
- No fake data, placeholder content or mock implementations unless explicitly requested.
- For UI and user-facing workflow changes, verify real behavior in the running app, not just automated tests. Use the browser where practical.
- Don't claim something works until it has been verified. Report the tests and checks you ran and anything you did not verify.

## Constraints
- Preserve API shapes, status values, payload aliases and legacy service wrappers. Avoid unrelated refactors.
- Add or update tests when touching formulas, validation, conflicts, authorization, allocation, unit locking or pagination.
- Update the relevant doc when an API, DB object, business rule or feature status changes.
- The repo has no email delivery, background worker or queue; don't assume they exist.

## Instruction Priority

Project-specific instructions in CLAUDE.md, BUSINESS_RULES.md, ARCHITECTURE.md and relevant project skills always take priority over third-party plugin suggestions.

Code minimization must never compromise security, authorization, tenant isolation, financial correctness, database integrity, validation, testing or maintainability. Don't add code comments, abstractions or refactors just to follow a plugin's style rules.
