-- Use the integration attendance list instead of registered platform families.
-- Store each link's hidden guest list so it only affects this family share.

ALTER TABLE public.family_service_share_links
  ADD COLUMN IF NOT EXISTS family_name TEXT,
  ADD COLUMN IF NOT EXISTS hidden_guest_ids UUID[] NOT NULL DEFAULT '{}'::UUID[];

UPDATE public.family_service_share_links share
SET family_name = family.name
FROM public.bergeries family
WHERE share.family_name IS NULL
  AND family.id = share.family_id;

UPDATE public.family_service_share_links
SET family_name = 'Famille de service'
WHERE family_name IS NULL OR BTRIM(family_name) = '';

ALTER TABLE public.family_service_share_links
  ALTER COLUMN family_name SET NOT NULL,
  DROP COLUMN IF EXISTS family_id CASCADE;

DROP FUNCTION IF EXISTS public.create_family_service_share_link(UUID, UUID, DATE, TEXT);

CREATE OR REPLACE FUNCTION public.create_family_service_share_link(
  p_church_id UUID,
  p_family_name TEXT,
  p_arrival_date DATE,
  p_hidden_guest_ids UUID[],
  p_token_hash TEXT
)
RETURNS TABLE (share_id UUID, expires_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_family_name TEXT := UPPER(BTRIM(p_family_name));
  v_hidden_guest_ids UUID[] := COALESCE(p_hidden_guest_ids, '{}'::UUID[]);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_church_id IS NULL OR p_arrival_date IS NULL OR v_family_name IS NULL
    OR p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid share parameters';
  END IF;

  IF v_family_name NOT IN (
    'FAMILLE DE NOÉ',
    'FAMILLE DE DAVID',
    'FAMILLE CHARIS',
    'FAMILLE IT’S TIME',
    'FAMILLE GÉNÉRATION JOSUÉ',
    'FAMILLE DE MOÏSE'
  ) THEN
    RAISE EXCEPTION 'Invalid integration family';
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

  IF ARRAY_POSITION(v_hidden_guest_ids, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid hidden guest list';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM UNNEST(v_hidden_guest_ids) AS hidden(guest_id)
    LEFT JOIN public.invites guest
      ON guest.id = hidden.guest_id
     AND guest.church_id = p_church_id
     AND guest.arrival_date = p_arrival_date
     AND COALESCE(guest.archived, FALSE) = FALSE
    WHERE guest.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Hidden guests must belong to the selected church and date';
  END IF;

  RETURN QUERY
  INSERT INTO public.family_service_share_links AS share
    (church_id, family_name, arrival_date, hidden_guest_ids, token_hash, created_by)
  VALUES
    (p_church_id, v_family_name, p_arrival_date, v_hidden_guest_ids, p_token_hash, v_user_id)
  RETURNING share.id, share.expires_at;
END;
$$;

REVOKE ALL ON FUNCTION public.create_family_service_share_link(UUID, TEXT, DATE, UUID[], TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_family_service_share_link(UUID, TEXT, DATE, UUID[], TEXT) TO authenticated;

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
  v_church_name TEXT;
  v_guests JSONB := '[]'::jsonb;
  v_report_summary JSONB := '{}'::jsonb;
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

  SELECT church.name INTO v_church_name
  FROM public.churches church
  WHERE church.id = v_share.church_id;

  SELECT
    COALESCE(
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
    ),
    JSONB_BUILD_OBJECT(
      'totalRecues', COUNT(*),
      'recues_coordonnees', COUNT(*) FILTER (
        WHERE NULLIF(BTRIM(guest.phone), '') IS NOT NULL
           OR NULLIF(BTRIM(guest.email), '') IS NOT NULL
           OR NULLIF(BTRIM(guest.address), '') IS NOT NULL
      ),
      'recues_avec_eglise', COUNT(*) FILTER (WHERE guest.local_church IS TRUE),
      'recues_sans_eglise', COUNT(*) FILTER (WHERE guest.local_church IS NOT TRUE),
      'aboutis_integre_famille', COUNT(*) FILTER (WHERE guest.dans_famille_disciple IS TRUE)
    )
  INTO v_guests, v_report_summary
  FROM public.invites guest
  WHERE guest.church_id = v_share.church_id
    AND guest.arrival_date = v_share.arrival_date
    AND COALESCE(guest.archived, FALSE) = FALSE
    AND NOT (guest.id = ANY(COALESCE(v_share.hidden_guest_ids, '{}'::UUID[])));

  RETURN JSONB_BUILD_OBJECT(
    'ok', TRUE,
    'familyName', v_share.family_name,
    'churchName', v_church_name,
    'arrivalDate', v_share.arrival_date,
    'expiresAt', v_share.expires_at,
    'reportSummary', v_report_summary,
    'guests', v_guests
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_family_service_share(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_family_service_share(TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
