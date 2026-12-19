const fields = `i.id, i.name, i.category_id AS "categoryId", c.name AS "categoryName",
  i.selling_price::float AS "sellingPrice", i.image_url AS "imageUrl",
  i.is_available AS "isAvailable", i.updated_at::text AS version,
  (i.is_available AND c.is_active) AS "publiclyListed"`;

function createStaffMenuRepository(db) {
  return {
    async items() {
      const { rows } = await db.query(`SELECT ${fields}
        FROM public.cafe_items i JOIN public.cafe_categories c ON c.id = i.category_id
        WHERE i.deleted_at IS NULL AND c.is_active ORDER BY lower(i.name), i.id`);
      return rows;
    },
    async categories() {
      const { rows } = await db.query(`SELECT id, name FROM public.cafe_categories
        WHERE is_active ORDER BY sort_order, lower(name), id`);
      return rows;
    },
    async setAvailability({ itemId, isAvailable, version, actor, shared }) {
      const { rows: [item] } = await db.query(`SELECT ${fields}
        FROM public.cafe_items i JOIN public.cafe_categories c ON c.id = i.category_id
        WHERE i.id = $1 AND i.deleted_at IS NULL AND c.is_active FOR UPDATE OF i ${shared ? '' : 'FOR SHARE OF c'}`, [itemId]);
      if (!item) return { status: 404 };
      if (item.version !== version) return { status: 409 };
      if (item.isAvailable === isAvailable) return { status: 200, data: item };
      const { rows: [changed] } = await db.query(`UPDATE public.cafe_items
        SET is_available = $2, updated_at = greatest(clock_timestamp(), updated_at + interval '1 microsecond')
        WHERE id = $1 RETURNING updated_at::text AS version`, [itemId, isAvailable]);
      await db.query(`INSERT INTO public.staff_menu_availability_audit
        (actor_user_id, item_id, previous_available, new_available) VALUES ($1,$2,$3,$4)`,
      [actor, itemId, item.isAvailable, isAvailable]);
      return { status: 200, data: { ...item, ...changed, isAvailable, publiclyListed: isAvailable } };
    },
  };
}

module.exports = { createStaffMenuRepository };
