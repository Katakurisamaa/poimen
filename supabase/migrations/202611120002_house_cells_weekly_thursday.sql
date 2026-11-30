-- All house cells share the weekly Thursday schedule starting at 19:00.
UPDATE public.house_cells
SET meeting_day = 'Jeudi',
    meeting_time = TIME '19:00',
    updated_at = now()
WHERE meeting_day IS DISTINCT FROM 'Jeudi'
   OR meeting_time IS DISTINCT FROM TIME '19:00';

ALTER TABLE public.house_cells
  ALTER COLUMN meeting_day SET DEFAULT 'Jeudi',
  ALTER COLUMN meeting_day SET NOT NULL,
  ALTER COLUMN meeting_time SET DEFAULT TIME '19:00',
  ALTER COLUMN meeting_time SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'house_cells_weekly_thursday_check'
      AND conrelid = 'public.house_cells'::regclass
  ) THEN
    ALTER TABLE public.house_cells
      ADD CONSTRAINT house_cells_weekly_thursday_check
      CHECK (meeting_day = 'Jeudi' AND meeting_time = TIME '19:00');
  END IF;
END;
$$;
