/**
 * cafeMenuService.js  (Service layer)
 * ------------------------------------------------------------------
 * The ONLY place the cafe screens get the menu from.
 *
 * RIGHT NOW it returns fake data (cafeMockMenu.js) after a short delay that
 * imitates a network call. LATER, when the backend is ready, getMenu()
 * becomes one call with apiClient (for example apiClient.get('/cafe/menu'))
 * returning the same { categories, items } object, and no screen changes.
 * ------------------------------------------------------------------
 */
import { FAKE_NETWORK_DELAY_MS } from '../constants/cafeConfig';
import { createMockMenu } from '../models/cafeMockMenu';

const menu = createMockMenu();

/** Pretend to wait for the network. */
const wait = () => new Promise((resolve) => setTimeout(resolve, FAKE_NETWORK_DELAY_MS));

/**
 * Looks up one menu item. Used ONLY by the fake order service so it can
 * take prices from the menu. The real backend will do this itself.
 */
export function findMenuItemById(menuItemId) {
  return menu.items.find((item) => item.id === menuItemId) ?? null;
}

const cafeMenuService = {
  /** The whole menu: { categories: [...], items: [...] }. */
  async getMenu() {
    await wait();
    return createMockMenu();
  },
};

export default cafeMenuService;
