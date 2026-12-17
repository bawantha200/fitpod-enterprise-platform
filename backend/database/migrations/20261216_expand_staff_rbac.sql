BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- Take the roles lock first, matching the legacy provisioner's roles-before-profile
-- order. Keep the legacy role_id and roles.name constraints authoritative.
ALTER TABLE public.roles
  ADD COLUMN code varchar(63),
  ADD COLUMN is_system boolean NOT NULL DEFAULT false,
  ADD COLUMN is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN deactivated_at timestamptz;

UPDATE public.roles
SET code = name, is_system = (name = 'ADMIN');

ALTER TABLE public.roles
  ALTER COLUMN code SET NOT NULL,
  ADD CONSTRAINT roles_code_key UNIQUE (code),
  ADD CONSTRAINT roles_code_format_check CHECK (code ~ '^[A-Z][A-Z0-9_]*$'),
  ADD CONSTRAINT roles_active_state_check CHECK (is_active = (deactivated_at IS NULL)),
  ADD CONSTRAINT roles_admin_metadata_check CHECK (
    (code = 'ADMIN') = (name = 'ADMIN')
    AND (code <> 'ADMIN' OR (is_system AND is_active))
  );

-- Freeze profile writes through the snapshot/backfill and commit. Legacy writes
-- after commit still require reconciliation before any future reader cutover.
LOCK TABLE public.staff_profiles IN SHARE MODE;

CREATE TABLE public.staff_roles (
  staff_profile_id uuid NOT NULL REFERENCES public.staff_profiles (id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES public.roles (id) ON DELETE RESTRICT,
  assigned_by uuid REFERENCES public.users (id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (staff_profile_id, role_id)
);

CREATE INDEX staff_roles_role_id_idx ON public.staff_roles (role_id);
CREATE INDEX staff_roles_assigned_by_idx ON public.staff_roles (assigned_by);

-- The original actor and date are unknown. assigned_at records the import time.
INSERT INTO public.staff_roles (staff_profile_id, role_id, assigned_by)
SELECT id, role_id, NULL::uuid FROM public.staff_profiles;

CREATE TABLE public.permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(120) NOT NULL UNIQUE,
  display_name varchar(150) NOT NULL,
  module varchar(40) NOT NULL,
  description text NOT NULL,
  is_operationally_assignable boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deactivated_at timestamptz,
  CONSTRAINT permissions_code_format_check CHECK (
    code ~ '^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$'
  ),
  CONSTRAINT permissions_module_check CHECK (module = split_part(code, '.', 1)),
  CONSTRAINT permissions_display_name_check CHECK (btrim(display_name) <> ''),
  CONSTRAINT permissions_active_state_check CHECK (is_active = (deactivated_at IS NULL))
);

CREATE INDEX permissions_module_idx ON public.permissions (module);

CREATE TABLE public.role_permissions (
  role_id uuid NOT NULL REFERENCES public.roles (id) ON DELETE RESTRICT,
  permission_id uuid NOT NULL REFERENCES public.permissions (id) ON DELETE RESTRICT,
  PRIMARY KEY (role_id, permission_id)
);

CREATE INDEX role_permissions_permission_id_idx ON public.role_permissions (permission_id);

REVOKE ALL ON TABLE public.staff_roles, public.permissions, public.role_permissions FROM PUBLIC;

COMMIT;
