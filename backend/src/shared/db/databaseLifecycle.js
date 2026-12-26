'use strict';

const TRANSIENT_SQLSTATE = new Set([
  '08000', '08001', '08003', '08004', '08006', '08007', '08P01',
  '53300', '57P01', '57P02', '57P03',
]);
const TRANSIENT_NODE_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'ENOTFOUND', 'ETIMEDOUT']);

function isDatabaseUnavailableError(error) {
  if (!error) return false;
  if (TRANSIENT_SQLSTATE.has(error.code) || TRANSIENT_NODE_CODES.has(error.code)) return true;
  return /(?:connection terminated unexpectedly|server closed the connection unexpectedly|connection terminated|client has encountered a connection error|terminating connection due to administrator command)/i.test(error.message || '');
}

function attachPoolErrorHandler(pool, label) {
  const state = { available: true, lastErrorAt: null, lastErrorCode: null };
  pool.on('connect', () => { state.available = true; });
  pool.on('error', error => {
    state.available = false;
    state.lastErrorAt = new Date().toISOString();
    state.lastErrorCode = error?.code || 'DATABASE_CONNECTION_ERROR';
    console.error(`${label} database connection error`, { code: state.lastErrorCode });
  });
  return state;
}

function attachClientErrorHandler(client, label) {
  client.on('error', error => {
    // pg emits Client errors asynchronously. The listener prevents an
    // EventEmitter crash; the in-flight operation still rejects normally.
    console.error(`${label} database client error`, { code: error?.code || 'DATABASE_CONNECTION_ERROR' });
  });
  return client;
}

function databaseUnavailableResponseError() {
  const error = new Error('Database temporarily unavailable. Please try again.');
  error.statusCode = 503;
  error.code = 'DATABASE_UNAVAILABLE';
  return error;
}

module.exports = {
  attachClientErrorHandler,
  attachPoolErrorHandler,
  databaseUnavailableResponseError,
  isDatabaseUnavailableError,
};
