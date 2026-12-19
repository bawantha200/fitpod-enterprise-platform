const pool = require("../../../shared/db/db");

const getActiveBanner = async () => {
  const result = await pool.query(
    `SELECT id, image_url, title, subtitle, updated_at
     FROM home_banner_settings
     WHERE id = 1`
  );

  return result.rows[0] || null;
};

module.exports = {
  getActiveBanner,
};