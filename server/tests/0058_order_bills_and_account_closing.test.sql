-- Run on a local database with data: psql -f this file. Everything is rolled back.
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_company uuid; v_other int; v_after int; v_table text; v_left bigint; v_disabled int;
BEGIN
  SELECT cu.user_id, cu.company_id INTO v_owner, v_company
  FROM company_users cu WHERE cu.role = 'owner' AND cu.is_active
  ORDER BY (SELECT count(*) FROM documents d WHERE d.company_id = cu.company_id) + (SELECT count(*) FROM project_expenses e WHERE e.company_id = cu.company_id) DESC LIMIT 1;
  SELECT count(*) INTO v_other FROM projects WHERE company_id <> v_company;

  BEGIN
    PERFORM purge_closed_company(v_company);
    RAISE EXCEPTION 'FAIL: an open company was purged';
  EXCEPTION WHEN invalid_parameter_value THEN RAISE NOTICE 'PASS: an open company cannot be purged'; END;

  ASSERT close_account(v_owner) = v_company, 'the company is returned';
  ASSERT NOT EXISTS (SELECT 1 FROM company_users WHERE company_id = v_company AND is_active), 'no member can open it';
  ASSERT (SELECT email LIKE 'deleted-%' AND NOT is_active FROM users WHERE id = v_owner), 'the person is removed';
  RAISE NOTICE 'PASS: closing removes the person and all access';

  BEGIN
    PERFORM purge_closed_company(v_company);
    RAISE EXCEPTION 'FAIL: purged before 30 days';
  EXCEPTION WHEN invalid_parameter_value THEN RAISE NOTICE 'PASS: not purged before 30 days'; END;

  UPDATE companies SET closed_at = now() - interval '31 days' WHERE id = v_company;
  PERFORM purge_closed_company(v_company);
  FOR v_table IN SELECT c.table_name FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
    WHERE c.table_schema = 'public' AND c.column_name = 'company_id' AND t.table_type = 'BASE TABLE' LOOP
    EXECUTE format('SELECT count(*) FROM %I WHERE company_id = $1', v_table) INTO v_left USING v_company;
    ASSERT v_left = 0, v_table || ' still has rows';
  END LOOP;
  SELECT count(*) INTO v_after FROM projects WHERE company_id <> v_company;
  SELECT count(*) INTO v_disabled FROM pg_trigger WHERE tgenabled = 'D' AND NOT tgisinternal;
  ASSERT v_after = v_other, 'other companies are untouched';
  ASSERT v_disabled = 0, 'all triggers are on again';
  RAISE NOTICE 'PASS: all data of the closed company is gone, other companies are untouched';
END $$;
ROLLBACK;
