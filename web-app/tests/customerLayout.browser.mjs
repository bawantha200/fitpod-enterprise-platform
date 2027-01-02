import { profileResponse, sessionMarker } from './fixtures/customerSession.mjs';
// Run from web-app with FITPOD_CHROME_BINARY set. Output is kept outside the application.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';
import { createServer, preview } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { newBookingFixture, tomorrow, state } from './fixtures/newBooking.mjs';
import { confirmationFixture, checkConfirmation, success } from './fixtures/confirmation.mjs';
import { groupFixture, dashboard, testGroups } from './fixtures/group.mjs';
import { bookingFixture } from './fixtures/customerBookings.mjs';
import { createPublicExperienceFixture } from './fixtures/publicExperience.mjs';

const [output, target = 'dev', profileName = 'slow', widthText = '390', only] = process.argv.slice(2);
if (!output || !process.env.FITPOD_CHROME_BINARY) throw Error('Specify an output directory and FITPOD_CHROME_BINARY');
const slow = profileName !== 'cold';
const width = Number(widthText);
const height = width < 768 ? 844 : 1000;
const routes = {
  login: '/login', home: '/customer/home', bookings: '/customer/bookings',
  detail: '/customer/bookings/a50cd280-3430-4652-bbaa-a02eb8cf4c36', wallet: '/wallet',
};
if (only === 'group') routes.group = dashboard;
if (only === 'success') routes.success = success;
if (only === 'new') routes.new = '/customer/booking/new';
const directory = join(output, target + '-' + profileName + '-' + width);
const temp = await mkdtemp(join(tmpdir(), 'fitpod-render-'));
await mkdir(directory, { recursive: true });
let apiCalls = [];
let datedApi;
const publicExperience = ['public', 'auth-layout'].includes(only) ? createPublicExperienceFixture() : null;
const cleanupDated = [];
function fixtures(server) {
  server.middlewares.use(async (req, res, next) => {
    if (publicExperience && req.url.startsWith('/api/')) return publicExperience.respond(req, res);
    if (req.url.split('?')[0] === '/api/auth/profile') return profileResponse(req, res, 'fixture-owner');
    const path = req.url.split('?')[0];
    if (!path.startsWith('/api/')) return next();
    apiCalls.push(path);
    if (datedApi) return datedApi(req,res,path);
    if (slow) await wait(path === '/api/pods' ? 950 : 650);
    if (only === 'group') return groupFixture(req,res,path);
    if (only === 'success' && (path.startsWith('/api/bookings/') && path !== '/api/bookings/durations' || path.startsWith('/api/group-bookings/'))) {
      return confirmationFixture(req,res,path);
    }
    if (only === 'new') return newBookingFixture(req,res,path);
    if (profileName === 'offline') {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false }));
    }
    if (path.startsWith('/api/bookings/') && !path.endsWith('/durations') || path.startsWith('/api/group-bookings/')) {
      return bookingFixture(req, res, path);
    }
    const data = {
      '/api/auth/login': { token: sessionMarker, user: { id:'fixture-owner', name: 'Fixture Customer', userType: 'CUSTOMER' } },
      '/api/banners/active': { title: 'Find your rhythm.', image_url: '/fixture-banner.svg' },
      '/api/pods': [{ id: 'test', name: 'FitPod Private Fitness Pod', location: 'Colombo' }],
      '/api/bookings/durations': [60,90,120,150,180].map(durationMinutes => ({ durationMinutes })),
      '/api/wallet': { balance: 3500 },
      '/api/wallet/transactions': { transactions: [{ id: 'sample', title: 'Wallet top-up', type: 'credit',
        status: 'success', createdAt: '2026-12-18T08:00:00Z', amount: 500, balanceAfter: 3500 }] },
    }[path];
    res.writeHead(data ? 200 : 404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ success: !!data, data }));
  });
  server.middlewares.use('/fixture-banner.svg', async (_,res) => {
    if (slow) await wait(450);
    res.setHeader('Content-Type','image/svg+xml');
    res.end('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="390"><rect width="900" height="390" fill="#383d2f"/></svg>');
  });
}

// The observer runs before the application, including during hard refresh.
function instrument(marker) {
  if (location.pathname !== '/login') {
    localStorage.setItem('fitpod_token', marker);
    localStorage.setItem('fitpod_user', JSON.stringify({ id:'fixture-owner', name: 'Fixture Customer', userType: 'CUSTOMER' }));
  }
  const shifts = [], frames = [];
  new PerformanceObserver(list => {
    for (const e of list.getEntries()) shifts.push({
      ms: Math.round(e.startTime), score: e.value, input: e.hadRecentInput,
      sources: e.sources.map(s => [s.node?.className?.toString()?.slice(0,80) || s.node?.nodeName, s.previousRect.toJSON(), s.currentRect.toJSON()]),
    });
  }).observe({ type: 'layout-shift', buffered: true });
  let previous;
  function sample() {
    const shell = document.querySelector('.customer-shell,main:has(#login-email)');
    if (shell) {
      const rect = selector => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return [r.x, r.y, r.width, r.height].map(Math.round);
      };
      const info = { route: location.pathname, width: innerWidth, height: innerHeight, shell: shell.className,
        header: rect('.gb header,.bc header,.phone-header,.bk-head,.cp-bar,main:has(#login-email) section'),
        nav: rect('nav[aria-label=Customer]'), main: rect('.gb,.bc,.nb-date,.phone-hero,.bk-summary,.phone-balance,.cp-clock,#login-email'),
        margin: getComputedStyle(document.body).margin, font: getComputedStyle(shell).fontFamily,
        sizing: getComputedStyle(shell).boxSizing, styles: document.fonts.status };
      const signature = JSON.stringify(info);
      if (previous !== signature) {
        previous = signature;
        frames.push({ ms: Math.round(performance.now()), ...info });
      }
    }
    requestAnimationFrame(sample);
  }
  requestAnimationFrame(sample);
  window.renderReport = () => ({ shifts, frames, paints: performance.getEntriesByType('paint').map(p => [p.name,p.startTime]),
    fonts: performance.getEntriesByType('resource').filter(e => /fonts\.|woff2/.test(e.name)).map(e => [e.name,e.startTime,e.responseEnd]) });
}

function cls(shifts) {
  let max = 0, first = 0, last = 0, sum = 0;
  for (const { ms, score, input } of shifts) {
    if (input) continue;
    if (!sum || ms - last >= 1000 || ms - first >= 5000) { sum = 0; first = ms; }
    sum += score;
    last = ms;
    max = Math.max(max, sum);
  }
  return max;
}

const config = { configFile: false, envDir: false, cacheDir: join(temp, 'vite-cache'),
  define: {
    'import.meta.env.VITE_API_URL': '"/api"',
    ...(publicExperience ? { 'import.meta.env.VITE_GOOGLE_CLIENT_ID': '"fixture.apps.googleusercontent.com"' } : {}),
  },
  plugins: [react(),tailwindcss(), { name: 'layout-fixtures', configureServer: fixtures, configurePreviewServer: fixtures }],
  server: { host: '127.0.0.1', port: 0, hmr: false }, preview: { host: '127.0.0.1', port: 0 } };
const app = target === 'dev' ? await createServer(config) : await preview(config);
if (target === 'dev') await app.listen();
const origin = 'http://127.0.0.1:' + app.httpServer.address().port;
const browser = spawn(process.env.FITPOD_CHROME_BINARY, ['--headless=new','--disable-background-networking',
  '--no-first-run','--remote-debugging-port=0','--user-data-dir=' + temp, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
let ws;
async function until(fn, message) {
  for (let i = 0; i < 400; i++) {
    const value = await fn();
    if (value) return value;
    await wait(80);
  }
  throw Error(message);
}
try {
  const port = (await until(() => readFile(join(temp, 'DevToolsActivePort'), 'utf8').catch(() => null), 'Chrome startup')).split(/\r?\n/)[0];
  const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  ws = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
  await once(ws, 'open');
  let number = 0, trace = [], done, external = [];
  const calls = new Map();
  function send(method, params = {}) {
    const id = ++number;
    return new Promise((resolve,reject) => {
      calls.set(id,{resolve,reject});
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  ws.onmessage = async ({data}) => {
    const e = JSON.parse(data);
    const call = calls.get(e.id);
    if (call) {
      calls.delete(e.id);
      if (e.error) call.reject(Error(e.error.message)); else call.resolve(e.result);
    } else if (e.method === 'Tracing.dataCollected') trace.push(...e.params.value);
    else if (e.method === 'Tracing.tracingComplete') done();
    else if (e.method === 'Fetch.requestPaused') {
      const { request,requestId } = e.params;
      external.push(request.url);
      if (slow) await wait(1100);
      if (ws.readyState === 1) send('Fetch.continueRequest',{requestId}).catch(() => {});
    }
  };
  const evaluate = async expression => (await send('Runtime.evaluate',{expression,returnByValue:true})).result?.value;
  const size = (width,height) => send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:widthText < 768});
  await send('Page.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled',{cacheDisabled:true});
  await send('Fetch.enable',{patterns:[{urlPattern:'https://fonts.googleapis.com/*'},{urlPattern:'https://fonts.gstatic.com/*'}]});
  if (!publicExperience) await send('Page.addScriptToEvaluateOnNewDocument',{source:'(' + instrument.toString() + ')(' + JSON.stringify(sessionMarker) + ')'});
  await send('Emulation.setTouchEmulationEnabled',{enabled:width<768});
  await size(width,height);
  await send('Emulation.setCPUThrottlingRate',{rate:slow ? 4 : 1});
  if (slow && target !== 'dev') await send('Network.emulateNetworkConditions',
    { offline:false,latency:120,downloadThroughput:625000,uploadThroughput:250000 });
  if (publicExperience) {
    async function checkNewTab(path, expression) {
      const { targetId } = await send('Target.createTarget', { url: origin + path, background: true });
      let peer;
      try {
        const target = await until(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json())
          .find(page => page.id === targetId), 'New customer tab');
        peer = new WebSocket(target.webSocketDebuggerUrl);
        await once(peer, 'open');
        let sequence = 0;
        await until(async () => {
          const id = ++sequence;
          return new Promise(resolve => {
            const receive = event => {
              const answer = JSON.parse(event.data);
              if (answer.id !== id) return;
              peer.removeEventListener('message', receive);
              resolve(answer.result?.result?.value);
            };
            peer.addEventListener('message', receive);
            peer.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
          });
        }, 'Customer session restores in a new tab');
      } finally {
        peer?.close();
        await send('Target.closeTarget', { targetId });
      }
    }
    await publicExperience.check({ origin, send, evaluate, until, directory, checkNewTab, authLayoutOnly: only === 'auth-layout' });
  }
  const ready = async name => until(() => evaluate('location.pathname === ' + JSON.stringify(routes[name]) +
    ' && window.renderReport?.().frames.length && document.querySelector(' + JSON.stringify({
      group:'.gb-timer',success:'.bc-session',new:'.nb-slots button[aria-pressed=true]',login:'#login-email',home:'.phone-home,.cp-home',bookings:'.bk-card,.bk-empty',detail:'.bk-pass,.bk-details [role=alert]',wallet:'.portal-wallet',
    }[name]) + ') !== null').catch(() => false), name + ' did not render');
  async function measure(name, action) {
    trace = []; external = []; apiCalls = [];
    await send('Tracing.start',{categories:'devtools.timeline,loading,blink.user_timing,disabled-by-default-devtools.screenshot',transferMode:'ReportEvents'});
    await action();
    if (name !== 'journey') await ready(name);
    await wait(slow ? 3500 : 1400);
    const report = await evaluate('window.renderReport()');
    const final = await send('Page.captureScreenshot',{format:'jpeg',quality:82});
    const complete = new Promise(r => { done = r; });
    await send('Tracing.end');
    await complete;
    const shots = trace.filter(e => e.name === 'Screenshot' && (e.args.snapshot || e.args.data?.snapshot));
    const snapshots = shots.map(s => ({ts:s.ts,data:s.args.snapshot || s.args.data.snapshot}));
    const file = join(directory,name);
    const result = { ...report, cls:cls(report.shifts), external, apiCalls, screenshots:snapshots.map(s=>s.ts) };
    console.log(name, result.cls.toFixed(5), report.frames.length, shots.length, external.length, report.frames[0]?.margin, report.frames.at(-1)?.margin);
    await writeFile(file+'.trace.json.gz',gzipSync(JSON.stringify({traceEvents:trace})));
    await writeFile(file+'.json',JSON.stringify(result,null,2));
    await writeFile(file+'.jpg',Buffer.from(final.data,'base64'));
    await writeFile(file+'.film.json',JSON.stringify(snapshots));
    const wrongFrame = report.frames.some(f => f.margin !== '0px' || f.sizing !== 'border-box' ||
      (f.shell.includes('customer-shell') && f.shell.includes('cp-phone') !==
        (f.width < 768 || (width < 768 && f.height <= 500 && f.width <= 960))));
    if (wrongFrame || result.cls > 0.1 || !shots.length || !report.frames.length) {
      console.error('Layout regression:', name, { wrongFrame, cls: result.cls, frames: shots.length });
      process.exitCode = 1;
    }
  }
  if (only === 'journey') {
    await send('Page.navigate',{url:origin+routes.login});
    await ready('login');
    await wait(1000);
    const next = async (name, selector) => {
      if (selector) {
        const point = await evaluate(`(() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          el.scrollIntoView({block:'center',behavior:'instant'});
          const r = el.getBoundingClientRect();
          return {x:r.x+r.width/2,y:r.y+r.height/2};
        })()`);
        for (const type of ['mousePressed','mouseReleased']) {
          await send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
        }
      }
      await ready(name);
      await wait(1400);
    };
    await measure('journey', async () => {
      await evaluate(`(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        for (const [id,value] of [['login-email','test@example.invalid'],['login-password','dummy']]) {
          const input = document.getElementById(id);
          setter.call(input,value);
          input.dispatchEvent(new Event('input',{bubbles:true}));
        }
        document.querySelector('form').requestSubmit();
      })()`);
      await next('home');
      await next('bookings','nav a[href="/customer/bookings"]');
      await next('detail','.bk-card');
      await evaluate('history.back()');
      await next('bookings');
      await next('home','nav a[href="/customer/home"]');
      await next('wallet','header a[href="/wallet"]');
    });
  }
  if (only === 'dated') {
    const { datedFixture } = await import('./fixtures/datedBooking.mjs');
    await datedFixture({ origin,send,evaluate,until,directory,after:fn=>cleanupDated.push(fn),install:api=>{datedApi=api;} });
  }
  for (const [name, route] of Object.entries(routes)) {
    if (only && !['refresh','rotate',name].includes(only)) continue;
    await send('Page.navigate',{url:'about:blank'});
    await wait(130);
    await send('Network.clearBrowserCache');
    if (only === 'refresh' || only === 'rotate') {
      await send('Page.navigate',{url:origin+route});
      await ready(name);
      await wait(1800);
      if (only === 'refresh') {
        await measure(name, async () => {
          const start = await evaluate('performance.timeOrigin');
          await send('Page.reload',{ignoreCache:true});
          await until(async () => (await evaluate('performance.timeOrigin').catch(()=>0)) > start, 'Reload');
        });
      } else {
        await measure(name, async () => {
          await size(height,width);
          await wait(850);
          await size(width,height);
        });
      }
    } else if (name === 'wallet' && only === 'wallet' && profileName !== 'offline') {
      await measure(name, () => send('Page.navigate',{url:origin+route}));
      const click = async label => {
        await evaluate(`[...document.querySelectorAll('.portal-wallet button')]
          .find(button => button.textContent.trim() === '${label}')?.click() ?? null`);
      };
      await until(() => evaluate("!!document.querySelector('.portal-wallet article')"), 'Wallet activity');
      await until(
        () => evaluate(
          'Boolean(document.querySelector(\'.portal-wallet a[href="/wallet/history"]\'))'
        ),
        'Booking payment history link'
      );
      await until(
        () => evaluate(
          'Boolean(document.querySelector(\'.portal-wallet a[href="/wallet/history?view=topups"]\'))'
        ),
        'Top-up history link'
      );
      for (const path of ['/api/wallet','/api/wallet/transactions']) {
        if (apiCalls.filter(call => call === path).length !== 1) throw Error('Unexpected Wallet request count');
      }
      await click('Transaction history');
      await until(() => evaluate("document.body.innerText.includes('latest 100 transactions')"), 'History limit');
      await evaluate("document.querySelector('.portal-wallet article button').click()");
      await until(() => evaluate("!!document.querySelector('.portal-wallet article dl')"), 'Transaction details');
      if (await evaluate('document.documentElement.scrollWidth > innerWidth')) throw Error('Wallet history overflow');
      const shot = await send('Page.captureScreenshot',{format:'jpeg',quality:88,captureBeyondViewport:true});
      await writeFile(join(directory,'wallet-history.jpg'),Buffer.from(shot.data,'base64'));
      await evaluate(`(() => {
        const select = document.querySelector('.portal-wallet select');
        select.value = 'debit';
        select.dispatchEvent(new Event('change', { bubbles:true }));
      })()`);
      await until(() => evaluate("document.body.innerText.includes('No matching transactions')"), 'Debit filter');
      await click('Clear filters');
      await until(() => evaluate("!!document.querySelector('.portal-wallet article')"), 'Filter reset');
    } else if (name === 'group') {
      await measure(name, () => send('Page.navigate',{url:origin+route}));
      await testGroups({width,send,until,evaluate,origin,directory,slow,size,apiCalls});
    } else if (name === 'success') {
      await measure(name, () => send('Page.navigate',{url:origin+route}));
      await checkConfirmation({width,send,until,evaluate,origin,directory,apiCalls,slow});
    } else if (name === 'new') {
      await measure(name, () => send('Page.navigate',{url:origin+route+'?date='+tomorrow+'&start=1080&length=90'}));
      const capture = async label => {
        const height = await evaluate('document.documentElement.scrollHeight');
        const shot = await send('Page.captureScreenshot',{format:'jpeg',quality:88,captureBeyondViewport:label==='page',
          ...(label==='page' ? {clip:{x:0,y:0,width,height,scale:1}} : {})});
        await writeFile(join(directory,label+'.jpg'),Buffer.from(shot.data,'base64'));
      };
      await capture('page');
      if (apiCalls.filter(p=>p==='/api/bookings/availability').length!==5 || external.length ||
        await evaluate('document.documentElement.scrollWidth>innerWidth')) throw Error('Initial requests or layout');
      if (profileName==='cold') {
        const { runFlow } = await import('./fixtures/newBooking.mjs');
        await runFlow({ evaluate, send, until, capture, state, width, origin });
      }
    } else await measure(name, () => send('Page.navigate',{url:origin+route}));
  }
} finally {
  ws?.close();
  browser.kill();
  await app.close();
  for (const cleanup of cleanupDated) await cleanup();
  await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
