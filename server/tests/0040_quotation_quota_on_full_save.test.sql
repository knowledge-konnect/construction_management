-- Behavioural tests for migration 0040. Run against a scratch database:
--   psql -d <scratch_db> -v ON_ERROR_STOP=1 -f server/tests/0040_quotation_quota_on_full_save.test.sql
-- Everything runs inside a transaction that is rolled back at the end.
BEGIN;
SET client_min_messages = notice;

DO $$
DECLARE
  u uuid;
  free_company uuid;
  paid_company uuid;
  draft_id uuid := gen_random_uuid();
  second_id uuid := gen_random_uuid();
  third_id uuid := gen_random_uuid();
  fourth_id uuid := gen_random_uuid();
  paid_id uuid := gen_random_uuid();
  payload jsonb;
  result jsonb;
  usage_count integer;
  raised_limit boolean;
  v_sqlstate text;
BEGIN
  INSERT INTO public.users (email, password_hash)
  VALUES ('quota-test-' || gen_random_uuid() || '@example.test', 'x')
  RETURNING id INTO u;

  INSERT INTO public.companies (owner_id, name)
  VALUES (u, 'Quota Test Free')
  RETURNING id INTO free_company;
  INSERT INTO public.company_settings (company_id, quotation_prefix)
  VALUES (free_company, 'TEST/QTN');
  INSERT INTO public.company_subscriptions (company_id, plan, status)
  VALUES (free_company, 'free', 'active');

  payload := jsonb_build_object(
    'id', draft_id,
    'status', 'Draft',
    'quotation_date', '2026-12-16',
    'valid_until', '2027-01-15',
    'project_name', 'Quota test project',
    'discount_type', 'None',
    'discount_value', 0,
    'sections', '[]'::jsonb,
    'payment_schedule', '[]'::jsonb
  );

  -- Draft autosaves do not use a quota slot.
  result := public.save_quotation(free_company, payload);
  SELECT COALESCE(quotation_count, 0) INTO usage_count
  FROM public.company_quotation_usage
  WHERE company_id = free_company
    AND usage_year = extract(year FROM now() AT TIME ZONE 'UTC')::integer
    AND usage_month = extract(month FROM now() AT TIME ZONE 'UTC')::integer;
  IF COALESCE(usage_count, 0) <> 0 THEN RAISE EXCEPTION 'draft save consumed a quota slot'; END IF;

  -- The first full/customer-facing save consumes one slot, not each later save.
  result := public.save_quotation(free_company, payload || jsonb_build_object('status', 'Generated'), 1);
  SELECT quotation_count INTO usage_count FROM public.company_quotation_usage WHERE company_id = free_company
    AND usage_year = extract(year FROM now() AT TIME ZONE 'UTC')::integer
    AND usage_month = extract(month FROM now() AT TIME ZONE 'UTC')::integer;
  IF usage_count <> 1 THEN RAISE EXCEPTION 'first generated save should count once; got %', usage_count; END IF;

  result := public.save_quotation(free_company, payload || jsonb_build_object('status', 'Draft'), 2);
  result := public.save_quotation(free_company, payload || jsonb_build_object('status', 'Generated'), 3);
  SELECT quotation_count INTO usage_count FROM public.company_quotation_usage WHERE company_id = free_company
    AND usage_year = extract(year FROM now() AT TIME ZONE 'UTC')::integer
    AND usage_month = extract(month FROM now() AT TIME ZONE 'UTC')::integer;
  IF usage_count <> 1 THEN RAISE EXCEPTION 'reissuing the same quotation consumed another slot'; END IF;

  -- Two more full quotations reach the monthly limit.
  PERFORM public.save_quotation(free_company, payload || jsonb_build_object('id', second_id, 'status', 'Generated'));
  PERFORM public.save_quotation(free_company, payload || jsonb_build_object('id', third_id, 'status', 'Generated'));
  PERFORM public.save_quotation(free_company, payload || jsonb_build_object('id', fourth_id, 'status', 'Draft'));

  -- At the limit, an incomplete/new draft remains saveable, but issuing it fails atomically.
  raised_limit := false;
  BEGIN
    PERFORM public.save_quotation(free_company, payload || jsonb_build_object('id', fourth_id, 'status', 'Generated'), 1);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    raised_limit := v_sqlstate = 'P0403';
  END;
  IF NOT raised_limit THEN RAISE EXCEPTION 'full quotation was not rejected at the limit'; END IF;
  IF (SELECT status FROM public.documents WHERE id = fourth_id) <> 'Draft' THEN
    RAISE EXCEPTION 'rejected full save changed the draft status';
  END IF;
  SELECT quotation_count INTO usage_count FROM public.company_quotation_usage WHERE company_id = free_company
    AND usage_year = extract(year FROM now() AT TIME ZONE 'UTC')::integer
    AND usage_month = extract(month FROM now() AT TIME ZONE 'UTC')::integer;
  IF usage_count <> 3 THEN RAISE EXCEPTION 'failed full save changed quota usage'; END IF;

  -- Paid companies are unlimited but still stamp the document to prevent a later downgrade charging it.
  INSERT INTO public.companies (owner_id, name)
  VALUES (u, 'Quota Test Paid')
  RETURNING id INTO paid_company;
  INSERT INTO public.company_settings (company_id, quotation_prefix)
  VALUES (paid_company, 'TEST/PAID');
  INSERT INTO public.company_subscriptions (company_id, plan, status)
  VALUES (paid_company, 'paid', 'active');
  PERFORM public.save_quotation(paid_company, payload || jsonb_build_object('id', paid_id, 'status', 'Generated'));
  IF (SELECT quota_counted_at FROM public.documents WHERE id = paid_id) IS NULL THEN
    RAISE EXCEPTION 'paid full quotation was not marked as already evaluated';
  END IF;
  IF EXISTS (SELECT 1 FROM public.company_quotation_usage WHERE company_id = paid_company) THEN
    RAISE EXCEPTION 'paid full quotation unexpectedly consumed a free-plan slot';
  END IF;

  RAISE NOTICE 'ALL QUOTATION QUOTA TESTS PASSED';
END $$;

ROLLBACK;
