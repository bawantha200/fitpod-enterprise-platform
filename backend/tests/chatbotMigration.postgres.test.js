'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { Pool } = require('pg');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { createChatbotCategoryRepository } = require('../src/modules/chatbot/repositories/chatbotCategoryRepository');
const { createChatbotKnowledgeRepository } = require('../src/modules/chatbot/repositories/chatbotKnowledgeRepository');

test('external AI approval migration supports publication, authorization and revocation under restricted grants', { skip: !pgBin }, async t => {
  const load = name => readFile(path.join(__dirname, '../database/migrations', name + '.sql'), 'utf8');
  let runtime;
  t.after(() => runtime?.end());
  const owner = await startFixtureDatabase(t, { initialize: async db => {
    await db.query(await load('20261223_create_chatbot_knowledge'));
    await db.query(await load('20261224_add_chatbot_branding_settings'));
  } });
  const password = randomUUID();
  await owner.query(`CREATE ROLE fitpod_shared_runtime LOGIN PASSWORD '${password}'`);
  await owner.query(await load('20261226_grant_chatbot_runtime'));
  runtime = new Pool({ ...owner.options, user: 'fitpod_shared_runtime', password });
  const categories = createChatbotCategoryRepository({ db: runtime });
  const knowledge = createChatbotKnowledgeRepository({ db: runtime });
  const actorId = randomUUID();
  const category = await categories.create({ actorId, categoryKey: 'fixture', displayName: 'Fixture' });
  const draft = await knowledge.createDraft({ actorId, categoryId: category.id, question: 'Where are the lockers?',
    answer: 'Lockers are next to the entrance.', keywords: [], aliases: [], accessLevel: 'PUBLIC', sourceModule: 'M06' });
  await owner.query(await load('20261226_add_chatbot_external_ai_authorization'));

  const { id } = draft;
  assert.equal((await knowledge.getById(id)).external_ai_approved_version, null);
  const approved = await knowledge.approveDraft({ id, actorId, expectedVersion: draft.row_version });
  const published = await knowledge.publishApprovedDraft({ id, actorId, expectedVersion: approved.row_version });
  const lookup = { id, publishedVersion: published.published_version };
  assert.equal(await knowledge.getExternalAiAuthorization(lookup), null);
  const authorized = await knowledge.authorizeExternalAi({ id, actorId, expectedVersion: published.row_version });
  assert.equal(authorized.external_ai_approved_version, lookup.publishedVersion);
  assert.equal((await knowledge.getExternalAiAuthorization(lookup)).authorized, true);
  assert.equal(await knowledge.revokeExternalAi({ id, actorId, expectedVersion: published.row_version }), null);
  const revoked = await knowledge.revokeExternalAi({ id, actorId, expectedVersion: authorized.row_version });
  assert.equal(revoked.external_ai_approved_version, null);
  await knowledge.authorizeExternalAi({ id, actorId, expectedVersion: revoked.row_version });
  const rollback = await readFile(path.join(__dirname, '../database/rollbacks/20261226_add_chatbot_external_ai_authorization.sql'), 'utf8');
  const ownerSession = await owner.connect();
  try {
    await assert.rejects(ownerSession.query(rollback), { code: 'P0001' });
    await ownerSession.query('ROLLBACK');
  } finally {
    ownerSession.release();
  }
  await categories.update({ id: category.id, displayName: category.display_name,
    isActive: false, actorId, expectedVersion: category.row_version });
  assert.equal((await knowledge.getById(id)).external_ai_approved_version, null);
  await assert.rejects(runtime.query('DELETE FROM public.chatbot_knowledge_entries WHERE false'), { code: '42501' });
  await owner.query(rollback);
  await owner.query(await load('20261226_add_chatbot_external_ai_authorization'));
  assert.equal((await knowledge.getById(id)).published_version, lookup.publishedVersion);
  assert.equal(await knowledge.getExternalAiAuthorization(lookup), null);
});
