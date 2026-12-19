-- 0054: database-level guards for contact identity (Phase 3 of the contacts clean-up).
--
-- Why: duplicate contacts and customers were only prevented by a check-then-insert in the application, which two
-- simultaneous saves can both pass. These partial unique indexes make the same rules hold in the database.
--
-- The rules mirror the application (server/src/contactRules.ts, findDuplicateContact):
--   * email: case-insensitive, surrounding spaces ignored
--   * GSTIN: upper-case, all whitespace removed
--   * only live rows (is_deleted = false) and only non-blank values count, so deleted contacts free their
--     email/GSTIN and any number of contacts may have no email or no GSTIN
--   * company is the tenant boundary: the same email may exist in two companies
--
-- Deliberately NOT indexed:
--   * name: real people share names; the exact-name rule stays in the application as a warning-style conflict
--   * mobile: not an identity (relatives and site staff share numbers)
--   * customers that are linked to a contact (party_id IS NOT NULL): the contact was already de-duplicated, and the
--     application lets a linked customer coexist with an unlinked booking-buyer record that has the same email.
--     Linked customers stay unique per contact through idx_customers_company_party_unique (migration 0010).
--
-- Safety: this file changes no data. The pre-flight check below stops with a readable message, before any index is
-- built, if existing rows would violate an index; fix or merge those rows first and run the migration again.
-- The runner wraps each file in one transaction, so a failure leaves nothing half-applied. The index builds take a
-- short write lock; the contact tables are small, so CONCURRENTLY is not used (it cannot run in a transaction).
-- Safe to re-run (IF NOT EXISTS).

DO $$
DECLARE
  v_msg text := '';
  v_row record;
BEGIN
  FOR v_row IN
    SELECT 'parties' AS tbl, 'email' AS fld, company_id, lower(btrim(email)) AS val, count(*) AS n
    FROM public.parties
    WHERE is_deleted = false AND nullif(btrim(coalesce(email, '')), '') IS NOT NULL
    GROUP BY company_id, lower(btrim(email)) HAVING count(*) > 1
    UNION ALL
    SELECT 'parties', 'gstin', company_id, upper(regexp_replace(gstin, '\s+', '', 'g')), count(*)
    FROM public.parties
    WHERE is_deleted = false AND nullif(regexp_replace(coalesce(gstin, ''), '\s+', '', 'g'), '') IS NOT NULL
    GROUP BY company_id, upper(regexp_replace(gstin, '\s+', '', 'g')) HAVING count(*) > 1
    UNION ALL
    SELECT 'customers', 'email', company_id, lower(btrim(email)), count(*)
    FROM public.customers
    WHERE is_deleted = false AND party_id IS NULL AND nullif(btrim(coalesce(email, '')), '') IS NOT NULL
    GROUP BY company_id, lower(btrim(email)) HAVING count(*) > 1
    UNION ALL
    SELECT 'customers', 'gstin', company_id, upper(regexp_replace(gstin, '\s+', '', 'g')), count(*)
    FROM public.customers
    WHERE is_deleted = false AND party_id IS NULL AND nullif(regexp_replace(coalesce(gstin, ''), '\s+', '', 'g'), '') IS NOT NULL
    GROUP BY company_id, upper(regexp_replace(gstin, '\s+', '', 'g')) HAVING count(*) > 1
  LOOP
    v_msg := v_msg || format(E'\n  %s.%s company=%s value=%s rows=%s', v_row.tbl, v_row.fld, v_row.company_id, v_row.val, v_row.n);
  END LOOP;

  IF v_msg <> '' THEN
    RAISE EXCEPTION 'Migration 0054 stopped: existing duplicate contacts would violate the new unique indexes. No data was changed. Resolve these first:%', v_msg
      USING ERRCODE = '23505';
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_parties_company_email_unique
  ON public.parties (company_id, lower(btrim(email)))
  WHERE is_deleted = false AND nullif(btrim(coalesce(email, '')), '') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_parties_company_gstin_unique
  ON public.parties (company_id, upper(regexp_replace(gstin, '\s+', '', 'g')))
  WHERE is_deleted = false AND nullif(regexp_replace(coalesce(gstin, ''), '\s+', '', 'g'), '') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_company_email_unlinked_unique
  ON public.customers (company_id, lower(btrim(email)))
  WHERE is_deleted = false AND party_id IS NULL AND nullif(btrim(coalesce(email, '')), '') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_company_gstin_unlinked_unique
  ON public.customers (company_id, upper(regexp_replace(gstin, '\s+', '', 'g')))
  WHERE is_deleted = false AND party_id IS NULL AND nullif(regexp_replace(coalesce(gstin, ''), '\s+', '', 'g'), '') IS NOT NULL;
