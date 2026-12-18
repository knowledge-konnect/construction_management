-- Database review follow-up (security advisor findings), no behaviour change.
-- 1. count_quotation_quota_on_full_save() is a SECURITY DEFINER trigger function. Trigger functions
--    do not need EXECUTE for the trigger to fire, so EXECUTE is revoked from PUBLIC, anon and
--    authenticated; they could otherwise see it as /rest/v1/rpc/count_quotation_quota_on_full_save.
-- 2. 23 public functions had no fixed search_path. They are pinned to "public, pg_temp", the same
--    setting 0036 onward already uses. Signatures below match the live pg_proc listing.
-- Safe to re-run: REVOKE and ALTER FUNCTION ... SET are repeatable, a function that does not exist in
-- an environment is skipped with a NOTICE, and a role that does not exist is skipped.

-- ── 1. Revoke EXECUTE on the quota trigger function ──────────────────────────
DO $$
DECLARE
  v_role text;
BEGIN
  IF to_regprocedure('public.count_quotation_quota_on_full_save()') IS NULL THEN
    RAISE NOTICE 'public.count_quotation_quota_on_full_save() not found, skipping revoke';
    RETURN;
  END IF;

  REVOKE EXECUTE ON FUNCTION public.count_quotation_quota_on_full_save() FROM PUBLIC;

  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
      EXECUTE format(
        'REVOKE EXECUTE ON FUNCTION public.count_quotation_quota_on_full_save() FROM %I', v_role);
    END IF;
  END LOOP;
END $$;

-- ── 2. Pin search_path on functions that had none ────────────────────────────
DO $$
DECLARE
  v_signature text;
  v_signatures text[] := ARRAY[
    'public.set_updated_at()',
    'public.current_app_user_id()',
    'public.current_user_id()',
    'public.next_document_sequence(uuid, text)',
    'public.confirm_booking_receipt_unit(uuid, uuid)',
    'public.cancel_booking_receipt_unit(uuid)',
    'public.create_project_with_stages(uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, numeric, numeric, date, date, date, text, jsonb)',
    'public.create_project_with_stages_with_business_model(uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, numeric, numeric, date, date, date, text, jsonb, text, numeric, numeric, text, integer, uuid, text, text, date, integer, integer)',
    'public.enforce_invoice_allocation_balance()',
    'public.enforce_payment_allocation_balance()',
    'public.enforce_project_expense_bill_balance()',
    'public.enforce_project_expense_payment_balance()',
    'public.enforce_project_receipt_allocation_balance()',
    'public.validate_attachment_links()',
    'public.validate_document_customer_scope()',
    'public.validate_document_item_unit_scope()',
    'public.validate_document_master_scope()',
    'public.validate_expense_master_scope()',
    'public.validate_payment_method_scope()',
    'public.validate_progress_stage_link()',
    'public.validate_project_customer_scope()',
    'public.validate_project_master_scope()',
    'public.validate_stage_template_scope()'
  ];
BEGIN
  FOREACH v_signature IN ARRAY v_signatures LOOP
    IF to_regprocedure(v_signature) IS NULL THEN
      RAISE NOTICE 'function % not found, skipping search_path', v_signature;
    ELSE
      EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', v_signature);
    END IF;
  END LOOP;
END $$;
