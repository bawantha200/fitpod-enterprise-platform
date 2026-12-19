const { createHash, randomBytes } = require('node:crypto');

const BROWSER_PROTOCOL = 'browser-v1';
const TAB_PROTOCOL = 'tab-v1';
const BROWSER_AUDIENCE = 'fitpod-admin-browser';
const BROWSER_COOKIE = '__Host-fitpod-admin-browser-refresh';

function browserRefreshDigest(credential) {
  return createHash('sha256').update('fitpod-admin-browser-refresh-v1\0').update(credential).digest();
}

function newBrowserCredential() {
  return 'v1.' + randomBytes(32).toString('base64url');
}

function isBrowserCredential(credential) {
  if (typeof credential !== 'string' || credential.length !== 46 || !/^v1\.[A-Za-z0-9_-]+$/.test(credential)) return false;
  const encoded = credential.slice(3);
  return Buffer.from(encoded, 'base64url').toString('base64url') === encoded;
}

module.exports = { BROWSER_PROTOCOL, TAB_PROTOCOL, BROWSER_AUDIENCE, BROWSER_COOKIE,
  browserRefreshDigest, newBrowserCredential, isBrowserCredential };
