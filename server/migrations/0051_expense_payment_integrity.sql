-- Supplier payment integrity (Phase 2 of the expense work). Apply after 0050.
--
-- 1. expense_audit_log: who created, changed or cancelled an expense or one of its payments, why, and what it
--    looked like before and after. entity_type already allows 'company_expense' for the company-expense module
--    that comes later. Rows cannot be edited or deleted; the only allowed change is the actor being cleared
--    when the user account is deleted (ON DELETE SET NULL), so the history survives a user deletion.
-- 4. apply_expense_change(): the ONLY way the API creates, edits or cancels an expense or a supplier payment.
--    The write, the supplier-bill status recompute and the audit row happen in one function call, so one
--    transaction: if any part fails, all of it rolls back and no audit row is left behind.
-- 2. A voided supplier payment is immutable. The API refuses edits; this makes the database refuse them too.
--    The one exception is a user foreign key being cleared when that user is deleted.
-- 3. The two balance guards (no payment above the bill, no bill below its payments, no void of a bill that has
--    active payments) exist in builderdocs_final_schema.sql but in no numbered migration. They are created here
--    ONLY WHEN MISSING, so a database that already has them keeps its own definitions untouched.
--
-- Does not touch project_expenses rows, payment rows or any status. Idempotent.

-- ── 1. Audit log ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.expense_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  entity_type text NOT NULL CHECK (entity_type IN ('project_expense', 'project_expense_payment', 'company_expense')),
  entity_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('create', 'update', 'void')),
  reason text,
  before_data jsonb,
  after_data jsonb,
  actor_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expense_audit_log_void_needs_reason CHECK (action <> 'void' OR length(btrim(COALESCE(reason, ''))) > 0)
);

CREATE INDEX IF NOT EXISTS idx_expense_audit_log_entity
  ON public.expense_audit_log (company_id, entity_type, entity_id, created_at DESC);

ALTER TABLE public.expense_audit_log ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.forbid_expense_audit_log_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Deleting a user clears actor_id through its foreign key; that is the only change allowed.
  IF TG_OP = 'UPDATE' AND NEW.actor_id IS NULL
     AND (to_jsonb(NEW) - 'actor_id') = (to_jsonb(OLD) - 'actor_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'The expense audit log cannot be changed.';
END;
$$;

DROP TRIGGER IF EXISTS trg_expense_audit_log_immutable ON public.expense_audit_log;
CREATE TRIGGER trg_expense_audit_log_immutable
  BEFORE UPDATE OR DELETE ON public.expense_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.forbid_expense_audit_log_change();

-- ── 2. Voided supplier payments are immutable ────────────────────────────────
CREATE OR REPLACE FUNCTION public.forbid_voided_expense_payment_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.voided_at IS NOT NULL THEN
    -- Deleting a user clears voided_by through its foreign key (0045: ON DELETE SET NULL). Clearing a user
    -- reference is the only change allowed, so a user who once voided a payment can still be deleted.
    IF (NEW.voided_by IS NULL OR NEW.voided_by IS NOT DISTINCT FROM OLD.voided_by)
       AND (NEW.created_by IS NULL OR NEW.created_by IS NOT DISTINCT FROM OLD.created_by)
       AND (to_jsonb(NEW) - 'voided_by' - 'created_by' - 'updated_at')
           = (to_jsonb(OLD) - 'voided_by' - 'created_by' - 'updated_at') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'A voided supplier payment cannot be changed.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_expense_payment_voided_immutable ON public.project_expense_payments;
CREATE TRIGGER trg_expense_payment_voided_immutable
  BEFORE UPDATE ON public.project_expense_payments
  FOR EACH ROW EXECUTE FUNCTION public.forbid_voided_expense_payment_change();

-- ── 3. Balance guards, only when missing ─────────────────────────────────────
-- Definitions are copied unchanged from builderdocs_final_schema.sql, plus a pinned search_path.
DO $guards$
BEGIN
  IF to_regprocedure('public.enforce_project_expense_bill_balance()') IS NULL THEN
    EXECUTE $fn$
CREATE FUNCTION public.enforce_project_expense_bill_balance() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
    AS $
DECLARE
    v_paid_total numeric(18,2);
BEGIN
    IF NEW.bill_amount IS NOT DISTINCT FROM OLD.bill_amount
       AND NEW.status IS NOT DISTINCT FROM OLD.status
       AND NEW.voided_at IS NOT DISTINCT FROM OLD.voided_at THEN
        RETURN NEW;
    END IF;

    SELECT COALESCE(SUM(amount), 0)
      INTO v_paid_total
    FROM public.project_expense_payments
    WHERE project_expense_id = OLD.id
      AND company_id = OLD.company_id
      AND voided_at IS NULL;

    IF v_paid_total > NEW.bill_amount THEN
        RAISE EXCEPTION
          'Bill amount cannot be lower than active payments. Active payments: %, new bill amount: %.',
          v_paid_total, NEW.bill_amount;
    END IF;

    IF (NEW.status = 'void' OR NEW.voided_at IS NOT NULL)
       AND v_paid_total > 0 THEN
        RAISE EXCEPTION
          'An expense with active payments cannot be voided. Void or reverse its payments first.';
    END IF;

    RETURN NEW;
END;
$$;
    $fn$;
  END IF;

  IF to_regprocedure('public.enforce_project_expense_payment_balance()') IS NULL THEN
    EXECUTE $fn$
CREATE FUNCTION public.enforce_project_expense_payment_balance() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
    AS $
DECLARE
    v_expense_id uuid;
    v_company_id uuid;
    v_bill_amount numeric(18,2);
    v_expense_status text;
    v_expense_voided_at timestamptz;
    v_paid_total numeric(18,2);
    v_exclude_id uuid;
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM 1
        FROM public.project_expenses
        WHERE id = OLD.project_expense_id AND company_id = OLD.company_id
        FOR UPDATE;
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN
        RAISE EXCEPTION 'Changing company_id on an expense payment is not allowed.';
    END IF;

    v_expense_id := NEW.project_expense_id;
    v_company_id := NEW.company_id;
    IF TG_OP = 'UPDATE' THEN
        v_exclude_id := OLD.id;
    END IF;

    PERFORM 1
    FROM public.project_expenses
    WHERE id = v_expense_id AND company_id = v_company_id
    FOR UPDATE;

    SELECT bill_amount, status, voided_at
      INTO v_bill_amount, v_expense_status, v_expense_voided_at
    FROM public.project_expenses
    WHERE id = v_expense_id AND company_id = v_company_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Expense not found for this company.';
    END IF;

    -- Voiding a payment is allowed; it no longer counts toward the paid total.
    IF NEW.voided_at IS NOT NULL THEN
        RETURN NEW;
    END IF;

    IF v_expense_status = 'void' OR v_expense_voided_at IS NOT NULL THEN
        RAISE EXCEPTION 'Payments cannot be added to a voided expense.';
    END IF;

    SELECT COALESCE(SUM(amount), 0)
      INTO v_paid_total
    FROM public.project_expense_payments
    WHERE project_expense_id = v_expense_id
      AND company_id = v_company_id
      AND voided_at IS NULL
      AND (v_exclude_id IS NULL OR id <> v_exclude_id);

    IF v_paid_total + NEW.amount > v_bill_amount THEN
        RAISE EXCEPTION
          'Payment exceeds the expense outstanding amount. Available: %, requested: %.',
          v_bill_amount - v_paid_total, NEW.amount;
    END IF;

    RETURN NEW;
END;
$$;
    $fn$;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.project_expenses'::regclass AND NOT tgisinternal
      AND (tgname = 'trg_enforce_project_expense_bill_balance'
           OR tgfoid = 'public.enforce_project_expense_bill_balance()'::regprocedure)
  ) THEN
    CREATE TRIGGER trg_enforce_project_expense_bill_balance
      BEFORE UPDATE OF bill_amount, status, voided_at ON public.project_expenses
      FOR EACH ROW EXECUTE FUNCTION public.enforce_project_expense_bill_balance();
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.project_expense_payments'::regclass AND NOT tgisinternal
      AND (tgname = 'trg_enforce_project_expense_payment_balance'
           OR tgfoid = 'public.enforce_project_expense_payment_balance()'::regprocedure)
  ) THEN
    CREATE TRIGGER trg_enforce_project_expense_payment_balance
      BEFORE INSERT OR DELETE OR UPDATE ON public.project_expense_payments
      FOR EACH ROW EXECUTE FUNCTION public.enforce_project_expense_payment_balance();
  END IF;
END
$guards$;

-- ── 4. One atomic entry point for expense and payment writes ─────────────────
-- p_entity: 'project_expense' | 'project_expense_payment'. p_action: 'create' | 'update' | 'void'.
-- p_values holds only the columns to write; anything outside the allow-lists below is ignored, and company_id
-- always comes from p_company_id. The caller (server/src/projects/*.ts) has already checked authorization,
-- supplier and category scope, and the business rules; the balance triggers still apply to every write here.
-- Returns {"before": <row or null>, "after": <row>}. Error codes: P0002 not found (404), 22023 bad request (400),
-- anything else raised by a trigger or rule is P0001 (409).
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
                       'visibility_status', 'created_by'];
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

-- Only the server (service_role) may call this; authorization happens in the API.
DO $grants$
DECLARE
  v_signature text := 'public.apply_expense_change(uuid, uuid, text, text, uuid, jsonb, text)';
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
