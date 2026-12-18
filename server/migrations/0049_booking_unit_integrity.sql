-- Booking-unit integrity.
--
-- 1. confirm_booking_receipt_unit(): a booking with no project used to pass the project check
--    (NULL <> x is not true), so it could lock a unit of any project in the company. It also
--    accepted any document type, never checked that the booking-details row was updated, and
--    overwrote a 'Completed' status with 'Confirmed'.
-- 2. cancel_booking_receipt_unit(): it used to hand the unit back whenever the unit was 'booked',
--    even if this booking was not the one holding it. Cancelling or deleting a draft or an
--    already-cancelled booking could therefore free a unit that another booking had confirmed.
--    The unit is now released only when this booking was Confirmed or Completed.
--
-- Signatures, return types and error semantics are unchanged (callers: server/src/flatBilling.ts).
-- Both functions lock documents -> booking_receipt_details -> project_units, in that order.
-- search_path is set in the definition because CREATE OR REPLACE drops the setting 0048 applies.
-- Safe to re-run: CREATE OR REPLACE only, no data is changed.

CREATE OR REPLACE FUNCTION public.confirm_booking_receipt_unit(
  p_document_id uuid,
  p_project_unit_id uuid
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_document record;
  v_unit record;
  v_active_booking_count integer;
  v_rows integer;
BEGIN
  SELECT d.id, d.company_id, d.project_id, d.is_deleted, d.status, d.document_type
    INTO v_document
  FROM public.documents d
  WHERE d.id = p_document_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Booking document not found.'; END IF;
  IF v_document.document_type IS DISTINCT FROM 'BookingReceipt' THEN
    RAISE EXCEPTION 'Document is not a booking receipt.';
  END IF;
  IF v_document.is_deleted THEN RAISE EXCEPTION 'This receipt has been deleted and can no longer be modified.'; END IF;
  IF v_document.project_id IS NULL THEN
    RAISE EXCEPTION 'A booking must be linked to a project before a unit can be confirmed.';
  END IF;

  SELECT pu.id, pu.company_id, pu.project_id, pu.status
    INTO v_unit
  FROM public.project_units pu
  WHERE pu.id = p_project_unit_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Selected project unit was not found.'; END IF;
  IF v_unit.company_id IS DISTINCT FROM v_document.company_id THEN RAISE EXCEPTION 'Selected unit does not belong to this company.'; END IF;
  IF v_unit.project_id IS DISTINCT FROM v_document.project_id THEN RAISE EXCEPTION 'Selected unit does not belong to this project.'; END IF;

  IF v_unit.status = 'booked' THEN
    SELECT count(*) INTO v_active_booking_count
    FROM public.booking_receipt_details brd
    JOIN public.documents d ON d.id = brd.document_id
    WHERE brd.project_unit_id = p_project_unit_id
      AND brd.booking_status IN ('Confirmed', 'Completed')
      AND brd.document_id <> p_document_id
      AND d.is_deleted = false;

    IF v_active_booking_count > 0 THEN RAISE EXCEPTION 'This unit already has an active booking.'; END IF;
  ELSIF v_unit.status NOT IN ('available', 'allocated') THEN
    RAISE EXCEPTION 'This unit is not available for booking.';
  END IF;

  UPDATE public.booking_receipt_details
  SET project_unit_id = p_project_unit_id,
      booking_status = CASE WHEN booking_status = 'Completed' THEN 'Completed' ELSE 'Confirmed' END,
      prior_unit_status = CASE WHEN v_unit.status = 'booked' THEN COALESCE(prior_unit_status, 'available') ELSE v_unit.status END
  WHERE document_id = p_document_id;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RAISE EXCEPTION 'Booking details not found for this receipt.';
  END IF;

  UPDATE public.project_units
  SET status = 'booked', updated_at = now()
  WHERE id = p_project_unit_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_booking_receipt_unit(
  p_document_id uuid
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_is_deleted boolean;
  v_booking record;
  v_unit record;
BEGIN
  -- Lock the document first, the same order confirm_booking_receipt_unit() uses.
  SELECT d.is_deleted
    INTO v_is_deleted
  FROM public.documents d
  WHERE d.id = p_document_id
  FOR UPDATE;

  SELECT brd.document_id, brd.project_unit_id, brd.booking_status, brd.prior_unit_status
    INTO v_booking
  FROM public.booking_receipt_details brd
  WHERE brd.document_id = p_document_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking document not found.';
  END IF;

  IF v_is_deleted THEN
    RAISE EXCEPTION 'This receipt has been deleted and can no longer be modified.';
  END IF;

  IF v_booking.project_unit_id IS NULL THEN
    UPDATE public.booking_receipt_details
    SET booking_status = 'Cancelled'
    WHERE document_id = p_document_id;
    RETURN;
  END IF;

  SELECT pu.status
    INTO v_unit
  FROM public.project_units pu
  WHERE pu.id = v_booking.project_unit_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unit linked to this booking no longer exists.';
  END IF;

  UPDATE public.booking_receipt_details
  SET booking_status = 'Cancelled'
  WHERE document_id = p_document_id;

  -- Only the booking that holds the unit may release it. A Draft or already-Cancelled booking
  -- must leave the unit alone, because another booking may have confirmed it since.
  IF v_booking.booking_status IN ('Confirmed', 'Completed') AND v_unit.status = 'booked' THEN
    UPDATE public.project_units
    SET status = COALESCE(v_booking.prior_unit_status, 'available'),
        updated_at = now()
    WHERE id = v_booking.project_unit_id;
  END IF;
END;
$$;
