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
        `WITH updated_category AS (
           UPDATE public.chatbot_knowledge_categories
              SET display_name = $1, is_active = $2, row_version = row_version + 1,
                  updated_by = $3, updated_at = now()
            WHERE id = $4 AND row_version = $5
            RETURNING id, category_key, display_name, is_active, row_version, created_at, updated_at
         ), revoked_external_ai AS (
           UPDATE public.chatbot_knowledge_entries e
              SET external_ai_approved_version = NULL, external_ai_approved_by = NULL,
                  external_ai_approved_at = NULL, row_version = e.row_version + 1,
                  updated_by = $3, updated_at = now()
             FROM updated_category c
            WHERE c.id = e.published_category_id AND c.is_active = false
              AND e.external_ai_approved_version IS NOT NULL
            RETURNING e.id
         )
         SELECT * FROM updated_category`,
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
