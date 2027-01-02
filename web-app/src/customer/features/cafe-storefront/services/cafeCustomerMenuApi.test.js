import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { PortalApiError } from '../../../../shared/services/api/portalTransport.js';
import { createCafeCustomerMenuApi, mapPublicCafeMenu } from './cafeCustomerMenuApi.js';

const menuPayload = {
  categories: [{ id: 'category-uuid', name: 'Smoothies' }],
  items: [{ id: 'item-uuid', categoryId: 'category-uuid', name: 'Protein smoothie',
    description: 'Banana and oats', sellingPrice: '650.50', imageUrl: 'https://images.example/smoothie.webp',
    isAvailable: true }],
};

test('maps the public backend menu DTO to customer menu fields without inventing size data', () => {
  const menu = mapPublicCafeMenu(menuPayload);
  assert.deepEqual(menu.categories[0], { id: 'category-uuid', name: 'Smoothies' });
  assert.deepEqual(menu.items[0], {
    id: 'item-uuid', categoryId: 'category-uuid', name: 'Protein smoothie', price: 650.5,
    description: 'Banana and oats', imageUrl: 'https://images.example/smoothie.webp', isAvailable: true,
  });
  assert.equal(Object.hasOwn(menu.items[0], 'sizeMl'), false);
});

test('loads only through the public Café menu endpoint and does not attach credentials', async () => {
  const calls = [];
  const api = createCafeCustomerMenuApi(async (options) => {
    calls.push(options);
    return { status: 200, data: { success: true, data: menuPayload } };
  });
  assert.deepEqual(await api.getMenu(), mapPublicCafeMenu(menuPayload));
  assert.deepEqual(calls, [{ path: '/menu' }]);
});

test('rejects invalid responses rather than falling back to mock menu data', async () => {
  const api = createCafeCustomerMenuApi(async () => ({ status: 503, data: { success: false, message: 'Unavailable' } }));
  await assert.rejects(api.getMenu(), /Unavailable/);
  assert.throws(() => mapPublicCafeMenu({ categories: [], items: [{}] }), /invalid menu item/i);
});

// Run the real menu hook with isolated state and a single mount effect.
function mountMenu(request) {
  const source = readFileSync(new URL('../viewmodels/useCafeMenuViewModel.js', import.meta.url), 'utf8');
  const state = [];
  let cursor = 0;
  let mountEffect;
  const useMenu = runInNewContext(
    source.replace(/^import .*$/gm, '').replace(/^export (default )?/gm, '') + '\nuseCafeMenuViewModel',
    {
      cafeCustomerMenuApi: createCafeCustomerMenuApi(request),
      useState(initial) {
        const index = cursor++;
        if (index === state.length) state.push(initial);
        return [state[index], (value) => { state[index] = value; }];
      },
      useMemo: (compute) => compute(),
      useCallback: (callback) => callback,
      useEffect: (effect) => { mountEffect ??= effect; },
    },
  );
  function render() {
    cursor = 0;
    return useMenu();
  }
  render();
  mountEffect();
  return render;
}

test('public menu keeps transport diagnostics available to the API caller', async () => {
  const failure = new PortalApiError('unavailable', { status: 503 });
  const api = createCafeCustomerMenuApi(async () => { throw failure; });
  await assert.rejects(api.getMenu(), (error) => error === failure);
});

test('menu hides transport and server details on failure and recovers on retry', async () => {
  let attempts = 0;
  const render = mountMenu(async () => {
    attempts++;
    if (attempts === 1) throw new PortalApiError('network');
    if (attempts === 2) return { data: { success: false, message: 'Internal proxy failure' } };
    return { data: { success: true, data: menuPayload } };
  });
  const message = 'We couldn’t load the Café menu. Please try again.';
  assert.equal(render().isLoading, true);
  await setImmediate();
  assert.equal(render().isLoading, false);
  assert.equal(render().loadError, message);
  const retry = render().reload();
  assert.equal(render().isLoading, true);
  assert.equal(render().loadError, '');
  await retry;
  assert.equal(render().loadError, message);
  await render().reload();
  assert.equal(render().isLoading, false);
  assert.equal(render().loadError, '');
  assert.equal(render().visibleItems[0].name, 'Protein smoothie');
  assert.equal(attempts, 3);
});

test('a successful empty menu has no loading or error indicator', async () => {
  const render = mountMenu(async () => ({ data: { success: true, data: { categories: [], items: [] } } }));
  await setImmediate();
  assert.equal(render().isLoading, false);
  assert.equal(render().loadError, '');
  assert.equal(render().visibleItems.length, 0);
  assert.equal(render().hasActiveFilters, false);
});
