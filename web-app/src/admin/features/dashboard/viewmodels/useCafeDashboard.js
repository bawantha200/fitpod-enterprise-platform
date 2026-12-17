import { useEffect, useState } from 'react';
import useCafeAdminApi from '../../cafe-management/viewmodels/useCafeAdminApi';

export default function useCafeDashboard() {
  const api = useCafeAdminApi();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    let current = true;
    Promise.all([api.getMenuItems(), api.getCategories()]).then(([items, categories]) => {
      if (!current) return;
      setResult({ api, attempt, status: 'ready', data: {
        items: items.length,
        availableItems: items.filter(item => item.isAvailable).length,
        categories: categories.length,
        activeCategories: categories.filter(category => category.isActive).length,
      } });
    }).catch(() => {
      if (current) setResult({ api, attempt, status: 'error' });
    });
    return () => { current = false; };
  }, [api, attempt]);

  return {
    ...(result?.api === api && result.attempt === attempt ? result : { status: 'loading' }),
    retry: () => setAttempt(previous => previous + 1),
  };
}
