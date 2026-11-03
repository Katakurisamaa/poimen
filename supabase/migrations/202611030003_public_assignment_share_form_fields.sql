-- The public assignment view reads the original intake form. Some installations
-- may not have run every historical patch that added these optional fields.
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

NOTIFY pgrst, 'reload schema';
