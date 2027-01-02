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
| `company_settings` | Quotation/booking/invoice prefixes, validity, terms, tax defaults, bank details, authorized person/signature, enabled business models, and what PDFs print (tagline, city, state, footer, show bank details; migration 0059) |
| `company_users` | Company membership and `owner/admin/staff` role; active flag and unique `(company_id, user_id)` |
| `profiles` | Supabase-template leftover, not created by any numbered migration; it exists in `server/builderdocs_final_schema.sql` and in the live database. Columns `id` (PK, FK to `auth.users` ON DELETE CASCADE), `full_name`, `phone`, `created_at`, `updated_at`. It is the only table with an RLS policy ("Users manage own profile": `auth.uid() = id`). No code in `server/src`, `src` or `tests` reads or writes it, since the app uses its own `users`/`user_profiles`. Treat it as unused; do not build on it |

### Membership constraints

- `0006_owner_membership_backfill.sql` reconciles existing owners.
- `0007_company_users_unique_index.sql` establishes/validates unique membership behavior.
- `0038_performance_indexes.sql` adds/updates a standalone active-user membership index.
- Application logic currently interprets multiple active companies for a user as an error and uses one primary membership.

## 3. Master and contact tables

| Table | Purpose |
|---|---|
| `project_types` | Company-specific or global project categories. Canonical codes and names were normalized by migrations 0026/0028. Live review 2026-12-18: 21 global rows (`company_id` null). 13 are active; 12 of those have stage templates and `other` has none, so a project of type `other` is created without seeded stages. 8 are inactive legacy rows with no templates: `apartment_building`, `civil_only`, `DRAINAGE`, `extension`, `individual_house`, `INDUSTRIAL`, `interior`, `ROAD`. Three use upper-case codes unlike the snake_case canonical codes. They were left in place and not checked for references from existing projects or documents, so do not delete them without that check. |
| `expense_categories` | Expense category master data |
| `units_of_measure` | Units used by quotation/document lines and other workflows |
| `payment_methods` | Payment-method master data |
| `tax_rates` | Tax names/rates and effective periods |
| `customers` | Legacy/customer master, soft-deleted and linked to parties in migration 0008 |
| `suppliers` | Supplier master; also may be represented by shared parties |
| `investors` | Legacy investor master mirrored into shared parties by migration 0008 |
| `parties` | Shared customer/supplier/investor/person or business contact entity |

Party roles are booleans: `is_customer`, `is_supplier`, `is_investor`; a contact may hold several. Migration 0019 adds generic contact fields. Migration 0008 backfills customer/investor parties. Migration 0054 (written, not applied) adds partial unique indexes per company on live rows: `parties` email and GSTIN, and email and GSTIN of `customers` that are not linked to a contact. Name and mobile are deliberately not unique.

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
| `project_expenses` | Project, category, description/supplier/bill values/dates, status, visibility, soft void, company/supplier/party fields. `purchase_order_id` (0058) is the order a supplier bill is for. `gst_amount` and `gst_claim` (0062) are the GST inside the bill and if it is claimed back |
| `project_expense_payments` | Positive payment amount/date/method/reference/notes; void timestamp; company scope |
| `project_receipts` | Project may be null after migration 0035; company/customer and receipt number, amount/date/method, void |
| `project_investors` | Project/company user and party identity, investment percentage, view/approve flags, active flag |
| `project_investor_contributions` | Positive contribution amount/date/reference/notes linked through investor/project/company |
| `invoices` | Customer/project invoice details, status, supply type, tax/discount fields, allocation behavior. `payment_schedule_id` (0057) is the payment stage it asks for; one live invoice per stage |
| `invoice_items` | Invoice line item rows |
| `payment_allocations` | Links a receipt and invoice with an allocated amount |
| `payment_allocation_reversals` | Migration 0045. One row per removed allocation: company, original allocation id, receipt, invoice, amount, when it was applied, required reason, who removed it and when |

Migration 0045 adds `voided_by` (user) and `void_reason` to `project_receipts`, `project_expenses` and `project_expense_payments`, and `voided_at`, `voided_by`, `void_reason` to `project_investor_contributions`, which are now voided instead of deleted.

Financial company scope was backfilled by migration 0014 and extended by 0035. Project receipts now permit `project_id = null` for company-level receipts.

Expense status is `unpaid`, `partially_paid`, `paid`, or `void`. Expense type is `direct` or `supplier_bill`. The API refuses `partially_paid` for a direct expense (all or nothing); there is no database constraint for it yet, so a legacy row can still hold it and is treated as unpaid.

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
| `save_quotation` | Optimistically saves quotation, recalculates totals, replaces child rows, increments version, and transactionally triggers first full-quotation quota accounting. An outdated version is refused with SQLSTATE `P0412` (0061); never raise `40001` in a function called through the API, PostgREST repeats it without end |
| `confirm_booking_receipt_unit` | Locks the document, then the unit; validates and marks it booked. Since 0049 it requires a `BookingReceipt` linked to a project (a null project used to slip past the project check), checks that the booking-details row exists, and keeps a `Completed` status |
| `cancel_booking_receipt_unit` | Locks the document, the booking and the unit; marks the booking cancelled. Since 0049 the unit is released only if this booking was `Confirmed`/`Completed`, so cancelling or deleting a draft or an already-cancelled booking cannot free a unit another booking holds |
| `create_invoice_with_items` / `update_invoice_with_items` | 0050. Save an invoice and its items in one transaction (server-computed totals passed in). The update locks the invoice row, refuses anything but a Draft (SQLSTATE 55000), replaces the items only when given, and sets `updated_at`. EXECUTE is limited to `service_role` |
| `enforce_payment_allocation_scope`, `forbid_allocated_receipt_scope_change`, `forbid_allocated_invoice_scope_change` | 0050 trigger functions, see section 13 |
| `supplier_bill_expected_status`, `sync_supplier_bill_status`, `refresh_supplier_bill_status_from_payment` | 0050. Derive a supplier bill's status from its non-voided payments, see section 13 |
| `apply_receipt_allocation` | Locks receipt/invoice, validates states/balances, and inserts the minimum valid allocation. Since 0045 it also rejects a voided receipt, a receipt from another customer, and a receipt from another project (a company-level receipt may pay any project's invoice) |
| `remove_receipt_allocation` | 0045. Locks receipt then invoice, logs the allocation in `payment_allocation_reversals` with a required reason, deletes it, and returns the receipt remaining and invoice outstanding afterwards |

The original 0001 migration also adds trigger functions that validate project source quotations, progress-stage links, attachment links, master scope, customer scope, project scope, expense scope, payment-method scope, and document item units.

Migration 0044 replaces `validate_project_source_quotation()` and its trigger on `projects`: besides the same-company, Quotation and Accepted checks, it now also (on insert, or when the source or customer changes) requires the project customer to match the quotation customer and, under a per-chain advisory lock, rejects a second live project for any quotation in the same revision chain with SQLSTATE 23505. It also recreates `ux_projects_company_source_document` as a partial index (`deleted_at IS NULL`), so a soft-deleted project no longer holds its quotation. `UNIQUE (company_id, project_number)` is unchanged and still includes soft-deleted projects.

- `close_account(user)` and `purge_closed_company(company)` (0058): remove a person, and delete a company's data 30 days after its owner closed it (`companies.closed_at`). Service role only.

## 13. Triggers

The base migration adds `set_updated_at` triggers to identity, company, customer, master, document, project, financial, access, subscription, and other mutable tables.

Validation triggers from migration 0001 include:

- Project source quotation validation (same company, Accepted, customer match, one live project per revision chain; migration 0044).
- Progress update stage-link validation.
- Attachment link validation.
- Document/project/master/customer scope validation.
- Stage-template scope validation.
- Expense/payment-method scope validation.
- Receipt/expense payment scope validation.
- Document item unit scope validation.

Later migrations add triggers for parties, POs, material receipts, and project units.

Migration 0050 adds these finance guards. They sit next to, and do not replace, the balance triggers (`trg_enforce_payment_allocation_balance`, `trg_enforce_project_expense_bill_balance`, `trg_enforce_project_expense_payment_balance`, `trg_enforce_project_receipt_allocation_balance`, `trg_enforce_invoice_allocation_balance`), which run first because trigger names sort alphabetically:

| Trigger | On | Rule |
|---|---|---|
| `trg_payment_allocation_scope` | `payment_allocations` insert / update of receipt, invoice, company | The receipt must have a customer, the invoice's customer; a project receipt may only pay an invoice of the same project (company-level receipts and invoices may cross projects) |
| `trg_receipts_allocated_scope_frozen` | `project_receipts` update of customer, project, company | Refused while the receipt has allocations; locks the receipt row first |
| `trg_invoices_allocated_scope_frozen` | `invoices` update of customer, project, company | Same, for an invoice |
| `trg_sync_supplier_bill_status` | `project_expenses` insert / update of bill amount, status, voided_at, expense_type | For a non-void `supplier_bill`, the status is set to `unpaid` / `partially_paid` / `paid` from its non-voided payments, so a hand-written status is overwritten |
| `trg_refresh_supplier_bill_status` | `project_expense_payments` after insert, delete, update of amount / voided_at / project_expense_id | Re-derives the status of the affected bill(s) |

0050 also repairs any supplier bill whose stored status disagrees with its payments. The review of 2026-12-18 found one (`paid`, no payments).

A hard delete of a customer that has allocated receipts or invoices now fails, because the `SET NULL` it applies would change an allocated customer.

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
- `0054`: contact identity unique indexes (email, GSTIN) with a pre-flight duplicate check; changes no data.
- `0011`–`0014`: budget and company-scoped financial fields.
- `0015`–`0017`: project-with-stages, business models, joint development.
- `0018`–`0021`: units, parties, expense type, booking project links.
- `0022`–`0024`: quotation/PDF save support, rounding, email normalization.
- `0025`–`0027`: unit locking, atomic allocations, project/business definitions, invoice discounts.
- `0028`–`0031`: project-type canonicalization, stage statuses/templates/master sync.
- `0032`–`0035`: profile phone, booking receipt fields, unit resave, nullable project receipts.
- `0036`–`0038`: idempotency and performance indexes.
- `0045`: void reason/actor columns, voidable investor contributions, allocation removal with a reversal log, allocation customer/project match.
- `0046`: `document_sequences.document_type` also allows `Invoice` and `Receipt`; receipts are numbered from the `Receipt` series.
- `0047`: adds the `material_supply` project type and its stage templates.
- `0049`: `confirm_booking_receipt_unit` and `cancel_booking_receipt_unit` hardened (see section 12). Functions only, no data change.
- `0050`: allocation scope and frozen-scope triggers, supplier bill status derived from payments (with a repair of existing rows), and the atomic invoice save functions. Apply it before deploying the server that calls `create_invoice_with_items` / `update_invoice_with_items`.
- `0048`: revokes EXECUTE on `count_quotation_quota_on_full_save()` from PUBLIC, `anon` and `authenticated`, and pins `search_path = public, pg_temp` on 23 functions that had none. No behaviour change.

Rollback SQL is present for migrations 0022 and 0030. It must not be run casually on production data.

## 17. Known database uncertainties

- The live database may include objects or data corrections not represented in every migration file; no live schema introspection was performed.
- `server/builderdocs_final_schema.sql` is a snapshot and includes Supabase-managed auth/storage objects not owned by this application migration set.
- The repository has a runner (`npm run migrate`) but the live database has no `public.schema_migrations` ledger (checked 2026-12-18), so it was loaded by other means and must be baselined before the runner is used. See `docs/technical-debt.md`.
- RLS policy completeness cannot be inferred only from enabled-RLS flags; live policies should be verified in the Supabase console before trusting direct database access.
- Duplicate migration numbering (`0022`, `0023`, `0026`, `0036`) requires reviewing chronological deployment order from the environment rather than assuming filenames alone.

### Migration 0051 (expense payment integrity, not yet applied)

| Object | Purpose |
|---|---|
| `expense_audit_log` | Append-only history of expense and payment edits and cancellations: `company_id`, `entity_type` (`project_expense`, `project_expense_payment`, `company_expense`), `entity_id`, `action` (`create`, `update`, `void`), `reason` (required for `void`), `before_data`, `after_data`, `actor_id`, `created_at`. RLS enabled, no policies (service role only). |
| `trg_expense_audit_log_immutable` | Blocks UPDATE and DELETE of audit rows (only clearing `actor_id` when a user is deleted is allowed) |
| `trg_expense_payment_voided_immutable` | `project_expense_payments` before update: a voided payment cannot change (clearing `voided_by` when a user is deleted is allowed) |
| `apply_expense_change(company, actor, entity, action, entity_id, values, reason)` | The only write path the API uses for project expenses and supplier payments: create / update / void, supplier-bill status recompute and audit row in one transaction. Column allow-lists; `company_id` always from the caller; P0002 not found, 22023 bad input, P0001 rule violation. Execute granted to `service_role` only. |
| `enforce_project_expense_payment_balance`, `enforce_project_expense_bill_balance` and their two triggers | Exist in the schema dump but in no earlier migration; 0051 creates them only if missing |

### Migration 0052 (company expenses, not yet applied)

| Object | Purpose |
|---|---|
| `expense_categories.applies_to` | `project` (default for every existing row), `company` or `both`; check constraint `expense_categories_applies_to_check`. Six global company categories are added: rent, salaries, utilities, internet, marketing, administration. |
| `company_expenses` | Company overhead not tied to a project: `company_id`, `category_id`, `category`, `description`, `vendor_name`, `reference_number`, `amount` (> 0), `expense_date`, `status` (`unpaid`, `paid`, `void`), `paid_date` and `payment_method` (required when paid), `payment_method_id`, `notes`, `created_by`, void fields. RLS enabled, no policies (service role only). |
| `trg_company_expenses_scope` | Category must be global or the company's and `company`/`both`; payment method must be global or the company's |
| `trg_company_expenses_voided_immutable` | A cancelled company expense cannot change (clearing a user reference on user deletion is allowed) |
| `apply_company_expense_change(company, actor, action, id, values, reason)` | Create / update / void plus the `expense_audit_log` row in one transaction. Reason required to cancel and to edit a paid expense. Execute granted to `service_role` only. |

### Migration 0053 (Rent category for company expenses)

Sets the global `rent` category to `applies_to = 'both'` when an earlier seed had left it as `project`, so Rent appears in the Company Expenses category list and still appears in project expense pickers. No expense rows are changed.

## Extra work (0060)

- `project_extra_works`: `company_id`, `project_id`, `title`, `description`, `amount` (with tax), `status` (`sent`, `approved`, `rejected`, `withdrawn`), `decided_at`, `decided_by`, `decided_by_name`, `decided_by_customer`, `decision_note`. Trigger `trg_protect_extra_work` refuses changes to the work, the price and a given answer.
- `answer_extra_work(company, id, status, user, name, by_customer, note)`: saves the answer once and adds approved work to `projects.contract_amount`.
- `invoices.extra_work_id`: the extra work an invoice asks for; one live invoice each. `create_invoice_with_items` saves it.
