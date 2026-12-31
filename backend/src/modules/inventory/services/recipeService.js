const { isUuid } = require('../../staff/services/sessionVerification');
const repository = require('../repositories/recipeRepository');

function exact(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function validRecipe(body) {
  if (!exact(body, ['itemId', 'ingredients']) || !isUuid(body.itemId)
    || !Array.isArray(body.ingredients) || !body.ingredients.length || body.ingredients.length > 50) return false;
  const seen = new Set();
  return body.ingredients.every(line => {
    if (!exact(line, ['materialId', 'qty']) || !isUuid(line.materialId)
      || !['number', 'string'].includes(typeof line.qty)
      || !/^\d{1,9}(?:\.\d{1,3})?$/.test(String(line.qty)) || !(Number(line.qty) > 0)) return false;
    const key = line.materialId.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function createRecipe(db, body) {
  if (!validRecipe(body)) return { status: 400 };
  const itemId = body.itemId.toLowerCase();
  const ingredients = body.ingredients.map(line => ({
    materialId: line.materialId.toLowerCase(), qty: Number(line.qty),
  }));
  try {
    return await repository.insertRecipe(db, itemId, ingredients);
  } catch (error) {
    if (error.code === '23505') return { status: 409 };
    throw error;
  }
}

module.exports = { createRecipe, loadRecipes: repository.loadRecipes, validRecipe };
