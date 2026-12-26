// Local manual review only. Cluster bootstrap from adminBookingRules.postgres.test.js.
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const assert=require('node:assert/strict'), {execFileSync}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const backend=path.resolve(__dirname,'../../backend'),web=path.resolve(__dirname,'../../web-app');
const back=require('node:module').createRequire(path.join(backend,'package.json'));
const {Client,Pool}=back('pg');
const read=f=>fs.readFileSync(path.join(backend,f),'utf8').replaceAll('\r\n','\n');
const state=path.join(require('node:os').tmpdir(),'fitpod-m026-review-5274');
if(process.argv[2]==='stop'){fs.writeFileSync(state+'.stop',fs.readFileSync(state,'utf8'));return;}
process.env.DATABASE_URL='postgres://127.0.0.1:1/test';
process.env.FITPOD_LOCAL_PAUSE_JOBS='true';
process.env.FITPOD_LOCAL_ADMIN='true';
process.env.FITPOD_LOCAL_API_TLS_PORT='5104';
process.env.NODE_ENV='development';
async function main(){
 let pool,server,vite;
  const bin = 'C:/Program Files/PostgreSQL/18/bin';
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fitpod-m02-'));
  const data = path.join(root, 'data');
  const password = crypto.randomUUID();
  const marker = 'm02_' + crypto.randomBytes(8).toString('hex');
  const port = crypto.randomInt(49152, 64000);
  const pw = path.join(root, 'pw');
  const run = (name, args) => execFileSync(path.join(bin, name), args, {
    windowsHide: true, stdio: 'ignore', timeout: 30000
  });
  let started = false;
  try {
    fs.writeFileSync(pw, password + '\n', { mode: 0o600 });
    run('initdb', ['-D',data,'-U',marker,'-A','scram-sha-256','--pwfile',pw,'--no-locale','-E','UTF8']);
    fs.unlinkSync(pw);
    run('pg_ctl',['-D',data,'-l',path.join(root,'log'),'-o',
      '-h 127.0.0.1 -p ' + port + ' -c cluster_name=' + marker,'-w','start']);
    started = true;
    const connect = async database => {
      const c = new Client({database,host:'127.0.0.1',port,user:marker,password,ssl:false,connectionTimeoutMillis:4000});
      await c.connect();
      const {rows:[id]} = await c.query(`SELECT current_database() db, current_user AS actor,
        current_setting('cluster_name') marker, current_setting('data_directory') dir,
        host(inet_server_addr()) host, inet_server_port() port, current_setting('server_version') version`);
      assert.match(id.version, /^18\./);
      assert.equal(id.marker, marker);
      assert.equal(id.actor, marker);
      assert.equal(id.db, database);
      assert.equal(id.host, '127.0.0.1');
      assert.equal(id.port, port);
      assert.equal(path.resolve(id.dir), path.resolve(data));
      console.log([id.version,id.marker,id.host,id.port,id.db].join(' '));
      return c;
    };
    const client = await connect('postgres');

    const sql=s=>client.query(s);
    await sql(read('tests/fixtures/bookingBaseline.v1.schema.sql'));
    await sql(read('tests/fixtures/bookingBaseline.v1.seed.sql'));
    await sql("ALTER TABLE users DROP CONSTRAINT users_user_type_check; INSERT INTO pods(name,status) VALUES('Demo Pod','AVAILABLE')");
    const staff=read('tests/fixtures/staffSessionPostgres.js');
    await sql(staff.slice(staff.indexOf('CREATE TABLE public.roles'),staff.indexOf('CREATE TABLE public.revoked_auth_sessions'))+
      staff.slice(staff.indexOf('CREATE TABLE public.staff_sessions'),staff.indexOf('WHERE consumed_at IS NULL;')+'WHERE consumed_at IS NULL;'.length));
    await sql("INSERT INTO roles VALUES(1,'ADMIN')");
    const admin=crypto.randomUUID();
    await client.query("INSERT INTO users(id,name,email,password_hash,user_type,account_status) VALUES($1,'Review Admin','review@fitpod.test',$2,'STAFF','ACTIVE')",[admin,await back('bcryptjs').hash('GymReview!74Demo',10)]);
    await client.query("INSERT INTO staff_profiles VALUES($1,1,'REV001')",[admin]);
    for(const f of ['20261206_group_wallet_workflows','20261207_two_round_group_bookings','20261208_automatic_group_round_two','20261209_group_booking_shared_deadline'])
      await sql(read('migrations/'+f+'.sql'));
    const {base}=back('./tests/fixtures/bookingTimeline');
    base.changes.durations[crypto.randomUUID()]={minutes:90,active:true,order:2};
    base.changes.cleaning[crypto.randomUUID()]={weekday:1,period:['12:30','13:00'],active:true};
    const manifests=['booking_rules','booking_enforcement'].flatMap(f=>Object.entries(JSON.parse(read('database/checks/'+f+'_sha256.json'))));
    assert.equal(manifests.length,5);
    const day=(await sql("SELECT ((now() AT TIME ZONE 'Asia/Colombo')::date+2)::text AS day")).rows[0].day;
    for(const [f,h] of manifests){
      const script=read('migrations/'+f);
      assert.equal(crypto.createHash('sha256').update(script).digest('hex'),h);
      if(f.startsWith('20261222_02')){
        // Insert fixtures in the private DDL transaction before the table is visible.
        const i=script.indexOf('CREATE FUNCTION public.reject_booking_revision_write');
        assert(i>0);
        await sql(script.slice(0,i));
        await client.query(`INSERT INTO booking_configuration_revisions(change_id,revision_number,event_type,recorded_at,activates_at,changes,created_by,actor_display_name)
          VALUES(gen_random_uuid(),1,'BASELINE',$1,$1,$2,NULL,NULL),
          (gen_random_uuid(),2,'PUBLISH','2025-01-02 UTC','2025-01-02 UTC','{"soloHoldMinutes":6}',$3,'Review Admin'),
          (gen_random_uuid(),3,'PUBLISH',now(),((now() AT TIME ZONE 'Asia/Colombo')::date+14)::timestamp AT TIME ZONE 'Asia/Colombo','{"changeoverDurationMinutes":20}',$3,'Review Admin');
          `,[base.recorded,base.changes,admin]);
        await sql('UPDATE booking_settings SET configuration_version=3');
        await sql(script.slice(i));
      }else await sql(script);
      if(f.startsWith('20261222_01')) await client.query(`INSERT INTO bookings(customer_id,pod_id,booking_type,start_time,end_time,total_amount,hold_expires_at,occupied_until,paid_cancellation_window_minutes_snapshot)
       SELECT '20000000-0000-4000-8000-000000000001',id,'SOLO',$1::timestamptz,$1::timestamptz+interval '1 hour',100,now()+interval '24 hours',$1::timestamptz+interval '75 minutes',60 FROM pods LIMIT 1`,[day+' 10:00+0530']);
      console.log('Verified and installed',f);
    }
    await assert.rejects(sql('INSERT INTO booking_configuration_revisions DEFAULT VALUES'),{code:'42501'});
    assert.equal(back('./src/modules/booking/config/bookingRulesPolicy').publicationEnabled,false);
    const secret=crypto.randomBytes(24).toString('hex');
    await sql("CREATE ROLE review_runtime LOGIN PASSWORD '"+secret+"'; GRANT USAGE ON SCHEMA public TO review_runtime; GRANT SELECT ON ALL TABLES IN SCHEMA public TO review_runtime; GRANT UPDATE(id) ON booking_settings TO review_runtime; GRANT INSERT,UPDATE,DELETE ON staff_sessions,staff_refresh_tokens TO review_runtime; GRANT UPDATE(id) ON users,roles TO review_runtime; GRANT UPDATE(user_id) ON staff_profiles TO review_runtime");
    await client.end();
    pool=new Pool({database:'postgres',host:'127.0.0.1',port,user:'review_runtime',password:secret,ssl:false,connectionTimeoutMillis:4000});
    assert.equal((await pool.query("SELECT current_setting('cluster_name') AS marker")).rows[0].marker,marker);
    const app=back('express')(),origin='https://localhost:5274';
    app.locals.staffAuthorization={signingKey:crypto.randomBytes(32)};
    const sessions=app.locals.adminPersistentSessions=back('./src/modules/staff/config/adminPersistentSessions').createAdminPersistentSessions(pool,app.locals.staffAuthorization,{
      NODE_ENV:'development',ADMIN_PERSISTENT_SESSIONS_ENABLED:'true',ADMIN_SESSION_ORIGIN:origin,ADMIN_PERSISTENT_SESSION_PROTOCOL:'browser-v1'});
    const next=(req,res,n)=>n();
    app.use('/api',back('./src/modules/staff/routes/staffAuthRoutes').createStaffAuthRouter(next,next,sessions));
    app.use('/api/admin/booking-rules',back('./src/modules/booking/routes/adminBookingRulesRoutes').createAdminBookingRulesRouter({pool,requireAdminAuth:back('./src/modules/staff/middleware/requireAdminAuth')}));
    const tls=f=>fs.readFileSync(path.join(process.env.LOCALAPPDATA,'FitPod','local-https',f));
    server=require('node:https').createServer({cert:tls('localhost.pem'),key:tls('localhost-key.pem')},app);
    server.listen(5104,'127.0.0.1');
    await require('node:events').once(server,'listening');
    process.chdir(web);
    const {createServer}=await import(pathToFileURL(path.join(web,'node_modules/vite/dist/node/index.js')));
    vite=await createServer({root:web,envFile:false,cacheDir:path.join(root,'cache'),server:{host:'localhost',port:5274,strictPort:true}});
    assert.equal(vite.config.server.proxy['^/api(?:[/?]|$)'].target,'https://127.0.0.1:5104');
    await vite.listen();
    fs.writeFileSync(state,marker);
    console.log('READY',origin,'conflict',day,root);
    await new Promise(resolve=>{
      const timer=setInterval(()=>{if(fs.existsSync(state+'.stop')&&fs.readFileSync(state+'.stop','utf8')===marker){clearInterval(timer);resolve()}},500);
      process.once('SIGINT',resolve);
    });
  }finally{
    if(vite) await vite.close();
    if(server){server.close();server.closeAllConnections()}
    if(pool) await pool.end();
    if(started) run('pg_ctl',['-D',data,'-m','fast','-w','stop']);
    console.log('STOPPED');
  }
}
main().catch(e=>{console.error(e.message,e.stack?.split('\n').slice(1,4));process.exit(1)});
