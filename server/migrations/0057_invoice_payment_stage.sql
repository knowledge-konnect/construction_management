-- Links an invoice to the payment stage of the accepted quotation it asks for ("Ask for payment" on a project).
-- Before this, the payment plan and the invoices were not connected, so the same amount was typed twice and nobody
-- could see which stage was asked for or paid. Existing invoices keep NULL. No data is changed.

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS payment_schedule_id uuid REFERENCES public.payment_schedules(id) ON DELETE SET NULL;

-- One live invoice per payment stage. A cancelled invoice frees its stage, so it can be asked for again.
CREATE UNIQUE INDEX IF NOT EXISTS ux_invoices_live_payment_stage
  ON public.invoices (payment_schedule_id)
  WHERE payment_schedule_id IS NOT NULL AND status <> 'Cancelled';

-- The same function as in 0050, which now also saves payment_schedule_id. CREATE OR REPLACE keeps its grants.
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
    cgst_rate, sgst_rate, igst_rate, payment_schedule_id
  ) VALUES (
    v.company_id, v.project_id, v.customer_id, v.invoice_number, COALESCE(v.invoice_date, CURRENT_DATE), v.due_date, COALESCE(v.status, 'Draft'),
    COALESCE(v.discount_amount, 0), COALESCE(v.discount_percentage, 0), COALESCE(v.subtotal, 0), COALESCE(v.tax_amount, 0), COALESCE(v.grand_total, 0), v.notes,
    COALESCE(v.is_gst_invoice, false), COALESCE(v.tax_inclusive, false), v.supplier_gstin_snapshot, v.supplier_state_code_snapshot,
    v.customer_gstin_snapshot, v.customer_state_code_snapshot, v.place_of_supply_state_code,
    v.supply_type, COALESCE(v.reverse_charge, false), COALESCE(v.cgst_amount, 0), COALESCE(v.sgst_amount, 0), COALESCE(v.igst_amount, 0), v.tax_breakup,
    COALESCE(v.cgst_rate, 0), COALESCE(v.sgst_rate, 0), COALESCE(v.igst_rate, 0), v.payment_schedule_id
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
