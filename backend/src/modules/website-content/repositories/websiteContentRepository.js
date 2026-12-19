const pool = require('../../../shared/db/db');

const ADMIN_COLUMNS = `id, content_key, draft_content, published_content,
  version, published_version, created_at, updated_at, published_at`;

const createWebsiteContentRepository = (executor = pool) => ({
  async listAdminContent() {
    const result = await executor.query(
      `SELECT ${ADMIN_COLUMNS}
         FROM website_contents
        ORDER BY content_key ASC`
    );
    return result.rows;
  },

  async getAdminContent(contentKey) {
    const result = await executor.query(
      `SELECT ${ADMIN_COLUMNS}
         FROM website_contents
        WHERE content_key = $1
        LIMIT 1`,
      [contentKey]
    );
    return result.rows[0] || null;
  },

  async saveDraft(contentKey, content, expectedVersion) {
    const result = await executor.query(
      `UPDATE website_contents
          SET draft_content = $1::jsonb,
              version = version + 1,
              updated_at = NOW()
        WHERE content_key = $2 AND version = $3
        RETURNING ${ADMIN_COLUMNS}`,
      [JSON.stringify(content), contentKey, expectedVersion]
    );
    return result.rows[0] || null;
  },

  async publishDraft(contentKey, expectedVersion) {
    const result = await executor.query(
      `UPDATE website_contents
          SET published_content = draft_content,
              published_version = version + 1,
              published_at = NOW(),
              version = version + 1,
              updated_at = NOW()
        WHERE content_key = $1 AND version = $2
        RETURNING ${ADMIN_COLUMNS}`,
      [contentKey, expectedVersion]
    );
    return result.rows[0] || null;
  },

  async listPublishedContent() {
    const result = await executor.query(
      `SELECT content_key, published_content AS content,
              published_version, published_at
         FROM website_contents
        WHERE published_content IS NOT NULL
        ORDER BY content_key ASC`
    );
    return result.rows;
  },

  async getPublishedContent(contentKey) {
    const result = await executor.query(
      `SELECT content_key, published_content AS content,
              published_version, published_at
         FROM website_contents
        WHERE content_key = $1 AND published_content IS NOT NULL
        LIMIT 1`,
      [contentKey]
    );
    return result.rows[0] || null;
  },

  async initializeContentTargets(contents) {
    if (typeof executor.connect !== 'function') {
      throw new Error('A PostgreSQL pool with connect() is required to initialize content targets.');
    }
    const client = await executor.connect();
    const inserted = [];
    const skipped = [];
    let transactionStarted = false;
    try {
      await client.query('BEGIN');
      transactionStarted = true;
      for (const { contentKey, content } of contents) {
        const result = await client.query(
          `INSERT INTO website_contents
             (content_key, draft_content, published_content, version,
              published_version, published_at)
           VALUES ($1, $2::jsonb, NULL, 1, NULL, NULL)
           ON CONFLICT (content_key) DO NOTHING
           RETURNING content_key`,
          [contentKey, JSON.stringify(content)]
        );
        if (result.rows.length) inserted.push(contentKey);
        else skipped.push(contentKey);
      }
      await client.query('COMMIT');
      transactionStarted = false;
      return { inserted, skipped };
    } catch (error) {
      if (transactionStarted) await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },
});

module.exports = { ...createWebsiteContentRepository(), createWebsiteContentRepository };
