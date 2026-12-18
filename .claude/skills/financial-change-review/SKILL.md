---
name: financial-change-review
description: Use when changing money-related behavior in Builder Docs — invoices, receipts and allocation, expenses and supplier payments, investor contributions, purchase orders, flat/booking billing amounts, reports, or the dashboard. Not for unrelated UI or non-financial changes.
---

# Financial change checklist

The rules are in `BUSINESS_RULES.md` and summarized in `CLAUDE.md`. Use this to check a change against them before finishing.

## Before editing
- Find every consumer of the field or calculation you're changing with Grep: routes, `server/src/routes/reports.ts`, the dashboard endpoints, frontend services and pages. Reports and the dashboard recompute from the same tables, so one change can shift several totals.
- `/api/reports/dashboard`, `dashboard-full` and `dashboard-v2` all exist. Find which one the UI calls before editing (see `docs/technical-debt.md`).
- Reuse existing formulas (`src/lib/utils.ts`, the server invoice and receipt modules, `tests/financial-formulas.test.ts`) instead of re-deriving them. In `reports.ts`, reuse the shared financial source loaded once rather than refetching ledger rows.

## Rules to confirm in the diff
- **Exclusions:** receipts and payments with `voided_at`; expenses with status `void`; soft-deleted rows (`is_deleted`, `deleted_at`); draft and cancelled documents. Read the actual status values in `server/src/invoices.ts` before filtering. Don't assume.
- **Supplier outstanding** = bill amount minus non-voided `project_expense_payments`. Never infer it from bill status.
- **Investor contributions** stay separate from customer receipts, in storage, totals and reports.
- **Receipts may be company-level** (`project_id` null, migration 0035). Don't join or group assuming a project.
- **Allocation** goes through the atomic RPC (migration 0026). Don't allocate in JavaScript, and keep over-allocation blocked.
- **Money math:** numeric values, 2-decimal rounding, no float persistence. Where the DB computes a total (quotations), don't also trust a client total.
- **Duplicate requests:** a new money-moving POST needs an entry in `PROTECTED_ROUTES` (`server/src/idempotency.ts`).
- **External access:** investors see financials only with `can_view_financials` and client receipts only with `can_view_client_receipts`; clients need accepted access. Never widen what portal endpoints return.
- **Authorization:** sensitive financial actions use `COMPANY_MANAGEMENT_ROLES` unless the existing route is deliberately broader.

## Tests
Add or extend tests for the changed behavior: normal, void, cancelled, partial payment or allocation, cross-company, and duplicate request. Targeted run first (`tests/financial-formulas.test.ts`, `tests/receipt-allocation-result.test.ts`), then `npm run check` at the end.

## Report
List which consumers you checked (reports, dashboard, portals), which rules applied, and anything you could not verify.
