BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- Phase 02 only. Serialize against writes so the check also covers the drop.
LOCK TABLE public.roles, public.staff_profiles, public.staff_roles,
  public.permissions, public.role_permissions IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.permissions)
    OR EXISTS (SELECT 1 FROM public.role_permissions)
    OR EXISTS (SELECT 1 FROM public.staff_roles WHERE assigned_by IS NOT NULL)
    OR EXISTS (
      SELECT id, role_id FROM public.staff_profiles
      EXCEPT SELECT staff_profile_id, role_id FROM public.staff_roles
    )
    OR EXISTS (
      SELECT staff_profile_id, role_id FROM public.staff_roles
      EXCEPT SELECT id, role_id FROM public.staff_profiles
    )
    OR EXISTS (
      SELECT 1 FROM public.roles
      WHERE code IS DISTINCT FROM name OR is_system IS DISTINCT FROM (name = 'ADMIN')
        OR NOT is_active OR deactivated_at IS NOT NULL
    )
  THEN
    RAISE EXCEPTION 'RBAC state no longer matches the Phase 02 backfill; reconcile before rollback.';
  END IF;
END $$;

DROP TABLE public.role_permissions;
DROP TABLE public.staff_roles;
DROP TABLE public.permissions;

ALTER TABLE public.roles
  DROP CONSTRAINT roles_code_key,
  DROP CONSTRAINT roles_code_format_check,
  DROP CONSTRAINT roles_active_state_check,
  DROP CONSTRAINT roles_admin_metadata_check,
  DROP COLUMN code,
  DROP COLUMN is_system,
  DROP COLUMN is_active,
  DROP COLUMN updated_at,
  DROP COLUMN deactivated_at;

COMMIT;
