'use strict';
const assert=require('node:assert/strict');
const {randomBytes,randomUUID}=require('node:crypto');
const {once}=require('node:events');
const {join}=require('node:path');
const {readFileSync}=require('node:fs');
const https=require('node:https');
const express=require('express');
const {chrome,bundle}=require('./walletBrowser');
const {createStaffAuthorizationConfig}=require('../../src/modules/staff/config/staffAuthorizationConfig');
const {createAdminPersistentSessions}=require('../../src/modules/staff/config/adminPersistentSessions');
const {createStaffAuthRouter}=require('../../src/modules/staff/routes/staffAuthRoutes');
const {createAdminWalletRouter}=require('../../src/modules/payments/routes/adminWalletRoutes');

module.exports=async(t,{pool,ids,emails,password})=>{
  const wallet=randomUUID();
  const read=file=>readFileSync(join(__dirname,file),'utf8');
  const query=(...args)=>pool.query(...args);
  const sql=async (name)=>query(read('../../database/proposals/wallet/'+name+'.sql'));
  const env={STAFF_JWT_SIGNING_KEY:randomBytes(48).toString('base64url')};
  const baseline=read('cafeNeonBaseline.sql');
  await query(`CREATE ROLE fitpod_shared_runtime;
    CREATE ROLE fitpod_booking_v4;
    CREATE ROLE fitpod_cafe_runtime;
    CREATE ROLE fitpod_cafe_ledger;
    CREATE TABLE wallets(id uuid PRIMARY KEY,customer_id uuid UNIQUE NOT NULL REFERENCES customer_profiles,
      balance numeric(12,2) NOT NULL DEFAULT 0 CHECK(balance>=0),
      created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE bookings(id uuid PRIMARY KEY);
    CREATE TABLE cafe_orders(id uuid PRIMARY KEY);
    ${baseline.slice(baseline.indexOf('CREATE TABLE payments('),baseline.indexOf('CREATE TABLE inventory_movements('))}
    ALTER TABLE payments ADD cancelled_at timestamptz;
    CREATE TABLE booking_payment_refunds(wallet_transaction_id uuid,customer_id uuid,amount numeric,booking_id uuid,original_payment_id uuid);
    CREATE TABLE audit_logs(id uuid PRIMARY KEY,staff_id uuid REFERENCES staff_profiles,action varchar(20) NOT NULL,
      target_entity varchar(100),details text,created_at timestamptz NOT NULL DEFAULT now());
    GRANT SELECT ON wallets,payments,booking_payment_refunds,wallet_transactions,customer_profiles,revoked_auth_sessions TO fitpod_shared_runtime;
    GRANT SELECT ON users TO fitpod_shared_runtime;`);
  await query("UPDATE users SET name='Wallet Fixture' WHERE id=$1",[ids.customer]);
  await query('WITH cp AS (INSERT INTO customer_profiles(user_id) VALUES($1) RETURNING id) INSERT INTO wallets(id,customer_id,balance) SELECT $2,id,98.25 FROM cp',[ids.customer,wallet]);
  await query(`WITH seed AS (
    INSERT INTO payments(customer_id,amount,payment_type,payment_gateway,status,paid_at,merchant_order_id,gateway_transaction_id)
    SELECT customer_id,balance,'TOPUP','PAYHERE','SUCCESS',now(),'WB-261229-ABCDEF','SYNTHETIC-OPENING' FROM wallets WHERE id=$1
    RETURNING id)
    INSERT INTO wallet_transactions(wallet_id,amount,transaction_type,payment_id,description)
    SELECT $1,98.25,'TOPUP',id,'Wallet top-up' FROM seed`,[wallet]);
  await sql('02_expand');
  await sql('05_isolated_enforcement');
  await sql('06_isolated_admin');
  const scoped=(role,readOnly=false)=>({query:async(...args)=>{
    const db=await pool.connect();
    try {
      await db.query('SET ROLE '+role);
      if(readOnly)await db.query('SET default_transaction_read_only=on');
      return await db.query(...args);
    }
    finally{db.release(true);}
  }});
  const reader=scoped('fitpod_shared_runtime');
  const paymentChecks=require('./adminPaymentAcceptance');
  const paymentReader=scoped('fitpod_shared_runtime',true);
  await paymentChecks.prepare(query,paymentReader,read);
  t.mock.method(require('../../src/shared/db/db'),'query',reader.query);
  for(const key of ['FITPOD_WALLET_LIFECYCLE_TEST','JWT_SECRET']){
    const previous=process.env[key];
    t.after(()=>{if(previous===undefined)delete process.env[key];else process.env[key]=previous;});
  }
  process.env.FITPOD_WALLET_LIFECYCLE_TEST='1';
  process.env.JWT_SECRET=randomBytes(48).toString('hex');
  const chunks=await bundle('adminWalletEntry.jsx',{
    'import.meta.env.VITE_API_URL':'"/api"',
    'import.meta.env.VITE_ADMIN_PERSISTENT_SESSIONS_ENABLED':'"true"',
    'import.meta.env.VITE_ADMIN_PERSISTENT_SESSION_PROTOCOL':'"browser-v1"',
  });
  const tls=name=>readFileSync(join(process.env.LOCALAPPDATA,'FitPod/local-https',name+'.pem'));
  const snapshot=async()=>JSON.stringify((await query(`SELECT
    (SELECT jsonb_agg(to_jsonb(w)-'status') FROM wallets w) w,
    (SELECT jsonb_agg(t) FROM wallet_transactions t) t,
    (SELECT jsonb_agg(p ORDER BY id) FROM payments p) p,
    (SELECT jsonb_agg(r) FROM payhere_payment_review r) reviews,
    (SELECT jsonb_agg(c) FROM cafe_card_refunds c) refunds,
    (SELECT jsonb_agg(b) FROM booking_payment_refunds b) booking`)).rows);
  const before=await snapshot();
  for(const round of [0,1]){
    if(round) pool=await pool.restartFixture();
    const app=express();
    const server=https.createServer({key:tls('localhost-key'),cert:tls('localhost')},app);
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    try{
      const origin='https://localhost:'+server.address().port;
      const auth=app.locals.staffAuthorization=createStaffAuthorizationConfig(pool,env);
      const persistent=app.locals.adminPersistentSessions=createAdminPersistentSessions(pool,auth,{
        ADMIN_SESSION_ORIGIN:origin,ADMIN_PERSISTENT_SESSIONS_ENABLED:'true',ADMIN_PERSISTENT_SESSION_PROTOCOL:'browser-v1'});
      const limiter=require('express-rate-limit').rateLimit({limit:100,windowMs:60000});
      app.use((req,res,next)=>{
        res.set('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'");
        if(req.path.startsWith('/api/'))res.on('finish',()=>console.log('portal',req.method,req.originalUrl.split('?')[0].replace(/[0-9a-f-]{32,}/g,'id'),res.statusCode));
        next();
      });
      app.use('/api',createStaffAuthRouter((req,res,next)=>next(),limiter,persistent));
      app.use(express.json());
      app.locals.customerAuthOnly=true;
      const customer=require('../../src/modules/customer-identity/routes/authRoutes');
      app.post('/api/auth/login',(req,res,next)=>{req.url='/login';customer(req,res,next);});
      const routes=require('../../src/modules/payments/routes/walletRoutes').createWalletRouter({});
      app.use('/api/wallet',(req,res,next)=>req.method==='GET'?routes(req,res,next):res.sendStatus(405));
      let fault=true;
      const payments=require('../../src/modules/payments/routes/adminPaymentRoutes');
      app.use('/api/admin/payments',payments.createAdminPaymentRouter({query:async(sql,args)=>{
        if(args?.[0]==='simulate unavailable' && fault){fault=false;throw Error();}
        if(args?.[0]==='Wallet Fixture')await new Promise(resolve=>setTimeout(resolve,350));
        return paymentReader.query(sql,args);
      }}));
      app.use('/api/admin/wallets',createAdminWalletRouter(reader,{operator:scoped('wallet_lab_operator')}));
      app.get('/',(req,res)=>res.send('<!doctype html><link rel="stylesheet" href="/style.css"><div id="root"></div><script type="module" src="/app.js"></script>'));
      app.get('/app.js',(req,res)=>res.type('js').send(chunks.find(c=>c.isEntry).code));
      app.get('/style.css',(req,res)=>res.type('css').send(chunks.filter(c=>c.fileName.endsWith('.css')).map(c=>c.source).join('\n')));
      const start=Date.now();
      await chrome(origin,password,async (run,resize)=>{
        const result=run('window.checkWallet('+JSON.stringify({password,emails,round,wallet})+')');
        if(!round)await Promise.race([paymentChecks.measure(run,resize),result]);
        assert.equal(await result,'PASS');
      });
      const audit=(await query("SELECT id,created_at,details::jsonb AS e FROM audit_logs WHERE target_entity='wallet.status' ORDER BY created_at")).rows;
      assert.equal(audit.length,round+1);
      const event=audit.at(-1);
      assert.ok(event.created_at.getTime()>=start && event.created_at.getTime()<=Date.now());
      assert.equal(event.e.wallet,wallet);
      assert.equal(event.e.actor,ids.admin);
      assert.equal(event.e.reason,'REVIEW');
      assert.equal(event.e.from,round?'INACTIVE':'ACTIVE');
      assert.equal(event.e.to,round?'ACTIVE':'INACTIVE');
      assert.equal((await query('SELECT status FROM wallets')).rows[0].status,event.e.to);
      assert.ok(await snapshot()===before,'Financial snapshot changed');
      console.log('portal verified',round);
    } finally {server.closeAllConnections();await new Promise(r=>server.close(r));}
  }
};
