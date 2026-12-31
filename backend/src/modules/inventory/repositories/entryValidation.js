const required = {
  updateMaterial: ['materials.update','materials.read','stock.read'],
  setActive: ['materials.update','materials.read','stock.read'],
  restock: ['purchases.record','purchases.read','materials.read','stock.read'],
  categories: ['materials.create','materials.read','stock.read'],
  units: ['materials.create','materials.read','stock.read'],
  usage: ['recipes.read','recipes.update','stock.read','movements.read'],
  materials: ['materials.create','materials.read','stock.read'],
  wastage: ['waste.record','waste.read','materials.read','stock.read'],
  recipes: ['recipes.create','recipes.read'],
  updateRecipe: ['recipes.update','recipes.read'],
};
const text = (value, max) => typeof value === 'string' && !value.includes('\0') && value.trim().length > 0 && value.length <= max;
const quantity = (value, zero = false) => ['string','number'].includes(typeof value)
  && /^\d{1,9}(?:\.\d{1,3})?$/.test(String(value)) && (zero || Number(value) > 0);

function valid(action, b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return false;
  if (action === 'categories' || action === 'units') return text(b.name,action === 'units' ? 24 : 100);
  if (action === 'usage') return text(b.id,80) && Number.isSafeInteger(b.servings) && b.servings > 0 && b.servings <= 10000
    && typeof b.requestId === 'string' && /^[a-f0-9-]{36}$/i.test(b.requestId)
    && Array.isArray(b.ingredients) && b.ingredients.length > 0 && b.ingredients.length <= 50
    && b.ingredients.every(i => text(i?.materialId,80) && quantity(i.qty));
  if (action === 'setActive') return text(b.id,80) && typeof b.active === 'boolean';
  if (action === 'restock') return text(b.id,80) && quantity(b.qty) && quantity(b.unitCost)
    && text(b.supplier,150) && typeof b.requestId === 'string' && /^[a-f0-9-]{36}$/i.test(b.requestId);
  if (action === 'materials' || action === 'updateMaterial') return text(b.name,150) && text(b.category,100)
    && text(b.unit,24) && quantity(b.unitCost) && quantity(b.minStock,true)
    && (action === "materials" ? quantity(b.stock,true) : text(b.id,80)) && typeof b.supplier === 'string' && !b.supplier.includes('\0') && b.supplier.length <= 150;
  if (action === 'wastage') return text(b.materialId,80) && quantity(b.qty)
    && ['Expired','Spoiled','Spilled','Preparation error','Damaged','Other'].includes(b.reason)
    && typeof b.note === 'string' && b.note.length <= 500;
  return text(b.name,150) && (action !== 'updateRecipe' || text(b.id,80))
    && Array.isArray(b.ingredients) && b.ingredients.length > 0 && b.ingredients.length <= 50
    && b.ingredients.every(i => text(i?.materialId,80) && quantity(i.qty))
    && new Set(b.ingredients.map(i => i.materialId)).size === b.ingredients.length;
}

module.exports = { required, valid };
