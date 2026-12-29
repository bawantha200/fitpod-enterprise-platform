const pool = require('./cafePool');

// All report queries share this filtered, item-level relation. Numeric SQL
// values stay numeric until the response boundary; cost columns are not read.
const REPORT_CTES = `
  WITH report_lines AS (
    SELECT o.id, o.order_number, o.created_at,
           date_trunc($5::text, o.created_at AT TIME ZONE $6::text) AS local_bucket,
           EXTRACT(HOUR FROM o.created_at AT TIME ZONE $6::text)::integer AS local_hour,
           CASE o.order_type WHEN 'PRE_ORDER' THEN 'mobile' WHEN 'WALK_IN' THEN 'walk_in' END AS order_type,
           CASE WHEN o.order_type='PRE_ORDER' AND f.payment_status IS DISTINCT FROM 'PAID'
                 AND o.status NOT IN ('REJECTED','CANCELLED') THEN 'unsettled'
                ELSE lower(o.status) END AS status,
           COALESCE(o.guest_name, u.name, 'Customer') AS customer_name,
           COALESCE(oi.item_name, i.name, 'Unavailable item') AS item_name,
           COALESCE(oi.category_id, i.category_id) AS category_id,
           COALESCE(c.name, 'Other') AS category_name,
           oi.quantity::integer AS quantity,
           CASE WHEN f.discount_amount>0 THEN
             oi.unit_price*o.total_amount/f.order_subtotal_amount ELSE oi.unit_price END AS unit_price
      FROM public.cafe_orders o
      JOIN public.cafe_order_finance f ON f.order_id=o.id
      JOIN public.order_items oi ON oi.order_id = o.id
      LEFT JOIN public.cafe_items i ON i.id = oi.item_id
      LEFT JOIN public.cafe_categories c ON c.id = COALESCE(oi.category_id, i.category_id)
      LEFT JOIN public.customer_profiles cp ON cp.id = o.customer_id
      LEFT JOIN public.users u ON u.id = cp.user_id
     WHERE (o.order_type='WALK_IN' OR NOT f.legacy)
       AND o.created_at >= $1::timestamptz
       AND o.created_at < $2::timestamptz
       AND ($3::uuid IS NULL OR COALESCE(oi.category_id, i.category_id) = $3::uuid)
       AND ($4::text IS NULL OR o.order_type = $4::text)
  ), report_orders AS (
    SELECT id, order_number, created_at, local_bucket, local_hour, order_type, status, customer_name,
           round(SUM(quantity * unit_price),2) AS amount,
           SUM(quantity)::integer AS quantity,
           STRING_AGG(quantity::text || ' x ' || item_name, ', ' ORDER BY item_name) AS items_text
      FROM report_lines
     GROUP BY id, order_number, created_at, local_bucket, local_hour, order_type, status, customer_name
  )`;

const SUMMARY_SQL = `${REPORT_CTES}
  SELECT COUNT(*)::integer AS orders_placed,
         COUNT(*) FILTER (WHERE status = 'completed')::integer AS completed_orders,
         COUNT(*) FILTER (WHERE status = 'pending')::integer AS pending_orders,
         COUNT(*) FILTER (WHERE status IN ('pending', 'accepted', 'preparing', 'ready'))::integer AS in_progress_orders,
         COUNT(*) FILTER (WHERE status = 'rejected')::integer AS rejected_orders,
         COUNT(*) FILTER (WHERE status = 'cancelled')::integer AS cancelled_orders,
         COALESCE(SUM(amount) FILTER (WHERE status = 'completed'), 0)::numeric AS sales,
         COALESCE(SUM(amount) FILTER (WHERE status IN ('pending', 'accepted', 'preparing', 'ready')), 0)::numeric AS pending_sales,
         COALESCE(SUM(quantity) FILTER (WHERE status = 'completed'), 0)::integer AS items_sold,
         COALESCE(ROUND(
           SUM(amount) FILTER (WHERE status = 'completed')
           / NULLIF(COUNT(*) FILTER (WHERE status = 'completed'), 0)
         ), 0)::numeric AS average_order_value
    FROM report_orders`;

const TREND_SQL = `${REPORT_CTES}
  SELECT TO_CHAR(local_bucket, 'YYYY-MM-DD HH24:MI:SS') AS bucket_start,
         COALESCE(SUM(amount) FILTER (WHERE status = 'completed'), 0)::numeric AS sales,
         COUNT(*)::integer AS orders
    FROM report_orders
   GROUP BY local_bucket
   ORDER BY local_bucket`;

const HOUR_SQL = `${REPORT_CTES}
  SELECT local_hour AS hour,
         COUNT(*)::integer AS orders
    FROM report_orders
   GROUP BY local_hour
   ORDER BY hour`;

const CATEGORY_SQL = `${REPORT_CTES}
  SELECT category_name AS name,
         SUM(unit_price * quantity) FILTER (WHERE status = 'completed')::numeric AS sales,
         SUM(quantity) FILTER (WHERE status = 'completed')::integer AS quantity
    FROM report_lines
   WHERE status = 'completed'
   GROUP BY category_name
   ORDER BY sales DESC, name`;

const TOP_ITEMS_SQL = `${REPORT_CTES}
  SELECT item_name AS name,
         SUM(quantity)::integer AS quantity,
         SUM(unit_price * quantity)::numeric AS sales
    FROM report_lines
   WHERE status = 'completed'
   GROUP BY item_name
   ORDER BY quantity DESC, sales DESC, name
   LIMIT 8`;

const SOURCE_SQL = `${REPORT_CTES}
  SELECT order_type AS key,
         COUNT(*)::integer AS orders,
         COALESCE(SUM(amount) FILTER (WHERE status = 'completed'), 0)::numeric AS sales
    FROM report_orders
   GROUP BY order_type`;

const ORDER_ROWS_SQL = `${REPORT_CTES}
  SELECT order_number, created_at AS placed_at, customer_name,
         CASE order_type WHEN 'mobile' THEN 'Online pre-order' ELSE 'Walk-in' END AS source_label,
         CASE status WHEN 'pending' THEN 'New' WHEN 'accepted' THEN 'Accepted'
           WHEN 'preparing' THEN 'Preparing' WHEN 'ready' THEN 'Ready'
           WHEN 'completed' THEN 'Completed' WHEN 'rejected' THEN 'Rejected'
           WHEN 'cancelled' THEN 'Cancelled' WHEN 'unsettled' THEN 'Unsettled' ELSE status END AS status_label,
         f.payment_status, f.payment_reference, f.refunded_at,
         (SELECT payment_method FROM public.cafe_orders WHERE id=report_orders.id) AS payment_method,
         items_text, amount
    FROM report_orders JOIN public.cafe_order_finance f ON f.order_id=report_orders.id
   ORDER BY created_at DESC, order_number DESC`;

async function getReport({ from, to, categoryId = null, orderType = null, granularity, timeZone }) {
  const databaseOrderType = orderType === 'mobile' ? 'PRE_ORDER'
    : orderType === 'walk_in' ? 'WALK_IN' : null;
  const values = [from, to, categoryId, databaseOrderType, granularity, timeZone];
  const queryReport = (sql) => pool.query(sql, values);
  const [summary, trend, hours, categories, topItems, sources, orders] = await Promise.all([
    queryReport(SUMMARY_SQL), queryReport(TREND_SQL), queryReport(HOUR_SQL),
    queryReport(CATEGORY_SQL), queryReport(TOP_ITEMS_SQL), queryReport(SOURCE_SQL), queryReport(ORDER_ROWS_SQL),
  ]);
  return {
    summary: summary.rows[0], trend: trend.rows, hours: hours.rows,
    categories: categories.rows, topItems: topItems.rows, sources: sources.rows, orders: orders.rows,
  };
}

async function getCategoryName(categoryId) {
  if (!categoryId) return null;
  const result = await pool.query('SELECT name FROM public.cafe_categories WHERE id = $1', [categoryId]);
  return result.rows[0]?.name ?? null;
}

module.exports = {
  getReport,
  getCategoryName,
  REPORT_CTES,
  SUMMARY_SQL,
  TREND_SQL,
  HOUR_SQL,
  CATEGORY_SQL,
  TOP_ITEMS_SQL,
  SOURCE_SQL,
  ORDER_ROWS_SQL,
};
