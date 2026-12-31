const express = require('express');
const { requireAdminSession, requireAdminPermission } = require('../middleware/requireAdminAuth');
const { apiResponse } = require('../../../shared/http/apiResponse');

// Fixed projections keep prices, payment state, account fields and device credentials out.
const reads = [
  ['/pods', 'pods.monitor', 'SELECT id, status FROM public.pods WHERE deleted_at IS NULL ORDER BY id LIMIT 200'],
  ['/bookings', 'bookings.monitor', `SELECT pod_id, status, start_time, end_time FROM public.bookings
    WHERE deleted_at IS NULL AND end_time >= statement_timestamp() ORDER BY start_time LIMIT 100`],
  ['/orders', 'cafe_orders.monitor', `SELECT status, count(*)::int AS count FROM public.cafe_orders
    WHERE created_at >= statement_timestamp() - interval '24 hours' GROUP BY status ORDER BY status`],
  ['/booking-configuration', 'booking_config.monitor', `SELECT timezone, availability_interval_minutes,
    changeover_duration_minutes FROM public.booking_settings WHERE id = 1`],
  ['/inventory', 'inventory.monitor', `SELECT id, current_quantity, minimum_quantity FROM public.raw_materials
    WHERE is_active ORDER BY id LIMIT 200`],
  ['/events', 'system.events', `SELECT revocation_reason AS event, count(*)::int AS count
    FROM public.staff_sessions WHERE revoked_at >= statement_timestamp() - interval '24 hours'
    GROUP BY revocation_reason ORDER BY revocation_reason`],
  ['/settings', 'system.settings', `SELECT enabled AS chatbot_enabled,
    support_contact <> '{}'::jsonb AS support_configured FROM public.chatbot_settings WHERE singleton_id=1`],
  ['/integrations', 'system.integrations', `SELECT
    to_regclass('public.cafe_orders') IS NOT NULL AS cafe_schema,
    to_regclass('public.raw_materials') IS NOT NULL AS inventory_schema,
    to_regclass('public.chatbot_settings') IS NOT NULL AS chatbot_schema`],
  ['/health', 'system.health', 'SELECT true AS database, true AS api'],
];

function createAdminMonitoringRouter(pool) {
  const router = express.Router();
  router.use(requireAdminSession);
  for (const [path, permission, sql] of reads) {
    router.get(path, requireAdminPermission('admin.' + permission), async (_req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        const { rows } = await pool.query({ text: sql, query_timeout: 1500 });
        return res.json(apiResponse(true, 'Monitoring data retrieved', rows));
      } catch {
        return res.status(503).json(apiResponse(false, 'Monitoring unavailable', null));
      }
    });
  }
  return router;
}

module.exports = { createAdminMonitoringRouter };
