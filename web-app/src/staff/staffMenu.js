import {
  BellRing, BookOpen, Boxes, ChartNoAxesCombined, ClipboardList, Coffee, History,
  LayoutDashboard, Receipt, ShoppingBag, ShoppingCart, Tags, Trash2,
} from 'lucide-react';

export const staffGroups = [
  { id: 'cafe', label: 'Café Operations' },
  { id: 'inventory', label: 'Inventory Operations' },
];

const feature = (id, label, group, page, icon, order, permissions) => ({
  id, label, group, page, path: '/staff/' + group + '/' + page, icon, order, permissions,
});

export const staffFeatures = [
  feature('cafe-overview', 'Café Overview', 'cafe', 'overview', Coffee, 10, {
    any: ['cafe.menu.read', 'cafe.orders.read', 'operations.cafe_reports.read'],
  }),
  feature('cafe-menu', 'Menu & Availability', 'cafe', 'menu', Tags, 20, {
    all: ['cafe.menu.read', 'cafe.categories.read'],
  }),
  feature('cafe-orders', 'Live Orders', 'cafe', 'orders', BellRing, 30, { all: ['cafe.orders.read'] }),
  feature('cafe-pos', 'Point of Sale (POS)', 'cafe', 'pos', ShoppingBag, 40, {
    all: ['cafe.menu.read', 'cafe.categories.read', 'cafe.orders.create_walk_in'],
  }),
  feature('cafe-transactions', 'Transactions', 'cafe', 'transactions', Receipt, 45, {
    all: ['cafe.orders.read', 'operations.cafe_reports.read'],
  }),
  feature('cafe-history', 'Order History', 'cafe', 'history', History, 50, { all: ['cafe.orders.read'] }),
  feature('cafe-reports', 'Café Reports', 'cafe', 'reports', ChartNoAxesCombined, 60, { all: ['operations.cafe_reports.read'] }),
  feature('inventory-overview', 'Inventory Overview', 'inventory', 'overview', LayoutDashboard, 10, { all: ['inventory.stock.read'] }),
  feature('inventory-materials', 'Raw Materials', 'inventory', 'materials', Boxes, 20, { all: ['inventory.materials.read','inventory.stock.read'] }),
  feature('inventory-recipes', 'Recipes', 'inventory', 'recipes', BookOpen, 30, { all: ['inventory.recipes.read'] }),
  feature('inventory-purchases', 'Purchases', 'inventory', 'purchases', ShoppingCart, 40, { all: ['inventory.purchases.read'] }),
  feature('inventory-stock', 'Stock & Movements', 'inventory', 'stock', ClipboardList, 50, {
    all: ['inventory.stock.read', 'inventory.movements.read'],
  }),
  feature('inventory-wastage', 'Wastage', 'inventory', 'wastage', Trash2, 60, { all: ['inventory.waste.read'] }),
  feature('inventory-alerts', 'Stock alerts', 'inventory', 'alerts', BellRing, 70, { all: ['inventory.alerts.read'] }),
  feature('inventory-reports', 'Inventory Reports', 'inventory', 'reports', Receipt, 80, { all: ['operations.inventory_reports.read'] }),
];

export function canAccessStaffFeature({ permissions: { all = [], any = [] } }, effectivePermissions) {
  return all.every(code => effectivePermissions.includes(code))
    && (any.length === 0 || any.some(code => effectivePermissions.includes(code)));
}

export function getStaffNavigation(permissions) {
  return staffGroups.map(group => ({
    ...group,
    features: staffFeatures
      .filter(item => item.group === group.id && canAccessStaffFeature(item, permissions))
      .sort((left, right) => left.order - right.order),
  })).filter(group => group.features.length > 0);
}
