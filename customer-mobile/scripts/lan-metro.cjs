'use strict';

const https = require('node:https');
const http = require('node:http');
const net = require('node:net');
const tls = require('node:tls');
const { once } = require('node:events');
const { readLanTls, localSubnet } = require('../../scripts/lan-development.cjs');

function checkBackend(lan, ca) {
  return new Promise((resolve, reject) => {
    const transport = lan.simple ? http : https;
    const request = transport.get(lan.api + '/health', {
      ca, rejectUnauthorized: true, timeout: 4000, agent: false,
    }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => {
        body += chunk;
        if (body.length > 256) request.destroy(new Error('Unexpected health response.'));
      });
      response.on('error', reject);
      response.on('end', () => {
        if (response.statusCode === 200 && body === '{"success":true}' &&
            (!lan.simple || response.headers['x-fitpod-lan-mode'] === 'simple')) resolve();
        else reject(new Error('Unexpected health response.'));
      });
    });
    request.on('timeout', () => request.destroy(new Error('Backend timeout.')));
    request.on('error', reject);
  });
}

// A passive diagnostic for the development relay. Only fixed route names and
// status codes are printable. Never log raw headers, query strings or bodies.
function traceMetro(socket, metro, trace) {
  const routes = new Set(['/', '/status', '/index.bundle', '/hot', '/message', '/symbolicate']);
  const requests = [];
  let upgraded = false;
  socket.on('data', chunk => {
    if (upgraded) return;
    const line = chunk.toString('latin1', 0, 512).split('\r\n', 1)[0];
    const match = /^(GET|HEAD|POST) ([^ ?]+)(?:\?[^ ]*)? HTTP\/1\.[01]$/.exec(line);
    if (!match) return;
    const route = routes.has(match[2]) ? match[2] : 'other';
    const request = `${match[1]} ${route}`;
    requests.push(request);
    trace(request);
  });
  metro.on('data', chunk => {
    if (upgraded) return;
    const match = /^HTTP\/1\.[01] (\d{3}) /.exec(chunk.toString('latin1', 0, 32));
    if (!match) return;
    const status = Number(match[1]);
    upgraded = status === 101;
    const label = upgraded ? ' WebSocket upgrade' : status >= 300 && status < 400 ? ' redirect' : '';
    trace(`${requests.shift() || 'response'} ${status}${label}`);
  });
  metro.on('error', error => trace(`upstream failure ${error.code || 'unknown'}`));
}

// Expo's --lan binds every interface. Publish only the selected address and keep
// the Metro HTTP and WebSocket streams on the selected interface.
function createMetroRelay(credentials, port, allowAddress, trace) {
  const forward = socket => {
    if (allowAddress && !allowAddress(socket.remoteAddress)) {
      trace?.('connection rejected outside selected subnet');
      return socket.destroy();
    }
    trace?.(socket.remoteAddress === socket.localAddress ? 'local connection' : 'LAN connection');
    const metro = net.connect(port, '127.0.0.1');
    if (trace) traceMetro(socket, metro, trace);
    socket.on('error', () => metro.destroy());
    metro.on('error', () => socket.destroy());
    socket.on('close', () => metro.destroy());
    metro.on('close', () => socket.destroy());
    socket.pipe(metro).pipe(socket);
  };
  const relay = credentials ? tls.createServer(credentials, forward) : net.createServer(forward);
  // Native WebSockets and incomplete TLS handshakes can outlive server.close().
  const connections = new Set();
  relay.on('connection', socket => {
    connections.add(socket);
    socket.once('close', () => connections.delete(socket));
  });
  relay.stop = () => {
    if (relay.listening) relay.close();
    for (const socket of connections) socket.destroy();
  };
  return relay;
}

async function startLanMetro(lan, env, trace) {
  const credentials = lan.simple ? null : readLanTls(lan);
  try {
    await checkBackend(lan, credentials?.ca);
  } catch {
    const command = lan.simple ? 'dev:lan' : 'dev:lan:secure';
    throw new Error(`LAN backend unavailable or profile mismatch. Start npm run ${command} and check Wi-Fi and the firewall.`);
  }
  const relay = createMetroRelay(credentials, 8099, lan.simple ? localSubnet(lan) : undefined, trace);
  relay.listen(8098, lan.address);
  try {
    await once(relay, 'listening');
  } catch (error) {
    if (error.code === 'EADDRINUSE') {
      throw new Error(`Metro relay port 8098 is occupied on ${lan.address}. Stop the existing launcher and retry.`);
    }
    throw error;
  }
  Object.assign(env, {
    EXPO_PUBLIC_API_URL: lan.api,
    EXPO_PUBLIC_FITPOD_PROFILE: lan.simple ? 'lan' : 'lan-secure',
    EXPO_PUBLIC_FITPOD_LAN_METRO_URL: lan.simple ? lan.metro : '',
    EXPO_PUBLIC_ALLOW_INSECURE_DEV_LAN: 'false',
    EXPO_PACKAGER_PROXY_URL: lan.metro,
    REACT_NATIVE_PACKAGER_HOSTNAME: lan.address,
    EXPO_OFFLINE: '1',
  });
  const label = lan.simple ? 'Simple LAN (HTTP, test data only)' : 'Secure LAN (HTTPS)';
  console.log(`${label} | ${lan.name} | Metro ${lan.metro} | Customer ${lan.api} | Backend health OK`);
  return relay;
}

async function waitForMetro(lan, relay) {
  // Expo can spend time building its file map after the relay has bound 8098.
  const deadline = Date.now() + 120000;
  while (relay.listening && Date.now() < deadline) {
    try {
      const response = await fetch('http://127.0.0.1:8099/status', {
        redirect: 'error', signal: AbortSignal.timeout(2000),
      });
      if (response.ok && await response.text() === 'packager-status:running') {
        console.log(`Metro ready | Open ${lan.metro} in the FitPod development client.`);
        return;
      }
    } catch {
      // The loopback listener is still starting.
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error('Metro did not start on loopback port 8099. Check the Expo output and port ownership.');
}

module.exports = { checkBackend, createMetroRelay, startLanMetro, waitForMetro };
