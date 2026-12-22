-- 1. Stores a permanent share_token on counselor_followup_links and integration_service_links
--    so the URL never changes when rotating the 4-digit PIN or toggling access ON/OFF.
-- 2. Adds church_useful_links so each church can centralize its external links
--    (Salon Lounge, PCNC, RDV pastoraux, Baptême, Servir, etc.) alongside Poimén links.

BEGIN;

ALTER TABLE public.counselor_followup_links
  ADD COLUMN IF NOT EXISTS share_token TEXT;

ALTER TABLE public.integration_service_links
  ADD COLUMN IF NOT EXISTS share_token TEXT;

CREATE TABLE IF NOT EXISTS public.church_useful_links (
  church_id UUID PRIMARY KEY REFERENCES public.churches(id) ON DELETE CASCADE,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.church_useful_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.church_useful_links FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
