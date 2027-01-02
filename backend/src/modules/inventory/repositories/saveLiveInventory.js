const {randomUUID} = require('node:crypto');
const {required, valid} = require('./entryValidation');
const {savePurchase, uuid} = require('./savePurchase');
const {saveWastage} = require('./saveWastage');
const {liveInventory} = require('./liveInventory');

function ensure(condition) {
  if (!condition) throw Object.assign(new Error('Inventory changed'), {status:409});
}

async function movement(db, material, qty, kind, ref, detail, actor) {
  const result = await db.query(`INSERT INTO public.inventory_movements
    (legacy_id,material_id,kind,reference,occurred_at,quantity,detail,recorded_by,
     recorded_unit_cost,source_occurred_at,source_schema,source_table,source_timezone)
    SELECT gen_random_uuid()::text,material_id,$3,$4,stamp,$2,$5,$6,source_unit_cost,
      stamp,'public','inventory_movements','Asia/Colombo'
    FROM public.inventory_material_map
    CROSS JOIN (SELECT to_char(LOCALTIMESTAMP,'YYYY-MM-DD HH24:MI:SS.US') AS stamp) t
    WHERE material_id=$1`, [material,qty,kind,ref,detail,actor]);
  ensure(result.rowCount);
}

const adjustmentReasons = ['Stock count correction','Damaged in storage','Found extra stock','Returned to supplier','Other'];
const amount = value => ['string','number'].includes(typeof value) && /^\d{1,9}(?:\.\d{1,3})?$/.test(String(value));

function validAdjustment(b) {
  return uuid(b?.materialId) && uuid(b.requestId) && ['increase','decrease','set'].includes(b.mode)
    && amount(b.qty) && amount(b.expectedStock)
    && (b.mode === 'set' ? Number(b.qty) !== Number(b.expectedStock) : Number(b.qty) > 0)
    && adjustmentReasons.includes(b.reason)
    && (b.note === undefined || (typeof b.note === 'string' && b.note.length <= 500 && !b.note.includes('\0')));
}

async function adjust(db, b, actor) {
  const ref = 'ADJ-' + b.requestId;
  // PostgreSQL rechecks the expected balance after waiting on a concurrent update.
  // The unique movement legacy_id rolls back replays even after stock returns to its prior value.
  const result = await db.query(`WITH delta AS (
      SELECT CASE $2::text WHEN 'set' THEN $3::numeric-$4::numeric
        WHEN 'decrease' THEN -$3::numeric ELSE $3::numeric END AS qty
    ), changed AS (
      UPDATE public.raw_materials m SET current_quantity=m.current_quantity+d.qty
      FROM delta d, public.inventory_material_map map
      WHERE m.id=$1 AND map.material_id=m.id AND m.is_active
        AND m.current_quantity=$4::numeric AND m.current_quantity+d.qty >= 0
      RETURNING m.id,d.qty,map.source_unit_cost
    )
    INSERT INTO public.inventory_movements
      (legacy_id,material_id,kind,reference,occurred_at,quantity,detail,note,recorded_by,
       recorded_unit_cost,source_occurred_at,source_schema,source_table,source_timezone)
    SELECT $5,id,'adjustment',$5,stamp,qty,$6,$7,$8,source_unit_cost,
      stamp,'public','inventory_movements','Asia/Colombo'
    FROM changed CROSS JOIN (SELECT to_char(LOCALTIMESTAMP,'YYYY-MM-DD HH24:MI:SS.US') AS stamp) t`,
    [b.materialId,b.mode,b.qty,b.expectedStock,ref,b.reason,b.note?.trim() || null,actor]);
  ensure(result.rowCount);
  return ref;
}

async function consume(db, b, actor) {
  const ref = 'USE-' + b.requestId;
  await db.query('SELECT pg_advisory_xact_lock(46192,hashtext($1))',[ref]);
  ensure(!(await db.query("SELECT 1 FROM public.inventory_movements WHERE kind='usage' AND reference=$1",[ref])).rowCount);
  await db.query('SELECT pg_advisory_xact_lock(46191,hashtext($1))',[b.id]);
  const {rows} = await db.query(`SELECT i.name, p.raw_material_id AS id,p.quantity_required AS qty
    FROM public.cafe_items i JOIN public.cafe_categories c ON c.id=i.category_id
    JOIN public.recipe_items p ON i.id=p.cafe_item_id
    WHERE i.id=$1 AND i.deleted_at IS NULL AND c.is_active ORDER BY p.raw_material_id`,[b.id]);
  const expected = new Map(b.ingredients.map(line => [line.materialId,Number(line.qty)]));
  ensure(rows.length === expected.size);
  for (const row of rows) {
    ensure(expected.get(row.id) === Number(row.qty));
    const {rows:[change]} = await db.query(`UPDATE public.raw_materials
      SET current_quantity=current_quantity-$2::numeric*$3::int
      WHERE id=$1 AND is_active AND current_quantity >= $2::numeric*$3::int
      RETURNING -($2::numeric*$3::int) AS delta`, [row.id,row.qty,b.servings]);
    ensure(change);
    await movement(db,row.id,change.delta,'usage',ref,b.servings+' x '+row.name,actor);
  }
  return ref;
}

async function apply(db, action, b, actor) {
  if (action === 'adjustStock') return adjust(db,b,actor);
  if (action === 'usage') return consume(db,b,actor);
  if (action === 'recipes' || action === 'updateRecipe') {
    const {rows:[recipe]} = await db.query('SELECT public.inventory_save_recipe($1,$2,$3,$4) AS id',
      [action === 'recipes' ? null : b.id,b.name.trim(),b.ingredients.map(i=>i.materialId),b.ingredients.map(i=>i.qty)]);
    ensure(recipe.id);
    return recipe.id;
  }
  if (action === 'categories' || action === 'units') {
    const table = action === 'categories' ? 'inventory_material_categories' : 'inventory_measurement_units';
    await db.query(`INSERT INTO public.${table}(legacy_name,source_schema) VALUES ($1,'public')`,[b.name.trim()]);
    return b.name.trim();
  }
  if (action === 'setActive') {
    ensure((await db.query('UPDATE public.raw_materials SET is_active=$2 WHERE id=$1',[b.id,b.active])).rowCount);
    return b.id;
  }
  const create = action === 'materials';
  const id = create ? randomUUID() : b.id;
  const name = b.name.trim();
  const category = b.category.trim();
  const supplier = b.supplier.trim() || null;
  ensure((await db.query('SELECT 1 FROM public.inventory_material_categories WHERE legacy_name=$1',[category])).rowCount);
  if (create) {
    await db.query(`INSERT INTO public.raw_materials(id,name,unit,current_quantity,minimum_quantity,is_active)
      VALUES ($1,$2,$3,$4,$5,true)`,[id,name,b.unit,b.stock,b.minStock]);
    const code = 'RM-'+id.slice(0,8).toUpperCase();
    await db.query(`INSERT INTO public.inventory_material_map
      (material_id,legacy_id,source_name,source_category,source_unit,source_unit_cost,source_supplier,source_schema)
      VALUES ($1,$2,$3,$4,$5,$6,$7,'public')`,[id,code,name,category,b.unit,b.unitCost,supplier]);
    if (Number(b.stock)) await movement(db,id,b.stock,'adjustment',code,'Opening stock',actor);
  } else {
    ensure((await db.query(`UPDATE public.raw_materials SET name=$2,minimum_quantity=$3
      WHERE id=$1 AND unit=$4`,[id,name,b.minStock,b.unit])).rowCount);
    ensure((await db.query(`UPDATE public.inventory_material_map SET source_category=$2,
      source_unit_cost=$3,source_supplier=$4 WHERE material_id=$1`,[id,category,b.unitCost,supplier])).rowCount);
  }
  return id;
}

async function saveLiveInventory(pool, action, body, staff) {
  if (action === 'purchases') return savePurchase(pool,action,body,staff);
  if (action === 'wastage') return saveWastage(pool,body,staff);
  const adjustment = action === 'adjustStock';
  if (!adjustment && !Object.hasOwn(required,action)) return {status:404};
  const grants = adjustment ? ['stock.adjust','stock.read','movements.read'] : required[action];
  if (!grants.every(p=>staff.permissions.includes('inventory.'+p))) return {status:403};
  const recipe = ['usage','recipes','updateRecipe'].includes(action);
  if (!(adjustment ? validAdjustment(body) : valid(action,body))
    || (['restock','setActive','updateMaterial','updateRecipe','usage'].includes(action) && !uuid(body.id))
    || (recipe && (body.ingredients.some(i=>!uuid(i.materialId))
      || new Set(body.ingredients.map(i=>i.materialId)).size !== body.ingredients.length))
    || (action === 'usage' && !uuid(body.requestId))) return {status:400};
  if (action === 'restock') {
    const date = new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Colombo'});
    return savePurchase(pool,'purchases',{date,requestId:body.requestId,supplier:body.supplier,
      lines:[{materialId:body.id,qty:body.qty,unitCost:body.unitCost}]},staff,'materials');
  }
  const db = await pool.connect();
  try {
    await db.query("BEGIN; SET LOCAL TIME ZONE 'Asia/Colombo'; SET LOCAL lock_timeout='4s'");
    const id = await apply(db,action,body,staff.name || staff.id);
    const {data:inventory} = await liveInventory(db,adjustment ? 'stock' : recipe ? 'recipes' : 'materials',staff.permissions);
    await db.query('COMMIT');
    return {status:200,data:{id,inventory}};
  } catch (err) {
    await db.query('ROLLBACK');
    if (err.status === 409 || ['23505','23503','23514','22003','55P03','40P01'].includes(err.code)) return {status:409};
    throw err;
  } finally {
    db.release();
  }
}

module.exports = {saveLiveInventory};
