'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {once}=require('node:events');
const https=require('node:https');
const express=require('express');
const {isolated}=require('../../src/modules/booking/access/isolatedIntegration');
const tls=name=>fs.readFileSync(path.resolve(process.env.LOCALAPPDATA,'FitPod/local-https',name+'.pem'));
const waitForExit=()=>require('./shutdown.cjs')(process.argv[2]);
module.exports=async function runtime(context){
  const {action,config,connect,port}=context;
  if(['Verify','Browser','Inspect','CancelGroup'].includes(action))return require('./verify.cjs')(config,tls,action);
  if(['Worker','Keypad','Exercise'].includes(action)){
    // Snapshot the current stop generation before connecting or acquiring the writer port.
    // A previous shutdown is harmless, but one requested during startup must be observed.
    const stopped=action==='Worker'?waitForExit():null;
    const db=await connect('fitpod_access_worker',config.worker);
    // Single writer across processes, with OS release on crash. No protocol or unlock server.
    const mutex=require('node:net').createServer(socket=>socket.destroy()).listen(5298,'127.0.0.1');
    try{await once(mutex,'listening');}
    catch(error){
      if(error.code==='EADDRINUSE')console.error('5298 occupied by a worker, keypad or another listener. Check Get-NetTCPConnection -LocalPort 5298. Use StopWorker only for this demo and wait for release.');
      throw error;
    }
    try{
      const storage=require('./storage.cjs')('mock.bin',config.store);
      const mock={storage,clock:Date.now,delayMs:1200,capabilities:{numeric:true,digits:6,scheduled:true,revocable:true,confirmation:true}};
      if(action==='Worker'){
        const worker=require('../../src/modules/booking/access/accessWorker').createWorker({port,password:config.worker,mock});
        try{
          const first=await worker.runOnce();
          if(first==='PAUSED')throw Object.assign(Error(),{code:'JOBS_PAUSED'});
          console.log('Restricted mock worker verified on 5298, PID',process.pid);
          worker.start();
          await stopped;
        }finally{await worker.stop();}
      }else{
        if(action==='Exercise')Object.assign(config,await require('./verify.cjs')(config,tls,action));
        const id=config.bookingId;
        const booking='mock:'+id;
        const row=storage.load()?.records.get(booking);
        if(!row||!/^\d{6}$/.test(config.code))throw Error();
        const provider=require('../../src/modules/booking/access/smartLockProvider').createProvider({...mock,isolated:true,provider:'mock'});
        if(action==='Exercise'){
          const wrong=(config.code[0]==='0'?'1':'0')+config.code.slice(1);
          const denied=provider.keypad({booking,device:row.device,code:wrong,eventId:'mock:'+crypto.randomUUID()});
          if(denied.granted)throw Error();
          await require('../../src/modules/booking/access/accessRepository').recordMockEvent(db,row.provision,id,denied);
          console.log('Incorrect code rejected');
        }
        const event=provider.keypad({booking,device:row.device,code:config.code,eventId:'mock:'+crypto.randomUUID()});
        await require('../../src/modules/booking/access/accessRepository').recordMockEvent(db,row.provision,id,event);
        if(action==='Exercise'&&(!event.granted||provider.isLocked(row.device)))throw Error();
        console.log(event.granted?'Simulated grant':'Simulated denial');
        if(event.granted)await new Promise(r=>setTimeout(r,8100));
        if(action==='Exercise'&&!provider.isLocked(row.device))throw Error();
        console.log('Simulated locked',provider.isLocked(row.device));
      }
    }finally{mutex.close();}
    return;
  }
  const booking=await connect('fitpod_booking_v4',config.booking);
  const shared=action==='Backend'?await connect('fitpod_shared_runtime',config.shared):null;
  // Bind only this private process before importing any routes. Unused default points at a closed local port.
  process.env.DATABASE_URL='postgresql://127.0.0.1:1/isolated';
  const appPool=require('../../src/shared/db/db');
  if(shared){
    appPool.query=shared.query.bind(shared);
    appPool.connect=shared.connect.bind(shared);
  }
  require('../../src/shared/db/bookingPools').getBookingPool=()=>booking;
  if(action==='Group')return isolated(port,()=>require('./group.cjs')(booking,config.acceptance));
  if(action!=='Backend')throw Error();
  const app=express();
  app.locals.customerAuthOnly=true;
  app.locals.paidBookingCancellation={mode:'ISOLATED_DEVELOPMENT',executor:booking};
  app.use((req,res,next)=>{
    if(!['localhost:5297','127.0.0.1:5297'].includes(req.headers.host)||
       (req.headers.origin && !['https://localhost:5297','https://localhost:5397'].includes(req.headers.origin)))return res.sendStatus(403);
    if(!/^(GET (health|auth\/(me|profile)|pods|wallet(\/transactions)?|bookings\/(my|durations|availability|[\da-f-]{36}(\/access(\/status|\/history)?)?))|POST (auth\/(login|logout)|bookings(\/[\da-f-]{36}\/(pay-wallet|cancel-paid|cancel))?))$/.test(req.method+' '+req.path.replace(/^\/api\//,'')))return res.sendStatus(404);
    return isolated(port,next);
  });
  app.use(express.json({limit:'8kb'}));
  app.get('/api/health',async(req,res)=>{await booking.query('SELECT 1');res.json({isolated:true});});
  app.use('/api/auth',require('../../src/modules/customer-identity/routes/authRoutes'));
  app.use('/api/pods',require('../../src/modules/booking/routes/podRoutes'));
  app.use('/api/bookings',require('../../src/modules/booking/routes/bookingRoutes'));
  app.use('/api/wallet',require('../../src/modules/payments/routes/walletRoutes').createWalletRouter({}));
  app.use((err,req,res,next)=>{
    const status=Number.isInteger(err.statusCode)&&err.statusCode>=400&&err.statusCode<600?err.statusCode:500;
    console.error('Isolated request',status,/^[A-Z0-9_]+$/.test(err.code)?err.code:'DENIED',err.bookingCheck||'',
      String(err.stack).split('\n').filter(s=>s.includes('modules')).map(s=>s.match(/\w+\.js:\d+/)?.[0]).join(' '));
    res.status(status).json({message:'Isolated request unavailable'});
  });
  const server=https.createServer({cert:tls('localhost'),key:tls('localhost-key')},app).listen(5297,'127.0.0.1');
  await once(server,'listening');
  console.log('Isolated HTTPS API ready');
  await waitForExit();
  server.close();
};
