-- Promote planned projects that already have clear stage activity.
-- Published site updates are intentionally not used as a status signal.
UPDATE public.projects AS project
SET status = 'in_progress',
    updated_at = now()
WHERE project.status = 'planned'
  AND EXISTS (
    SELECT 1
    FROM public.project_stages AS stage
    WHERE stage.project_id = project.id
      AND (
        stage.status IN ('in_progress', 'completed')
        OR stage.actual_start_date IS NOT NULL
        OR COALESCE(stage.completion_percentage, 0) > 0
      )
  );
