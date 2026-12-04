const pool = require('../config/db');

// Get all pods that are not deleted
const getAllPods = async () => {
  const result = await pool.query(
    `SELECT
       id,
       name,
       location,
       description,
       capacity,
       equipment,
       image_url,
       hourly_rate,
       status
     FROM pods
     WHERE deleted_at IS NULL
     ORDER BY created_at ASC`
  );

  return result.rows;
};

module.exports = {
  getAllPods,
};
