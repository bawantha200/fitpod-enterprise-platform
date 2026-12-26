'use strict';

const { randomUUID } = require('node:crypto');

const CONFIG_COLUMNS = `pod_id, configuration, configuration_version::text AS configuration_version,
  source_revision::text AS source_revision, updated_at`;

function unavailable(error) {
  return error?.code === '42P01' || error?.code === '42703';
}

async function getPodConfiguration(executor, podId) {
  const catalog = await executor.query("SELECT to_regclass('public.pod_booking_configurations') IS NOT NULL AS installed");
  if (catalog.rows[0]?.installed === false) return null;
  try {
    const result = await executor.query(
      `SELECT ${CONFIG_COLUMNS} FROM public.pod_booking_configurations WHERE pod_id = $1`, [podId]
    );
    return result.rows[0] || null;
  } catch (error) {
    // The additive migration is feature-gated by table availability so an
    // older isolated fixture continues to use the canonical global resolver.
    if (unavailable(error)) return null;
    throw error;
  }
}

async function getCommonBookingConfiguration(executor) {
  try {
    const result = await executor.query(
      `SELECT public.fitpod_build_pod_booking_configuration() AS configuration`
    );
    return result.rows[0]?.configuration || null;
  } catch (error) {
    if (unavailable(error) || error?.code === '42883') return null;
    throw error;
  }
}

async function savePodConfiguration(executor, podId, configuration, expectedVersion, actor) {
  const result = await executor.query(
    `UPDATE public.pod_booking_configurations
        SET configuration = $1::jsonb, configuration_version = configuration_version + 1,
            updated_at = clock_timestamp()
      WHERE pod_id = $2 AND configuration_version = $3::bigint
      RETURNING ${CONFIG_COLUMNS}`,
    [configuration, podId, expectedVersion]
  );
  if (!result.rowCount) {
    const error = new Error('Pod booking configuration changed. Refresh and try again.');
    error.statusCode = 409;
    error.code = 'STALE_POD_CONFIGURATION';
    throw error;
  }
  return result.rows[0];
}

function createPodConfigurationChangeId() {
  return randomUUID();
}

module.exports = { createPodConfigurationChangeId, getPodConfiguration, getCommonBookingConfiguration, savePodConfiguration };
