-- Behavioural tests for 0054. Run against a scratch/test database only, AFTER migration 0054 is applied (NOT run yet):
--   psql -d <scratch_db> -v ON_ERROR_STOP=1 -f server/tests/0054_contact_identity_unique_indexes.test.sql
-- Runs inside a transaction that is rolled back at the end. Each block prints PASS or raises.
BEGIN;
SET client_min_messages = notice;

DO $$
DECLARE
  u uuid; c uuid; c2 uuid; party uuid; failed boolean;
BEGIN
  INSERT INTO public.users (email, password_hash) VALUES ('t-' || gen_random_uuid() || '@x.com', 'x') RETURNING id INTO u;
  INSERT INTO public.companies (owner_id, name) VALUES (u, 'Test Builders') RETURNING id INTO c;
  INSERT INTO public.companies (owner_id, name) VALUES (u, 'Other Builders') RETURNING id INTO c2;

  -- ── parties: email ────────────────────────────────────────────────────────
  INSERT INTO public.parties (company_id, name, email) VALUES (c, 'Ravi', 'ravi@example.com');
  failed := false;
  BEGIN
    INSERT INTO public.parties (company_id, name, email) VALUES (c, 'Ravi Two', '  RAVI@Example.com ');
  EXCEPTION WHEN unique_violation THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'same email (different case/spaces) was accepted in one company'; END IF;
  INSERT INTO public.parties (company_id, name, email) VALUES (c2, 'Ravi', 'ravi@example.com');
  RAISE NOTICE 'PASS parties.email  unique per company, case and spaces ignored, other company unaffected';

  -- ── parties: GSTIN ────────────────────────────────────────────────────────
  INSERT INTO public.parties (company_id, name, gstin) VALUES (c, 'Acme', '27ABCDE1234F1Z5');
  failed := false;
  BEGIN
    INSERT INTO public.parties (company_id, name, gstin) VALUES (c, 'Acme Two', '27 abcde1234f1z5');
  EXCEPTION WHEN unique_violation THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'same GSTIN (different case/spaces) was accepted in one company'; END IF;
  RAISE NOTICE 'PASS parties.gstin  unique per company, case and spaces ignored';

  -- ── blanks, names, mobiles and roles are not identities ───────────────────
  INSERT INTO public.parties (company_id, name, email, gstin, mobile) VALUES (c, 'No Email 1', NULL, NULL, '9876543210');
  INSERT INTO public.parties (company_id, name, email, gstin, mobile) VALUES (c, 'No Email 2', '', '  ', '9876543210');
  INSERT INTO public.parties (company_id, name, mobile) VALUES (c, 'Ravi', '9876543210');
  INSERT INTO public.parties (company_id, name, is_customer, is_supplier) VALUES (c, 'Both Roles', true, true);
  RAISE NOTICE 'PASS parties      blank email/GSTIN, repeated name and mobile are all allowed';

  -- ── deleted contacts free their values ────────────────────────────────────
  UPDATE public.parties SET is_deleted = true, deleted_at = now() WHERE company_id = c AND email = 'ravi@example.com';
  INSERT INTO public.parties (company_id, name, email) VALUES (c, 'Ravi Again', 'ravi@example.com');
  RAISE NOTICE 'PASS parties      a soft-deleted contact does not block re-using its email';

  -- ── customers: unlinked records ───────────────────────────────────────────
  INSERT INTO public.customers (company_id, name, mobile, email) VALUES (c, 'Buyer', '9000000001', 'buyer@example.com');
  failed := false;
  BEGIN
    INSERT INTO public.customers (company_id, name, mobile, email) VALUES (c, 'Buyer Two', '9000000002', 'BUYER@example.com');
  EXCEPTION WHEN unique_violation THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'two unlinked customers with one email were accepted'; END IF;
  INSERT INTO public.customers (company_id, name, mobile, gstin) VALUES (c, 'GST Buyer', '9000000003', '29ABCDE1234F1Z5');
  failed := false;
  BEGIN
    INSERT INTO public.customers (company_id, name, mobile, gstin) VALUES (c, 'GST Buyer Two', '9000000004', '29 abcde1234f1z5');
  EXCEPTION WHEN unique_violation THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'two unlinked customers with one GSTIN were accepted'; END IF;
  INSERT INTO public.customers (company_id, name, mobile) VALUES (c, 'Buyer', '9000000001');
  RAISE NOTICE 'PASS customers    unlinked email/GSTIN unique; same name and mobile still allowed';

  -- ── customers: a contact-linked customer may share an email with an unlinked booking buyer ─────────────
  INSERT INTO public.parties (company_id, name, email, is_customer) VALUES (c, 'Linked Customer', 'linked@example.com', true) RETURNING id INTO party;
  INSERT INTO public.customers (company_id, name, mobile, email) VALUES (c, 'Booking Buyer', '9000000005', 'linked@example.com');
  INSERT INTO public.customers (company_id, name, mobile, email, party_id) VALUES (c, 'Linked Customer', '9000000006', 'linked@example.com', party);
  RAISE NOTICE 'PASS customers    a contact-linked customer is not blocked by an unlinked record with the same email';

  RAISE NOTICE 'ALL 0054 CHECKS PASSED';
END $$;

ROLLBACK;
