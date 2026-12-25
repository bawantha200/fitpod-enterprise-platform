const menu = `SELECT i.id, i.name, i.category_id AS "categoryId", i.category,
  i.description, i.selling_price::float AS "sellingPrice", i.image_url AS "imageUrl",
  i.is_available AS "isAvailable", i.deleted_at AS "deletedAt",
  i.created_at AS "createdAt", i.updated_at AS "updatedAt", c.name AS "categoryName"
  FROM public.cafe_items i JOIN public.cafe_categories c ON c.id = i.category_id
  WHERE i.deleted_at IS NULL AND c.is_active
    AND EXISTS (SELECT 1 FROM public.recipe_items p WHERE p.cafe_item_id = i.id)`;

async function loadRecipes(db, showStock) {
  const { rows: menuItems } = await db.query(menu + ' ORDER BY lower(i.name), i.id');
  const { rows: materials } = await db.query(`SELECT id, name, unit, is_active AS active
    ${showStock ? ', current_quantity::float AS stock' : ''}
    FROM public.raw_materials ORDER BY lower(name), id`);
  const { rows } = await db.query(`SELECT cafe_item_id AS "itemId", raw_material_id AS "materialId",
    quantity_required::float AS qty FROM public.recipe_items ORDER BY cafe_item_id, id`);
  const recipes = {};
  for (const { itemId, materialId, qty } of rows) {
    (recipes[itemId] ??= []).push({ materialId, qty });
  }
  return { status: 200, data: { menuItems, materials, recipes, standaloneRecipes: [] } };
}

// The caller owns the Staff transaction. Serialize competing creates per menu item.
async function insertRecipe(db, itemId, ingredients) {
  await db.query('SELECT pg_advisory_xact_lock(46191, hashtext($1))', [itemId]);
  const existing = await db.query('SELECT 1 FROM public.recipe_items WHERE cafe_item_id = $1 LIMIT 1', [itemId]);
  if (existing.rowCount) return { status: 409 };
  const result = await db.query(`WITH lines AS (
      SELECT * FROM unnest($2::uuid[], $3::numeric[]) AS l(material_id, qty)
    ), eligible AS (
      SELECT l.* FROM lines l JOIN public.raw_materials m ON m.id = l.material_id WHERE m.is_active
    )
    INSERT INTO public.recipe_items (id, cafe_item_id, raw_material_id, quantity_required)
    SELECT gen_random_uuid(), $1::uuid, material_id, qty FROM eligible
    WHERE (SELECT count(*) FROM eligible) = cardinality($2::uuid[])
      AND EXISTS (${menu} AND i.id = $1::uuid)`,
  [itemId, ingredients.map(i => i.materialId), ingredients.map(i => i.qty)]);
  if (!result.rowCount) return { status: 400 };
  if (result.rowCount !== ingredients.length) throw new Error('Incomplete recipe insert');
  return { status: 200, data: { itemId, ingredients } };
}

module.exports = { loadRecipes, insertRecipe };
