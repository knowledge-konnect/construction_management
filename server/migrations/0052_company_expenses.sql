-- Company expenses (Phase 4 of the expense work). Apply after 0051.
--
-- Company overhead that belongs to no project: rent, salaries, utilities, internet, marketing, administration.
-- Kept apart from project costs on purpose: nothing here is read by project summaries, project reports or the
-- dashboard project figures. Only owners and admins can see or change it (enforced in the API).
--
-- 1. expense_categories.applies_to: 'project' (default, every existing row), 'company' or 'both'. Project expense
--    pickers keep showing project/both categories; the company-expense page shows company/both.
-- 2. Six global company categories, inserted only if their code does not exist yet.
-- 3. company_expenses: one row per expense. Paid or unpaid (no part payments). When paid it carries the paid date
--    and the payment method. Cancelled (void) with a reason, never deleted.
-- 4. apply_company_expense_change(): create / update / void plus the expense_audit_log row (0051) in one
--    transaction. A reason is required to cancel, and to edit an expense that is already paid.
--
-- Existing data: only adds the applies_to column (default 'project') and the six new global categories.
-- No existing expense, payment or category row is changed. Idempotent.

-- ── 1. Category scope ────────────────────────────────────────────────────────
ALTER TABLE public.expense_categories
  ADD COLUMN IF NOT EXISTS applies_to text NOT NULL DEFAULT 'project';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.expense_categories'::regclass AND conname = 'expense_categories_applies_to_check'
  ) THEN
    ALTER TABLE public.expense_categories
      ADD CONSTRAINT expense_categories_applies_to_check CHECK (applies_to IN ('project', 'company', 'both'));
  END IF;
END $$;

-- ── 2. Global company categories ─────────────────────────────────────────────
INSERT INTO public.expense_categories (company_id, code, name, description, sort_order, is_active, applies_to)
VALUES
  (NULL, 'rent',           'Rent',           'Office, yard or godown rent',            110, true, 'company'),
  (NULL, 'salaries',       'Salaries',       'Office staff salaries',                  120, true, 'company'),
  (NULL, 'utilities',      'Utilities',      'Electricity, water and similar bills',   130, true, 'company'),
  (NULL, 'internet',       'Internet',       'Internet and phone bills',               140, true, 'company'),
  (NULL, 'marketing',      'Marketing',      'Advertising, brochures, site boards',    150, true, 'company'),
  (NULL, 'administration', 'Administration', 'Stationery, fees and other office costs', 160, true, 'company')
ON CONFLICT ON CONSTRAINT uq_expense_categories DO NOTHING;

-- ── 3. Company expenses ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.company_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  category_id uuid REFERENCES public.expense_categories(id) ON DELETE SET NULL,
  category text NOT NULL,
  description text NOT NULL,
  vendor_name text,
  reference_number text,
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  expense_date date NOT NULL DEFAULT CURRENT_DATE,
  status text NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'paid', 'void')),
  paid_date date,
  payment_method text CHECK (payment_method IS NULL OR payment_method IN ('cash', 'upi', 'bank_transfer', 'cheque', 'other')),
  payment_method_id uuid REFERENCES public.payment_methods(id) ON DELETE SET NULL,
  notes text,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  void_reason text,
  CONSTRAINT company_expenses_paid_details CHECK (status <> 'paid' OR (paid_date IS NOT NULL AND payment_method IS NOT NULL)),
  CONSTRAINT company_expenses_void_details CHECK ((status = 'void') = (voided_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_company_expenses_company_date
  ON public.company_expenses (company_id, expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_company_expenses_active
  ON public.company_expenses (company_id, status)
  WHERE voided_at IS NULL;

ALTER TABLE public.company_expenses ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS trg_company_expenses_updated_at ON public.company_expenses;
CREATE TRIGGER trg_company_expenses_updated_at
  BEFORE UPDATE ON public.company_expenses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- A category must be global or the company's own, and meant for company expenses.
-- A payment method must be global or the company's own.
CREATE OR REPLACE FUNCTION public.validate_company_expense_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.expense_categories
    WHERE id = NEW.category_id
      AND (company_id IS NULL OR company_id = NEW.company_id)
      AND applies_to IN ('company', 'both')
  ) THEN
    RAISE EXCEPTION 'Selected category is not a company expense category for this company.';
  END IF;

  IF NEW.payment_method_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.payment_methods
    WHERE id = NEW.payment_method_id AND (company_id IS NULL OR company_id = NEW.company_id)
  ) THEN
    RAISE EXCEPTION 'Selected payment method belongs to a different company.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_company_expenses_scope ON public.company_expenses;
CREATE TRIGGER trg_company_expenses_scope
  BEFORE INSERT OR UPDATE OF category_id, payment_method_id, company_id ON public.company_expenses
  FOR EACH ROW EXECUTE FUNCTION public.validate_company_expense_scope();

-- A cancelled company expense cannot change (clearing voided_by / created_by on user deletion is allowed).
CREATE OR REPLACE FUNCTION public.forbid_voided_company_expense_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.voided_at IS NOT NULL THEN
    IF (NEW.voided_by IS NULL OR NEW.voided_by IS NOT DISTINCT FROM OLD.voided_by)
       AND (NEW.created_by IS NULL OR NEW.created_by IS NOT DISTINCT FROM OLD.created_by)
       AND (to_jsonb(NEW) - 'voided_by' - 'created_by' - 'updated_at')
           = (to_jsonb(OLD) - 'voided_by' - 'created_by' - 'updated_at') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'A cancelled company expense cannot be changed.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_company_expenses_voided_immutable ON public.company_expenses;
CREATE TRIGGER trg_company_expenses_voided_immutable
  BEFORE UPDATE ON public.company_expenses
  FOR EACH ROW EXECUTE FUNCTION public.forbid_voided_company_expense_change();

-- ── 4. Atomic write + audit ──────────────────────────────────────────────────
-- p_action: 'create' | 'update' | 'void'. p_values holds only the columns to write (allow-list below);
-- company_id always comes from p_company_id; status 'void' is only reachable through the 'void' action.
-- Marking unpaid clears paid_date and payment details. Returns {"before": <row or null>, "after": <row>}.
-- Error codes: P0002 not found (404), 22023 bad input (400), P0001 rule (409).
CREATE OR REPLACE FUNCTION public.apply_company_expense_change(
  p_company_id uuid,
  p_actor_id uuid,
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
  v_allowed text[] := ARRAY['category_id', 'category', 'description', 'vendor_name', 'reference_number', 'amount',
                            'expense_date', 'status', 'paid_date', 'payment_method', 'payment_method_id', 'notes', 'created_by'];
  v_values jsonb := COALESCE(p_values, '{}'::jsonb);
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_keys text[];
  v_before jsonb;
  v_after jsonb;
  v_id uuid;
  v_cols text;
  v_sets text;
BEGIN
  IF p_company_id IS NULL THEN
    RAISE EXCEPTION 'Company is required.' USING ERRCODE = '22023';
  END IF;
  IF p_action NOT IN ('create', 'update', 'void') THEN
    RAISE EXCEPTION 'Unknown action.' USING ERRCODE = '22023';
  END IF;
  IF v_values->>'status' = 'void' THEN
    RAISE EXCEPTION 'Use cancel to void a company expense.' USING ERRCODE = '22023';
  END IF;

  -- Marking unpaid removes the paid details, so the row never claims a payment it does not have.
  IF v_values->>'status' = 'unpaid' THEN
    v_values := v_values || '{"paid_date": null, "payment_method": null, "payment_method_id": null}'::jsonb;
  END IF;

  SELECT COALESCE(array_agg(k ORDER BY k), ARRAY[]::text[]) INTO v_keys
  FROM jsonb_object_keys(v_values) AS k
  WHERE k = ANY (v_allowed);

  IF p_action = 'create' THEN
    IF cardinality(v_keys) = 0 THEN
      RAISE EXCEPTION 'Nothing to save.' USING ERRCODE = '22023';
    END IF;
    v_values := v_values || jsonb_build_object('company_id', p_company_id);
    SELECT string_agg(quote_ident(c), ', ' ORDER BY c) INTO v_cols FROM unnest(v_keys || ARRAY['company_id']) AS c;
    EXECUTE format(
      'INSERT INTO public.company_expenses (%s) SELECT %s FROM jsonb_populate_record(NULL::public.company_expenses, $1) RETURNING to_jsonb(company_expenses.*)',
      v_cols, v_cols
    ) INTO v_after USING v_values;
    v_id := (v_after->>'id')::uuid;
  ELSE
    IF p_entity_id IS NULL THEN
      RAISE EXCEPTION 'Record is required.' USING ERRCODE = '22023';
    END IF;
    SELECT to_jsonb(e.*) INTO v_before
    FROM public.company_expenses e
    WHERE e.id = p_entity_id AND e.company_id = p_company_id
    FOR UPDATE;
    IF v_before IS NULL THEN
      RAISE EXCEPTION 'Company expense not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_before->>'voided_at' IS NOT NULL THEN
      RAISE EXCEPTION 'A cancelled company expense cannot be changed.';
    END IF;
    v_id := p_entity_id;

    IF p_action = 'update' THEN
      IF cardinality(v_keys) = 0 THEN
        RAISE EXCEPTION 'Nothing to change.' USING ERRCODE = '22023';
      END IF;
      IF v_before->>'status' = 'paid' AND v_reason IS NULL THEN
        RAISE EXCEPTION 'Give a reason for changing an expense that is already paid.' USING ERRCODE = '22023';
      END IF;
      SELECT string_agg(format('%I = r.%I', c, c), ', ' ORDER BY c) INTO v_sets FROM unnest(v_keys) AS c;
      EXECUTE format(
        'UPDATE public.company_expenses t SET %s FROM jsonb_populate_record(NULL::public.company_expenses, $1) r WHERE t.id = $2 AND t.company_id = $3 RETURNING to_jsonb(t.*)',
        v_sets
      ) INTO v_after USING v_values, p_entity_id, p_company_id;
    ELSE
      IF v_reason IS NULL THEN
        RAISE EXCEPTION 'Give a reason for cancelling this expense.' USING ERRCODE = '22023';
      END IF;
      UPDATE public.company_expenses
      SET status = 'void', voided_at = now(), voided_by = p_actor_id, void_reason = v_reason
      WHERE id = p_entity_id AND company_id = p_company_id
      RETURNING to_jsonb(company_expenses.*) INTO v_after;
    END IF;
  END IF;

  INSERT INTO public.expense_audit_log (company_id, entity_type, entity_id, action, reason, before_data, after_data, actor_id)
  VALUES (p_company_id, 'company_expense', v_id, p_action, v_reason, v_before, v_after, p_actor_id);

  RETURN jsonb_build_object('before', v_before, 'after', v_after);
END;
$$;

-- Only the server (service_role) may call this; authorization happens in the API.
DO $grants$
DECLARE
  v_signature text := 'public.apply_company_expense_change(uuid, uuid, text, uuid, jsonb, text)';
BEGIN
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
END
$grants$;
