BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '8s';
SET LOCAL lock_timeout = '1s';
SELECT u.id AS user_id, u.email, sp.employee_code, u.account_status, u.deleted_at IS NOT NULL AS deleted,
  (u.user_type='STAFF' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
    AND r.is_active AND r.is_system AND r.name='ADMIN' AND r.code='ADMIN'
    AND u.password_hash ~ '^[$]2[aby][$](0[4-9]|[12][0-9]|3[01])[$][./A-Za-z0-9]{53}$'
    AND NOT EXISTS (SELECT FROM public.staff_initial_credentials c WHERE c.user_id=u.id)
    AND EXISTS (SELECT FROM public.staff_roles sr WHERE sr.staff_profile_id=sp.id AND sr.role_id=r.id)
    AND NOT EXISTS (SELECT FROM public.staff_roles sr WHERE sr.staff_profile_id=sp.id AND sr.role_id<>r.id)
  ) AS eligible
FROM public.users u JOIN public.staff_profiles sp ON sp.user_id=u.id
JOIN public.roles r ON r.id=sp.role_id WHERE r.code='ADMIN' OR r.name='ADMIN'
ORDER BY u.id;
SELECT code, is_system, is_active FROM public.roles WHERE code IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN');
SELECT p.code, p.is_active, p.is_operationally_assignable, r.code AS granted_to
FROM public.permissions p LEFT JOIN public.role_permissions rp ON rp.permission_id=p.id
LEFT JOIN public.roles r ON r.id=rp.role_id WHERE p.code LIKE 'admin.%' ORDER BY p.code;
ROLLBACK;
