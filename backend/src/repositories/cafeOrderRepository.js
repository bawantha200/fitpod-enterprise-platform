const pool = require('../config/db');
const { randomUUID } = require('node:crypto');

const ORDER_SELECT = `
  SELECT o.id, o.order_number, o.customer_id, o.staff_id, o.guest_name, o.guest_phone,
         o.total_amount, o.order_type, o.status, o.payment_method, o.pickup_at, o.notes,
         o.created_at, o.updated_at, u.name AS account_customer_name
    FROM public.cafe_orders o
    LEFT JOIN public.users u ON u.id = o.customer_id`;

async function transaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const value = await work(client);
    await client.query('COMMIT');
    return value;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function attachLines(rows, queryable = pool) {
  if (!rows.length) return rows.map((row) => ({ ...row, items: [], status_history: [] }));
  const ids = rows.map((row) => row.id);
  const [items, history] = await Promise.all([
    queryable.query(
      `SELECT oi.order_id, oi.item_id, oi.category_id, COALESCE(oi.item_name, i.name) AS name,
              oi.quantity, oi.unit_price
         FROM public.order_items oi
         LEFT JOIN public.cafe_items i ON i.id = oi.item_id
        WHERE oi.order_id = ANY($1::uuid[])
        ORDER BY oi.order_id, oi.id`, [ids]),
    queryable.query(
      `SELECT order_id, status, changed_by, note, created_at
         FROM public.cafe_order_status_history
        WHERE order_id = ANY($1::uuid[])
        ORDER BY order_id, created_at, id`, [ids]),
  ]);
  const byOrderItems = new Map(ids.map((id) => [id, []]));
  const byOrderHistory = new Map(ids.map((id) => [id, []]));
  for (const item of items.rows) byOrderItems.get(item.order_id)?.push(item);
  for (const entry of history.rows) byOrderHistory.get(entry.order_id)?.push(entry);
  return rows.map((row) => ({
    ...row,
    items: byOrderItems.get(row.id) || [],
    status_history: byOrderHistory.get(row.id) || [],
  }));
}

async function createOrder({ customerId = null, staffId = null, guestName = null, guestPhone = null,
  orderType, initialStatus, paymentMethod = null, pickupAt = null, notes = null, items }) {
  return transaction(async (client) => {
    const itemIds = items.map((item) => item.itemId);
    const menuResult = await client.query(
      `SELECT i.id, i.category_id, i.name, i.selling_price, i.is_available, i.deleted_at,
              c.is_active AS category_is_active
         FROM public.cafe_items i
         LEFT JOIN public.cafe_categories c ON c.id = i.category_id
        WHERE i.id = ANY($1::uuid[])
        FOR SHARE OF i`, [itemIds]);
    const menuById = new Map(menuResult.rows.map((item) => [item.id, item]));
    if (menuById.size !== itemIds.length) return { unavailable: true };
    for (const id of itemIds) {
      const menuItem = menuById.get(id);
      if (!menuItem || !menuItem.is_available || menuItem.deleted_at || !menuItem.category_is_active) return { unavailable: true };
    }

    const prices = items.map((line) => ({
      ...line,
      menuItem: menuById.get(line.itemId),
    }));
    // PostgreSQL numeric values are strings. Use exact decimal arithmetic so
    // the total preserves the column's declared precision without float math.
    const decimalParts = (value) => {
      const match = String(value).match(/^(\d+)(?:\.(\d+))?$/);
      if (!match) throw Object.assign(new Error('A menu item has an invalid selling price.'), { statusCode: 500 });
      return { whole: match[1], fraction: match[2] || '' };
    };
    const parsedPrices = prices.map((line) => ({ ...line, decimal: decimalParts(line.menuItem.selling_price) }));
    const scale = Math.max(0, ...parsedPrices.map((line) => line.decimal.fraction.length));
    const scaleFactor = 10n ** BigInt(scale);
    const totalUnits = parsedPrices.reduce((sum, line) => {
      const units = BigInt(line.decimal.whole) * scaleFactor
        + BigInt((line.decimal.fraction + '0'.repeat(scale)).slice(0, scale) || '0');
      return sum + units * BigInt(line.quantity);
    }, 0n);
    const whole = totalUnits / scaleFactor;
    const fraction = scale ? String(totalUnits % scaleFactor).padStart(scale, '0').replace(/0+$/, '') : '';
    const totalAmount = fraction ? `${whole}.${fraction}` : String(whole);
    const orderId = randomUUID();
    const orderResult = await client.query(
      `INSERT INTO public.cafe_orders
         (id, customer_id, staff_id, guest_name, guest_phone, total_amount, total_cost,
          order_type, status, payment_method, pickup_at, notes, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6::numeric, NULL, $7, $8, $9, $10, $11, NOW(), NOW())
       RETURNING id, order_number, customer_id, staff_id, guest_name, guest_phone,
                 total_amount, order_type, status, payment_method, pickup_at, notes, created_at, updated_at`,
      [orderId, customerId, staffId, guestName, guestPhone, totalAmount, orderType, initialStatus, paymentMethod, pickupAt, notes]);

    for (const line of prices) {
      await client.query(
        `INSERT INTO public.order_items
           (order_id, item_id, quantity, unit_price, unit_cost, item_name, category_id)
         VALUES ($1, $2, $3, $4, NULL, $5, $6)`,
        [orderId, line.itemId, line.quantity, line.menuItem.selling_price, line.menuItem.name, line.menuItem.category_id]);
    }
    await client.query(
      `INSERT INTO public.cafe_order_status_history (order_id, status, changed_by, note)
       VALUES ($1, $2, $3, $4)`, [orderId, initialStatus, customerId || staffId, null]);
    const order = {
      ...orderResult.rows[0],
      items: prices.map((line) => ({
        item_id: line.itemId,
        category_id: line.menuItem.category_id,
        name: line.menuItem.name,
        quantity: line.quantity,
        unit_price: line.menuItem.selling_price,
      })),
      status_history: [{ status: initialStatus, changed_by: customerId || staffId, note: null, created_at: orderResult.rows[0].created_at }],
    };
    return { order };
  });
}

async function listOrders({ customerId, status, orderType, from, to, statuses, limit = 100, offset = 0,
  oldestFirst = false, updatedFirst = false } = {}) {
  const values = [];
  const where = [];
  const bind = (value) => { values.push(value); return `$${values.length}`; };
  if (customerId) where.push(`o.customer_id = ${bind(customerId)}`);
  if (status) where.push(`o.status = ${bind(status)}`);
  if (orderType) where.push(`o.order_type = ${bind(orderType)}`);
  if (statuses) where.push(`o.status = ANY(${bind(statuses)}::text[])`);
  if (from) where.push(`o.created_at >= ${bind(from)}::timestamptz`);
  if (to) where.push(`o.created_at < ${bind(to)}::timestamptz`);
  const limitParam = bind(limit);
  const offsetParam = bind(offset);
  const orderBy = oldestFirst
    ? 'o.created_at ASC, o.order_number ASC'
    : `o.${updatedFirst ? 'updated_at' : 'created_at'} DESC, o.order_number DESC`;
  const result = await pool.query(
    `${ORDER_SELECT}${where.length ? ` WHERE ${where.join(' AND ')}` : ''}
      ORDER BY ${orderBy} LIMIT ${limitParam} OFFSET ${offsetParam}`,
    values);
  return attachLines(result.rows);
}

async function findOrder(id, { customerId } = {}) {
  const values = [id];
  const scope = customerId ? ' AND o.customer_id = $2' : '';
  if (customerId) values.push(customerId);
  const result = await pool.query(`${ORDER_SELECT} WHERE o.id = $1${scope}`, values);
  if (!result.rows.length) return null;
  return (await attachLines(result.rows))[0];
}

async function changeStatus({ orderId, status, actorId, note, transitions }) {
  return transaction(async (client) => {
    const current = await client.query(
      `SELECT id, status FROM public.cafe_orders WHERE id = $1 FOR UPDATE`, [orderId]);
    if (!current.rowCount) return { notFound: true };
    if (!transitions[current.rows[0].status]?.includes(status)) {
      return { invalidTransition: true, currentStatus: current.rows[0].status };
    }
    const updated = await client.query(
      `UPDATE public.cafe_orders SET status = $2, updated_at = NOW()
        WHERE id = $1
        RETURNING id, order_number, customer_id, staff_id, guest_name, guest_phone,
                  total_amount, order_type, status, payment_method, pickup_at, notes, created_at, updated_at`,
      [orderId, status]);
    await client.query(
      `INSERT INTO public.cafe_order_status_history (order_id, status, changed_by, note)
       VALUES ($1, $2, $3, $4)`, [orderId, status, actorId, note || null]);
    return { order: (await attachLines(updated.rows, client))[0], previousStatus: current.rows[0].status };
  });
}

module.exports = { transaction, createOrder, listOrders, findOrder, changeStatus };
