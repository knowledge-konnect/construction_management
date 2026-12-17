-- Count quota when a quotation first becomes customer-facing, not when its draft is first saved.
-- The trigger runs in the same transaction as save_quotation, so a failed/stale save cannot consume a slot.

ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS quota_counted_at timestamptz;

-- Preserve the first known issue time for existing full quotations. The brand snapshot is created
-- when a quotation leaves Draft; created_at is a fallback for older records without a snapshot.
UPDATE public.documents
SET quota_counted_at = COALESCE(
  NULLIF(brand_snapshot->>'snapshotAt', '')::timestamptz,
  created_at
)
WHERE document_type = 'Quotation'
  AND status <> 'Draft'
  AND quota_counted_at IS NULL;

-- Existing usage only recorded first-save events (including drafts). Reclassify the current UTC
-- month from identifiable issued quotations. Drafts remaining in Draft no longer consume quota.
WITH current_period AS (
  SELECT
    extract(year FROM now() AT TIME ZONE 'UTC')::integer AS usage_year,
    extract(month FROM now() AT TIME ZONE 'UTC')::integer AS usage_month,
    date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS starts_at,
    (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC' AS ends_at
), full_quotation_counts AS (
  SELECT d.company_id, count(*)::integer AS quotation_count
  FROM public.documents d
  CROSS JOIN current_period p
  WHERE d.document_type = 'Quotation'
    AND d.quota_counted_at >= p.starts_at
    AND d.quota_counted_at < p.ends_at
  GROUP BY d.company_id
)
UPDATE public.company_quotation_usage AS usage_row
SET quotation_count = COALESCE((
      SELECT counts.quotation_count
      FROM full_quotation_counts AS counts
      WHERE counts.company_id = usage_row.company_id
    ), 0),
    updated_at = now()
FROM current_period p
WHERE usage_row.usage_year = p.usage_year
  AND usage_row.usage_month = p.usage_month;

WITH current_period AS (
  SELECT
    extract(year FROM now() AT TIME ZONE 'UTC')::integer AS usage_year,
    extract(month FROM now() AT TIME ZONE 'UTC')::integer AS usage_month,
    date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS starts_at,
    (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC' AS ends_at
), full_quotation_counts AS (
  SELECT d.company_id, count(*)::integer AS quotation_count
  FROM public.documents d
  CROSS JOIN current_period p
  WHERE d.document_type = 'Quotation'
    AND d.quota_counted_at >= p.starts_at
    AND d.quota_counted_at < p.ends_at
  GROUP BY d.company_id
)
INSERT INTO public.company_quotation_usage (company_id, usage_year, usage_month, quotation_count)
SELECT counts.company_id, p.usage_year, p.usage_month, counts.quotation_count
FROM full_quotation_counts AS counts
CROSS JOIN current_period p
ON CONFLICT (company_id, usage_year, usage_month)
DO UPDATE SET quotation_count = EXCLUDED.quotation_count, updated_at = now();

CREATE OR REPLACE FUNCTION public.count_quotation_quota_on_full_save()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_plan text;
  v_subscription_status text;
  v_period_end timestamptz;
  v_year integer;
  v_month integer;
  v_count integer;
BEGIN
  -- save_quotation uses INSERT ... ON CONFLICT for updates. PostgreSQL fires the
  -- BEFORE INSERT trigger before resolving that conflict, so skip counting here
  -- when the document id already exists; the subsequent BEFORE UPDATE event will
  -- see the persisted quota marker and count only a first full-status transition.
  IF TG_OP = 'INSERT' AND EXISTS (
    SELECT 1 FROM public.documents WHERE id = NEW.id
  ) THEN
    RETURN NEW;
  END IF;

  IF NEW.document_type <> 'Quotation'
     OR NEW.status = 'Draft'
     OR NEW.quota_counted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- Stamp even paid-plan quotations so a later plan downgrade cannot charge the same document.
  NEW.quota_counted_at := now();

  -- Match the application default: companies without a subscription row are on the free plan.
  INSERT INTO public.company_subscriptions (company_id, plan, status)
  VALUES (NEW.company_id, 'free', 'active')
  ON CONFLICT (company_id) DO NOTHING;

  SELECT plan, status, current_period_end
  INTO v_plan, v_subscription_status, v_period_end
  FROM public.company_subscriptions
  WHERE company_id = NEW.company_id
  FOR UPDATE;

  IF v_plan = 'paid' AND v_subscription_status = 'active'
     AND (v_period_end IS NULL OR v_period_end >= now()) THEN
    RETURN NEW;
  END IF;

  IF v_plan = 'paid' AND v_subscription_status = 'active'
     AND v_period_end < now() THEN
    UPDATE public.company_subscriptions
    SET plan = 'free', status = 'expired', updated_at = now()
    WHERE company_id = NEW.company_id;
  END IF;

  v_year := extract(year FROM now() AT TIME ZONE 'UTC')::integer;
  v_month := extract(month FROM now() AT TIME ZONE 'UTC')::integer;

  -- Atomic upsert: concurrent quotations cannot push usage above the free-plan limit (3).
  INSERT INTO public.company_quotation_usage AS usage_row
    (company_id, usage_year, usage_month, quotation_count)
  VALUES (NEW.company_id, v_year, v_month, 1)
  ON CONFLICT (company_id, usage_year, usage_month)
  DO UPDATE SET quotation_count = usage_row.quotation_count + 1, updated_at = now()
  WHERE usage_row.quotation_count < 3
  RETURNING quotation_count INTO v_count;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'You have reached your 3 generated quotation limit for this month. Drafts can still be saved.'
      USING ERRCODE = 'P0403';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_documents_count_quotation_quota ON public.documents;
CREATE TRIGGER trg_documents_count_quotation_quota
  BEFORE INSERT OR UPDATE ON public.documents
  FOR EACH ROW
  EXECUTE FUNCTION public.count_quotation_quota_on_full_save();
