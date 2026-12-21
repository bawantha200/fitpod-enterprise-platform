import InventoryContext from './InventoryContext';

const empty = [];
const unavailableInventory = {
  available: false,
  materials: empty, activeMaterials: empty, categories: empty, units: empty,
  menuItems: empty, sales: empty, purchases: empty, movements: empty,
  wastage: empty, expenses: empty, processedOrders: empty, alerts: empty,
  recipes: {}, settings: { expiryWarnDays: '' }, actions: {},
};

export default function StaffInventoryProvider({ children }) {
  return (
    <InventoryContext.Provider value={unavailableInventory}>
      <p role="status" className="mb-4 rounded-lg border border-adm-line bg-adm-card px-4 py-3 text-sm text-adm-muted">
        Inventory data and saving are unavailable until the inventory API is connected.
      </p>
      {children}
    </InventoryContext.Provider>
  );
}
