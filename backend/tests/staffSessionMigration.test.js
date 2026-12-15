const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');

// Static contract tests. This file never connects to PostgreSQL or applies SQL.
const sql = readFileSync(join(__dirname, '../database/migrations/20261212_create_staff_session_tables.sql'), 'utf8')
  .replace(/\s+/g, ' ').trim();
const sessions = sql.slice(sql.indexOf('CREATE TABLE public.staff_sessions'), sql.indexOf('CREATE INDEX'));
const refreshTokens = sql.slice(sql.indexOf('CREATE TABLE public.staff_refresh_tokens'), sql.indexOf('CREATE UNIQUE INDEX'));

test('migration adds only the two staff session tables in one bounded transaction', () => {
  assert.match(sql, /^BEGIN; SET LOCAL lock_timeout = '3s'; SET LOCAL statement_timeout = '60s'; /);
  assert.match(sql, / COMMIT;$/);
  assert.equal((sql.match(/\bBEGIN;/g) ?? []).length, 1);
  assert.equal((sql.match(/\bCOMMIT;/g) ?? []).length, 1);
  assert.deepEqual(Array.from(sql.matchAll(/CREATE TABLE public\.(\w+)/g), match => match[1]),
    ['staff_sessions', 'staff_refresh_tokens']);
  assert.doesNotMatch(sql, /\b(?:ALTER TABLE|CREATE TRIGGER|CREATE FUNCTION|CREATE EXTENSION|DROP TABLE|TRUNCATE|INSERT INTO|UPDATE public\.|DELETE FROM)\b/i);
  assert.match(sql, /REVOKE ALL ON TABLE public\.staff_sessions, public\.staff_refresh_tokens FROM PUBLIC;/);
});

test('session identities are Admin-only and tied to a unique tab, a user, and a staff profile', () => {
  assert.match(sessions, /\bid uuid PRIMARY KEY DEFAULT gen_random_uuid\(\)/);
  assert.match(sessions, /user_id uuid NOT NULL REFERENCES public\.users \(id\) ON DELETE CASCADE/);
  assert.match(sessions, /FOREIGN KEY \(user_id\) REFERENCES public\.staff_profiles \(user_id\) ON DELETE CASCADE/);
  assert.match(sessions, /portal text NOT NULL, role_at_issue text NOT NULL/);
  assert.match(sessions, /CHECK \(portal = 'admin' AND role_at_issue = 'ADMIN'\)/);
  assert.match(sessions, /tab_selector uuid NOT NULL UNIQUE/);
  const selector = sessions.match(/CHECK \(tab_selector::text ~ '([^']+)'\)/);
  assert.ok(selector);
  const tabPattern = new RegExp(selector[1]);
  assert.match('ab096c7f-a4d0-49a1-8c18-c9f508caaa68', tabPattern);
  for (const value of [
    '00000000-0000-0000-0000-000000000000', 'ab096c7f-a4d0-19a1-8c18-c9f508caaa68',
    'ab096c7f-a4d0-49a1-0c18-c9f508caaa68', 'ab096c7f-a4d0-49a1-8c18-c9f508caaa68.extra',
  ]) assert.doesNotMatch(value, tabPattern);
});

test('inactivity must be exactly 15 minutes from finite, ordered activity, with no absolute timer', () => {
  assert.match(sessions, /created_at timestamptz NOT NULL, last_activity_at timestamptz NOT NULL, idle_expires_at timestamptz NOT NULL/);
  assert.match(sessions, /isfinite\(created_at\) AND isfinite\(last_activity_at\) AND isfinite\(idle_expires_at\)/);
  assert.match(sessions, /last_activity_at >= created_at AND idle_expires_at = last_activity_at \+ interval '15 minutes'/);
  assert.doesNotMatch(sql, /\babsolute_expires_at\b|\binterval '(?:8 hours|30 minutes)'/);
});

test('revocation is paired with a reason and cannot predate activity or an idle expiry', () => {
  assert.match(sessions, /\(revoked_at IS NULL AND revocation_reason IS NULL\) OR \( revoked_at IS NOT NULL AND revocation_reason IS NOT NULL/);
  assert.match(sessions, /isfinite\(revoked_at\) AND revoked_at >= last_activity_at/);
  assert.match(sessions, /\(revocation_reason <> 'idle_expired' OR revoked_at >= idle_expires_at\)/);
  for (const reason of ['logout', 'account_suspended', 'account_deleted', 'role_changed', 'refresh_reuse', 'operator_revoked']) {
    assert.ok(sessions.includes("'" + reason + "'"));
  }
});

test('refresh history stores only fixed-size digests and enforces one unused generation per session', () => {
  assert.match(refreshTokens, /token_digest bytea PRIMARY KEY/);
  assert.match(refreshTokens, /CHECK \(octet_length\(token_digest\) = 32\)/);
  assert.match(refreshTokens, /session_id uuid NOT NULL REFERENCES public\.staff_sessions \(id\) ON DELETE CASCADE/);
  assert.match(refreshTokens, /generation integer NOT NULL/);
  assert.match(refreshTokens, /CHECK \(generation > 0\)/);
  assert.match(refreshTokens, /UNIQUE \(session_id, generation\)/);
  assert.match(refreshTokens, /issued_at timestamptz NOT NULL, consumed_at timestamptz/);
  assert.match(refreshTokens, /isfinite\(issued_at\) AND \(consumed_at IS NULL OR \(isfinite\(consumed_at\) AND consumed_at >= issued_at\)\)/);
  assert.match(sql, /CREATE UNIQUE INDEX staff_refresh_tokens_one_unused_idx ON public\.staff_refresh_tokens \(session_id\) WHERE consumed_at IS NULL;/);
  assert.doesNotMatch(refreshTokens, /\b(?:raw_token|refresh_token|token_value|access_token)\s+(?:text|bytea|varchar)\b/);
});

test('account revocation and bounded cleanup have matching indexes', () => {
  assert.match(sql, /CREATE INDEX staff_sessions_user_id_idx ON public\.staff_sessions \(user_id\);/);
  assert.match(sql, /CREATE INDEX staff_sessions_idle_cleanup_idx ON public\.staff_sessions \(idle_expires_at, id\) WHERE revoked_at IS NULL;/);
  assert.match(sql, /CREATE INDEX staff_sessions_revoked_cleanup_idx ON public\.staff_sessions \(revoked_at, id\) WHERE revoked_at IS NOT NULL;/);
});
