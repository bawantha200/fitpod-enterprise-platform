import { useState } from 'react';
import { staffRequest } from '../../auth/staffApi';
import { useStaffSession } from '../../auth/staffSessionContext';
import { useStaffCafeCatalogue } from './useStaffCafeCatalogue';

export function useStaffMenu() {
  const { session, restore } = useStaffSession();
  const { items, categories, loading, loadError, reload, updateItem } = useStaffCafeCatalogue();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [availability, setFilter] = useState('');
  const [actionError, setActionError] = useState('');
  const [pending, setPending] = useState(null);

  const canEdit = Boolean(session?.permissions.includes('cafe.menu.set_availability'));
  async function changeAvailability(item) {
    if (!canEdit || pending) return;
    setPending(item.id);
    setActionError('');
    try {
      const updated = await staffRequest(`/cafe/menu/${item.id}/availability`, {
        method: 'PATCH', body: { version: item.version, isAvailable: !item.isAvailable },
      });
      updateItem(updated);
    } catch (error) {
      setActionError(error.message);
      if (error.status === 409) reload();
      if (error.status === 401 || error.status === 403) void restore();
    } finally {
      setPending(null);
    }
  }

  const term = search.trim().toLowerCase();
  const visible = items.filter(item => item.name.toLowerCase().includes(term)
    && (!category || item.categoryId === category)
    && (!availability || item.isAvailable === (availability === 'in')));
  return { items, categories, search, setSearch, category, setCategory, availability, setFilter, visible,
    inStock: items.filter(item => item.isAvailable).length, loading, loadError, actionError, pending, canEdit, changeAvailability, reload };
}
