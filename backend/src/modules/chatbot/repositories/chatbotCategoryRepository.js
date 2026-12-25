'use strict';

const createChatbotCategoryRepository = ({ db }) => {
  if (!db || typeof db.query !== 'function') throw new TypeError('A PostgreSQL query executor is required.');
  return Object.freeze({
    async list() {
      const result = await db.query(
        `SELECT id, category_key, display_name, is_active, row_version, created_at, updated_at
           FROM public.chatbot_knowledge_categories
          ORDER BY lower(display_name), id`
      );
      return result.rows;
    },
    async create({ categoryKey, displayName, actorId }) {
      const result = await db.query(
        `INSERT INTO public.chatbot_knowledge_categories (category_key, display_name, created_by, updated_by)
         VALUES ($1, $2, $3, $3)
         RETURNING id, category_key, display_name, is_active, row_version, created_at, updated_at`,
        [categoryKey, displayName, actorId]
      );
      return result.rows[0];
    },
    async update({ id, expectedVersion, displayName, isActive, actorId }) {
      const result = await db.query(
        `UPDATE public.chatbot_knowledge_categories
            SET display_name = $1, is_active = $2, row_version = row_version + 1,
                updated_by = $3, updated_at = now()
          WHERE id = $4 AND row_version = $5
          RETURNING id, category_key, display_name, is_active, row_version, created_at, updated_at`,
        [displayName, isActive, actorId, id, expectedVersion]
      );
      return result.rows[0] || null;
    },
    async getById(id) {
      const result = await db.query(
        `SELECT id, category_key, display_name, is_active, row_version, created_at, updated_at
           FROM public.chatbot_knowledge_categories WHERE id = $1`, [id]
      );
      return result.rows[0] || null;
    },
  });
};

module.exports = { createChatbotCategoryRepository };
