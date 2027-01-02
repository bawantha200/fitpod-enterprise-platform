/**
 * useCafeMenuViewModel.js  (ViewModel layer)
 * ------------------------------------------------------------------
 * All the LOGIC of the customer menu page:
 *   - loads the menu (categories and items) the Admin manages
 *   - the category tabs and the search box
 * The page only draws what this hook returns.
 * ------------------------------------------------------------------
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import cafeCustomerMenuApi from '../services/cafeCustomerMenuApi';

export const ALL_CATEGORIES = 'all';
const MENU_LOAD_ERROR = 'We couldn’t load the Café menu. Please try again.';

export default function useCafeMenuViewModel() {
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState(ALL_CATEGORIES);
  const [searchText, setSearchText] = useState('');

  // First load when the page opens.
  useEffect(() => {
    let cancelled = false; // ignore the answer if the page was closed meanwhile
    cafeCustomerMenuApi
      .getMenu()
      .then(({ categories: loadedCategories, items: loadedItems }) => {
        if (cancelled) return;
        setCategories(loadedCategories);
        setItems(loadedItems);
      })
      .catch(() => {
        if (!cancelled) setLoadError(MENU_LOAD_ERROR);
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
      const { categories: loadedCategories, items: loadedItems } = await cafeCustomerMenuApi.getMenu();
      setCategories(loadedCategories);
      setItems(loadedItems);
    } catch {
      setLoadError(MENU_LOAD_ERROR);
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
        (search === '' ||
          item.name.toLowerCase().includes(search) ||
          (item.description ?? '').toLowerCase().includes(search))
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
