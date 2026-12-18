-- Project <-> source quotation integrity.
--
-- Why:
--   * ux_projects_company_source_document also counted soft-deleted projects, so deleting a project left its
--     quotation permanently "already linked". The index now covers live projects only.
--   * "One project per quotation revision chain" was only checked by the API before the insert, so two concurrent
--     requests (or two different revisions) could both pass. The check now also runs in the database, under an
--     advisory lock per chain, so the second request fails with a unique violation (SQLSTATE 23505).
--   * Customer / quotation matching was only checked when a project was created. The trigger now also runs when the
--     project's customer changes.
--
-- Affects: public.projects (index ux_projects_company_source_document, trigger trg_projects_source_validation),
--          function public.validate_project_source_quotation(). No data is changed.
--
-- Project numbers are NOT made reusable: UNIQUE (company_id, project_number) is kept as is, and the API now counts
-- soft-deleted projects when it picks the next number and retries on a collision.

DROP INDEX IF EXISTS public.ux_projects_company_source_document;

CREATE UNIQUE INDEX IF NOT EXISTS ux_projects_company_source_document
  ON public.projects (company_id, source_document_id)
  WHERE source_document_id IS NOT NULL AND deleted_at IS NULL;

CREATE OR REPLACE FUNCTION public.validate_project_source_quotation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  src public.documents%ROWTYPE;
  v_source_changed boolean;
  v_root uuid;
  v_chain uuid[];
BEGIN
  IF NEW.source_document_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_source_changed := TG_OP = 'INSERT'
    OR NEW.source_document_id IS DISTINCT FROM OLD.source_document_id
    OR NEW.company_id IS DISTINCT FROM OLD.company_id;

  SELECT *
  INTO src
  FROM public.documents
  WHERE id = NEW.source_document_id
    AND company_id = NEW.company_id
    AND is_deleted = false;

  IF NOT FOUND THEN
    -- A quotation deleted after the project was created must not block unrelated edits of the project.
    IF v_source_changed THEN
      RAISE EXCEPTION 'source_document_id not found in same company';
    END IF;
    RETURN NEW;
  END IF;

  IF v_source_changed THEN
    IF src.document_type <> 'Quotation' THEN
      RAISE EXCEPTION 'source_document_id must reference document_type Quotation';
    END IF;

    IF src.status <> 'Accepted' THEN
      RAISE EXCEPTION 'Only Accepted quotation can be used for conversion';
    END IF;

    -- The revision chain of the quotation: the original, every revision, and revisions of revisions.
    WITH RECURSIVE ancestors AS (
      SELECT d.id, d.revision_of, 1 AS depth
      FROM public.documents d
      WHERE d.id = NEW.source_document_id AND d.company_id = NEW.company_id
      UNION ALL
      SELECT d.id, d.revision_of, a.depth + 1
      FROM public.documents d
      JOIN ancestors a ON d.id = a.revision_of
      WHERE d.company_id = NEW.company_id AND a.depth < 50
    )
    SELECT id INTO v_root FROM ancestors ORDER BY depth DESC LIMIT 1;

    WITH RECURSIVE chain AS (
      SELECT d.id, 1 AS depth
      FROM public.documents d
      WHERE d.id = v_root AND d.company_id = NEW.company_id
      UNION ALL
      SELECT d.id, c.depth + 1
      FROM public.documents d
      JOIN chain c ON d.revision_of = c.id
      WHERE d.company_id = NEW.company_id AND c.depth < 50
    )
    SELECT array_agg(id) INTO v_chain FROM chain;

    -- Serialises concurrent requests for the same chain until this transaction ends, so the check below sees
    -- the other request's row once it has committed.
    PERFORM pg_advisory_xact_lock(hashtextextended('project_source_chain:' || v_root::text, 0));

    IF EXISTS (
      SELECT 1
      FROM public.projects p
      WHERE p.company_id = NEW.company_id
        AND p.deleted_at IS NULL
        AND p.source_document_id = ANY (v_chain)
        AND p.id <> NEW.id
    ) THEN
      RAISE EXCEPTION USING
        ERRCODE = '23505',
        MESSAGE = 'duplicate key value violates unique constraint "ux_projects_company_source_document": this quotation, or another version of it, is already linked to a project',
        CONSTRAINT = 'ux_projects_company_source_document';
    END IF;
  END IF;

  IF NEW.customer_id IS NOT NULL AND src.customer_id IS NOT NULL AND NEW.customer_id <> src.customer_id THEN
    RAISE EXCEPTION 'Project customer must match the source quotation customer.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_projects_source_validation ON public.projects;

CREATE TRIGGER trg_projects_source_validation
  BEFORE INSERT OR UPDATE OF source_document_id, company_id, customer_id
  ON public.projects
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_project_source_quotation();
