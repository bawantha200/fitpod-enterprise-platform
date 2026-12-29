// MOCKED customer UI only. Temporary routes and synthetic financial inputs exist only in this test.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { build, preview } from 'vite';

const temp = await mkdtemp(join(tmpdir(), 'fitpod-cafe-checkout-'));
const outDir = join(temp,'dist');
await build({envDir:false, logLevel:'error',build:{outDir},plugins:[{
  name:'mocked-cafe-checkout',enforce:'pre',
  transform(_, file) {
    if (file.endsWith('/viewmodels/useCafeFunds.js')) return `
      import {useState} from 'react';
      export default function useCafeFunds(){
        const [balance,setBalance]=useState(100);
        return {balance,loadWallet:()=>setBalance(250),refreshActivity:()=>{}};
      }`;
    if (file.endsWith('/services/cafeCustomerOrderApi.js')) return `
      let order=JSON.parse(sessionStorage.getItem('order'));
      window.calls=0;
      export default {
        async createCustomerOrder(body){
          order={...body,source:'mobile',createdAt:new Date().toISOString(),id:'order',orderNumber:'101',status:'pending',subtotal:300,discount:50,total:250,
            items:[{menuItemId:'tea',quantity:2,name:'Tea',unitPrice:150}],
            paymentReference:null,paymentStatus:'PENDING'};
          sessionStorage.setItem('order',JSON.stringify(order));
          return {...order};
        },
        async payment(){
          window.calls++;
          order.paymentReference='CF-'+'a'.repeat(32);
          order.paymentStatus=window.calls===1?'FAILED':'PAID';
          if(window.calls===2)order.paidAt=new Date().toISOString();
          return {state:'PAID'};
        },
        async getCustomerOrders(){return [{...order}];},
        async cancelCustomerOrder(snapshot, reason){
          if(reason!=='Changed my mind'||snapshot.paymentStatus!=='PAID') throw Error();
          window.cancellations=(window.cancellations||0)+1;
          order={...order,status:'cancelled',paymentStatus:'REFUNDED',refundedAt:new Date().toISOString()};
          return {...order};
        },
        async getCustomerOrder(){return {...order};}
      };`;
    if(file.endsWith('/src/main.jsx')) return `
      import {createRoot} from 'react-dom/client';
      import {MemoryRouter,Routes,Route} from 'react-router-dom';
      import './index.css';
      import Orders from './customer/features/cafe-storefront/views/pages/CafeMyOrdersPage';
      import Review from './customer/features/cafe-storefront/views/pages/CafeReviewPaymentPage';
      import Receipt from './customer/features/cafe-storefront/views/pages/CafeOrderSuccessPage';
      import {cafeCheckoutStore} from './customer/features/cafe-storefront/store/cafeCheckoutStore';
      import {cafeCartStore} from './customer/features/cafe-storefront/store/cafeCartStore';
      localStorage.setItem('fitpod_user',JSON.stringify({id:'fixture'}));
      if (!cafeCartStore.getSnapshot().length) cafeCartStore.addItem({id:'tea',name:'Tea',price:150,isAvailable:true},2);
      window.remaining=()=>cafeCartStore.getSnapshot().length;
      cafeCheckoutStore.set({pickupAt:'2030-01-01T04:00:00Z',paymentMethod:'wallet'});
      createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={[location.search.includes("cancel")?"/orders":"/"]}><Routes>
        <Route path="/orders" element={<Orders/>}/><Route path="/" element={<Review/>}/><Route path="/cafe-order/success/:orderId" element={<Receipt/>}/>
      </Routes></MemoryRouter>);`;
  }
}]});
let requests = 0;
const app = await preview({
  configFile: false, envDir: false, build: { outDir },
  preview: { host: '127.0.0.1', port: 0 },
  plugins: [{ name: 'block-all-api', configurePreviewServer(server) {
    server.middlewares.use('/api', (_req, res) => { requests++; res.writeHead(503).end(); });
  } }],
});
const origin = 'http://127.0.0.1:' + app.httpServer.address().port;

const browser = spawn(process.env.FITPOD_CHROME_BINARY, ['--headless=new', '--disable-background-networking',
  '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + join(temp, 'chrome'), 'about:blank'],
{ windowsHide: true, stdio: 'ignore' });
let ws;
async function until(fn, label) {
  for (let i = 0; i < 250; i++) {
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
  const click = async label => {
    await text(label);
    await evaluate('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.includes('+JSON.stringify(label)+')).click()');
  };
  for(const width of [320,360,390,430,768,1024,1440]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await send('Page.navigate',{url:origin+'/?width='+width});
    await text('FitPod Wallet');
    await evaluate('document.querySelectorAll("input[type=radio]")[1].click()');
    await until(()=>evaluate('document.querySelectorAll("input[type=radio]")[1].checked'),'card selected');
    await evaluate('document.querySelectorAll("input[type=radio]")[0].click()');
    await click('Review final price');
    await text('Top Up Wallet');
    assert.equal(await evaluate('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.includes("Pay with Wallet")).disabled'),true);
    if(process.env.CAFE_EVIDENCE_DIR){
      const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
      await (await import('node:fs/promises')).writeFile(join(process.env.CAFE_EVIDENCE_DIR,'cafe-shortfall-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    await send('Page.reload');
    await text('Check payment status');
    await click('Check payment status');
    await text('Top Up Wallet');
    assert.equal(await evaluate('remaining()'),1);
    assert.equal(await evaluate('calls'),0);
    await click('Refresh balance');
    await text('Remaining: Rs. 0.00');
    assert.equal(await evaluate('calls'),0);
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
    if(process.env.CAFE_EVIDENCE_DIR){
      const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
      await (await import('node:fs/promises')).writeFile(join(process.env.CAFE_EVIDENCE_DIR,'cafe-wallet-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    await click('Pay with Wallet');
    await text('Wallet payment failed');
    assert.equal(await evaluate('remaining()'),1);
    await click('Pay with Wallet');
    await text('PAYMENT RECEIPT');
    assert.equal(await evaluate('remaining()'),0);
    assert.equal(await evaluate('calls'),2);
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
    await evaluate('sessionStorage.setItem("order",JSON.stringify({...JSON.parse(sessionStorage.order),source:"mobile",paymentMethod:"wallet",paymentStatus:"PAID",status:"pending"}))');
    await send('Page.navigate',{url:origin+'/?cancel='+width});
    await click('Cancel Order');
    await text('Full refund');
    assert.equal(await evaluate('document.querySelector("dialog").scrollWidth<=document.querySelector("dialog").clientWidth'),true);
    await click('Keep Order');
    await click('Cancel Order');
    await text('Full refund');
    await evaluate('const select=document.querySelector("dialog select");select.value="Changed my mind";select.dispatchEvent(new Event("change",{bubbles:true}))');
    await click('Confirm Cancellation');
    await text('refunded to your FitPod Wallet');
    assert.equal(await evaluate('window.cancellations'),1);
    console.log('Mocked checkout and cancellation passed',width);
  }
  assert.equal(requests,0);
} finally {
  ws?.close();
  browser.kill();
  await app.close();
  await rm(temp, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 });
}
