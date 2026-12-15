/**
 * useCafeMenuViewModel.js  (ViewModel layer)
 * ------------------------------------------------------------------
 * All the LOGIC of the Cafe menu screen:
 *   - loads the menu (categories and items)
 *   - the category tabs and the search box
 * The screen only draws what this hook returns.
 * ------------------------------------------------------------------
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import cafeMenuService from '../services/cafeMenuService';

export const ALL_CATEGORIES = 'all';

export default function useCafeMenuViewModel() {
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState(ALL_CATEGORIES);
  const [searchText, setSearchText] = useState('');

  // First load when the screen opens.
  useEffect(() => {
    let cancelled = false; // ignore the answer if the screen was closed meanwhile
    cafeMenuService
      .getMenu()
      .then((menu) => {
        if (cancelled) return;
        setCategories(menu.categories);
        setItems(menu.items);
      })
      .catch((error) => {
        if (!cancelled) setLoadError(error.message || 'Could not load the menu.');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Used by the "Try again" button.
  const reload = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      const menu = await cafeMenuService.getMenu();
      setCategories(menu.categories);
      setItems(menu.items);
    } catch (error) {
      setLoadError(error.message || 'Could not load the menu.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  const categoryNames = useMemo(
    () => Object.fromEntries(categories.map((category) => [category.id, category.name])),
    [categories]
  );

  // "All" plus one tab per category.
  const categoryTabs = useMemo(() => [{ id: ALL_CATEGORIES, name: 'All' }, ...categories], [categories]);

  const visibleItems = useMemo(() => {
    const search = searchText.trim().toLowerCase();
    return items.filter(
      (item) =>
        (selectedCategoryId === ALL_CATEGORIES || item.categoryId === selectedCategoryId) &&
        (search === '' || item.name.toLowerCase().includes(search) || item.description.toLowerCase().includes(search))
    );
  }, [items, selectedCategoryId, searchText]);

  const hasActiveFilters = selectedCategoryId !== ALL_CATEGORIES || searchText.trim() !== '';
  const resetFilters = () => {
    setSelectedCategoryId(ALL_CATEGORIES);
    setSearchText('');
  };

  return {
    categoryTabs,
    categoryNames,
    visibleItems,
    isLoading,
    loadError,
    selectedCategoryId,
    searchText,
    hasActiveFilters,
    setSelectedCategoryId,
    setSearchText,
    resetFilters,
    reload,
  };
}
