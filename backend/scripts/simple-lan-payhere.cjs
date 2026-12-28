'use strict';

const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { createInterface } = require('node:readline');
const { SANDBOX_NOTIFY_PATH } = require('../src/modules/payments/services/payhereService');
const { CALLBACK_HOST, CALLBACK_PORT, FORM_TYPE, PROBE_HEADER, startIntake } = require('./sandbox-callback-intake.cjs');

const upstream = `http://${CALLBACK_HOST}:${CALLBACK_PORT}`;
const retryMs = 30_000;

function loopbackOrigin(value) {
  if (typeof value !== 'string') return null;
  const url = URL.parse(value.includes('://') ? value : `http://${value}`);
  if (url?.protocol !== 'http:' || url.hostname !== CALLBACK_HOST || !url.port || url.href !== `${url.origin}/`) return null;
  return url.origin;
}

function tunnelUrl(tunnel) {
  if (tunnel?.proto !== 'https' || tunnel.config?.inspect !== false ||
      loopbackOrigin(tunnel.config.addr) !== upstream || typeof tunnel.public_url !== 'string') return null;
  const url = URL.parse(tunnel.public_url);
  if (url?.protocol !== 'https:' || url.href !== `${url.origin}/` || url.port ||
      !/^[-\w]+\.(?:ngrok-free\.(?:app|dev)|ngrok\.(?:app|dev|io))$/.test(url.hostname)) return null;
  return `${url.origin}${SANDBOX_NOTIFY_PATH}`;
}

async function discoverTunnel(origin) {
  const response = await fetch(new URL('/api/tunnels', origin), {
    redirect: 'error', signal: AbortSignal.timeout(1500),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  const { tunnels } = await response.json();
  const urls = Array.isArray(tunnels) ? tunnels.map(tunnelUrl).filter(Boolean) : [];
  return urls.length === 1 ? urls[0] : null;
}

async function verifyTunnel(url, probe) {
  const response = await fetch(url, {
    method: 'POST',
    body: '',
    headers: {
      'content-type': FORM_TYPE,
      'ngrok-skip-browser-warning': 'true',
      [PROBE_HEADER]: probe.request,
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(3000),
  });
  await response.body?.cancel();
  return response.status === 400 && response.headers.get(PROBE_HEADER) === probe.response;
}

function ngrokEnvironment(env) {
  // The agent only needs the OS environment and its own credentials/config discovery.
  return Object.fromEntries(Object.entries(env).filter(([key]) =>
    /^(?:path|pathext|systemroot|windir|localappdata|appdata|userprofile|home|xdg_config_home|temp|tmp|tmpdir|ngrok_authtoken|https?_proxy|no_proxy)$/i.test(key)));
}

function agentError(line) {
  if (/ERR_NGROK_(?:105|106|107|4018)\b/.test(line)) return 'authenticate ngrok with your personal account';
  if (/ERR_NGROK_(?:108|334)\b/.test(line)) return 'ngrok account or endpoint is already in use';
  return null;
}

function createSimpleLanPayhere({ listen = startIntake, spawnAgent = spawn, discover = discoverTunnel, verify = verifyTunnel,
  report = console.log, retry = retryMs } = {}) {
  const probe = { request: randomBytes(24).toString('hex'), response: randomBytes(24).toString('hex') };
  let listener;
  let agent;
  let stopped = false;
  let lastReport;
  let timer;
  let starting;

  function status(reason) {
    if (lastReport === reason) return;
    lastReport = reason;
    if (reason) report(`PayHere sandbox unavailable (${reason}). Customer API development can continue.`);
    else {
      report('ngrok HTTPS tunnel ready');
      report('PayHere sandbox ready');
    }
  }

  async function getNotifyUrl() {
    const current = agent;
    if (stopped || !listener?.listening || !current) return null;
    if (!current.verification) {
      current.verification = (async () => {
        const origin = current.apiOrigin;
        const url = await discover(origin).catch(() => null);
        const matches = url && await verify(url, probe).catch(() => false);
        if (stopped || agent !== current || current.apiOrigin !== origin || !listener?.listening) return null;
        if (matches) status(null);
        else if (url) status('HTTPS endpoint could not reach this callback listener');
        else if (!current.failure && lastReport !== undefined) status('waiting for the correct ngrok HTTPS endpoint');
        return matches ? url : null;
      })().finally(() => { current.verification = null; });
    }
    return current.verification;
  }

  function startAgent() {
    const child = spawnAgent('ngrok', ['http', upstream, '--url=https://', '--inspect=false',
      '--log=stdout', '--log-format=json', '--log-level=info'], {
      env: ngrokEnvironment(process.env), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    const current = { child, apiOrigin: 'http://127.0.0.1:4040', verification: null, failure: null };
    agent = current;
    for (const input of [child.stdout, child.stderr]) {
      const lines = createInterface({ input });
      lines.on('line', line => {
        if (stopped || agent !== current) return;
        const failure = agentError(line);
        if (failure) {
          current.failure = failure;
          status(failure);
        }
        let event;
        try { event = JSON.parse(line); } catch { return; }
        if (event.msg === 'starting web service') {
          current.apiOrigin = loopbackOrigin(event.addr) || current.apiOrigin;
        } else if (event.msg === 'session closed' || event.msg === 'reconnecting session') {
          status('ngrok is reconnecting');
        } else if (event.msg === 'started tunnel' || event.msg === 'client session established') {
          current.failure = null;
          void getNotifyUrl();
        }
      });
    }
    child.on('error', error => {
      current.failure = error.code === 'ENOENT' ? 'install ngrok and make it available on PATH' : 'ngrok failed to start';
      if (!stopped && agent === current) status(current.failure);
    });
    child.on('close', () => {
      if (agent !== current) return;
      agent = null;
      if (!stopped) status(current.failure || 'ngrok agent stopped');
    });
    return child;
  }

  async function refresh() {
    if (stopped) return;
    if (!listener) {
      try {
        listener = await listen({ settle: true, probe });
      } catch (error) {
        status(error.code === 'EADDRINUSE' ? `callback port ${CALLBACK_PORT} is already in use`
          : error.code === 'PAYHERE_CONFIG' ? 'check the sandbox merchant configuration'
            : 'callback listener failed its startup checks');
        return;
      }
    }
    if (stopped) return;
    if (!agent) {
      if (lastReport === undefined) status('waiting for the ngrok HTTPS endpoint');
      startAgent();
    } else if (lastReport !== null) {
      await getNotifyUrl();
    }
  }

  function schedule() {
    starting = refresh().catch(() => status('ngrok failed to start')).finally(() => {
      if (!stopped) {
        timer = setTimeout(schedule, retry);
        timer.unref();
      }
    });
    return starting;
  }

  const killAgent = () => agent?.child.kill();
  return {
    start() {
      if (starting || stopped) return starting;
      process.once('exit', killAgent);
      return schedule();
    },
    getNotifyUrl,
    isReady: () => !stopped && Boolean(agent && listener?.listening && lastReport === null),
    async stop() {
      stopped = true;
      clearTimeout(timer);
      const child = agent?.child;
      const closed = child && new Promise(resolve => child.once('close', resolve));
      killAgent();
      process.removeListener('exit', killAgent);
      await starting;
      await Promise.all([closed, listener?.listening && new Promise(resolve => listener.close(resolve))]);
    },
  };
}

module.exports = { createSimpleLanPayhere, discoverTunnel, ngrokEnvironment, tunnelUrl, verifyTunnel };
