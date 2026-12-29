-- Read-only aggregates. Compare snapshots; do not use as an authorization query.
WITH legacy AS (
  SELECT id AS staff_profile_id, role_id
  FROM public.staff_profiles WHERE role_id IS NOT NULL
), new_assignments AS (
  SELECT staff_profile_id, role_id
  FROM public.staff_roles
), legacy_admins AS (
  SELECT u.id, r.name AS role
  FROM public.users u
  JOIN public.staff_profiles sp ON sp.user_id = u.id
  JOIN public.roles r ON r.id = sp.role_id
  WHERE u.user_type = 'STAFF' AND u.account_status = 'ACTIVE'
    AND u.deleted_at IS NULL AND r.name IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN')
), new_admins AS (
  SELECT u.id, r.name AS role
  FROM public.users u
  JOIN public.staff_profiles sp ON sp.user_id = u.id
  JOIN public.staff_roles sr ON sr.staff_profile_id = sp.id
  JOIN public.roles r ON r.id = sr.role_id
  WHERE u.user_type = 'STAFF' AND u.account_status = 'ACTIVE'
    AND u.deleted_at IS NULL AND r.code IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN') AND r.is_system AND r.is_active
)
SELECT
  (SELECT count(*) FROM legacy) AS legacy_assignments,
  (SELECT count(*) FROM new_assignments) AS new_assignments,
  (SELECT count(*) FROM (TABLE legacy EXCEPT TABLE new_assignments) AS missing) AS missing_assignments,
  (SELECT count(*) FROM (TABLE new_assignments EXCEPT TABLE legacy) AS extra) AS extra_assignments,
  (SELECT count(*) FROM legacy_admins) AS legacy_eligible_admins,
  (SELECT count(*) FROM new_admins) AS new_eligible_admins,
  (SELECT count(*) FROM (TABLE legacy_admins EXCEPT TABLE new_admins) AS missing) AS missing_eligible_admins,
  (SELECT count(*) FROM (TABLE new_admins EXCEPT TABLE legacy_admins) AS extra) AS extra_eligible_admins;
