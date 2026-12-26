import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { createInitialContentForTarget, parseDevelopmentDraft, validateContentTarget } from '../src/admin/features/page-settings/models/pageSettingsModel.js';
import { applyDraftReview, draftBaseline, matchesDraftBaseline, reviewDraft } from '../src/admin/features/page-settings/models/pageSettingsRecovery.js';
import { classifyPageSettingsUploadError } from '../src/admin/features/page-settings/services/pageSettingsUploadErrors.js';

const require = createRequire(import.meta.url);
const { validateContent } = require('../../backend/src/modules/website-content/validators/websiteContentValidators.js');
const baseline = () => ({ id: 'home-row', version: 1, draft_content: createInitialContentForTarget('home') });

test('review applies local field edits on top of the current draft and exposes overlapping edits', () => {
  const original = baseline();
  const remote = structuredClone(original);
  remote.version++;
  remote.draft_content.sections.hero.headingLine1 = 'Other editor heading';
  remote.draft_content.sections.hero.description = 'Other editor description';
  const local = structuredClone(original.draft_content);
  local.sections.hero.eyebrow = 'My eyebrow';
  local.sections.hero.description = 'My description';
  assert.equal(matchesDraftBaseline(original, remote), false);
  const { fields } = reviewDraft(draftBaseline(original), local, remote);
  assert.deepEqual(fields.map(({ path, localChange, remoteChange }) => [path.join('.'), localChange, remoteChange]), [
    ['hero.eyebrow', true, false], ['hero.headingLine1', false, true], ['hero.description', true, true],
  ]);
  const draft = applyDraftReview(remote, fields, ['hero.eyebrow', 'hero.headingLine1']);
  assert.equal(draft.sections.hero.eyebrow, 'My eyebrow');
  assert.equal(draft.sections.hero.headingLine1, 'Other editor heading');
  assert.equal(draft.sections.hero.description, 'Other editor description');
  assert.equal(local.sections.hero.description, 'My description');
});

test('browser recovery retains a target-bound baseline and treats a legacy draft as unverified', () => {
  const base = baseline();
  const local = structuredClone(base.draft_content);
  local.sections.hero.eyebrow = 'Recovery copy';
  const savedAt = '2026-12-26T10:00:00.000Z';
  const parsed = parseDevelopmentDraft('home', JSON.stringify({ ...local, savedAt, base }));
  assert.deepEqual(parsed.content, local);
  assert.equal(matchesDraftBaseline(parsed.base, base), true);
  assert.equal(matchesDraftBaseline(parsed.base, { ...base, version: 2 }), false);
  assert.equal(matchesDraftBaseline(parsed.base, { ...base, id: 'replacement' }), false);
  assert.ok(parseDevelopmentDraft('shared-header', JSON.stringify({ ...local, savedAt, base })).error);
  const legacy = parseDevelopmentDraft('home', JSON.stringify({ ...local, savedAt }));
  assert.equal(legacy.base, null);
  const review = reviewDraft(legacy.base, legacy.content, base);
  assert.equal(review.knownBase, false);
  assert.deepEqual(applyDraftReview(base, review.fields, []), base.draft_content);
});

test('frontend and backend agree on image lengths, markup, and protected structure', () => {
  const cases = [
    ['about', (draft) => { draft.sections.hero.image = '/images/' + 'a'.repeat(1200); }, true],
    ['about', (draft) => { draft.sections.hero.image = '/images/' + 'a'.repeat(2048); }, false],
    ['home', (draft) => { draft.sections.hero.description = '<strong>Copy</strong>'; }, false],
    ['home', (draft) => { draft.sections.ourPod.items[0].icon = 'Target'; }, false],
    ['home', (draft) => { draft.sections.hero.unexpectedField = 'Copy'; }, false],
    ['services', (draft) => { draft.sections.podRental.descriptionAfterPolicy = 'a'.repeat(501); }, false],
    ['contact', (draft) => { draft.sections.formContent.fields[0].id = 'postalCode'; }, false],
    ['shared-header', (draft) => { draft.sections.brand.logoReference = '/invalid%2/logo.png'; }, false],
  ];
  for (const [target, change, valid] of cases) {
    const draft = createInitialContentForTarget(target);
    change(draft);
    assert.equal(Object.keys(validateContentTarget(target, draft)).length === 0, valid, target);
    assert.equal(validateContent(target, draft).length === 0, valid, target);
  }
});

test('upload errors distinguish retryable input and capacity, authorization, conflicts, and uncertain writes', () => {
  const classify = (status, code, kind) => classifyPageSettingsUploadError({ status, kind, websiteContent: { code } });
  assert.match(classify(413, 'IMAGE_DIMENSIONS_EXCEEDED').message, /dimensions/);
  assert.match(classify(415, 'UNSUPPORTED_IMAGE_FORMAT').message, /JPEG/);
  assert.match(classify(401).message, /Sign in/);
  assert.equal(classify(503, 'IMAGE_UPLOAD_BUSY').status, 'error');
  assert.equal(classify(503, 'IMAGE_STORAGE_UNAVAILABLE').status, 'error');
  assert.equal(classify(409, 'VERSION_CONFLICT').status, 'conflict');
  assert.equal(classify(409, 'IMAGE_OPERATION_UNAVAILABLE').status, 'uncertain');
  assert.equal(classify(503, 'IMAGE_UPLOAD_OUTCOME_UNKNOWN').status, 'uncertain');
  assert.equal(classify(undefined, undefined, 'network').status, 'uncertain');
});
