'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('chatbot runtime permission migration is restricted and forward-only', () => {
  const migration = fs.readFileSync(path.join(__dirname, '../database/migrations/20261226_grant_chatbot_runtime.sql'), 'utf8');
  assert.match(migration, /^BEGIN;/);
  assert.match(migration.trim(), /COMMIT;$/);
  assert.match(migration, /fitpod_shared_runtime/);
  for (const table of ['chatbot_settings', 'chatbot_knowledge_categories', 'chatbot_knowledge_entries']) {
    assert.match(migration, new RegExp(`GRANT SELECT \\([\\s\\S]*?\\) ON public\\.${table} TO fitpod_shared_runtime;`));
    assert.match(migration, new RegExp(`GRANT INSERT \\([\\s\\S]*?\\) ON public\\.${table} TO fitpod_shared_runtime;`));
    assert.match(migration, new RegExp(`GRANT UPDATE \\([\\s\\S]*?\\) ON public\\.${table} TO fitpod_shared_runtime;`));
  }
  assert.doesNotMatch(migration, /GRANT\s+(?:SELECT|INSERT|UPDATE)\s+ON\s+public\./i);
  assert.doesNotMatch(migration, /(?:^|\n)\s*(?:CREATE ROLE|ALTER ROLE|GRANT .* TO PUBLIC|REVOKE)\b/i);
});
