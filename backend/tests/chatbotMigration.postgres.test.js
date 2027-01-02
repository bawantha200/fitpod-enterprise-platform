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

const migrationName = '20261226_add_chatbot_external_ai_authorization';
const load = (name, dir = 'migrations') => readFile(path.join(__dirname, '../database', dir, name + '.sql'), 'utf8');

for (const existing of [false, true]) {
  const shape = existing ? 'production-shaped existing approval' : 'fresh schema';
  test(`Chatbot release reconciles ${shape} and rolls back runtime grants without deleting metadata`, { skip: !pgBin }, async t => {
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
    const ownerKnowledge = createChatbotKnowledgeRepository({ db: owner });
    const actorId = randomUUID();
    const category = await categories.create({ actorId, categoryKey: 'fixture', displayName: 'Fixture' });
    const draft = await knowledge.createDraft({ actorId, categoryId: category.id, question: 'Where are the lockers?',
      answer: 'Lockers are next to the entrance.', keywords: [], aliases: [], accessLevel: 'PUBLIC', sourceModule: 'M06' });
    const { id } = draft;
    const migration = await load(migrationName);
    const rollback = await load(migrationName, 'rollbacks');
    const publish = async repository => {
      const approved = await repository.approveDraft({ id, actorId, expectedVersion: draft.row_version });
      return repository.publishApprovedDraft({ id, actorId, expectedVersion: approved.row_version });
    };

    let lookup;
    let authorized;
    if (existing) {
      await owner.query(`ALTER TABLE public.chatbot_knowledge_entries
        ADD COLUMN external_ai_approved_version integer,
        ADD COLUMN external_ai_approved_by uuid,
        ADD COLUMN external_ai_approved_at timestamptz,
        ADD CONSTRAINT chatbot_knowledge_entries_external_ai_approval_metadata CHECK (
          (external_ai_approved_version IS NULL AND external_ai_approved_by IS NULL AND external_ai_approved_at IS NULL)
          OR (external_ai_approved_version IS NOT NULL AND external_ai_approved_by IS NOT NULL
            AND external_ai_approved_at IS NOT NULL AND published_version IS NOT NULL
            AND external_ai_approved_version = published_version AND published_access_level = 'PUBLIC')
        )`);
      const published = await publish(ownerKnowledge);
      lookup = { id, publishedVersion: published.published_version };
      authorized = await ownerKnowledge.authorizeExternalAi({ id, actorId, expectedVersion: published.row_version });
      await assert.rejects(knowledge.getById(id), { code: '42501' });

      const session = await owner.connect();
      try {
        await session.query('ALTER TABLE public.chatbot_knowledge_entries ALTER COLUMN external_ai_approved_at SET DEFAULT now()');
        await assert.rejects(session.query(migration), /column definitions require review/);
        await session.query('ROLLBACK');
        await assert.rejects(knowledge.getById(id), { code: '42501' });
        await session.query('ALTER TABLE public.chatbot_knowledge_entries ALTER COLUMN external_ai_approved_at DROP DEFAULT');
      } finally {
        await session.query('ROLLBACK');
        session.release();
      }
    }

    const before = await ownerKnowledge.getById(id);
    await owner.query(migration);
    const after = await knowledge.getById(id);
    if (existing) {
      assert.deepEqual(after, before);
    } else {
      assert.equal(after.external_ai_approved_version, null);
      const published = await publish(knowledge);
      lookup = { id, publishedVersion: published.published_version };
      assert.equal(await knowledge.getExternalAiAuthorization(lookup), null);
      authorized = await knowledge.authorizeExternalAi({ id, actorId, expectedVersion: published.row_version });
    }
    const { rows: [constraint] } = await owner.query(`SELECT convalidated,
      pg_get_constraintdef(oid) AS expression FROM pg_constraint
      WHERE conrelid='public.chatbot_knowledge_entries'::regclass
        AND conname='chatbot_knowledge_entries_external_ai_approval_metadata'`);
    assert.equal(constraint.convalidated, true);
    assert.match(constraint.expression, /published_access_level IS NOT NULL/);
    assert.equal(authorized.external_ai_approved_version, lookup.publishedVersion);
    assert.equal((await knowledge.getExternalAiAuthorization(lookup)).authorized, true);
    await assert.rejects(runtime.query('DELETE FROM public.chatbot_knowledge_entries WHERE false'), { code: '42501' });
    await assert.rejects(runtime.query(`INSERT INTO public.chatbot_knowledge_entries (external_ai_approved_by)
      SELECT gen_random_uuid() WHERE false`), { code: '42501' });

    const approvedBeforeRollback = await knowledge.getById(id);
    await owner.query(rollback);
    await assert.rejects(knowledge.getById(id), { code: '42501' });
    await assert.rejects(knowledge.revokeExternalAi({ id, actorId, expectedVersion: authorized.row_version }), { code: '42501' });
    assert.deepEqual(await ownerKnowledge.getById(id), approvedBeforeRollback);
    await owner.query(migration);
    assert.deepEqual(await knowledge.getById(id), approvedBeforeRollback);

    const revoked = await knowledge.revokeExternalAi({ id, actorId, expectedVersion: authorized.row_version });
    assert.equal(revoked.external_ai_approved_version, null);
    await knowledge.authorizeExternalAi({ id, actorId, expectedVersion: revoked.row_version });
    await categories.update({ id: category.id, displayName: category.display_name,
      isActive: false, actorId, expectedVersion: category.row_version });
    assert.equal(await knowledge.getExternalAiAuthorization(lookup), null);
  });
}
