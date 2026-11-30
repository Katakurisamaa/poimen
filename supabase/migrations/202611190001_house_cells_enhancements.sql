-- House Cells enhancements: multiplication capacity, host name, meeting visitors,
-- pastoral absence follow-up log, real cell transfers, and Integration bridge.

ALTER TABLE public.house_cells
  ADD COLUMN IF NOT EXISTS target_capacity INTEGER DEFAULT 12,
  ADD COLUMN IF NOT EXISTS host_name TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'house_cells_target_capacity_check'
      AND conrelid = 'public.house_cells'::regclass
  ) THEN
    ALTER TABLE public.house_cells
      ADD CONSTRAINT house_cells_target_capacity_check
      CHECK (target_capacity IS NULL OR (target_capacity >= 2 AND target_capacity <= 200));
  END IF;
END;
$$;

ALTER TABLE public.house_cell_meetings
  ADD COLUMN IF NOT EXISTS visitor_count INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'house_cell_meetings_visitor_count_check'
      AND conrelid = 'public.house_cell_meetings'::regclass
  ) THEN
    ALTER TABLE public.house_cell_meetings
      ADD CONSTRAINT house_cell_meetings_visitor_count_check
      CHECK (visitor_count >= 0 AND visitor_count <= 500);
  END IF;
END;
$$;

ALTER TABLE public.house_cell_members
  ADD COLUMN IF NOT EXISTS source_invite_id UUID REFERENCES public.invites(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_followup_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_followup_note TEXT,
  ADD COLUMN IF NOT EXISTS transferred_to_cell_id UUID REFERENCES public.house_cells(id) ON DELETE SET NULL;

ALTER TABLE public.house_cell_members
  DROP CONSTRAINT IF EXISTS house_cell_members_source_check;
ALTER TABLE public.house_cell_members
  ADD CONSTRAINT house_cell_members_source_check
  CHECK (source IN ('added_by_manager', 'added_by_pilot', 'cell_qr', 'general_qr', 'integration'));

CREATE INDEX IF NOT EXISTS house_cell_members_source_invite_idx
  ON public.house_cell_members (source_invite_id)
  WHERE source_invite_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';
