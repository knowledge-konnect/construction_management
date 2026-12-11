-- 0036: indexes for the hot paths changed in the performance pass.
-- Safe to re-run (IF NOT EXISTS). Review with EXPLAIN ANALYZE on production-sized data.
--
-- NOTE: plain CREATE INDEX takes a short write lock on each table. On a large live table, run the
-- statements one at a time outside a transaction using CREATE INDEX CONCURRENTLY instead.

-- resolveProjectScopedAccess(): look up a user's investor / client rows by user_id or by (lower) email,
-- instead of scanning every tenant's rows.
CREATE INDEX IF NOT EXISTS idx_project_investors_user
  ON public.project_investors (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_project_investors_email_lower
  ON public.project_investors (lower(email)) WHERE user_id IS NULL AND email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_project_investors_project
  ON public.project_investors (project_id);

CREATE INDEX IF NOT EXISTS idx_project_client_access_email_lower
  ON public.project_client_access (lower(email)) WHERE user_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_project_client_access_project
  ON public.project_client_access (project_id);

-- Paginated receipts list: ORDER BY received_date DESC, id within a company.
CREATE INDEX IF NOT EXISTS idx_project_receipts_company_received
  ON public.project_receipts (company_id, received_date DESC, id);

-- (refresh_tokens.token_hash already has a UNIQUE constraint, so rotation lookups are indexed.)
