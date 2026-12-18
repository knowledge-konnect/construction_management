BEGIN;

-- Migration 0031 seeds the Material Supply stage templates only when an active global
-- project type with code 'material_supply' exists, and no earlier migration creates it.
-- Without it, Material Supply projects are created with no stages.
-- This migration adds that project type and (re)seeds its six stage templates, using the
-- same stage names and template_code derivation as 0031. It is idempotent.

-- 1) Global project type (company_id NULL). Re-activates it if it already exists.
INSERT INTO public.project_types (company_id, code, name, description, sort_order, is_active)
SELECT
  NULL,
  'material_supply',
  'Construction Material Supply',
  'Supply of construction materials to builders, contractors and customers.',
  COALESCE((SELECT MAX(sort_order) FROM public.project_types WHERE company_id IS NULL), 0) + 1,
  true
ON CONFLICT ON CONSTRAINT uq_project_types
DO UPDATE SET
  is_active = true,
  updated_at = now();

-- 2) Stage templates for (material_supply, material_supply).
WITH authoritative_raw(project_code, business_model, sequence_number, stage_name) AS (
  VALUES
    ('material_supply', 'material_supply', 1, 'Customer Enquiry & Requirement'),
    ('material_supply', 'material_supply', 2, 'Quotation & Order Confirmation'),
    ('material_supply', 'material_supply', 3, 'Material Procurement / Stock Allocation'),
    ('material_supply', 'material_supply', 4, 'Quality & Quantity Verification'),
    ('material_supply', 'material_supply', 5, 'Dispatch & Transportation'),
    ('material_supply', 'material_supply', 6, 'Site Delivery & Acknowledgement')
), authoritative_defs AS (
  SELECT
    project_code,
    business_model,
    sequence_number,
    stage_name,
    regexp_replace(
      trim(both '_' from regexp_replace(
        regexp_replace(
          regexp_replace(lower(stage_name), '&', 'and', 'g'),
          '\(.*?\)',
          ' ',
          'g'
        ),
        '[^a-z0-9]+',
        '_',
        'g'
      )),
      '_+',
      '_',
      'g'
    ) AS template_code
  FROM authoritative_raw
)
INSERT INTO public.project_stage_templates (
  company_id,
  project_type_id,
  business_model,
  template_code,
  name,
  sequence_number,
  default_completion_percentage,
  is_active
)
SELECT
  NULL::uuid,
  pt.id,
  d.business_model,
  d.template_code,
  d.stage_name,
  d.sequence_number,
  0::numeric,
  true
FROM authoritative_defs d
JOIN public.project_types pt
  ON pt.company_id IS NULL
 AND pt.is_active = true
 AND lower(pt.code) = d.project_code
ON CONFLICT ON CONSTRAINT uq_project_stage_templates
DO UPDATE SET
  name = EXCLUDED.name,
  sequence_number = EXCLUDED.sequence_number,
  default_completion_percentage = EXCLUDED.default_completion_percentage,
  is_active = EXCLUDED.is_active,
  updated_at = now();

-- 3) Verify: fail the migration if the templates are not in place.
DO $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.project_stage_templates pst
  JOIN public.project_types pt ON pt.id = pst.project_type_id
  WHERE pt.company_id IS NULL
    AND pt.is_active = true
    AND pt.code = 'material_supply'
    AND pst.company_id IS NULL
    AND pst.business_model = 'material_supply'
    AND pst.is_active = true;

  IF v_count < 6 THEN
    RAISE EXCEPTION '0047 failed: expected 6 active material_supply stage templates, found %.', v_count;
  END IF;
END $$;

COMMIT;
