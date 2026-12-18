-- Behavioural tests for 0050. Run against a scratch/test database only (NOT run yet):
--   psql -d <scratch_db> -v ON_ERROR_STOP=1 -f server/tests/0050_finance_integrity_guards.test.sql
-- Runs inside a transaction that is rolled back at the end.
BEGIN;
SET client_min_messages = notice;

DO $$
DECLARE
  u uuid; c uuid; c1 uuid; c2 uuid; p1 uuid; p2 uuid; inv uuid; rc_ok uuid; rc_nocust uuid; rc_other uuid; rc_p2 uuid;
  ex uuid; pay uuid; v text; n integer; inv2 uuid;
BEGIN
  INSERT INTO public.users (email, password_hash) VALUES ('t-' || gen_random_uuid() || '@x.com', 'x') RETURNING id INTO u;
  INSERT INTO public.companies (owner_id, name) VALUES (u, 'Test Builders') RETURNING id INTO c;
  INSERT INTO public.customers (company_id, name) VALUES (c, 'One') RETURNING id INTO c1;
  INSERT INTO public.customers (company_id, name) VALUES (c, 'Two') RETURNING id INTO c2;
  INSERT INTO public.projects (company_id, project_number, name, business_model) VALUES (c, 'P1', 'A', 'contract_construction') RETURNING id INTO p1;
  INSERT INTO public.projects (company_id, project_number, name, business_model) VALUES (c, 'P2', 'B', 'contract_construction') RETURNING id INTO p2;
  INSERT INTO public.invoices (company_id, project_id, customer_id, invoice_number, status, grand_total)
  VALUES (c, p1, c1, 'INV-1', 'Issued', 1000) RETURNING id INTO inv;
  INSERT INTO public.project_receipts (company_id, project_id, customer_id, receipt_number, amount, payment_method)
  VALUES (c, p1, c1, 'R-1', 500, 'cash') RETURNING id INTO rc_ok;
  INSERT INTO public.project_receipts (company_id, project_id, customer_id, receipt_number, amount, payment_method)
  VALUES (c, p1, NULL, 'R-2', 500, 'cash') RETURNING id INTO rc_nocust;
  INSERT INTO public.project_receipts (company_id, project_id, customer_id, receipt_number, amount, payment_method)
  VALUES (c, p1, c2, 'R-3', 500, 'cash') RETURNING id INTO rc_other;
  INSERT INTO public.project_receipts (company_id, project_id, customer_id, receipt_number, amount, payment_method)
  VALUES (c, p2, c1, 'R-4', 500, 'cash') RETURNING id INTO rc_p2;

  -- A. allocation scope
  BEGIN
    INSERT INTO public.payment_allocations (company_id, invoice_id, receipt_id, allocated_amount) VALUES (c, inv, rc_nocust, 100);
    RAISE EXCEPTION 'receipt with no customer was applied';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Add the customer%' THEN RAISE; END IF; END;
  BEGIN
    INSERT INTO public.payment_allocations (company_id, invoice_id, receipt_id, allocated_amount) VALUES (c, inv, rc_other, 100);
    RAISE EXCEPTION 'other customer receipt was applied';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%different customer%' THEN RAISE; END IF; END;
  BEGIN
    INSERT INTO public.payment_allocations (company_id, invoice_id, receipt_id, allocated_amount) VALUES (c, inv, rc_p2, 100);
    RAISE EXCEPTION 'other project receipt was applied';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%different project%' THEN RAISE; END IF; END;
  INSERT INTO public.payment_allocations (company_id, invoice_id, receipt_id, allocated_amount) VALUES (c, inv, rc_ok, 100);
  RAISE NOTICE 'PASS A  allocation scope enforced; valid allocation accepted';

  -- B. allocated scope frozen
  BEGIN
    UPDATE public.project_receipts SET customer_id = c2 WHERE id = rc_ok;
    RAISE EXCEPTION 'allocated receipt customer changed';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%cannot change while it has payment allocations%' THEN RAISE; END IF; END;
  BEGIN
    UPDATE public.invoices SET project_id = p2 WHERE id = inv;
    RAISE EXCEPTION 'allocated invoice project changed';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%cannot change while it has payment allocations%' THEN RAISE; END IF; END;
  UPDATE public.project_receipts SET customer_id = c2 WHERE id = rc_other;  -- unallocated: allowed
  RAISE NOTICE 'PASS B  allocated scope frozen; unallocated still editable';

  -- C. supplier bill status follows payments
  INSERT INTO public.project_expenses (company_id, project_id, category, description, bill_amount, expense_type, status)
  VALUES (c, p1, 'General', 'Cement', 1000, 'supplier_bill', 'paid') RETURNING id INTO ex;
  SELECT status INTO v FROM public.project_expenses WHERE id = ex;
  IF v <> 'unpaid' THEN RAISE EXCEPTION 'new bill with no payments should be unpaid, is %', v; END IF;
  INSERT INTO public.project_expense_payments (project_expense_id, company_id, amount, payment_method) VALUES (ex, c, 400, 'cash') RETURNING id INTO pay;
  SELECT status INTO v FROM public.project_expenses WHERE id = ex;
  IF v <> 'partially_paid' THEN RAISE EXCEPTION 'expected partially_paid, is %', v; END IF;
  INSERT INTO public.project_expense_payments (project_expense_id, company_id, amount, payment_method) VALUES (ex, c, 600, 'cash');
  SELECT status INTO v FROM public.project_expenses WHERE id = ex;
  IF v <> 'paid' THEN RAISE EXCEPTION 'expected paid, is %', v; END IF;
  UPDATE public.project_expense_payments SET voided_at = now() WHERE id = pay;
  SELECT status INTO v FROM public.project_expenses WHERE id = ex;
  IF v <> 'partially_paid' THEN RAISE EXCEPTION 'expected partially_paid after void, is %', v; END IF;
  UPDATE public.project_expenses SET status = 'paid' WHERE id = ex;  -- a manual wrong status is corrected
  SELECT status INTO v FROM public.project_expenses WHERE id = ex;
  IF v <> 'partially_paid' THEN RAISE EXCEPTION 'manual status not corrected, is %', v; END IF;
  RAISE NOTICE 'PASS C  supplier bill status derived from payments';

  -- D. invoice save is atomic
  inv2 := public.create_invoice_with_items(
    jsonb_build_object('company_id', c, 'customer_id', c1, 'invoice_number', 'INV-2', 'subtotal', 200, 'grand_total', 200),
    '[{"description":"Item A","quantity":2,"rate":100,"total_amount":200}]'::jsonb);
  SELECT count(*) INTO n FROM public.invoice_items WHERE invoice_id = inv2;
  IF n <> 1 THEN RAISE EXCEPTION 'expected 1 item, got %', n; END IF;
  BEGIN  -- duplicate number: nothing is left behind
    PERFORM public.create_invoice_with_items(
      jsonb_build_object('company_id', c, 'customer_id', c1, 'invoice_number', 'INV-2', 'grand_total', 10),
      '[{"description":"X","quantity":1,"rate":10,"total_amount":10}]'::jsonb);
    RAISE EXCEPTION 'duplicate invoice number accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  SELECT count(*) INTO n FROM public.invoices WHERE company_id = c AND invoice_number = 'INV-2';
  IF n <> 1 THEN RAISE EXCEPTION 'duplicate left a row behind'; END IF;
  BEGIN  -- a bad item (quantity 0 violates the check) rolls the update back, old items stay
    PERFORM public.update_invoice_with_items(c, inv2, '{"notes":"changed"}'::jsonb,
      '[{"description":"Bad","quantity":0,"rate":1,"total_amount":1}]'::jsonb);
    RAISE EXCEPTION 'bad item accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  SELECT count(*) INTO n FROM public.invoice_items WHERE invoice_id = inv2 AND description = 'Item A';
  IF n <> 1 THEN RAISE EXCEPTION 'old items lost after failed update'; END IF;
  IF (SELECT notes FROM public.invoices WHERE id = inv2) IS NOT NULL THEN RAISE EXCEPTION 'failed update was kept'; END IF;
  PERFORM public.update_invoice_with_items(c, inv2, '{"notes":"changed","grand_total":300}'::jsonb,
    '[{"description":"New","quantity":1,"rate":300,"total_amount":300}]'::jsonb);
  IF (SELECT count(*) FROM public.invoice_items WHERE invoice_id = inv2 AND description = 'New') <> 1 THEN RAISE EXCEPTION 'items not replaced'; END IF;
  BEGIN  -- issued invoices are read-only
    PERFORM public.update_invoice_with_items(c, inv, '{"notes":"x"}'::jsonb, NULL);
    RAISE EXCEPTION 'issued invoice edited';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  RAISE NOTICE 'PASS D  invoice create/update are atomic and draft-only';
END $$;

-- Extra cases: cross-project company-level receipts, existing triggers, payment paths, repair, privileges.
DO $$
DECLARE
  u uuid; c uuid; c1 uuid; p1 uuid; p2 uuid; inv_p2 uuid; inv_co uuid; rc_co uuid; rc_p1 uuid;
  ex uuid; ex2 uuid; direct uuid; pay1 uuid; pay2 uuid; v text; n integer; invx uuid; touched integer;
BEGIN
  INSERT INTO public.users (email, password_hash) VALUES ('t-' || gen_random_uuid() || '@x.com', 'x') RETURNING id INTO u;
  INSERT INTO public.companies (owner_id, name) VALUES (u, 'Test Builders') RETURNING id INTO c;
  INSERT INTO public.customers (company_id, name) VALUES (c, 'One') RETURNING id INTO c1;
  INSERT INTO public.projects (company_id, project_number, name, business_model) VALUES (c, 'P1', 'A', 'contract_construction') RETURNING id INTO p1;
  INSERT INTO public.projects (company_id, project_number, name, business_model) VALUES (c, 'P2', 'B', 'property_development') RETURNING id INTO p2;
  INSERT INTO public.invoices (company_id, project_id, customer_id, invoice_number, status, grand_total) VALUES (c, p2, c1, 'X-1', 'Issued', 1000) RETURNING id INTO inv_p2;
  INSERT INTO public.invoices (company_id, project_id, customer_id, invoice_number, status, grand_total) VALUES (c, NULL, c1, 'X-2', 'Issued', 1000) RETURNING id INTO inv_co;
  INSERT INTO public.project_receipts (company_id, project_id, customer_id, receipt_number, amount, payment_method) VALUES (c, NULL, c1, 'XR-1', 900, 'cash') RETURNING id INTO rc_co;
  INSERT INTO public.project_receipts (company_id, project_id, customer_id, receipt_number, amount, payment_method) VALUES (c, p1, c1, 'XR-2', 900, 'cash') RETURNING id INTO rc_p1;

  -- company-level receipt pays invoices of any project, and a company-level invoice
  INSERT INTO public.payment_allocations (company_id, invoice_id, receipt_id, allocated_amount) VALUES (c, inv_p2, rc_co, 300);
  INSERT INTO public.payment_allocations (company_id, invoice_id, receipt_id, allocated_amount) VALUES (c, inv_co, rc_co, 300);
  -- a project receipt may pay a company-level invoice but not another project's invoice
  INSERT INTO public.payment_allocations (company_id, invoice_id, receipt_id, allocated_amount) VALUES (c, inv_co, rc_p1, 100);
  BEGIN
    INSERT INTO public.payment_allocations (company_id, invoice_id, receipt_id, allocated_amount) VALUES (c, inv_p2, rc_p1, 100);
    RAISE EXCEPTION 'project receipt paid another project invoice';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%different project%' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS E1  company-level receipts cross projects; project receipts stay in their project';

  -- the existing balance triggers still run: overpaying the receipt and the invoice is refused
  BEGIN
    INSERT INTO public.payment_allocations (company_id, invoice_id, receipt_id, allocated_amount) VALUES (c, inv_p2, rc_co, 400);
    RAISE EXCEPTION 'receipt overallocated';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Allocation exceeds the receipt balance%' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS E2  existing balance trigger still enforces amounts';

  -- an allocation cannot be moved to a receipt of another scope
  BEGIN
    UPDATE public.payment_allocations SET receipt_id = rc_p1 WHERE invoice_id = inv_p2;
    RAISE EXCEPTION 'allocation moved to another project receipt';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%different project%' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS E3  allocation re-pointing is checked';

  -- supplier bill paths
  INSERT INTO public.project_expenses (company_id, project_id, category, description, bill_amount, expense_type, status)
  VALUES (c, p1, 'General', 'Steel', 1000, 'supplier_bill', 'unpaid') RETURNING id INTO ex;
  INSERT INTO public.project_expenses (company_id, project_id, category, description, bill_amount, expense_type, status)
  VALUES (c, p1, 'General', 'Steel 2', 1000, 'supplier_bill', 'unpaid') RETURNING id INTO ex2;
  INSERT INTO public.project_expenses (company_id, project_id, category, description, bill_amount, expense_type, status)
  VALUES (c, p1, 'General', 'Site tea', 50, 'direct', 'paid') RETURNING id INTO direct;
  SELECT status INTO v FROM public.project_expenses WHERE id = direct;
  IF v <> 'paid' THEN RAISE EXCEPTION 'direct expense status was changed to %', v; END IF;

  INSERT INTO public.project_expense_payments (project_expense_id, company_id, amount, payment_method) VALUES (ex, c, 300, 'cash') RETURNING id INTO pay1;
  INSERT INTO public.project_expense_payments (project_expense_id, company_id, amount, payment_method) VALUES (ex, c, 200, 'cash') RETURNING id INTO pay2;
  UPDATE public.project_expense_payments SET amount = 700 WHERE id = pay2;
  SELECT status INTO v FROM public.project_expenses WHERE id = ex;
  IF v <> 'paid' THEN RAISE EXCEPTION 'amount edit not reflected, is %', v; END IF;
  UPDATE public.project_expense_payments SET project_expense_id = ex2 WHERE id = pay2;  -- moved to another bill
  SELECT status INTO v FROM public.project_expenses WHERE id = ex;
  IF v <> 'partially_paid' THEN RAISE EXCEPTION 'old bill not refreshed after move, is %', v; END IF;
  SELECT status INTO v FROM public.project_expenses WHERE id = ex2;
  IF v <> 'partially_paid' THEN RAISE EXCEPTION 'new bill not refreshed after move, is %', v; END IF;
  DELETE FROM public.project_expense_payments WHERE id = pay1;
  SELECT status INTO v FROM public.project_expenses WHERE id = ex;
  IF v <> 'unpaid' THEN RAISE EXCEPTION 'delete not reflected, is %', v; END IF;
  RAISE NOTICE 'PASS F1  update, move, delete and void of payments refresh the bill status';

  -- existing guards: overpayment, bill below payments, void with payments
  BEGIN
    INSERT INTO public.project_expense_payments (project_expense_id, company_id, amount, payment_method) VALUES (ex2, c, 400, 'cash');
    RAISE EXCEPTION 'overpayment accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%exceed%' AND SQLERRM NOT LIKE '%outstanding%' AND SQLERRM NOT LIKE '%balance%' THEN RAISE; END IF; END;
  BEGIN
    UPDATE public.project_expenses SET bill_amount = 500 WHERE id = ex2;
    RAISE EXCEPTION 'bill lowered below its payments';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Bill amount cannot be lower%' THEN RAISE; END IF; END;
  BEGIN
    UPDATE public.project_expenses SET status = 'void', voided_at = now() WHERE id = ex2;
    RAISE EXCEPTION 'bill with payments voided';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%cannot be voided%' THEN RAISE; END IF; END;
  UPDATE public.project_expenses SET bill_amount = 2000 WHERE id = ex2;  -- raising the amount makes it partially paid
  SELECT status INTO v FROM public.project_expenses WHERE id = ex2;
  IF v <> 'partially_paid' THEN RAISE EXCEPTION 'raised amount, status is %', v; END IF;
  UPDATE public.project_expense_payments SET voided_at = now() WHERE project_expense_id = ex2;
  UPDATE public.project_expenses SET status = 'void', voided_at = now() WHERE id = ex2;
  SELECT status INTO v FROM public.project_expenses WHERE id = ex2;
  IF v <> 'void' THEN RAISE EXCEPTION 'void bill status changed to %', v; END IF;
  RAISE NOTICE 'PASS F2  existing payment/bill guards still fire; void stays void';

  -- repair: only a supplier bill whose status disagrees is touched
  ALTER TABLE public.project_expenses DISABLE TRIGGER USER;
  INSERT INTO public.project_expenses (company_id, project_id, category, description, bill_amount, expense_type, status)
  VALUES (c, p1, 'General', 'Bad paid', 500, 'supplier_bill', 'paid') RETURNING id INTO invx;
  ALTER TABLE public.project_expenses ENABLE TRIGGER USER;
  UPDATE public.project_expenses e SET status = e.status
  WHERE e.expense_type = 'supplier_bill' AND e.status <> 'void' AND e.voided_at IS NULL
    AND e.status IS DISTINCT FROM public.supplier_bill_expected_status(e.id, e.company_id, e.bill_amount);
  GET DIAGNOSTICS touched = ROW_COUNT;
  IF touched <> 1 THEN RAISE EXCEPTION 'repair touched % rows', touched; END IF;
  SELECT status INTO v FROM public.project_expenses WHERE id = invx;
  IF v <> 'unpaid' THEN RAISE EXCEPTION 'bad bill not repaired, is %', v; END IF;
  SELECT status INTO v FROM public.project_expenses WHERE id = direct;
  IF v <> 'paid' THEN RAISE EXCEPTION 'repair changed a direct expense'; END IF;
  RAISE NOTICE 'PASS F3  repair touches only the inconsistent supplier bill';

  -- invoice RPC: update number conflict, tax_breakup jsonb, privileges
  invx := public.create_invoice_with_items(
    jsonb_build_object('company_id', c, 'customer_id', c1, 'invoice_number', 'D-1', 'grand_total', 118, 'subtotal', 100, 'tax_amount', 18,
      'tax_breakup', jsonb_build_object('18', 18), 'is_gst_invoice', true, 'supply_type', 'intra_state', 'status', 'Draft'),
    '[{"description":"A","quantity":1,"rate":100,"tax_percentage":18,"tax_amount":18,"total_amount":118}]'::jsonb);
  IF (SELECT tax_breakup->>'18' FROM public.invoices WHERE id = invx) <> '18' THEN RAISE EXCEPTION 'tax_breakup lost'; END IF;
  BEGIN
    PERFORM public.update_invoice_with_items(c, invx, '{"invoice_number":"X-1"}'::jsonb, NULL);
    RAISE EXCEPTION 'duplicate number accepted on update';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  PERFORM public.update_invoice_with_items(c, invx, '{"due_date":null,"notes":"n","bogus":"x","status":"Issued","company_id":"00000000-0000-0000-0000-000000000000"}'::jsonb, NULL);
  IF (SELECT status FROM public.invoices WHERE id = invx) <> 'Draft' OR (SELECT company_id FROM public.invoices WHERE id = invx) <> c THEN
    RAISE EXCEPTION 'status/company were changed through the update payload';
  END IF;
  BEGIN
    PERFORM public.update_invoice_with_items(gen_random_uuid(), invx, '{}'::jsonb, NULL);
    RAISE EXCEPTION 'another company edited the invoice';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL; END;
  BEGIN
    PERFORM public.create_invoice_with_items(jsonb_build_object('company_id', c, 'customer_id', c1, 'invoice_number', 'E-1'), '[]'::jsonb);
    RAISE EXCEPTION 'invoice without items accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  RAISE NOTICE 'PASS G1  invoice RPCs: jsonb kept, status/company not editable, company scoped, items required';

  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.create_invoice_with_items(jsonb_build_object('company_id', c, 'customer_id', c1, 'invoice_number', 'Z-1'), '[{"description":"x"}]'::jsonb);
    RESET ROLE;
    RAISE EXCEPTION 'anon could execute create_invoice_with_items';
  EXCEPTION WHEN insufficient_privilege THEN RESET ROLE; END;
  RAISE NOTICE 'PASS G2  anon cannot execute the invoice RPCs';
END $$;

ROLLBACK;

