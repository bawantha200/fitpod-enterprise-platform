import { useEffect, useState } from 'react';
import { staffRequest } from '../../auth/staffApi';
import { useStaffSession } from '../../auth/staffSessionContext';

export function useStaffMenu() {
  const { session, restore } = useStaffSession();
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [availability, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [pending, setPending] = useState(null);
  const [revision, setRevision] = useState(0);
  const reload = () => {
    setLoadError('');
    setLoading(true);
    setRevision(value => value + 1);
  };

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    Promise.all([staffRequest('/cafe/menu', options), staffRequest('/cafe/categories', options)])
      .then(([menu, groups]) => {
        setItems(menu);
        setCategories(groups);
      }).catch(error => {
        if (controller.signal.aborted) return;
        setLoadError(error.message);
        if (error.status === 401 || error.status === 403) void restore();
      }).finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [revision, restore]);

  const canEdit = session.permissions.includes('cafe.menu.set_availability');
  async function changeAvailability(item) {
    if (!canEdit || pending) return;
    setPending(item.id);
    setActionError('');
    try {
      const updated = await staffRequest(`/cafe/menu/${item.id}/availability`, {
        method: 'PATCH', body: { version: item.version, isAvailable: !item.isAvailable },
      });
      setItems(previous => previous.map(value => value.id === updated.id ? updated : value));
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
