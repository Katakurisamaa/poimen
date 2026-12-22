-- Salon Lounge entries table for the Intégration workspace and public short link (/l/<church>).
-- Strictly accessed via authenticated server actions and validated public submission endpoint.

BEGIN;

CREATE TABLE IF NOT EXISTS public.salon_lounge_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  reception_date DATE NOT NULL,
  arrival_period TEXT NOT NULL,
  leader_first_name TEXT NOT NULL,
  partner_counselor_first_name TEXT NOT NULL,
  member_full_name TEXT NOT NULL,
  member_phone TEXT NOT NULL,
  pcnc_status TEXT NOT NULL,
  impact_groups_interest TEXT NOT NULL,
  pastoral_appointment TEXT NOT NULL,
  life_group_visit TEXT NOT NULL,
  partner_accompaniment TEXT NOT NULL,
  desire_to_serve TEXT NOT NULL,
  service_department TEXT NOT NULL DEFAULT '',
  interests TEXT NOT NULL DEFAULT '',
  exchange_comment TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_salon_lounge_entries_church_date
  ON public.salon_lounge_entries (church_id, reception_date DESC, created_at DESC);

ALTER TABLE public.salon_lounge_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.salon_lounge_entries FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
