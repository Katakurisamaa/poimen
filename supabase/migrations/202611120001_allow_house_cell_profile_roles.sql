-- Allow the standalone Cellules Auth profiles without discarding roles already
-- present in this project's profiles table.
DO $$
DECLARE
  allowed_roles TEXT;
BEGIN
  SELECT string_agg(quote_literal(role_name), ', ')
  INTO allowed_roles
  FROM (
    SELECT DISTINCT role AS role_name
    FROM public.profiles
    WHERE role IS NOT NULL
    UNION
    SELECT unnest(ARRAY[
      'super_admin',
      'berger',
      'coordonnateur',
      'responsable de brebi',
      'second du berger',
      'conseiller',
      'integration_responsable',
      'integration_second',
      'integration_conseiller',
      'integration_counselor',
      'responsable_cellules',
      'pilote_cellules'
    ]::TEXT[])
  ) AS existing_and_supported_roles;

  ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
  EXECUTE format(
    'ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK (role IN (%s))',
    allowed_roles
  );
END $$;
