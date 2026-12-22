-- Creates planning_integration, positionnement_integration, and PIN-protected integration_service_links
-- so monthly service plannings, Sunday sanctuary seating plans, and the /p editable share link
-- sync across all devices in Supabase.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Monthly integration service planning
CREATE TABLE IF NOT EXISTS public.planning_integration (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  month_key TEXT NOT NULL,
  weeks JSONB NOT NULL DEFAULT '[]'::jsonb,
  key_dates JSONB NOT NULL DEFAULT '{}'::jsonb,
  guidelines JSONB NOT NULL DEFAULT '{}'::jsonb,
  global_observation_members JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (church_id, month_key)
);

ALTER TABLE public.planning_integration
  ADD COLUMN IF NOT EXISTS global_observation_members JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_planning_integration_church_month
  ON public.planning_integration (church_id, month_key DESC);

ALTER TABLE public.planning_integration ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "planning_integration_select" ON public.planning_integration;
DROP POLICY IF EXISTS "planning_integration_insert" ON public.planning_integration;
DROP POLICY IF EXISTS "planning_integration_update" ON public.planning_integration;
DROP POLICY IF EXISTS "planning_integration_delete" ON public.planning_integration;
DROP POLICY IF EXISTS "planning_integration_authenticated_all" ON public.planning_integration;

CREATE POLICY "planning_integration_authenticated_all"
  ON public.planning_integration
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- 2. Sunday sanctuary seating & post positioning
CREATE TABLE IF NOT EXISTS public.positionnement_integration (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  date_culte DATE NOT NULL,
  coordination_generale TEXT NOT NULL DEFAULT '',
  cleaning_notice TEXT NOT NULL DEFAULT 'ATTENTION : TOUS LES CONSEILLERS EN SERVICE DOIVENT ASSURER LE NETTOYAGE APRÈS LE SERVICE',
  seats JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (church_id, date_culte)
);

CREATE INDEX IF NOT EXISTS idx_positionnement_integration_church_date
  ON public.positionnement_integration (church_id, date_culte DESC);

ALTER TABLE public.positionnement_integration ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "positionnement_integration_select" ON public.positionnement_integration;
DROP POLICY IF EXISTS "positionnement_integration_insert" ON public.positionnement_integration;
DROP POLICY IF EXISTS "positionnement_integration_update" ON public.positionnement_integration;
DROP POLICY IF EXISTS "positionnement_integration_delete" ON public.positionnement_integration;
DROP POLICY IF EXISTS "positionnement_integration_authenticated_all" ON public.positionnement_integration;

CREATE POLICY "positionnement_integration_authenticated_all"
  ON public.positionnement_integration
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- 3. Permanent PIN-protected share link for /p (Service & Culte: Planning + Positionnement)
-- Accessed strictly via Next.js server actions and /api/service-portal using service_role.
CREATE TABLE IF NOT EXISTS public.integration_service_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id UUID NOT NULL UNIQUE REFERENCES public.churches(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  pin_salt TEXT NOT NULL DEFAULT '',
  pin_hash TEXT NOT NULL DEFAULT '',
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ
);

ALTER TABLE public.integration_service_links
  ADD COLUMN IF NOT EXISTS pin_salt TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pin_hash TEXT NOT NULL DEFAULT '';

ALTER TABLE public.integration_service_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.integration_service_links FROM PUBLIC, anon, authenticated;

-- 4. Ensure cr_culte table exists for Sunday service reports
CREATE TABLE IF NOT EXISTS public.cr_culte (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id UUID REFERENCES public.churches(id) ON DELETE SET NULL,
  date_culte DATE NOT NULL DEFAULT CURRENT_DATE,
  salle_reception TEXT,
  effectif_global INTEGER DEFAULT 0,
  avec_coordonnees INTEGER DEFAULT 0,
  adultes_hommes INTEGER DEFAULT 0,
  adultes_femmes INTEGER DEFAULT 0,
  ados INTEGER DEFAULT 0,
  enfants INTEGER DEFAULT 0,
  aps INTEGER DEFAULT 0,
  piliers_12 TEXT DEFAULT '0',
  sans_eglise_locale INTEGER DEFAULT 0,
  avec_eglise_locale INTEGER DEFAULT 0,
  autre_eglise_icc TEXT DEFAULT '/',
  cadeaux_offerts INTEGER DEFAULT 0,
  salon_lounge_effectif INTEGER DEFAULT 0,
  bibles_distribuees INTEGER DEFAULT 0,
  cadeaux_recus INTEGER DEFAULT 0,
  souhait_pcnc INTEGER DEFAULT 0,
  souhait_suivi INTEGER DEFAULT 0,
  desir_servir INTEGER DEFAULT 0,
  rdv_pastoral INTEGER DEFAULT 0,
  cdm_souhait INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.cr_culte ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';

COMMIT;
