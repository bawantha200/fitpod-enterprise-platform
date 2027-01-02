'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {Pool}=require('pg');
const root=path.resolve(process.env.LOCALAPPDATA,'FitPod','access-097');
const dir=path.join(root,'data');
const port=16597;
const action=process.argv[2];
const pg=(file,args)=>execFileSync(path.join('C:/Program Files/PostgreSQL/18/bin',file+'.exe'),args,
  {windowsHide:true,stdio:'ignore',timeout:90000});
const fail=err=>{
  const code=/^[A-Z0-9_]{2,40}$/.test(err?.code)?err.code:'FAILED';
  console.error('Demo stopped',code,err?.bookingCheck||'',err?.position||'',
    String(err?.stack).split('\n').filter(l=>l.includes('access-demo')).map(l=>l.match(/\w+\.cjs:\d+/)?.[0]).join(' '));
  process.exitCode=1;
};
process.on('uncaughtException',err=>{fail(err);process.exit(1);});
async function main(){
  if(process.env.NODE_ENV!=='test'||process.cwd()!==root||process.env.DATABASE_URL)throw Error();
  const config=JSON.parse(fs.readFileSync(0,'utf8').trim());
  if(!/^[a-f0-9]{64}$/.test(config.marker))throw Error();
  const marker='access097_'+config.marker.slice(0,24);
  const cluster=path.join(root,'initialized');
  if(action==='Init'&&!fs.existsSync(dir)){
    const pw=path.join(root,'bootstrap');
    fs.writeFileSync(pw,config.setup+'\n',{flag:'wx'});
    try{pg('initdb',['-D',dir,'--username=fitpod_fixture','-A','scram-sha-256','--pwfile='+pw,'--no-locale','-E','UTF8']);}
    finally{fs.unlinkSync(pw);}
    fs.appendFileSync(path.join(dir,'postgresql.conf'),"\ncluster_name='"+marker+"'\nlisten_addresses='127.0.0.1'\nport=16597\nlog_min_error_statement=panic\nlog_statement=none\n");
    fs.writeFileSync(cluster,marker,{flag:'wx'});
  }
  if(fs.realpathSync(dir)!==dir || fs.readFileSync(cluster,'utf8')!==marker ||
    !fs.readFileSync(path.join(dir,'postgresql.conf'),'utf8').includes("cluster_name='"+marker+"'"))throw Error();
  const pools=[];
  async function connect(user,password){
    if(!/^[a-f0-9]{64}$/.test(password))throw Error();
    const pool=new Pool({user,password,host:'127.0.0.1',port,database:'postgres',ssl:false,max:4,connectionTimeoutMillis:4000});
    pools.push(pool);
    const {rows:[ok]}=await pool.query(`SELECT 1 FROM pg_roles WHERE rolname=current_user AND current_user=session_user
      AND session_user=$1 AND current_database()='postgres' AND current_setting('cluster_name')=$2
      AND current_setting('neon.branch_id',true) IS NULL AND inet_server_addr()='127.0.0.1'
      AND inet_server_port()=16597 AND (NOT rolsuper OR session_user='fitpod_fixture')`,[user,marker]);
    if(!ok)throw Error();
    return pool;
  }
  try{
    if(['Database','Init','StopDatabase'].includes(action)){
      const stop=action==='StopDatabase';
      await require('./cluster.cjs')({dir,port,marker,stop,verify:async started=>{
        const pool=action==='Init'?await connect('fitpod_fixture',config.setup):await connect('fitpod_booking_v4',config.booking);
        const {rows:[result]}=await pool.query('SELECT abs(extract(epoch FROM pg_postmaster_start_time())-$1::numeric)<5 AS matches',[started]);
        if(!result.matches)throw Error();
        if(stop)await pools.pop().end();
      }});
      if(action!=='Init'){
        console.log(stop?'Isolated database stopped':'Isolated database ready on 16597');
        return;
      }
    }
    if(action==='Init'){
      const db=await connect('fitpod_fixture',config.setup);
      const {rows:[info]}=await db.query("SELECT current_setting('data_directory') dir,to_regclass('public.users') installed");
      if(path.resolve(info.dir)!==dir)throw Error();
      if(!info.installed)await require('./install.cjs')(db,config);
      else if(!fs.existsSync('ready'))throw Error('Incomplete installation');
      if(!fs.existsSync('profiles-v1')){
        await db.query(`BEGIN;
          ALTER TABLE customer_profiles ADD COLUMN IF NOT EXISTS date_of_birth date;
          CREATE TABLE IF NOT EXISTS user_auth_providers(user_id uuid REFERENCES users,provider text,direct_issuer text);
          GRANT SELECT ON user_auth_providers TO fitpod_shared_runtime;
          GRANT UPDATE(id) ON users TO fitpod_shared_runtime;
          REVOKE SELECT ON users FROM fitpod_booking_v4;
          GRANT SELECT(id,name,user_type,account_status,deleted_at) ON users TO fitpod_booking_v4;
          COMMIT`);
        fs.writeFileSync('profiles-v1','097',{flag:'wx'});
      }
      console.log('Isolated cluster initialized');return;
    }
    if(!fs.existsSync('ready'))throw Error();
    if(action==='Evidence')return await require('./evidence.cjs')(await connect('fitpod_fixture',config.setup),config.store);
    if(action==='Check'){
      const pool=await connect('fitpod_booking_v4',config.booking);
      const client=await pool.connect();
      try{
        console.log('Booking readiness',await require('../../src/modules/booking/repositories/bookingReadiness').readiness(client));
        const {rows:[counts]}=await client.query(`SELECT
          (SELECT count(*) FROM bookings) bookings,
          (SELECT count(*) FROM payments WHERE status='SUCCESS') paid,
          (SELECT count(*) FROM booking_payment_refunds) refunds,
          (SELECT count(*) FROM booking_passcodes) confirmations,
          has_table_privilege('fitpod_access_worker','payments','UPDATE') worker_writes_payments,
          has_table_privilege('fitpod_booking_v4','fitpod_access.booking_access_provisions','SELECT') direct_queue_read`);
        if(counts.worker_writes_payments||counts.direct_queue_read)throw Error();
        console.log('Synthetic evidence',counts);
      }
      finally{client.release();}
      return;
    }
    if(process.env.FITPOD_ACCESS_MOCK_ENABLED!=='true')throw Error();
    if(config.cipher)process.env.ACCESS_PASSCODE_ENCRYPTION_KEY=config.cipher;
    if(config.jwt)process.env.JWT_SECRET=config.jwt;
    await require('./runtime.cjs')({config,action,port,connect,pools,root});
  }finally{await Promise.all(pools.map(pool=>pool.end()));}
}
main().catch(fail);
