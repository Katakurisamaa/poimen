-- Public read-only pages for the family serving on a specific Sunday.
-- The compact URL token is hashed before storage and links expire after 30 days.

CREATE TABLE IF NOT EXISTS public.family_service_share_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  family_id UUID NOT NULL REFERENCES public.bergeries(id) ON DELETE CASCADE,
  arrival_date DATE NOT NULL,
  token_hash TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_family_service_share_links_church_date
  ON public.family_service_share_links (church_id, arrival_date, expires_at DESC);

-- Keep the public family page compatible with installations that missed the
-- optional original-form fields patch.
ALTER TABLE public.invites
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS event TEXT DEFAULT 'Culte',
  ADD COLUMN IF NOT EXISTS aps BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS local_church BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS bapteme_eau BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS commentaire TEXT,
  ADD COLUMN IF NOT EXISTS pays TEXT DEFAULT 'Belgique',
  ADD COLUMN IF NOT EXISTS etat_civil TEXT,
  ADD COLUMN IF NOT EXISTS autre_eglise TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS a_ete_invite BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS par_qui TEXT,
  ADD COLUMN IF NOT EXISTS souhaite_etre_contacte BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS interet_formation BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS interet_cdm BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS interet_bapteme BOOLEAN DEFAULT FALSE;

ALTER TABLE public.family_service_share_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.family_service_share_links FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_family_service_share_link(
  p_church_id UUID,
  p_family_id UUID,
  p_arrival_date DATE,
  p_token_hash TEXT
)
RETURNS TABLE (share_id UUID, expires_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_church_id IS NULL OR p_family_id IS NULL OR p_arrival_date IS NULL
    OR p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid share parameters';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.user_contexts context
    WHERE context.user_id = v_user_id
      AND context.church_id = p_church_id
      AND context.context_type = 'integration'
      AND context.active = TRUE
      AND (
        context.role IN ('integration_responsable', 'integration_second')
        OR context.metadata @> '{"can_dispatch_all": true}'::jsonb
      )
  ) AND NOT EXISTS (
    SELECT 1
    FROM public.profiles profile
    WHERE profile.id = v_user_id
      AND profile.church_id = p_church_id
      AND profile.active = TRUE
      AND LOWER(profile.role) IN ('integration_responsable', 'integration_second')
  ) THEN
    RAISE EXCEPTION 'Not allowed to share family service guest records for this church';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.bergeries family
    WHERE family.id = p_family_id
      AND family.church_id = p_church_id
      AND COALESCE(family.archived, FALSE) = FALSE
  ) THEN
    RAISE EXCEPTION 'Family does not belong to this church or is archived';
  END IF;

  RETURN QUERY
  INSERT INTO public.family_service_share_links AS share
    (church_id, family_id, arrival_date, token_hash, created_by)
  VALUES
    (p_church_id, p_family_id, p_arrival_date, p_token_hash, v_user_id)
  RETURNING share.id, share.expires_at;
END;
$$;

REVOKE ALL ON FUNCTION public.create_family_service_share_link(UUID, UUID, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_family_service_share_link(UUID, UUID, DATE, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_family_service_share(
  p_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_share public.family_service_share_links%ROWTYPE;
  v_family_name TEXT;
  v_church_name TEXT;
  v_guests JSONB := '[]'::jsonb;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Ce lien est invalide ou expiré.');
  END IF;

  SELECT share.*
  INTO v_share
  FROM public.family_service_share_links share
  WHERE share.token_hash = ENCODE(DIGEST(CONVERT_TO(p_token, 'UTF8'), 'sha256'), 'hex')
    AND share.revoked_at IS NULL
    AND share.expires_at > NOW()
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Ce lien est invalide ou expiré.');
  END IF;

  SELECT family.name INTO v_family_name
  FROM public.bergeries family
  WHERE family.id = v_share.family_id;

  SELECT church.name INTO v_church_name
  FROM public.churches church
  WHERE church.id = v_share.church_id;

  SELECT COALESCE(
    JSONB_AGG(
      JSONB_BUILD_OBJECT(
        'id', guest.id,
        'arrivalDate', guest.arrival_date,
        'event', guest.event,
        'civility', guest.civility,
        'firstName', guest.first_name,
        'lastName', guest.last_name,
        'phone', guest.phone,
        'email', guest.email,
        'age', guest.age,
        'etatCivil', guest.etat_civil,
        'pays', COALESCE(
          NULLIF(BTRIM(guest.pays), ''),
          (REGEXP_MATCH(guest.commentaire, '\[(?:Pays de résidence|Pays)\s*:\s*([^\]]+)\]', 'i'))[1]
        ),
        'address', guest.address,
        'aEteInvite', guest.a_ete_invite,
        'parQui', guest.par_qui,
        'aps', guest.aps,
        'localChurch', guest.local_church,
        'autreEglise', COALESCE(
          NULLIF(BTRIM(guest.autre_eglise), ''),
          (REGEXP_MATCH(guest.commentaire, '\[(?:Autre église|Église d''origine)\s*:\s*([^\]]+)\]', 'i'))[1]
        ),
        'baptemeEau', guest.bapteme_eau,
        'interetFormation', guest.interet_formation,
        'interetCDM', guest.interet_cdm,
        'interetBapteme', guest.interet_bapteme,
        'souhaiteEtreContacte', guest.souhaite_etre_contacte,
        'commentaire', guest.commentaire
      ) ORDER BY guest.last_name, guest.first_name
    ),
    '[]'::jsonb
  )
  INTO v_guests
  FROM public.invites guest
  WHERE guest.church_id = v_share.church_id
    AND guest.arrival_date = v_share.arrival_date
    AND COALESCE(guest.archived, FALSE) = FALSE;

  RETURN JSONB_BUILD_OBJECT(
    'ok', TRUE,
    'familyId', v_share.family_id,
    'familyName', v_family_name,
    'churchName', v_church_name,
    'arrivalDate', v_share.arrival_date,
    'expiresAt', v_share.expires_at,
    'guests', v_guests
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_family_service_share(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_family_service_share(TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
