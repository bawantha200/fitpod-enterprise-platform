'use strict';
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {readFile,writeFile,mkdtemp,rm}=require('node:fs/promises');
const {join}=require('node:path');
const {setTimeout:wait}=require('node:timers/promises');
module.exports=async function browserCheck(password,acceptance){
const origin='https://localhost:5397';
const temp=await mkdtemp(join(process.cwd(),'review-'));
const browser = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-background-networking',
  '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + join(temp, 'chrome'), 'about:blank'],
{ windowsHide: true, stdio: 'ignore' });
let ws;
async function until(fn, label) {
  for (let i = 0; i < 350; i++) {
    const result = await fn();
    if (result) return result;
    await wait(60);
  }
  console.log('Timed out',label); throw Error();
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


  const visit=async path=>{await send('Page.navigate',{url:origin+path});await wait(500);};
  const press=selector=>until(()=>evaluate('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(e){e.click();return true;}})()'),selector);
  await send('Network.enable');
  await send('Network.setBlockedURLs',{urls:['https://*.com/*','https://*.lk/*']});
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await visit('/login');
  await until(()=>evaluate('!!document.querySelector("#login-email")'),'login');
  await evaluate(`(()=>{for(const [id,value] of [['email','owner@access.test'],['password',${JSON.stringify(password)}]]){
    const field=document.querySelector('#login-'+id);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,value);
    field.dispatchEvent(new Event('input',{bubbles:true}));}
    document.querySelector('form').requestSubmit();})()`);
  await until(()=>evaluate('location.pathname!=="/login" && !!localStorage.getItem("fitpod_token")'),'authenticated session');
  console.log('Authenticated Web login');
  const group=await readFile('group-id','utf8').catch(()=>null);
  if(acceptance){
    const labels={Preparing:'Preparing access',Active:'Access ready',Revoked:'Access revoked'};
    if(!group||!Object.hasOwn(labels,acceptance))throw Error();
    await visit('/customer/bookings/'+group);
    await click('Open access pass & history');
    await text(labels[acceptance]);
    const reveal=await evaluate("document.body.innerText.includes('Reveal passcode')");
    if(reveal!==(acceptance==='Active'))throw Error();
    console.log('Isolated Chrome confirmed',acceptance);
    return;
  }
  if(group){
    await visit('/customer/bookings/'+group);
    await click('Open access pass & history');
    await text('Reveal passcode');
    await evaluate('document.querySelector(".demo-pass").scrollIntoView()');
    await wait(300);
    const image=await send('Page.captureScreenshot',{format:'png'});
    await writeFile('pass-hidden.png',Buffer.from(image.data,'base64'));
    await click('Reveal passcode');
    await text('Copy passcode');
    if(!await evaluate("!!document.querySelector('.demo-pass').innerText.match(/\\b\\d{6} · Hide/)"))throw Error();
    console.log('Authorized numeric reveal');
    await evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{window.copyOk=document.querySelector('.demo-pass').innerText.includes(s+' · Hide')}}})");
    await click('Copy passcode');
    await until(()=>evaluate('window.copyOk'),'clipboard adapter');
    await click('Close access pass');
  }
  await visit('/customer/booking/new');
  await press('.nb-slots button:not(:disabled)');
  await press('.nb-length button:not(:disabled)');
  await press('.nb-grid .nb-cta:not(:disabled)');
  await press('.nb-dialog .nb-cta:not(:disabled)');
  await press('.nb-dialog a[href$=payment]');
  await text('Booking payment');
  await press('button.pay-action:not(:disabled)');
  await click('Confirm payment');
  await until(()=>evaluate('location.pathname.endsWith("/success")'),'booking confirmation');
  console.log('Web customer checkout confirmed');
}finally{
  ws?.close();
  browser.kill();
  await rm(temp,{recursive:true,force:true,maxRetries:6,retryDelay:300});
}
};
