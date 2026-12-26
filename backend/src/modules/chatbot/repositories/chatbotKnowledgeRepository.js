'use strict';

const createChatbotKnowledgeRepository = ({ db }) => {
  if (!db || typeof db.query !== 'function') throw new TypeError('A PostgreSQL query executor is required.');
  const publishedFilter = `e.published_version IS NOT NULL AND e.published_is_active = true
    AND e.published_approved_by IS NOT NULL AND e.published_approved_at IS NOT NULL
    AND (e.published_expires_at IS NULL OR e.published_expires_at > now())
    AND c.is_active = true`;
  const searchVector = `to_tsvector('english'::regconfig, e.published_search_text)`;
  const rowColumns = `e.id, e.published_question AS question, e.published_answer AS answer,
    e.published_keywords AS keywords, e.published_aliases AS aliases, e.published_access_level AS access_level,
    e.published_source_module AS source_module, e.published_source_reference AS source_reference,
    e.published_version AS version, e.published_expires_at AS expires_at, c.category_key`;

  return Object.freeze({
    async list({ search = '', categoryId = null, accessLevel = null, publicationStatus = null, limit = 50, offset = 0 } = {}) {
      const result = await db.query(
        `SELECT e.id, e.draft_category_id, e.published_category_id,
                e.draft_question, e.draft_answer, e.draft_keywords, e.draft_aliases,
                e.draft_access_level, e.draft_source_module, e.draft_source_reference,
                e.draft_expires_at, e.draft_is_active, e.draft_version,
                e.approved_draft_version, e.approved_by, e.approved_at,
                e.published_question, e.published_answer, e.published_access_level,
                e.published_version, e.published_is_active, e.published_expires_at,
                e.published_approved_by, e.published_approved_at, e.published_at,
                e.row_version, e.created_at, e.updated_at,
                dc.display_name AS draft_category_name, pc.display_name AS published_category_name
           FROM public.chatbot_knowledge_entries e
           JOIN public.chatbot_knowledge_categories dc ON dc.id = e.draft_category_id
           LEFT JOIN public.chatbot_knowledge_categories pc ON pc.id = e.published_category_id
          WHERE ($1 = '' OR e.draft_question ILIKE '%' || $1 || '%' OR e.draft_answer ILIKE '%' || $1 || '%'
                 OR array_to_string(e.draft_keywords || e.draft_aliases, ' ') ILIKE '%' || $1 || '%')
            AND ($2::uuid IS NULL OR e.draft_category_id = $2 OR e.published_category_id = $2)
            AND ($3::text IS NULL OR e.draft_access_level = $3 OR e.published_access_level = $3)
            AND ($4::text IS NULL
                 OR ($4 = 'draft' AND e.published_version IS NULL)
                 OR ($4 = 'approved' AND e.approved_draft_version = e.draft_version)
                 OR ($4 = 'published' AND e.published_version IS NOT NULL)
                 OR ($4 = 'active' AND e.published_version IS NOT NULL AND e.published_is_active = true)
                 OR ($4 = 'inactive' AND e.published_version IS NOT NULL AND e.published_is_active = false))
          ORDER BY e.updated_at DESC, e.id
          LIMIT $5 OFFSET $6`, [search, categoryId, accessLevel, publicationStatus, limit, offset]
      );
      return result.rows;
    },
    async getById(id) {
      const result = await db.query(
        `SELECT e.*, dc.display_name AS draft_category_name, pc.display_name AS published_category_name
           FROM public.chatbot_knowledge_entries e
           JOIN public.chatbot_knowledge_categories dc ON dc.id = e.draft_category_id
           LEFT JOIN public.chatbot_knowledge_categories pc ON pc.id = e.published_category_id
          WHERE e.id = $1`, [id]
      );
      return result.rows[0] || null;
    },
    async createDraft(input) {
      const result = await db.query(
        `INSERT INTO public.chatbot_knowledge_entries
          (draft_category_id, draft_question, draft_answer, draft_keywords, draft_aliases,
           draft_access_level, draft_source_module, draft_source_reference, draft_expires_at, draft_is_active,
           created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)
         RETURNING id, draft_category_id, draft_version, approved_draft_version, published_version, row_version`,
        [input.categoryId, input.question, input.answer, input.keywords, input.aliases,
          input.accessLevel, input.sourceModule, input.sourceReference, input.expiresAt, input.isActive !== false, input.actorId]
      );
      return result.rows[0];
    },
    async updateDraft({ id, expectedVersion, input }) {
      const result = await db.query(
        `UPDATE public.chatbot_knowledge_entries
            SET draft_category_id = $1, draft_question = $2, draft_answer = $3,
                draft_keywords = $4, draft_aliases = $5, draft_access_level = $6,
                draft_source_module = $7, draft_source_reference = $8, draft_expires_at = $9,
                draft_is_active = $10, draft_version = draft_version + 1,
                approved_draft_version = NULL, approved_by = NULL, approved_at = NULL,
                row_version = row_version + 1, updated_by = $11, updated_at = now()
          WHERE id = $12 AND row_version = $13
          RETURNING id, draft_category_id, draft_version, approved_draft_version, published_version, row_version`,
        [input.categoryId, input.question, input.answer, input.keywords, input.aliases,
          input.accessLevel, input.sourceModule, input.sourceReference, input.expiresAt,
          input.isActive, input.actorId, id, expectedVersion]
      );
      return result.rows[0] || null;
    },
    async approveDraft({ id, expectedVersion, actorId }) {
      const result = await db.query(
        `UPDATE public.chatbot_knowledge_entries
            SET approved_draft_version = draft_version, approved_by = $1, approved_at = now(),
                row_version = row_version + 1, updated_by = $1, updated_at = now()
          WHERE id = $2 AND row_version = $3
          RETURNING id, draft_version, approved_draft_version, row_version`, [actorId, id, expectedVersion]
      );
      return result.rows[0] || null;
    },
    async publishApprovedDraft({ id, expectedVersion, actorId }) {
      const result = await db.query(
        `UPDATE public.chatbot_knowledge_entries
            SET published_category_id = draft_category_id,
                published_question = draft_question, published_answer = draft_answer,
                published_search_text = draft_question || ' ' || draft_answer || ' ' ||
                  array_to_string(draft_keywords, ' ') || ' ' || array_to_string(draft_aliases, ' '),
                published_keywords = draft_keywords, published_aliases = draft_aliases,
                published_access_level = draft_access_level, published_source_module = draft_source_module,
                published_source_reference = draft_source_reference, published_expires_at = draft_expires_at,
                published_is_active = draft_is_active, published_version = draft_version,
                published_approved_by = approved_by, published_approved_at = approved_at,
                published_by = $1, published_at = now(), row_version = row_version + 1,
                updated_by = $1, updated_at = now()
          WHERE id = $2 AND row_version = $3 AND approved_draft_version = draft_version
            AND approved_by IS NOT NULL AND approved_at IS NOT NULL
          RETURNING id, published_version, published_access_level, row_version`, [actorId, id, expectedVersion]
      );
      return result.rows[0] || null;
    },
    async setPublishedActive({ id, expectedVersion, isActive, actorId }) {
      const result = await db.query(
        `UPDATE public.chatbot_knowledge_entries
            SET published_is_active = $1, row_version = row_version + 1,
                updated_by = $2, updated_at = now()
          WHERE id = $3 AND row_version = $4 AND published_version IS NOT NULL
          RETURNING id, published_is_active, published_version, row_version`, [isActive, actorId, id, expectedVersion]
      );
      return result.rows[0] || null;
    },
    async getExactMatches({ normalizedQuestion, accessLevels }) {
      const result = await db.query(
        `SELECT ${rowColumns} FROM public.chatbot_knowledge_entries e
           JOIN public.chatbot_knowledge_categories c ON c.id = e.published_category_id
          WHERE ${publishedFilter} AND e.published_access_level = ANY($2::text[])
            AND (lower(btrim(e.published_question)) = $1
              OR EXISTS (SELECT 1 FROM unnest(e.published_aliases) a WHERE lower(btrim(a)) = $1))
          ORDER BY e.id ASC LIMIT 21`, [normalizedQuestion, accessLevels]
      );
      return result.rows;
    },
    async searchPublished({ question, accessLevels }) {
      const result = await db.query(
        `SELECT ${rowColumns}, ts_rank_cd(${searchVector}, plainto_tsquery('english'::regconfig, $1)) AS rank
           FROM public.chatbot_knowledge_entries e
           JOIN public.chatbot_knowledge_categories c ON c.id = e.published_category_id
          WHERE ${publishedFilter} AND e.published_access_level = ANY($2::text[])
            AND ${searchVector} @@ plainto_tsquery('english'::regconfig, $1)
          ORDER BY rank DESC, e.id ASC LIMIT 3`, [question, accessLevels]
      );
      return result.rows;
    },
  });
};

module.exports = { createChatbotKnowledgeRepository };
