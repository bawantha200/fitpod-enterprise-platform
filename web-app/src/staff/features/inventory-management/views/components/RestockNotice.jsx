import { TriangleAlert } from 'lucide-react';
import useInventory from '../../viewmodels/useInventory';
import { fmtNum } from '../../models/inventoryHelpers';

export default function RestockNotice() {
  const { activeMaterials } = useInventory();
  const low = activeMaterials.filter(m => m.stock <= m.minStock).sort((a,b) => a.stock - b.stock);
  if (!low.length) return null;
  return (
    <aside role="status" className="mb-4 rounded-xl border border-amber-400/30 bg-amber-400/5 p-4 text-sm">
      <div className="flex items-center gap-2 font-semibold text-amber-300">
        <TriangleAlert size={16} aria-hidden="true" /> Restock needed ({low.length})
      </div>
      <ul className="mt-2 grid max-h-36 gap-2 overflow-auto sm:grid-cols-2">
        {low.map(m => <li key={m.id}>
          <b>{m.name}</b> &middot; {m.stock === 0 ? 'Out of stock' : fmtNum(m.stock, 3) + ' ' + m.unit + ' left'}
          <span className="text-adm-muted"> (minimum {fmtNum(m.minStock, 3)} {m.unit})</span>
        </li>)}
      </ul>
    </aside>
  );
}
