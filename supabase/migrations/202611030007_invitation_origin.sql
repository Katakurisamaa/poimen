-- Persist the guest's invitation source and expose it in public share records.
ALTER TABLE public.invites
  ADD COLUMN IF NOT EXISTS origine_invitation TEXT;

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
        AND LOWER(profile.role) IN ('integration_responsable', 'integration_second', 'integration_conseiller', 'conseiller')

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
        AND guest.arrival_date BETWEEN v_share.start_date AND v_share.end_date
        AND COALESCE(guest.archived, FALSE) = FALSE
        AND guest.assigned_to IS NOT NULL

      UNION ALL

      SELECT NULL::UUID AS id, NULLIF(BTRIM(guest.responsible), '') AS name, 4 AS priority
      FROM public.invites guest
      WHERE guest.church_id = v_share.church_id
        AND guest.arrival_date BETWEEN v_share.start_date AND v_share.end_date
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
          'origineInvitation', guest.origine_invitation,
          'parQui', guest.par_qui,
          'souhaiteEtreContacte', guest.souhaite_etre_contacte,
          'baptemeEau', guest.bapteme_eau,
          'interetFormation', guest.interet_formation,
          'interetCDM', guest.interet_cdm,
          'interetBapteme', guest.interet_bapteme,
          'commentaire', guest.commentaire
        ) ORDER BY guest.arrival_date, guest.last_name, guest.first_name
      ),
      '[]'::jsonb
    )
    INTO v_guests
    FROM public.invites guest
    WHERE guest.church_id = v_share.church_id
      AND guest.arrival_date BETWEEN v_share.start_date AND v_share.end_date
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
    'arrivalDate', CASE WHEN v_share.start_date = v_share.end_date THEN v_share.start_date ELSE NULL END,
    'startDate', v_share.start_date,
    'endDate', v_share.end_date,
    'expiresAt', v_share.expires_at,
    'counselors', v_counselors,
    'guests', v_guests
  );
END;
$$;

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
          'origineInvitation', guest.origine_invitation,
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

CREATE OR REPLACE FUNCTION public.check_unassigned_invite_modification()
RETURNS TRIGGER AS $$
DECLARE
  v_role TEXT;
  v_is_special_role BOOLEAN := false;
BEGIN
  -- 0. Les services systèmes et requêtes serveur de confiance (service_role) ont les pleins pouvoirs
  IF current_user IN ('postgres', 'supabase_admin', 'service_role') OR auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  -- 1. Vérification si l'utilisateur connecté est un leader (Berger, Second, Responsable, Admin, Super Admin)
  v_role := public.get_user_role_from_profile();
  
  IF v_role IN ('super_admin', 'admin', 'integration_responsable', 'integration_second', 'berger', 'second', 'second_du_berger', 'responsable', 'responsable_de_brebi', 'coordonnateur') THEN
    v_is_special_role := true;
  ELSE
    -- Vérification dans user_contexts si le rôle actif ou accordé est un rôle de leadership
    IF EXISTS (
      SELECT 1 FROM public.user_contexts
      WHERE user_id = auth.uid()
        AND active = true
        AND role IN ('super_admin', 'admin', 'integration_responsable', 'integration_second', 'berger', 'second', 'second_du_berger', 'responsable', 'responsable_de_brebi', 'coordonnateur')
    ) THEN
      v_is_special_role := true;
    END IF;
  END IF;

  -- LES LEADERS (Berger, Second, Responsable, etc.) ONT PLEIN POUVOIR DE MODIFICATION SUR TOUS LES INVITÉS
  IF v_is_special_role THEN
    RETURN NEW;
  END IF;

  -- RÈGLES STRICTES POUR LES CONSEILLERS STANDARDS :
  IF OLD.church_id IS NOT NULL AND OLD.bergerie_id IS NULL THEN
    
    -- A. Sécurisation des informations de suivi pour les conseillers normaux
    IF (OLD.appel_abouti IS DISTINCT FROM NEW.appel_abouti) OR
       (OLD.groupe_whatsapp IS DISTINCT FROM NEW.groupe_whatsapp) OR
       (OLD.prevu_revenir IS DISTINCT FROM NEW.prevu_revenir) OR
       (OLD.est_revenu_culte IS DISTINCT FROM NEW.est_revenu_culte) OR
       (OLD.rencontre_effectuee IS DISTINCT FROM NEW.rencontre_effectuee) OR
       (OLD.visite_domicile IS DISTINCT FROM NEW.visite_domicile) OR
       (OLD.cocktail_bienvenue IS DISTINCT FROM NEW.cocktail_bienvenue) OR
       (OLD.pcnc IS DISTINCT FROM NEW.pcnc) OR
       (OLD.p101 IS DISTINCT FROM NEW.p101) OR
       (OLD.p201 IS DISTINCT FROM NEW.p201) OR
       (OLD.p301 IS DISTINCT FROM NEW.p301) OR
       (OLD.termine_pcnc IS DISTINCT FROM NEW.termine_pcnc) OR
       (OLD.bapteme_eau IS DISTINCT FROM NEW.bapteme_eau) OR
       (OLD.bapteme_esprit IS DISTINCT FROM NEW.bapteme_esprit) OR
       (OLD.veut_servir IS DISTINCT FROM NEW.veut_servir) OR
       (OLD.devenu_star IS DISTINCT FROM NEW.devenu_star) OR
       (OLD.interet_cdm IS DISTINCT FROM NEW.interet_cdm) OR
       (OLD.integre_cdm IS DISTINCT FROM NEW.integre_cdm) OR
       (OLD.priere_partage IS DISTINCT FROM NEW.priere_partage) OR
       (OLD.dans_famille_disciple IS DISTINCT FROM NEW.dans_famille_disciple) OR
       (OLD.interet_bapteme IS DISTINCT FROM NEW.interet_bapteme) OR
       (OLD.commentaire_suivi IS DISTINCT FROM NEW.commentaire_suivi) OR
       (OLD.attendance IS DISTINCT FROM NEW.attendance)
    THEN
      IF OLD.assigned_to IS NULL THEN
        RAISE EXCEPTION 'Les informations de suivi (participation CDM, culte, formations, etc.) ne peuvent pas être renseignées ou modifiées tant que l''invité n''est pas assigné à un conseiller.';
      ELSIF OLD.assigned_to IS DISTINCT FROM auth.uid() AND auth.uid() IS NOT NULL THEN
        RAISE EXCEPTION 'Seul le conseiller à qui l''invité est assigné a le droit de modifier ses informations de suivi.';
      END IF;
    END IF;

    -- B. Sécurisation des données de base d'un invité non assigné pour les conseillers normaux
    IF OLD.assigned_to IS NULL THEN
      IF NEW.assigned_to IS NULL THEN
        RAISE EXCEPTION 'Vous devez d''abord vous assigner cet invité ou demander à un responsable de vous l''assigner avant de modifier ses informations.';
      ELSE
        IF (OLD.first_name IS DISTINCT FROM NEW.first_name) OR
           (OLD.last_name IS DISTINCT FROM NEW.last_name) OR
           (OLD.civility IS DISTINCT FROM NEW.civility) OR
           (OLD.age IS DISTINCT FROM NEW.age) OR
           (OLD.phone IS DISTINCT FROM NEW.phone) OR
           (OLD.email IS DISTINCT FROM NEW.email) OR
           (OLD.address IS DISTINCT FROM NEW.address) OR
           (OLD.arrival_date IS DISTINCT FROM NEW.arrival_date) OR
           (OLD.event IS DISTINCT FROM NEW.event) OR
           (OLD.aps IS DISTINCT FROM NEW.aps) OR
           (OLD.local_church IS DISTINCT FROM NEW.local_church) OR
           (OLD.is_in_bergerie IS DISTINCT FROM NEW.is_in_bergerie) OR
           (OLD.status IS DISTINCT FROM NEW.status) OR
           (OLD.commentaire IS DISTINCT FROM NEW.commentaire) OR
           (OLD.archived IS DISTINCT FROM NEW.archived) OR
           (OLD.sms_bienvenue IS DISTINCT FROM NEW.sms_bienvenue) OR
           (OLD.priere IS DISTINCT FROM NEW.priere) OR
           (OLD.interet_evenement IS DISTINCT FROM NEW.interet_evenement) OR
           (OLD.interet_formation IS DISTINCT FROM NEW.interet_formation) OR
           (OLD.a_ete_invite IS DISTINCT FROM NEW.a_ete_invite) OR
           (OLD.origine_invitation IS DISTINCT FROM NEW.origine_invitation) OR
           (OLD.par_qui IS DISTINCT FROM NEW.par_qui)
        THEN
          RAISE EXCEPTION 'Vous devez d''abord être assigné à cet invité pour pouvoir modifier ses données personnelles.';
        END IF;
      END IF;
    END IF;

  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

NOTIFY pgrst, 'reload schema';
