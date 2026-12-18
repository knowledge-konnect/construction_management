-- Phase 1 finance safety.
-- 1. Who voided a receipt, expense, supplier payment or investor contribution, and why.
--    Investor contributions are voided instead of deleted from now on (they had no voided_at).
-- 2. A payment allocation can be removed through remove_receipt_allocation(); each removal is
--    kept in payment_allocation_reversals so the history survives.
-- 3. apply_receipt_allocation() refuses a receipt from another customer, or from another project,
--    than the invoice. Company-level receipts (project_id null) can still pay any project's invoice.
-- Written to be safe on databases where some of these columns already exist: the repo schema dump
-- and the migration history differ, so every addition is IF NOT EXISTS.

-- ── 1. Void audit columns ────────────────────────────────────────────────────
ALTER TABLE public.project_receipts
  ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS void_reason text;

ALTER TABLE public.project_expenses
  ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS void_reason text;

ALTER TABLE public.project_expense_payments
  ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS void_reason text;

ALTER TABLE public.project_investor_contributions
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS void_reason text;

CREATE INDEX IF NOT EXISTS idx_investor_contrib_active
  ON public.project_investor_contributions (project_id)
  WHERE voided_at IS NULL;

-- ── 2. Allocation removal log ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.payment_allocation_reversals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  allocation_id uuid NOT NULL,
  receipt_id uuid NOT NULL REFERENCES public.project_receipts(id) ON DELETE RESTRICT,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  allocated_amount numeric(18,2) NOT NULL,
  allocated_at timestamptz,
  reason text NOT NULL CHECK (length(btrim(reason)) > 0),
  reversed_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  reversed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_allocation_reversals_receipt
  ON public.payment_allocation_reversals (company_id, receipt_id);
CREATE INDEX IF NOT EXISTS idx_payment_allocation_reversals_invoice
  ON public.payment_allocation_reversals (company_id, invoice_id);

ALTER TABLE public.payment_allocation_reversals ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.remove_receipt_allocation(
  p_company_id uuid,
  p_allocation_id uuid,
  p_user_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_allocation record;
  v_receipt record;
  v_invoice record;
  v_receipt_allocated numeric;
  v_invoice_allocated numeric;
BEGIN
  IF p_reason IS NULL OR length(btrim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'A reason is required to remove a payment allocation.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_allocation
  FROM public.payment_allocations
  WHERE id = p_allocation_id AND company_id = p_company_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment allocation not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Same lock order as enforce_payment_allocation_balance: receipt, then invoice.
  SELECT * INTO v_receipt FROM public.project_receipts
  WHERE id = v_allocation.receipt_id AND company_id = p_company_id FOR UPDATE;
  SELECT * INTO v_invoice FROM public.invoices
  WHERE id = v_allocation.invoice_id AND company_id = p_company_id FOR UPDATE;

  -- Re-read under the locks: a concurrent removal may have won.
  PERFORM 1 FROM public.payment_allocations WHERE id = p_allocation_id AND company_id = p_company_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment allocation not found.' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.payment_allocation_reversals
    (company_id, allocation_id, receipt_id, invoice_id, allocated_amount, allocated_at, reason, reversed_by)
  VALUES
    (p_company_id, v_allocation.id, v_allocation.receipt_id, v_allocation.invoice_id,
     v_allocation.allocated_amount, v_allocation.created_at, btrim(p_reason), p_user_id);

  DELETE FROM public.payment_allocations WHERE id = p_allocation_id AND company_id = p_company_id;

  SELECT COALESCE(SUM(allocated_amount), 0) INTO v_receipt_allocated
  FROM public.payment_allocations WHERE receipt_id = v_allocation.receipt_id AND company_id = p_company_id;
  SELECT COALESCE(SUM(allocated_amount), 0) INTO v_invoice_allocated
  FROM public.payment_allocations WHERE invoice_id = v_allocation.invoice_id AND company_id = p_company_id;

  RETURN jsonb_build_object(
    'allocationId', v_allocation.id,
    'receiptId', v_allocation.receipt_id,
    'invoiceId', v_allocation.invoice_id,
    'removedAmount', v_allocation.allocated_amount,
    'receiptRemainingAfter', GREATEST(v_receipt.amount - v_receipt_allocated, 0::numeric),
    'invoiceOutstandingAfter', GREATEST(v_invoice.grand_total - v_invoice_allocated, 0::numeric)
  );
END;
$$;

-- ── 3. Allocation must match the invoice's customer and project ──────────────
CREATE OR REPLACE FUNCTION public.apply_receipt_allocation(
  p_company_id uuid,
  p_receipt_id uuid,
  p_invoice_id uuid,
  p_requested_amount numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_receipt record;
  v_invoice record;
  v_receipt_total_allocated numeric;
  v_invoice_total_allocated numeric;
  v_receipt_remaining numeric;
  v_invoice_outstanding numeric;
  v_allocated_amount numeric;
  v_allocation record;
BEGIN
  SELECT *
  INTO v_receipt
  FROM public.project_receipts
  WHERE id = p_receipt_id AND company_id = p_company_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Receipt not found.';
  END IF;

  IF v_receipt.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'A voided receipt cannot be applied to invoices.';
  END IF;

  SELECT *
  INTO v_invoice
  FROM public.invoices
  WHERE id = p_invoice_id AND company_id = p_company_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found.';
  END IF;

  IF v_invoice.status = 'Cancelled' THEN
    RAISE EXCEPTION 'Cancelled invoices cannot receive payment allocations.';
  END IF;

  IF v_invoice.status <> 'Issued' THEN
    RAISE EXCEPTION 'Only issued invoices can receive payment allocations.';
  END IF;

  IF v_receipt.customer_id IS NOT NULL AND v_receipt.customer_id IS DISTINCT FROM v_invoice.customer_id THEN
    RAISE EXCEPTION 'This receipt is from a different customer than the invoice.';
  END IF;

  IF v_receipt.project_id IS NOT NULL AND v_invoice.project_id IS NOT NULL
     AND v_receipt.project_id <> v_invoice.project_id THEN
    RAISE EXCEPTION 'This receipt belongs to a different project than the invoice.';
  END IF;

  SELECT COALESCE(SUM(allocated_amount), 0)
  INTO v_receipt_total_allocated
  FROM public.payment_allocations
  WHERE receipt_id = p_receipt_id;

  SELECT COALESCE(SUM(allocated_amount), 0)
  INTO v_invoice_total_allocated
  FROM public.payment_allocations
  WHERE invoice_id = p_invoice_id;

  v_receipt_remaining := GREATEST(v_receipt.amount - v_receipt_total_allocated, 0::numeric);
  v_invoice_outstanding := GREATEST(v_invoice.grand_total - v_invoice_total_allocated, 0::numeric);

  IF p_requested_amount IS NULL OR p_requested_amount <= 0 THEN
    RAISE EXCEPTION 'Allocation amount must be greater than zero.';
  END IF;

  IF v_receipt_remaining <= 0 THEN
    RAISE EXCEPTION 'This receipt has no remaining balance to allocate.';
  END IF;

  IF v_invoice_outstanding <= 0 THEN
    RAISE EXCEPTION 'This invoice is already fully paid.';
  END IF;

  v_allocated_amount := LEAST(p_requested_amount, v_receipt_remaining, v_invoice_outstanding);

  INSERT INTO public.payment_allocations (company_id, invoice_id, receipt_id, allocated_amount)
  VALUES (p_company_id, p_invoice_id, p_receipt_id, v_allocated_amount)
  RETURNING * INTO v_allocation;

  RETURN jsonb_build_object(
    'allocation', jsonb_build_object(
      'id', v_allocation.id,
      'companyId', v_allocation.company_id,
      'invoiceId', v_allocation.invoice_id,
      'receiptId', v_allocation.receipt_id,
      'allocatedAmount', v_allocation.allocated_amount,
      'createdAt', v_allocation.created_at
    ),
    'receiptRemaining', v_receipt_remaining,
    'invoiceOutstanding', v_invoice_outstanding,
    'allocatedAmount', v_allocated_amount
  );
END;
$$;
