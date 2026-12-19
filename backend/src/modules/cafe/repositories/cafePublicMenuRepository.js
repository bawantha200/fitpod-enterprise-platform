const categoryColumns = `id, name, description, is_active, sort_order, created_at, updated_at`;

async function listPublicMenu(executor) {
  const [categories, items] = await Promise.all([
    executor.query(
      `SELECT ${categoryColumns}
         FROM cafe_categories
        WHERE is_active = TRUE
        ORDER BY sort_order ASC, LOWER(name) ASC`
    ),
    executor.query(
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
}

module.exports = { listPublicMenu, categoryColumns };
