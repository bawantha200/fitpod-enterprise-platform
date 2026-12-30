export function permissionType(item) {
  const verb = item.code.split('.').at(-1);
  if (item.classification === 'protected' || /finance|payment|refund|wallet/.test(item.code)
    || ['refund', 'export', 'reprint'].includes(verb)) return 'Sensitive';
  if (verb === 'read') return 'Read';
  return ['manage', 'remove', 'deactivate', 'set_active'].includes(verb) ? 'Management' : 'Write';
}

export function isAssignable(item) {
  return item?.assignable === true && !item.code.startsWith('admin.')
    && ['implemented', 'reserved'].includes(item.classification);
}

export function updatePermissionSelection(value, items, checked) {
  const next = new Set(value);
  for (const item of items.filter(isAssignable)) {
    if (checked) next.add(item.code);
    else next.delete(item.code);
  }
  return [...next];
}

export const permissionLabel = value => value === 'cafe' ? 'Caf\u00e9'
  : value.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());

export function visiblePermissions(items, search, type) {
  const term = search.trim().toLowerCase();
  return items.filter(item => (!type || permissionType(item) === type) &&
    [item.code, item.name, item.module, item.resource, item.description].some(part =>
      part?.toLowerCase().includes(term)));
}

export function selectedPermissionGroups(catalogue, value) {
  const byCode = new Map(catalogue.map(item => [item.code, item]));
  return Map.groupBy(value.map(code => byCode.get(code) ?? { code, name: code }), item => item.module ?? '');
}

export function suggestRoleCode(name) {
  const code = name.normalize('NFKD').replace(/\p{M}/gu, '').toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_').replace(/^[^A-Z]+|_+$/g, '');
  return code.slice(0, 63).replace(/_+$/, '');
}
