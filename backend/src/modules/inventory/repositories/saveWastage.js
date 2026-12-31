const { liveInventory } = require('./liveInventory');

const required = ['waste.record', 'waste.read', 'stock.read', 'materials.read'];
const reasons = ['Expired', 'Spoiled', 'Spilled', 'Preparation error', 'Damaged', 'Other'];
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);

async function saveWastage(pool, body, staff) {
  if (!required.every(code => staff.permissions.includes('inventory.' + code))) return {status:403};
  if (body?.note === undefined) body = {...body, note:''};
  if (!uuid(body?.materialId) || !uuid(body.requestId) || !reasons.includes(body.reason)
    || !['string','number'].includes(typeof body.qty) || !/^\d{1,9}(?:\.\d{1,3})?$/.test(String(body.qty))
    || Number(body.qty) <= 0 || typeof body.note !== 'string' || body.note.length > 500
    || body.note.includes('\0')) return {status:400};

  const id = 'W-' + body.requestId;
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query("SET LOCAL TIME ZONE 'Asia/Colombo'");
    await db.query("SET LOCAL lock_timeout = '4s'");
    await db.query('SELECT id FROM public.raw_materials WHERE id=$1 FOR UPDATE',[body.materialId]);
    // Guard the deduction on the row being updated. The unique legacy_id also
    // prevents a retry from committing a second deduction.
    const result = await db.query(`WITH deducted AS (
      UPDATE public.raw_materials m SET current_quantity=m.current_quantity-$2::numeric
      FROM public.inventory_material_map map
      WHERE m.id=$1 AND m.is_active AND m.current_quantity >= $2::numeric
        AND map.material_id=m.id AND map.source_unit_cost > 0
      RETURNING m.id, map.source_unit_cost
    )
    INSERT INTO public.inventory_movements
      (legacy_id,material_id,kind,reference,occurred_at,quantity,detail,note,recorded_by,
       recorded_unit_cost,source_occurred_at,source_schema,source_table,source_timezone)
    SELECT $3,id,'wastage',$3,stamp,-($2::numeric),$4,$5,$6,source_unit_cost,
      stamp,'public','inventory_movements','Asia/Colombo'
    FROM deducted CROSS JOIN (SELECT to_char(LOCALTIMESTAMP,'YYYY-MM-DD HH24:MI:SS.US') AS stamp) t`,
    [body.materialId,body.qty,id,body.reason,body.note.trim() || null,staff.name || staff.id]);
    if (!result.rowCount) {
      await db.query('ROLLBACK');
      return {status:409};
    }
    const {data:inventory} = await liveInventory(db,'wastage',staff.permissions);
    await db.query('COMMIT');
    return {status:200,data:{id,inventory}};
  } catch (error) {
    await db.query('ROLLBACK');
    if (['23505','55P03','22003','40P01'].includes(error.code)) return {status:409};
    throw error;
  } finally {
    db.release();
  }
}

module.exports = { saveWastage };
