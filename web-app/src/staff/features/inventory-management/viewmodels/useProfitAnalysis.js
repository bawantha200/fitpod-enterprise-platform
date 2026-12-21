import { useMemo } from 'react';
import useInventory from './useInventory';
import { analyse, ingredientUsage } from '../models/profitCalc';

export function useProfitAnalysis(days) {
  const { sales, menuItems, recipes, materials, wastage, expenses } = useInventory();
  return useMemo(
    () => analyse({ sales, menuItems, recipes, materials, wastage, expenses, days }),
    [sales, menuItems, recipes, materials, wastage, expenses, days]
  );
}

export function useIngredientUsage(days) {
  const { sales, recipes, materials } = useInventory();
  return useMemo(() => ingredientUsage({ sales, recipes, materials, days }), [sales, recipes, materials, days]);
}
