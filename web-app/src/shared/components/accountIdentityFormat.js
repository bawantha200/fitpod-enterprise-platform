const roleNames = {
  ADMIN: 'Administrator',
  SUPER_ADMIN: 'Super Admin',
  SYSTEM_ADMIN: 'System Admin',
  CAFE_OPERATOR: 'Café Operator',
  INVENTORY_OPERATOR: 'Inventory Operator',
  CAFE_STAFF: 'Café Staff',
};

export function accountInitials(name) {
  const parts = name?.trim().split(/\s+/).filter(Boolean) ?? [];
  return (parts.length < 2 ? parts : [parts[0], parts.at(-1)])
    .map(part => [...part][0]).join('').toUpperCase();
}

export function accountRoles(user) {
  const roles = user.roles ?? (user.role ? [{ code: user.role }] : []);
  return roles.map(({ code, name, active }) => ({
    code,
    label: (roleNames[code] ?? name ?? code.toLowerCase().replaceAll('_', ' '))
      + (active === false ? ' (inactive)' : ''),
  }));
}
