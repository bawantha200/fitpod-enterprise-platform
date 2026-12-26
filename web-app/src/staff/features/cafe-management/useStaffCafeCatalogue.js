import { useEffect, useState } from 'react';
import { staffRequest } from '../../auth/staffApi';
import { useStaffSession } from '../../auth/staffSessionContext';

const empty = [];

export function useStaffCafeCatalogue({ items = true, categories = true } = {}) {
  const { session, restore } = useStaffSession();
  const canReadItems = items && Boolean(session?.permissions.includes('cafe.menu.read'));
  const canReadCategories = categories && Boolean(session?.permissions.includes('cafe.categories.read'));
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const key = `${canReadItems}:${canReadCategories}:${revision}`;
  const current = result?.key === key ? result : null;

  useEffect(() => {
    if (!canReadItems && !canReadCategories) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    Promise.allSettled([
      canReadItems ? staffRequest('/cafe/menu', options) : empty,
      canReadCategories ? staffRequest('/cafe/categories', options) : empty,
    ]).then(([itemResult, categoryResult]) => {
      if (controller.signal.aborted) return;
      const itemsError = itemResult.status === 'rejected' ? itemResult.reason : null;
      const categoriesError = categoryResult.status === 'rejected' ? categoryResult.reason : null;
      setResult({
        key,
        items: itemResult.status === 'fulfilled' ? itemResult.value : empty,
        categories: categoryResult.status === 'fulfilled' ? categoryResult.value : empty,
        itemsError: itemsError?.message || '',
        categoriesError: categoriesError?.message || '',
        error: [itemsError?.message, categoriesError?.message].filter(Boolean).join(' '),
      });
      if ([itemsError, categoriesError].some(error => error?.status === 401 || error?.status === 403)) void restore();
    });
    return () => controller.abort();
  }, [canReadItems, canReadCategories, key, restore]);

  return {
    items: canReadItems ? current?.items ?? empty : empty,
    categories: canReadCategories ? current?.categories ?? empty : empty,
    canReadItems,
    canReadCategories,
    loading: (canReadItems || canReadCategories) && !current,
    itemsError: current?.itemsError ?? '',
    categoriesError: current?.categoriesError ?? '',
    loadError: current?.error ?? '',
    reload: () => setRevision(value => value + 1),
    updateItem(updated) {
      setResult(previous => previous?.key === key
        ? { ...previous, items: previous.items.map(item => item.id === updated.id ? updated : item) }
        : previous);
    },
  };
}
