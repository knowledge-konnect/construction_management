# Builder Docs — Business Rules

Read [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) first. Database details belong in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). This document records behavior found in source and migrations, without proposing new rules.

## 1. Company and membership

- Company creation requires an authenticated user with no existing company membership.
- The company creator becomes `owner` and is linked through `company_users`.
- Company roles are `owner`, `admin`, and `staff`.
- `owner`/`admin` manage company settings and sensitive records; `staff` works with projects, work stages, site updates, customers and suppliers (routes that allow `QUOTATION_ROLES`).
- `staff` never sees money. Quotations, invoices, receipts, flat bookings, their PDFs, customer statements, reports and creating or editing a project are owner/admin only, and the server removes the amounts (contract, budget, expected sales, land cost) from the projects it gives to staff.
- External `client` and `investor` auth roles are not company members.
- A customer or investor sees the work stages, the site updates and documents marked `published`, and their own money. The customer also downloads the PDFs of their issued invoices and their payments (`GET /api/external/{invoices|receipts}/:id/pdf`, the same list as on their page). Budgets, costs, drafts and the project notes are never sent.
- Only an owner or admin can publish a site update or a document. Staff updates and photos start as `draft`.
- Weekly update (`GET /api/projects/:id/weekly-update`): the server writes the message (stages finished in the last 7 days, work going on, next payment) and nothing is sent by the server. Photos chosen for it become `published`.
- Extra work (`project_extra_works`, migration 0060): an owner or admin sends work and its full price (with tax) for a project with one customer; not for apartment projects or closed ones. It cannot be edited after that, only taken back. The customer approves or rejects it on their page, or the builder writes down that the customer agreed (`decided_by_customer = false`). Name, time and note are kept and never change. `answer_extra_work` adds approved work to `projects.contract_amount` in the same transaction, once.
- Approved extra work joins the payment plan after the quotation stages, can be asked for at any time, and has one live invoice (`invoices.extra_work_id`).
- Project files are in the private bucket `project-documents` (PDF, JPG, PNG, DOCX, XLSX, 7 MB); `project_attachments.storage_path` holds the file's path, or a web link.
- The backend treats multiple active company memberships as unsupported and resolves a single primary membership.

## 2. Business models

The supported project business models are:

- `contract_construction`
- `property_development`
- `civil_works_contract`
- `material_supply`

Company setup asks for the company name, a phone or email, the city, the state and the kind of work (at least one business model, none chosen beforehand); every other company detail is optional there and in Settings. The first bank or UPI detail switches on printing payment details on PDFs, and the owner can switch it off. The Flat Bookings menu shows only when property development is enabled. Company settings store `enabled_business_models`. Project creation is rejected if the selected model is not enabled. Existing project types and stage templates are associated with a business model.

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

- Project number (`PRJ-nnn`) is generated per company from the highest number ever used, soft-deleted projects included, so a number is never reused. A collision between two simultaneous creates is retried with the next number.
- Project creation remains manual. An accepted quotation can be the source: use **Create project** on an accepted quotation (opens `/projects/new?quotationId=…`) or pick it on the form. Customer, project name, site address, project category and contract amount (the quotation grand total, tax included where the quotation charges tax) are prefilled and stay editable. Project notes are not taken from the quotation. The business type starts as construction contract (when the company has it enabled) and can be changed. Choosing a different quotation after editing the prefilled details asks for confirmation first.
- A project's customer cannot be changed or newly set once the project has invoices (not cancelled) or receipts (not voided) (409, enforced by the API). Those records keep their customer and are never updated automatically. Clearing the customer is allowed. Apartment (`property_development`) projects are exempt, because they sell flats to many buyers.
- A source quotation must belong to the same company, be accepted, and match the project's customer on create and on every update that changes the quotation or the customer. A quotation and all its revisions may be the source of only one live project; this is enforced by the API and, under a per-chain lock, by the database trigger (`validate_project_source_quotation`), so concurrent requests cannot both succeed. Soft-deleted projects do not hold a quotation. Linking never modifies the quotation, and the project stores only the reference in `source_document_id`; quotation figures, BOQ, scope and payment schedule are read from the quotation (read-only) and not copied.
- An accepted quotation that is the source of a live project cannot be deleted.
- Creating a project requires a project category (an active built-in category or one of the company's own). The customer, when given, must be an active customer of the same company; both are checked in the API and return 400 with a clear message. A property development project has no contract amount: the form neither prefills nor submits it, the API stores 0 on create and ignores it on update. If no stage template matches the category and business type, the project is still created and the response carries a `stageNotice` so the UI can tell the builder to add stages manually.
- The expected completion date may not be earlier than the start date (create, and update when a date is changed).
- Granting a client or investor project access never changes an existing user: the email must already belong to a user whose role is `client` (or `investor`) and who is not a company member. Any other case is refused with one message that does not reveal whether the email is registered.
- Project document links and the JDA document link must be absolute `http://` or `https://` addresses. They are checked on the server and before display; other stored values are shown as "Link not openable".
- A project update changes only the fields that are sent: a status-only update is valid, and an explicit `null` clears an optional field. Development, landowner and JDA fields are cleared when the business model is no longer property development or the arrangement becomes `self`. A business model is checked against the company's enabled models only when it changes.
- A project with active financial records cannot be deleted: non-voided client receipts, supplier bills, investor contributions, booking receipts (not cancelled), approved/closed purchase orders and accepted material receipts. Set such a project to `cancelled` to close it. Only owner/admin can delete. Delete is a soft delete.
- Project progress is computed from stages: `completed` counts as 100%, `skipped` stages are left out, and every other stage uses its own completion percentage. The Projects list, Overview, Execution tab and client portal use this one rule.
- Project data includes customer, type snapshot/type ID, name, address, description, contract amount, optional budget, dates, status, and business-model fields.
- Project creation is transactional when the database RPC is used: project plus initial stages are created together.
- Soft delete is used in source patterns where `is_deleted`/`deleted_at` is present.
- Project detail UI uses Overview, Execution, Finance, Inventory (property development and material supply), and Documents tabs. Overview shows customer and project information, notes, contract amount, progress, and the linked source quotation with its commercial summary, BOQ, scope and payment schedule.
- Inventory UI is visible for property-development and material-supply contexts according to existing frontend logic.

## 5. Stages and site updates

- Stages belong to one project and have unique `(project_id, sequence_number)` ordering.
- Stage updates can change name, sequence, planned/actual dates, completion percentage, and status. The API keeps these consistent: `completed` is always 100% and a stage at 100% is `completed`; a `pending` stage has no progress (a percentage alone moves pending to `in_progress`); starting work sets the actual start date, completing sets the actual end date (today, India time, unless a date is sent), and reopening clears the end date. A stage on hold or skipped keeps its status. Bad input (unknown status, percentage outside 0 to 100, blank or over-long name, malformed dates, end before start, non-whole sequence) returns 400 with a message.
- Stage numbers are kept as 1..n: deleting a stage renumbers the rest, and adding or moving a stage renumbers around it. The renumbering is several single-row updates, not one transaction; if one fails the order can be left partly changed, and the next create, move or delete renumbers it again.
- A stage with progress, an actual date, or linked site updates cannot be deleted; mark it `skipped` instead.
- Work can start at a later stage than the first waiting one (`finishEarlier` on `PUT /api/project-stages/:id`): the waiting stages before it are marked completed at 100%, without dates because they are not known. Skipped and on-hold stages stay as they are.
- The Dashboard flags a running project only when nothing happened for 30 days: no site update, no stage started or finished, and the project is older than that.
- Progress updates belong to a project and may link to a stage (chosen with the Stage field on the site update form; blank means the whole project). A site update's own percentage is a note on that update: project progress on the Projects list, Overview, Execution tab, client portal, Dashboard and Reports is always calculated from the stages. A project with no stages shows no progress, and the Execution tab says so.
- When all stages are completed or skipped (at least one completed), saving a stage offers to mark the project Completed through a confirmation dialog; the user can keep the project open.
- Progress percentage, if present, must be between 0 and 100.
- Progress visibility is `draft` or `published`.
- External/project-scoped access is project-based; route fallback checks authorized project IDs.
- Project attachments may link to progress updates or expenses and have `internal`/`published` visibility.
- The photo of a bill is an attachment with `expense_id`. It shows on its expense on both platforms, never in the project's documents (where it could be shown to the customer), and staff do not get it from the API. It moves with its expense to another project.
- Saving a bill with the number of another bill of the same supplier that is not cancelled gives a warning on both platforms, in any project. It does not block: the user can save it. Case, spaces and signs in the number do not count.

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
- Cancellation marks the booking cancelled and restores the unit's prior status only if that booking was `Confirmed` or `Completed` (migration 0049). Cancelling or deleting a draft or already-cancelled booking never changes the unit, so it cannot free a unit another booking holds.
- A unit can only be confirmed on a booking that is linked to a project and belongs to that project; the document must be a booking receipt. A `Completed` booking stays `Completed` when its unit is re-confirmed.
- Booking status is `Draft`, `Confirmed`, `Cancelled`, or `Completed`.
- The booking PDF, the Flat Bookings page and the booking form use the agreed price (agreement value, or area × rate when empty). Received on them is the sum of the schedule stages marked `Paid`, and the balance is the price less that. A stage marked `Partially Paid` is not counted, because it does not say how much came in. With money received the PDF is titled Flat Booking Receipt.
- The advance entered with a new booking can also be added to Payments received (a normal receipt of that buyer on that project). The booking is saved first. The two stay separate records: a booking stage is never counted as money in reports.
- Agreement value, balance due, payment mode, and due date are supported financial fields.
- Server-side booking checks (property development projects only): a `Confirmed` or `Completed` booking needs a unit from the project inventory (a draft may be saved without one); the agreement value (entered, or area × rate) must be greater than zero and may differ from area × rate; balance due cannot be negative or above the agreement value; the payment schedule total cannot exceed the agreement value but may be less; blank schedule rows are not saved.
- Booking status moves only along these paths: new → `Draft` or `Confirmed`; `Draft` → `Confirmed`/`Cancelled`; `Confirmed` → `Completed`/`Cancelled`/`Draft`; `Completed` → `Cancelled`; `Cancelled` → `Draft`. Anything else is refused (409). The project and unit are checked before a booking number is used or a customer is created.
- A deleted project takes no new booking, but a booking already on it can still be edited (400). One buyer cannot hold two open (`Draft`, `Confirmed` or `Completed`) bookings on the same unit (409). A unit that another buyer has confirmed is refused before anything is written (409), so no half-saved booking is left.
- Each booking is linked to its buyer's customer record, so one apartment project can have many buyers. A booking keeps the customer it is already linked to. A new booking reuses the company's customer with the same mobile number (the identity rule used for customer duplicates) and creates one only when there is none.
- A booking writes only the buyer's name, mobile and address to the customer, and never with a blank value. Email, city, state, pincode and GST details are never changed by a booking. A reused customer is only filled in where it has no value yet. Changing a booking's phone to a number that belongs to another customer is refused (409).

## 7. Expenses and supplier payments

- Project expenses belong to a project and company.
- Expense type is `direct` or `supplier_bill`.
- Expense status is `unpaid`, `partially_paid`, `paid`, or `void`.
- Expense visibility is `internal` or `published`.
- Supplier bills may include supplier/party, bill number, bill date, and due date.
- A payment belongs to an expense and must be positive.
- Payment method, reference, date, notes, and void status are supported.
- Voiding a bill, direct expense or supplier payment stores who voided it and the reason (the UI requires a reason for bills and expenses).
- Outstanding amount is bill amount minus non-voided payment amounts.
- Voided payments and voided expenses must not contribute to paid/outstanding totals.
- Expense status is recomputed from payments as unpaid/partially paid/paid, while a void action changes the expense to void.
- A direct expense is all or nothing: `paid` (paid in full, on its bill date; the bill date falls back to the created date) or `unpaid` (fully owed). `partially_paid` is refused for direct expenses; an existing legacy `partially_paid` direct expense is treated as unpaid in every calculation and its record is not changed. Payment rows are ignored for a direct expense, so it is never counted twice.
- Paid and outstanding for project expenses come from one shared calculation (`server/src/projects/expenseMath.ts`): supplier bills use non-voided payments, direct expenses use their status, void expenses count for nothing (their payments too).
- The type of an expense (direct or supplier bill) can change only while it has no payment records at all, voided ones included (409 otherwise). A type change resets the status to `unpaid`.

### GST on a bill (migration 0062)
- `project_expenses.gst_amount` is the GST inside `bill_amount`, which stays the whole bill. It is 0 or more and less than the bill. `gst_claim` says if the company claims it back (input tax credit). A new bill starts with "claim" on when the company has a GST number; builders on the 1% or 5% housing rate turn it off.
- Spending, budgets, what is paid and what is still to pay always use the whole bill. Only profit differs: GST that is claimed back is not a cost (`claimedGst` in `server/src/projects/expenseMath.ts`). GST that is not claimed stays a cost.
- Office expenses have no GST field. Bills from before 0062 have GST 0.

### Supplier payment integrity (migration 0051)

- Payments can be recorded against a **supplier bill** only. A direct expense is paid in full when it is recorded, so a payment request for one is refused (400).
- A payment date is always stored: when none is sent, today's date is used.
- A recorded payment cannot be edited without a **reason**. A payment is cancelled (voided), never deleted, and cancelling needs a reason too. A voided payment can never be changed again (API 409 and a database trigger).
- A supplier bill or direct expense is cancelled with a reason. A bill with active payments cannot be cancelled: cancel its payments first (409; the database trigger from the schema dump enforces the same).
- Every expense creation, edit and cancellation, and every supplier payment creation, edit and cancellation, writes a row to `expense_audit_log` (action, reason, full before and after row, actor, time). The change, the supplier-bill status recompute and the audit row are one database call (`apply_expense_change`), so one transaction: if any part fails, nothing is kept and no audit row is left. The log is append-only; deleting a user only clears `actor_id`.
- An expense edit needs no reason (one sent is kept). A payment edit and any cancellation need one.

### Expenses page (UI)

- Adding an expense starts with a choice of **Direct Expense** or **Supplier Bill**. A direct expense is marked Paid or Unpaid; a supplier bill has no status field, its status follows the payments recorded against it.
- Selecting a row opens the expense details: amounts paid and due, and for a supplier bill the full payment history, including cancelled payments with their reason. A payment can be corrected or cancelled there, always with a reason.
- A bill with active payments cannot be voided from the UI (the button is disabled with an explanation); cancel its payments first.
- The project Finance tab shows a read-only expense summary (spent, paid, still to pay) and the latest expenses, with a link to the Expenses page. The Export/Import CSV buttons were removed (they did nothing).

### Company expenses (migration 0052)

- Company expenses are office and running costs that belong to no project (rent, salaries, utilities, internet, marketing, administration). They live in `company_expenses`, separate from `project_expenses`, and are **never** included in project costs, project cash flow, project summaries or dashboard project figures. Company-wide reports show them separately (section 13).
- Only owners and admins can see or change them, including their totals (`COMPANY_MANAGEMENT_ROLES` on every `/api/company-expenses` route). Staff, clients and investors cannot.
- A company expense is Paid or Unpaid (no part payments). When Paid it carries the paid date and the payment method. Marking it Unpaid clears both.
- Cancelling needs a reason, and so does editing an expense that is already paid. Ordinary edits of an unpaid expense need no reason. Every create, edit and cancel is written to `expense_audit_log` in the same transaction (`apply_company_expense_change`). A cancelled expense cannot change.
- Categories: `expense_categories.applies_to` is `project` (default), `company` or `both`. Project expense pickers hide company-only categories, and a project expense cannot use one (400). Company expenses accept only `company` / `both` categories.

## 8. Receipts and invoice allocation

- General receipts belong to a company and may optionally belong to a project.
- Receipt amount must be positive and is valid only in one company scope.
- Receipt payment methods include `cash`, `upi`, `bank_transfer`, `cheque`, and `other`.
- Receipts can be voided/deleted according to route/domain behavior.
- Allocation is against issued invoices only; cancelled invoices cannot receive allocations.
- **Payments pay invoices by themselves** (`server/src/receiptMatching.ts`). Saving a receipt pays the customer's unpaid issued invoices, oldest due date first. Issuing an invoice first uses the customer's advances, oldest first. Money received for a project pays only that project's invoices; money received without a project can pay any invoice of that customer. What is left stays an advance and can still be used for an invoice by hand. Every amount goes through `apply_receipt_allocation`. If matching fails, the receipt or invoice stays saved and the money shows as an advance. Receipts saved before this rule are matched when the next invoice is issued.
- A receipt that paid an invoice cannot be edited. Cancelling it needs a reason and an owner or admin; its invoices become pending again, and each removal is recorded in `payment_allocation_reversals`.
- **Payment plan** (`server/src/projects/paymentPlan.ts`, migration 0057): the payment stages of a project's source quotation. Owners and admins can ask for a stage, which creates and issues its invoice (`invoices.payment_schedule_id`). The stage amount is a part of the quotation total, so the quotation's tax rate is applied as tax-inclusive. A stage has one live invoice; cancelling it frees the stage. Older invoices without a stage cover the stages in order, so a stage is not asked for twice.
- Atomic SQL allocation locks the receipt and invoice, calculates remaining balances, and allocates the minimum of requested amount, remaining receipt, and invoice outstanding.
- Receipt numbers are assigned by the server from the company series (`RCPT/<financial year>/<nnn>`, document_sequences type `Receipt`, migration 0046) when none is given. Existing receipts keep their numbers, and a number is never changed on edit.
- A deleted project cannot be chosen for a new invoice or receipt, or moved onto one (400). Invoices and receipts already on a deleted project can still be edited.
- An invoice or receipt on a project that has a customer must be for that customer (400 on create, and on any edit that changes the customer or the project). Company-level records and projects with no customer are not restricted. Apartment (`property_development`) projects sell flats to many buyers, so their project customer is never used: instead the invoice or receipt customer must hold a non-deleted booking on that project (a booking linked to that customer, or to another customer record with the same mobile number), else 400. This applies on invoice create, edit and issue, and on receipt create and edit, including edits through `/api/project-receipts`. Existing records are not changed, but a mismatched draft must be corrected before it can be saved with its customer or project. On the Finance page, choosing a project fills in its customer, and choosing a customer narrows the project list to that customer's projects and projects with no customer.
- New receipts through `/api/receipts` need a customer, and an edit cannot remove it (400). `/api/project-receipts`, which has no customer field, gives a new receipt the project's customer (none on apartment projects). A receipt with no customer cannot be applied to an invoice (400) until its customer is added.
- Allocations do not reduce a receipt below zero or overpay an invoice.
- The older `/api/project-receipts` edit and void run through the same code as `/api/receipts`: voided and allocated receipts cannot be edited (409 / 400), amounts must be positive, a project change is validated, and a void records the actor and reason. It never clears a receipt's customer or moves it off its project.
- Editing or voiding a voided receipt is refused (409).
- The database repeats these rules on every allocation (migration 0050): a receipt with no customer cannot be applied, and the customer and project must match as below. Once a receipt or an invoice has allocations, its customer, project and company cannot change until the allocations are removed.
- A receipt can only be applied to an invoice of the same customer. A project receipt can only pay an invoice of the same project; a company-level receipt can pay any project's invoice.
- An owner or admin can remove an applied payment, with a reason. The invoice becomes outstanding again and the receipt gets the amount back. Each removal is logged in `payment_allocation_reversals`.
- Voiding a receipt needs a reason; who voided it and why are stored. A receipt with applied payments cannot be voided until those are removed.

### Customer statement

- Customers page → Statement (`GET /api/customer-statement?partyId=|customerId=&from=&to=`, owner/admin, scoped to the caller's company).
- A contact's statement covers the finance customer linked to it plus customers with the same mobile number and no contact link, which is how apartment bookings record a buyer, so all of one buyer's bookings and payments appear together.
- Transactions: issued invoices are debits (invoice date) and non-voided receipts are credits (received date), with a running balance. Voided receipts are listed and marked but never counted; draft and cancelled invoices are left out.
- Opening balance = issued invoices less non-voided receipts dated before the From date. Closing balance = opening + invoiced − payments in the period; a negative closing balance means the customer is in credit.
- Invoices outstanding, unapplied advances and net outstanding are as at the To date, using the same calculation as Reports (`summarizeReceivables`), with all of the person's customer records netted together.
- Apartment bookings are listed with agreement value, paid schedules and balance. Booking schedules are separate from invoices and receipts and are not included in the balances.

## 9. Invoices

- Invoices require a customer, project scope as applicable, invoice date, supply type, and valid line items.
- Invoice status includes draft/issued/cancelled behavior in source; routes expose create, update, issue, cancel, and delete.
- Fixed and percentage discounts are supported.
- Percentage discount is 0–100; fixed discount cannot exceed taxable subtotal according to validation.
- Tax treatments distinguish taxable, exempt, and other/non-GST handling.
- For inter-state supply, GST tax is represented as IGST; for intra-state supply, tax is split between CGST and SGST.
- Tax-inclusive and tax-exclusive line totals must remain internally consistent.
- **GST invoices** need the company's GST number (400 without it). The server copies the number and its state onto the invoice and chooses CGST + SGST (place of supply in the company's state) or IGST (another state), unless the request says otherwise (`gstDetailsFor` in `server/src/invoices.ts`). Each line has its own GST rate and HSN/SAC. The website and the app send the lines; the server works out the amounts (`server/src/shared/invoiceMath.ts`).
- "Ask for payment" makes a GST invoice when the quotation has tax and the company has a GST number. The stage amount stays the total: the tax is inside it.
- Issued invoices are the only invoices eligible for receipt allocations.
- Issuing a draft re-checks the customer, the project (it must still exist and not be deleted) and the customer/project match, so an older draft that breaks a current rule must be corrected before it can be issued (400).

The exact status string set should be confirmed in `server/src/invoices.ts` before changing invoice lifecycle logic.

## 10. Purchase orders and material receipts

- Purchase orders belong to a company/project and reference a supplier party.
- PO number is unique within a company.
- PO statuses: `draft`, `approved`, `cancelled`, `closed`.
- An order made on the website is `approved` at once: only owners and admins can create one. A delivery needs an approved order. An order with an accepted delivery cannot be cancelled; mark it completed.
- "Enter supplier bill" on a delivered order opens the supplier bill form filled from the order. The bill keeps the order's id (`project_expenses.purchase_order_id`, migration 0058). An order can have several bills; the button stays until they add up to the order's total.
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
- Contributions are voided with a reason, never deleted. Voided contributions are excluded from every total, report and the investor portal, and cannot be edited.
- Company-level investor contribution endpoints are restricted to owner/admin.

### Limits and staying signed in
- At most 300 requests a minute: for each signed-in person, and otherwise for each internet address. Sign-in and sign-up have their own lower limits by address.
- The website signs a person out only when the server says the sign-in is no longer valid (401). A lost connection, a busy server or one that is waking up never does.

### Deleting an account

- A person deletes their own account with their password (`DELETE /api/me`, `close_account`). Name, email, phone and password are removed at once; the user id stays, because records name who made them.
- An owner's company is closed with the account: every member, customer and investor loses access at once. Its data and photos are deleted 30 days later, when the server starts (`purge_closed_company`). Until then `companies.closed_at` can be cleared by hand to bring it back.

### Client access

- Client access is project-specific and email-based, optionally linked to a user.
- Invitation status must be `accepted` for client-project access.
- Pending/revoked/expired invitations do not authorize the client dashboard.
- Giving access to an email without a customer account creates an invitation link (7 days, one use, only the token hash is stored). The customer signs up through it with exactly that email, and a plain account becomes a `client`. Inviting again replaces the link. An email that already has a customer account gets access at once.
- On an apartment project a buyer sees only their own bookings, payments and invoice dates in the portal (matched by contact email, then mobile number). On other projects the customer sees the project's contract value and payments.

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
- **Customer-facing statuses** are Generated, Sent and Accepted. They require the checks above and a payment schedule totalling exactly 100%; drafts may stay incomplete. The editor offers "Fill remaining in last stage". Existing quotations with an incomplete schedule are not changed; the rule applies the next time they are saved or moved to a customer-facing status.
- **Status moves** (enforced by the API, `server/src/quotationRules.ts`, mirrored in `src/lib/quotationStatus.ts`): Draft → Generated; Generated → Draft, Sent, Accepted or Rejected; Sent → Draft, Accepted or Rejected; Rejected and Expired → Draft. A new quotation can only start as Draft or Generated. Accepted does not move, except an owner/admin may reopen it as Sent while no project uses it. Saving without changing the status is always allowed. Making the PDF again does not change the status of a Generated or Sent quotation.
- Accepting records the accepted date (default today in India) and an optional note; rejecting requires a reason (`documents.accepted_at`, `status_note`).
- Only an owner or admin may type a quotation number (`number_override`), on a new or existing quotation. A duplicate within the company is refused (409). A typed number does not advance the automatic sequence, and automatic allocation skips numbers that are already used.
- **Accepted quotations are locked.** The API and `save_quotation` refuse to change an Accepted quotation that stays Accepted (409 `QUOTATION_LOCKED`). The editor opens it read-only; the PDF can still be produced. Changes go into a **revision**.
- **Revisions**: "Create revision" copies an Accepted quotation into a new Draft linked by `documents.revision_of`, with its own number and `revision_number` (original = 1). Only an Accepted, undeleted quotation of the same company can be revised, and only one revision per quotation may be in progress (Draft/Generated/Sent); a revision of an accepted revision is allowed. The link is set on creation and never changed. The revision keeps the original's customer. Revisions follow the normal status rules and the 100% schedule rule. The PDF shows "Revision N".
- **Expiry** is computed, never stored: a Generated or Sent quotation whose valid-until date is before today in India (IST) is shown as Expired and counted under the Expired filter. Valid-until is valid through its whole last day. Draft, Accepted and Rejected never expire. The stored status is untouched, so extending the date makes the quotation valid again, and an expired quotation stays editable. Manual "Expired" is no longer offered; legacy rows with that status still show as Expired.
- **Accepting an expired quotation** needs a note (the app asks for it, and the API returns 400 without one); the note is stored in `status_note` with the accepted date.
- **PDFs**: the quotation, invoice and receipt PDF is drawn by one set of code (`server/src/shared`). The website draws it in the browser; the mobile app gets it from `GET /api/{quotations,invoices,receipts}/:id/pdf`.
- **Edited contacts**: a name, phone, email, address or GSTIN changed on a contact is changed on the finance customer linked to it, which is what invoices, receipts and quotations print.
- **Repeat customers**: typing a mobile number that matches a saved customer contact (loaded from the server, so it works on any device) offers to fill in that contact and link the quotation to it; the browser's cached quotations are only a fallback. If the quotation is linked to a contact and its customer details differ, the editor offers "Update contact". Nothing is written to the contact unless the user clicks it, and the contacts API decides who may edit contacts.
- **Quota**: a revision never uses a free-plan slot (`quota_counted_at` stays empty); the original was counted when it was first generated.
- **Projects**: a quotation and all its revisions share one project. Linking any of them is refused (409) if another version already has a project, and the project picker hides the whole chain. The project's contract amount stays on the quotation it was created from; a later revision needs an approved contract amendment (Projects module, not yet built).
- Draft quotation saves may omit brand snapshots; generated/sent documents capture company brand data.
- A new quotation is not saved until the user changes something, so opening the builder and leaving creates no draft. The document number is allocated by the server (Indian financial-year sequence) on the first save; the client never builds a number and the number field is read-only.
- The quotation stores the project site city and state (`documents.project_city`, `project_state`) and whether tax is applicable (`documents.tax_applicable`, which stays on at a 0% rate). Sections, rows, specifications, inclusions, exclusions, payment stages and terms reload in their saved `display_order`.
- A BOQ row can be a note (`row_type = 'note'`): text only, no quantity, rate or amount, excluded from totals, printed without an amount. A row with a description but no quantity is rejected for customer-facing statuses unless it is an explicit note.
- `documents.version` enables optimistic concurrency. A stale save gets a conflict and must reload or explicitly keep edits.
- First-save concurrency is serialized with an application keyed lock and database advisory lock.
- The database counts a quotation quota slot on the first successful non-draft save; drafts and later saves of that same quotation do not consume additional slots.

## 13. Dashboard and report calculations

- Dashboard financial totals come from project, invoice, expense, receipt, allocation, and investor contribution data.
- Project and company receipt types remain distinct.
- Project detail finance (`/api/reports/project-financials`) shows billed (issued invoices), payments applied (allocations to those invoices from any non-voided receipt, company-level receipts included), outstanding (billed less applied, per invoice, never below zero) and unapplied advances (the project's non-voided receipts not yet applied). These use the same rules as Reports (`summarizeReceivables` / `buildCompanyFinancialReport`). On apartment projects, booking schedules marked paid are shown separately; they are separate records from receipts, so a payment recorded both ways is counted twice.
- Net outstanding = for each customer, outstanding (issued invoices less applied payments) less that customer's unapplied advances (non-voided receipts in the same scope not yet applied), never below zero, summed. An advance only offsets its own customer, and an advance with no customer offsets nothing. The gross outstanding and the unapplied advances stay visible separately. This is used by the dashboard Amount Due, the project summary (Net outstanding), the Finance page Outstanding card, and the defaulters report (`outstanding` stays gross; `unappliedAdvances` and `netOutstanding` are added, and a customer whose advances cover the balance is not listed). Reports and dashboard totals also return `totalUnappliedAdvances` and `netOutstanding`; `totalOutstanding` keeps its gross meaning.
- The Finance page counts only issued invoices in Total Invoiced and Outstanding, the same as Reports; drafts and cancelled invoices are excluded.
- In a project-scoped report, a company-level receipt applied to that project's invoice reduces its outstanding. Voided receipts never count.
- The project page receipt list shows voided receipts struck through and marked Voided, and excludes them from its total.
- `supplierOutstanding` is supplier bills only: bill amount minus non-voided `project_expense_payments`. `unpaidDirectExpenses` is unpaid direct expenses, and `totalProjectExpenseOutstanding` is the two together.
- `projectNetCashFlow` = customer collections minus supplier bill payments minus paid direct expenses (a paid direct expense counts once, on its bill date). The older `netCashFlow` keeps its meaning (collections minus supplier bill payments). Neither is a bank balance or cash in hand. The dashboard and the project Finance tab show `projectNetCashFlow` as "Project Net Cash Flow".
- **Reports to read and send** (`GET /api/reports/view/:id`, owner and admin only; `format=pdf` or `xlsx` gives the file): month summary, project profit, day book, to collect, to pay, supplier statement and customer statement. `server/src/reportBuilders.ts` makes each one from the dashboard's source, so its totals are the dashboard's. The website and the app only draw the object they get; the PDF and the Excel file are made from the same object.
  - Profit = issued invoices without GST, less project costs by bill date (and office expenses in the month summary). It is a management figure.
  - Day book = money that moved: receipts, investor money (shown apart from customers), supplier payments, direct expenses marked paid, and office expenses paid. Nothing cancelled, and no unpaid bill.
  - How late = days after the due date. Due today or without a due date is not late. An advance is taken off its own customer's total only.
  - Expenses: every active bill and expense by its date, whole amounts, paid or not; office expenses only for all projects.
  - GST for your CA: issued invoices with GST (of a deleted project too) and active bills with GST. "GST to pay" is GST on sales less the GST claimed back, for information only. Cancelled numbers are named in a note.
  - Flat sales: the same rules as `flatSales` on the dashboard. Shown only when the company sells flats.
  - In the profit reports "Cost" is without claimed GST, so billed less cost is the profit. "Budget used" is of the whole bills.
- **Progress PDF** (`GET /api/projects/:projectId/progress-pdf?photos=ids`, owner and admin only): stages and up to 12 chosen site photos for the customer. Never an amount.
- Company overhead (`company_expenses`, not cancelled) appears only in company-wide reports, next to project figures and never inside them. A report for one project carries no overhead fields. The additive fields are:
  - `projectSpend` (non-void project expenses), `companyOverhead`, `totalSpend` (the two together).
  - `projectRevenue` = issued invoices excluding GST, from the stored invoice totals (`grand_total` minus `tax_amount`, after discount). An invoice with no tax counts in full. The stored tax decides, not `is_gst_invoice`. Draft and cancelled invoices are excluded. Total Invoiced (`totalBilled`, `billed`) still includes GST.
  - `projectGstClaimed` = GST on active project bills that is claimed back. `projectResult` = `projectRevenue` less (`projectSpend` less `projectGstClaimed`).
  - `profitAfterOverhead` = `projectResult` minus `companyOverhead`, shown as "Company result after overhead". These are management figures and must not be labelled net profit: project spend is the full bill amount, including any GST on it. `profitAfterOverhead` is not the same as `profitEstimate`, which uses accepted quotations and is unchanged.
  - `companyOverheadPaid`, `companyOverheadUnpaid`, and `companyNetCashFlowAfterOverhead` = `projectNetCashFlow` minus `companyOverheadPaid`.
  - Monthly and yearly series: `projectRevenue`, `projectResult`, `profitAfterOverhead`, `overhead`, `overheadPaid`, `companyNetCashFlowAfterOverhead`.
- Overhead counts on its expense date and overhead paid on its paid date, so in a date range paid plus unpaid need not equal overhead.
- When overhead cannot be read because migration 0052 is not applied, these fields are `null` and the screens say "Not available". They are never shown as zero.
- Overhead figures are owner/admin only. `/api/reports/summary` is also owner/admin only and does not include overhead.
- Dashboard "overdue", "coming up" and flat sales (`/api/reports/dashboard-full`; logic in `server/src/dashboardInsights.ts`). The dashboard shows customers, suppliers and cash as three separate figures, never added together.
  - Dates are India calendar days (`Asia/Kolkata`) compared as `YYYY-MM-DD`, returned as `asOf`. A due date of today is not overdue until tomorrow. A record with no due date is never overdue.
  - `customerOverdue` = the balance (issued invoice total less allocations from non-voided receipts) of issued invoices whose due date has passed, summed; `count` is the number of such invoices. It is the gross figure: unapplied customer advances are not payments and are never set against overdue invoices. The dashboard shows advances beside it ("advances received, not applied to invoices"). The headline "pending from customers" still nets each customer's own advances (above), so overdue can exceed a prepaid customer's net pending; it never exceeds the gross `totalOutstanding`. Draft and cancelled invoices are excluded.
  - `supplierOverdue` = supplier bills only, outstanding (bill less non-voided payments) with a due date that has passed. Void expenses and direct expenses are excluded.
  - `defaulters[].dueInvoices` and `defaulters[].overdueAmount` use the same invoices, allocations and calendar-day cut-off as `customerOverdue`. The defaulters list leaves out customers whose advances cover their whole balance, so its overdue total can be lower than the dashboard's by exactly those customers' overdue invoices.
  - `upcoming` = items due from today to 14 days ahead, overdue items excluded: issued customer invoices (the gross balance still to receive, advances not netted), supplier bills (outstanding), flat instalments not marked paid, planned stage end dates of stages not completed or skipped, and approved purchase orders' expected delivery. Items on completed or cancelled projects, cancelled bookings and non-approved purchase orders are left out. In a single-project view only that project's items appear.
  - `flatSales` covers property-development projects in scope only and is `null` when there are none. It excludes cancelled bookings. Agreement value is the booking's agreement value (falling back to its grand total) and paid is the sum of its schedule rows marked paid, the same rule as the project Finance report. `flatSales.overdue` = instalments not marked paid whose due date has passed, on confirmed or completed bookings (a draft booking raises no alert; a cancelled one owes nothing). It appears as its own Needs attention item and is never added to `customerOverdue`. Booking schedule rows have no paid date, so booking collections are not listed by date. Booking money is never added to invoices, receipts, pending or cash figures, and booking payments are not listed in recent activity.
  - The header's active contract value is the sum of contract amounts of in-progress projects that are not property development; property-development sales value is shown separately.
  - The project table's Pending column is each project's invoice balance before advances. When it does not add up to the headline, a footer reconciles the two. The Projects section opens with counts by status (total, active, planned, completed, and on hold or cancelled when there are any).
- Report project follow-ups compare contract/project value with receipts.
- Remaining budget is budget minus expenses when a budget is present.
- Budget overrun is expense minus budget when expense exceeds budget.
- Collection gap is project contract value minus non-void receipt amounts.
- Monthly and yearly series aggregate billed (issued invoices), collected (non-void receipts), expenses (non-void bill amounts, by bill date) and paid (non-void supplier payments, by payment date). Net cash flow = collected − paid, the same definition as the dashboard headline. Investor contributions are not part of it.
- Report date filters treat a date-only "To" value as the whole day.
- Invoice numbers are assigned by the server from the company's financial-year series when the number is left blank; a typed number must be unique within the company.
- CSV export in Reports combines project, expense, and collection rows from current loaded/report-filtered data, plus company expense rows when all projects are selected.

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

## Phase 3 additions: supplier bills, documents and finance panel

- A supplier bill amount must be greater than 0. A bill is created `unpaid`; for supplier bills the status follows the recorded payments and cannot be set by hand: since migration 0050 the database derives it (`unpaid` with no active payment, `partially_paid` below the bill amount, `paid` at or above it) whenever the bill or one of its payments is added, changed, voided or removed, and overwrites a hand-written value. Voided bills stay `void`. Direct expenses may still be set to `unpaid`, `partially_paid` or `paid`.
- A bill cannot be voided through create or edit; use the Void action. A voided bill cannot be edited (409). The bill amount cannot be lowered below what has already been paid (non-voided payments). Due date cannot be earlier than the bill date.
- Project documents are either `internal` (team only, the default) or `published` (shown as "Client-visible": clients and investors with portal access to the project can see them). There is no other visibility level.
- For property-development projects the Finance panel's first card shows the projected sales value; the contract amount is not used for that model.
- Known limitation: deleting an investor contribution is a hard delete and is left unchanged.

## Phase 4 additions: project editing and quotation links

- Editing a project uses a simple version check: the edit form sends the project's `updated_at` it was opened with, and the save is refused with 409 (code `STALE_PROJECT`) if the project changed since. Saves that send no version (for example the status dropdown) are not checked.
- Changing the source quotation of a project that already has one, when the project has client receipts or booking receipts, needs confirmation: the server answers 409 (code `CONFIRM_REMAP`) and the app asks the user, then repeats the save with `confirm_remap`. Existing receipts are not moved or changed.
- Changing the business type of a project that has stages shows a warning in the edit form. Stages are never regenerated or removed automatically.
- The project category label is always taken from the selected project category.
- The Quotations list shows "Open project" instead of "Create project" for an Accepted quotation that already has a project.

## UI terminology (customer-facing wording)

The interface uses plain wording; code, database values, API fields and audit records keep their internal names.

| Shown in the UI | Internal name |
|---|---|
| Cancel / Cancelled (receipts, bills, expenses, contributions, supplier payments) | `void`, `voided_at`, `void_reason`, status `'void'` |
| Plan & Subscription | `/billing`, `BillingPage` |
| Flat Bookings | booking receipt, `flat-billing`, `BookingReceipt` |
| Other Contacts | general contact / party |
| Customer & Investor Access | Access Management, `project_client_access` |
| Office & General Expenses | company expenses, overhead |
| Customer Requirements | questionnaire |
| Pricing & Tax | quotation `commercial` step |
| Cash In – Cash Out | `netCashFlow` |
| Pending from Customer / Pending to Supplier | customer / supplier `outstanding` |
| Adjusted against Invoice / Not yet adjusted | payment allocation, allocated / unallocated, applied / unapplied |
| Total Payments Received | total received, collections |
| Project Expenses | project spend |
| Order (stage order) | `sequence_number` |
| Flat Distribution, Builder's Flats, Landowner's Flats | property development allocation, builder / landowner share units |
| Flats & Units (apartment projects), Materials (material supply projects) | project inventory (tab id stays `Inventory`) |
| Expected Sales, Expected Profit | projected sales value, projected margin |
| Customer (for the paying party) | client (role value `client` is unchanged) |

Construction terms such as BOQ, JDA, RCC, PCC and G+1 are kept and explained in the UI where they first appear.
