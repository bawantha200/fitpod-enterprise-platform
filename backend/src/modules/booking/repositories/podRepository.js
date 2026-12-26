const pool = require('../../../shared/db/db');

const editableColumns = {
  name: 'name',
  location: 'location',
  description: 'description',
  capacity: 'capacity',
  equipment: 'equipment',
  image_url: 'image_url',
  hourly_rate: 'hourly_rate',
};

const createPodRepository = (executor = pool) => ({
  async getAllPods() {
    const result = await executor.query(
      `SELECT id, name, location, description, capacity, equipment,
              image_url, hourly_rate, status
         FROM pods
        WHERE deleted_at IS NULL
        ORDER BY created_at ASC`
    );
    return result.rows;
  },

  async getAdminPods() {
    const result = await executor.query(
      `SELECT id, name, location, description, capacity, equipment,
              image_url, hourly_rate, status, created_at, updated_at
         FROM pods
        WHERE deleted_at IS NULL
        ORDER BY created_at ASC`
    );
    return result.rows;
  },

  async getPodById(id) {
    const result = await executor.query(
      `SELECT id, name, location, description, capacity, equipment,
              image_url, hourly_rate, status, created_at, updated_at
         FROM pods
        WHERE id = $1 AND deleted_at IS NULL
        LIMIT 1`,
      [id]
    );
    return result.rows[0] || null;
  },

  async createPod(fields) {
    const columns = Object.keys(fields);
    const values = columns.map((column) => column === 'equipment' ? JSON.stringify(fields[column]) : fields[column]);
    const names = columns.map((column) => editableColumns[column]);
    const placeholders = values.map((_, index) => `$${index + 1}`);
    const result = await executor.query(
      `INSERT INTO pods (${names.join(', ')})
       VALUES (${placeholders.join(', ')})
       RETURNING id, name, location, description, capacity, equipment,
                 image_url, hourly_rate, status, created_at, updated_at`,
      values
    );
    return result.rows[0];
  },

  async updatePod(id, fields) {
    const columns = Object.keys(fields);
    const values = columns.map((column) => column === 'equipment' ? JSON.stringify(fields[column]) : fields[column]);
    const assignments = columns.map(
      (column, index) => `${editableColumns[column]} = $${index + 1}`
    );
    values.push(id);
    const result = await executor.query(
      `UPDATE pods
          SET ${assignments.join(', ')}, updated_at = NOW()
        WHERE id = $${values.length} AND deleted_at IS NULL
        RETURNING id, name, location, description, capacity, equipment,
                  image_url, hourly_rate, status, created_at, updated_at`,
      values
    );
    return result.rows[0] || null;
  },

  async getPodMutationEvidence(id) {
    const result = await executor.query(
      `SELECT
         EXISTS (
           SELECT 1 FROM bookings b
            WHERE b.pod_id = $1
              AND b.deleted_at IS NULL
              AND ((b.status = 'CONFIRMED' AND b.payment_status = 'COMPLETED' AND b.end_time > clock_timestamp())
                OR (b.status = 'PENDING' AND b.hold_expires_at > clock_timestamp()))
         ) AS has_active_bookings,
         COALESCE((SELECT json_agg(json_build_object(
           'start_time', b.start_time,
           'end_time', b.end_time,
           'occupied_until', b.occupied_until
         ) ORDER BY b.start_time)
           FROM bookings b
          WHERE b.pod_id = $1
            AND b.deleted_at IS NULL
            AND ((b.status = 'CONFIRMED' AND b.payment_status = 'COMPLETED' AND b.end_time > clock_timestamp())
              OR (b.status = 'PENDING' AND b.hold_expires_at > clock_timestamp()))), '[]'::json) AS active_booking_intervals,
         EXISTS (
           SELECT 1 FROM bookings b
           JOIN booking_passcodes bp ON bp.booking_id = b.id
            WHERE b.pod_id = $1 AND b.deleted_at IS NULL AND bp.created_at IS NOT NULL AND bp.status <> 'REVOKED'
         ) AS has_issued_booking_snapshots,
         EXISTS (SELECT 1 FROM booking_pricing_rules WHERE is_active = TRUE) AS has_active_pricing_rules
      FROM pods WHERE id = $1 AND deleted_at IS NULL`,
      [id]
    );
    return result.rows[0] || null;
  },

  async setOperationalMaintenance(id, maintenance) {
    const evidence = await this.getPodMutationEvidence(id);
    if (!evidence) return null;
    if (maintenance && evidence.has_active_bookings) {
      const error = new Error('A pod with an active booking cannot enter maintenance.');
      error.statusCode = 409;
      throw error;
    }
    const result = await executor.query(
      `UPDATE pods SET status = $1, updated_at = NOW()
        WHERE id = $2 AND deleted_at IS NULL AND status IN ('AVAILABLE','MAINTENANCE')
        RETURNING id, name, location, description, capacity, equipment, image_url, hourly_rate, status, created_at, updated_at`,
      [maintenance ? 'MAINTENANCE' : 'AVAILABLE', id]
    );
    return result.rows[0] || null;
  },
});

module.exports = { ...createPodRepository(), createPodRepository };
