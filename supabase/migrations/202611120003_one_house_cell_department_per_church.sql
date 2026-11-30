-- A church has one House Cell department, which is represented by its single
-- active department responsible. That department can contain many house cells.

DO $$
DECLARE
  duplicate_manager RECORD;
BEGIN
  FOR duplicate_manager IN
    SELECT id, church_id, user_id
    FROM (
      SELECT id, church_id, user_id,
             row_number() OVER (PARTITION BY church_id ORDER BY created_at, id) AS position
      FROM public.house_cell_staff
      WHERE role = 'responsable' AND active = TRUE
    ) ranked
    WHERE position > 1
  LOOP
    UPDATE public.house_cell_staff
    SET active = FALSE
    WHERE id = duplicate_manager.id;

    UPDATE public.user_contexts
    SET active = FALSE
    WHERE user_id = duplicate_manager.user_id
      AND church_id = duplicate_manager.church_id
      AND context_type = 'cellules'
      AND role = 'responsable_cellules'
      AND active = TRUE;
  END LOOP;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS house_cell_staff_one_responsible_per_church_idx
  ON public.house_cell_staff (church_id)
  WHERE role = 'responsable' AND active = TRUE;
