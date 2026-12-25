const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeApiUrl, resolveApiBaseUrl } = require('../src/config/apiUrl.cjs');

test('Expo Web defaults to the secure local backend URL', () => {
  assert.equal(resolveApiBaseUrl({ platform: 'web' }), 'https://localhost:5001/api');
});

test('native startup requires an explicitly configured HTTPS API endpoint', () => {
  assert.throws(() => resolveApiBaseUrl({ platform: 'android' }), /approved HTTPS API URL/);
  assert.throws(() => resolveApiBaseUrl({ platform: 'ios' }), /approved HTTPS API URL/);
});

test('configured HTTPS URLs receive the API suffix when missing', () => {
  assert.equal(normalizeApiUrl('https://api.example.test'), 'https://api.example.test/api');
  assert.equal(normalizeApiUrl('https://api.example.test/v2/'), 'https://api.example.test/v2/api');
  assert.equal(normalizeApiUrl('https://localhost:5001/api/'), 'https://localhost:5001/api');
});

test('insecure, malformed, credential-bearing, query, and fragment URLs are rejected', () => {
  for (const value of [
    'http://localhost:5000/api',
    'not a URL',
    'https://user:password@api.example.test/api',
    'https://api.example.test/api?mode=local',
    'https://api.example.test/api#fragment',
  ]) {
    assert.throws(() => normalizeApiUrl(value), /EXPO_PUBLIC_API_URL/);
  }
});

test('a configured HTTP URL cannot replace the safe Expo Web default', () => {
  assert.throws(
    () => resolveApiBaseUrl({ configuredUrl: 'http://localhost:5000/api', platform: 'web' }),
    /must use HTTPS/,
  );
});
