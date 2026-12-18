-- Behavioural tests for 0042. Run against a scratch/test database only:
--   psql -d <scratch_db> -v ON_ERROR_STOP=1 -f server/tests/0042_quotation_status_rules_and_number_override.test.sql
-- Everything runs inside a transaction that is rolled back at the end.
BEGIN;
SET client_min_messages = notice;

DO $$
DECLARE
  u uuid; c uuid;
  qa uuid := gen_random_uuid(); qb uuid := gen_random_uuid(); qc uuid := gen_random_uuid(); qd uuid := gen_random_uuid();
  ra jsonb; rb jsonb; rc jsonb; payload jsonb; second_number text; code text;
BEGIN
  INSERT INTO public.users (email, password_hash) VALUES ('t-' || gen_random_uuid() || '@x.com', 'x') RETURNING id INTO u;
  INSERT INTO public.companies (owner_id, name) VALUES (u, 'Test Builders') RETURNING id INTO c;
  INSERT INTO public.company_settings (company_id, quotation_prefix) VALUES (c, 'DOC/QTN');

  payload := jsonb_build_object('status', 'Draft', 'quotation_date', '2026-12-15', 'valid_until', '2027-01-14', 'project_name', 'Home',
    'sections', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'section_name', 'Civil', 'display_order', 0,
      'items', jsonb_build_array(jsonb_build_object('description', 'Foundation', 'quantity', 1, 'rate', 1000, 'display_order', 0)))));

  -- 1. first automatic number ends in /001
  ra := public.save_quotation(c, payload || jsonb_build_object('id', qa));
  IF ra->>'document_number' !~ '/001$' THEN RAISE EXCEPTION 'first number %', ra->>'document_number'; END IF;

  -- 2. a typed number is used as-is on a new quotation and does not advance the sequence
  second_number := regexp_replace(ra->>'document_number', '/001$', '/002');
  rb := public.save_quotation(c, payload || jsonb_build_object('id', qb, 'number_override', second_number));
  IF rb->>'document_number' <> second_number THEN RAISE EXCEPTION 'override not used: %', rb->>'document_number'; END IF;
  RAISE NOTICE 'PASS 2  typed number used on a new quotation';

  -- 3. the next automatic number skips the one that is already taken (002) and takes 003
  rc := public.save_quotation(c, payload || jsonb_build_object('id', qc));
  IF rc->>'document_number' !~ '/003$' THEN RAISE EXCEPTION 'allocator did not skip: %', rc->>'document_number'; END IF;
  RAISE NOTICE 'PASS 3  automatic allocation skips a number taken by hand';

  -- 4. a duplicate typed number is refused by the unique constraint
  BEGIN
    PERFORM public.save_quotation(c, payload || jsonb_build_object('id', qd, 'number_override', ra->>'document_number'));
    RAISE EXCEPTION 'duplicate number was accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  RAISE NOTICE 'PASS 4  duplicate typed number refused';

  -- 5. an existing quotation can be renumbered; the version still moves forward
  rb := public.save_quotation(c, payload || jsonb_build_object('id', qb, 'number_override', 'MANUAL-7'), 1);
  IF rb->>'document_number' <> 'MANUAL-7' OR (rb->>'version')::int <> 2 THEN RAISE EXCEPTION 'renumber failed: %', rb; END IF;
  -- without an override the stored number is kept
  rb := public.save_quotation(c, payload || jsonb_build_object('id', qb), 2);
  IF rb->>'document_number' <> 'MANUAL-7' THEN RAISE EXCEPTION 'number changed without override'; END IF;
  RAISE NOTICE 'PASS 5  renumbering an existing quotation';

  -- 6. acceptance date and note are kept only for Accepted (date, note) and Rejected (note)
  PERFORM public.save_quotation(c, payload || jsonb_build_object('id', qa, 'status', 'Accepted', 'accepted_at', '2026-12-17', 'status_note', 'Signed'), 1);
  IF (SELECT accepted_at::text || '|' || status_note FROM public.documents WHERE id = qa) <> '2026-12-17|Signed' THEN
    RAISE EXCEPTION 'accepted fields not stored'; END IF;
  PERFORM public.save_quotation(c, payload || jsonb_build_object('id', qa, 'status', 'Sent', 'accepted_at', '2026-12-17', 'status_note', 'Signed'), 2);
  IF (SELECT accepted_at IS NULL AND status_note IS NULL FROM public.documents WHERE id = qa) IS NOT TRUE THEN
    RAISE EXCEPTION 'accepted fields not cleared when status changed'; END IF;
  PERFORM public.save_quotation(c, payload || jsonb_build_object('id', qa, 'status', 'Rejected', 'accepted_at', '2026-12-17', 'status_note', 'Too costly'), 3);
  IF (SELECT accepted_at IS NULL AND status_note = 'Too costly' FROM public.documents WHERE id = qa) IS NOT TRUE THEN
    RAISE EXCEPTION 'rejection reason not stored'; END IF;
  RAISE NOTICE 'PASS 6  acceptance and rejection fields follow the status';
END $$;

ROLLBACK;
