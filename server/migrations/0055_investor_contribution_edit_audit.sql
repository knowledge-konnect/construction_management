-- Investor contribution edit audit.
-- Contributions could be edited in place with no record of the old amount, date or reference.
-- 1. updated_at / updated_by on the contribution (set by the API).
-- 2. Every edit keeps the previous values in project_investor_contribution_edits (written by trigger,
--    so it cannot be skipped by a code path). Voiding is already audited (0045) and is not logged here.
-- Idempotent: safe to run more than once.

ALTER TABLE public.project_investor_contributions
  ADD COLUMN IF NOT EXISTS updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES public.users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.project_investor_contribution_edits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contribution_id uuid NOT NULL REFERENCES public.project_investor_contributions(id) ON DELETE CASCADE,
  company_id uuid NOT NULL,
  old_amount numeric(18,2) NOT NULL,
  new_amount numeric(18,2) NOT NULL,
  old_contribution_date date NOT NULL,
  new_contribution_date date NOT NULL,
  old_reference_number text,
  new_reference_number text,
  old_notes text,
  new_notes text,
  edited_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  edited_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_investor_contrib_edits_contribution
  ON public.project_investor_contribution_edits (contribution_id, edited_at DESC);

-- Backend uses the service-role key; no client access to the log.
ALTER TABLE public.project_investor_contribution_edits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.log_investor_contribution_edit()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.voided_at IS NOT DISTINCT FROM OLD.voided_at
     AND (NEW.amount IS DISTINCT FROM OLD.amount
          OR NEW.contribution_date IS DISTINCT FROM OLD.contribution_date
          OR NEW.reference_number IS DISTINCT FROM OLD.reference_number
          OR NEW.notes IS DISTINCT FROM OLD.notes) THEN
    INSERT INTO public.project_investor_contribution_edits (
      contribution_id, company_id,
      old_amount, new_amount,
      old_contribution_date, new_contribution_date,
      old_reference_number, new_reference_number,
      old_notes, new_notes,
      edited_by
    ) VALUES (
      OLD.id, OLD.company_id,
      OLD.amount, NEW.amount,
      OLD.contribution_date, NEW.contribution_date,
      OLD.reference_number, NEW.reference_number,
      OLD.notes, NEW.notes,
      NEW.updated_by
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_log_investor_contribution_edit ON public.project_investor_contributions;
CREATE TRIGGER trg_log_investor_contribution_edit
  AFTER UPDATE ON public.project_investor_contributions
  FOR EACH ROW EXECUTE FUNCTION public.log_investor_contribution_edit();
