import assert from 'node:assert/strict';
import { contentTargetDefinitions } from '../../src/admin/features/page-settings/models/pageSettingsModel.js';
import { draftBaseline } from '../../src/admin/features/page-settings/models/pageSettingsRecovery.js';

const timestamp = '2026-12-26T10:00:00.000Z';
const prefix = '/api/admin/website-contents';
const peerToken = 'page-settings-peer.fixture.signature';

export function createPageSettingsFixture() {
  const records = Object.fromEntries(contentTargetDefinitions.map(({ id, createInitialContent }) => [id, {
    id: `fixture-${id}`, content_key: id, version: 1, created_at: timestamp, updated_at: timestamp,
    draft_content: createInitialContent(), published_content: null, published_version: null, published_at: null,
  }]));
  const fixture = { records, mutations: [], uploads: 0, missing: new Set(['faq']), nextSave: null, nextUpload: null };
  fixture.respond = (path, req, res, body, authorized) => {
    if (path !== prefix && !path.startsWith(prefix + '/')) return false;
    const reply = (status, payload) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ success: status < 400, ...payload }));
      return true;
    };
    if (!authorized && req.headers.authorization !== `Bearer ${peerToken}`) return reply(401);
    if (path === prefix) return reply(200, { data: Object.values(records).filter((row) => !fixture.missing.has(row.content_key)) });
    const [key, action] = path.slice(prefix.length + 1).split('/');
    const record = records[key];
    if (!record || fixture.missing.has(key)) return reply(404);
    if (!action) return reply(200, { data: record });
    if (action === 'images') {
      fixture.uploads++;
      const [status, code] = fixture.nextUpload;
      return reply(status, { code });
    }
    const input = JSON.parse(body);
    fixture.mutations.push({ key, action, version: input.expectedVersion, peer: !authorized });
    if (input.expectedVersion !== record.version) return reply(409, { code: 'VERSION_CONFLICT' });
    if (fixture.nextSave) {
      const failure = fixture.nextSave;
      fixture.nextSave = null;
      return reply(failure.status, { errors: failure.errors });
    }
    record.version++;
    if (action === 'draft') record.draft_content = input.content;
    if (action === 'publish') {
      record.published_content = structuredClone(record.draft_content);
      record.published_version = record.version;
      record.published_at = timestamp;
    }
    return reply(200, { data: record });
  };
  return fixture;
}

export async function checkPageSettingsRecovery({ evaluate, clickText, waitForText, waitFor, navigate, reload, submit, origin }, fixture) {
  const logIn = async () => {
    await waitForText('Sign In to Admin Portal');
    await submit();
    await waitForText('Database CMS available');
  };
  const enabled = (label) => evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(label)})?.disabled === false`);
  const inputValue = (index) => evaluate(`document.querySelectorAll('main input[type=text]')[${index}].value`);
  const setInput = (index, value) => evaluate(`(${((i, next) => {
    const input = document.querySelectorAll('main input[type=text]')[i];
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }).toString()})(${index}, ${JSON.stringify(value)})`);
  const select = (label) => evaluate(`[...document.querySelectorAll('main aside button')].find(b => b.firstElementChild?.textContent === ${JSON.stringify(label)}).click()`);
  const confirm = async (button, title) => {
    await clickText(button);
    await waitForText(title);
    assert.equal(await evaluate('document.activeElement.textContent'), 'Cancel');
    await clickText('Confirm');
  };
  const peerEdit = async (value) => {
    const row = fixture.records.home;
    const content = structuredClone(row.draft_content);
    content.sections.hero.headingLine1 = value;
    const response = await fetch(origin + prefix + '/home/draft', {
      method: 'PUT', headers: { Authorization: `Bearer ${peerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, expectedVersion: row.version }),
    });
    assert.equal(response.status, 200);
  };

  await navigate('/admin/page-settings');
  await logIn();
  await waitFor(() => enabled('Publish database draft'), 'Home is not ready');
  await setInput(0, 'Local editor eyebrow');
  await select('FAQ');
  await waitForText('did not return faq');
  assert.equal(await enabled('Publish database draft'), false);
  fixture.missing.delete('faq');
  await clickText('Retry this target');
  await waitFor(() => enabled('Publish database draft'), 'Recovered FAQ is not ready');
  await select('Home Page');
  assert.equal(await inputValue(0), 'Local editor eyebrow');

  await peerEdit('Peer heading version 2');
  await clickText('Save database draft');
  await waitForText('Version conflict:');
  await clickText('Refresh server version');
  await waitForText('Review and reconcile changes');
  assert.equal(await inputValue(0), 'Local editor eyebrow');
  assert.equal(await enabled('Save database draft'), false);
  assert.equal(fixture.mutations.length, 2);
  await clickText('Review and reconcile changes');
  await waitForText('Peer heading version 2');
  await clickText('Apply reviewed changes');
  await waitFor(() => enabled('Save database draft'), 'Reviewed draft is not ready');
  assert.equal(await inputValue(1), 'Peer heading version 2');

  await peerEdit('Peer heading version 3');
  await clickText('Save database draft');
  await waitForText('Version conflict:');
  assert.equal(fixture.mutations.at(-1).version, 2);
  assert.equal(fixture.records.home.draft_content.sections.hero.headingLine1, 'Peer heading version 3');
  await clickText('Refresh server version');
  await waitFor(() => enabled('Review and reconcile changes'), 'The second conflict could not be reviewed');
  await clickText('Review and reconcile changes');
  await waitForText('Peer heading version 3');
  await clickText('Apply reviewed changes');

  await setInput(0, '<b>Invalid markup</b>');
  const attempts = fixture.mutations.length;
  await clickText('Save database draft');
  await waitForText('Use plain text without markup or control characters.');
  assert.equal(fixture.mutations.length, attempts);
  await setInput(0, 'Local reconciled eyebrow');
  fixture.nextSave = { status: 400, errors: [{ field: 'sections.hero.eyebrow', message: 'Fixture field rejection.' }] };
  await clickText('Save database draft');
  await waitForText('Fixture field rejection.');
  assert.equal(await inputValue(0), 'Local reconciled eyebrow');
  assert.equal(await enabled('Save database draft'), true);
  fixture.nextSave = { status: 503 };
  await clickText('Save database draft');
  await waitForText('The last database operation could not be confirmed');
  assert.equal(await enabled('Save database draft'), false);
  await clickText('Refresh server version');
  await waitFor(() => enabled('Save database draft'), 'Same verified version did not unlock retry');
  await clickText('Save database draft');
  await waitForText('Database draft saved at version 4');
  assert.equal(fixture.records.home.draft_content.sections.hero.headingLine1, 'Peer heading version 3');
  assert.equal(fixture.records.home.draft_content.sections.hero.eyebrow, 'Local reconciled eyebrow');
  await clickText('Publish database draft');
  await waitForText('Publish database draft?');
  await clickText('Publish now');
  await waitForText('Database draft published at version 5');

  await clickText('Reset section');
  await waitForText('Reset this section?');
  await clickText('Cancel');
  assert.equal(await inputValue(0), 'Local reconciled eyebrow');
  await confirm('Reset section', 'Reset this section?');
  assert.equal(await inputValue(0), 'PRIVATE SMART GYM / SRI LANKA');
  assert.equal(fixture.records.home.version, 5);
  await evaluate(`window.confirm = (message) => { window.leaveWarning = message; return false; }; const link = document.createElement('a'); link.href = '/admin'; document.body.append(link); link.click(); link.remove();`);
  assert.match(await evaluate('window.leaveWarning'), /unsaved edits/i);
  assert.equal(await evaluate('location.pathname'), '/admin/page-settings');
  assert.equal(await evaluate('!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))'), true);
  await confirm('Discard unsaved edits', 'Discard unsaved edits?');
  assert.equal(await inputValue(0), 'Local reconciled eyebrow');

  const storageKey = contentTargetDefinitions.find(({ id }) => id === 'home').draftKey;
  const writeRecovery = async (data) => evaluate(`localStorage.setItem(${JSON.stringify(storageKey)}, ${JSON.stringify(JSON.stringify(data))})`);
  const old = { ...draftBaseline(fixture.records.home), version: 1, draft_content: contentTargetDefinitions[0].createInitialContent() };
  const legacy = structuredClone(old.draft_content);
  legacy.sections.hero.eyebrow = 'Old browser eyebrow';
  await writeRecovery({ ...legacy, savedAt: timestamp });
  await reload();
  await logIn();
  await waitForText('older or unverified baseline');
  assert.equal(await inputValue(0), 'Local reconciled eyebrow');
  assert.equal(await enabled('Save database draft'), false);
  await clickText('Review saved browser draft');
  await waitForText('no verified baseline');
  assert.equal(await evaluate('document.querySelectorAll("dialog input:checked").length'), 0);
  await clickText('Cancel');
  await confirm('Discard browser draft', 'Discard saved browser draft?');
  assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(storageKey)})`), null);

  await writeRecovery({ ...legacy, savedAt: timestamp, base: old });
  await reload();
  await logIn();
  await waitForText('older or unverified baseline');
  assert.equal(await inputValue(1), 'Peer heading version 3');
  await clickText('Review saved browser draft');
  await waitForText('Peer heading version 3');
  await clickText('Apply reviewed changes');
  assert.equal(await inputValue(0), 'Local reconciled eyebrow');
  assert.equal(await inputValue(1), 'Peer heading version 3');
  assert.equal(fixture.records.home.version, 5);
  await confirm('Discard browser draft', 'Discard saved browser draft?');

  await setInput(0, 'Compatible recovery eyebrow');
  await clickText('Save Home Page draft');
  await waitForText('Saved as a local development draft.');
  const stored = JSON.parse(await evaluate(`localStorage.getItem(${JSON.stringify(storageKey)})`));
  assert.deepEqual(stored.base, draftBaseline(fixture.records.home));
  await confirm('Discard unsaved edits', 'Discard unsaved edits?');
  await reload();
  await logIn();
  await waitForText('matches the current database version');
  assert.equal(await inputValue(0), 'Local reconciled eyebrow');
  await clickText('Review saved browser draft');
  await waitForText('Review saved browser draft');
  await clickText('Apply reviewed changes');
  await waitForText('Review applied in the editor');
  assert.equal(await inputValue(0), 'Compatible recovery eyebrow');
  assert.equal(await inputValue(1), 'Peer heading version 3');
  assert.equal(fixture.records.home.version, 5);

  const upload = () => evaluate(`(${(() => {
    const input = document.querySelector('main input[type=file]');
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array([1, 2, 3])], 'fixture.png', { type: 'image/png' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }).toString()})()`);
  fixture.nextUpload = [413, 'IMAGE_DIMENSIONS_EXCEEDED'];
  await upload();
  await waitForText('image dimensions exceed');
  assert.equal(await enabled('Replace Image'), true);
  fixture.nextUpload = [503, 'IMAGE_UPLOAD_BUSY'];
  await upload();
  await waitForText('Upload capacity is busy');
  assert.equal(await enabled('Replace Image'), true);
  await peerEdit('Peer heading after recovery');
  fixture.nextUpload = [409, 'VERSION_CONFLICT'];
  await upload();
  await waitForText('Version conflict:');
  assert.equal(await enabled('Save database draft'), false);
  await clickText('Refresh server version');
  await waitFor(() => enabled('Review and reconcile changes'), 'Upload conflict could not be reviewed');
  await clickText('Review and reconcile changes');
  await waitForText('Peer heading after recovery');
  await clickText('Apply reviewed changes');
  assert.equal(await inputValue(0), 'Compatible recovery eyebrow');
  assert.equal(await inputValue(1), 'Peer heading after recovery');
  fixture.nextUpload = [503, 'IMAGE_UPLOAD_OUTCOME_UNKNOWN'];
  await upload();
  await waitForText('verify it before retrying');
  assert.equal(await enabled('Replace Image'), false);
  await upload();
  assert.equal(fixture.uploads, 4);
  console.log('Chrome Page Settings recovery checks passed (two writers, stale and compatible reloads, isolation, confirmations, rejected writes and upload recovery).');
}
