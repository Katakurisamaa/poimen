-- Cellules de maison: memberships, requests, meetings and attendance.
-- All reads and writes are performed by authenticated server actions using
-- the service role after checking the caller's active cellule context.

ALTER TABLE public.user_contexts
  DROP CONSTRAINT IF EXISTS user_contexts_context_type_check;
ALTER TABLE public.user_contexts
  ADD CONSTRAINT user_contexts_context_type_check
  CHECK (context_type IN ('super_admin', 'family', 'integration', 'cellules'));

CREATE TABLE IF NOT EXISTS public.house_cells (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  city TEXT NOT NULL DEFAULT '',
  meeting_area TEXT NOT NULL DEFAULT '',
  meeting_address TEXT,
  meeting_day TEXT,
  meeting_time TIME,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  public_code UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT house_cells_latitude_range CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  CONSTRAINT house_cells_longitude_range CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180)
);

CREATE TABLE IF NOT EXISTS public.house_cell_staff (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  cell_id UUID REFERENCES public.house_cells(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('responsable', 'pilote', 'copilote')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT house_cell_staff_scope CHECK (
    (role = 'responsable' AND cell_id IS NULL) OR
    (role IN ('pilote', 'copilote') AND cell_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS house_cell_staff_cell_user_role_idx
  ON public.house_cell_staff (cell_id, user_id, role)
  WHERE cell_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS house_cell_staff_manager_user_idx
  ON public.house_cell_staff (church_id, user_id)
  WHERE role = 'responsable';
CREATE UNIQUE INDEX IF NOT EXISTS house_cell_staff_one_pilot_per_cell_idx
  ON public.house_cell_staff (cell_id)
  WHERE role = 'pilote' AND active = TRUE;
CREATE INDEX IF NOT EXISTS house_cell_staff_user_idx
  ON public.house_cell_staff (user_id, active, church_id);

CREATE TABLE IF NOT EXISTS public.house_cell_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  cell_id UUID NOT NULL REFERENCES public.house_cells(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'contacting', 'active', 'not_joined', 'declined', 'transferred', 'inactive')),
  status_reason TEXT,
  source TEXT NOT NULL DEFAULT 'added_by_manager'
    CHECK (source IN ('added_by_manager', 'added_by_pilot', 'cell_qr', 'general_qr')),
  request_message TEXT,
  comments TEXT,
  consent_to_contact BOOLEAN NOT NULL DEFAULT FALSE,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  joined_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS house_cell_members_cell_status_idx
  ON public.house_cell_members (cell_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS house_cell_members_church_status_idx
  ON public.house_cell_members (church_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.house_cell_meetings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  cell_id UUID NOT NULL REFERENCES public.house_cells(id) ON DELETE CASCADE,
  meeting_date DATE NOT NULL,
  title TEXT NOT NULL DEFAULT 'Rencontre de cellule',
  held BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (cell_id, meeting_date)
);

CREATE TABLE IF NOT EXISTS public.house_cell_attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES public.house_cell_meetings(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.house_cell_members(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'not_reported'
    CHECK (status IN ('present', 'absent', 'excused', 'not_reported')),
  comment TEXT,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (meeting_id, member_id)
);

CREATE INDEX IF NOT EXISTS house_cell_attendance_meeting_idx
  ON public.house_cell_attendance (meeting_id, status);
CREATE INDEX IF NOT EXISTS house_cell_meetings_cell_date_idx
  ON public.house_cell_meetings (cell_id, meeting_date DESC);

CREATE OR REPLACE FUNCTION public.touch_house_cell_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_house_cells_updated_at ON public.house_cells;
CREATE TRIGGER tr_house_cells_updated_at BEFORE UPDATE ON public.house_cells
  FOR EACH ROW EXECUTE FUNCTION public.touch_house_cell_updated_at();
DROP TRIGGER IF EXISTS tr_house_cell_members_updated_at ON public.house_cell_members;
CREATE TRIGGER tr_house_cell_members_updated_at BEFORE UPDATE ON public.house_cell_members
  FOR EACH ROW EXECUTE FUNCTION public.touch_house_cell_updated_at();

-- No browser role receives direct table access. Server actions authenticate
-- every caller and enforce church + cell staff scope before using service_role.
ALTER TABLE public.house_cells ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.house_cell_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.house_cell_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.house_cell_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.house_cell_attendance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.house_cells, public.house_cell_staff, public.house_cell_members,
  public.house_cell_meetings, public.house_cell_attendance FROM anon, authenticated;
GRANT ALL ON public.house_cells, public.house_cell_staff, public.house_cell_members,
  public.house_cell_meetings, public.house_cell_attendance TO service_role;

NOTIFY pgrst, 'reload schema';
