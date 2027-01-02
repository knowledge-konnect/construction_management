-- The GST inside a supplier bill or expense, and if the company claims it back.
-- bill_amount stays the whole bill, so spending and what is still to pay do not change. Only profit does: GST that is
-- claimed back is not a cost. Needed by the GST report.
-- Existing rows get 0 and keep their amounts. Safe to run more than once. Nothing is deleted.

ALTER TABLE public.project_expenses
  ADD COLUMN IF NOT EXISTS gst_amount numeric(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gst_claim boolean NOT NULL DEFAULT false;

ALTER TABLE public.project_expenses DROP CONSTRAINT IF EXISTS project_expenses_gst_within_bill;
ALTER TABLE public.project_expenses
  ADD CONSTRAINT project_expenses_gst_within_bill CHECK (gst_amount >= 0 AND gst_amount < bill_amount OR gst_amount = 0);

-- The same function as in 0058, which now also saves gst_amount and gst_claim. CREATE OR REPLACE keeps its grants.
CREATE OR REPLACE FUNCTION public.apply_expense_change(
  p_company_id uuid,
  p_actor_id uuid,
  p_entity text,
  p_action text,
  p_entity_id uuid,
  p_values jsonb,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_table text;
  v_allowed text[];
  v_keys text[];
  v_values jsonb := COALESCE(p_values, '{}'::jsonb);
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_before jsonb;
  v_after jsonb;
  v_id uuid;
  v_expense_id uuid;
  v_expense record;
  v_paid numeric;
  v_next text;
  v_cols text;
  v_sets text;
BEGIN
  IF p_company_id IS NULL THEN
    RAISE EXCEPTION 'Company is required.' USING ERRCODE = '22023';
  END IF;
  IF p_action NOT IN ('create', 'update', 'void') THEN
    RAISE EXCEPTION 'Unknown action.' USING ERRCODE = '22023';
  END IF;

  IF p_entity = 'project_expense' THEN
    v_table := 'project_expenses';
    v_allowed := ARRAY['project_id', 'expense_type', 'category_id', 'category', 'description', 'supplier_id', 'party_id',
                       'supplier_name', 'supplier_bill_number', 'bill_date', 'due_date', 'bill_amount', 'status',
                       'visibility_status', 'created_by', 'purchase_order_id', 'gst_amount', 'gst_claim'];
  ELSIF p_entity = 'project_expense_payment' THEN
    v_table := 'project_expense_payments';
    v_allowed := ARRAY['project_expense_id', 'amount', 'payment_date', 'payment_method_id', 'payment_method',
                       'reference_number', 'notes', 'created_by'];
  ELSE
    RAISE EXCEPTION 'Unknown entity.' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(array_agg(k ORDER BY k), ARRAY[]::text[]) INTO v_keys
  FROM jsonb_object_keys(v_values) AS k
  WHERE k = ANY (v_allowed);

  IF p_action = 'create' THEN
    IF cardinality(v_keys) = 0 THEN
      RAISE EXCEPTION 'Nothing to save.' USING ERRCODE = '22023';
    END IF;

    IF p_entity = 'project_expense' THEN
      IF NOT EXISTS (SELECT 1 FROM public.projects WHERE id = (v_values->>'project_id')::uuid AND company_id = p_company_id) THEN
        RAISE EXCEPTION 'Project not found for this company.' USING ERRCODE = 'P0002';
      END IF;
      IF v_values->>'purchase_order_id' IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.purchase_orders
        WHERE id = (v_values->>'purchase_order_id')::uuid AND company_id = p_company_id AND project_id = (v_values->>'project_id')::uuid
      ) THEN
        RAISE EXCEPTION 'This purchase order belongs to another project.' USING ERRCODE = '22023';
      END IF;
    ELSE
      SELECT e.id, e.expense_type, e.status, e.voided_at INTO v_expense
      FROM public.project_expenses e
      WHERE e.id = (v_values->>'project_expense_id')::uuid AND e.company_id = p_company_id
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Supplier bill not found for this company.' USING ERRCODE = 'P0002';
      END IF;
      IF v_expense.expense_type <> 'supplier_bill' THEN
        RAISE EXCEPTION 'Payments can only be recorded against a supplier bill.' USING ERRCODE = '22023';
      END IF;
    END IF;

    v_values := v_values || jsonb_build_object('company_id', p_company_id);
    SELECT string_agg(quote_ident(c), ', ' ORDER BY c) INTO v_cols FROM unnest(v_keys || ARRAY['company_id']) AS c;

    EXECUTE format(
      'INSERT INTO public.%I (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1) RETURNING to_jsonb(%I.*)',
      v_table, v_cols, v_cols, v_table, v_table
    ) INTO v_after USING v_values;
    v_id := (v_after->>'id')::uuid;
  ELSE
    IF p_entity_id IS NULL THEN
      RAISE EXCEPTION 'Record is required.' USING ERRCODE = '22023';
    END IF;

    EXECUTE format('SELECT to_jsonb(t.*) FROM public.%I t WHERE t.id = $1 AND t.company_id = $2 FOR UPDATE', v_table)
      INTO v_before USING p_entity_id, p_company_id;
    IF v_before IS NULL THEN
      RAISE EXCEPTION 'Record not found for this company.' USING ERRCODE = 'P0002';
    END IF;
    v_id := p_entity_id;

    IF p_entity = 'project_expense_payment' AND v_before->>'voided_at' IS NOT NULL THEN
      RAISE EXCEPTION 'A voided supplier payment cannot be changed.';
    END IF;
    IF p_entity = 'project_expense' AND p_action = 'update' AND (v_before->>'status' = 'void' OR v_before->>'voided_at' IS NOT NULL) THEN
      RAISE EXCEPTION 'A cancelled expense cannot be edited.';
    END IF;

    IF p_action = 'update' THEN
      IF cardinality(v_keys) = 0 THEN
        RAISE EXCEPTION 'Nothing to change.' USING ERRCODE = '22023';
      END IF;
      IF p_entity = 'project_expense_payment' AND v_reason IS NULL THEN
        RAISE EXCEPTION 'Give a reason for changing this payment.' USING ERRCODE = '22023';
      END IF;
      IF p_entity = 'project_expense' AND v_values ? 'project_id'
         AND NOT EXISTS (SELECT 1 FROM public.projects WHERE id = (v_values->>'project_id')::uuid AND company_id = p_company_id) THEN
        RAISE EXCEPTION 'Selected project is not valid for this company.' USING ERRCODE = '22023';
      END IF;
      SELECT string_agg(format('%I = r.%I', c, c), ', ' ORDER BY c) INTO v_sets FROM unnest(v_keys) AS c;
      EXECUTE format(
        'UPDATE public.%I t SET %s FROM jsonb_populate_record(NULL::public.%I, $1) r WHERE t.id = $2 AND t.company_id = $3 RETURNING to_jsonb(t.*)',
        v_table, v_sets, v_table
      ) INTO v_after USING v_values, p_entity_id, p_company_id;
    ELSE
      IF v_reason IS NULL THEN
        RAISE EXCEPTION 'Give a reason for cancelling this record.' USING ERRCODE = '22023';
      END IF;
      IF p_entity = 'project_expense' THEN
        IF v_before->>'status' = 'void' OR v_before->>'voided_at' IS NOT NULL THEN
          RAISE EXCEPTION 'This expense is already cancelled.';
        END IF;
        IF EXISTS (
          SELECT 1 FROM public.project_expense_payments
          WHERE project_expense_id = p_entity_id AND company_id = p_company_id AND voided_at IS NULL
        ) THEN
          RAISE EXCEPTION 'This bill has active payments. Cancel its payments first, then cancel the bill.';
        END IF;
        UPDATE public.project_expenses
        SET status = 'void', voided_at = now(), voided_by = p_actor_id, void_reason = v_reason
        WHERE id = p_entity_id AND company_id = p_company_id
        RETURNING to_jsonb(project_expenses.*) INTO v_after;
      ELSE
        UPDATE public.project_expense_payments
        SET voided_at = now(), voided_by = p_actor_id, void_reason = v_reason
        WHERE id = p_entity_id AND company_id = p_company_id
        RETURNING to_jsonb(project_expense_payments.*) INTO v_after;
      END IF;
    END IF;
  END IF;

  -- A supplier bill's stored status follows its active payments. Done here, before the audit row is written,
  -- so the 'after' snapshot is what was really saved and the status never lags the payment.
  IF p_entity = 'project_expense_payment' THEN
    v_expense_id := (v_after->>'project_expense_id')::uuid;
  ELSIF p_entity = 'project_expense' AND p_action = 'update' AND v_values ? 'bill_amount' THEN
    v_expense_id := v_id;
  END IF;

  IF v_expense_id IS NOT NULL THEN
    SELECT e.id, e.expense_type, e.status, e.voided_at, e.bill_amount INTO v_expense
    FROM public.project_expenses e
    WHERE e.id = v_expense_id AND e.company_id = p_company_id
    FOR UPDATE;

    IF FOUND AND v_expense.expense_type = 'supplier_bill' AND v_expense.status <> 'void' AND v_expense.voided_at IS NULL THEN
      SELECT COALESCE(SUM(amount), 0) INTO v_paid
      FROM public.project_expense_payments
      WHERE project_expense_id = v_expense_id AND company_id = p_company_id AND voided_at IS NULL;

      v_next := CASE
        WHEN v_paid <= 0 THEN 'unpaid'
        WHEN v_paid + 0.0001 >= COALESCE(v_expense.bill_amount, 0) THEN 'paid'
        ELSE 'partially_paid'
      END;

      IF v_next IS DISTINCT FROM v_expense.status THEN
        UPDATE public.project_expenses SET status = v_next WHERE id = v_expense_id AND company_id = p_company_id;
      END IF;
    END IF;

    IF p_entity = 'project_expense' THEN
      EXECUTE 'SELECT to_jsonb(t.*) FROM public.project_expenses t WHERE t.id = $1' INTO v_after USING v_id;
    END IF;
  END IF;

  INSERT INTO public.expense_audit_log (company_id, entity_type, entity_id, action, reason, before_data, after_data, actor_id)
  VALUES (p_company_id, p_entity, v_id, p_action, v_reason, v_before, v_after, p_actor_id);

  RETURN jsonb_build_object('before', v_before, 'after', v_after);
END;
$$;

-- Lets the API see the new columns at once.
NOTIFY pgrst, 'reload schema';
