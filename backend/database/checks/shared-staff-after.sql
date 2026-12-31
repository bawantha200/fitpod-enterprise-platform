BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='8s';
SET LOCAL lock_timeout='1s';
SELECT migration_id,sha256,applied_at,rolled_back_at,rollback_sha256
FROM public.fitpod_staff_schema_history ORDER BY applied_at;
SELECT * FROM public.fitpod_staff_activation;
WITH legacy_anchor AS (
  SELECT id AS staff_profile_id,role_id FROM public.staff_profiles WHERE role_id IS NOT NULL
), protected_admin AS (
  SELECT p.user_id, r.code AS role FROM public.staff_profiles p JOIN public.users u ON u.id=p.user_id
  JOIN public.roles r ON r.id=p.role_id
  WHERE u.user_type='STAFF' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
    AND r.name IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN') AND r.code IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN') AND r.is_system AND r.is_active
), junction_admin AS (
  SELECT p.user_id, r.code AS role FROM public.staff_profiles p JOIN public.users u ON u.id=p.user_id
  JOIN public.staff_roles sr ON sr.staff_profile_id=p.id JOIN public.roles r ON r.id=sr.role_id
  WHERE u.user_type='STAFF' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
    AND r.code IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN') AND r.is_system AND r.is_active
), supplemental AS (
  SELECT staff_profile_id,role_id FROM public.staff_roles
  EXCEPT TABLE legacy_anchor
)
SELECT (SELECT count(*) FROM legacy_anchor) AS legacy_anchors,
       (SELECT count(*) FROM (TABLE legacy_anchor EXCEPT SELECT staff_profile_id,role_id FROM public.staff_roles) s) AS missing_anchors,
       (SELECT count(*) FROM protected_admin) AS legacy_eligible_admins,
       (SELECT count(*) FROM junction_admin) AS junction_eligible_admins,
       (SELECT count(*) FROM (TABLE protected_admin EXCEPT TABLE junction_admin) s) AS missing_admins,
       (SELECT count(*) FROM (TABLE junction_admin EXCEPT TABLE protected_admin) s) AS extra_admins,
       (SELECT count(*) FROM supplemental) AS supplemental_assignments,
       (SELECT count(*) FROM supplemental s JOIN public.roles r ON r.id=s.role_id WHERE r.is_system OR r.code IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN','CAFE_STAFF')) AS invalid_supplemental,
       (SELECT count(*) FROM public.staff_profiles WHERE role_id IS NULL) AS expanded_only_staff;
WITH operational AS (
  SELECT DISTINCT p.id AS staff_profile_id,permission.code
  FROM public.staff_profiles p JOIN public.users u ON u.id=p.user_id
    JOIN public.staff_roles sr ON sr.staff_profile_id=p.id
    JOIN public.roles r ON r.id=sr.role_id JOIN public.role_permissions rp ON rp.role_id=r.id
    JOIN public.permissions permission ON permission.id=rp.permission_id
  WHERE u.user_type='STAFF' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
    AND r.is_active AND NOT r.is_system AND r.code NOT IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN')
    AND permission.is_active AND permission.is_operationally_assignable AND permission.code NOT LIKE 'admin.%'
)
SELECT count(*) AS effective_profile_permission_pairs,count(DISTINCT staff_profile_id) AS profiles_with_grants
FROM operational;
SELECT r.code,count(*) AS grants FROM public.roles r JOIN public.role_permissions rp ON rp.role_id=r.id
GROUP BY r.code ORDER BY r.code;
ROLLBACK;
