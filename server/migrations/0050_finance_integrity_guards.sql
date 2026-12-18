-- Finance integrity guards.
--
-- A. Payment allocation scope. apply_receipt_allocation() (0045) checks customer and project, but a
--    receipt with no customer slipped through (the API refuses it, the database did not) and nothing
--    checked rows written any other way. This trigger holds the same rules on every insert, and on
--    any change of receipt_id / invoice_id:
--      - the receipt must have a customer, and it must be the invoice's customer;
--      - a project receipt may only pay an invoice of the same project;
--      - a company-level receipt (project_id null) or a company-level invoice may still cross projects.
--    The existing balance trigger (trg_enforce_payment_allocation_balance) is not touched; this one
--    sorts after it by name, so the receipt/invoice locks it takes are already held when this reads.
--
-- B. An allocated receipt or invoice cannot change customer, project or company. Without this, an
--    allocation could be left pointing at a customer or project it no longer matches. Each trigger
--    locks its own row before counting allocations, so it serialises with apply_receipt_allocation()
--    (which locks the receipt, then the invoice, FOR UPDATE).
--
-- C. Supplier bill status follows its payments:
--      unpaid          no active payments
--      partially_paid  0 < active payments < bill_amount
--      paid            active payments >= bill_amount
--    Voided bills keep 'void'. Payments are the source of truth for supplier outstanding
--    (BUSINESS_RULES.md). The status is now derived by the database, both when the bill is written and
--    whenever one of its payments is added, changed, voided or removed, so a failure between the payment
--    insert and the app's follow-up status update can no longer leave the status stale.
--    server/src/projects/expensePayments.ts keeps calling recomputeExpenseStatus(); it now writes the
--    value the database already holds.
--    Step C4 repairs bills whose stored status already disagrees with their payments.
--
-- D. Atomic invoice save. server/src/invoices.ts used to insert the invoice, then its items, and on
--    update to delete the items and insert new ones, as separate requests. A failure part-way left an
--    invoice with no items, or with the old items gone. create_invoice_with_items() and
--    update_invoice_with_items() do each save in one transaction. The server still computes the
--    totals (computeInvoiceFinancials) and passes them in; the functions only write. Authorization
--    stays in the API: the company id comes from the caller's membership, and the update locks the
--    invoice row and refuses anything that is no longer a Draft. Execute is limited to service_role.
--    Apply this migration before deploying the server that calls these functions.
--
-- Not changed: enforce_* balance triggers, apply_receipt_allocation(), remove_receipt_allocation().
-- Idempotent: functions use CREATE OR REPLACE, triggers are dropped and recreated, the repair is
-- a no-op once the data agrees.

-- ── A. Allocation scope ──────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.enforce_payment_allocation_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_receipt record;
  v_invoice record;
BEGIN
  SELECT customer_id, project_id
    INTO v_receipt
  FROM public.project_receipts
  WHERE id = NEW.receipt_id AND company_id = NEW.company_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Receipt not found for this company.';
  END IF;

  SELECT customer_id, project_id
    INTO v_invoice
  FROM public.invoices
  WHERE id = NEW.invoice_id AND company_id = NEW.company_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found for this company.';
  END IF;

  IF v_receipt.customer_id IS NULL THEN
    RAISE EXCEPTION 'Add the customer to this receipt before applying it to an invoice.';
  END IF;

  IF v_receipt.customer_id IS DISTINCT FROM v_invoice.customer_id THEN
    RAISE EXCEPTION 'This receipt is from a different customer than the invoice.';
  END IF;

  IF v_receipt.project_id IS NOT NULL AND v_invoice.project_id IS NOT NULL
     AND v_receipt.project_id <> v_invoice.project_id THEN
    RAISE EXCEPTION 'This receipt belongs to a different project than the invoice.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payment_allocation_scope ON public.payment_allocations;
CREATE TRIGGER trg_payment_allocation_scope
  BEFORE INSERT OR UPDATE OF receipt_id, invoice_id, company_id ON public.payment_allocations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_payment_allocation_scope();

-- ── B. Scope of an allocated receipt / invoice is frozen ─────────────────────
CREATE OR REPLACE FUNCTION public.forbid_allocated_receipt_scope_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.customer_id IS NOT DISTINCT FROM OLD.customer_id
     AND NEW.project_id IS NOT DISTINCT FROM OLD.project_id
     AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id THEN
    RETURN NEW;
  END IF;

  -- Wait for any allocation in flight on this receipt, then count what is committed.
  PERFORM 1 FROM public.project_receipts WHERE id = OLD.id FOR UPDATE;

  IF EXISTS (SELECT 1 FROM public.payment_allocations WHERE receipt_id = OLD.id) THEN
    RAISE EXCEPTION 'The customer and project of a receipt cannot change while it has payment allocations. Remove the allocations first.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.forbid_allocated_invoice_scope_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.customer_id IS NOT DISTINCT FROM OLD.customer_id
     AND NEW.project_id IS NOT DISTINCT FROM OLD.project_id
     AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id THEN
    RETURN NEW;
  END IF;

  PERFORM 1 FROM public.invoices WHERE id = OLD.id FOR UPDATE;

  IF EXISTS (SELECT 1 FROM public.payment_allocations WHERE invoice_id = OLD.id) THEN
    RAISE EXCEPTION 'The customer and project of an invoice cannot change while it has payment allocations. Remove the allocations first.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_receipts_allocated_scope_frozen ON public.project_receipts;
CREATE TRIGGER trg_receipts_allocated_scope_frozen
  BEFORE UPDATE OF customer_id, project_id, company_id ON public.project_receipts
  FOR EACH ROW EXECUTE FUNCTION public.forbid_allocated_receipt_scope_change();

DROP TRIGGER IF EXISTS trg_invoices_allocated_scope_frozen ON public.invoices;
CREATE TRIGGER trg_invoices_allocated_scope_frozen
  BEFORE UPDATE OF customer_id, project_id, company_id ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.forbid_allocated_invoice_scope_change();

-- ── C. Supplier bill status follows its payments ─────────────────────────────
-- C1. One definition of the rule.
CREATE OR REPLACE FUNCTION public.supplier_bill_expected_status(
  p_expense_id uuid,
  p_company_id uuid,
  p_bill_amount numeric
)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN paid.total <= 0 THEN 'unpaid'
    WHEN paid.total >= COALESCE(p_bill_amount, 0) THEN 'paid'
    ELSE 'partially_paid'
  END
  FROM (
    SELECT COALESCE(SUM(amount), 0) AS total
    FROM public.project_expense_payments
    WHERE project_expense_id = p_expense_id
      AND company_id = p_company_id
      AND voided_at IS NULL
  ) paid;
$$;

-- C2. When the bill itself is written.
-- Fires on bill_amount/status/voided_at/expense_type; sorts after trg_enforce_project_expense_bill_balance,
-- which has already rejected a bill below its active payments.
CREATE OR REPLACE FUNCTION public.sync_supplier_bill_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.expense_type = 'supplier_bill' AND NEW.status <> 'void' AND NEW.voided_at IS NULL THEN
    NEW.status := public.supplier_bill_expected_status(NEW.id, NEW.company_id, NEW.bill_amount);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_supplier_bill_status ON public.project_expenses;
CREATE TRIGGER trg_sync_supplier_bill_status
  BEFORE INSERT OR UPDATE OF bill_amount, status, voided_at, expense_type ON public.project_expenses
  FOR EACH ROW EXECUTE FUNCTION public.sync_supplier_bill_status();

-- C3. When a payment is added, changed, voided or removed.
-- A no-op write to status re-runs C2 for the bill. The payment table's own BEFORE trigger
-- (enforce_project_expense_payment_balance) has already locked the bill row in this transaction.
CREATE OR REPLACE FUNCTION public.refresh_supplier_bill_status_from_payment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.project_expenses
    SET status = status
    WHERE id = NEW.project_expense_id AND company_id = NEW.company_id
      AND expense_type = 'supplier_bill' AND status <> 'void';
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.project_expenses
    SET status = status
    WHERE id = OLD.project_expense_id AND company_id = OLD.company_id
      AND expense_type = 'supplier_bill' AND status <> 'void';
  ELSE
    UPDATE public.project_expenses
    SET status = status
    WHERE id IN (OLD.project_expense_id, NEW.project_expense_id) AND company_id = NEW.company_id
      AND expense_type = 'supplier_bill' AND status <> 'void';
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_refresh_supplier_bill_status ON public.project_expense_payments;
CREATE TRIGGER trg_refresh_supplier_bill_status
  AFTER INSERT OR DELETE OR UPDATE OF amount, voided_at, project_expense_id ON public.project_expense_payments
  FOR EACH ROW EXECUTE FUNCTION public.refresh_supplier_bill_status_from_payment();

-- C4. Repair bills whose stored status disagrees with their payments (a no-op write fires C2).
-- The review of 2026-12-18 found one supplier bill marked 'paid' with no payments.
UPDATE public.project_expenses e
SET status = e.status
WHERE e.expense_type = 'supplier_bill'
  AND e.status <> 'void'
  AND e.voided_at IS NULL
  AND e.status IS DISTINCT FROM public.supplier_bill_expected_status(e.id, e.company_id, e.bill_amount);

-- ── D. Atomic invoice save ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.create_invoice_with_items(
  p_invoice jsonb,
  p_items jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.invoices;
  v_id uuid;
BEGIN
  IF p_invoice IS NULL OR jsonb_typeof(p_invoice) <> 'object' THEN
    RAISE EXCEPTION 'Invoice details are required.' USING ERRCODE = '22023';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one invoice item is required.' USING ERRCODE = '22023';
  END IF;

  v := jsonb_populate_record(NULL::public.invoices, p_invoice);
  IF v.company_id IS NULL OR v.customer_id IS NULL OR v.invoice_number IS NULL THEN
    RAISE EXCEPTION 'Company, customer and invoice number are required.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.invoices (
    company_id, project_id, customer_id, invoice_number, invoice_date, due_date, status,
    discount_amount, discount_percentage, subtotal, tax_amount, grand_total, notes,
    is_gst_invoice, tax_inclusive, supplier_gstin_snapshot, supplier_state_code_snapshot,
    customer_gstin_snapshot, customer_state_code_snapshot, place_of_supply_state_code,
    supply_type, reverse_charge, cgst_amount, sgst_amount, igst_amount, tax_breakup,
    cgst_rate, sgst_rate, igst_rate
  ) VALUES (
    v.company_id, v.project_id, v.customer_id, v.invoice_number, COALESCE(v.invoice_date, CURRENT_DATE), v.due_date, COALESCE(v.status, 'Draft'),
    COALESCE(v.discount_amount, 0), COALESCE(v.discount_percentage, 0), COALESCE(v.subtotal, 0), COALESCE(v.tax_amount, 0), COALESCE(v.grand_total, 0), v.notes,
    COALESCE(v.is_gst_invoice, false), COALESCE(v.tax_inclusive, false), v.supplier_gstin_snapshot, v.supplier_state_code_snapshot,
    v.customer_gstin_snapshot, v.customer_state_code_snapshot, v.place_of_supply_state_code,
    v.supply_type, COALESCE(v.reverse_charge, false), COALESCE(v.cgst_amount, 0), COALESCE(v.sgst_amount, 0), COALESCE(v.igst_amount, 0), v.tax_breakup,
    COALESCE(v.cgst_rate, 0), COALESCE(v.sgst_rate, 0), COALESCE(v.igst_rate, 0)
  )
  RETURNING id INTO v_id;

  INSERT INTO public.invoice_items (
    invoice_id, description, quantity, unit, rate, tax_percentage, tax_amount, total_amount, display_order,
    hsn_sac_code, tax_treatment, cgst_rate, sgst_rate, igst_rate, cgst_amount, sgst_amount, igst_amount
  )
  SELECT
    v_id, r.description, COALESCE(r.quantity, 1), r.unit, COALESCE(r.rate, 0), COALESCE(r.tax_percentage, 0),
    COALESCE(r.tax_amount, 0), COALESCE(r.total_amount, 0), COALESCE(r.display_order, 0),
    r.hsn_sac_code, COALESCE(r.tax_treatment, 'taxable'), COALESCE(r.cgst_rate, 0), COALESCE(r.sgst_rate, 0), COALESCE(r.igst_rate, 0),
    COALESCE(r.cgst_amount, 0), COALESCE(r.sgst_amount, 0), COALESCE(r.igst_amount, 0)
  FROM jsonb_populate_recordset(NULL::public.invoice_items, p_items) AS r;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_invoice_with_items(
  p_company_id uuid,
  p_invoice_id uuid,
  p_updates jsonb,
  p_items jsonb DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_current public.invoices;
  v_new public.invoices;
  v_changes jsonb;
BEGIN
  SELECT * INTO v_current
  FROM public.invoices
  WHERE id = p_invoice_id AND company_id = p_company_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found for this company.' USING ERRCODE = 'P0002';
  END IF;
  IF v_current.status <> 'Draft' THEN
    RAISE EXCEPTION 'Issued or cancelled invoices are read-only and cannot be edited.' USING ERRCODE = '55000';
  END IF;

  IF p_items IS NOT NULL AND (jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0) THEN
    RAISE EXCEPTION 'At least one invoice item is required.' USING ERRCODE = '22023';
  END IF;

  -- Only these columns can be changed here; status and company stay out (issue and cancel have their own paths).
  SELECT COALESCE(jsonb_object_agg(e.key, e.value), '{}'::jsonb) INTO v_changes
  FROM jsonb_each(COALESCE(p_updates, '{}'::jsonb)) AS e
  WHERE e.key = ANY (ARRAY[
    'customer_id', 'project_id', 'invoice_number', 'invoice_date', 'due_date', 'notes',
    'is_gst_invoice', 'tax_inclusive', 'supplier_gstin_snapshot', 'supplier_state_code_snapshot',
    'customer_gstin_snapshot', 'customer_state_code_snapshot', 'place_of_supply_state_code',
    'supply_type', 'reverse_charge', 'discount_amount', 'discount_percentage', 'subtotal',
    'tax_amount', 'grand_total', 'cgst_amount', 'sgst_amount', 'igst_amount', 'tax_breakup',
    'cgst_rate', 'sgst_rate', 'igst_rate'
  ]);

  v_new := jsonb_populate_record(v_current, v_changes);

  UPDATE public.invoices SET
    customer_id = v_new.customer_id,
    project_id = v_new.project_id,
    invoice_number = v_new.invoice_number,
    invoice_date = v_new.invoice_date,
    due_date = v_new.due_date,
    notes = v_new.notes,
    is_gst_invoice = v_new.is_gst_invoice,
    tax_inclusive = v_new.tax_inclusive,
    supplier_gstin_snapshot = v_new.supplier_gstin_snapshot,
    supplier_state_code_snapshot = v_new.supplier_state_code_snapshot,
    customer_gstin_snapshot = v_new.customer_gstin_snapshot,
    customer_state_code_snapshot = v_new.customer_state_code_snapshot,
    place_of_supply_state_code = v_new.place_of_supply_state_code,
    supply_type = v_new.supply_type,
    reverse_charge = v_new.reverse_charge,
    discount_amount = v_new.discount_amount,
    discount_percentage = v_new.discount_percentage,
    subtotal = v_new.subtotal,
    tax_amount = v_new.tax_amount,
    grand_total = v_new.grand_total,
    cgst_amount = v_new.cgst_amount,
    sgst_amount = v_new.sgst_amount,
    igst_amount = v_new.igst_amount,
    tax_breakup = v_new.tax_breakup,
    cgst_rate = v_new.cgst_rate,
    sgst_rate = v_new.sgst_rate,
    igst_rate = v_new.igst_rate,
    updated_at = now()
  WHERE id = p_invoice_id AND company_id = p_company_id;

  IF p_items IS NOT NULL THEN
    DELETE FROM public.invoice_items WHERE invoice_id = p_invoice_id;

    INSERT INTO public.invoice_items (
      invoice_id, description, quantity, unit, rate, tax_percentage, tax_amount, total_amount, display_order,
      hsn_sac_code, tax_treatment, cgst_rate, sgst_rate, igst_rate, cgst_amount, sgst_amount, igst_amount
    )
    SELECT
      p_invoice_id, r.description, COALESCE(r.quantity, 1), r.unit, COALESCE(r.rate, 0), COALESCE(r.tax_percentage, 0),
      COALESCE(r.tax_amount, 0), COALESCE(r.total_amount, 0), COALESCE(r.display_order, 0),
      r.hsn_sac_code, COALESCE(r.tax_treatment, 'taxable'), COALESCE(r.cgst_rate, 0), COALESCE(r.sgst_rate, 0), COALESCE(r.igst_rate, 0),
      COALESCE(r.cgst_amount, 0), COALESCE(r.sgst_amount, 0), COALESCE(r.igst_amount, 0)
    FROM jsonb_populate_recordset(NULL::public.invoice_items, p_items) AS r;
  END IF;

  RETURN p_invoice_id;
END;
$$;

-- Only the server (service_role) may call these; authorization happens in the API.
DO $$
DECLARE
  v_signature text;
BEGIN
  FOREACH v_signature IN ARRAY ARRAY[
    'public.create_invoice_with_items(jsonb, jsonb)',
    'public.update_invoice_with_items(uuid, uuid, jsonb, jsonb)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', v_signature);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', v_signature);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', v_signature);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', v_signature);
    END IF;
  END LOOP;
END $$;
