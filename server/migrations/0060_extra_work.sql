-- Extra work on a project: the builder writes the work and its price, the customer approves or rejects it, and the answer
-- is kept with the name and time as proof. Approved work is added to the project value and can be invoiced.
-- No existing row is changed. Safe to run more than once. Nothing is deleted by running this file.

CREATE TABLE IF NOT EXISTS public.project_extra_works (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  project_id uuid NOT NULL,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 150),
  description text CHECK (description IS NULL OR length(description) <= 1000),
  -- The full price the customer pays, with tax
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'approved', 'rejected', 'withdrawn')),
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  decided_by_name text,
  -- true: the customer answered on their own page. false: the builder wrote down that the customer agreed.
  decided_by_customer boolean,
  decision_note text CHECK (decision_note IS NULL OR length(decision_note) <= 500),
  CONSTRAINT project_extra_works_project_fk FOREIGN KEY (company_id, project_id)
    REFERENCES public.projects (company_id, id) ON DELETE CASCADE,
  CONSTRAINT project_extra_works_answer CHECK (
    status NOT IN ('approved', 'rejected') OR (decided_at IS NOT NULL AND decided_by_name IS NOT NULL AND decided_by_customer IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_project_extra_works_project ON public.project_extra_works (project_id, created_at);
-- Only the server (service role) reads and writes it, as with the other tables.
ALTER TABLE public.project_extra_works ENABLE ROW LEVEL SECURITY;

-- The work, its price and an answer never change, so they can be used as proof. To change the price, withdraw it and send a new one.
CREATE OR REPLACE FUNCTION public.protect_extra_work()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (NEW.company_id, NEW.project_id, NEW.title, NEW.description, NEW.amount, NEW.created_at)
     IS DISTINCT FROM (OLD.company_id, OLD.project_id, OLD.title, OLD.description, OLD.amount, OLD.created_at)
     OR (OLD.status <> 'sent' AND (NEW.status, NEW.decided_at, NEW.decided_by_name, NEW.decided_by_customer, NEW.decision_note)
         IS DISTINCT FROM (OLD.status, OLD.decided_at, OLD.decided_by_name, OLD.decided_by_customer, OLD.decision_note)) THEN
    RAISE EXCEPTION 'Extra work cannot be changed after it was sent.' USING ERRCODE = '55000';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_protect_extra_work ON public.project_extra_works;
CREATE TRIGGER trg_protect_extra_work BEFORE UPDATE ON public.project_extra_works
  FOR EACH ROW EXECUTE FUNCTION public.protect_extra_work();

-- Saves the answer once, and adds approved work to the project value in the same step.
CREATE OR REPLACE FUNCTION public.answer_extra_work(
  p_company_id uuid,
  p_id uuid,
  p_status text,
  p_user_id uuid,
  p_name text,
  p_by_customer boolean,
  p_note text
)
RETURNS public.project_extra_works
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.project_extra_works;
BEGIN
  IF p_status NOT IN ('approved', 'rejected', 'withdrawn') THEN
    RAISE EXCEPTION 'Unknown answer.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v FROM public.project_extra_works WHERE id = p_id AND company_id = p_company_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Extra work not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v.status <> 'sent' THEN
    RAISE EXCEPTION 'This extra work was answered already.' USING ERRCODE = '55000';
  END IF;

  IF p_status = 'approved' THEN
    UPDATE public.projects SET contract_amount = COALESCE(contract_amount, 0) + v.amount
    WHERE id = v.project_id AND company_id = p_company_id AND deleted_at IS NULL AND status NOT IN ('completed', 'cancelled');
    IF NOT FOUND THEN
      RAISE EXCEPTION 'This project is closed.' USING ERRCODE = '55000';
    END IF;
  END IF;

  UPDATE public.project_extra_works SET
    status = p_status,
    decided_at = now(),
    decided_by = p_user_id,
    decided_by_name = p_name,
    decided_by_customer = p_by_customer,
    decision_note = NULLIF(btrim(COALESCE(p_note, '')), '')
  WHERE id = p_id
  RETURNING * INTO v;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.answer_extra_work(uuid, uuid, text, uuid, text, boolean, text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.answer_extra_work(uuid, uuid, text, uuid, text, boolean, text) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.answer_extra_work(uuid, uuid, text, uuid, text, boolean, text) FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.answer_extra_work(uuid, uuid, text, uuid, text, boolean, text) TO service_role;
  END IF;
END;
$$;

-- An invoice can ask for the money of one approved extra work. One live invoice for each.
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS extra_work_id uuid REFERENCES public.project_extra_works(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_invoices_live_extra_work
  ON public.invoices (extra_work_id)
  WHERE extra_work_id IS NOT NULL AND status <> 'Cancelled';

-- The same function as in 0057, which now also saves extra_work_id. CREATE OR REPLACE keeps its grants.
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
    cgst_rate, sgst_rate, igst_rate, payment_schedule_id, extra_work_id
  ) VALUES (
    v.company_id, v.project_id, v.customer_id, v.invoice_number, COALESCE(v.invoice_date, CURRENT_DATE), v.due_date, COALESCE(v.status, 'Draft'),
    COALESCE(v.discount_amount, 0), COALESCE(v.discount_percentage, 0), COALESCE(v.subtotal, 0), COALESCE(v.tax_amount, 0), COALESCE(v.grand_total, 0), v.notes,
    COALESCE(v.is_gst_invoice, false), COALESCE(v.tax_inclusive, false), v.supplier_gstin_snapshot, v.supplier_state_code_snapshot,
    v.customer_gstin_snapshot, v.customer_state_code_snapshot, v.place_of_supply_state_code,
    v.supply_type, COALESCE(v.reverse_charge, false), COALESCE(v.cgst_amount, 0), COALESCE(v.sgst_amount, 0), COALESCE(v.igst_amount, 0), v.tax_breakup,
    COALESCE(v.cgst_rate, 0), COALESCE(v.sgst_rate, 0), COALESCE(v.igst_rate, 0), v.payment_schedule_id, v.extra_work_id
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

NOTIFY pgrst, 'reload schema';
