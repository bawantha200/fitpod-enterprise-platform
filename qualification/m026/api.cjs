'use strict';
const {createRequire}=require('node:module');
const path=require('node:path');
const assert=require('node:assert/strict');
const back=createRequire(path.resolve(__dirname,'../../backend/package.json'));
const express=back('express');
const {Client}=back('pg');
assert.equal(process.env.DATABASE_URL,'postgres://127.0.0.1:1/test');
process.once('message',async cfg=>{
  const {marker,data,port,password}=cfg;
  assert.match(marker,/^m02_[0-9a-f]{16}$/);
  const client=new Client({host:'127.0.0.1',database:'postgres',user:marker,port,password,ssl:false,connectionTimeoutMillis:4000});
  await client.connect();
  const {rows:[id]}=await client.query(`SELECT current_setting('cluster_name') marker,current_setting('data_directory') dir,
    host(inet_server_addr()) host,inet_server_port() port,current_database() db,current_user actor,pg_backend_pid() pid`);
  assert.deepEqual({...id,dir:path.resolve(id.dir)},{marker,dir:path.resolve(data),host:'127.0.0.1',port,db:'postgres',actor:marker,pid:id.pid});
  await client.query('SET SESSION AUTHORIZATION fitpod_booking_v4');
  // Sequential test requests only. All repository queries use this verified connection.
  const pool=back('./src/shared/db/db');
  pool.query=async (...args)=>{
    const result=await client.query(...args);
    // Simulate loss of the acknowledgement after a successful database commit.
    if(cfg.dropCommit && args[0]==='COMMIT') process.exit(18);
    return result;
  };
  pool.connect=async()=>({query:pool.query,release(){}});
  const app=express();
  const dist=path.resolve(__dirname,'../../web-app/dist');
  app.use(express.static(dist));
  app.get('/customer/booking/new',(req,res)=>res.sendFile(path.join(dist,'index.html')));
  app.use('/api/pods',back('./src/modules/booking/routes/podRoutes'));
  app.locals.groupBooking={executor:pool,creationEnabled:true};
  app.locals.paidBookingCancellation={mode:'WALLET_REFUND',enabled:true,schemaReady:true,executor:pool};
  app.use(express.json());
  app.use('/api/bookings',back('./src/modules/booking/routes/bookingRoutes'));
  app.use('/api/group-bookings',back('./src/modules/booking/routes/groupBookingRoutes'));
  app.use((error,req,res,next)=>{
    if(!error.statusCode) console.error('fixture error',error.code,error.message);
    res.status(error.statusCode||500).json({success:false});
  });
  const server=app.listen(cfg.listen||0,'127.0.0.1',()=>process.send({port:server.address().port,pid:process.pid,dbPid:id.pid}));
  client.on('error',err=>{
    if(err.code==='57P01') process.exit(17);
    else throw err;
  });
  process.on('disconnect',()=>server.close(()=>client.end()));
});
