import assert from 'node:assert/strict';
import test from 'node:test';
import { Buffer, File } from 'node:buffer';
import {
  createPageSettingsImageUploadGuard,
  getPageSettingsImageFieldPath,
  validatePageSettingsImageFile,
} from '../src/admin/features/page-settings/services/pageSettingsImageUpload.js';
import { createInitialContentForTarget } from '../src/admin/features/page-settings/models/pageSettingsModel.js';

test('image upload allowlist maps the approved M06 page image fields including Header branding', () => {
  const fields = [
    ['home', 'hero', 'backgroundImage'], ['home', 'ourPod', 'image'], ['home', 'cafe', 'image'],
    ['about', 'hero', 'image'], ['about', 'cafePromotion', 'image'], ['our-pod', 'hero', 'image'],
    ['our-pod', 'stepInside', 'image', 0], ['our-pod', 'stepInside', 'image', 1],
    ['our-pod', 'builtAroundYou', 'image'], ['services', 'hero', 'image'],
    ['cafe', 'hero', 'image'], ['cafe', 'cafeExperience', 'image'], ['shared-header', 'brand', 'logoReference'],
  ];
  assert.equal(fields.map(([target, section, field, index]) => getPageSettingsImageFieldPath(target, section, field, index)).filter(Boolean).length, 13);
  assert.equal(getPageSettingsImageFieldPath('shared-header', 'brand', 'logoReference'), 'sections.brand.logoReference');
  assert.equal(getPageSettingsImageFieldPath('cafe', 'hero', 'productImage'), null);
});

test('file selection accepts JPEG, PNG, and WebP and enforces the 5 MiB client boundary', () => {
  const jpeg = new File([Buffer.from([1])], 'photo.jpg', { type: 'image/jpeg' });
  const png = new File([Buffer.from([1])], 'photo.png', { type: 'image/png' });
  const webp = new File([Buffer.from([1])], 'photo.webp', { type: '' });
  assert.equal(validatePageSettingsImageFile(jpeg).valid, true);
  assert.equal(validatePageSettingsImageFile(png).valid, true);
  assert.deepEqual(validatePageSettingsImageFile(webp), { valid: true, mimeType: 'image/webp' });
  assert.match(validatePageSettingsImageFile(new File([], 'empty.png', { type: 'image/png' })).error, /non-empty/);
  assert.match(validatePageSettingsImageFile(new File([Buffer.alloc(5 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' })).error, /5 MiB/);
  assert.match(validatePageSettingsImageFile(new File([Buffer.from([1])], 'wrong.gif', { type: 'image/gif' })).error, /JPEG, PNG, or WebP/);
});

test('upload guard prevents duplicate field requests and marks target switches stale', () => {
  const guard = createPageSettingsImageUploadGuard();
  guard.select('home');
  const first = guard.begin('home', 'sections.hero.backgroundImage');
  assert.ok(first);
  assert.equal(guard.begin('home', 'sections.hero.backgroundImage'), null);
  assert.equal(guard.hasPending('home'), true);
  guard.select('about');
  assert.equal(guard.isCurrent(first), false);
  guard.end(first);
  assert.equal(guard.hasPending('home'), false);
});

test('reset values come from the existing target defaults and leave other editing contracts intact', () => {
  const defaults = createInitialContentForTarget('our-pod');
  assert.equal(defaults.sections.stepInside.images.length, 2);
  assert.equal(typeof defaults.sections.stepInside.images[1].image, 'string');
  assert.equal(createInitialContentForTarget('home').sections.hero.backgroundImage.length > 0, true);
});
