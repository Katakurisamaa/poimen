-- Public, date-scoped counselor assignment pages. The URL token is the access
-- credential; the token is stored as a SHA-256 hash and expires after 30 days.

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.assignment_share_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  arrival_date DATE NOT NULL,
  token_hash TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_assignment_share_links_church_expiry
  ON public.assignment_share_links (church_id, expires_at DESC);

ALTER TABLE public.assignment_share_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assignment_share_links FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_assignment_share_link(
  p_church_id UUID,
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
  IF p_arrival_date IS NULL OR p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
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
    RAISE EXCEPTION 'Not allowed to share assignments for this church';
  END IF;

  RETURN QUERY
  INSERT INTO public.assignment_share_links AS share (church_id, arrival_date, token_hash, created_by)
  VALUES (p_church_id, p_arrival_date, p_token_hash, v_user_id)
  RETURNING share.id, share.expires_at;
END;
$$;

REVOKE ALL ON FUNCTION public.create_assignment_share_link(UUID, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_assignment_share_link(UUID, DATE, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_assignment_share(
  p_token TEXT,
  p_counselor_id UUID DEFAULT NULL,
  p_counselor_name TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_share public.assignment_share_links%ROWTYPE;
  v_counselors JSONB := '[]'::jsonb;
  v_guests JSONB := '[]'::jsonb;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Ce lien est invalide ou expiré.');
  END IF;

  SELECT share.*
  INTO v_share
  FROM public.assignment_share_links share
  WHERE share.token_hash = ENCODE(DIGEST(CONVERT_TO(p_token, 'UTF8'), 'sha256'), 'hex')
    AND share.revoked_at IS NULL
    AND share.expires_at > NOW()
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Ce lien est invalide ou expiré.');
  END IF;

  SELECT COALESCE(JSONB_AGG(JSONB_BUILD_OBJECT('id', counselor.id, 'name', counselor.name) ORDER BY counselor.name), '[]'::jsonb)
  INTO v_counselors
  FROM (
    SELECT
      (ARRAY_AGG(counselor_candidates.id ORDER BY counselor_candidates.priority, counselor_candidates.name))[1] AS id,
      (ARRAY_AGG(counselor_candidates.name ORDER BY counselor_candidates.priority, counselor_candidates.name))[1] AS name
    FROM (
      SELECT context.user_id AS id, NULLIF(BTRIM(context.display_name), '') AS name, 1 AS priority
      FROM public.user_contexts context
      WHERE context.church_id = v_share.church_id
        AND context.context_type = 'integration'
        AND context.active = TRUE
        AND context.role IN ('integration_responsable', 'integration_second', 'integration_conseiller')

      UNION ALL

      SELECT profile.id, NULLIF(BTRIM(profile.display_name), '') AS name, 2 AS priority
      FROM public.profiles profile
      WHERE profile.church_id = v_share.church_id
        AND profile.active = TRUE
        AND (LOWER(profile.role) IN ('integration_responsable', 'integration_second', 'integration_conseiller', 'conseiller'))

      UNION ALL

      SELECT
        guest.assigned_to AS id,
        COALESCE(NULLIF(BTRIM(context.display_name), ''), NULLIF(BTRIM(profile.display_name), ''), NULLIF(BTRIM(guest.responsible), '')) AS name,
        3 AS priority
      FROM public.invites guest
      LEFT JOIN public.user_contexts context
        ON context.user_id = guest.assigned_to
       AND context.church_id = v_share.church_id
       AND context.context_type = 'integration'
       AND context.active = TRUE
      LEFT JOIN public.profiles profile ON profile.id = guest.assigned_to
      WHERE guest.church_id = v_share.church_id
        AND guest.arrival_date = v_share.arrival_date
        AND COALESCE(guest.archived, FALSE) = FALSE
        AND guest.assigned_to IS NOT NULL

      UNION ALL

      SELECT NULL::UUID AS id, NULLIF(BTRIM(guest.responsible), '') AS name, 4 AS priority
      FROM public.invites guest
      WHERE guest.church_id = v_share.church_id
        AND guest.arrival_date = v_share.arrival_date
        AND COALESCE(guest.archived, FALSE) = FALSE
        AND guest.assigned_to IS NULL
        AND NULLIF(BTRIM(guest.responsible), '') IS NOT NULL
        AND LOWER(BTRIM(guest.responsible)) <> 'non assigné'
    ) counselor_candidates
    WHERE counselor_candidates.name IS NOT NULL
    GROUP BY COALESCE(counselor_candidates.id::TEXT, 'legacy:' || LOWER(counselor_candidates.name))
  ) counselor;

  IF p_counselor_id IS NOT NULL OR NULLIF(BTRIM(p_counselor_name), '') IS NOT NULL THEN
    SELECT COALESCE(
      JSONB_AGG(
        JSONB_BUILD_OBJECT(
          'id', guest.id,
          'civility', guest.civility,
          'firstName', guest.first_name,
          'lastName', guest.last_name,
          'age', guest.age,
          'phone', guest.phone,
          'email', guest.email,
          'address', guest.address,
          'pays', guest.pays,
          'etatCivil', guest.etat_civil,
          'arrivalDate', guest.arrival_date,
          'event', guest.event,
          'aps', guest.aps,
          'localChurch', guest.local_church,
          'autreEglise', guest.autre_eglise,
          'aEteInvite', guest.a_ete_invite,
          'parQui', guest.par_qui,
          'souhaiteEtreContacte', guest.souhaite_etre_contacte,
          'baptemeEau', guest.bapteme_eau,
          'interetFormation', guest.interet_formation,
          'interetCDM', guest.interet_cdm,
          'interetBapteme', guest.interet_bapteme,
          'commentaire', guest.commentaire
        ) ORDER BY guest.last_name, guest.first_name
      ),
      '[]'::jsonb
    )
    INTO v_guests
    FROM public.invites guest
    WHERE guest.church_id = v_share.church_id
      AND guest.arrival_date = v_share.arrival_date
      AND COALESCE(guest.archived, FALSE) = FALSE
      AND (
        (p_counselor_id IS NOT NULL AND guest.assigned_to = p_counselor_id)
        OR (
          guest.assigned_to IS NULL
          AND NULLIF(BTRIM(p_counselor_name), '') IS NOT NULL
          AND LOWER(BTRIM(guest.responsible)) = LOWER(BTRIM(p_counselor_name))
        )
      );
  END IF;

  RETURN JSONB_BUILD_OBJECT(
    'ok', TRUE,
    'arrivalDate', v_share.arrival_date,
    'expiresAt', v_share.expires_at,
    'counselors', v_counselors,
    'guests', v_guests
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_assignment_share(TEXT, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_assignment_share(TEXT, UUID, TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
