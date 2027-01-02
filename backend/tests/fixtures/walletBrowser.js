'use strict';
// Opt-in inside the existing guarded disposable qualification only.
const {randomUUID, randomBytes} = require('node:crypto');
const {once} = require('node:events');
const {join,resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const fs = require('node:fs/promises');
const assert = require('node:assert/strict');

async function chrome(origin, password, portal, { waitForWallet = true } = {}) {
  const dir=await fs.mkdtemp(join(require('node:os').tmpdir(),'wallet-acceptance-'));
  const child=require('node:child_process').spawn(join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe'),
    ['--headless','--disable-background-networking','--no-first-run','--remote-debugging-pipe','--user-data-dir='+dir,'about:blank'],
    {stdio:['ignore','ignore','ignore','pipe','pipe']});
  const pending=new Map();
  let transportError;
  function disconnect(error) {
    transportError ??= error;
    for (const request of pending.values()) request.fail(transportError);
    pending.clear();
  }
  const exited=new Promise(resolveExit=>child.once('close',resolveExit));
  child.on('error',disconnect);
  for (const pipe of [child.stdio[3],child.stdio[4]]) {
    pipe.on('error',disconnect);
  }
  child.once('exit',()=>disconnect(new Error('Chrome exited before replying')));
  let line='',id=0;
  child.stdio[4].setEncoding('utf8').on('data',chunk=>{
    const parts=(line+chunk).split('\0');
    line=parts.pop();
    for(const part of parts){
      const message=JSON.parse(part);
      if (message.error) pending.get(message.id)?.fail(new Error('Chrome rejected the debugger command'));
      else pending.get(message.id)?.done(message.result);
      pending.delete(message.id);
    }
  });
  const command=(method,params={},sessionId)=>new Promise((done,fail)=>{
    if (transportError) return fail(transportError);
    const requestId=++id;
    function finish(callback,value) {
      clearTimeout(timer);
      pending.delete(requestId);
      callback(value);
    }
    const timer=setTimeout(()=>finish(fail,new Error('Browser timeout '+method)),45000);
    pending.set(requestId,{done:value=>finish(done,value),fail:error=>finish(fail,error)});
    child.stdio[3].write(JSON.stringify({id:requestId,method,params,sessionId})+'\0');
  });
  try {
    const {targetId}=await command('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await command('Target.attachToTarget',{targetId,flatten:true});
    const run=async expression=>(await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},sessionId)).result?.value;
    const nav=await command('Page.navigate',{url:origin},sessionId);
    if(nav.errorText) throw new Error('TLS navigation '+nav.errorText);
    for(let i=0;!waitForWallet && i<80 && await run('location.origin')!==origin;i++)
      await new Promise(r=>setTimeout(r,100));
    for(let i=0;waitForWallet && i<150 && !await run('typeof window.checkWallet==="function"');i++)
      await new Promise(r=>setTimeout(r,100));
    assert.equal(await run('location.origin'),origin);
    if(portal) return await portal(run,width=>command('Emulation.setDeviceMetricsOverride',
      {width,height:950,deviceScaleFactor:1,mobile:false},sessionId));
    const result=await run('window.checkWallet('+JSON.stringify(password)+')');
    assert.match(String(result),/^PASS$/);
    for(const width of [320,360,390,430,768,1024,1440]){
      await command('Emulation.setDeviceMetricsOverride',{width,height:950,deviceScaleFactor:1,mobile:false},sessionId);
      const measured=await run('window.widthCheck('+width+')');
      console.log('lab width',width,measured);
      assert.equal(measured,0,'Wallet overflow '+width);
    }
  } finally {
    await command('Browser.close').catch(()=>{});
    if (transportError && child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
    await fs.rm(dir,{recursive:true,force:true,maxRetries:5});
  }
}

async function bundle(entryName,define={}){
  const root=resolve(__dirname,'../../../web-app');
  const {build}=await import(pathToFileURL(join(root,'node_modules/vite/dist/node/index.js')));
  const tailwind=(await import(pathToFileURL(join(root,'node_modules/@tailwindcss/vite/dist/index.mjs')))).default;
  const entry=join(root,entryName);
  const output=await build({root,define,envFile:false,configFile:false,logLevel:'silent',plugins:[tailwind(),{name:'wallet-entry',load:id=>id===entry.replaceAll('\\','/')?fs.readFile(join(__dirname,entryName),'utf8'):null,resolveId:id=>id===entry?entry.replaceAll('\\','/'):null}],
    build:{write:false,rollupOptions:{input:entry,output:{inlineDynamicImports:true}}}});
  return output.output;
}

module.exports=async ({app,query,userId,wallet,actor,permissions})=>{
  const chunks=await bundle('walletBrowserEntry.jsx');
  const password=randomBytes(24).toString('hex');
  const hash=await require('bcryptjs').hash(password,10);
  const old=process.env.JWT_SECRET;
  process.env.JWT_SECRET=randomBytes(48).toString('hex');
  await query(`CREATE TABLE revoked_auth_sessions(token_hash text PRIMARY KEY,expires_at timestamptz);
    GRANT SELECT ON revoked_auth_sessions TO fitpod_shared_runtime;
    GRANT SELECT(wallet_transaction_id,customer_id,amount,booking_id,original_payment_id)
      ON booking_payment_refunds TO fitpod_shared_runtime`);
  await query("UPDATE users SET name='Wallet Fixture',email='customer@example.org',user_type='CUSTOMER',account_status='ACTIVE',password_hash=$2 WHERE id=$1",[userId,hash]);
  app.get('/api/health',async(req,res)=>{
    const result=await require('../../src/shared/db/db').query('SELECT wallet_lab.ready() AS ok');
    res.json({isolated:result.rows[0]?.ok===true});
  });
  app.locals.customerAuthOnly=true;
  app.locals.staffAuthorization.identityRepository.findStaffCredentials=async email=>
    email==='admin@example.org'?{id:actor,role:'SUPER_ADMIN',password_hash:hash}:null;
  const {createStaffAuthRouter}=require('../../src/modules/staff/routes/staffAuthRoutes');
  const limiter=require('express-rate-limit').rateLimit({limit:40,windowMs:60000});
  app.use('/api',createStaffAuthRouter((req,res,next)=>next(),limiter));
  app.use('/api/auth',require('../../src/modules/customer-identity/routes/authRoutes'));
  app.use('/api/wallet',require('../../src/modules/payments/routes/walletRoutes').createWalletRouter({}));
  app.get('/',(req,res)=>res.send('<!doctype html><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/style.css"><div id="root"></div><script type="module" src="/fixture.js"></script>'));
  app.get('/fixture.js',(req,res)=>res.type('js').send(chunks.find(c=>c.isEntry).code));
  app.get('/style.css',(req,res)=>res.type('css').send(chunks.filter(c=>c.fileName.endsWith('.css')).map(c=>c.source).join('\n')));
  app.use((err,req,res,next)=>{console.log('lab exception',/^[A-Z0-9]{5}$/.test(err.code)?err.code:'unknown');res.sendStatus(500);});
  const tls=join(process.env.LOCALAPPDATA,'FitPod/local-https');
  const server=require('node:https').createServer({key:await fs.readFile(join(tls,'localhost-key.pem')),cert:await fs.readFile(join(tls,'localhost.pem'))},(req,res)=>{
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'none'");
    res.on('finish',()=>console.log('lab HTTP',req.method,res.statusCode));
    if(req.method==='GET' && ['/api/auth/me','/api/health'].includes(req.url))return app(req,res);
    if(req.method==='GET' && /^\/(?:$|fixture\.js$|style\.css$|api\/(?:admin\/wallets|wallet)(?:[/?]|$))/.test(req.url) ||
       req.method==='POST' && ['/api/admin/auth/login','/api/auth/login'].includes(req.url) ||
       req.method==='PATCH' && /^\/api\/admin\/wallets\/[a-f0-9-]+\/status\??$/.test(req.url)) return app(req,res);
    res.writeHead(404).end();
  });
  const fingerprint=async()=> (await query(`SELECT
    (SELECT jsonb_agg(to_jsonb(w)-'status' ORDER BY id) FROM wallets w) wallets,
    (SELECT jsonb_agg(t ORDER BY id) FROM wallet_transactions t) ledger,
    (SELECT jsonb_agg(p ORDER BY id) FROM payments p) payments,
    (SELECT jsonb_agg(b ORDER BY id) FROM bookings b) bookings,
    (SELECT jsonb_agg(c ORDER BY id) FROM cafe_orders c) cafe`)).rows;
  const before=await fingerprint();
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try {
    let failure;
    try { await chrome('https://localhost:'+server.address().port,password); }
    catch (error) { failure=error; console.log('lab Chrome',error.actual||error.code||'browser error'); }
    if(process.env.FITPOD_WALLET_USB_TEST==='1'){
      if((await query('SELECT status FROM wallets WHERE id=$1',[wallet])).rows[0].status==='INACTIVE')await app.locals.usbChange('ACTIVE');
      await require('./walletUsb')({port:server.address().port,password,app,query,wallet});
    }
    assert.deepEqual(await fingerprint(),before);
    console.log('lab financial snapshots matched');
    if(failure)throw failure;
  } finally {
    server.close();
    server.closeAllConnections();
    if(old===undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET=old;
  }
};
module.exports.chrome=chrome;
module.exports.bundle=bundle;
