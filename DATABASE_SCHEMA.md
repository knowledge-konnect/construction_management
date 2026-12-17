# Builder Docs — Database Schema

The SQL migrations in `server/migrations/` are the primary implementation history. `server/builderdocs_final_schema.sql` is a later PostgreSQL dump snapshot and is useful for cross-checking deployed objects, but it should not replace migration-order analysis.

## 1. Database model

The application stores application identity, tenant/company, project, document, finance, inventory, access, and subscription data in the Supabase PostgreSQL `public` schema.

```mermaid
flowchart TD
  Users[users] --> Profiles[user_profiles]
  Users --> Membership[company_users]
  Companies[companies] --> Membership
  Companies --> Settings[company_settings]
  Companies --> Customers[customers]
  Companies --> Projects[projects]
  Projects --> Stages[project_stages]
  Projects --> Progress[project_progress_updates]
  Projects --> Expenses[project_expenses]
  Expenses --> ExpensePayments[project_expense_payments]
  Projects --> Receipts[project_receipts]
  Projects --> Units[project_units]
  Documents[documents] --> BookingDetails[booking_receipt_details]
  Units --> BookingDetails
  Projects --> Investors[project_investors]
  Investors --> Contributions[project_investor_contributions]
  Companies --> Parties[parties]
  Projects --> POs[purchase_orders]
  POs --> POLines[purchase_order_lines]
  POs --> MR[material_receipts]
  MR --> MRLines[material_receipt_lines]
```

## 2. Core identity and tenant tables

| Table | Verified purpose / important fields |
|---|---|
| `users` | Application accounts: normalized email, bcrypt password hash, role, active flag, forced password-change flag, last login |
| `user_profiles` | Full name, phone (migration 0032), company name, avatar, metadata |
| `refresh_tokens` | Hashed refresh token, expiry, revocation, user agent/IP |
| `password_resets` | Hashed reset token, expiry and usage timestamp |
| `companies` | Tenant record: owner, name, contact/location, GST/PAN, branding |
| `company_settings` | Quotation/booking/invoice prefixes, validity, terms, tax defaults, bank details, authorized person/signature, enabled business models |
| `company_users` | Company membership and `owner/admin/staff` role; active flag and unique `(company_id, user_id)` |

### Membership constraints

- `0006_owner_membership_backfill.sql` reconciles existing owners.
- `0007_company_users_unique_index.sql` establishes/validates unique membership behavior.
- `0038_performance_indexes.sql` adds/updates a standalone active-user membership index.
- Application logic currently interprets multiple active companies for a user as an error and uses one primary membership.

## 3. Master and contact tables

| Table | Purpose |
|---|---|
| `project_types` | Company-specific or global project categories. Canonical codes and names were normalized by migrations 0026/0028. |
| `expense_categories` | Expense category master data |
| `units_of_measure` | Units used by quotation/document lines and other workflows |
| `payment_methods` | Payment-method master data |
| `tax_rates` | Tax names/rates and effective periods |
| `customers` | Legacy/customer master, soft-deleted and linked to parties in migration 0008 |
| `suppliers` | Supplier master; also may be represented by shared parties |
| `investors` | Legacy investor master mirrored into shared parties by migration 0008 |
| `parties` | Shared customer/supplier/investor/person or business contact entity |

Party roles are booleans: `is_customer`, `is_supplier`, `is_investor`. Migration 0019 adds generic contact fields. Migration 0008 backfills customer/investor parties.

## 4. Documents and quotations

| Table | Purpose |
|---|---|
| `document_sequences` | Per-company document numbering state for quotation/booking document types |
| `documents` | Quotations and booking receipts, financial totals, snapshots, versioning, project/customer/party links, soft deletion; quotation quota-count marker |
| `document_sections` | Quotation BOQ sections |
| `document_items` | BOQ/document line items, with unit scope validation |
| `document_specifications` | Document specifications |
| `document_inclusions` | Ordered inclusions |
| `document_exclusions` | Ordered exclusions |
| `payment_schedules` | Payment-stage name/percentage/amount/due date/status/notes |
| `document_terms` | Ordered quotation/booking terms |
| `booking_receipt_details` | Unit and booking details, agreement value, paid/balance fields, payment mode/due date |

Important migration changes:

- 0021 links booking receipts/documents to projects.
- 0022 adds PDF/save support, document versioning, discounts, row type, and display order.
- 0023 rounds and validates payment schedule totals.
- 0025 adds project unit locking and booking status/prior unit status.
- 0033 adds agreement value, balance due, payment mode, and due date.
- 0037 adds an advisory lock to serialize first saves of a quotation.
- 0040 adds `documents.quota_counted_at` and an atomic trigger that consumes a free-plan slot only on the first successful non-draft quotation save; saving/editing drafts remains unmetered.

`documents.version` starts at 1 and increments on updates. Save conflicts are returned by the SQL function when `p_expected_version` differs.

## 5. Project execution tables

| Table | Purpose / important constraints |
|---|---|
| `projects` | Tenant, customer/source quotation, project type snapshot, number/name/site/financial dates/status, soft-delete fields |
| `project_stages` | Ordered project stages, planned/actual dates, completion percentage, status |
| `project_progress_updates` | Progress title/description/percentage/date, linked stage, draft/published visibility |
| `project_attachments` | Storage path and metadata, optional progress/expense link, publication and soft delete |
| `project_client_access` | Email/user invitation and accepted/revoked/pending status |
| `project_units` | Property-development/unit inventory: flat number, floor/tower/share type/status |

Projects add business-model fields:

- `business_model`: contract/property/civil/material.
- `projected_sales_value`, `land_cost`, `budget_amount`.
- `development_arrangement`: `self` or `joint_development`.
- Joint-development fields: `total_project_flats`, landowner party, JDA fields, builder/landowner share units.

`project_stages.status` was extended to include `skipped` by migration 0029.

## 6. Financial tables

| Table | Purpose / important constraints |
|---|---|
| `project_expenses` | Project, category, description/supplier/bill values/dates, status, visibility, soft void, company/supplier/party fields |
| `project_expense_payments` | Positive payment amount/date/method/reference/notes; void timestamp; company scope |
| `project_receipts` | Project may be null after migration 0035; company/customer and receipt number, amount/date/method, void |
| `project_investors` | Project/company user and party identity, investment percentage, view/approve flags, active flag |
| `project_investor_contributions` | Positive contribution amount/date/reference/notes linked through investor/project/company |
| `invoices` | Customer/project invoice details, status, supply type, tax/discount fields, allocation behavior |
| `invoice_items` | Invoice line item rows |
| `payment_allocations` | Links a receipt and invoice with an allocated amount |

Financial company scope was backfilled by migration 0014 and extended by 0035. Project receipts now permit `project_id = null` for company-level receipts.

Expense status is `unpaid`, `partially_paid`, `paid`, or `void`. Expense type is `direct` or `supplier_bill`.

## 7. Purchase and material tables

| Table | Purpose |
|---|---|
| `purchase_orders` | Company/project/supplier party, PO number/date, delivery date/status, subtotal/tax/total |
| `purchase_order_lines` | Description, quantity, unit, rate, line amount |
| `material_receipts` | Company/project/PO/supplier, receipt number/date/status/reference |
| `material_receipt_lines` | Ordered, previously received, received, accepted, rejected, remaining quantities |

PO status is `draft`, `approved`, `cancelled`, or `closed`. Material receipt status is `draft`, `accepted`, or `rejected`.

## 8. Subscription and idempotency tables

| Table | Purpose |
|---|---|
| `company_subscriptions` | Company plan/status/period/usage-related fields |
| `company_quotation_usage` | Monthly quotation usage counts |
| `subscription_payments` | Razorpay order/payment status and payment amount/cycle |
| `idempotency_keys` | Request scope/key, method/path/request hash, response snapshot and completion status |

Idempotency migration 0036 enables RLS and grants only `service_role` access.

## 9. Primary and foreign-key relationships

Key relationships:

- `company_settings.company_id` → `companies.id`.
- `company_users(company_id, user_id)` → company and user.
- `projects.company_id` → `companies.id`; optional customer/source quotation/project type links.
- `project_stages.project_id` → `projects.id`.
- `project_progress_updates.project_id` / optional `stage_id` → project/stage.
- `project_expenses.project_id` → project; payments reference expense; expense company scope is separate.
- `project_receipts.project_id` may be null and references company/customer columns.
- `project_units(company_id, project_id)` → composite project key.
- `booking_receipt_details.project_unit_id` → `project_units.id`.
- `project_investors(project_id, company_id)` → project composite identity.
- `project_investor_contributions` references investor, project, and company as a composite key.
- `purchase_order_lines.purchase_order_id` → PO; material receipt lines reference PO lines.
- `payment_allocations.receipt_id` → project receipt and `invoice_id` → invoice.

Composite and scope constraints are used heavily to prevent a project/receipt/investor from mixing company IDs.

## 10. Constraints and validation

Verified examples:

- Status and role checks on users, companies, projects, stages, expenses, receipts, units, POs, and invoices.
- Monetary fields use `numeric(18,2)` and non-negative or positive checks.
- Project and unit sequence numbers must be positive.
- Tax percentages must remain between 0 and 100.
- Project status and business model are constrained by enum-like CHECK constraints.
- Property self/joint-development fields are validated by RPC logic and database constraints.
- Project unit share/status combinations are constrained by migration 0018.
- Unique project numbers, document numbers, PO numbers, receipt numbers, and company membership combinations are enforced.

## 11. Indexes

Base schema indexes include company/update, project/status, expense/receipt date, stage sequence, progress date, and investor contribution date indexes.

Later migrations add:

- Active company-user lookup by user ID.
- Lowercase email indexes for investor and client access resolution.
- Project-investor and client project indexes.
- Company+date indexes for expense and receipt reports.
- Investor-contribution company/date index.
- Receipt pagination/company/date/index support.
- Idempotency updated-at index.
- Purchase/material line and PO indexes.
- Project unit flat/share/status indexes.

For high-volume deployments, migration comments recommend `CREATE INDEX CONCURRENTLY` where plain index creation could hold write locks.

## 12. Database functions and stored procedures

| Function | Purpose |
|---|---|
| `set_updated_at()` | Sets `updated_at = now()` for update triggers |
| `current_app_user_id()` | Reads Supabase JWT `sub` claim if present |
| `create_project_with_stages` / `create_project_with_stages_with_business_model` | Transactionally creates a project and seed stages with business-model and arrangement validation |
| `allocate_document_number` | Allocates quotation/booking document numbers per company |
| `save_quotation` | Optimistically saves quotation, recalculates totals, replaces child rows, increments version, and transactionally triggers first full-quotation quota accounting |
| `confirm_booking_receipt_unit` | Locks/validates a unit and marks it booked |
| `cancel_booking_receipt_unit` | Cancels a booking and restores prior unit status |
| `apply_receipt_allocation` | Locks receipt/invoice, validates states/balances, and inserts the minimum valid allocation |

The original 0001 migration also adds trigger functions that validate project source quotations, progress-stage links, attachment links, master scope, customer scope, project scope, expense scope, payment-method scope, and document item units.

## 13. Triggers

The base migration adds `set_updated_at` triggers to identity, company, customer, master, document, project, financial, access, subscription, and other mutable tables.

Validation triggers from migration 0001 include:

- Project source quotation validation.
- Progress update stage-link validation.
- Attachment link validation.
- Document/project/master/customer scope validation.
- Stage-template scope validation.
- Expense/payment-method scope validation.
- Receipt/expense payment scope validation.
- Document item unit scope validation.

Later migrations add triggers for parties, POs, material receipts, and project units.

## 14. Row Level Security and access

No broad public-table RLS policy set is implemented in the numbered migrations. Migration 0001 revokes public table access from `anon` and `authenticated` and grants tables to `service_role`; migration 0036 follows the same pattern for idempotency rows.

The final schema dump shows RLS enabled for many public tables, but only a repository-visible policy for `public.profiles` is present; the application does not use Supabase Auth RLS as its authorization system.

**Verified security model:** Fastify route authorization + Supabase service-role queries. RLS alone must not be considered sufficient for tenant isolation in this repository.

## 15. Important data access patterns

- Membership resolution: `company_users` lookup by user and active status.
- Tenant list: filter by `company_id`.
- Owned resource: load resource, verify owning `company_id`, then enforce role.
- External access: resolve investor/client rows by user ID or lowercased email and project ID.
- Dashboard: load a shared company financial source once, then derive project/invoice/expense/receipt/investor totals.
- Expense outstanding: bill amount minus sum of non-void payment records.
- Invoice outstanding: grand total minus receipt allocation sum.
- Pagination: optional query page/limit, Supabase range, `X-Total-Count` response header.
- Soft delete/void: use `is_deleted` or `voided_at`/`deleted_at` depending on entity.

## 16. Migration history

Migration sequence highlights:

- `0000`: destructive reset; development/test only.
- `0001`: initial application schema.
- `0005`–`0007`: membership integrity and uniqueness.
- `0008`–`0010`: shared parties and party/FK migration.
- `0011`–`0014`: budget and company-scoped financial fields.
- `0015`–`0017`: project-with-stages, business models, joint development.
- `0018`–`0021`: units, parties, expense type, booking project links.
- `0022`–`0024`: quotation/PDF save support, rounding, email normalization.
- `0025`–`0027`: unit locking, atomic allocations, project/business definitions, invoice discounts.
- `0028`–`0031`: project-type canonicalization, stage statuses/templates/master sync.
- `0032`–`0035`: profile phone, booking receipt fields, unit resave, nullable project receipts.
- `0036`–`0038`: idempotency and performance indexes.

Rollback SQL is present for migrations 0022 and 0030. It must not be run casually on production data.

## 17. Known database uncertainties

- The live database may include objects or data corrections not represented in every migration file; no live schema introspection was performed.
- `server/builderdocs_final_schema.sql` is a snapshot and includes Supabase-managed auth/storage objects not owned by this application migration set.
- The repository does not contain a migration runner or applied-migration ledger.
- RLS policy completeness cannot be inferred only from enabled-RLS flags; live policies should be verified in the Supabase console before trusting direct database access.
- Duplicate migration numbering (`0022`, `0023`, `0026`, `0036`) requires reviewing chronological deployment order from the environment rather than assuming filenames alone.
