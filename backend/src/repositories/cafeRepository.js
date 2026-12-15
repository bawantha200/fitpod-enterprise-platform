const pool = require("../config/db");

const categoryColumns = `id, name, description, is_active, sort_order, created_at, updated_at`;
const itemColumns = `id, category_id, category, name, description, selling_price, image_url, is_available, deleted_at, created_at, updated_at`;

const transaction = async (work) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
};

const listPublicMenu = async () => {
  const [categories, items] = await Promise.all([
    pool.query(
      `SELECT ${categoryColumns}
         FROM cafe_categories
        WHERE is_active = TRUE
        ORDER BY sort_order ASC, LOWER(name) ASC`
    ),
    pool.query(
      `SELECT i.id, i.category_id, i.name, i.description, i.selling_price,
              i.image_url, i.is_available, i.created_at, i.updated_at,
              c.name AS category_name, c.description AS category_description,
              c.sort_order AS category_sort_order
         FROM cafe_items i
         JOIN cafe_categories c ON c.id = i.category_id
        WHERE i.is_available = TRUE
          AND i.deleted_at IS NULL
          AND c.is_active = TRUE
        ORDER BY c.sort_order ASC, LOWER(c.name) ASC, LOWER(i.name) ASC`
    ),
  ]);
  return { categories: categories.rows, items: items.rows };
};

const listCategories = async ({ activeOnly = false } = {}) => {
  const result = await pool.query(
    `SELECT ${categoryColumns}
       FROM cafe_categories
      ${activeOnly ? "WHERE is_active = TRUE" : ""}
      ORDER BY sort_order ASC, LOWER(name) ASC`
  );
  return result.rows;
};

const createCategory = async ({ name, description, isActive, sortOrder }) => transaction(async (client) => {
  // Serialize category writes so case-insensitive duplicate checks remain reliable
  // even if the database does not have a matching unique index.
  await client.query("LOCK TABLE cafe_categories IN SHARE ROW EXCLUSIVE MODE");
  const duplicate = await client.query(
    `SELECT id FROM cafe_categories WHERE LOWER(BTRIM(name)) = LOWER(BTRIM($1)) LIMIT 1`,
    [name]
  );
  if (duplicate.rowCount) return { duplicate: true };
  const result = await client.query(
    `INSERT INTO cafe_categories (name, description, is_active, sort_order)
     VALUES ($1, $2, $3, $4)
     RETURNING ${categoryColumns}`,
    [name, description, isActive, sortOrder]
  );
  return { category: result.rows[0] };
});

const updateCategory = async (id, values) => transaction(async (client) => {
  await client.query("LOCK TABLE cafe_categories IN SHARE ROW EXCLUSIVE MODE");
  const current = await client.query(`SELECT ${categoryColumns} FROM cafe_categories WHERE id = $1`, [id]);
  if (!current.rowCount) return { notFound: true };
  const nextName = values.name ?? current.rows[0].name;
  if (values.name !== undefined) {
    const duplicate = await client.query(
      `SELECT id FROM cafe_categories WHERE LOWER(BTRIM(name)) = LOWER(BTRIM($1)) AND id <> $2 LIMIT 1`,
      [nextName, id]
    );
    if (duplicate.rowCount) return { duplicate: true };
  }
  const result = await client.query(
    `UPDATE cafe_categories
        SET name = $2, description = $3, is_active = $4, sort_order = $5, updated_at = NOW()
      WHERE id = $1
      RETURNING ${categoryColumns}`,
    [id, nextName, values.description, values.isActive, values.sortOrder]
  );
  return { category: result.rows[0] };
});

const deleteCategory = async (id) => transaction(async (client) => {
  // Stop new item references during the reference check and delete. Existing
  // references are preserved by rejecting the delete below.
  await client.query("LOCK TABLE cafe_items IN SHARE ROW EXCLUSIVE MODE");
  const existing = await client.query(`SELECT id FROM cafe_categories WHERE id = $1 FOR UPDATE`, [id]);
  if (!existing.rowCount) return { notFound: true };
  const references = await client.query(
    `SELECT 1 FROM cafe_items WHERE category_id = $1 LIMIT 1`,
    [id]
  );
  if (references.rowCount) return { referenced: true };
  await client.query(`DELETE FROM cafe_categories WHERE id = $1`, [id]);
  return { deleted: true };
});

const listItems = async () => {
  const result = await pool.query(
    `SELECT i.id, i.category_id, i.category, i.name, i.description,
            i.selling_price, i.image_url, i.is_available, i.deleted_at,
            i.created_at, i.updated_at, c.name AS category_name,
            c.description AS category_description, c.sort_order AS category_sort_order,
            c.is_active AS category_is_active
       FROM cafe_items i
       LEFT JOIN cafe_categories c ON c.id = i.category_id
      WHERE i.deleted_at IS NULL
      ORDER BY LOWER(i.name) ASC`
  );
  return result.rows;
};

const findItemById = async (id) => {
  const result = await pool.query(
    `SELECT i.id, i.category_id, i.category, i.name, i.description,
            i.selling_price, i.image_url, i.is_available, i.deleted_at,
            i.created_at, i.updated_at, c.name AS category_name,
            c.description AS category_description, c.sort_order AS category_sort_order,
            c.is_active AS category_is_active
       FROM cafe_items i
       LEFT JOIN cafe_categories c ON c.id = i.category_id
      WHERE i.id = $1 AND i.deleted_at IS NULL`,
    [id]
  );
  return result.rows[0] || null;
};

const findCategoryById = async (id, { activeOnly = false } = {}) => {
  const result = await pool.query(
    `SELECT ${categoryColumns} FROM cafe_categories WHERE id = $1 ${activeOnly ? "AND is_active = TRUE" : ""}`,
    [id]
  );
  return result.rows[0] || null;
};

const createItem = async ({ category, categoryId, name, description, sellingPrice, imageUrl, isAvailable }) => {
  const result = await pool.query(
    `INSERT INTO cafe_items
       (category_id, category, name, description, selling_price, image_url, is_available)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING ${itemColumns}`,
    [categoryId, category, name, description, sellingPrice, imageUrl, isAvailable]
  );
  return result.rows[0];
};

const updateItem = async (id, { category, categoryId, name, description, sellingPrice, imageUrl, isAvailable }) => {
  const result = await pool.query(
    `UPDATE cafe_items
        SET category_id = $2, category = $3, name = $4, description = $5,
            selling_price = $6, image_url = $7, is_available = $8, updated_at = NOW()
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING ${itemColumns}`,
    [id, categoryId, category, name, description, sellingPrice, imageUrl, isAvailable]
  );
  return result.rows[0] || null;
};

const updateAvailability = async (id, isAvailable) => {
  const result = await pool.query(
    `UPDATE cafe_items SET is_available = $2, updated_at = NOW()
      WHERE id = $1 AND deleted_at IS NULL RETURNING ${itemColumns}`,
    [id, isAvailable]
  );
  return result.rows[0] || null;
};

const softDeleteItem = async (id) => {
  const result = await pool.query(
    `UPDATE cafe_items SET deleted_at = NOW(), updated_at = NOW(), is_available = FALSE
      WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
    [id]
  );
  return result.rows[0] || null;
};

module.exports = {
  listPublicMenu,
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  listItems,
  findItemById,
  findCategoryById,
  createItem,
  updateItem,
  updateAvailability,
  softDeleteItem,
};
