const {spawn}=require('node:child_process');
const {once}=require('node:events');
const fs=require('node:fs');
const path=require('node:path');
const {setTimeout:wait}=require('node:timers/promises');
const assert=require('node:assert/strict');

module.exports=async({origin,token,userId,booking,launch,t})=>{
  origin=new URL(origin).origin;
  const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'fitpod-07-chrome-'));
  const chrome=spawn(process.env.FITPOD_CHROME_BINARY,['--headless=new','--no-first-run',
    '--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+tmp,'about:blank'],
    {windowsHide:true,stdio:'ignore'});
  let ws,sequence=0;
  const calls=new Map();
  async function until(fn,label){
    for(let i=0;i<200;i++){
      const value=await fn();
      if(value)return value;
      await wait(100);
    }
    throw Error('Browser timeout '+label);
  }
  function send(method,params={}){
    return new Promise((resolve,reject)=>{
      const id=++sequence;
      calls.set(id,{resolve,reject});
      ws.send(JSON.stringify({method,params,id}));
    });
  }
  const evaluate=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true})).result?.value;
  try {
    const portFile=path.join(tmp,'DevToolsActivePort');
    const port=await until(()=>fs.existsSync(portFile)&&Number(fs.readFileSync(portFile,'utf8').split('\n')[0]),'startup');
    const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
    ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
    await once(ws,'open');
    ws.onmessage=({data})=>{
      const msg=JSON.parse(data);
      const entry=calls.get(msg.id);
      if(!entry)return;
      calls.delete(msg.id);
      if(msg.error) entry.reject(Error(msg.error.message));else entry.resolve(msg.result);
    };
    await send('Page.enable');
    await send('Network.enable');
    await send('Network.setBlockedURLs',{urls:['https://*']});
    await send('Page.addScriptToEvaluateOnNewDocument',{source:
      'if(location.origin==='+JSON.stringify(origin)+'){localStorage.setItem("fitpod_token",'+JSON.stringify(token)+');localStorage.setItem("fitpod_user",'+
      JSON.stringify(JSON.stringify({id:userId,name:'Fixture Customer',userType:'CUSTOMER'}))+');}'});
    const timer=async()=>{
      const time=await until(()=>evaluate('document.querySelector("[role=timer]")?.innerText').catch(()=>null),'reservation');
      assert.equal(await evaluate('document.querySelector(".nb-dialog a")?.pathname'),'/customer/bookings/'+booking.id);
      const [m,s]=time.trim().split(':').map(Number);
      return m*60+s;
    };
    await send('Page.navigate',{url:origin+'/customer/booking/new?date=2090-01-19'});
    const first=await timer();
    const started=await evaluate('performance.timeOrigin');
    await launch();
    await send('Page.reload',{ignoreCache:true});
    await until(()=>evaluate('performance.timeOrigin').then(now=>now>started).catch(()=>false),'refresh');
    const second=await timer();
    assert.ok(first>second && second>0);
    t.diagnostic('Chrome hold seconds '+first+' -> '+second);
    await evaluate('localStorage.clear()');
  } finally {ws?.close();chrome.kill();}
};
