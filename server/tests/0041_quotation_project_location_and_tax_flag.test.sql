-- Behavioural tests for 0041. Run against a scratch/test database only:
--   psql -d <scratch_db> -v ON_ERROR_STOP=1 -f server/tests/0041_quotation_project_location_and_tax_flag.test.sql
-- Everything runs inside a transaction that is rolled back at the end.
BEGIN;
SET client_min_messages = notice;

DO $$
DECLARE
  u uuid; c uuid;
  q uuid := gen_random_uuid();
  payload jsonb; r jsonb;
BEGIN
  INSERT INTO public.users (email, password_hash) VALUES ('t-' || gen_random_uuid() || '@x.com', 'x') RETURNING id INTO u;
  INSERT INTO public.companies (owner_id, name) VALUES (u, 'Test Builders') RETURNING id INTO c;
  INSERT INTO public.company_settings (company_id, quotation_prefix) VALUES (c, 'DOC/QTN');

  payload := jsonb_build_object(
    'id', q, 'status', 'Draft', 'quotation_date', '2026-12-15', 'valid_until', '2027-01-14',
    'project_name', 'Home', 'project_city', '  Visakhapatnam ', 'project_state', 'Andhra Pradesh',
    'tax_applicable', true, 'tax_name', 'GST', 'tax_percentage', 0,
    'sections', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'section_name', 'Civil', 'display_order', 0,
      'items', jsonb_build_array(jsonb_build_object('description', 'Foundation', 'quantity', 2, 'rate', 1000, 'display_order', 0)))));

  -- 1. city/state are stored (trimmed) and tax switched on at 0% is stored as applicable
  r := public.save_quotation(c, payload);
  IF (SELECT project_city || '|' || project_state FROM public.documents WHERE id = q) <> 'Visakhapatnam|Andhra Pradesh' THEN
    RAISE EXCEPTION 'project city/state not stored'; END IF;
  IF NOT (SELECT tax_applicable FROM public.documents WHERE id = q) THEN RAISE EXCEPTION 'tax flag not stored at 0%%'; END IF;
  IF (r->>'grand_total')::numeric <> 2000 THEN RAISE EXCEPTION 'totals changed: %', r->>'grand_total'; END IF;
  RAISE NOTICE 'PASS 1  city/state stored, tax applicable at 0%% stored, totals unchanged';

  -- 2. an update with blank city and tax off clears them; optimistic versioning still applies
  r := public.save_quotation(c, payload || jsonb_build_object('project_city', '', 'project_state', '', 'tax_applicable', false), 1);
  IF (SELECT project_city IS NULL AND project_state IS NULL AND NOT tax_applicable FROM public.documents WHERE id = q) IS NOT TRUE THEN
    RAISE EXCEPTION 'blank city/state or tax-off not stored'; END IF;
  IF (r->>'version')::int <> 2 THEN RAISE EXCEPTION 'version %', r->>'version'; END IF;
  BEGIN
    PERFORM public.save_quotation(c, payload, 1);
    RAISE EXCEPTION 'stale save was accepted';
  EXCEPTION WHEN SQLSTATE '40001' THEN NULL;
  END;
  RAISE NOTICE 'PASS 2  blank values stored as null, stale version still rejected';
END $$;

ROLLBACK;
