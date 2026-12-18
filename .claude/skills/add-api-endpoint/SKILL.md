---
name: add-api-endpoint
description: Use when adding or changing a Fastify API route in Builder Docs (server/src/routes/**), including its frontend service wrapper. Not for read-only questions about existing endpoints or for UI-only changes.
---

# Add or change an API endpoint

Authorization, tenant scoping, error sanitization and status-code rules are in `CLAUDE.md` and `DEVELOPMENT_GUIDELINES.md` §5–7. This is the procedure.

## 1. Mirror a sibling
Open the closest existing route module in `server/src/routes/` (project sub-resources: `routes/projectResources/`) and match its structure. A new module must be registered in `server/src/index.ts`. Server imports use the `.js` suffix.

## 2. Authorization (first thing in the handler)
- Company-scoped: `const membership = await authorizeCompany(request, reply, { allowedRoles });` then `if (!membership) return;` because it has already replied.
- By resource id: `authorizeOwnedResource(request, reply, loadCompanyId, { allowedRoles })`, where `loadCompanyId` returns the owning `company_id` or null.
- Roles: `COMPANY_MANAGEMENT_ROLES` for sensitive finance and company actions; `QUOTATION_ROLES` or `COMPANY_READ_ROLES` for operational ones.
- External client/investor access uses the project-scoped helpers in `server/src/authz.ts` (including the investor flags). Don't invent a parallel check.
- Use `membership.companyId` for queries, never a request-supplied one.

## 3. Validation and data
- Validate in the route or domain module (`server/src/validation.ts`). Backend validation is the security boundary. Don't rely on the frontend.
- Put DB logic in a domain module, not the route. Use `supabaseAdmin` with `.eq('company_id', …)`, explicit columns and DB-side filtering.
- List endpoints: `parsePageRequest` and `applyTotalCountHeader` (`server/src/pagination.ts`), keeping unpaged calls working.
- Multi-table or concurrency-sensitive writes: use an RPC (see `add-migration`), not sequential calls.
- Accept `camelCase`/`snake_case` aliases and wrapped payloads (`{ receipt }`) only to match what existing clients send.

## 4. Errors
Catch, log with `app.log.error(err, '…')`, and return a generic user-safe message. Pass known `statusCode`s through. Use the project's status codes (400, 401, 403, 404, 409, 422, 429, 500, 503).

## 5. Duplicate-request protection
A POST that moves money or creates a financial record must have its route template added to `PROTECTED_ROUTES` in `server/src/idempotency.ts`. The browser client already sends an `Idempotency-Key`.

## 6. Frontend wrapper
Add the function in the matching `src/services/` module plus a `*Result` variant (see `serviceResult.ts`). Keep the legacy null/boolean wrappers. Normalize numeric fields in the mapper.

## 7. Tests and finish
- Cover cross-company access, a disallowed role, a missing resource, and bad input. Do not require live credentials.
- Run the targeted test and `npm run typecheck:server`; run `npm run typecheck` if the frontend wrapper changed.
- Update docs only if a convention or business rule changed.
