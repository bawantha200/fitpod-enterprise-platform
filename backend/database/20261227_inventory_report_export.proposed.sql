-- Apply only after approval to grant financial report export to all Inventory Operators.
BEGIN;
SET LOCAL lock_timeout = '4s';
INSERT INTO public.permissions(code,module,display_name,description,is_operationally_assignable)
VALUES ('operations.inventory_reports.export','operations','Export inventory reports',
        'Print and download inventory reports including financial details.',true)
ON CONFLICT (code) DO NOTHING;

DO $$
DECLARE
  operator_id public.roles.id%TYPE;
  export_id public.permissions.id%TYPE;
BEGIN
  SELECT r.id INTO STRICT operator_id FROM public.roles r
    JOIN public.role_permissions rp ON rp.role_id=r.id
    JOIN public.permissions p ON p.id=rp.permission_id
    WHERE r.code='INVENTORY_OPERATOR' AND r.is_active AND NOT r.is_system
      AND p.code='operations.inventory_reports.read' AND p.is_active;
  SELECT id INTO STRICT export_id FROM public.permissions
    WHERE code='operations.inventory_reports.export' AND is_active AND is_operationally_assignable;
  INSERT INTO public.role_permissions(role_id,permission_id)
    VALUES (operator_id,export_id) ON CONFLICT DO NOTHING;
END $$;
COMMIT;
