const {randomUUID} = require('node:crypto');
const {sampleInventory} = require('./sampleInventory');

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
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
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
    && (action === "materials" ? quantity(b.stock,true) : text(b.id,80)) && typeof b.supplier === 'string' && b.supplier.length <= 150;
  if (action === 'wastage') return text(b.materialId,80) && quantity(b.qty)
    && ['Expired','Spoiled','Spilled','Preparation error','Damaged','Other'].includes(b.reason)
    && typeof b.note === 'string' && b.note.length <= 500;
  return text(b.name,150) && (action !== 'updateRecipe' || text(b.id,80))
    && Array.isArray(b.ingredients) && b.ingredients.length > 0 && b.ingredients.length <= 50
    && b.ingredients.every(i => text(i?.materialId,80) && quantity(i.qty))
    && new Set(b.ingredients.map(i => i.materialId)).size === b.ingredients.length;
}

async function writeInventory(pool, action, body, staff) {
  if (!Object.hasOwn(required, action)) return {status:404};
  if (!required[action].every(p => staff.permissions.includes('inventory.' + p))) return {status:403};
  if (!valid(action, body)) return {status:400};
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query("SET LOCAL TIME ZONE 'Asia/Colombo'");
    await db.query("SET LOCAL lock_timeout = '4s'");
    const id = await applyChange(db, action, body, staff.name || staff.id);
    const page = ['updateRecipe','usage'].includes(action) ? 'recipes' : ['categories','units','updateMaterial','setActive','restock'].includes(action) ? 'materials' : action;
    const {data} = await sampleInventory(db, page, staff.permissions);
    await db.query('COMMIT');
    return {status:200, data:{id, inventory:data}};
  } catch (error) {
    await db.query('ROLLBACK');
    if (['23505','23503','55P03','22003'].includes(error.code) || error.status === 409) return {status:409};
    throw error;
  } finally {
    db.release();
  }
}

async function applyChange(db, action, b, actor) {
  const id = action === 'updateRecipe' ? b.id : randomUUID();
  if (['updateMaterial','setActive','restock','wastage'].includes(action)) {
    const key = action === 'wastage' ? b.materialId : b.id;
    const {rows:[material]} = await db.query('SELECT active,unit FROM inventory.raw_materials WHERE id=$1 FOR UPDATE',[key]);
    const conflict = () => Object.assign(new Error('Material changed'), {status:409});
    if (!material) throw conflict();
    if (action === 'setActive') {
      await db.query('UPDATE inventory.raw_materials SET active=$2 WHERE id=$1',[key,b.active]);
      return key;
    }
    if (action === 'updateMaterial') {
      if (b.unit !== material.unit) throw conflict();
      await db.query(`UPDATE inventory.raw_materials SET name=$2,category=$3,unit_cost=$4,supplier=$5 WHERE id=$1`,
        [key,b.name.trim(),b.category.trim(),b.unitCost,b.supplier.trim() || null]);
      const result = await db.query('UPDATE inventory.stock SET minimum=$2 WHERE material_id=$1',[key,b.minStock]);
      if (!result.rowCount) throw conflict();
      return key;
    }
    if (!material.active) throw conflict();
    if (action === 'restock') {
      const result = await db.query('UPDATE inventory.stock SET quantity=quantity+$2 WHERE material_id=$1',[key,b.qty]);
      if (!result.rowCount) throw conflict();
      await db.query(`INSERT INTO inventory.movements
        (material_id,kind,reference,occurred_at,quantity,detail,recorded_by,recorded_unit_cost)
        VALUES ($1,'purchase',$2,LOCALTIMESTAMP,$3,$4,$5,$6)`,
        [key,'PUR-'+b.requestId,b.qty,b.supplier.trim(),actor,b.unitCost]);
      return key;
    }
  }
  if (action === 'categories' || action === 'units') {
    await db.query(action === 'categories' ? 'INSERT INTO inventory.material_categories(name) VALUES ($1)'
      : 'INSERT INTO inventory.measurement_units(name) VALUES ($1)', [b.name.trim()]);
    return b.name.trim();
  }
  if (action === 'usage') {
    const conflict = () => Object.assign(new Error('Recipe or stock changed'), {status:409});
    const {rows:[recipe]} = await db.query('SELECT name FROM inventory.recipes WHERE id=$1 FOR SHARE',[b.id]);
    if (!recipe) throw conflict();
    const {rows} = await db.query('SELECT material_id, quantity FROM inventory.recipe_items WHERE recipe_id=$1 ORDER BY material_id',[b.id]);
    const expected = new Map(b.ingredients.map(i => [i.materialId, Number(i.qty)]));
    if (rows.length !== expected.size || rows.some(r => expected.get(r.material_id) !== Number(r.quantity))) throw conflict();
    const ref = 'USE-' + b.requestId;
    // Lock stock in stable order. A shortfall rolls back the entire batch.
    for (const row of rows) {
      const result = await db.query(`UPDATE inventory.stock SET quantity=quantity-$2::numeric*$3::integer
        WHERE material_id=$1 AND quantity >= $2::numeric*$3::integer`, [row.material_id,row.quantity,b.servings]);
      if (!result.rowCount) throw conflict();
    }
    await db.query(`INSERT INTO inventory.movements(material_id,kind,reference,occurred_at,quantity,detail,recorded_by)
      SELECT material_id,'usage',$2,LOCALTIMESTAMP,-quantity*$3::integer,$4,$5
      FROM inventory.recipe_items WHERE recipe_id=$1`, [b.id,ref,b.servings,b.servings+' x '+recipe.name,actor]);
    return ref;
  }
  if (action === 'materials') {
    const code = 'RM-' + id.slice(0, 8).toUpperCase();
    await db.query(`INSERT INTO inventory.raw_materials(id,name,category,unit,unit_cost,supplier)
      VALUES ($1,$2,$3,$4,$5,$6)`, [code,b.name.trim(),b.category.trim(),b.unit,b.unitCost,b.supplier.trim() || null]);
    await db.query('INSERT INTO inventory.stock(material_id,quantity,minimum) VALUES ($1,$2,$3)', [code,b.stock,b.minStock]);
    if (Number(b.stock)) await db.query(`INSERT INTO inventory.movements
      (material_id,kind,reference,occurred_at,quantity,detail,recorded_by)
      VALUES ($1,'adjustment',$1,LOCALTIMESTAMP,$2,'Opening stock',$3)`,[code,b.stock,actor]);
    return code;
  }
  if (action === 'wastage') {
    const result = await db.query(`UPDATE inventory.stock SET quantity=quantity-$2
      WHERE material_id=$1 AND quantity >= $2`, [b.materialId,b.qty]);
    if (!result.rowCount) throw Object.assign(new Error('Insufficient stock'), {status:409});
    await db.query(`INSERT INTO inventory.movements
      (material_id,kind,reference,occurred_at,quantity,detail,note,recorded_by,recorded_unit_cost)
      VALUES ($1,'wastage',$2,LOCALTIMESTAMP,-($3::numeric),$4,$5,$6,(SELECT unit_cost FROM inventory.raw_materials WHERE id=$1))`,
    [b.materialId,'W-'+id,b.qty,b.reason,b.note.trim() || null,actor]);
    return id;
  }
  if (action === 'updateRecipe') {
    const result = await db.query('UPDATE inventory.recipes SET name=$2 WHERE id=$1',[id,b.name.trim()]);
    if (!result.rowCount) throw Object.assign(new Error('Recipe missing'), {status:409});
    await db.query('DELETE FROM inventory.recipe_items WHERE recipe_id=$1',[id]);
  } else {
    await db.query("INSERT INTO inventory.recipes(id,name,category) VALUES ($1,$2,'Recipe')",[id,b.name.trim()]);
  }
  await db.query(`INSERT INTO inventory.recipe_items(recipe_id, material_id, quantity)
    SELECT $1, ingredient, amount FROM unnest($2::text[], $3::numeric[]) AS i(ingredient,amount)`,
  [id,b.ingredients.map(i => i.materialId),b.ingredients.map(i => i.qty)]);
  return id;
}

module.exports = {writeInventory};
