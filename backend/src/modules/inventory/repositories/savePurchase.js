const { liveInventory } = require('./liveInventory');

const required = ['purchases.record', 'purchases.read', 'materials.read', 'stock.read'];
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const amount = value => ['string','number'].includes(typeof value)
  && /^\d{1,9}(?:\.\d{1,3})?$/.test(String(value)) && Number(value) > 0;

function valid(body) {
  if (!uuid(body?.requestId) || typeof body.supplier !== 'string' || !body.supplier.trim()
    || body.supplier.length > 150 || typeof body.invoice !== 'string' || body.invoice.length > 100
    || /\0/.test(body.supplier + body.invoice) || typeof body.date !== 'string'
    || !/^\d{4}-\d\d-\d\d$/.test(body.date)) return false;
  const date = Date.parse(body.date);
  const today = Date.parse(new Date().toLocaleDateString('sv-SE', {timeZone:'Asia/Colombo'}));
  return date <= today && date >= today - 365 * 86400000 && new Date(date).toISOString().startsWith(body.date)
    && Array.isArray(body.lines) && body.lines.length > 0 && body.lines.length <= 50
    && body.lines.every(l => uuid(l?.materialId) && amount(l.qty) && amount(l.unitCost))
    && new Set(body.lines.map(l => l.materialId)).size === body.lines.length;
}

async function savePurchase(pool, action, body, staff, page = 'purchases') {
  if (action !== 'purchases') return {status:404};
  if (!required.every(p => staff.permissions.includes('inventory.' + p))) return {status:403};
  if (body?.invoice === undefined) body = {...body, invoice:''};
  if (!valid(body)) return {status:400};
  const supplier = body.supplier.trim();
  const invoice = body.invoice.trim() || null;
  const id = 'PUR-' + body.requestId;
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query("SET LOCAL TIME ZONE 'Asia/Colombo'");
    await db.query("SET LOCAL lock_timeout = '4s'");
    // Serialize receipt checks even when concurrent invoices contain different materials.
    await db.query('SELECT pg_advisory_xact_lock(46190, 27)');
    const duplicate = await db.query(`SELECT 1 FROM public.inventory_movements
      WHERE kind='purchase' AND (reference=$1 OR (lower(detail)=lower($2) AND lower(note)=lower($3))) LIMIT 1`,
      [id, supplier, invoice]);
    if (duplicate.rowCount) throw Object.assign(new Error('Duplicate receipt'), {status:409});
    for (const {materialId, qty, unitCost} of [...body.lines].sort((a,b) => a.materialId.localeCompare(b.materialId))) {
      const updated = await db.query(`WITH prior AS (
          SELECT id, current_quantity AS stock FROM public.raw_materials
          WHERE id=$1 AND is_active FOR UPDATE
        ), costs AS (
          UPDATE public.inventory_material_map AS map SET
            source_unit_cost=(prior.stock * map.source_unit_cost + $2::numeric * $3::numeric)
              / (prior.stock + $2::numeric), source_supplier=$4
          FROM prior WHERE map.material_id=prior.id RETURNING map.material_id
        )
        UPDATE public.raw_materials m SET current_quantity=m.current_quantity+$2::numeric
        FROM costs WHERE m.id=costs.material_id`, [materialId, qty, unitCost, supplier]);
      if (!updated.rowCount) throw Object.assign(new Error('Unavailable material'), {status:409});
      await db.query(`INSERT INTO public.inventory_movements
        (legacy_id,material_id,kind,reference,occurred_at,quantity,detail,note,recorded_by,
         recorded_unit_cost,source_occurred_at,source_schema,source_table,source_timezone)
        SELECT gen_random_uuid()::text,$1,'purchase',$2,stamp,$3,$4,$5,$6,$7,stamp,'public','inventory_movements','Asia/Colombo'
        FROM (SELECT to_char($8::date + LOCALTIME,'YYYY-MM-DD HH24:MI:SS.US') AS stamp) t`,
        [materialId,id,qty,supplier,invoice,staff.name || staff.id,unitCost,body.date]);
    }
    const {data:inventory} = await liveInventory(db,page,staff.permissions);
    await db.query('COMMIT');
    return {status:200,data:{id,inventory}};
  } catch (error) {
    await db.query('ROLLBACK');
    if (error.status === 409 || ['23505','55P03','22003','40P01'].includes(error.code)) return {status:409};
    throw error;
  } finally {
    db.release();
  }
}

module.exports = { savePurchase, uuid };
