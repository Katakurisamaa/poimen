BEGIN;

ALTER TABLE public.assignment_share_links
  ADD COLUMN date_basis TEXT NOT NULL DEFAULT 'arrival'
    CHECK (date_basis IN ('arrival', 'assignment')),
  ADD COLUMN only_mine BOOLEAN NOT NULL DEFAULT FALSE,
  ADD CONSTRAINT assignment_share_links_valid_actor_scope CHECK (NOT only_mine OR date_basis = 'assignment');

CREATE INDEX idx_invites_church_assigned_at
  ON public.invites (church_id, assigned_at)
  WHERE assigned_to IS NOT NULL AND COALESCE(archived, FALSE) = FALSE;

CREATE FUNCTION public.can_manage_assignment_share(p_church_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_contexts context
    WHERE context.user_id = (SELECT auth.uid())
      AND context.church_id = p_church_id
      AND context.context_type = 'integration'
      AND context.active = TRUE
      AND (
        context.role IN ('integration_responsable', 'integration_second')
        OR context.metadata @> '{"can_dispatch_all": true}'::jsonb
      )
  ) OR EXISTS (
    SELECT 1 FROM public.profiles profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.church_id = p_church_id
      AND profile.active = TRUE
      AND LOWER(profile.role) IN ('integration_responsable', 'integration_second')
  );
$$;

-- Share the current assignments for the selected dates, even if a guest arrived much earlier.
CREATE FUNCTION public.assignment_share_guests(
  p_church_id UUID, p_start_date DATE, p_end_date DATE, p_date_basis TEXT, p_actor_id UUID
)
RETURNS SETOF public.invites
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT guest.*
  FROM public.invites guest
  WHERE guest.church_id = p_church_id
    AND COALESCE(guest.archived, FALSE) = FALSE
    AND (
      (p_date_basis = 'arrival' AND guest.arrival_date BETWEEN p_start_date AND p_end_date
        AND (guest.assigned_to IS NOT NULL OR NULLIF(LOWER(BTRIM(guest.responsible)), '') <> 'non assigné'))
      OR
      (p_date_basis = 'assignment' AND guest.assigned_to IS NOT NULL
        AND guest.assigned_at >= (p_start_date::TIMESTAMP AT TIME ZONE 'Europe/Brussels')
        AND guest.assigned_at < ((p_end_date + 1)::TIMESTAMP AT TIME ZONE 'Europe/Brussels')
        AND (p_actor_id IS NULL OR EXISTS (
          SELECT 1 FROM public.integration_assignment_history history
          WHERE history.guest_id = guest.id AND history.church_id = guest.church_id
            AND history.counselor_id = guest.assigned_to AND history.assigned_at = guest.assigned_at
            AND history.assigned_by = p_actor_id
        )))
    );
$$;

REVOKE ALL ON FUNCTION public.can_manage_assignment_share(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.assignment_share_guests(UUID, DATE, DATE, TEXT, UUID) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.preview_assignment_share(
  p_church_id UUID, p_start_date DATE, p_end_date DATE, p_date_basis TEXT, p_only_mine BOOLEAN DEFAULT FALSE
)
RETURNS SETOF public.invites
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.can_manage_assignment_share(p_church_id) THEN
    RAISE EXCEPTION 'Not allowed to share assignments for this church' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY SELECT * FROM public.assignment_share_guests(
    p_church_id, p_start_date, p_end_date, p_date_basis, CASE WHEN p_only_mine THEN auth.uid() END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.preview_assignment_share(UUID, DATE, DATE, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_assignment_share(UUID, DATE, DATE, TEXT, BOOLEAN) TO authenticated;

CREATE FUNCTION public.create_assignment_share_link(
  p_church_id UUID, p_start_date DATE, p_end_date DATE, p_token_hash TEXT, p_date_basis TEXT, p_only_mine BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (share_id UUID, expires_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date
    OR p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$'
    OR p_date_basis IS NULL OR p_date_basis NOT IN ('arrival', 'assignment')
    OR (p_only_mine AND p_date_basis <> 'assignment') THEN
    RAISE EXCEPTION 'Invalid share parameters';
  END IF;
  IF NOT public.can_manage_assignment_share(p_church_id) THEN
    RAISE EXCEPTION 'Not allowed to share assignments for this church' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  INSERT INTO public.assignment_share_links AS share
    (church_id, arrival_date, start_date, end_date, token_hash, created_by, date_basis, only_mine)
  VALUES (p_church_id, p_start_date, p_start_date, p_end_date, p_token_hash, v_user_id, p_date_basis, COALESCE(p_only_mine, FALSE))
  RETURNING share.id, share.expires_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_assignment_share_link(
  p_church_id UUID, p_start_date DATE, p_end_date DATE, p_token_hash TEXT
)
RETURNS TABLE (share_id UUID, expires_at TIMESTAMPTZ)
LANGUAGE sql SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT * FROM public.create_assignment_share_link(p_church_id, p_start_date, p_end_date, p_token_hash, 'arrival');
$$;

REVOKE ALL ON FUNCTION public.create_assignment_share_link(UUID, DATE, DATE, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_assignment_share_link(UUID, DATE, DATE, TEXT, TEXT, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_assignment_share(
  p_token TEXT,
  p_counselor_id UUID DEFAULT NULL,
  p_counselor_name TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_share public.assignment_share_links%ROWTYPE;
  v_actor_id UUID;
  v_counselors JSONB;
  v_guests JSONB := '[]'::jsonb;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Ce lien est invalide ou expiré.');
  END IF;

  SELECT * INTO v_share
  FROM public.assignment_share_links share
  WHERE share.token_hash = ENCODE(DIGEST(CONVERT_TO(p_token, 'UTF8'), 'sha256'), 'hex')
    AND share.revoked_at IS NULL AND share.expires_at > NOW();

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Ce lien est invalide ou expiré.');
  END IF;

  v_actor_id := CASE WHEN v_share.only_mine THEN v_share.created_by END;

  SELECT COALESCE(JSONB_AGG(JSONB_BUILD_OBJECT('id', counselor.id, 'name', counselor.name) ORDER BY counselor.name), '[]'::jsonb)
  INTO v_counselors
  FROM (
    SELECT
      (ARRAY_AGG(candidate.id ORDER BY candidate.priority, candidate.name))[1] AS id,
      (ARRAY_AGG(candidate.name ORDER BY candidate.priority, candidate.name))[1] AS name
    FROM (
      SELECT context.user_id AS id, NULLIF(BTRIM(context.display_name), '') AS name, 1 AS priority
      FROM public.user_contexts context
      WHERE context.church_id = v_share.church_id AND context.context_type = 'integration' AND context.active = TRUE
        AND context.role IN ('integration_responsable', 'integration_second', 'integration_conseiller')

      UNION ALL

      SELECT profile.id, NULLIF(BTRIM(profile.display_name), ''), 2
      FROM public.profiles profile
      WHERE profile.church_id = v_share.church_id AND profile.active = TRUE
        AND LOWER(profile.role) IN ('integration_responsable', 'integration_second', 'integration_conseiller', 'conseiller')

      UNION ALL

      SELECT guest.assigned_to,
        COALESCE(NULLIF(BTRIM(context.display_name), ''), NULLIF(BTRIM(profile.display_name), ''), NULLIF(BTRIM(guest.responsible), ''), 'Conseiller'),
        3
      FROM public.assignment_share_guests(v_share.church_id, v_share.start_date, v_share.end_date, v_share.date_basis, v_actor_id) guest
      LEFT JOIN public.user_contexts context
        ON context.user_id = guest.assigned_to AND context.church_id = v_share.church_id
       AND context.context_type = 'integration' AND context.active = TRUE
      LEFT JOIN public.profiles profile ON profile.id = guest.assigned_to
    ) candidate
    WHERE candidate.name IS NOT NULL
    GROUP BY COALESCE(candidate.id::TEXT, 'legacy:' || LOWER(candidate.name))
  ) counselor;

  IF p_counselor_id IS NOT NULL OR NULLIF(BTRIM(p_counselor_name), '') IS NOT NULL THEN
    SELECT COALESCE(JSONB_AGG(JSONB_BUILD_OBJECT(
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
      'origineInvitation', guest.origine_invitation,
      'parQui', guest.par_qui,
      'souhaiteEtreContacte', guest.souhaite_etre_contacte,
      'baptemeEau', guest.bapteme_eau,
      'interetFormation', guest.interet_formation,
      'interetCDM', guest.interet_cdm,
      'interetBapteme', guest.interet_bapteme,
      'commentaire', guest.commentaire
    ) ORDER BY guest.arrival_date, guest.last_name, guest.first_name), '[]'::jsonb)
    INTO v_guests
    FROM public.assignment_share_guests(v_share.church_id, v_share.start_date, v_share.end_date, v_share.date_basis, v_actor_id) guest
    WHERE guest.assigned_to = p_counselor_id
      OR (guest.assigned_to IS NULL AND LOWER(BTRIM(guest.responsible)) = LOWER(BTRIM(p_counselor_name)));
  END IF;

  RETURN JSONB_BUILD_OBJECT(
    'ok', TRUE,
    'dateBasis', v_share.date_basis,
    'arrivalDate', CASE WHEN v_share.date_basis = 'arrival' AND v_share.start_date = v_share.end_date THEN v_share.start_date END,
    'startDate', v_share.start_date,
    'endDate', v_share.end_date,
    'expiresAt', v_share.expires_at,
    'counselors', v_counselors,
    'guests', v_guests
  );
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
