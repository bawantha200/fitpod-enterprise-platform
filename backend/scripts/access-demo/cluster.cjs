'use strict';
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

function requireState(ok, code) {
  if (!ok) throw Object.assign(Error(code), { code });
}

module.exports = async function cluster({ dir, port, marker, stop, verify }) {
  const host = '127.0.0.1';
  requireState(port > 1024 && port !== 5432 && fs.realpathSync(dir) === dir, 'UNSAFE_CLUSTER');
  function run(name, args, allowed = [0]) {
    const file = path.join('C:/Program Files/PostgreSQL/18/bin', name + '.exe');
    const result = spawnSync(file, args, { windowsHide: true, encoding: 'utf8', timeout: 75000,
      stdio: name === 'postgres' ? ['ignore', 'pipe', 'ignore'] : 'ignore' });
    requireState(allowed.includes(result.status), name.toUpperCase() + '_FAILED');
    return result;
  }
  for (const [name, expected] of Object.entries({
    port: String(port), listen_addresses: host, cluster_name: marker, data_directory: dir
  })) {
    const value = run('postgres', ['-D', dir, '-C', name]).stdout.trim();
    requireState((name === 'data_directory' ? path.resolve(value) : value) === expected, 'CLUSTER_CONFIG_MISMATCH');
  }
  const file = path.join(dir, 'postmaster.pid');
  function identity(live) {
    requireState(fs.lstatSync(file).isFile(), 'UNSAFE_PID_FILE');
    const raw = fs.readFileSync(file, 'utf8');
    const [pid, data, started, number, , address] = raw.split(/\r?\n/);
    requireState(/^[1-9]\d*$/.test(pid) && path.resolve(data) === dir && /^\d+$/.test(started)
      && number === String(port) && address === host, 'PID_IDENTITY_MISMATCH');
    let exists = true;
    try { process.kill(Number(pid), 0); }
    catch (error) {
      if (error.code !== 'ESRCH') throw error;
      exists = false;
    }
    requireState(exists === live, 'PID_PROCESS_CONFLICT');
    return { raw, started };
  }
  const running = () => run('pg_ctl', ['-D', dir, 'status'], [0, 3]).status === 0;
  const ready = () => run('pg_isready', ['-h', host, '-p', String(port), '-U', 'fitpod_booking_v4',
    '-d', 'postgres', '-t', '2'], [0, 1, 2]).status;
  if (!running()) {
    requireState(!stop && ready() === 2, 'CHECK_CLUSTER_AND_PORT');
    const probe = net.createServer(socket => socket.destroy()).listen(port, host);
    await once(probe, 'listening');
    try {
      if (fs.existsSync(file)) {
        const { raw } = identity(false);
        requireState(!running() && identity(false).raw === raw, 'PID_CHANGED');
        // PostgreSQL itself performs the final lock-file arbitration. Never unlink a PID here.
        fs.writeFileSync(file + '.stale-' + randomUUID(), raw, { flag: 'wx' });
      }
    } finally { await new Promise(resolve => probe.close(resolve)); }
    run('pg_ctl', ['-D', dir, '-l', path.join(path.dirname(dir), 'postgres.log'), '-w', 'start']);
  }
  requireState(running() && ready() === 0, 'DATABASE_NOT_READY');
  const current = identity(true);
  await verify(current.started);
  requireState(identity(true).raw === current.raw, 'PID_CHANGED');
  if (stop) run('pg_ctl', ['-D', dir, '-m', 'smart', '-w', 'stop']);
};
