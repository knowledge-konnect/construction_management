# Builder Docs — Development Guidelines

Read [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) for every task and the task-relevant supporting documents:

- Architecture/API/integration: [ARCHITECTURE.md](ARCHITECTURE.md)
- Database: [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)
- Business behavior: [BUSINESS_RULES.md](BUSINESS_RULES.md)

## 1. Repository principles

- Preserve existing functionality and backward compatibility.
- Reuse existing components, services, utilities, and route/domain patterns.
- Avoid broad rewrites; prefer additive, minimal changes.
- Do not introduce dependencies unless there is a clear current gap.
- Builder Docs is project-focused; do not expand it into ERP complexity.
- Source code and migrations are authoritative. Do not assume features exist unless implemented.

## 2. Folder structure

```text
src/
  App.tsx                    # Route definitions and providers
  components/                # Layout, shared UI, project and quotation components
  context/                   # Auth, company, toast context providers
  lib/                       # Types, calculators, storage, utility functions
  pages/                     # Route-level pages
  services/                  # API and response mapping helpers
server/
  src/index.ts               # Fastify entry point
  src/routes/                # HTTP route registration
  src/routes/projectResources/ # Project sub-resource routes
  src/*.ts                   # Domain/auth/database helper modules
  migrations/                # Ordered SQL migrations and rollback scripts
tests/                       # Node test suite
public/                      # Static assets/fonts
```

Use `@/` alias for `src` imports as configured in Vite/TypeScript.

## 3. React and TypeScript conventions

- Use functional components and hooks.
- Keep route pages as page-level orchestration components; extract reusable panels/components when logic is shared.
- Type API payloads and response shapes explicitly where practical.
- Existing pages are often large; refactor only when clearly necessary and preserve CRUD behavior.
- Preserve existing loading, empty, error, and confirmation patterns.
- Use existing design-system components from `src/components/ui/` and existing status/toast components.
- Keep side-effect dependencies explicit and use `useMemo`/`useCallback` only when it resolves a real rerender or dependency issue.
- Avoid document/window access outside browser-safe lifecycle code.
- Lazy-load heavy pages and components where the existing App pattern expects it.
- The frontend is strict TypeScript, but `noUnusedLocals` and `noUnusedParameters` are not enforced. Do not use that to justify unused code.

## 4. Frontend services and API conventions

- Add HTTP behavior to `src/services/*` rather than direct `fetch` calls in pages when an existing service owns that domain.
- Authentication remains in `src/services/auth.service.ts` and must remain independent of `apiClient.ts` to avoid refresh loops.
- Use `apiGet/apiPost/apiPut/apiDelete` for normal authenticated endpoints.
- Preserve bearer-token refresh-and-retry behavior.
- Prefer parallel `*Result` methods for new UX/error handling when legacy wrappers are retained.
- Map backend technical errors through `src/services/errorMessages.ts` and `toServiceResult` rather than leaking raw database messages.
- Include `Idempotency-Key` through `apiPost` automatically; do not duplicate it manually unless implementing a special API helper.
- Preserve POST in-flight de-duplication behavior for repeated clicks.

## 5. Backend conventions

- Register routes in `server/src/routes/` and sub-resource routes in `server/src/routes/projectResources/`.
- Keep route functions focused on transport: payload extraction, authorization, validation, domain call, and HTTP response.
- Put database/domain logic in reusable modules such as `server/src/projects.ts`, `server/src/receipts.ts`, or project submodules.
- Use Fastify route handlers rather than Express patterns.
- Use ESM `.js` import suffixes for server-side TypeScript imports, as required by NodeNext.
- Reuse `authorizeCompany` and `authorizeOwnedResource`.
- Never trust a request-supplied `companyId` without matching it against the authenticated membership.
- Resolve external client/investor access using existing project-scoped helpers.
- Return sanitized, user-facing errors; use route logging for technical detail.

## 6. DTO and payload conventions

- Existing frontend payloads mix camelCase and snake_case at service boundaries. Preserve a domain service's established shape instead of forcing a broad serialization rename.
- Route handlers commonly accept both `camelCase` and `snake_case` aliases for backward compatibility. Add aliases only when preserving existing clients.
- Wrap nested save payloads as existing routes expect, such as `{ receipt }`, `{ invoice }`, `{ quotation }`, or `{ stage }`.
- Keep request company IDs server-derived or validated against primary membership.
- Validate required fields and numeric ranges in both frontend UX and backend/domain code; backend validation is security-critical.
- Numeric values returned to frontend should be normalized in service mappers to avoid string/number inconsistency.

## 7. Authentication and authorization

- Access tokens are bearer JWTs. Never accept a user/role claim as a substitute for server-side membership checks.
- Use bcrypt for passwords and signed JWTs for access tokens.
- Store refresh/password-reset tokens only as hashes.
- Use `requireAuth` first for authenticated endpoints.
- Use `authorizeCompany` for company-scoped endpoints and `authorizeOwnedResource` for resource-ID endpoints.
- Respect role groups:
  - `owner/admin` for company management and sensitive financial actions.
  - `owner/admin/staff` for project/quotation operational routes.
- External users require project-scoped access and any applicable financial/client receipt flag.
- Never log secrets, service-role keys, JWTs, refresh tokens, reset tokens, or Razorpay secrets.

## 8. Database and migration conventions

- Add a new numbered migration under `server/migrations/` rather than editing old migrations unless correcting a migration that has not shipped.
- Never run or add a destructive reset migration to normal startup.
- Migration 0000 is explicitly dev/test-only and must never be run in production.
- Use `IF EXISTS`/`IF NOT EXISTS` carefully for safe re-runs, but be aware that checksums and migration state may require operational tooling.
- Preserve IDs and foreign-key history when renaming or canonicalizing master data.
- Include data backfills when adding required columns, or make rollout stages that handle existing rows safely.
- Use transactions for coordinated schema/data changes where appropriate.
- Use constraints and triggers as defense in depth, not as a replacement for route validation.
- Prefer composite company/project keys and explicit `company_id` filtering for tenant isolation.
- Add indexes for verified hot paths and report/list patterns.
- For large live tables, use concurrent index operations when feasible and documented.
- Never assume a database change is unnecessary: inspect migrations, RPCs, routes, services, triggers, and indexes that depend on it.

## 9. SQL query conventions

- Use `supabaseAdmin` on the backend and always scope tenant data.
- Select explicit columns rather than `SELECT *`-style broad payloads.
- Add `eq('company_id', ...)` for company tables and verify project ownership.
- Use filtering and ordering in the database; avoid loading every tenant row to filter in JavaScript.
- Use paging for large lists and continue returning `X-Total-Count` when pagination is requested.
- Use RPC functions for concurrency-sensitive multi-table operations.
- For money, use numeric types and 2-decimal calculations; avoid silent floating-point persistence.

## 10. Error handling and logging

- Route-level errors should map to stable HTTP status codes and concise user-facing messages.
- Use Fastify `app.log` for server-side diagnostics.
- Do not expose SQL, JWT, Supabase, or environment details in production responses.
- Preserve `sanitizeUserFacingError` behavior and frontend `toUserFacingApiError` mapping.
- Add context such as operation or resource ID only when it does not disclose sensitive data.
- Keep 400/403/404/409 distinctions consistent.
- Network/timeouts should map to retryable 503 or frontend network messages where established.

## 11. Security practices

- Never expose `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, Razorpay secrets, or refresh/reset token values.
- Keep CORS origins explicit in production.
- Keep `ALLOW_DEV_PASSWORD_RESET_TOKEN=false` outside development.
- Keep paid subscription checkout disabled until deliberately launched.
- Validate email, password length, mobile, GSTIN, company fields, quotation fields, and project fields server-side.
- Normalize email addresses consistently.
- Revoke refresh tokens on password reset/change where existing code does so.
- Avoid unsafe HTML or untrusted URLs in PDFs and UI links.
- Treat attachments and project documents as protected resources; preserve visibility/status rules.
- Be cautious with exported CSV/report data and external portal data.

## 12. Performance and concurrency

- De-dupe concurrent browser refreshes and POSTs where existing helpers support it.
- Use row locks/advisory locks/RPC for save-allocation and unit-lock operations.
- Reuse the shared financial source for dashboard/report calculations instead of repeatedly fetching the same ledger rows.
- Add indexes only for proven query patterns and include migration rationale comments.
- Avoid N+1 queries in project/resource lists.
- Pagination is available; preserve backward-compatible unpaged calls when `page`/`limit` are absent.
- Keep bundled PDF/PDF dependencies lazy-loaded where practical.
- Large pages can be expensive; measure before splitting/refactoring unrelated code.

## 13. Testing expectations

Run the repository checks:

- `npm run typecheck`
- `npm run typecheck:server`
- `npm test`
- `npm run build` for frontend integration
- `npm run check` for combined typechecks/tests

Existing tests cover:

- Invoice and business-model financial formulas.
- Invoice discount/validation behavior.
- Receipt allocation result mapping.
- Pagination parsing/header behavior.
- Quotation autosave concurrency/conflict behavior.

When changing code:

- Add unit tests for pure formula/validation behavior.
- Add regression tests for autosave, conflict, allocation, unit locking, and authorization changes.
- Test success, void/cancelled, stale version, duplicate request, cross-company, and missing-resource cases.
- Do not write tests that require live production Supabase or payment credentials.
- `tests/setup-env.ts` supplies dummy environment values for module imports; preserve isolated test behavior.

## 14. Git and commit conventions

No repository-specific commit convention or `.git` template was found. Follow concise, imperative commit messages that describe scope and behavior, for example:

- `fix: preserve quotation version during autosave`
- `feat: add project unit allocation validation`
- `docs: update database context`

Do not commit `.env` secrets or generated database dumps. Do not commit destructive migration execution results.

## 15. Implementation checklist

Before editing:

1. Read `PROJECT_CONTEXT.md`.
2. Read the relevant architecture/database/business document.
3. Inspect existing implementation and adjacent patterns.
4. Identify migrations/triggers/RPC dependencies.
5. Preserve backward-compatible service behavior.

Before finishing:

1. Run relevant typechecks/tests/build.
2. Check cross-company and authorization edge cases.
3. Verify API and database response shapes.
4. Update documentation for significant behavior or architecture changes.
5. Call out migration requirements and rollback risk explicitly.
