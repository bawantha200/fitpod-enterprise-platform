// Manual acceptance only. All state lives under the local user-only TLS directory.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const assert=require('node:assert/strict'),https=require('node:https'),net=require('node:net');
const {execFileSync}=require('node:child_process'),{once}=require('node:events');
const root=path.join(process.env.LOCALAPPDATA,'FitPod','m026-lan');
const local=name=>path.join(root,name);
const bin='C:/Program Files/PostgreSQL/18/bin';
const backend=path.resolve(__dirname,'../../backend');
const back=require('node:module').createRequire(path.join(backend,'package.json'));
const read=f=>fs.readFileSync(path.join(backend,f),'utf8').replaceAll('\r','');
const {Client,Pool}=back('pg');
const state=local('state.json'), cmd=process.argv[2];
const token=()=>crypto.randomBytes(24).toString('hex');
const host='127.0.0.1',database='postgres',runtime='fitpod_booking_v4';
const ca=fs.readFileSync(local('ca.pem')),cert=fs.readFileSync(local('server.pem'));
const ip=os.networkInterfaces()['Wi-Fi']?.find(x=>x.family==='IPv4'&&!x.internal)?.address;
const url='https://'+ip+':5104';
const pg=(tool,args)=>execFileSync(path.join(bin,tool),args,{windowsHide:true,timeout:90000,stdio:'ignore'});
const save=s=>{fs.writeFileSync(state+'.new',JSON.stringify(s));fs.renameSync(state+'.new',state)};
const options=(s,user)=>({host,port:s.port,database,user,password:user===runtime?s.runtime:s.password,ssl:false,connectionTimeoutMillis:4500});
async function identity(s,client){
  const {rows:[r]}=await client.query(`SELECT current_database() db,current_user AS actor,current_setting('cluster_name') marker,
    current_setting('data_directory') dir,host(inet_server_addr()) host,inet_server_port() port,current_setting('listen_addresses') addresses`);
  assert.deepEqual({...r,dir:path.resolve(r.dir)},{db:database,actor:s.marker,marker:s.marker,dir:path.resolve(s.data),host,port:s.port,addresses:host});
  assert.equal(fs.realpathSync(s.data),path.resolve(s.data));
}
async function free(host,port){
  const probe=net.createServer().listen(port,host);
  await once(probe,'listening');const result=probe.address().port;
  await new Promise(r=>probe.close(r));return result;
}
async function initialize(s,c){
  const sql=(q,p)=>c.query(q,p);
  const scripts=Object.entries({...back('./database/checks/booking_rules_sha256.json'),...back('./database/checks/booking_enforcement_sha256.json')}).map(([f,h])=>{
    const code=read('migrations/'+f);assert.equal(crypto.createHash('sha256').update(code).digest('hex'),h);return code;
  });
  assert.equal(scripts.length,5);
  await sql(read('tests/fixtures/bookingBaseline.v1.schema.sql'));
  await sql(read('tests/fixtures/bookingBaseline.v1.seed.sql'));
  await sql(`ALTER TABLE booking_passcodes DROP CONSTRAINT booking_passcodes_booking_id_fkey, ADD FOREIGN KEY(booking_id) REFERENCES bookings(id) ON DELETE CASCADE;
    INSERT INTO pods(name,status,capacity,location,hourly_rate) VALUES ('Acceptance Studio','AVAILABLE',3,'Colombo',1500);
    INSERT INTO booking_pricing_rules(rule_name,start_time,end_time,price_per_hour,applicable_days)
      VALUES('Evening peak','17:00','20:00',2100,ARRAY[0,1,2,3,4,5,6]::smallint[]);
    INSERT INTO wallets(customer_id,balance) SELECT id,50000 FROM customer_profiles;
    INSERT INTO customer_friend_requests(sender_customer_id,receiver_customer_id,status)
      SELECT a.id,b.id,'ACCEPTED' FROM users a CROSS JOIN users b WHERE a.id<b.id;`);
  for(const [i,letter] of ['a','b','c'].entries()){
    const hash=await back('bcryptjs').hash(s.accounts[i],10);
    assert.equal((await sql("UPDATE users SET name=$1,email=$2,password_hash=$3 WHERE email=$4",['Customer '+letter.toUpperCase(),letter+'@fitpod.test',hash,'baseline-'+letter+'@fitpod.test'])).rowCount,1);
  }
  for(const f of ['20261206_group_wallet_workflows','20261207_two_round_group_bookings','20261208_automatic_group_round_two','20261209_group_booking_shared_deadline','20261210_paid_booking_refunds','20261211_allow_wallet_refund_credits'])await sql(read('migrations/'+f+'.sql'));
  const day=n=>new Date(Date.now()+19800000+86400000*n).toISOString().slice(0,10);
  s.today=day(0);
  const {base}=back('./tests/fixtures/bookingTimeline');
  const rules={...base.changes,maxAdvanceBookingDays:14,soloHoldMinutes:10,groupSharedDeadlineMinutes:15,
    hours:Object.fromEntries(Array.from({length:7},(_,i)=>[i,[['06:00','23:00']]])),
    cleaning:Object.fromEntries(Array.from({length:7},(_,weekday)=>[crypto.randomUUID(),{weekday,active:true,period:['12:30','13:00']}])),
    exceptions:{[day(5)]:{period:null,reason:'Closed for maintenance'},[day(6)]:{period:['07:00','17:00'],reason:'Short day'}}};
  rules.durations[crypto.randomUUID()]={minutes:90,active:true,order:2};
  const patch={durations:{[crypto.randomUUID()]:{minutes:45,active:true,order:3}},changeoverDurationMinutes:10,availabilityIntervalMinutes:30};
  await sql(scripts[0]);
  await sql(`INSERT INTO bookings(customer_id,pod_id,booking_type,start_time,end_time,total_amount,status,hold_expires_at,occupied_until,paid_cancellation_window_minutes_snapshot)
    SELECT cp.id,p.id,'SOLO',t,t+interval '1 hour',1500,status_name,now()-interval '2 days',t+interval '75 minutes',60
    FROM customer_profiles cp CROSS JOIN pods p CROSS JOIN (VALUES ($1::timestamptz,'CANCELLED'),($2::timestamptz,'EXPIRED')) x(t,status_name)`,[day(-3)+' 09:00+0530',day(-2)+' 11:00+0530']);
  const split=scripts[1].indexOf('CREATE FUNCTION public.reject_booking_revision_write');assert(split>0);
  await sql(scripts[1].slice(0,split));
  await sql(`INSERT INTO booking_configuration_revisions(change_id,revision_number,event_type,recorded_at,activates_at,changes,created_by,actor_display_name)
    VALUES(gen_random_uuid(),1,'BASELINE',now()-interval '1 day',now()-interval '1 day',$1,NULL,NULL),
    (gen_random_uuid(),2,'PUBLISH',now(),$2,$3,'10000000-0000-4000-8000-000000000001','Synthetic fixture');
    `,[rules,day(3)+' 00:00+0530',patch]);
  await sql('UPDATE booking_settings SET configuration_version=2');
  await sql(scripts[1].slice(split));
  for(const script of scripts.slice(2)) await sql(script);
  await assert.rejects(sql('INSERT INTO booking_configuration_revisions DEFAULT VALUES'),{code:'42501'});
  // Same isolated test switch as bookingEnforcement.postgres.test.js, never mounted elsewhere.
  await sql(`CREATE ROLE fitpod_booking_v4 LOGIN PASSWORD '${s.runtime}';
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO fitpod_booking_v4;
    GRANT UPDATE(id) ON booking_settings,pods TO fitpod_booking_v4;
    GRANT UPDATE(status,payment_status,updated_at,hold_expires_at,cancelled_at,cancellation_reason) ON bookings TO fitpod_booking_v4;
    GRANT EXECUTE ON FUNCTION public.issue_booking TO fitpod_booking_v4;
    GRANT INSERT,UPDATE ON booking_participants,booking_passcodes,group_booking_workflows,group_booking_participant_terms,
    group_booking_round_authorizations,group_booking_events,group_booking_eligibility_limits,group_booking_round_two_requests,
    payments,wallet_transactions,booking_payment_refunds,revoked_auth_sessions TO fitpod_booking_v4;
    GRANT INSERT ON booking_price_breakdowns TO fitpod_booking_v4;
    GRANT UPDATE ON wallets,customer_friend_requests,customer_profiles,users TO fitpod_booking_v4;
    CREATE OR REPLACE FUNCTION public.booking_version_required() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT true'`);
  s.initialized=true;save(s);
}

function checkState(s){
  assert.match(s.marker,/^m81_[a-f0-9]{16}$/);
  assert.equal(s.data,local(s.marker));
  assert(Number.isInteger(s.port)&&s.port>=49152&&s.port<=65535);
  assert.equal(fs.realpathSync(s.data),path.resolve(s.data));
}
async function owner(s){
  const c=new Client(options(s,s.marker));await c.connect();
  try{await identity(s,c);return c;}catch(e){await c.end();throw e;}
}
async function startDb(s){
  if(!fs.existsSync(path.join(s.data,'postmaster.pid'))){
    await free(host,s.port);
    pg('pg_ctl',['-D',s.data,'-l',local(s.marker+'.log'),'-o','-h 127.0.0.1 -p '+s.port+' -c cluster_name='+s.marker,'-w','start']);
  }
  return owner(s);
}
async function stopDb(s){
  if(!fs.existsSync(path.join(s.data,'postmaster.pid')))return;
  const c=await owner(s);await c.end();
  pg('pg_ctl',['-D',s.data,'-m','fast','-w','stop']);
}
async function fresh(){
  const marker='m81_'+token().slice(0,16);
  const s={marker,data:local(marker),port:await free(host,0),password:token(),runtime:token(),
    jwt:token(),pass:token(),accounts:['a','b','c'].map(()=>token().slice(0,14)+'A!8')};
  assert(s.port>=49152);
  const pw=local(marker+'.pw');
  fs.writeFileSync(pw,s.password+'\n',{flag:'wx'});
  try{pg('initdb',['-D',s.data,'-U',marker,'-A','scram-sha-256','--pwfile',pw,'--no-locale','-E','UTF8']);}
  finally{fs.unlinkSync(pw);}
  save(s);return s;
}
function tlsCheck(){
  assert(ip&&/^192\.168\./.test(ip),'Private Wi-Fi required');
  const leaf=new crypto.X509Certificate(cert),issuer=new crypto.X509Certificate(ca);
  assert.equal(issuer.fingerprint256.replaceAll(':',''),'4DAB1EF80282525F6B3A59BAA1BE242ABCAA8AD1000C9CC104D1D7AC01E65E45');
  assert(leaf.checkIP(ip)&&leaf.verify(issuer.publicKey)&&Date.parse(leaf.validFrom)<=Date.now()&&Date.parse(leaf.validTo)>Date.now(),'LAN certificate invalid');
}
function request(route,auth,body){
  tlsCheck();
  return new Promise((resolve,reject)=>{
    const req=https.request(url+'/api/'+route,{ca,rejectUnauthorized:true,method:body?'POST':'GET',
      headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+auth}:{})}},res=>{
      let data='';res.on('data',d=>data+=d);
      res.on('end',()=>{
        try{const result=JSON.parse(data);
          if(res.statusCode>=400)throw Error(route+' '+res.statusCode+' '+result.message);
          resolve(result);
        }catch(e){reject(e);}
      });
    });
    req.on('error',reject);req.setTimeout(15000,()=>req.destroy(Error('timeout')));
    req.end(body?JSON.stringify(body):undefined);
  });
}
async function smoke(s,seed){
  assert.equal((await request('acceptance')).marker,s.marker);
  const date=n=>new Date(Date.now()+19800000+86400000*n).toISOString().slice(0,10);
  const sessions=[];
  for(const [i,l] of ['a','b','c'].entries()){
    const login=await request('auth/login',null,{email:l+'@fitpod.test',password:s.accounts[i]});
    const auth=login.data.token;assert(auth);sessions.push(auth);
    const me=await request('auth/me',auth);assert(me.success);
    const wallet=await request('wallet',auth);
    const friends=await request('group-bookings/friends',auth);
    assert.equal(friends.data.length,2);
    const history=await request('bookings/my',auth);
    assert(history.data.bookings.length>=2);
    console.log(l,'profile OK, balance',wallet.data.balance,'friends',friends.data.length,'history',history.data.bookings.length);
  }
  const [auth,b]=sessions;
  const pods=(await request('pods',auth)).data;
  const podId=pods[0].id;
  const pick=async(n,time)=>{
    const day=date(n);
    const options=await request('bookings/durations?includeOptions=1&date='+day,auth);
    const durationId=options.data.find(d=>d.durationMinutes===60).id;
    const availability=(await request('bookings/availability?date='+day+'&podId='+podId+'&durationId='+durationId,auth)).data;
    assert(availability.slots.length);
    const startTime=day+'T'+time+':00+05:30';
    console.log(day,options.data.map(d=>d.durationMinutes),availability.slots.length,'slots');
    return {podId,durationId,startTime,selectionKey:availability.selectionKey};
  };
  const closed=new Date(Date.parse(s.today)+5*86400000).toISOString().slice(0,10);
  const days=[1,2,3,4,5].filter(n=>date(n)!==closed);
  const solo=await pick(days[0],'08:00');
  const group=await pick(days[1],'15:00');
  await pick(days[3],'09:00');
  if(seed==='prepare'){
    // Only initialize an unused synthetic account. Never adjust a wallet with financial history.
    const c=await owner(s);
    try{
      const low=await c.query(`UPDATE wallets w SET balance=1000 FROM customer_profiles cp JOIN users u ON cp.user_id=u.id
        WHERE u.email='c@fitpod.test' AND w.customer_id=cp.id AND w.balance=50000
        AND NOT EXISTS(SELECT FROM wallet_transactions WHERE wallet_id=w.id)`);
      assert.equal(low.rowCount,1,'Already prepared or wallet in use');
    }finally{await c.end();}
    const paid=await pick(2,'09:00');
    const hold=(await request('bookings',b,{...paid,bookingType:'SOLO'})).data.booking;
    const route='bookings/'+hold.id;
    await request(route+'/pay-wallet',b,{});
    const confirmed=(await request(route,b)).data;
    assert.equal(confirmed.status,'CONFIRMED');
    assert(confirmed.access_passcode&&confirmed.paid_cancellation.deadline);
    console.log('B wallet confirmation, access pass and cancellation deadline verified. C insufficient-balance fixture ready.');
    return;
  }
  if(seed!=='seed')return;
  const friends=(await request('group-bookings/friends',auth)).data;
  const invitee=(await request('group-bookings/friends',b)).data;
  const selectedFriendIds=[friends.find(x=>!invitee.some(y=>y.id===x.id)).id];
  const {selectionKey,...slot}=group;
  const quote=(await request('group-bookings/friends/eligibility',auth,{...slot,participantCount:2,selectedFriendIds})).data;
  assert(quote.organizerAvailable);
  await request('group-bookings',auth,{...group,inviteeCustomerProfileIds:selectedFriendIds,requestKey:quote.requestKey,amountCents:quote.organizerShareCents});
  await request('bookings',auth,{...solo,bookingType:'SOLO'});
  const received=(await request('group-bookings/invitations',b)).data;
  assert(received && Object.keys(received).length,'Missing B invitation response');
  console.log('Created A solo and A to B invitation');
}
async function serve(s){
  const pool=new Pool({...options(s,runtime),max:6});
  const client=await pool.connect();
  const proof=(await client.query(`SELECT current_setting('cluster_name') marker,session_user actor,inet_server_port() port,
   EXISTS(SELECT FROM pg_trigger WHERE tgname='booking_publication_disabled' AND tgenabled='O') closed`)).rows[0];
  assert.deepEqual(proof,{marker:s.marker,actor:runtime,port:s.port,closed:true});client.release();
  const db=back.resolve('./src/shared/db/db');
  require.cache[db]={exports:pool,loaded:true,id:db,filename:db};
  process.env.JWT_SECRET=s.jwt;
  process.env.ACCESS_PASSCODE_ENCRYPTION_KEY=s.pass;
  assert.equal(back('./src/modules/booking/config/bookingRulesPolicy').publicationEnabled,false);
  const express=back('express'),app=express();
  app.locals.groupBooking={executor:pool,creationEnabled:true};
  app.locals.paidBookingCancellation={mode:'WALLET_REFUND',enabled:true,schemaReady:true,executor:pool};
  app.use(express.json({limit:'32kb'}));
  app.get('/api/acceptance',(req,res)=>res.json({marker:s.marker}));
  app.use('/api/auth',back('express-rate-limit')({windowMs:60000,limit:45}),(req,res,next)=>{
    if(!['POST /login','GET /me','POST /logout'].includes(req.method+' '+req.path))return res.sendStatus(403);
    next();
  },back('./src/modules/customer-identity/routes/authRoutes'));
  const wallet=back('./src/modules/payments/controllers/walletController');
  const auth=back('./src/modules/customer-identity/index').requireCustomerAuth;
  app.get('/api/wallet',auth,wallet.getWallet);
  app.get('/api/wallet/transactions',auth,wallet.getTransactions);
  app.use('/api/pods',back('./src/modules/booking/routes/podRoutes'));
  app.use('/api/bookings',(req,res,next)=>/payhere/i.test(req.path)?res.sendStatus(403):next(),back('./src/modules/booking/routes/bookingRoutes'));
  app.use('/api/group-bookings',back('./src/modules/booking/routes/groupBookingRoutes'));
  app.use((err,req,res,next)=>{
    console.error('API error',err.code,err.statusCode,err.statusCode?undefined:err.message);
    res.status(err.statusCode||500).json({success:false,message:err.statusCode?err.message:'Fixture unavailable'});
  });
  const server=https.createServer({cert,key:fs.readFileSync(local('server-key.pem')),minVersion:'TLSv1.2'},app);
  server.listen(5104,ip);await once(server,'listening');
  const dispatch=back('./src/modules/booking/repositories/twoRoundGroupRepository').dispatchTwoRound;
  let running;
  const timer=setInterval(()=>{if(!running)running=dispatch(pool).catch(e=>console.error('dispatch',e.code)).finally(()=>running=null);},3000);
  const stop=local(s.marker+'.stop');
  fs.writeFileSync(local(s.marker+'.running'),String(process.pid));
  console.log('READY',url,s.marker);
  await new Promise(resolve=>{
    const poll=setInterval(()=>{if(fs.existsSync(stop)){clearInterval(poll);resolve();}},500);
    process.once('SIGINT',()=>{clearInterval(poll);resolve();});
  });
  clearInterval(timer);server.close();server.closeIdleConnections();
  if(running)await running;
  await pool.end();
  await stopDb(s);
  if(fs.existsSync(stop))fs.unlinkSync(stop);
  fs.unlinkSync(local(s.marker+'.running'));
  console.log('STOPPED');
}

async function main(){
  assert(['start','stop','status','reset','smoke','prepare','seed','credentials','expo'].includes(cmd),'Unknown operation');
  let s=fs.existsSync(state)?JSON.parse(fs.readFileSync(state)):null;
  if(s)checkState(s);
  const active=s&&local(s.marker+'.running');
  const live=active&&fs.existsSync(active)&&(()=>{try{process.kill(Number(fs.readFileSync(active)),0);return true;}catch{return false;}})();
  if(cmd==='status'){
    if(!live){console.log('API stopped. Database PID file:',Boolean(s&&fs.existsSync(path.join(s.data,'postmaster.pid'))));return;}
    assert.equal((await request('acceptance')).marker,s.marker);
    const c=await owner(s);await c.end();console.log('READY',url+'/api',s.marker,'local PostgreSQL',s.port,s.today);return;
  }
  if(cmd==='stop'){
    if(!s)return;
    fs.writeFileSync(local(s.marker+'.metro-stop'),'stop');
    if(live){
      fs.writeFileSync(local(s.marker+'.stop'),'stop');
      for(let i=0;i<90&&fs.existsSync(active);i++)await new Promise(r=>setTimeout(r,500));
      assert(!fs.existsSync(active),'Shutdown pending');
    }else await stopDb(s);
    console.log('STOPPED');return;
  }
  if(cmd==='credentials'){
    assert(s?.initialized);s.accounts.forEach((p,i)=>console.log('abc'[i]+'@fitpod.test',p));return;
  }
  if(cmd==='reset'){
    assert(process.argv[3]==='--new-fixture'&&!live&&s,'Stop first, then reset --new-fixture');
    const c=await startDb(s);await c.end();await stopDb(s);
    fs.renameSync(state,local(s.marker+'.retired.json'));
    console.log('Retired verified fixture. Start to create new accounts and data.');return;
  }
  tlsCheck();
  if(cmd==='expo'){
    assert(live&&(await request('acceptance')).marker===s.marker);
    await free(host,8098);
    const cwd=path.resolve(__dirname,'../../customer-mobile');
    const env={...process.env,EXPO_NO_DOTENV:'1',EXPO_OFFLINE:'1',EXPO_NO_TELEMETRY:'1',EXPO_PUBLIC_API_URL:url+'/api'};
    delete env.FITPOD_ISOLATED_ENTRY;
    const signal=local(s.marker+'.metro-stop');
    if(fs.existsSync(signal))fs.unlinkSync(signal);
    setInterval(()=>{if(fs.existsSync(signal))process.exit(0);},500).unref();
    // Scope the USB packager listener to this CLI process even if Expo omits host.
    const listen=net.Server.prototype.listen;
    net.Server.prototype.listen=function(...args){
      if(Number(args[0]?.port)===8098)args[0]={...args[0],host};
      else if(Number(args[0])===8098){
        if(typeof args[1]==='string')args[1]=host;
        else args.splice(1,0,host);
      }
      return listen.apply(this,args);
    };
    process.chdir(cwd);
    Object.assign(process.env,env);
    delete process.env.FITPOD_ISOLATED_ENTRY;
    const cli=path.join(cwd,'node_modules/expo/bin/cli');
    process.argv=[process.execPath,cli,'start','--dev-client','--localhost','--port','8098','--max-workers','1'];
    require(cli);return;
  }
  if(['smoke','prepare','seed'].includes(cmd)){assert(live);return smoke(s,cmd);}
  assert(!live,'Already running');
  await free(ip,5104);
  if(!s)s=await fresh();
  checkState(s);
  const c=await startDb(s);
  try{
    if(!s.initialized){
      assert.equal((await c.query("SELECT to_regclass('public.users') u")).rows[0].u,null,'Partial initialization, stop and explicitly reset');
      await initialize(s,c);
    }
  }finally{await c.end();}
  // Deny all outbound sockets in the API process except the verified PG port.
  const connect=net.Socket.prototype.connect;
  net.Socket.prototype.connect=function(...args){
    const opts=Array.isArray(args[0])?args[0][0]:args[0];
    if(typeof opts==='number'?opts!==s.port||args[1]!==host:opts.host!==host||Number(opts.port)!==s.port)
      throw Error('Outbound connection blocked');
    return connect.apply(this,args);
  };
  await serve(s);
}
for(const k of Object.keys(process.env))if(/^(PG|DATABASE_|TEST_DATABASE|FITPOD_|PAYHERE|TUYA|SMTP|JWT_|ACCESS_PASSCODE)/i.test(k))delete process.env[k];
process.env.NODE_ENV='test';
process.env.DATABASE_URL='postgres://127.0.0.1:1/test';
process.env.FITPOD_LOCAL_PAUSE_JOBS='true';
main().catch(e=>{console.error(e.code,e.message.split('PASSWORD')[0],e.stack?.split('\n').slice(1,4));process.exit(1);});
