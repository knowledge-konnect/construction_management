-- Run against a test database only. Everything is rolled back.
BEGIN;
DO $$
DECLARE c uuid; u uuid; owner uuid; p uuid; x uuid; before numeric; r public.project_extra_works;
BEGIN
  INSERT INTO public.users (email, password_hash) VALUES ('extra-work@test.local', 'x') RETURNING id INTO u;
  INSERT INTO public.users (email, password_hash) VALUES ('extra-work-owner@test.local', 'x') RETURNING id INTO owner;
  INSERT INTO public.companies (name, owner_id) VALUES ('Extra work test', owner) RETURNING id INTO c;
  INSERT INTO public.projects (company_id, project_number, name, contract_amount, business_model, status) VALUES (c, 'PRJ-1', 'P', 1000, 'contract_construction', 'in_progress') RETURNING id INTO p;
  INSERT INTO public.project_extra_works (company_id, project_id, title, amount) VALUES (c, p, 'Extra room', 250.50) RETURNING id INTO x;

  BEGIN
    UPDATE public.project_extra_works SET amount = 1 WHERE id = x;
    RAISE EXCEPTION 'FAIL: the price changed after sending';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  BEGIN
    PERFORM public.answer_extra_work(gen_random_uuid(), x, 'approved', u, 'A', true, NULL);
    RAISE EXCEPTION 'FAIL: another company could answer';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL; END;

  r := public.answer_extra_work(c, x, 'approved', u, 'Lakshmi', true, NULL);
  ASSERT r.status = 'approved' AND r.decided_at IS NOT NULL AND r.decided_by_name = 'Lakshmi';
  ASSERT (SELECT contract_amount FROM public.projects WHERE id = p) = 1250.50, 'the project value must grow once';
  BEGIN
    PERFORM public.answer_extra_work(c, x, 'approved', u, 'Lakshmi', true, NULL);
    RAISE EXCEPTION 'FAIL: answered twice';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  ASSERT (SELECT contract_amount FROM public.projects WHERE id = p) = 1250.50;
  BEGIN
    UPDATE public.project_extra_works SET status = 'rejected' WHERE id = x;
    RAISE EXCEPTION 'FAIL: an answer changed';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  -- Deleting the person keeps the proof
  DELETE FROM public.users WHERE id = u;
  ASSERT (SELECT decided_by_name = 'Lakshmi' AND decided_by IS NULL FROM public.project_extra_works WHERE id = x);

  INSERT INTO public.project_extra_works (company_id, project_id, title, amount) VALUES (c, p, 'Gate', 10) RETURNING id INTO x;
  PERFORM public.answer_extra_work(c, x, 'rejected', NULL, 'Lakshmi', true, 'Too much');
  ASSERT (SELECT contract_amount FROM public.projects WHERE id = p) = 1250.50, 'rejected work adds nothing';

  INSERT INTO public.project_extra_works (company_id, project_id, title, amount) VALUES (c, p, 'Lift', 10) RETURNING id INTO x;
  UPDATE public.projects SET status = 'completed' WHERE id = p;
  BEGIN
    PERFORM public.answer_extra_work(c, x, 'approved', NULL, 'Lakshmi', true, NULL);
    RAISE EXCEPTION 'FAIL: approved on a closed project';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  ASSERT (SELECT status FROM public.project_extra_works WHERE id = x) = 'sent';
  RAISE NOTICE 'OK: extra work';
END;
$$;
ROLLBACK;
