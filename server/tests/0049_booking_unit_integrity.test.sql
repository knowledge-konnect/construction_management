-- Behavioural tests for 0049. Run against a scratch/test database only (NOT run yet):
--   psql -d <scratch_db> -v ON_ERROR_STOP=1 -f server/tests/0049_booking_unit_integrity.test.sql
-- Runs inside a transaction that is rolled back at the end.
BEGIN;
SET client_min_messages = notice;

DO $$
DECLARE
  u uuid; c uuid; cust uuid; p uuid; p2 uuid; unit uuid; unit2 uuid;
  d1 uuid := gen_random_uuid(); d2 uuid := gen_random_uuid(); dq uuid := gen_random_uuid(); dn uuid := gen_random_uuid();
  v_status text;
BEGIN
  INSERT INTO public.users (email, password_hash) VALUES ('t-' || gen_random_uuid() || '@x.com', 'x') RETURNING id INTO u;
  INSERT INTO public.companies (owner_id, name) VALUES (u, 'Test Builders') RETURNING id INTO c;
  INSERT INTO public.customers (company_id, name) VALUES (c, 'Buyer') RETURNING id INTO cust;
  INSERT INTO public.projects (company_id, customer_id, project_number, name, business_model)
  VALUES (c, cust, 'PRJ-1', 'Tower', 'property_development') RETURNING id INTO p;
  INSERT INTO public.projects (company_id, customer_id, project_number, name, business_model)
  VALUES (c, cust, 'PRJ-2', 'Other', 'property_development') RETURNING id INTO p2;
  INSERT INTO public.project_units (company_id, project_id, flat_no, share_type) VALUES (c, p, 'A-101', 'builder') RETURNING id INTO unit;
  INSERT INTO public.project_units (company_id, project_id, flat_no, share_type) VALUES (c, p2, 'B-201', 'builder') RETURNING id INTO unit2;

  INSERT INTO public.documents (id, company_id, customer_id, project_id, document_type, document_number, status)
  VALUES (d1, c, cust, p, 'BookingReceipt', 'BR-1', 'Draft'), (d2, c, cust, p, 'BookingReceipt', 'BR-2', 'Draft'),
         (dn, c, cust, NULL, 'BookingReceipt', 'BR-3', 'Draft'), (dq, c, cust, p, 'Quotation', 'Q-1', 'Draft');
  INSERT INTO public.booking_receipt_details (document_id, project_unit_id, booking_status) VALUES
    (d1, unit, 'Confirmed'), (d2, unit, 'Draft'), (dn, unit, 'Draft');

  -- 1. confirming a booking with no project is refused (used to pass: NULL <> x is not true)
  BEGIN
    PERFORM public.confirm_booking_receipt_unit(dn, unit);
    RAISE EXCEPTION 'booking with no project was confirmed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'A booking must be linked to a project%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS 1  no-project booking refused';

  -- 2. a quotation cannot be confirmed as a booking
  BEGIN
    PERFORM public.confirm_booking_receipt_unit(dq, unit);
    RAISE EXCEPTION 'quotation was confirmed as a booking';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Document is not a booking receipt%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS 2  non-booking document refused';

  -- 3. a unit of another project is refused
  BEGIN
    PERFORM public.confirm_booking_receipt_unit(d1, unit2);
    RAISE EXCEPTION 'unit of another project was accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Selected unit does not belong to this project%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS 3  other-project unit refused';

  -- 4. confirm books the unit, and keeps a Completed status
  UPDATE public.booking_receipt_details SET booking_status = 'Completed' WHERE document_id = d1;
  PERFORM public.confirm_booking_receipt_unit(d1, unit);
  SELECT status INTO v_status FROM public.project_units WHERE id = unit;
  IF v_status <> 'booked' THEN RAISE EXCEPTION 'unit not booked, is %', v_status; END IF;
  IF (SELECT booking_status FROM public.booking_receipt_details WHERE document_id = d1) <> 'Completed' THEN
    RAISE EXCEPTION 'Completed status was overwritten';
  END IF;
  RAISE NOTICE 'PASS 4  confirm books the unit and keeps Completed';

  -- 5. cancelling a Draft booking of the same unit leaves the unit booked by d1
  PERFORM public.cancel_booking_receipt_unit(d2);
  SELECT status INTO v_status FROM public.project_units WHERE id = unit;
  IF v_status <> 'booked' THEN RAISE EXCEPTION 'unit freed by a non-holding booking, is %', v_status; END IF;
  RAISE NOTICE 'PASS 5  non-holding cancel leaves the unit booked';

  -- 6. cancelling the holder releases the unit; cancelling it again does nothing more
  PERFORM public.cancel_booking_receipt_unit(d1);
  SELECT status INTO v_status FROM public.project_units WHERE id = unit;
  IF v_status <> 'available' THEN RAISE EXCEPTION 'unit not released, is %', v_status; END IF;
  UPDATE public.booking_receipt_details SET booking_status = 'Draft' WHERE document_id = d2;
  UPDATE public.booking_receipt_details SET booking_status = 'Confirmed' WHERE document_id = d2;
  UPDATE public.project_units SET status = 'booked' WHERE id = unit;
  PERFORM public.cancel_booking_receipt_unit(d1);  -- stale second cancel of the first booking
  SELECT status INTO v_status FROM public.project_units WHERE id = unit;
  IF v_status <> 'booked' THEN RAISE EXCEPTION 'stale cancel freed a unit held by another booking'; END IF;
  RAISE NOTICE 'PASS 6  holder cancel releases once; stale cancel is harmless';
END $$;

-- Workflow tests: prior status, re-saves, delete, missing details, flat-number text.
DO $$
DECLARE
  u uuid; c uuid; cust uuid; p uuid; unit uuid; unit_b uuid;
  d1 uuid := gen_random_uuid(); d2 uuid := gen_random_uuid(); d3 uuid := gen_random_uuid();
  v text; pr text;
BEGIN
  INSERT INTO public.users (email, password_hash) VALUES ('t-' || gen_random_uuid() || '@x.com', 'x') RETURNING id INTO u;
  INSERT INTO public.companies (owner_id, name) VALUES (u, 'Test Builders') RETURNING id INTO c;
  INSERT INTO public.customers (company_id, name) VALUES (c, 'Buyer') RETURNING id INTO cust;
  INSERT INTO public.projects (company_id, project_number, name, business_model) VALUES (c, 'PRJ-W', 'Tower', 'property_development') RETURNING id INTO p;
  INSERT INTO public.project_units (company_id, project_id, flat_no, share_type, status) VALUES (c, p, 'A-1', 'builder', 'allocated') RETURNING id INTO unit;
  INSERT INTO public.project_units (company_id, project_id, flat_no, share_type, status) VALUES (c, p, 'A-2', 'builder', 'available') RETURNING id INTO unit_b;
  INSERT INTO public.documents (id, company_id, customer_id, project_id, document_type, document_number, status)
  VALUES (d1, c, cust, p, 'BookingReceipt', 'W-1', 'Draft'), (d2, c, cust, p, 'BookingReceipt', 'W-2', 'Draft'), (d3, c, cust, p, 'BookingReceipt', 'W-3', 'Draft');

  -- the app upserts the details row as Confirmed, then confirms
  INSERT INTO public.booking_receipt_details (document_id, project_unit_id, booking_status, flat_no) VALUES (d1, unit, 'Confirmed', 'WRONG-TEXT');
  PERFORM public.confirm_booking_receipt_unit(d1, unit);
  SELECT prior_unit_status INTO pr FROM public.booking_receipt_details WHERE document_id = d1;
  IF pr <> 'allocated' THEN RAISE EXCEPTION 'prior status not stored, is %', pr; END IF;
  RAISE NOTICE 'PASS W1  prior status stored; the unit id decides, the flat_no text is only a copy';

  -- re-saving the same active booking (app upsert without prior_unit_status) keeps the prior status
  UPDATE public.booking_receipt_details SET agreement_value = 100 WHERE document_id = d1;
  PERFORM public.cancel_booking_receipt_unit(d1);
  SELECT status INTO v FROM public.project_units WHERE id = unit;
  IF v <> 'allocated' THEN RAISE EXCEPTION 'cancel did not restore allocated, is %', v; END IF;
  RAISE NOTICE 'PASS W2  cancel restores the prior status (allocated)';

  -- cancelled booking re-saved as Cancelled (app calls cancel again): unit untouched
  UPDATE public.booking_receipt_details SET booking_status = 'Cancelled' WHERE document_id = d1;
  INSERT INTO public.booking_receipt_details (document_id, project_unit_id, booking_status) VALUES (d2, unit, 'Confirmed');
  PERFORM public.confirm_booking_receipt_unit(d2, unit);
  UPDATE public.booking_receipt_details SET project_unit_id = unit, booking_status = 'Cancelled' WHERE document_id = d1;
  PERFORM public.cancel_booking_receipt_unit(d1);
  SELECT status INTO v FROM public.project_units WHERE id = unit;
  IF v <> 'booked' THEN RAISE EXCEPTION 'cancelled re-save freed a held unit, is %', v; END IF;
  RAISE NOTICE 'PASS W3  re-saving a cancelled booking cannot free a unit held by another';

  -- soft delete flow: cancel first, then the document is marked deleted
  PERFORM public.cancel_booking_receipt_unit(d2);
  UPDATE public.documents SET is_deleted = true, deleted_at = now() WHERE id = d2;
  SELECT status INTO v FROM public.project_units WHERE id = unit;
  IF v <> 'allocated' THEN RAISE EXCEPTION 'delete did not release, is %', v; END IF;
  BEGIN
    PERFORM public.cancel_booking_receipt_unit(d2);
    RAISE EXCEPTION 'deleted booking could be cancelled again';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%has been deleted%' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS W4  deleting a booking releases its unit once; a deleted booking is read-only';

  -- confirm on a booking with no details row fails and leaves the unit alone
  BEGIN
    PERFORM public.confirm_booking_receipt_unit(d3, unit_b);
    RAISE EXCEPTION 'confirm without details row succeeded';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Booking details not found%' THEN RAISE; END IF; END;
  SELECT status INTO v FROM public.project_units WHERE id = unit_b;
  IF v <> 'available' THEN RAISE EXCEPTION 'failed confirm changed the unit'; END IF;
  RAISE NOTICE 'PASS W5  confirm without a details row fails cleanly';

  -- second active booking on a held unit is stopped by the partial unique index
  UPDATE public.booking_receipt_details SET booking_status = 'Draft' WHERE document_id = d2;
  INSERT INTO public.booking_receipt_details (document_id, project_unit_id, booking_status) VALUES (d3, unit_b, 'Confirmed');
  PERFORM public.confirm_booking_receipt_unit(d3, unit_b);
  BEGIN
    UPDATE public.booking_receipt_details SET project_unit_id = unit_b, booking_status = 'Confirmed' WHERE document_id = d2;
    RAISE EXCEPTION 'two active bookings on one unit';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  RAISE NOTICE 'PASS W6  one active booking per unit';
END $$;

ROLLBACK;
