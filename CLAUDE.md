# Builder Docs — Claude Code Instructions

## 1. Project Overview

Builder Docs is a multi-tenant construction business management SaaS for Indian builders, contractors and material suppliers.

It is a project-focused business management application, not a full ERP. Do not add ERP-scale features.

### Technology Stack

**Frontend**
- React 18
- TypeScript
- Vite
- React Router 7
- Tailwind CSS 3
- Lucide icons, `jspdf` + `jspdf-autotable` for PDFs

**Backend**
- Node.js
- Fastify 5 (ESM/NodeNext)
- TypeScript
- Supabase JS (service-role client), bcrypt, `jsonwebtoken`

**Database and Hosting**
- PostgreSQL via Supabase
- Frontend: Vercel
- Backend: separate Node.js hosting

### Core Modules

- Company and team management
- Customers, suppliers and parties
- Projects and project stages
- Quotations and BOQ
- Bookings and receipts
- Invoices and receipt allocations
- Expenses and supplier payments
- Purchase orders and material receipts
- Investor management
- Client and investor portals
- Reports and dashboard
- Subscription management

### Repository Structure

- `src/pages/` routed pages (lazy-loaded in `src/App.tsx`); `src/components/` (`ui/` is the design system, plus `projects/`, `quotation/`); `src/services/` API wrappers (`apiClient.ts`, `projectCost/`); `src/context/`; `src/lib/` models, utilities, PDF, autosave. Imports use `@/`.
- `server/src/routes/` one module per domain, registered in `server/src/index.ts` (`routes/projectResources/` for project sub-resources); `server/src/*.ts` and `server/src/projects/` domain logic; `authz.ts` authorization; `routeHelpers.ts` error sanitization.
- `server/migrations/` numbered SQL, run by `server/scripts/migrate.cjs`; `tests/` unit tests; `server/tests/` `.check.ts` scripts and SQL tests.
- Keep logic in `services/` and `server/src/`, not inline in components. Match adjacent files and reuse `server/src/validation.ts`, `pagination.ts` and `routeHelpers.ts`.

### Commands (repo root)

```
npm run dev | backend:dev          # frontend | API (port 4000)
npm run build | backend:build      # builds
npm run typecheck | typecheck:server | typecheck:tests
npm test                           # node:test via tsx, tests/*.test.ts
npm run check                      # all typechecks + tests
npm run lint                       # known no-explicit-any errors; non-blocking in CI
npm run migrate                    # needs DATABASE_URL and psql; see Database and Migration Safety
```

CI runs the frontend and server typechecks, `npm test` and `npm run build`; lint is non-blocking. `server/tests/*.check.ts` (run with `npx tsx <file>`) and the SQL tests are **not** run by `npm test` or CI, so run the relevant ones yourself when changing the code they cover.

---

## 2. Project Documentation

Read documentation selectively. Do not load every project document for every task.

| Document | When to read |
|---|---|
| `PROJECT_CONTEXT.md` | First-time project understanding or major architectural work |
| `ARCHITECTURE.md` | Architecture, API flow, service boundaries or major refactoring |
| `DATABASE_SCHEMA.md` | Database tables, relationships, migrations or SQL changes |
| `BUSINESS_RULES.md` | Business workflows, financial calculations or validation rules |
| `DEVELOPMENT_GUIDELINES.md` | Coding conventions and development practices |
| `docs/technical-debt.md` | Existing known issues or code/documentation mismatches |
| `.github/copilot-instructions.md` | Only when relevant |

### Documentation Rules

1. Source code, database migrations and tests are the implementation source of truth.
2. Documentation may become outdated; verify important behavior against the implementation.
3. Read only the sections relevant to the current task.
4. Do not repeatedly read documents already understood in the current session.
5. Update documentation when implemented behavior or an established business rule changes.

---

## 3. Existing Skills

Use the existing skills when their descriptions match the requested task. Do not recreate their instructions inside this file.

| Skill | Trigger |
|---|---|
| `development-efficiency` | Feature implementation, bug fixing and refactoring |
| `add-api-endpoint` | Adding or changing Fastify routes and frontend API wrappers |
| `add-migration` | Adding or changing database schema, RPCs, triggers or SQL functions |
| `financial-change-review` | Changing financial calculations, invoices, receipts, expenses, payments, reports or dashboard figures |
| `code-reviewer` | Reviewing code, PRs, branches, commits or working-tree changes |
| `frontend-design` | Building new interfaces or significantly redesigning existing UI |

### Skill Rules

- Use the matching skill instead of manually repeating its full checklist.
- Do not load unrelated skills.
- Do not read the same skill instructions repeatedly within a task.
- For tasks spanning multiple areas, use only the relevant skills.
- `development-efficiency` applies broadly to development tasks.
- For a financial API change, use `add-api-endpoint` and `financial-change-review` alongside the general efficiency guidance.
- For a database change involving financial behavior, use `add-migration` and `financial-change-review`.
- Use `code-reviewer` for review tasks, not ordinary implementation tasks.
- Use `frontend-design` for substantial design work, not every small styling adjustment.

---

## 4. Critical Architecture and Security Rules

These rules apply to every task, regardless of skill.

### Multi-tenancy

- A company is the tenant boundary.
- All company-owned data must be isolated by `company_id`.
- Never trust company IDs or project IDs supplied by the frontend.
- Resolve the authenticated user's company membership on the backend.
- Enforce authorization before accessing or modifying protected resources.
- A user may have only one active `company_users` row; `getPrimaryMembership` throws if there are several.
- Company roles are `owner`, `admin` and `staff`. User-level roles also include `user`, `client` and `investor`; `client` and `investor` are external, project-scoped through `project_client_access` / `project_investors`, and are not company members.

### Authentication

- Custom authentication is used; this is not Supabase Auth.
- Passwords use bcrypt (`BCRYPT_SALT_ROUNDS`, default 12).
- Access tokens use JWT (`JWT_EXPIRY`, default 15m).
- Refresh tokens are hashed and rotated.
- Refresh-token reuse must trigger the existing revocation behavior (it revokes all of the user's sessions; see `routes/auth.ts`).
- Browser authentication currently stores access and refresh tokens in localStorage (`auth.service.ts`).
- `quotationRepo` in `src/lib/storage.ts` is a per-user/per-company draft cache, not the source of truth; the API is.

Do not change the authentication architecture without an explicit requirement and security review.

### Authorization

- Backend access uses the Supabase service-role client and bypasses RLS.
- Application-level authorization is mandatory.
- Use existing helpers such as `authorizeCompany` and `authorizeOwnedResource` from `server/src/authz.ts`, with its role groups `COMPANY_MANAGEMENT_ROLES` (owner/admin), `COMPANY_READ_ROLES` and `QUOTATION_ROLES` (owner/admin/staff). Sidebar role filtering is cosmetic only.
- Scope database queries by the authenticated user's company.
- Verify ownership of nested resources before reading or modifying them.
- Never rely only on frontend route guards or UI permissions.

### Database and Concurrency

- Use existing database RPCs and transactions for concurrency-sensitive operations.
- Preserve quotation optimistic version checks.
- Preserve existing idempotency protections: POSTs carry an `Idempotency-Key` (`server/src/idempotency.ts`).
- Preserve booking and unit locking behavior.
- Preserve receipt allocation consistency.
- Do not replace database-level safeguards with frontend-only validation.

### API Compatibility

- Preserve existing API response structures, status codes and payload aliases.
- Preserve legacy service wrappers where compatibility is required (services keep legacy null/boolean returns and add parallel `*Result` variants).
- Use the status codes 400, 401, 403, 404, 409, 422, 429, 500 and 503. Errors must be user-safe; they are sanitized in `routeHelpers.ts` and the `preSerialization` hook.
- Do not rename or remove public fields without checking all consumers.
- Avoid unrelated API refactoring during feature implementation.

---

## 5. Business and Financial Rules

Read `BUSINESS_RULES.md` before changing business workflows.

Important existing rules:

- Supported business models:
  - `contract_construction`
  - `property_development`
  - `civil_works_contract`
  - `material_supply`
- Companies can create projects only for enabled business models.
- Property development requires an explicit development arrangement.
- Joint development share counts must equal total project flats.
- Apartment projects can have multiple buyers associated with individual units.
- Customer consistency rules must be enforced when creating invoices and receipts.
- Project customer changes must respect existing invoice and receipt restrictions.
- Company-level receipts may have `project_id = null`.
- Voided receipts must not contribute to financial calculations.
- Investor contributions must remain separate from customer receipts.
- Supplier outstanding balances must be derived from non-voided supplier payment records, not merely bill status.
- Financial calculations must correctly exclude cancelled, voided, deleted and draft records where applicable.
- Free-plan quotation limit is 3 per month, enforced by the backend/database: counted on the first non-draft save by a DB trigger; drafts are not metered.

Never assume a financial formula. Trace its implementation and business rule before changing it.

---

## 6. Efficiency, Models and Agents

The goal is to complete tasks accurately with the least necessary investigation and output. The detailed workflow is in the `development-efficiency` skill; do not restate it here.

### Working Rules

1. Understand the requested outcome and the existing implementation before changing it; identify the affected frontend, backend, database and test files.
2. Check `git status` before modifying files.
3. Trace only the affected execution path and its direct dependencies. Read one representative implementation for patterns. Avoid repository-wide scans, unrelated modules, repeated investigations and rereading unchanged files or documentation.
4. Reuse existing components, services, utilities and validation helpers. Do not introduce dependencies or abstractions without justification.
5. Keep diffs small, in scope and reviewable. Avoid unrelated refactoring; report unrelated issues separately instead of fixing them.
6. Do not repeat successful checks without a reason, print large successful logs or write lengthy reports.
7. Never invent behavior, database state or test results.
8. Stop when the requested task is complete.

### Model Selection

- Default to Sonnet for routine work: features, CRUD, UI changes, form validation, API integration, documentation, focused reviews, unit tests and straightforward bug fixes.
- Use Opus only when justified: complex architectural decisions, difficult concurrency problems, critical authentication and authorization reviews, complex financial correctness investigations, production bugs Sonnet cannot resolve, and high-impact cross-module design.

### Subagents

- Do not use subagents by default; use them only for genuinely broad, independently parallelizable work, or when explicitly requested.
- Give each agent a narrow scope and expected output. Avoid duplicate investigations and agents reading the whole repository; prefer direct investigation when it is cheaper and sufficient.

Efficiency never overrides the Critical Architecture and Security Rules, Business and Financial Rules, Testing Strategy or Database and Migration Safety sections.

---

## 7. Testing Strategy

Use risk-based testing. Do not automatically run the full suite after every small change.

| Change type | Recommended verification |
|---|---|
| Text and simple styling | Inspect changed component |
| Small UI behavior | Relevant component or unit tests |
| Frontend logic | Relevant tests and frontend typecheck |
| API changes | Relevant backend tests and server typecheck |
| Business rules | Focused tests covering affected rules and edge cases |
| Financial calculations | Focused tests covering correctness and exclusions |
| Authentication/authorization | Security and tenant-isolation tests |
| Database changes | Migration inspection and safe database verification |
| Cross-module changes | Relevant tests across affected modules |
| Release or major milestone | Full test suite and builds |

### Testing Rules

1. Identify affected behavior before choosing tests.
2. Run existing focused tests first.
3. Add tests for new business behavior and important regressions, and always when touching formulas, validation, conflicts, authorization, allocation, unit locking or pagination.
4. Avoid redundant tests.
5. Run typechecks when TypeScript changes could introduce type errors.
6. Run builds when imports, configuration or integration boundaries change.
7. Run the full suite at meaningful integration or release checkpoints.
8. If a test fails, investigate the actual failure rather than rerunning everything blindly.
9. Do not fix unrelated pre-existing failures unless requested.
10. Report what ran and what did not.
11. No fake data, placeholder content or mock implementations unless explicitly requested.
12. Do not claim something works until it has been verified; never report tests or checks that were not run.

### Never Compromise Critical Verification

Maintain appropriate verification for:

- Tenant isolation
- Authorization and ownership
- Financial calculations
- Receipt allocation
- Idempotency
- Concurrency
- Database constraints and migrations
- Authentication and token handling

Saving usage must never compromise security or data integrity.

---

## 8. Database and Migration Safety

- Never assume the configured Supabase project is development or staging.
- Check the target environment before database operations.
- If the environment is unclear, ask before applying changes.
- Never execute destructive SQL or rollback scripts without explicit approval. Never run `0000_DESTRUCTIVE_*` or any `*rollback*` file.
- Never run migrations against live data without explicit user approval. `npm run migrate` needs `DATABASE_URL` and `psql`.
- Check existing migrations, RPCs, triggers and constraints before assuming a change is needed.
- Never edit a migration that has already been applied.
- Create a new numbered migration for schema changes.
- Inspect migration SQL before execution.
- Preserve existing data and relationships.
- Verify database objects and data consistency after migrations.
- Do not claim application behavior is verified merely because a migration succeeded.
- Do not run migrations automatically as part of unrelated feature work.

Follow the `add-migration` skill when changing database schema.

---

## 9. Frontend and UI Guidelines

- Reuse existing UI components in `src/components/ui/`.
- Follow CSS variables and design tokens in `src/index.css`.
- Maintain the existing emerald-based visual theme.
- Follow existing responsive layout patterns.
- Preserve consistent spacing, typography and component behavior.
- Use existing loading, empty, error and toast patterns (`PageLoader`, `ErrorBoundary`, `ToastContext`); `/component-showcase` is dev-only.
- Use CSS variables such as `--radius-control`, `--radius-card` and `--q-*`; avoid one-off styles.
- Avoid introducing new UI libraries without justification.
- Do not redesign unrelated screens.
- Keep forms and tables practical for real construction-business workflows.

For substantial UI design work, use the `frontend-design` skill.

Verify the running UI when practical, especially for layout or interaction changes. Report when UI behavior was not manually verified.

---

## 10. Background Jobs and External Integrations

- There is currently no general-purpose email delivery service, background worker or queue.
- Do not assume scheduled jobs or asynchronous processing infrastructure exists.
- Verify actual integration behavior before modifying it.
- Razorpay is used for subscription payments.
- Never expose or log `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, tokens, passwords or Razorpay secrets, in frontend code or anywhere else.
- Treat credential-shaped values in `.env.example` files as untrusted placeholders.
- Verify webhook signatures on the backend against the raw request body.
- Razorpay checkout requires `SUBSCRIPTIONS_ENABLED=true`.
- Avoid introducing an external service unless required by the task.

---

## 11. Git and Change Management

- Do not discard existing user changes.
- Do not overwrite unrelated modifications.
- Never use destructive Git commands without explicit approval.
- Do not automatically commit or push unless requested.
- Keep changes focused and reviewable.
- Mention modified migrations and important business-rule changes.
- Do not include unrelated formatting changes.

---

## 12. Completion Report

Keep completion reports concise.

### Completed
- Brief summary of implemented changes.

### Files Changed
- Important files only.

### Verification
- Commands executed and actual results.
- Checks not run, where relevant.

### Database
- Whether migrations were created or applied.
- Target environment only when verified.

### Remaining Issues
- Genuine unresolved issues or risks only.

Do not include lengthy investigation narration or repeat implementation details unnecessarily.

---

## 13. Instruction Priority

Project-specific instructions in `CLAUDE.md`, `BUSINESS_RULES.md`, `ARCHITECTURE.md` and the relevant project skills take priority over third-party plugin suggestions.

Code minimization must never compromise security, authorization, tenant isolation, financial correctness, database integrity, validation, testing or maintainability. Do not add code comments, abstractions or refactors just to follow a plugin's style rules.
