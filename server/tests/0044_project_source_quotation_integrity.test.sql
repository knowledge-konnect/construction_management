-- Behavioural tests for 0044. Run against a scratch/test database only:
--   psql -d <scratch_db> -v ON_ERROR_STOP=1 -f server/tests/0044_project_source_quotation_integrity.test.sql
-- Runs inside a transaction that is rolled back at the end.
BEGIN;
SET client_min_messages = notice;

DO $$
DECLARE
  u uuid; c uuid; cust1 uuid; cust2 uuid;
  qa uuid := gen_random_uuid(); qr uuid := gen_random_uuid(); qdraft uuid := gen_random_uuid(); qb uuid := gen_random_uuid();
  p1 uuid := gen_random_uuid(); p2 uuid := gen_random_uuid();
BEGIN
  INSERT INTO public.users (email, password_hash) VALUES ('t-' || gen_random_uuid() || '@x.com', 'x') RETURNING id INTO u;
  INSERT INTO public.companies (owner_id, name) VALUES (u, 'Test Builders') RETURNING id INTO c;
  INSERT INTO public.customers (company_id, name) VALUES (c, 'Customer One') RETURNING id INTO cust1;
  INSERT INTO public.customers (company_id, name) VALUES (c, 'Customer Two') RETURNING id INTO cust2;

  INSERT INTO public.documents (id, company_id, customer_id, document_type, document_number, status)
  VALUES (qa, c, cust1, 'Quotation', 'Q-A', 'Accepted');
  INSERT INTO public.documents (id, company_id, customer_id, document_type, document_number, status, revision_of)
  VALUES (qr, c, cust1, 'Quotation', 'Q-A-R2', 'Accepted', qa);
  INSERT INTO public.documents (id, company_id, customer_id, document_type, document_number, status)
  VALUES (qdraft, c, cust1, 'Quotation', 'Q-D', 'Draft');
  INSERT INTO public.documents (id, company_id, customer_id, document_type, document_number, status)
  VALUES (qb, c, cust1, 'Quotation', 'Q-B', 'Accepted');

  -- 1. a project can be created from an accepted quotation
  INSERT INTO public.projects (id, company_id, customer_id, source_document_id, project_number, name)
  VALUES (p1, c, cust1, qa, 'PRJ-001', 'First');
  RAISE NOTICE 'PASS 1  project created from accepted quotation';

  -- 2. a second project on the same quotation is refused with a unique violation
  BEGIN
    INSERT INTO public.projects (company_id, customer_id, source_document_id, project_number, name)
    VALUES (c, cust1, qa, 'PRJ-002', 'Second');
    RAISE EXCEPTION 'second project on the same quotation was accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  RAISE NOTICE 'PASS 2  one project per quotation';

  -- 3. a revision of the same quotation is part of the same chain
  BEGIN
    INSERT INTO public.projects (company_id, customer_id, source_document_id, project_number, name)
    VALUES (c, cust1, qr, 'PRJ-003', 'Revision project');
    RAISE EXCEPTION 'project on a revision of an already linked quotation was accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  RAISE NOTICE 'PASS 3  one project per revision chain';

  -- 4. a draft quotation cannot be a source
  BEGIN
    INSERT INTO public.projects (company_id, customer_id, source_document_id, project_number, name)
    VALUES (c, cust1, qdraft, 'PRJ-004', 'Draft source');
    RAISE EXCEPTION 'draft quotation was accepted as a source';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Only Accepted%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS 4  only accepted quotations can be a source';

  -- 5. the customer must match the quotation, on insert and on update
  BEGIN
    INSERT INTO public.projects (company_id, customer_id, source_document_id, project_number, name)
    VALUES (c, cust2, qb, 'PRJ-005', 'Wrong customer');
    RAISE EXCEPTION 'mismatched customer was accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Project customer must match%' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE public.projects SET customer_id = cust2 WHERE id = p1;
    RAISE EXCEPTION 'customer change away from the quotation customer was accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Project customer must match%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS 5  customer must match the source quotation';

  -- 6. after the project is soft-deleted the quotation can be used again
  UPDATE public.projects SET deleted_at = now() WHERE id = p1;
  INSERT INTO public.projects (id, company_id, customer_id, source_document_id, project_number, name)
  VALUES (p2, c, cust1, qa, 'PRJ-006', 'Replacement');
  RAISE NOTICE 'PASS 6  soft-deleted project no longer blocks the quotation';

  -- 7. editing an unrelated field keeps working when the source quotation is later deleted
  UPDATE public.documents SET is_deleted = true, deleted_at = now() WHERE id = qa;
  UPDATE public.projects SET customer_id = cust1, name = 'Renamed' WHERE id = p2;
  RAISE NOTICE 'PASS 7  deleted source quotation does not block other edits';

  -- 8. project numbers stay unique even for soft-deleted projects
  BEGIN
    INSERT INTO public.projects (company_id, project_number, name) VALUES (c, 'PRJ-001', 'Reused number');
    RAISE EXCEPTION 'a deleted project number was reused';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  RAISE NOTICE 'PASS 8  project numbers are never reused';
END $$;

ROLLBACK;
