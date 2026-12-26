'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');
const {
  attachClientErrorHandler,
  attachPoolErrorHandler,
  isDatabaseUnavailableError,
} = require('../src/shared/db/databaseLifecycle');
const errorMiddleware = require('../src/shared/http/errorMiddleware');

test('pool connection errors are observed without an uncaught EventEmitter error', () => {
  const pool = new EventEmitter();
  const state = attachPoolErrorHandler(pool, 'Test');
  pool.emit('error', Object.assign(new Error('Connection terminated unexpectedly'), { code: '57P01' }));
  assert.equal(state.available, false);
  assert.equal(state.lastErrorCode, '57P01');
  pool.emit('connect');
  assert.equal(state.available, true);
});

test('direct client errors have a listener and do not crash the process', () => {
  const client = new EventEmitter();
  assert.equal(attachClientErrorHandler(client, 'Test'), client);
  assert.doesNotThrow(() => client.emit('error', new Error('Connection terminated unexpectedly')));
});

test('only transient connection failures are classified as temporarily unavailable', () => {
  assert.equal(isDatabaseUnavailableError(Object.assign(new Error('Connection terminated unexpectedly'), { code: 'XX000' })), true);
  assert.equal(isDatabaseUnavailableError(Object.assign(new Error('syntax error'), { code: '42601' })), false);
});

test('transient database failures become safe HTTP 503 responses', () => {
  const response = {
    headersSent: false,
    statusCode: null,
    headers: {},
    set(name, value) { this.headers[name] = value; return this; },
    status(value) { this.statusCode = value; return this; },
    json(value) { this.body = value; },
  };
  errorMiddleware(Object.assign(new Error('connectionString=must-not-leak'), { code: 'ECONNRESET' }), {}, response, () => {});
  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.body, { success: false, message: 'Database temporarily unavailable. Please try again.' });
});
