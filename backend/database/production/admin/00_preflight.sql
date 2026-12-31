BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '10s';
SET LOCAL lock_timeout = '1s';

SELECT current_database() AS database,
       current_setting('neon.branch_id', true) AS branch,
       current_user AS execution_role,
       session_user AS session_role;

SELECT u.id AS user_id, u.email, sp.employee_code, u.account_status,
       r.code AS role_code,
       (u.user_type='STAFF' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
        AND r.is_active AND r.is_system AND r.name='ADMIN' AND r.code='ADMIN'
        AND u.password_hash ~ '^[$]2[aby][$](0[4-9]|[12][0-9]|3[01])[$][./A-Za-z0-9]{53}$'
        AND EXISTS (SELECT FROM public.staff_roles sr
          WHERE sr.staff_profile_id=sp.id AND sr.role_id=r.id)
        AND NOT EXISTS (SELECT FROM public.staff_roles sr
          WHERE sr.staff_profile_id=sp.id AND sr.role_id<>r.id)) AS eligible
FROM public.users u
JOIN public.staff_profiles sp ON sp.user_id=u.id
JOIN public.roles r ON r.id=sp.role_id
WHERE r.code='ADMIN' OR r.name='ADMIN'
ORDER BY u.id;

SELECT code, name, is_system, is_active
FROM public.roles
WHERE code IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN')
ORDER BY code;

SELECT EXISTS (
  SELECT FROM information_schema.columns
  WHERE table_schema='public' AND table_name='staff_profiles'
    AND column_name='admin_auth_version') AS admin_auth_version_present;

SELECT runtime.rolname, runtime.rolcanlogin, runtime.rolinherit,
       runtime.rolsuper, runtime.rolcreaterole, runtime.rolcreatedb,
       runtime.rolreplication, runtime.rolbypassrls,
       EXISTS (SELECT FROM pg_auth_members m
         WHERE m.member=runtime.oid OR m.roleid=runtime.oid) AS has_membership
FROM pg_roles runtime
WHERE runtime.rolname IN
  ('fitpod_shared_runtime','fitpod_staff_app','fitpod_staff_runtime',
   'fitpod_booking_v4','fitpod_booking_publisher',
   'fitpod_admin_setup_runtime')
ORDER BY runtime.rolname;

SELECT table_name, column_name, privilege_type
FROM information_schema.column_privileges
WHERE grantee='fitpod_shared_runtime'
  AND table_schema='public'
  AND table_name IN ('cafe_promotions','cafe_promotion_products',
    'cafe_promotion_categories','cafe_promotion_customers',
    'cafe_promotion_redemptions')
ORDER BY table_name,column_name,privilege_type;

SELECT routine_schema, routine_name, privilege_type, grantee
FROM information_schema.routine_privileges
WHERE routine_schema='public'
  AND routine_name IN ('fitpod_change_admin_role','fitpod_setup_admin',
    'fitpod_admin_setup_actor','fitpod_admin_setup_authorize',
    'fitpod_admin_setup_issue','fitpod_admin_lifecycle_apply',
    'fitpod_admin_approval_change')
ORDER BY routine_name,grantee,privilege_type;

SELECT tgname, tgenabled, tgrelid::regclass AS relation
FROM pg_trigger
WHERE NOT tgisinternal
  AND (tgname ILIKE '%staff%' OR tgname ILIKE '%admin%' OR tgname ILIKE '%booking%')
ORDER BY tgrelid::regclass::text,tgname;

SELECT to_regclass('public.fitpod_administrator_audit_read') AS audit_view,
       to_regclass('public.fitpod_admin_setup') AS setup_table,
       to_regclass('public.fitpod_admin_reset') AS reset_table,
       to_regclass('public.fitpod_admin_approval') AS approval_table;

ROLLBACK;
