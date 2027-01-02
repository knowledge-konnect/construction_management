-- Run on a local database with data: psql -f this file. Everything is rolled back.
BEGIN;
DO $$
DECLARE
  v_company uuid; v_project uuid; v_user uuid; v_id uuid; v_row project_expenses;
BEGIN
  SELECT p.company_id, p.id INTO v_company, v_project FROM projects p WHERE p.deleted_at IS NULL LIMIT 1;
  SELECT user_id INTO v_user FROM company_users WHERE company_id = v_company AND is_active LIMIT 1;

  v_id := (apply_expense_change(v_company, v_user, 'project_expense', 'create', NULL, jsonb_build_object('project_id', v_project, 'expense_type', 'supplier_bill', 'category', 'Materials', 'description', 'Cement', 'bill_amount', 1180, 'gst_amount', 180, 'gst_claim', true, 'status', 'unpaid'), NULL)->'after'->>'id')::uuid;
  SELECT * INTO v_row FROM project_expenses WHERE id = v_id;
  ASSERT v_row.gst_amount = 180 AND v_row.gst_claim AND v_row.bill_amount = 1180, 'the GST is saved';
  RAISE NOTICE 'PASS: a bill is saved with its GST';

  v_id := (apply_expense_change(v_company, v_user, 'project_expense', 'create', NULL, jsonb_build_object('project_id', v_project, 'expense_type', 'direct', 'category', 'Labour', 'description', 'Labour', 'bill_amount', 500, 'status', 'paid'), NULL)->'after'->>'id')::uuid;
  SELECT * INTO v_row FROM project_expenses WHERE id = v_id;
  ASSERT v_row.gst_amount = 0 AND NOT v_row.gst_claim, 'left out, there is no GST';
  RAISE NOTICE 'PASS: an expense without GST saves as before';

  BEGIN
    PERFORM apply_expense_change(v_company, v_user, 'project_expense', 'update', v_id, '{"gst_amount": 500}', NULL);
    RAISE EXCEPTION 'FAIL: GST as large as the bill was saved';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS: GST cannot be as large as the bill'; END;
  ASSERT (SELECT count(*) FROM expense_audit_log WHERE entity_id = v_id) = 1, 'the refused change is not in the history';
END $$;
ROLLBACK;
