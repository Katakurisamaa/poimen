-- 1. Dedicated column recording whether an invited guest has now chosen our church as their local church.
-- Preserves `local_church` ("already had another local church on arrival") intact for historical analytics.
-- 2. PIN-protected counselor follow-up link (no expiration date; leaders can pause/cut and restore access at any time)
-- allowing each counselor to update their assigned guests ("Suivi et accompagnement", "Parcours et commentaires",
-- disciple family, local church choice) directly in Poimén.

BEGIN;

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

ALTER TABLE public.invites
  ADD COLUMN IF NOT EXISTS choisi_notre_eglise BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_invites_church_choisi_notre_eglise
  ON public.invites (church_id, choisi_notre_eglise)
  WHERE COALESCE(archived, FALSE) = FALSE;

CREATE TABLE IF NOT EXISTS public.counselor_followup_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  pin_salt TEXT NOT NULL,
  pin_hash TEXT NOT NULL CHECK (pin_hash ~ '^[0-9a-f]{64}$'),
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_counselor_followup_links_church
  ON public.counselor_followup_links (church_id, created_at DESC);

ALTER TABLE public.counselor_followup_links
  DROP COLUMN IF EXISTS expires_at;

DROP FUNCTION IF EXISTS public.create_counselor_followup_link(UUID, TEXT, TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.create_counselor_followup_link(UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.revoke_counselor_followup_links(UUID);

ALTER TABLE public.counselor_followup_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.counselor_followup_links FROM PUBLIC, anon, authenticated;

-- Helper: verify leader / dispatch permission for a church
CREATE OR REPLACE FUNCTION public.can_manage_counselor_followup_link(p_church_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_contexts context
    WHERE context.user_id = (SELECT auth.uid())
      AND context.active = TRUE
      AND (
        context.context_type = 'super_admin'
        OR LOWER(context.role) IN ('super_admin', 'admin')
        OR (
          context.church_id = p_church_id
          AND context.context_type = 'integration'
          AND (
            context.role IN ('integration_responsable', 'integration_second')
            OR context.metadata @> '{"can_dispatch_all": true}'::jsonb
          )
        )
      )
  ) OR EXISTS (
    SELECT 1 FROM public.profiles profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.active = TRUE
      AND (
        LOWER(profile.role) IN ('super_admin', 'admin')
        OR (
          profile.church_id = p_church_id
          AND LOWER(profile.role) IN ('integration_responsable', 'integration_second')
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.can_manage_counselor_followup_link(UUID) FROM PUBLIC, anon, authenticated;

-- Create (or replace) the church's permanent PIN-protected follow-up link
CREATE OR REPLACE FUNCTION public.create_counselor_followup_link(
  p_church_id UUID,
  p_token_hash TEXT,
  p_pin_code TEXT
)
RETURNS TABLE (link_id UUID, created_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_salt TEXT;
  v_pin_hash TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_church_id IS NULL
    OR p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$'
    OR p_pin_code IS NULL OR p_pin_code !~ '^\d{4}$' THEN
    RAISE EXCEPTION 'Paramètres de partage ou code PIN (4 chiffres) invalides.';
  END IF;
  IF NOT public.can_manage_counselor_followup_link(p_church_id) THEN
    RAISE EXCEPTION 'Not allowed to manage follow-up links for this church' USING ERRCODE = '42501';
  END IF;

  -- Keep a single link per church so pause/restore always operates cleanly on the current link
  DELETE FROM public.counselor_followup_links
  WHERE church_id = p_church_id;

  v_salt := REPLACE(gen_random_uuid()::TEXT, '-', '');
  v_pin_hash := ENCODE(DIGEST(CONVERT_TO(v_salt || ':' || p_pin_code, 'UTF8'), 'sha256'), 'hex');

  RETURN QUERY
  INSERT INTO public.counselor_followup_links AS link (
    church_id, token_hash, pin_salt, pin_hash, created_by
  )
  VALUES (
    p_church_id, p_token_hash, v_salt, v_pin_hash, v_user_id
  )
  RETURNING link.id, link.created_at;
END;
$$;

REVOKE ALL ON FUNCTION public.create_counselor_followup_link(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_counselor_followup_link(UUID, TEXT, TEXT) TO authenticated;

-- Inspect the church's follow-up link status (exists, active/paused, timestamps; never exposes token or PIN)
CREATE OR REPLACE FUNCTION public.get_active_counselor_followup_link_meta(p_church_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_link public.counselor_followup_links%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_counselor_followup_link(p_church_id) THEN
    RAISE EXCEPTION 'Not allowed to inspect follow-up links for this church' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_link
  FROM public.counselor_followup_links
  WHERE church_id = p_church_id
  ORDER BY created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('exists', FALSE, 'active', FALSE);
  END IF;

  RETURN jsonb_build_object(
    'exists', TRUE,
    'active', (v_link.revoked_at IS NULL),
    'linkId', v_link.id,
    'createdAt', v_link.created_at,
    'revokedAt', v_link.revoked_at,
    'lastUsedAt', v_link.last_used_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_active_counselor_followup_link_meta(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_active_counselor_followup_link_meta(UUID) TO authenticated;

-- Toggle access ON (restore exact same link + PIN) or OFF (immediately block access)
CREATE OR REPLACE FUNCTION public.set_counselor_followup_link_access(
  p_church_id UUID,
  p_enabled BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_link public.counselor_followup_links%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_counselor_followup_link(p_church_id) THEN
    RAISE EXCEPTION 'Not allowed to update follow-up link access for this church' USING ERRCODE = '42501';
  END IF;

  UPDATE public.counselor_followup_links
  SET revoked_at = CASE WHEN COALESCE(p_enabled, FALSE) THEN NULL ELSE NOW() END
  WHERE church_id = p_church_id
  RETURNING * INTO v_link;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('exists', FALSE, 'active', FALSE);
  END IF;

  RETURN jsonb_build_object(
    'exists', TRUE,
    'active', (v_link.revoked_at IS NULL),
    'linkId', v_link.id,
    'createdAt', v_link.created_at,
    'revokedAt', v_link.revoked_at,
    'lastUsedAt', v_link.last_used_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_counselor_followup_link_access(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_counselor_followup_link_access(UUID, BOOLEAN) TO authenticated;

-- Public PIN-gated portal loader
CREATE OR REPLACE FUNCTION public.get_counselor_followup_portal(
  p_token TEXT,
  p_pin_code TEXT DEFAULT NULL,
  p_counselor_id UUID DEFAULT NULL,
  p_counselor_name TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_link public.counselor_followup_links%ROWTYPE;
  v_church_name TEXT;
  v_expected_pin TEXT;
  v_counselors JSONB := '[]'::jsonb;
  v_families JSONB := '[]'::jsonb;
  v_guests JSONB := '[]'::jsonb;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Ce lien de suivi est invalide.');
  END IF;

  SELECT * INTO v_link
  FROM public.counselor_followup_links link
  WHERE link.token_hash = ENCODE(DIGEST(CONVERT_TO(p_token, 'UTF8'), 'sha256'), 'hex')
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Ce lien de suivi est invalide ou a été remplacé.');
  END IF;

  IF v_link.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'L’accès à ce lien de suivi est actuellement coupé par le responsable d’intégration.');
  END IF;

  SELECT COALESCE(NULLIF(BTRIM(name), ''), 'notre église')
  INTO v_church_name
  FROM public.churches
  WHERE id = v_link.church_id;

  -- Gate all PII behind the 4-digit team PIN
  IF p_pin_code IS NULL OR p_pin_code !~ '^\d{4}$' THEN
    RETURN jsonb_build_object(
      'ok', TRUE,
      'requiresPin', TRUE,
      'churchName', v_church_name
    );
  END IF;

  v_expected_pin := ENCODE(DIGEST(CONVERT_TO(v_link.pin_salt || ':' || p_pin_code, 'UTF8'), 'sha256'), 'hex');
  IF v_expected_pin <> v_link.pin_hash THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'requiresPin', TRUE,
      'invalidPin', TRUE,
      'churchName', v_church_name,
      'error', 'Code PIN incorrect. Vérifiez les 4 chiffres partagés par le responsable.'
    );
  END IF;

  UPDATE public.counselor_followup_links
  SET last_used_at = NOW()
  WHERE id = v_link.id;

  -- Active counselors for this church (including anyone currently assigned to an active guest)
  SELECT COALESCE(JSONB_AGG(JSONB_BUILD_OBJECT(
    'id', counselor.id,
    'name', counselor.name,
    'assignedCount', counselor.assigned_count
  ) ORDER BY counselor.name), '[]'::jsonb)
  INTO v_counselors
  FROM (
    SELECT
      dedup.id,
      dedup.name,
      (
        SELECT COUNT(*)::INT
        FROM public.invites g
        WHERE g.church_id = v_link.church_id
          AND COALESCE(g.archived, FALSE) = FALSE
          AND NOT (
            COALESCE(g.statut_affectation, '') = 'sans_suite'
            AND COALESCE(g.motif_retrait, '') <> 'suivi_termine'
          )
          AND (
            (dedup.id IS NOT NULL AND g.assigned_to = dedup.id)
            OR (g.assigned_to IS NULL AND LOWER(BTRIM(COALESCE(g.responsible, ''))) = LOWER(BTRIM(dedup.name)))
          )
      ) AS assigned_count
    FROM (
      SELECT
        (ARRAY_AGG(candidate.id ORDER BY candidate.priority, candidate.name))[1] AS id,
        (ARRAY_AGG(candidate.name ORDER BY candidate.priority, candidate.name))[1] AS name
      FROM (
        SELECT context.user_id AS id, NULLIF(BTRIM(context.display_name), '') AS name, 1 AS priority
        FROM public.user_contexts context
        WHERE context.church_id = v_link.church_id
          AND context.context_type = 'integration'
          AND context.active = TRUE
          AND context.role IN ('integration_responsable', 'integration_second', 'integration_conseiller')

        UNION ALL

        SELECT profile.id, NULLIF(BTRIM(profile.display_name), ''), 2
        FROM public.profiles profile
        WHERE profile.church_id = v_link.church_id
          AND profile.active = TRUE
          AND LOWER(profile.role) IN ('integration_responsable', 'integration_second', 'integration_conseiller', 'conseiller')
          AND NOT EXISTS (
            SELECT 1
            FROM public.user_contexts revoked_ctx
            WHERE revoked_ctx.church_id = v_link.church_id
              AND revoked_ctx.context_type = 'integration'
              AND revoked_ctx.active = FALSE
              AND (
                revoked_ctx.user_id = profile.id
                OR (
                  NULLIF(LOWER(BTRIM(COALESCE(revoked_ctx.email, ''))), '') IS NOT NULL
                  AND LOWER(BTRIM(COALESCE(revoked_ctx.email, ''))) = LOWER(BTRIM(COALESCE(profile.email, '')))
                )
              )
          )

        UNION ALL

        SELECT guest.assigned_to,
          COALESCE(NULLIF(BTRIM(context.display_name), ''), NULLIF(BTRIM(profile.display_name), ''), NULLIF(BTRIM(guest.responsible), '')),
          3
        FROM public.invites guest
        LEFT JOIN public.user_contexts context
          ON context.user_id = guest.assigned_to
          AND context.church_id = v_link.church_id
          AND context.context_type = 'integration'
          AND context.active = TRUE
        LEFT JOIN public.profiles profile ON profile.id = guest.assigned_to
        WHERE guest.church_id = v_link.church_id
          AND COALESCE(guest.archived, FALSE) = FALSE
          AND (
            guest.assigned_to IS NOT NULL
            OR (NULLIF(BTRIM(guest.responsible), '') IS NOT NULL AND LOWER(BTRIM(guest.responsible)) <> 'non assigné')
          )
      ) candidate
      WHERE candidate.name IS NOT NULL
      GROUP BY COALESCE(candidate.id::TEXT, 'legacy:' || LOWER(candidate.name))
    ) dedup
  ) counselor;

  -- Disciple families registered for this church
  SELECT COALESCE(JSONB_AGG(DISTINCT BTRIM(b.name) ORDER BY BTRIM(b.name)), '[]'::jsonb)
  INTO v_families
  FROM public.bergeries b
  WHERE b.church_id = v_link.church_id
    AND NULLIF(BTRIM(b.name), '') IS NOT NULL;

  -- Selected counselor's guests (all active, awaiting contact, and completed/fidelized)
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
      'aps', COALESCE(guest.aps, FALSE),
      'localChurch', COALESCE(guest.local_church, FALSE),
      'autreEglise', guest.autre_eglise,
      'choisiNotreEglise', COALESCE(guest.choisi_notre_eglise, FALSE),
      'aEteInvite', guest.a_ete_invite,
      'origineInvitation', guest.origine_invitation,
      'parQui', guest.par_qui,
      'souhaiteEtreContacte', guest.souhaite_etre_contacte,
      'commentaire', guest.commentaire,
      'statutAffectation', guest.statut_affectation,
      'motifRetrait', guest.motif_retrait,
      'appelAbouti', COALESCE(guest.appel_abouti, FALSE),
      'neDecrochePas', COALESCE(guest.ne_decroche_pas, FALSE),
      'fauxNumero', COALESCE(guest.faux_numero, FALSE),
      'souhaitSuivi', COALESCE(guest.souhait_suivi, FALSE),
      'raisonEchec', COALESCE(guest.raison_echec, ''),
      'groupeWhatsapp', COALESCE(guest.groupe_whatsapp, FALSE),
      'prevuRevenir', COALESCE(guest.prevu_revenir, FALSE),
      'estRevenuCulte', COALESCE(guest.est_revenu_culte, FALSE),
      'interetFormation', COALESCE(guest.interet_formation, FALSE),
      'prierePartage', COALESCE(guest.priere_partage, FALSE),
      'interetCDM', COALESCE(guest.interet_cdm, FALSE),
      'integreCDM', COALESCE(guest.integre_cdm, FALSE),
      'cdmHostFirstName', COALESCE(guest.prenom_hote_cdm, ''),
      'dansFamilleDisciple', COALESCE(guest.dans_famille_disciple, FALSE),
      'familleDisciple', COALESCE(NULLIF(BTRIM(guest.famille_disciple), ''), 'AUCUNE'),
      'interetBapteme', COALESCE(guest.interet_bapteme, FALSE),
      'rdvPastoral', COALESCE(guest.rdv_pastoral, FALSE),
      'visiteDomicile', COALESCE(guest.visite_domicile, FALSE),
      'cocktailBienvenue', COALESCE(guest.cocktail_bienvenue, FALSE),
      'pcnc', COALESCE(guest.pcnc, FALSE),
      'p101', COALESCE(guest.p101, FALSE),
      'p201', COALESCE(guest.p201, FALSE),
      'p301', COALESCE(guest.p301, FALSE),
      'terminePCNC', COALESCE(guest.termine_pcnc, FALSE),
      'baptemeEau', COALESCE(guest.bapteme_eau, FALSE),
      'veutServir', COALESCE(guest.veut_servir, FALSE),
      'devenuStar', COALESCE(guest.devenu_star, FALSE),
      'departementStar', COALESCE(guest.departement_star, ''),
      'piliers1', COALESCE(guest.piliers_1, FALSE),
      'piliers2', COALESCE(guest.piliers_2, FALSE),
      'piliers3', COALESCE(guest.piliers_3, FALSE),
      'piliers4', COALESCE(guest.piliers_4, FALSE),
      'termine12Piliers', COALESCE(guest.termine_12_piliers, FALSE),
      'commentaireSuivi', COALESCE(guest.commentaire_suivi, ''),
      'attendance', COALESCE(guest.attendance, '{}'::jsonb)
    ) ORDER BY guest.arrival_date DESC NULLS LAST, guest.last_name ASC, guest.first_name ASC), '[]'::jsonb)
    INTO v_guests
    FROM public.invites guest
    WHERE guest.church_id = v_link.church_id
      AND COALESCE(guest.archived, FALSE) = FALSE
      AND NOT (
        COALESCE(guest.statut_affectation, '') = 'sans_suite'
        AND COALESCE(guest.motif_retrait, '') <> 'suivi_termine'
      )
      AND (
        (p_counselor_id IS NOT NULL AND guest.assigned_to = p_counselor_id)
        OR (guest.assigned_to IS NULL AND LOWER(BTRIM(COALESCE(guest.responsible, ''))) = LOWER(BTRIM(COALESCE(p_counselor_name, ''))))
      );
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'requiresPin', FALSE,
    'churchName', v_church_name,
    'counselors', v_counselors,
    'families', v_families,
    'guests', v_guests
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_counselor_followup_portal(TEXT, TEXT, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_counselor_followup_portal(TEXT, TEXT, UUID, TEXT) TO anon, authenticated;

-- Strict allowlisted write RPC for a counselor updating one of their assigned guests
CREATE OR REPLACE FUNCTION public.update_counselor_followup_guest(
  p_token TEXT,
  p_pin_code TEXT,
  p_counselor_id UUID,
  p_counselor_name TEXT,
  p_guest_id UUID,
  p_updates JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_link public.counselor_followup_links%ROWTYPE;
  v_guest public.invites%ROWTYPE;
  v_expected_pin TEXT;
  v_family TEXT;
  v_new_statut TEXT;
  v_new_motif TEXT;
  v_new_comment TEXT;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$'
    OR p_pin_code IS NULL OR p_pin_code !~ '^\d{4}$'
    OR p_guest_id IS NULL OR p_updates IS NULL OR jsonb_typeof(p_updates) <> 'object' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Requête invalide.');
  END IF;

  SELECT * INTO v_link
  FROM public.counselor_followup_links link
  WHERE link.token_hash = ENCODE(DIGEST(CONVERT_TO(p_token, 'UTF8'), 'sha256'), 'hex')
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Ce lien de suivi est invalide ou a été remplacé.');
  END IF;

  IF v_link.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'L’accès à ce lien de suivi est actuellement coupé par le responsable d’intégration.');
  END IF;

  v_expected_pin := ENCODE(DIGEST(CONVERT_TO(v_link.pin_salt || ':' || p_pin_code, 'UTF8'), 'sha256'), 'hex');
  IF v_expected_pin <> v_link.pin_hash THEN
    RETURN jsonb_build_object('ok', FALSE, 'invalidPin', TRUE, 'error', 'Code PIN incorrect.');
  END IF;

  SELECT * INTO v_guest
  FROM public.invites
  WHERE id = p_guest_id
    AND church_id = v_link.church_id
    AND COALESCE(archived, FALSE) = FALSE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Fiche introuvable.');
  END IF;

  -- Enforce that the guest actually belongs to the selected counselor
  IF NOT (
    (p_counselor_id IS NOT NULL AND v_guest.assigned_to = p_counselor_id)
    OR (v_guest.assigned_to IS NULL AND LOWER(BTRIM(COALESCE(v_guest.responsible, ''))) = LOWER(BTRIM(COALESCE(p_counselor_name, ''))))
  ) THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Cette fiche n’est pas affectée à ce conseiller.');
  END IF;

  -- Resolve disciple family cleanly (keeps famille_disciple & dans_famille_disciple in sync)
  v_family := v_guest.famille_disciple;
  IF p_updates ? 'famille_disciple' THEN
    v_family := COALESCE(NULLIF(BTRIM(p_updates->>'famille_disciple'), ''), 'AUCUNE');
  ELSIF (p_updates ? 'dans_famille_disciple') AND COALESCE((p_updates->>'dans_famille_disciple')::BOOLEAN, FALSE) = FALSE THEN
    v_family := 'AUCUNE';
  END IF;

  -- Resolve follow-up status transitions safely
  v_new_statut := v_guest.statut_affectation;
  v_new_motif := v_guest.motif_retrait;
  IF p_updates ? 'action' THEN
    IF (p_updates->>'action') = 'complete_followup' THEN
      v_new_statut := 'sans_suite';
      v_new_motif := 'suivi_termine';
    ELSIF (p_updates->>'action') = 'retire' THEN
      IF (p_updates->>'motif_retrait') IN ('ne_decroche_pas', 'faux_numero', 'pas_de_numero', 'autre_eglise', 'pas_interesse', 'demenagement', 'autre') THEN
        v_new_statut := 'sans_suite';
        v_new_motif := p_updates->>'motif_retrait';
      END IF;
    ELSIF (p_updates->>'action') = 'reopen_followup' THEN
      v_new_statut := 'conserve';
      v_new_motif := NULL;
    END IF;
  ELSIF (p_updates ? 'appel_abouti') AND COALESCE((p_updates->>'appel_abouti')::BOOLEAN, FALSE) = TRUE
    AND COALESCE(v_guest.statut_affectation, 'en_attente_contact') = 'en_attente_contact' THEN
    v_new_statut := 'conserve';
  END IF;

  v_new_comment := CASE
    WHEN p_updates ? 'commentaire_suivi' THEN COALESCE(p_updates->>'commentaire_suivi', '')
    ELSE COALESCE(v_guest.commentaire_suivi, '')
  END;

  UPDATE public.invites
  SET
    appel_abouti = CASE WHEN p_updates ? 'appel_abouti' THEN COALESCE((p_updates->>'appel_abouti')::BOOLEAN, FALSE) ELSE appel_abouti END,
    ne_decroche_pas = CASE
      WHEN (p_updates->>'action') = 'retire' AND v_new_motif = 'ne_decroche_pas' THEN TRUE
      WHEN p_updates ? 'ne_decroche_pas' THEN COALESCE((p_updates->>'ne_decroche_pas')::BOOLEAN, FALSE)
      ELSE ne_decroche_pas
    END,
    faux_numero = CASE
      WHEN (p_updates->>'action') = 'retire' AND v_new_motif = 'faux_numero' THEN TRUE
      WHEN p_updates ? 'faux_numero' THEN COALESCE((p_updates->>'faux_numero')::BOOLEAN, FALSE)
      ELSE faux_numero
    END,
    souhait_suivi = CASE WHEN p_updates ? 'souhait_suivi' THEN COALESCE((p_updates->>'souhait_suivi')::BOOLEAN, FALSE) ELSE souhait_suivi END,
    raison_echec = CASE WHEN p_updates ? 'raison_echec' THEN COALESCE(p_updates->>'raison_echec', '') ELSE raison_echec END,
    groupe_whatsapp = CASE WHEN p_updates ? 'groupe_whatsapp' THEN COALESCE((p_updates->>'groupe_whatsapp')::BOOLEAN, FALSE) ELSE groupe_whatsapp END,
    prevu_revenir = CASE WHEN p_updates ? 'prevu_revenir' THEN COALESCE((p_updates->>'prevu_revenir')::BOOLEAN, FALSE) ELSE prevu_revenir END,
    est_revenu_culte = CASE WHEN p_updates ? 'est_revenu_culte' THEN COALESCE((p_updates->>'est_revenu_culte')::BOOLEAN, FALSE) ELSE est_revenu_culte END,
    choisi_notre_eglise = CASE WHEN p_updates ? 'choisi_notre_eglise' THEN COALESCE((p_updates->>'choisi_notre_eglise')::BOOLEAN, FALSE) ELSE choisi_notre_eglise END,
    interet_formation = CASE WHEN p_updates ? 'interet_formation' THEN COALESCE((p_updates->>'interet_formation')::BOOLEAN, FALSE) ELSE interet_formation END,
    priere_partage = CASE WHEN p_updates ? 'priere_partage' THEN COALESCE((p_updates->>'priere_partage')::BOOLEAN, FALSE) ELSE priere_partage END,
    interet_cdm = CASE WHEN p_updates ? 'interet_cdm' THEN COALESCE((p_updates->>'interet_cdm')::BOOLEAN, FALSE) ELSE interet_cdm END,
    integre_cdm = CASE WHEN p_updates ? 'integre_cdm' THEN COALESCE((p_updates->>'integre_cdm')::BOOLEAN, FALSE) ELSE integre_cdm END,
    prenom_hote_cdm = CASE
      WHEN p_updates ? 'prenom_hote_cdm' THEN NULLIF(BTRIM(p_updates->>'prenom_hote_cdm'), '')
      WHEN (p_updates ? 'integre_cdm') AND COALESCE((p_updates->>'integre_cdm')::BOOLEAN, FALSE) = FALSE THEN NULL
      ELSE prenom_hote_cdm
    END,
    famille_disciple = v_family,
    dans_famille_disciple = CASE
      WHEN p_updates ? 'famille_disciple' THEN (UPPER(COALESCE(v_family, 'AUCUNE')) <> 'AUCUNE')
      WHEN p_updates ? 'dans_famille_disciple' THEN COALESCE((p_updates->>'dans_famille_disciple')::BOOLEAN, FALSE)
      ELSE dans_famille_disciple
    END,
    interet_bapteme = CASE WHEN p_updates ? 'interet_bapteme' THEN COALESCE((p_updates->>'interet_bapteme')::BOOLEAN, FALSE) ELSE interet_bapteme END,
    rdv_pastoral = CASE WHEN p_updates ? 'rdv_pastoral' THEN COALESCE((p_updates->>'rdv_pastoral')::BOOLEAN, FALSE) ELSE rdv_pastoral END,
    visite_domicile = CASE WHEN p_updates ? 'visite_domicile' THEN COALESCE((p_updates->>'visite_domicile')::BOOLEAN, FALSE) ELSE visite_domicile END,
    cocktail_bienvenue = CASE WHEN p_updates ? 'cocktail_bienvenue' THEN COALESCE((p_updates->>'cocktail_bienvenue')::BOOLEAN, FALSE) ELSE cocktail_bienvenue END,
    pcnc = CASE WHEN p_updates ? 'pcnc' THEN COALESCE((p_updates->>'pcnc')::BOOLEAN, FALSE) ELSE pcnc END,
    p101 = CASE WHEN p_updates ? 'p101' THEN COALESCE((p_updates->>'p101')::BOOLEAN, FALSE) ELSE p101 END,
    p201 = CASE WHEN p_updates ? 'p201' THEN COALESCE((p_updates->>'p201')::BOOLEAN, FALSE) ELSE p201 END,
    p301 = CASE WHEN p_updates ? 'p301' THEN COALESCE((p_updates->>'p301')::BOOLEAN, FALSE) ELSE p301 END,
    termine_pcnc = CASE WHEN p_updates ? 'termine_pcnc' THEN COALESCE((p_updates->>'termine_pcnc')::BOOLEAN, FALSE) ELSE termine_pcnc END,
    bapteme_eau = CASE WHEN p_updates ? 'bapteme_eau' THEN COALESCE((p_updates->>'bapteme_eau')::BOOLEAN, FALSE) ELSE bapteme_eau END,
    veut_servir = CASE WHEN p_updates ? 'veut_servir' THEN COALESCE((p_updates->>'veut_servir')::BOOLEAN, FALSE) ELSE veut_servir END,
    devenu_star = CASE WHEN p_updates ? 'devenu_star' THEN COALESCE((p_updates->>'devenu_star')::BOOLEAN, FALSE) ELSE devenu_star END,
    departement_star = CASE
      WHEN p_updates ? 'departement_star' THEN NULLIF(UPPER(BTRIM(p_updates->>'departement_star')), '')
      WHEN (p_updates ? 'devenu_star') AND COALESCE((p_updates->>'devenu_star')::BOOLEAN, FALSE) = FALSE THEN NULL
      ELSE departement_star
    END,
    piliers_1 = CASE WHEN p_updates ? 'piliers_1' THEN COALESCE((p_updates->>'piliers_1')::BOOLEAN, FALSE) ELSE piliers_1 END,
    piliers_2 = CASE WHEN p_updates ? 'piliers_2' THEN COALESCE((p_updates->>'piliers_2')::BOOLEAN, FALSE) ELSE piliers_2 END,
    piliers_3 = CASE WHEN p_updates ? 'piliers_3' THEN COALESCE((p_updates->>'piliers_3')::BOOLEAN, FALSE) ELSE piliers_3 END,
    piliers_4 = CASE WHEN p_updates ? 'piliers_4' THEN COALESCE((p_updates->>'piliers_4')::BOOLEAN, FALSE) ELSE piliers_4 END,
    termine_12_piliers = CASE WHEN p_updates ? 'termine_12_piliers' THEN COALESCE((p_updates->>'termine_12_piliers')::BOOLEAN, FALSE) ELSE termine_12_piliers END,
    commentaire_suivi = v_new_comment,
    statut_affectation = v_new_statut,
    motif_retrait = v_new_motif,
    local_church = CASE
      WHEN (p_updates->>'action') = 'retire' AND v_new_motif = 'autre_eglise' THEN TRUE
      ELSE local_church
    END,
    retire_at = CASE
      WHEN (p_updates->>'action') IN ('complete_followup', 'retire') THEN NOW()
      WHEN (p_updates->>'action') = 'reopen_followup' THEN NULL
      ELSE retire_at
    END
  WHERE id = v_guest.id
    AND church_id = v_link.church_id;

  UPDATE public.counselor_followup_links
  SET last_used_at = NOW()
  WHERE id = v_link.id;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'statutAffectation', v_new_statut,
    'motifRetrait', v_new_motif,
    'familleDisciple', COALESCE(v_family, 'AUCUNE'),
    'dansFamilleDisciple', (UPPER(COALESCE(v_family, 'AUCUNE')) <> 'AUCUNE')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_counselor_followup_guest(TEXT, TEXT, UUID, TEXT, UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_counselor_followup_guest(TEXT, TEXT, UUID, TEXT, UUID, JSONB) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
