-- Behavioural tests for 0043. Run against a scratch/test database only:
--   psql -d <scratch_db> -v ON_ERROR_STOP=1 -f server/tests/0043_quotation_lock_and_revisions.test.sql
-- Runs inside a transaction that is rolled back at the end.
BEGIN;
SET client_min_messages = notice;

DO $$
DECLARE
  u uuid; c uuid;
  qa uuid := gen_random_uuid(); r1 uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); r3 uuid := gen_random_uuid();
  draft uuid := gen_random_uuid();
  payload jsonb; res jsonb; used int; ok boolean;
BEGIN
  INSERT INTO public.users (email, password_hash) VALUES ('t-' || gen_random_uuid() || '@x.com', 'x') RETURNING id INTO u;
  INSERT INTO public.companies (owner_id, name) VALUES (u, 'Test Builders') RETURNING id INTO c;
  INSERT INTO public.company_settings (company_id, quotation_prefix) VALUES (c, 'DOC/QTN');

  payload := jsonb_build_object('quotation_date', '2026-12-15', 'valid_until', '2027-01-14', 'project_name', 'Home',
    'sections', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'section_name', 'Civil', 'display_order', 0,
      'items', jsonb_build_array(jsonb_build_object('description', 'Foundation', 'quantity', 1, 'rate', 1000, 'display_order', 0)))));

  -- original: Generated (counts once), then Accepted
  PERFORM public.save_quotation(c, payload || jsonb_build_object('id', qa, 'status', 'Generated'));
  PERFORM public.save_quotation(c, payload || jsonb_build_object('id', qa, 'status', 'Accepted'), 1);
  SELECT quotation_count INTO used FROM public.company_quotation_usage WHERE company_id = c;
  IF used <> 1 THEN RAISE EXCEPTION 'expected 1 counted quotation, got %', used; END IF;

  -- 1. accepted stays locked
  BEGIN
    PERFORM public.save_quotation(c, payload || jsonb_build_object('id', qa, 'status', 'Accepted'), 2);
    RAISE EXCEPTION 'locked quotation was saved';
  EXCEPTION WHEN SQLSTATE 'P0410' THEN NULL; END;
  RAISE NOTICE 'PASS 1  accepted quotation is locked';

  -- 2. a revision is a new draft with its own number and revision_number 2, and uses no quota
  res := public.save_quotation(c, payload || jsonb_build_object('id', r1, 'status', 'Draft', 'revision_of', qa));
  IF res->>'document_number' = (SELECT document_number FROM public.documents WHERE id = qa) THEN RAISE EXCEPTION 'revision reused the number'; END IF;
  IF (SELECT revision_number FROM public.documents WHERE id = r1) <> 2 THEN RAISE EXCEPTION 'revision number'; END IF;
  PERFORM public.save_quotation(c, payload || jsonb_build_object('id', r1, 'status', 'Generated', 'revision_of', qa), 1);
  SELECT quotation_count INTO used FROM public.company_quotation_usage WHERE company_id = c;
  IF used <> 1 OR (SELECT quota_counted_at FROM public.documents WHERE id = r1) IS NOT NULL THEN RAISE EXCEPTION 'revision used quota (count %)', used; END IF;
  RAISE NOTICE 'PASS 2  revision created without using quota';

  -- 3. only one revision in progress at a time
  BEGIN
    PERFORM public.save_quotation(c, payload || jsonb_build_object('id', r2, 'status', 'Draft', 'revision_of', qa));
    RAISE EXCEPTION 'second open revision was accepted';
  EXCEPTION WHEN SQLSTATE 'P0409' THEN NULL; END;
  RAISE NOTICE 'PASS 3  one open revision per accepted quotation';

  -- 4. a revision can only be started from an Accepted quotation of the same company
  PERFORM public.save_quotation(c, payload || jsonb_build_object('id', draft, 'status', 'Draft'));
  BEGIN
    PERFORM public.save_quotation(c, payload || jsonb_build_object('id', r3, 'status', 'Draft', 'revision_of', draft));
    RAISE EXCEPTION 'revision of a draft was accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  RAISE NOTICE 'PASS 4  only accepted quotations can be revised';

  -- 5. the revision, once Accepted, can itself be revised (revision_number 3), after the first one is finished
  PERFORM public.save_quotation(c, payload || jsonb_build_object('id', r1, 'status', 'Accepted'), 2);
  res := public.save_quotation(c, payload || jsonb_build_object('id', r3, 'status', 'Draft', 'revision_of', r1));
  IF (SELECT revision_number FROM public.documents WHERE id = r3) <> 3 THEN RAISE EXCEPTION 'second-level revision number'; END IF;
  RAISE NOTICE 'PASS 5  revision of a revision';

  -- 6. revision_of cannot be changed on an existing row
  PERFORM public.save_quotation(c, payload || jsonb_build_object('id', r3, 'status', 'Draft', 'revision_of', qa), 1);
  IF (SELECT revision_of FROM public.documents WHERE id = r3) <> r1 THEN RAISE EXCEPTION 'revision_of was rewritten'; END IF;
  RAISE NOTICE 'PASS 6  revision link is permanent';
END $$;

ROLLBACK;
