const { adminRoles } = require('../services/adminPolicy');
const scope = "portal = 'admin' AND role_at_issue IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN')";
const legacyAllowed = "(r.name <> 'ADMIN' OR NOT EXISTS (SELECT FROM public.roles WHERE name = 'SUPER_ADMIN'))";

function createStaffSessionRepository(pool) {
  async function transaction(work, signal, { readOnly = false } = {}) {
    signal?.throwIfAborted();
    const client = await pool.connect();
    let discard = false;
    try {
      await client.query(
        'BEGIN ISOLATION LEVEL READ COMMITTED' + (readOnly ? ' READ ONLY' : '') +
        "; SET LOCAL statement_timeout = '1500ms'; SET LOCAL lock_timeout = '750ms';" +
        " SET LOCAL transaction_timeout = '5s'; SET LOCAL idle_in_transaction_session_timeout = '3s'"
      );
      signal?.throwIfAborted();
      const result = await work(client);
      signal?.throwIfAborted();
      if ((await client.query('COMMIT')).command !== 'COMMIT') throw new Error('Staff session transaction did not commit');
      return result;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { discard = true; }
      throw error;
    } finally {
      client.release(discard);
    }
  }

  async function lockIdentity(db, userId, expectedPasswordHash = null) {
    const { rows: [user] } = await db.query(
      'SELECT id, user_type, account_status, deleted_at FROM public.users ' +
      'WHERE id = $1 AND ($2::text IS NULL OR password_hash = $2) FOR UPDATE', [userId, expectedPasswordHash]
    );
    if (!user) return null;
    const { rows: [staff] } = await db.query(
      'SELECT r.name AS role FROM public.staff_profiles p JOIN public.roles r ON r.id = p.role_id ' +
      'WHERE p.user_id = $1 AND ' + legacyAllowed + ' FOR UPDATE OF p FOR SHARE OF r', [userId]
    );
    return { user, role: staff?.role, eligible: user.user_type === 'STAFF' && user.account_status === 'ACTIVE'
      && user.deleted_at === null && adminRoles.includes(staff?.role) };
  }

  async function eligibleSession(db, sessionId, userId, { exp, tabSelector, digest } = {}) {
    if (!(sessionId && userId) && !digest) return null;
    const { rows: [result] } = await db.query(
      "WITH sample AS MATERIALIZED (SELECT clock_timestamp() AS at) " +
      "SELECT s.id, s.user_id, s.role_at_issue, s.tab_selector, s.last_activity_at, s.idle_expires_at, sample.at AS now " +
      "FROM public.staff_sessions s JOIN public.users u ON u.id = s.user_id " +
      "JOIN public.staff_profiles p ON p.user_id = s.user_id JOIN public.roles r ON r.id = p.role_id CROSS JOIN sample " +
      "WHERE s.portal = 'admin' AND s.role_at_issue IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN') AND s.revoked_at IS NULL AND s.idle_expires_at > sample.at " +
      "AND u.user_type = 'STAFF' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL AND r.name = s.role_at_issue AND " + legacyAllowed + " " +
      "AND ($1::uuid IS NULL OR (s.id = $1 AND s.user_id = $2)) " +
      "AND ($3::double precision IS NULL OR to_timestamp($3) > sample.at) " +
      "AND ($4::uuid IS NULL OR s.tab_selector = $4) " +
      "AND ($5::bytea IS NULL OR EXISTS (SELECT 1 FROM public.staff_refresh_tokens t " +
      "WHERE t.session_id = s.id AND t.token_digest = $5 AND t.consumed_at IS NULL))",
      [sessionId ?? null, userId ?? null, exp ?? null, tabSelector ?? null, digest ?? null]
    );
    return result ?? null;
  }

  async function findCredential(db, { tabSelector, digest }) {
    const { rows: [row] } = await db.query(
      "SELECT s.id, s.user_id, t.consumed_at FROM public.staff_sessions s " +
      "JOIN public.staff_refresh_tokens t ON t.session_id = s.id " +
      "WHERE ($1::uuid IS NULL OR s.tab_selector = $1) AND s.portal = 'admin' AND s.role_at_issue IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN') AND t.token_digest = $2",
      [tabSelector ?? null, digest]
    );
    return row ?? null;
  }

  async function lockSession(db, sessionId, userId) {
    const { rows: [row] } = await db.query(
      'SELECT id, user_id, tab_selector, revoked_at, revocation_reason FROM public.staff_sessions ' +
      'WHERE id = $1 AND user_id = $2 AND ' + scope + ' FOR UPDATE', [sessionId, userId]
    );
    return row ?? null;
  }

  async function lockCredential(db, sessionId, digest) {
    const { rows: [row] } = await db.query(
      'SELECT generation, consumed_at FROM public.staff_refresh_tokens WHERE session_id = $1 AND token_digest = $2 FOR UPDATE',
      [sessionId, digest]
    );
    return row ?? null;
  }

  async function lockUnusedCredential(db, sessionId) {
    const { rows: [row] } = await db.query(
      'SELECT token_digest FROM public.staff_refresh_tokens WHERE session_id = $1 AND consumed_at IS NULL FOR UPDATE',
      [sessionId]
    );
    return row ?? null;
  }

  async function createSession(db, userId, tabSelector, role) {
    const { rows: [row] } = await db.query(
      "WITH sample AS MATERIALIZED (SELECT clock_timestamp() AS at) " +
      "INSERT INTO public.staff_sessions (user_id, tab_selector, portal, role_at_issue, created_at, last_activity_at, idle_expires_at) " +
      "SELECT $1, $2, 'admin', $3, at, at, at + interval '15 minutes' FROM sample " +
      "RETURNING id, user_id, role_at_issue, tab_selector, last_activity_at, idle_expires_at, created_at AS now", [userId, tabSelector, role]
    );
    return row;
  }

  function createCredential(db, sessionId, digest, generation) {
    return db.query(
      'INSERT INTO public.staff_refresh_tokens (session_id, token_digest, generation, issued_at) VALUES ($1, $2, $3, clock_timestamp())',
      [sessionId, digest, generation]
    );
  }

  function consumeCredential(db, sessionId, digest) {
    return db.query(
      'UPDATE public.staff_refresh_tokens SET consumed_at = GREATEST(clock_timestamp(), issued_at) WHERE session_id = $1 AND token_digest = $2',
      [sessionId, digest]
    );
  }

  async function recordActivity(db, sessionId, exp) {
    const { rows: [row] } = await db.query(
      "WITH sample AS MATERIALIZED (SELECT clock_timestamp() AS at) " +
      "UPDATE public.staff_sessions s SET last_activity_at = sample.at, idle_expires_at = sample.at + interval '15 minutes' " +
      "FROM sample WHERE s.id = $1 AND s.revoked_at IS NULL AND s.last_activity_at <= sample.at " +
      "AND sample.at < s.idle_expires_at AND sample.at < to_timestamp($2) RETURNING s.idle_expires_at, sample.at AS now",
      [sessionId, exp]
    );
    return row ?? null;
  }

  async function recordBrowserActivity(db, sessionId, exp, foreground) {
    const { rows: [row] } = await db.query(
      "WITH sample AS MATERIALIZED (SELECT clock_timestamp() AS at), " +
      "eligible AS MATERIALIZED (SELECT s.id, s.last_activity_at, s.idle_expires_at, sample.at AS now " +
      "FROM public.staff_sessions s CROSS JOIN sample WHERE s.id = $1 AND s.revoked_at IS NULL " +
      "AND s.last_activity_at <= sample.at AND sample.at < s.idle_expires_at AND sample.at < to_timestamp($2)), " +
      "advanced AS (UPDATE public.staff_sessions s SET last_activity_at = e.now, idle_expires_at = e.now + interval '15 minutes' " +
      "FROM eligible e WHERE s.id = e.id AND (NOT $3::boolean OR e.last_activity_at + interval '15 seconds' <= e.now) " +
      "RETURNING s.id, s.last_activity_at, s.idle_expires_at, e.now, true AS extended) " +
      "SELECT * FROM advanced UNION ALL SELECT *, false AS extended FROM eligible WHERE NOT EXISTS (SELECT 1 FROM advanced)",
      [sessionId, exp, foreground]
    );
    return row ?? null;
  }

  function revoke(db, sessionId, reason) {
    return db.query(
      'UPDATE public.staff_sessions SET revoked_at = GREATEST(last_activity_at, clock_timestamp()), revocation_reason = $2 ' +
      'WHERE id = $1 AND revoked_at IS NULL', [sessionId, reason]
    );
  }

  async function revokeAccount(db, userId, reason) {
    const { rowCount } = await db.query(
      'WITH locked AS MATERIALIZED (SELECT id FROM public.staff_sessions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY id FOR UPDATE) ' +
      'UPDATE public.staff_sessions s SET revoked_at = GREATEST(s.last_activity_at, clock_timestamp()), revocation_reason = $2 ' +
      'FROM locked WHERE s.id = locked.id', [userId, reason]
    );
    return rowCount;
  }

  async function cleanup({ batchSize, retentionSeconds }) {
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 500 ||
      !Number.isSafeInteger(retentionSeconds) || retentionSeconds < 0 || retentionSeconds > 2_147_483_647) {
      throw new Error('Invalid staff session cleanup parameters');
    }
    const expired = await transaction(async db => (await db.query(
      "WITH due AS MATERIALIZED (SELECT id FROM public.staff_sessions WHERE revoked_at IS NULL " +
      "AND idle_expires_at <= statement_timestamp() ORDER BY idle_expires_at, id LIMIT $1 FOR UPDATE SKIP LOCKED) " +
      "UPDATE public.staff_sessions s SET revoked_at = GREATEST(statement_timestamp(), idle_expires_at), " +
      "revocation_reason = 'idle_expired' FROM due WHERE s.id = due.id", [batchSize]
    )).rowCount);
    return transaction(async db => {
      const cutoff = "revoked_at <= statement_timestamp() - ($2::integer * interval '1 second')";
      const { rowCount: tokens } = await db.query(
        "WITH ended AS MATERIALIZED (SELECT id FROM public.staff_sessions WHERE " + cutoff +
        " ORDER BY revoked_at, id LIMIT $1 FOR UPDATE SKIP LOCKED), " +
        "history AS MATERIALIZED (SELECT t.token_digest FROM public.staff_refresh_tokens t JOIN ended e ON e.id = t.session_id " +
        "ORDER BY t.session_id, t.generation LIMIT $1) DELETE FROM public.staff_refresh_tokens t USING history h WHERE t.token_digest = h.token_digest",
        [batchSize, retentionSeconds]
      );
      const { rowCount: sessions } = await db.query(
        "WITH empty AS MATERIALIZED (SELECT s.id FROM public.staff_sessions s WHERE " + cutoff +
        " AND NOT EXISTS (SELECT 1 FROM public.staff_refresh_tokens t WHERE t.session_id = s.id) " +
        "ORDER BY revoked_at, id LIMIT $1 FOR UPDATE SKIP LOCKED) DELETE FROM public.staff_sessions s USING empty e WHERE s.id = e.id " +
        "AND NOT EXISTS (SELECT 1 FROM public.staff_refresh_tokens t WHERE t.session_id = s.id)", [batchSize, retentionSeconds]
      );
      return { expired, tokens, sessions };
    });
  }

  return { transaction, lockIdentity, eligibleSession, findCredential, lockSession, lockCredential, createSession,
    lockUnusedCredential, createCredential, consumeCredential, recordActivity, recordBrowserActivity, revoke, revokeAccount, cleanup };
}

module.exports = { createStaffSessionRepository };
