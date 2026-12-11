# Builder Docs — Project Context

> Primary repository context document. Source-of-truth priority: existing TypeScript implementation, SQL migrations, and tests. This document summarizes verified behavior and explicitly labels areas that are incomplete or not verifiable.

## 1. Product overview

Builder Docs is a company-oriented construction management web application. It helps small builders, contractors, developers, and material suppliers manage:

- Projects and project-specific execution stages.
- Quotations and booking/flat receipts.
- Invoices and customer receipts.
- Project and company-level income and expenses.
- Supplier payments and purchase/material workflows.
- Progress updates, site documents, investors, clients, and access.
- Company-wide dashboards and operational reports.

Builder Docs is **not intended to become a complete ERP**. The implementation should remain focused on practical project visibility, simple finance recording, execution tracking, and clear reports.

## 2. Intended users and use cases

- **Owner/admin**: company setup, financial visibility, team and access management, projects, reports, subscriptions, and configuration.
- **Staff**: day-to-day project, quotation, finance, expense, and document entry, subject to route-role checks.
- **Client**: project-scoped external dashboard; only accepted client access is returned for that role.
- **Investor**: project-scoped external dashboard; financial data and client receipts are controlled by project investor flags.

Typical workflows include creating a quotation, converting it into a project, tracking stages and site updates, recording supplier bills and payments, issuing invoices, allocating receipts, and reviewing project/company financial health.

## 3. Core modules

| Area | Implemented functionality |
|---|---|
| Authentication | Signup, login, JWT access + refresh tokens, logout, profile, password reset/change, forced password change |
| Company | Company setup, settings, enabled business models, team memberships, role-based management |
| Projects | Project CRUD, project number generation, project types, business models, stages, progress, attachments, client access, investors |
| Execution | Stage CRUD, progress updates, publication/draft visibility, project units |
| Inventory/supply | Purchase orders, material receipts, accepted/rejected quantities, project units for property development |
| Quotations | BOQ, specifications, inclusions/exclusions, payment schedules, discounts, taxes, autosave, optimistic versioning, PDF output |
| Booking receipts | Booking receipt documents linked to a project/unit, unit confirmation/cancellation, agreement financial fields |
| Invoices | Invoice creation/update/issue/cancel/delete, discounts, GST tax treatment, invoice allocation |
| Receipts | Customer/company receipts, void/delete behavior, receipt-to-invoice allocations |
| Expenses | Direct/supplier bills, payment history, outstanding calculation, void behavior |
| Contacts | Customers, suppliers, general parties, party-role support, investors |
| Reports | Project, expense, collection, supplier outstanding, investor, monthly/yearly, defaulter, company-summary, project-financial reports |
| Dashboard | Consolidated project and financial KPIs, project progress, supplier due items, booking receipts, monthly trend, CSV/export UI |
| Subscription | Summary, Razorpay checkout/verification/webhook, cancellation; paid checkout is disabled unless `SUBSCRIPTIONS_ENABLED=true` |

Primary frontend entry: `src/App.tsx`. Backend entry: `server/src/index.ts`.

## 4. Technology stack

- Frontend: React 18, TypeScript, Vite, React Router, Tailwind CSS, Lucide React.
- PDF: `jspdf` and `jspdf-autotable`.
- Backend: Fastify 5, TypeScript (NodeNext), Supabase JavaScript client.
- Database: PostgreSQL hosted by Supabase.
- Authentication: application-managed bcrypt password hashes, signed JWT access tokens, hashed refresh/password-reset tokens.
- Deployment: Vite frontend with Vercel routing, separately runnable Fastify backend. `vercel.json` rewrites all non-filesystem paths to `index.html`.
- Testing: Node `node:test` via `tsx`; TypeScript build/typecheck scripts.

## 5. High-level architecture

```mermaid
flowchart LR
  Browser[React SPA] -->|REST /api| Fastify[Fastify API]
  Browser -->|VITE_API_URL| Fastify
  Fastify -->|service-role Supabase client| Postgres[(Supabase PostgreSQL)]
  Fastify -->|application authz| Membership[Company memberships]
  Fastify -->|JWT + refresh| Auth[(Users and token tables)]
  Fastify -->|RPC / SQL| Schema[Public schema]
  Subscription[Razorpay] -->|signed webhook| Fastify
```

The frontend uses context providers for authentication, company state, and toast notifications. API services provide thin request/response mapping and user-facing error handling. The backend uses route modules plus domain helpers and the service-role Supabase client.

## 6. Important business concepts

### Company and membership

A company is the primary tenant boundary. Normal company users belong through `company_users`. The application currently expects a one-active-company model: `getPrimaryMembership()` rejects multiple active memberships. Company roles are `owner`, `admin`, and `staff`.

### Business models

Verified models:

- `contract_construction`
- `property_development`
- `civil_works_contract`
- `material_supply`

Companies have an `enabled_business_models` list. Project creation verifies that the selected model is enabled. Property development additionally distinguishes `self` and `joint_development` arrangements.

### Project lifecycle

Projects have `planned`, `in_progress`, `on_hold`, `completed`, and `cancelled` status. Stage templates are seeded by project type and business model. Project stages may be `pending`, `in_progress`, `completed`, `on_hold`, or `skipped`.

Project detail UI organizes information into Overview, Progress, Budget, Inventory, Documents, and People. Inventory is primarily relevant to property-development and material-supply workflows.

### Financial management

The system treats project expenses, project receipts, invoices, receipt allocations, investor contributions, purchase orders, and material receipts as separate verified financial concepts. Supplier payment amounts are derived from `project_expense_payments`, excluding voided payments; they are not inferred solely from bill status.

The dashboard and report code also keep investor contributions distinct from customer receipts and company-only/company-level receipts.

## 7. Current implementation status

Implemented and usable in source:

- Authentication and company setup.
- Company/team/role controls.
- Core CRUD pages for projects, contacts, quotations, invoices, receipts, expenses, and reports.
- Project execution stages, progress updates, attachments, and access controls.
- Business-model-specific project forms and stage templates.
- Purchase orders and material receipts.
- Unit inventory and booking-unit locking.
- Razorpay integration behind configuration flags.

## 8. Known limitations and risks

- No database migration runner is included in the application scripts; SQL migrations must be applied/reconciled operationally.
- Several migrations include destructive/reset or rollback scripts. Never run these against live data.
- The `server/.env.example` contains credential-shaped values. Treat repository/example secrets as untrusted and rotate them if ever used in deployment.
- Public-table RLS policies are not comprehensively implemented in migrations; the backend service-role client relies heavily on application authorization. Direct clients must not be given service-role access.
- Public schema has a SQL dump artifact, `server/builderdocs_final_schema.sql`, but migrations remain the more actionable implementation history.
- External email delivery is not implemented; password-reset API may expose a dev token only when explicitly enabled.
- Paid subscriptions are launch-gated by `SUBSCRIPTIONS_ENABLED=true`; without it, checkout is disabled.
- No dedicated worker, queue, or audit-event infrastructure is visible in the repository.
- Monitoring is limited to Fastify logging and route timing logs; there is no repository-visible APM setup.

## 9. Documentation map

- Architecture and request flow: [ARCHITECTURE.md](ARCHITECTURE.md)
- Database implementation: [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)
- Existing business behavior: [BUSINESS_RULES.md](BUSINESS_RULES.md)
- Coding and implementation conventions: [DEVELOPMENT_GUIDELINES.md](DEVELOPMENT_GUIDELINES.md)
- Repository Copilot instructions: [.github/copilot-instructions.md](.github/copilot-instructions.md)
