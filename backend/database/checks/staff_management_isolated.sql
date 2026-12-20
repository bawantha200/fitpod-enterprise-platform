SELECT public.staff_management_eligible_admin() AS eligible_admin_present,
       EXISTS (SELECT FROM public.staff_management_admin_guard WHERE singleton) AS admin_guard_present,
       (SELECT count(*) FROM public.staff_profiles WHERE role_id IS NULL) AS expanded_only_staff_profiles,
       (SELECT count(*) FROM public.staff_management_audit) AS management_audit_events,
       (SELECT count(*) FROM public.role_permissions rp JOIN public.roles r ON r.id=rp.role_id
        JOIN public.permissions p ON p.id=rp.permission_id
        WHERE NOT r.is_system AND p.code LIKE 'admin.%') AS protected_grant_conflicts;
