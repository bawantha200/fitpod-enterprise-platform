import assert from 'node:assert/strict';
import test from 'node:test';
import { renderGoogleAttempt } from '../src/customer/auth/googleIdentityClient.js';

const nonce = 'A'.repeat(43);
const nonceProof = 'B'.repeat(43);

test('the official popup uses the backend nonce and delivers a bound credential exactly once', () => {
  let options;
  let button;
  let current = true;
  const events = [];
  const element = { clientWidth: 320 };
  renderGoogleAttempt({
    sdk: { initialize: value => { options = value; }, renderButton: (target, value) => {
      assert.equal(target, element);
      button = value;
    } }, element, clientId: 'fixture.apps.googleusercontent.com', challenge: { nonce, nonceProof },
    state: 'current-button', current: () => current, onSelect: () => events.push('selected'),
    onCredential: (...args) => events.push(args),
  });
  assert.equal(options.ux_mode, 'popup');
  assert.equal(options.auto_select, false);
  assert.equal(options.nonce, nonce);
  assert.equal(JSON.stringify(options).includes(nonceProof), false);
  assert.equal(button.locale, 'en');
  assert.equal(button.text, 'continue_with');
  assert.equal(button.theme, 'outline');
  assert.equal(button.shape, 'pill');
  assert.equal(button.size, 'large');
  assert.equal(button.width, 320);
  options.callback({ state: 'current-button', credential: 'before-click' });
  button.click_listener();
  button.click_listener();
  options.callback({ state: 'previous-button', credential: 'stale' });
  options.callback({ state: 'current-button', credential: 'fixture-token' });
  options.callback({ state: 'current-button', credential: 'duplicate' });
  current = false;
  options.callback({ state: 'current-button', credential: 'after-cancel' });
  assert.deepEqual(events, ['selected', ['fixture-token', nonceProof]]);
});

test('resizing updates the official control without reissuing the challenge', t => {
  const original = globalThis.ResizeObserver;
  t.after(() => { globalThis.ResizeObserver = original; });
  let resize;
  let stopped = false;
  globalThis.ResizeObserver = class {
    constructor(callback) { resize = callback; }
    observe() {}
    disconnect() { stopped = true; }
  };
  const element = { clientWidth: 254 };
  const widths = [];
  let initializations = 0;
  const stop = renderGoogleAttempt({ element, challenge: { nonce, nonceProof }, current: () => true,
    sdk: { initialize() { initializations++; }, renderButton(_, options) { widths.push(options.width); } } });
  resize();
  element.clientWidth = 560;
  resize();
  stop();
  assert.deepEqual(widths, [254,400]);
  assert.equal(initializations, 1);
  assert.equal(stopped, true);
});

test('an invalid challenge never initializes Google Identity Services', () => {
  assert.throws(() => renderGoogleAttempt({ challenge: { nonce, nonceProof: nonce } }), /challenge is invalid/);
});
