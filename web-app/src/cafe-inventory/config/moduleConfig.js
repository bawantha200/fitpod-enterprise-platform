// Module 05 – Cafe Inventory & Profit Analysis (staff dashboard)
// Change BASE_PATH if you want to mount the module somewhere else.
export const BASE_PATH = '/staff/inventory';

export const CURRENT_STAFF = {
  name: 'Dilani Fernando',
  initials: 'DF',
  roleLabel: 'Cafe Staff',
};

export const menuGroups = [
  {
    title: 'Inventory',
    items: [
      { key: 'overview', label: 'Overview', path: 'overview' },
      { key: 'materials', label: 'Raw materials', path: 'materials' },
      { key: 'recipes', label: 'Recipes', path: 'recipes' },
      { key: 'purchases', label: 'Purchases', path: 'purchases' },
      { key: 'stock', label: 'Stock & movements', path: 'stock' },
      { key: 'wastage', label: 'Wastage', path: 'wastage' },
      { key: 'alerts', label: 'Alerts & expiry', path: 'alerts' },
    ],
  },
  {
    title: 'Profit analysis',
    items: [
      { key: 'profit', label: 'Profit analysis', path: 'profit' },
      { key: 'expenses', label: 'Cafe expenses', path: 'expenses' },
      { key: 'reports', label: 'Reports', path: 'reports' },
    ],
  },
];

export const WASTAGE_REASONS = ['Expired', 'Spoiled', 'Spilled', 'Preparation error', 'Damaged', 'Other'];
export const ADJUST_REASONS = ['Stock count correction', 'Damaged in storage', 'Found extra stock', 'Returned to supplier', 'Other'];
export const EXPENSE_CATEGORIES = ['Rent', 'Staff wages', 'Utilities', 'Maintenance', 'Marketing', 'Cleaning', 'Software', 'Other'];
