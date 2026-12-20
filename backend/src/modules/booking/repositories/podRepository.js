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
});

module.exports = { ...createPodRepository(), createPodRepository };
