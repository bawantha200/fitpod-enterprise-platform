import { useState } from 'react';
import { useStaffSession } from '../../../auth/staffSessionContext';
import { emptyInventory, inventoryKey, loadLocalInventory } from '../models/localInventory';
import InventoryProvider from './InventoryProvider';
import InventoryContext from './InventoryContext';

function LocalInventory({ session, children }) {
  const key = inventoryKey(session.id);
  const [initial] = useState(() => {
    try {
      return loadLocalInventory(key);
    } catch {
      return null;
    }
  });
  if (!initial) return <p role="alert">Unable to read local inventory. Check browser storage and reload. Your saved data has not been overwritten.</p>;
  const can = code => session.permissions.includes('inventory.' + code);
  return <InventoryProvider initial={initial} storageKey={key} actor={session.name} can={can}>{children}</InventoryProvider>;
}

export default function StaffInventoryProvider({ children }) {
  const { session } = useStaffSession();
  if (session?.id) return <LocalInventory key={session.id} session={session}>{children}</LocalInventory>;
  return (
    <InventoryContext.Provider value={{ ...emptyInventory(), available: false, activeMaterials: [], alerts: [], actions: {}, can: () => false }}>
      <p role="status">Inventory is offline. Sign in to access your local inventory.</p>
      {children}
    </InventoryContext.Provider>
  );
}
