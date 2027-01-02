'use strict';

const { Pool } = require('pg');
const { verify, check } = require('./isolatedIntegration');
const { createProvider } = require('./smartLockProvider');
const { runMockStep } = require('./accessRepository');

function createWorker({ port, password, mock, interval = 1000, report = console.warn }) {
  check(port);
  if (typeof password !== 'string' || !password || !Number.isInteger(interval) ||
      interval < 100 || interval > 60000) throw Error('INVALID_WORKER_SETTINGS');
  const provider = createProvider({ ...mock, isolated: true, provider: 'mock' });
  const user = 'fitpod_access_worker';
  const pool = new Pool({ host: '127.0.0.1', port, database: 'postgres', user, password,
    ssl: false, max: 1, connectionTimeoutMillis: 3000, statement_timeout: 5000 });
  pool.on('error', () => report('WORKER_CONNECTION_ERROR'));
  let timer, active, closing, running = false, failures = 0;

  async function step() {
    check(port);
    if (process.env.FITPOD_LOCAL_PAUSE_JOBS === 'true') return 'PAUSED';
    const client = await pool.connect();
    try {
      await verify(client, port, user);
      const state = await runMockStep(client, provider);
      if (state === 'REVIEW_REQUIRED') report(state);
      return state;
    } finally { client.release(); }
  }

  function runOnce() {
    if (closing) throw Error('WORKER_STOPPED');
    if (!active) active = step().finally(() => { active = null; });
    return active;
  }

  async function poll() {
    try { await runOnce(); failures = 0; }
    catch {
      report('WORKER_STEP_FAILED');
      if (++failures >= 5) {
        running = false;
        report('REVIEW_REQUIRED');
        return;
      }
    }
    if (!closing) timer = setTimeout(poll, Math.min(60000, interval * 2 ** failures));
  }

  function start() {
    if (running || closing) throw Error('INVALID_WORKER_STATE');
    running = true;
    failures = 0;
    void poll();
  }

  function stop() {
    clearTimeout(timer);
    closing ??= Promise.resolve(active).catch(() => {}).then(() => pool.end());
    return closing;
  }

  return { start, stop, runOnce, provider };
}

module.exports = { createWorker };
