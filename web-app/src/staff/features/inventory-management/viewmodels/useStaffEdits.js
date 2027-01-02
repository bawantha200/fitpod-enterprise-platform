import { staffRequest } from '../../../auth/staffApi';

export function staffEdits(session, page, setSample) {
  const has = code => session.permissions.includes('inventory.' + code);
  const materialPage = page === 'materials' && has('materials.read') && has('stock.read');
  const writes = {
    'stock.adjust': page === 'stock' && has('stock.read') && has('movements.read'),
    'materials.update': materialPage,
    'purchases.record': (materialPage || (page === 'purchases' && has('materials.read') && has('stock.read'))) && has('purchases.read'),
    'materials.create': ['materials', 'recipes'].includes(page) && has('materials.read') && has('stock.read'),
    'waste.record': page === 'wastage' && has('stock.read') && has('materials.read') && has('waste.read'),
    'recipes.create': page === 'recipes' && has('recipes.read'),
    'recipes.update': page === 'recipes' && has('recipes.read'),
  };
  const can = code => has(code) && (code.endsWith('.read') || Boolean(setSample && writes[code]));
  async function save(permission, action, body) {
    if (!can(permission)) throw Object.assign(new Error('Access denied'), {status:403});
    const {id, inventory} = await staffRequest('/inventory/entries/' + action, {method:'POST', body});
    if (page === 'recipes' && action === 'materials') {
      // Keep the open recipe editor and its unsaved ingredient rows mounted.
      setSample(prev => ({...prev, materials:inventory.materials}));
    } else {
      setSample(inventory);
    }
    return id;
  }
  const actions = {
    canRenameRecipe:false,
    adjustStock: form => save('stock.adjust','adjustStock',form),
    addCategory: name => save('materials.create','categories',{name}),
    addUnit: name => save('materials.create','units',{name}),
    recordUsage: (id, servings, ingredients, requestId) =>
      save('recipes.update','usage',{id, servings, ingredients, requestId}),
    updateMaterial: (id, form) => save('materials.update','updateMaterial',{...form,id}),
    setActive: (id, active) => save('materials.update','setActive',{id,active}),
    recordPurchase: form => save('purchases.record','purchases',form),
    restock: form => save('purchases.record','restock',form),
    addMaterial(form) {
      return save('materials.create', 'materials', {...form, stock:form.stock || 0});
    },
    recordWastage(form) {
      return save('waste.record', 'wastage', form);
    },
    saveRecipe(id, ingredients, name) {
      return save(id ? 'recipes.update' : 'recipes.create', id ? 'updateRecipe' : 'recipes', {id, ingredients, name});
    },
  };
  return { actions, can };
}
