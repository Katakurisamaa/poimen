BEGIN;

CREATE TABLE public.integration_assignment_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  guest_id UUID NOT NULL REFERENCES public.invites(id) ON DELETE CASCADE,
  counselor_id UUID NOT NULL,
  counselor_name TEXT NOT NULL,
  assigned_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX integration_assignment_history_church_date
  ON public.integration_assignment_history (church_id, assigned_at DESC, id DESC);
CREATE INDEX integration_assignment_history_actor_date
  ON public.integration_assignment_history (church_id, assigned_by, assigned_at DESC, id DESC);
CREATE INDEX integration_assignment_history_guest
  ON public.integration_assignment_history (guest_id);

ALTER TABLE public.integration_assignment_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.integration_assignment_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.integration_assignment_history TO service_role;

-- Older invite records preserve the date of the current assignment only.
LOCK TABLE public.invites IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO public.integration_assignment_history (church_id, guest_id, counselor_id, counselor_name, assigned_at)
SELECT guest.church_id, guest.id, guest.assigned_to,
       COALESCE(NULLIF(BTRIM(counselor.display_name), ''), NULLIF(NULLIF(BTRIM(guest.responsible), ''), 'Non assigné'), 'Conseiller'),
       guest.assigned_at
FROM public.invites guest
LEFT JOIN public.profiles counselor ON counselor.id = guest.assigned_to
WHERE guest.church_id IS NOT NULL AND guest.assigned_to IS NOT NULL AND guest.assigned_at IS NOT NULL;

CREATE FUNCTION public.record_integration_assignment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id UUID;
  counselor_label TEXT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.assigned_to IS NOT DISTINCT FROM OLD.assigned_to THEN
      RETURN NEW;
    END IF;
  END IF;

  IF auth.role() = 'service_role' THEN
    actor_id := NULLIF(current_setting('poimen.assignment_actor', true), '')::UUID;
  ELSE
    actor_id := auth.uid();
  END IF;

  SELECT NULLIF(BTRIM(display_name), '') INTO counselor_label
  FROM public.profiles WHERE id = NEW.assigned_to;

  INSERT INTO public.integration_assignment_history (church_id, guest_id, counselor_id, counselor_name, assigned_by, assigned_at)
  VALUES (NEW.church_id, NEW.id, NEW.assigned_to,
          COALESCE(counselor_label, NULLIF(NULLIF(BTRIM(NEW.responsible), ''), 'Non assigné'), 'Conseiller'),
          actor_id, now());

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.record_integration_assignment() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER tr_invites_record_integration_assignment
AFTER INSERT OR UPDATE OF assigned_to ON public.invites
FOR EACH ROW
WHEN (NEW.church_id IS NOT NULL AND NEW.assigned_to IS NOT NULL)
EXECUTE FUNCTION public.record_integration_assignment();

-- The server action authenticates and authorizes the operator before supplying their ID.
CREATE FUNCTION public.save_integration_assignment(
  p_church_id UUID, p_guest_id UUID, p_counselor_id UUID, p_counselor_name TEXT, p_actor_id UUID
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  saved_at TIMESTAMPTZ;
BEGIN
  PERFORM set_config('poimen.assignment_actor', p_actor_id::TEXT, true);

  UPDATE public.invites
  SET assigned_to = p_counselor_id,
      responsible = p_counselor_name,
      statut_affectation = CASE WHEN p_counselor_id IS NULL THEN 'a_affecter' ELSE 'en_attente_contact' END
  WHERE id = p_guest_id AND church_id = p_church_id
  RETURNING assigned_at INTO saved_at;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invité introuvable.' USING ERRCODE = 'P0002';
  END IF;

  RETURN saved_at;
END;
$$;

REVOKE ALL ON FUNCTION public.save_integration_assignment(UUID, UUID, UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_integration_assignment(UUID, UUID, UUID, TEXT, UUID) TO service_role;

CREATE FUNCTION public.get_integration_assignment_history(
  p_church_id UUID, p_from_date DATE, p_through_date DATE, p_actor_id UUID,
  p_before_at TIMESTAMPTZ, p_before_id UUID
)
RETURNS TABLE (
  id UUID, guest_id UUID, first_name TEXT, last_name TEXT, counselor_id UUID,
  counselor_name TEXT, assigned_at TIMESTAMPTZ, has_author BOOLEAN
)
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT history.id, history.guest_id, guest.first_name, guest.last_name, history.counselor_id,
         history.counselor_name, history.assigned_at, history.assigned_by IS NOT NULL
  FROM public.integration_assignment_history history
  JOIN public.invites guest ON guest.id = history.guest_id AND guest.church_id = history.church_id
  WHERE history.church_id = p_church_id
    AND (p_actor_id IS NULL OR history.assigned_by = p_actor_id)
    AND history.assigned_at >= (p_from_date::TIMESTAMP AT TIME ZONE 'Europe/Brussels')
    AND history.assigned_at < ((p_through_date + 1)::TIMESTAMP AT TIME ZONE 'Europe/Brussels')
    AND (p_before_at IS NULL OR (history.assigned_at, history.id) < (p_before_at, p_before_id))
  ORDER BY history.assigned_at DESC, history.id DESC;
$$;

REVOKE ALL ON FUNCTION public.get_integration_assignment_history(UUID, DATE, DATE, UUID, TIMESTAMPTZ, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_integration_assignment_history(UUID, DATE, DATE, UUID, TIMESTAMPTZ, UUID) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
