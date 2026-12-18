-- Behavioural tests for 0051. Run against a scratch/test database only (NOT run yet: no PostgreSQL was available):
--   psql -d <scratch_db> -v ON_ERROR_STOP=1 -f server/tests/0051_expense_payment_integrity.test.sql
-- Runs inside a transaction that is rolled back at the end. Each block prints PASS or raises.
BEGIN;
SET client_min_messages = notice;

DO $$
DECLARE
  u uuid; actor uuid; c uuid; c_other uuid; p1 uuid; ex uuid; dx uuid; pay uuid; pay2 uuid;
  r jsonb; n integer; n_before integer; v text; log_row record;
BEGIN
  INSERT INTO public.users (email, password_hash) VALUES ('t-' || gen_random_uuid() || '@x.com', 'x') RETURNING id INTO u;
  -- A second user who appears ONLY as an audit actor / voided_by, so it can be deleted.
  INSERT INTO public.users (email, password_hash) VALUES ('a-' || gen_random_uuid() || '@x.com', 'x') RETURNING id INTO actor;
  INSERT INTO public.companies (owner_id, name) VALUES (u, 'Test Builders') RETURNING id INTO c;
  INSERT INTO public.companies (owner_id, name) VALUES (u, 'Other Builders') RETURNING id INTO c_other;
  INSERT INTO public.projects (company_id, project_number, name, business_model) VALUES (c, 'P1', 'A', 'contract_construction') RETURNING id INTO p1;

  -- ── Expense creation is audited ────────────────────────────────────────────
  r := public.apply_expense_change(c, u, 'project_expense', 'create', NULL,
         jsonb_build_object('project_id', p1, 'expense_type', 'supplier_bill', 'category', 'General', 'description', 'Cement',
                            'bill_amount', 1000, 'status', 'unpaid', 'created_by', u), NULL);
  ex := (r->'after'->>'id')::uuid;
  SELECT * INTO log_row FROM public.expense_audit_log WHERE entity_id = ex AND action = 'create';
  IF log_row IS NULL OR log_row.before_data IS NOT NULL OR (log_row.after_data->>'bill_amount')::numeric <> 1000
     OR log_row.actor_id <> u OR log_row.company_id <> c OR log_row.created_at IS NULL THEN
    RAISE EXCEPTION 'expense create audit wrong: %', row_to_json(log_row);
  END IF;
  -- company_id in p_values is ignored: it always comes from p_company_id
  r := public.apply_expense_change(c, u, 'project_expense', 'create', NULL,
         jsonb_build_object('project_id', p1, 'expense_type', 'direct', 'category', 'General', 'description', 'Tea',
                            'bill_amount', 50, 'status', 'paid', 'company_id', c_other), NULL);
  dx := (r->'after'->>'id')::uuid;
  IF (SELECT company_id FROM public.project_expenses WHERE id = dx) <> c THEN RAISE EXCEPTION 'company_id taken from values'; END IF;
  RAISE NOTICE 'PASS create  expense creation audited; company forced from the caller';

  -- ── Company isolation inside the function ──────────────────────────────────
  BEGIN
    PERFORM public.apply_expense_change(c_other, u, 'project_expense', 'update', ex, '{"description":"hacked"}', NULL);
    RAISE EXCEPTION 'other company edited the bill';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL; END;
  BEGIN
    PERFORM public.apply_expense_change(c_other, u, 'project_expense', 'create', NULL,
      jsonb_build_object('project_id', p1, 'category', 'G', 'description', 'x', 'bill_amount', 1), NULL);
    RAISE EXCEPTION 'other company created an expense on this project';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL; END;
  BEGIN
    PERFORM public.apply_expense_change(c_other, u, 'project_expense_payment', 'create', NULL,
      jsonb_build_object('project_expense_id', ex, 'amount', 1, 'payment_date', CURRENT_DATE, 'payment_method', 'cash'), NULL);
    RAISE EXCEPTION 'other company paid this bill';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL; END;
  IF EXISTS (SELECT 1 FROM public.expense_audit_log WHERE company_id = c_other) THEN RAISE EXCEPTION 'audit row left by a refused call'; END IF;
  RAISE NOTICE 'PASS scope   other company refused; no audit rows left';

  -- ── Payment creation is audited and the bill status follows ────────────────
  r := public.apply_expense_change(c, actor, 'project_expense_payment', 'create', NULL,
         jsonb_build_object('project_expense_id', ex, 'amount', 600, 'payment_date', CURRENT_DATE, 'payment_method', 'cash'), NULL);
  pay := (r->'after'->>'id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.expense_audit_log WHERE entity_id = pay AND action = 'create' AND actor_id = actor
                 AND (after_data->>'amount')::numeric = 600) THEN RAISE EXCEPTION 'payment create not audited'; END IF;
  SELECT status INTO v FROM public.project_expenses WHERE id = ex;
  IF v <> 'partially_paid' THEN RAISE EXCEPTION 'bill status not recomputed: %', v; END IF;
  BEGIN
    PERFORM public.apply_expense_change(c, u, 'project_expense_payment', 'create', NULL,
      jsonb_build_object('project_expense_id', dx, 'amount', 10, 'payment_date', CURRENT_DATE, 'payment_method', 'cash'), NULL);
    RAISE EXCEPTION 'payment on a direct expense accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  RAISE NOTICE 'PASS pay     payment creation audited; status recomputed; direct expense refused';

  -- ── Rollback: a failing operation leaves no audit row and no change ────────
  SELECT count(*) INTO n_before FROM public.expense_audit_log WHERE company_id = c;
  BEGIN
    PERFORM public.apply_expense_change(c, u, 'project_expense_payment', 'create', NULL,
      jsonb_build_object('project_expense_id', ex, 'amount', 500, 'payment_date', CURRENT_DATE, 'payment_method', 'cash'), NULL);
    RAISE EXCEPTION 'overpayment accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Payment exceeds%' THEN RAISE; END IF; END;
  BEGIN
    PERFORM public.apply_expense_change(c, u, 'project_expense_payment', 'update', pay, '{"amount": 1200}', 'typo');
    RAISE EXCEPTION 'payment edited above the bill';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Payment exceeds%' THEN RAISE; END IF; END;
  BEGIN
    PERFORM public.apply_expense_change(c, u, 'project_expense', 'update', ex, '{"bill_amount": 100}', 'lower');
    RAISE EXCEPTION 'bill lowered below its payments';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Bill amount cannot be lower%' THEN RAISE; END IF; END;
  BEGIN
    PERFORM public.apply_expense_change(c, u, 'project_expense', 'void', ex, NULL, 'duplicate');
    RAISE EXCEPTION 'bill with active payments cancelled';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'This bill has active payments%' THEN RAISE; END IF; END;
  BEGIN
    PERFORM public.apply_expense_change(c, u, 'project_expense_payment', 'update', pay, '{"notes": "x"}', NULL);
    RAISE EXCEPTION 'payment edited without a reason';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  SELECT count(*) INTO n FROM public.expense_audit_log WHERE company_id = c;
  IF n <> n_before THEN RAISE EXCEPTION 'rolled-back operations left % audit rows', n - n_before; END IF;
  IF (SELECT amount FROM public.project_expense_payments WHERE id = pay) <> 600 THEN RAISE EXCEPTION 'failed edit changed the payment'; END IF;
  IF (SELECT bill_amount FROM public.project_expenses WHERE id = ex) <> 1000 THEN RAISE EXCEPTION 'failed edit changed the bill'; END IF;
  RAISE NOTICE 'PASS rollback failed operations leave no audit row and no change';

  -- ── Bill edit and payment edit are audited with before/after ───────────────
  PERFORM public.apply_expense_change(c, u, 'project_expense', 'update', ex, '{"bill_amount": 600}', 'supplier corrected');
  SELECT * INTO log_row FROM public.expense_audit_log WHERE entity_id = ex AND action = 'update' ORDER BY created_at DESC LIMIT 1;
  IF (log_row.before_data->>'bill_amount')::numeric <> 1000 OR (log_row.after_data->>'bill_amount')::numeric <> 600
     OR log_row.before_data->>'status' <> 'partially_paid' OR log_row.after_data->>'status' <> 'paid'
     OR log_row.reason <> 'supplier corrected' THEN
    RAISE EXCEPTION 'bill edit audit wrong: %', row_to_json(log_row);
  END IF;
  PERFORM public.apply_expense_change(c, u, 'project_expense_payment', 'update', pay, '{"notes": "corrected"}', 'typo');
  IF NOT EXISTS (SELECT 1 FROM public.expense_audit_log WHERE entity_id = pay AND action = 'update' AND reason = 'typo'
                 AND before_data->>'notes' IS NULL AND after_data->>'notes' = 'corrected') THEN
    RAISE EXCEPTION 'payment edit audit wrong';
  END IF;
  RAISE NOTICE 'PASS edit    bill and payment edits audited (status in after reflects the recompute)';

  -- ── Payment cancellation; voided payments are immutable ────────────────────
  BEGIN
    PERFORM public.apply_expense_change(c, actor, 'project_expense_payment', 'void', pay, NULL, '  ');
    RAISE EXCEPTION 'payment cancelled without a reason';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  PERFORM public.apply_expense_change(c, actor, 'project_expense_payment', 'void', pay, NULL, 'paid twice');
  IF NOT EXISTS (SELECT 1 FROM public.project_expense_payments WHERE id = pay AND voided_at IS NOT NULL AND voided_by = actor AND void_reason = 'paid twice') THEN
    RAISE EXCEPTION 'payment not voided';
  END IF;
  IF (SELECT status FROM public.project_expenses WHERE id = ex) <> 'unpaid' THEN RAISE EXCEPTION 'status not recomputed after void'; END IF;
  BEGIN
    PERFORM public.apply_expense_change(c, u, 'project_expense_payment', 'update', pay, '{"amount": 10}', 'r');
    RAISE EXCEPTION 'voided payment edited through the function';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'A voided supplier payment cannot be changed%' THEN RAISE; END IF; END;
  BEGIN
    UPDATE public.project_expense_payments SET amount = 10 WHERE id = pay;
    RAISE EXCEPTION 'voided payment edited directly';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'A voided supplier payment cannot be changed%' THEN RAISE; END IF; END;
  BEGIN
    UPDATE public.project_expense_payments SET voided_at = NULL WHERE id = pay;
    RAISE EXCEPTION 'voided payment restored';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'A voided supplier payment cannot be changed%' THEN RAISE; END IF; END;
  r := public.apply_expense_change(c, u, 'project_expense_payment', 'create', NULL,
         jsonb_build_object('project_expense_id', ex, 'amount', 100, 'payment_date', CURRENT_DATE, 'payment_method', 'cash'), NULL);
  pay2 := (r->'after'->>'id')::uuid;
  UPDATE public.project_expense_payments SET notes = 'active rows stay editable' WHERE id = pay2;
  RAISE NOTICE 'PASS void    payment cancellation audited; voided payments immutable';

  -- ── Expense cancellation is audited ────────────────────────────────────────
  PERFORM public.apply_expense_change(c, actor, 'project_expense', 'void', dx, NULL, 'duplicate entry');
  IF NOT EXISTS (SELECT 1 FROM public.expense_audit_log WHERE entity_id = dx AND action = 'void' AND reason = 'duplicate entry'
                 AND before_data->>'status' = 'paid' AND after_data->>'status' = 'void') THEN
    RAISE EXCEPTION 'expense void audit wrong';
  END IF;
  BEGIN
    PERFORM public.apply_expense_change(c, u, 'project_expense', 'update', dx, '{"description": "x"}', NULL);
    RAISE EXCEPTION 'cancelled expense edited';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'A cancelled expense cannot be edited%' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS cancel  expense cancellation audited; cancelled expense read-only';

  -- ── Audit log is append-only ───────────────────────────────────────────────
  BEGIN
    UPDATE public.expense_audit_log SET reason = 'edited' WHERE entity_id = dx;
    RAISE EXCEPTION 'audit row edited';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'The expense audit log cannot be changed%' THEN RAISE; END IF; END;
  BEGIN
    DELETE FROM public.expense_audit_log WHERE entity_id = dx;
    RAISE EXCEPTION 'audit row deleted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'The expense audit log cannot be changed%' THEN RAISE; END IF; END;
  BEGIN
    UPDATE public.expense_audit_log SET actor_id = u WHERE actor_id = actor;
    RAISE EXCEPTION 'audit actor reassigned';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'The expense audit log cannot be changed%' THEN RAISE; END IF; END;
  BEGIN
    INSERT INTO public.expense_audit_log (company_id, entity_type, entity_id, action, reason) VALUES (c, 'project_expense', dx, 'void', ' ');
    RAISE EXCEPTION 'void logged without a reason';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'PASS log     audit log append-only';

  -- ── Deleting a user keeps the history and clears only the actor ────────────
  SELECT count(*) INTO n_before FROM public.expense_audit_log WHERE actor_id = actor;
  IF n_before < 3 THEN RAISE EXCEPTION 'expected audit rows by the actor, got %', n_before; END IF;
  SELECT count(*) INTO n FROM public.expense_audit_log WHERE company_id = c;
  DELETE FROM public.users WHERE id = actor;
  IF EXISTS (SELECT 1 FROM public.expense_audit_log WHERE actor_id = actor) THEN RAISE EXCEPTION 'actor not cleared'; END IF;
  IF (SELECT count(*) FROM public.expense_audit_log WHERE company_id = c) <> n THEN RAISE EXCEPTION 'audit rows lost on user delete'; END IF;
  IF (SELECT count(*) FROM public.expense_audit_log WHERE company_id = c AND actor_id IS NULL) < n_before THEN RAISE EXCEPTION 'actor rows missing'; END IF;
  -- The voided payment and the cancelled expense survive too; only their voided_by is cleared.
  IF NOT EXISTS (SELECT 1 FROM public.project_expense_payments WHERE id = pay AND voided_at IS NOT NULL AND voided_by IS NULL AND void_reason = 'paid twice') THEN
    RAISE EXCEPTION 'voided payment changed or lost on user delete';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.project_expenses WHERE id = dx AND status = 'void' AND voided_by IS NULL) THEN
    RAISE EXCEPTION 'cancelled expense changed or lost on user delete';
  END IF;
  RAISE NOTICE 'PASS user    user deletion clears actor_id / voided_by, keeps every audit row and voided payment';
END $$;

ROLLBACK;
