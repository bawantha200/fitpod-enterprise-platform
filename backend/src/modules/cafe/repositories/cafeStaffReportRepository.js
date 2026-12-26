const pool = require('../../../shared/db/db');

const PERIOD_SQL = `
  SELECT COUNT(*)::integer AS orders_placed,
         COUNT(*) FILTER (WHERE o.status = 'COMPLETED')::integer AS completed_orders,
         COUNT(*) FILTER (WHERE o.status = 'PENDING')::integer AS pending_orders,
         COUNT(*) FILTER (WHERE o.status IN ('ACCEPTED', 'PREPARING', 'READY'))::integer AS in_progress_orders,
         COUNT(*) FILTER (WHERE o.status = 'REJECTED')::integer AS rejected_orders,
         COUNT(*) FILTER (WHERE o.status = 'CANCELLED')::integer AS cancelled_orders,
         COALESCE(SUM(o.total_amount) FILTER (WHERE o.status = 'COMPLETED'), 0)::numeric AS completed_sales,
         COALESCE(ROUND(
           SUM(o.total_amount) FILTER (WHERE o.status = 'COMPLETED')
           / NULLIF(COUNT(*) FILTER (WHERE o.status = 'COMPLETED'), 0), 2
         ), 0)::numeric AS average_completed_order_value
    FROM public.cafe_orders o
   WHERE o.created_at >= ($1::date::timestamp AT TIME ZONE $3::text)
     AND o.created_at < (($2::date + 1)::timestamp AT TIME ZONE $3::text)
     AND ($4::text IS NULL OR o.order_type = $4::text)`;

const TOP_ITEMS_SQL = `
  SELECT COALESCE(oi.item_name, i.name, 'Unavailable item') AS item_name,
         COALESCE(c.name, 'Other') AS category_name,
         SUM(oi.quantity)::integer AS quantity,
         SUM(oi.unit_price * oi.quantity)::numeric AS line_value_before_order_discounts
    FROM public.cafe_orders o
    JOIN public.order_items oi ON oi.order_id = o.id
    LEFT JOIN public.cafe_items i ON i.id = oi.item_id
    LEFT JOIN public.cafe_categories c ON c.id = COALESCE(oi.category_id, i.category_id)
   WHERE o.created_at >= ($1::date::timestamp AT TIME ZONE $3::text)
     AND o.created_at < (($2::date + 1)::timestamp AT TIME ZONE $3::text)
     AND ($4::text IS NULL OR o.order_type = $4::text)
     AND o.status = 'COMPLETED'
   GROUP BY COALESCE(oi.item_name, i.name, 'Unavailable item'), COALESCE(c.name, 'Other')
   ORDER BY SUM(oi.quantity) DESC, SUM(oi.unit_price * oi.quantity) DESC, item_name
   LIMIT 10`;

function createCafeStaffReportRepository(queryable = pool) {
  return {
    async getReport({ from, to, timeZone, orderType = null }) {
      const values = [from, to, timeZone, orderType];
      const client = typeof queryable.connect === 'function' ? await queryable.connect() : queryable;
      const transactional = client !== queryable;
      try {
        if (transactional) {
          await client.query('BEGIN READ ONLY');
          await client.query("SET LOCAL statement_timeout = '10s'");
        }
        const summary = await client.query(PERIOD_SQL, values);
        const topItems = await client.query(TOP_ITEMS_SQL, values);
        if (transactional) await client.query('COMMIT');
        return { summary: summary.rows[0], topItems: topItems.rows };
      } catch (error) {
        if (transactional) await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        if (transactional) client.release();
      }
    },
  };
}

module.exports = { createCafeStaffReportRepository, PERIOD_SQL, TOP_ITEMS_SQL };
