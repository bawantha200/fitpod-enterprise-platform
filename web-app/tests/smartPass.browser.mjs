import { profileResponse, sessionMarker } from './fixtures/customerSession.mjs';
// Run after npm run build against the published application routes. No requests to a real backend or payment gateway.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { preview } from 'vite';


const id = '11223344-aaaa-4444-9999-123456789abc';
const route = '/customer/bookings/' + id;

const temp = await mkdtemp(join(tmpdir(),'fitpod-pass-'));
let state='ACTIVE', disclosures=0;
const code = String(Math.floor(Math.random()*100000)).padStart(6,'0');
const app = await preview({configFile:false,envDir:false,preview:{host:'127.0.0.1',port:0},
  plugins:[{name:'pass-fixtures',configurePreviewServer(server){
    server.middlewares.use('/api',(req,res)=>{
      const path=req.url.split('?')[0];
      if(path==='/auth/profile') return profileResponse(req,res,'customer');
      const now=Date.now();
      const booking={id,booking_type:'SOLO',is_organizer:true,pod_name:'Test pod',pod_number:1,
        status:'CONFIRMED',payment_status:'COMPLETED',total_amount:100,
        start_time:new Date(now-10000).toISOString(),end_time:new Date(now+360000).toISOString(),
        server_now:new Date(now).toISOString()};
      let data=[];
      const base='/bookings/'+id;
      if(path==='/bookings/my') data={bookings:[booking]};
      if(path===base) data=booking;
      if(path===base+'/access/status'||path===base+'/access'){
        data={demo:true,provider:'MOCK',bookingId:id,now,start:now-10000,end:now+360000,
          state,credentialAvailable:state==='ACTIVE',podName:'Test pod',podId:'pod',podNumber:1,until:0};
        if(path===base+'/access'){disclosures++;if(state==='ACTIVE')data.passcode=code;}
      }
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify({success:true,data}));
    });
  }}]});
const url='http://127.0.0.1:'+app.httpServer.address().port+route;
const browser = spawn(process.env.FITPOD_CHROME_BINARY, ['--headless=new', '--disable-background-networking',
  '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + join(temp, 'chrome'), 'about:blank'],
{ windowsHide: true, stdio: 'ignore' });
let ws;
async function until(fn, label) {
  for (let i = 0; i < 150; i++) {
    const result = await fn();
    if (result) return result;
    await wait(60);
  }
  throw Error(label);
}
try {
  const port = (await until(() => readFile(join(temp, 'chrome', 'DevToolsActivePort'), 'utf8').catch(() => null), 'Chrome')).split(/\r?\n/)[0];
  const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  ws = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await once(ws, 'open');
  let seq = 0;
  const calls = new Map();
  function send(method, params = {}) {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      calls.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  ws.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    const call = calls.get(message.id);
    if (!call) return;
    calls.delete(message.id);
    if (message.error) call.reject(Error('Chrome request failed'));
    else call.resolve(message.result);
  };
  const evaluate = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.value;
  const text = label => until(() => evaluate('document.body?.innerText.includes(' + JSON.stringify(label) + ')'), label);
  const click = label => until(() => evaluate(`(() => {
    const button = [...document.querySelectorAll('button,a')].find(b => b.textContent.trim() === '${label}' && !b.disabled);
    if (button) { button.click(); return true; }
  })()`), label);

  await send('Network.enable');
  await send('Network.setBlockedURLs',{urls:['https://*']});
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument',{source:`
    if(location.protocol==='http:'){
      localStorage.setItem('fitpod_token',${JSON.stringify(sessionMarker)});
      localStorage.setItem('fitpod_user',JSON.stringify({id:'customer',name:'Fixture',userType:'CUSTOMER'}));
    }`});
  for(const width of [320,360,390,430,768,1024,1440]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:width<768});
    await send('Page.navigate',{url:'about:blank'});
    await wait(120);
    await send('Page.navigate',{url});
    const before=disclosures;
    await click('Open access pass & history');
    await text('Reveal passcode');
    assert.equal(disclosures,before);
    await click('Reveal passcode');
    await text('Copy passcode');
    assert.ok(await evaluate("document.querySelector('.demo-pass').innerText.includes("+JSON.stringify(code)+")"));
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll(".demo-pass")].every(p=>p.scrollWidth<=p.clientWidth)'));
    if(width===320){
      state='CANCELLED';
      await text('Booking cancelled');
      assert.ok(await evaluate("!document.querySelector('.demo-pass').innerText.includes('Copy passcode')"));
      state='ACTIVE';
    }
    await evaluate("window.dispatchEvent(new Event('fitpod-cafe-logout'))");
    await text('Open access pass & history');
    console.log('Mock pass verified',width);
  }
} finally {
  ws?.close();
  browser.kill();
  await app.close();
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
