# Builder Docs — Copilot Instructions

## Required project context

Before starting any implementation or debugging task:

1. Read `PROJECT_CONTEXT.md` at the repository root.
2. Read `ARCHITECTURE.md` for architecture, API, routing, authentication, integration, deployment, or cross-layer changes.
3. Read `DATABASE_SCHEMA.md` for database tables, migrations, constraints, RPCs, triggers, RLS, indexes, or data-access changes.
4. Read `BUSINESS_RULES.md` before changing project, stage, finance, quotation, receipt, invoice, inventory, reporting, or dashboard behavior.
5. Read `DEVELOPMENT_GUIDELINES.md` before implementing or refactoring code.

Do not load every detailed document for a trivial task. Load only documents relevant to the task, but always read `PROJECT_CONTEXT.md` first.

## Repository behavior

- Inspect the existing implementation, adjacent components, services, route modules, migrations, and tests before proposing changes.
- Reuse existing components, services, utilities, helper modules, validation functions, and authorization patterns.
- Avoid unnecessary refactoring and do not add dependencies unless clearly needed and compatible with the existing React/Fastify/Supabase stack.
- Preserve existing business logic, API compatibility, status values, payload aliases, and backward-compatible service wrappers.
- Builder Docs is project-focused construction management, not a general ERP. Avoid introducing unnecessary ERP complexity.

## Database and security rules

- Never assume a database change is unnecessary. Check migrations, schema columns, RPC functions, triggers, constraints, indexes, and route/service usage first.
- Never expose or log `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, refresh/reset tokens, passwords, Razorpay secrets, or credential-shaped environment values.
- Always treat company/project IDs from the request as untrusted and verify the authenticated membership or owning company.
- Preserve explicit tenant scoping (`company_id`) and project-scoped external access checks.
- Consider RLS, but rely on verified backend authorization and direct Supabase service-role access as the application currently does.
- Do not execute destructive migrations such as `server/migrations/0000_DESTRUCTIVE_reset_app_schema.sql`; never run reset/rollback SQL without explicit intent and a safe environment.

## Implementation quality

- Consider security, performance, data integrity, backward compatibility, and error handling in every change.
- Select 400/401/403/404/409/422/429/500/503 status codes consistently and sanitize user-facing errors.
- Preserve voided, cancelled, soft-deleted, and draft states in financial/report calculations.
- Keep supplier outstanding based on non-voided `project_expense_payments`, and keep investor contributions separate from customer receipts.
- Preserve optimistic quotation versioning and concurrency protections.
- Add or update tests for formula, validation, conflict, authorization, allocation, unit-locking, and pagination behavior when affected.

## Documentation

- Update the relevant project context documents when a significant implementation decision, API, database object, business rule, or feature status changes.
- Keep source paths accurate and explicitly mark uncertain or unverified behavior instead of inventing it.
- Do not copy source files into documentation or duplicate detailed implementation text unnecessarily.
