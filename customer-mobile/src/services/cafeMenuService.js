/**
 * cafeMenuService.js  (Service layer)
 * ------------------------------------------------------------------
 * The ONLY place the cafe screens get the menu from.
 *
 * The customer menu comes from the shared public Café API. The mock lookup
 * remains only for the legacy mock order service; menu failures never fall
 * back to that data.
 * ------------------------------------------------------------------
 */
import apiClient from './api/apiClient';
import { createMockMenu } from '../models/cafeMockMenu';
const { createCafeMenuApi } = require('./cafeMenuApi.cjs');

const menuApi = createCafeMenuApi((path) => apiClient.get(path));
const legacyMockMenu = createMockMenu();

/**
 * Legacy mock order-service helper. Live checkout integration is blocked
 * pending the backend order and payment contracts.
 */
export function findMenuItemById(menuItemId) {
  return legacyMockMenu.items.find((item) => item.id === menuItemId) ?? null;
}

const cafeMenuService = {
  /** The whole menu: { categories: [...], items: [...] }. */
  getMenu: menuApi.getMenu,
};

export default cafeMenuService;
