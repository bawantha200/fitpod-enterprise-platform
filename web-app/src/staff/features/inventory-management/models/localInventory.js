export function emptyInventory() {
  return {
    menuItems: [], recipes: {}, materials: [], movements: [], purchases: [], wastage: [],
    categories: ['Dairy', 'Fruit', 'Vegetables', 'Grains', 'Dry goods', 'Beverages', 'Other'],
    units: ['g', 'kg', 'ml', 'l', 'pcs'], ackAlerts: [], processedOrders: [], expenses: [], settings: {},
  };
}

export function inventoryKey(staffId) {
  if (!staffId) throw new Error('A Staff identity is required.');
  return 'fitpod.inventory.local.v1.' + staffId;
}

export function loadLocalInventory(key) {
  const stored = localStorage.getItem(key);
  if (stored === null) return emptyInventory();
  const data = JSON.parse(stored);
  for (const [field, initial] of Object.entries(emptyInventory())) {
    if (!data?.[field] || typeof data[field] !== 'object' || Array.isArray(initial) !== Array.isArray(data[field])) {
      throw new Error('Invalid inventory data.');
    }
  }
  return data;
}

export function saveLocalInventory(key, data) {
  localStorage.setItem(key, JSON.stringify(data));
}
