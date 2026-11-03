-- Track assignment timestamps and manual WhatsApp reminder confirmations.
-- A confirmation means the operator marked the draft as sent; WhatsApp does
-- not report delivery status back to Poimen.

ALTER TABLE public.invites
  ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.set_invite_assigned_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.assigned_to IS NOT NULL AND NEW.assigned_at IS NULL THEN
      NEW.assigned_at := NOW();
    END IF;
  ELSIF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
    NEW.assigned_at := CASE WHEN NEW.assigned_to IS NULL THEN NULL ELSE NOW() END;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_invites_set_assigned_at ON public.invites;
CREATE TRIGGER tr_invites_set_assigned_at
BEFORE INSERT OR UPDATE ON public.invites
FOR EACH ROW
EXECUTE FUNCTION public.set_invite_assigned_at();

CREATE TABLE IF NOT EXISTS public.counselor_whatsapp_reminder_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
  guest_id UUID NOT NULL REFERENCES public.invites(id) ON DELETE CASCADE,
  counselor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sent_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_reminder_log_church_guest_sent
  ON public.counselor_whatsapp_reminder_log (church_id, guest_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_reminder_log_church_sent
  ON public.counselor_whatsapp_reminder_log (church_id, sent_at DESC);

CREATE OR REPLACE FUNCTION public.set_counselor_whatsapp_reminder_sent_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.sent_at := NOW();
  NEW.created_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_counselor_whatsapp_reminder_sent_at ON public.counselor_whatsapp_reminder_log;
CREATE TRIGGER tr_counselor_whatsapp_reminder_sent_at
BEFORE INSERT ON public.counselor_whatsapp_reminder_log
FOR EACH ROW
EXECUTE FUNCTION public.set_counselor_whatsapp_reminder_sent_at();

ALTER TABLE public.counselor_whatsapp_reminder_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS counselor_whatsapp_reminder_log_read ON public.counselor_whatsapp_reminder_log;
CREATE POLICY counselor_whatsapp_reminder_log_read
ON public.counselor_whatsapp_reminder_log
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.user_contexts context
    WHERE context.user_id = (SELECT auth.uid())
      AND context.active = TRUE
      AND context.context_type = 'integration'
      AND context.church_id = counselor_whatsapp_reminder_log.church_id
  )
  OR EXISTS (
    SELECT 1 FROM public.profiles profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.active = TRUE
      AND profile.church_id = counselor_whatsapp_reminder_log.church_id
      AND LOWER(profile.role) LIKE 'integration_%'
  )
);

DROP POLICY IF EXISTS counselor_whatsapp_reminder_log_insert ON public.counselor_whatsapp_reminder_log;
CREATE POLICY counselor_whatsapp_reminder_log_insert
ON public.counselor_whatsapp_reminder_log
FOR INSERT TO authenticated
WITH CHECK (
  sent_by = (SELECT auth.uid())
  AND (
    EXISTS (
      SELECT 1 FROM public.user_contexts context
      WHERE context.user_id = (SELECT auth.uid())
        AND context.active = TRUE
        AND context.context_type = 'integration'
        AND context.church_id = counselor_whatsapp_reminder_log.church_id
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles profile
      WHERE profile.id = (SELECT auth.uid())
        AND profile.active = TRUE
        AND profile.church_id = counselor_whatsapp_reminder_log.church_id
        AND LOWER(profile.role) LIKE 'integration_%'
    )
  )
  AND EXISTS (
    SELECT 1 FROM public.invites guest
    WHERE guest.id = counselor_whatsapp_reminder_log.guest_id
      AND guest.church_id = counselor_whatsapp_reminder_log.church_id
      AND (
        guest.assigned_to = counselor_whatsapp_reminder_log.counselor_id
        OR (
          guest.assigned_to IS NULL
          AND EXISTS (
            SELECT 1 FROM public.profiles counselor
            WHERE counselor.id = counselor_whatsapp_reminder_log.counselor_id
              AND counselor.church_id = counselor_whatsapp_reminder_log.church_id
              AND LOWER(TRIM(counselor.display_name)) = LOWER(TRIM(guest.responsible))
          )
        )
      )
  )
);

NOTIFY pgrst, 'reload schema';
