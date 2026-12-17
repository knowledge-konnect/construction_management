# Builder Docs — Business Rules

Read [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) first. Database details belong in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). This document records behavior found in source and migrations, without proposing new rules.

## 1. Company and membership

- Company creation requires an authenticated user with no existing company membership.
- The company creator becomes `owner` and is linked through `company_users`.
- Company roles are `owner`, `admin`, and `staff`.
- `owner`/`admin` manage company settings and sensitive records; `staff` has operational read/write permissions where routes allow `QUOTATION_ROLES`.
- External `client` and `investor` auth roles are not company members.
- The backend treats multiple active company memberships as unsupported and resolves a single primary membership.

## 2. Business models

The supported project business models are:

- `contract_construction`
- `property_development`
- `civil_works_contract`
- `material_supply`

Company settings store `enabled_business_models`. Project creation is rejected if the selected model is not enabled. Existing project types and stage templates are associated with a business model.

### Property development arrangements

Verified by migrations and source:

- `self`: no landowner/JDA/share fields; no JDA or landowner data.
- `joint_development`: landowner party is required; total project flats and both share counts are required; builder share + landowner share must equal total flats.
- A property-development project requires an explicit arrangement.
- Development-arrangement/JDA fields are not allowed for non-property-development models.

## 3. Project types and stage templates

- Project types are global or company-specific master rows.
- Global project type codes are canonicalized by migrations 0026/0028, preserving existing IDs and remapping historical projects/documents where possible.
- Project creation with stage drafts uses the supplied drafts.
- Otherwise, stages are seeded from active project stage templates matching project type and business model.
- Template resolution prefers company-specific rows when available and otherwise global rows.
- Template stages are ordered by sequence number and name when seeded.
- Stage status supports `pending`, `in_progress`, `completed`, `on_hold`, and `skipped`.

Project statuses are `planned`, `in_progress`, `on_hold`, `completed`, and `cancelled`.

## 4. Project creation and lifecycle

- Project number is generated per company and must be unique within that company.
- Project creation remains manual; an optional accepted quotation can be selected as its source during project setup, with project details editable before saving.
- A source quotation must belong to the same company and customer, remain accepted, and may be linked to only one project. The project stores the reference in `source_document_id`; linking does not modify the quotation.
- Project data includes customer, type snapshot/type ID, name, address, description, contract amount, optional budget, dates, status, and business-model fields.
- Project creation is transactional when the database RPC is used: project plus initial stages are created together.
- Soft delete is used in source patterns where `is_deleted`/`deleted_at` is present.
- Project detail UI uses Overview, Progress, Budget, Inventory, Documents, and People tabs.
- Inventory UI is visible for property-development and material-supply contexts according to existing frontend logic.

## 5. Stages and site updates

- Stages belong to one project and have unique `(project_id, sequence_number)` ordering.
- Stage updates can change name, sequence, planned/actual dates, completion percentage, and status.
- Progress updates belong to a project and may link to a stage.
- Progress percentage, if present, must be between 0 and 100.
- Progress visibility is `draft` or `published`.
- External/project-scoped access is project-based; route fallback checks authorized project IDs.
- Project attachments may link to progress updates or expenses and have `internal`/`published` visibility.

## 6. Project units and booking receipts

### Project units

- Units belong to a company and project and store flat number, floor, tower/block, share type, and status.
- Share type is `builder` or `landowner`.
- Status is `available`, `allocated`, or `booked`, with migration constraints limiting landowner units to `allocated` or `booked`.
- Flat numbers are unique case-insensitively within a project.
- Unit deletion is blocked if the unit is linked to an active booking.
- Unit counts cannot exceed applicable project-level totals in application validation.

### Booking receipts

- Booking receipt document data is linked to a project and optionally to a project unit.
- Unit confirmation validates company, project, availability, and active booking exclusivity.
- An active unit may have only one active confirmed/completed booking through the partial unique index.
- Confirmation sets the unit status to `booked` and stores prior status.
- Cancellation restores prior unit status when appropriate and marks the booking cancelled.
- Booking status is `Draft`, `Confirmed`, `Cancelled`, or `Completed`.
- Agreement value, balance due, payment mode, and due date are supported financial fields.

## 7. Expenses and supplier payments

- Project expenses belong to a project and company.
- Expense type is `direct` or `supplier_bill`.
- Expense status is `unpaid`, `partially_paid`, `paid`, or `void`.
- Expense visibility is `internal` or `published`.
- Supplier bills may include supplier/party, bill number, bill date, and due date.
- A payment belongs to an expense and must be positive.
- Payment method, reference, date, notes, and void status are supported.
- Outstanding amount is bill amount minus non-voided payment amounts.
- Voided payments and voided expenses must not contribute to paid/outstanding totals.
- Expense status is recomputed from payments as unpaid/partially paid/paid, while a void action changes the expense to void.

## 8. Receipts and invoice allocation

- General receipts belong to a company and may optionally belong to a project.
- Receipt amount must be positive and is valid only in one company scope.
- Receipt payment methods include `cash`, `upi`, `bank_transfer`, `cheque`, and `other`.
- Receipts can be voided/deleted according to route/domain behavior.
- Allocation is against issued invoices only; cancelled invoices cannot receive allocations.
- Atomic SQL allocation locks the receipt and invoice, calculates remaining balances, and allocates the minimum of requested amount, remaining receipt, and invoice outstanding.
- Allocations do not reduce a receipt below zero or overpay an invoice.

## 9. Invoices

- Invoices require a customer, project scope as applicable, invoice date, supply type, and valid line items.
- Invoice status includes draft/issued/cancelled behavior in source; routes expose create, update, issue, cancel, and delete.
- Fixed and percentage discounts are supported.
- Percentage discount is 0–100; fixed discount cannot exceed taxable subtotal according to validation.
- Tax treatments distinguish taxable, exempt, and other/non-GST handling.
- For inter-state supply, GST tax is represented as IGST; for intra-state supply, tax is split between CGST and SGST.
- Tax-inclusive and tax-exclusive line totals must remain internally consistent.
- Issued invoices are the only invoices eligible for receipt allocations.

The exact status string set should be confirmed in `server/src/invoices.ts` before changing invoice lifecycle logic.

## 10. Purchase orders and material receipts

- Purchase orders belong to a company/project and reference a supplier party.
- PO number is unique within a company.
- PO statuses: `draft`, `approved`, `cancelled`, `closed`.
- PO line quantity/rate/line amount are non-negative; total is subtotal plus tax.
- Material receipts belong to a PO and supplier party and belong to the same company/project scope.
- Material receipt status: `draft`, `accepted`, `rejected`.
- Lines track ordered, previously received, received, accepted, rejected, and remaining quantity.
- Business validation must prevent cross-project, cross-company, or mismatched PO line references.

## 11. Investors and external access

- Project investors belong to a project and company and may link to a user and/or email.
- Investor email or user identity is used to resolve external portal access.
- `can_view_financials` controls investor financial visibility.
- `can_view_client_receipts` controls visibility of booking/client receipt information.
- Investor contributions are positive and belong to a project investor/project/company.
- Company-level investor contribution endpoints are restricted to owner/admin.

### Client access

- Client access is project-specific and email-based, optionally linked to a user.
- Invitation status must be `accepted` for client-project access.
- Pending/revoked/expired invitations do not authorize the client dashboard.

## 12. Quotations

- Quotations use document number allocation and document status fields.
- Status values are `DRAFT`, `GENERATED`, `SENT`, `ACCEPTED`, `REJECTED`, `EXPIRED` in frontend types, while database persistence may store corresponding quotation document statuses.
- Quotation saves calculate line subtotal, additional charges, discount, taxable amount, tax, and grand total.
- Discount type supports `None`, `Percentage`, and `Fixed Amount`.
- Percentage discount cannot exceed 100%; fixed discount cannot exceed subtotal/additional-charge base.
- Payment schedule percentages must not exceed 100% in aggregate.
- Incomplete quotations may be saved as `DRAFT`. Moving a quotation to a customer-facing status requires a valid quotation/valid-until date range, customer name and mobile, project name, and at least one complete BOQ item; invalid charges, discounts, tax, and payment stages are rejected.
- Customer mobile must be a 10-digit Indian number beginning with 6–9; email is optional but must be valid when supplied. PIN code is optional, but if supplied must contain exactly six digits.
- Draft saves and autosaves do not consume the free monthly quotation limit. A successful first save in any non-draft status consumes one slot; subsequent edits or moving the same quotation back to/from draft do not consume another slot. A rejected/failed save consumes no slot. Deleting a generated quotation does not restore its slot.
- A payment schedule totaling less than 100% is allowed, but the editor recommends completing it before PDF generation.
- Draft quotation saves may omit brand snapshots; generated/sent documents capture company brand data.
- `documents.version` enables optimistic concurrency. A stale save gets a conflict and must reload or explicitly keep edits.
- First-save concurrency is serialized with an application keyed lock and database advisory lock.
- The database counts a quotation quota slot on the first successful non-draft save; drafts and later saves of that same quotation do not consume additional slots.

## 13. Dashboard and report calculations

- Dashboard financial totals come from project, invoice, expense, receipt, allocation, and investor contribution data.
- Project and company receipt types remain distinct.
- Project detail finance may combine project receipts, invoice totals, expenses, and supplier payments.
- Supplier outstanding uses non-void `project_expense_payments` plus expense bill values.
- Report project follow-ups compare contract/project value with receipts.
- Remaining budget is budget minus expenses when a budget is present.
- Budget overrun is expense minus budget when expense exceeds budget.
- Collection gap is project contract value minus non-void receipt amounts.
- Monthly series aggregates billed, collected, expenses, and net cash flow by month.
- CSV export in Reports combines project, expense, and collection rows from current loaded/report-filtered data.

## 14. Data validation and edge cases

- Emails are normalized to lowercase in authentication and some duplicate checks.
- Mobile/GSTIN validation exists in `server/src/validation.ts`; fields that require exact formats should continue to use that module.
- Cross-company IDs are rejected rather than trusted from request payloads.
- Missing company membership blocks company and project workflows.
- Void, delete, and soft-delete states must be excluded consistently from financial totals.
- Null optional project/customer/party IDs are normalized safely.
- Numeric values must be finite and conform to schema precision where persisted.
- Duplicate/conflict database codes such as `23505` should map to user-facing conflict responses where implemented.

## 15. Subscription behavior

- Subscription checkout is paid-plan launch-gated: it is disabled unless `SUBSCRIPTIONS_ENABLED=true`.
- Checkout, verification, cancellation, and webhook routes are owner/admin protected except the signed webhook.
- Razorpay orders and webhook payments use separate verification secrets.
- Quotation usage may be limited according to company subscription summary and reservation logic.
