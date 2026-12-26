import { useEffect, useState } from 'react';
import { staffRequest } from '../../../auth/staffApi';
import InventoryContext from './InventoryContext';
import { Button } from '../views/components/ui';

const path = '/inventory/recipes';

export default function StaffRecipesProvider({ children, can }) {
  const [catalogue, setCatalogue] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    staffRequest(path, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setCatalogue(data);
    }).catch(err => {
      if (!controller.signal.aborted) setError(err.status === 403
        ? 'Your Staff account cannot view recipes.'
        : 'Could not load recipes and raw materials. Check Inventory access or retry.');
    });
    return () => controller.abort();
  }, [revision]);

  function reload() {
    setNotice('');
    setError('');
    setCatalogue(null);
    setRevision(n => n + 1);
  }

  async function saveRecipe(itemId, rows) {
    setNotice('');
    const body = { itemId, ingredients: rows.map(({ materialId, qty }) => ({ materialId, qty })) };
    const saved = await staffRequest(path, { method: 'POST', body });
    setCatalogue(current => ({
      ...current, recipes: { ...current.recipes, [saved.itemId]: saved.ingredients },
    }));
    setNotice('Recipe saved for ' + catalogue.menuItems.find(item => item.id === saved.itemId).name + '.');
  }

  if (error) return <div role="alert">{error} <Button onClick={reload}>Retry</Button></div>;
  if (!catalogue) return <p role="status">Loading recipes and raw materials…</p>;
  return (
    <InventoryContext.Provider value={{ ...catalogue, can, available: true, actions: { saveRecipe, reload } }}>
      {notice && <p role="status" className="mb-3 text-adm-green">{notice}</p>}
      {children}
    </InventoryContext.Provider>
  );
}
