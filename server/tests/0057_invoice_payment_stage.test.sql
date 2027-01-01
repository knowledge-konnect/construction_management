-- Behavioural tests for 0057. Run against a scratch/test database only, AFTER migration 0057 is applied:
--   psql -d <scratch_db> -v ON_ERROR_STOP=1 -f server/tests/0057_invoice_payment_stage.test.sql
-- Runs inside a transaction that is rolled back at the end. Each block prints PASS or raises.
BEGIN;
SET client_min_messages = notice;
DO $$
DECLARE
  u uuid; c uuid; cust uuid; doc uuid; stage uuid; first uuid; failed boolean := false;
  items jsonb := '[{"description":"Advance","quantity":1,"rate":100}]';
BEGIN
  INSERT INTO public.users (email, password_hash) VALUES ('t-' || gen_random_uuid() || '@x.com', 'x') RETURNING id INTO u;
  INSERT INTO public.companies (owner_id, name) VALUES (u, 'Test Builders') RETURNING id INTO c;
  INSERT INTO public.customers (company_id, name) VALUES (c, 'Ravi') RETURNING id INTO cust;
  INSERT INTO public.documents (company_id, document_type, document_number, customer_id) VALUES (c, 'Quotation', 'Q1', cust) RETURNING id INTO doc;
  INSERT INTO public.payment_schedules (document_id, stage_name, percentage, amount) VALUES (doc, 'Advance', 100, 100) RETURNING id INTO stage;

  first := public.create_invoice_with_items(jsonb_build_object('company_id', c, 'customer_id', cust, 'invoice_number', 'I1', 'status', 'Issued', 'grand_total', 100, 'payment_schedule_id', stage), items);
  IF (SELECT payment_schedule_id FROM public.invoices WHERE id = first) IS DISTINCT FROM stage THEN RAISE EXCEPTION 'the payment stage was not saved'; END IF;
  RAISE NOTICE 'PASS the invoice keeps its payment stage';

  BEGIN
    PERFORM public.create_invoice_with_items(jsonb_build_object('company_id', c, 'customer_id', cust, 'invoice_number', 'I2', 'payment_schedule_id', stage), items);
  EXCEPTION WHEN unique_violation THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'a payment stage was invoiced twice'; END IF;
  RAISE NOTICE 'PASS a payment stage has one live invoice';

  UPDATE public.invoices SET status = 'Cancelled' WHERE id = first;
  PERFORM public.create_invoice_with_items(jsonb_build_object('company_id', c, 'customer_id', cust, 'invoice_number', 'I3', 'payment_schedule_id', stage), items);
  PERFORM public.create_invoice_with_items(jsonb_build_object('company_id', c, 'customer_id', cust, 'invoice_number', 'I4'), items);
  PERFORM public.create_invoice_with_items(jsonb_build_object('company_id', c, 'customer_id', cust, 'invoice_number', 'I5'), items);
  RAISE NOTICE 'PASS a cancelled invoice frees the stage, and invoices without a stage are not limited';
END $$;
ROLLBACK;
