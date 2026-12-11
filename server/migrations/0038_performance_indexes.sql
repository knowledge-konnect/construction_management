-- Migration 0038: Add missing indexes identified by performance audit
-- These indexes eliminate sequential scans on the most frequently queried paths:
-- 1. Auth check on every request (company_users by user_id)
-- 2. External user access resolution (project_investors / project_client_access by email)
-- 3. Date-range filtered reports (project_expenses, project_receipts by company + date)
-- 4. Investor contributions batch fetch (by company_id)

-- ── Auth path (getPrimaryMembership) ─────────────────────────────────────────
-- Called on every authenticated request; company_users had no standalone user_id index.
CREATE INDEX IF NOT EXISTS idx_company_users_user_id_active
    ON public.company_users (user_id)
    WHERE is_active = true;

-- ── External user access resolution (resolveProjectScopedAccess) ─────────────
-- project_investors queried by user_id and separately by email on every portal request.
CREATE INDEX IF NOT EXISTS idx_project_investors_user_id
    ON public.project_investors (user_id)
    WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_project_investors_email_lower
    ON public.project_investors (lower(email))
    WHERE email IS NOT NULL AND user_id IS NULL;

-- project_client_access queried by email for not-yet-linked invitations.
CREATE INDEX IF NOT EXISTS idx_project_client_access_email_lower
    ON public.project_client_access (lower(email))
    WHERE email IS NOT NULL AND user_id IS NULL;

-- ── Date-range reports ────────────────────────────────────────────────────────
-- Expenses filtered by company + date range (reports/expenses, reports/supplier-outstanding).
CREATE INDEX IF NOT EXISTS idx_project_expenses_company_bill_date
    ON public.project_expenses (company_id, bill_date DESC)
    WHERE status <> 'void';

-- Receipts filtered by company + date range (reports/collections).
-- Complements the existing (project_id, received_date) index with a company-scoped one.
CREATE INDEX IF NOT EXISTS idx_project_receipts_company_received_date
    ON public.project_receipts (company_id, received_date DESC)
    WHERE voided_at IS NULL;

-- ── Investor contributions batch fetch ────────────────────────────────────────
-- Contributions queried by company_id for the new /api/investor-contributions/all endpoint.
CREATE INDEX IF NOT EXISTS idx_investor_contributions_company_date
    ON public.project_investor_contributions (company_id, contribution_date DESC);
