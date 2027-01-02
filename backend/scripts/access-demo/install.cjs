'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const bcrypt=require('bcryptjs');
const read=file=>fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8').replaceAll('\r\n','\n');

module.exports=async function install(pool,config){
  const client=await pool.connect();
  const query=(sql,args)=>client.query(sql,args);
  // One atomic initialization. Preserve all identity predicates and reset LOCAL ROLE after each script.
  async function batch(sql){
    await query(sql.replace(/^BEGIN(?: READ ONLY)?;$/m,'').replace(/^COMMIT;$/m,''));
    await query('RESET ROLE');
  }
  try {
    await query('BEGIN');
    await query("SELECT pg_advisory_xact_lock(97097)");
    await batch(read('tests/fixtures/bookingBaseline.v1.schema.sql'));
    await batch(read('tests/fixtures/bookingBaseline.v1.seed.sql'));
    for(const name of ['20261206_group_wallet_workflows','20261207_two_round_group_bookings',
      '20261208_automatic_group_round_two','20261209_group_booking_shared_deadline',
      '20261210_paid_booking_refunds','20261211_allow_wallet_refund_credits']){
      await batch(read('migrations/'+name+'.sql'));
    }
    const {base}=require('../../tests/fixtures/bookingTimeline');
    const manifest={...require('../../database/checks/booking_rules_sha256.json'),
      ...require('../../database/checks/booking_enforcement_sha256.json')};
    for(const [name,expected] of Object.entries(manifest)){
      const sql=read('migrations/'+name);
      if(crypto.createHash('sha256').update(sql).digest('hex')!==expected)throw Error();
      if(name.includes('configuration_revisions')){
        const i=sql.indexOf('CREATE TRIGGER booking_publication_disabled');
        if(i<1)throw Error();
        await batch(sql.slice(0,i));
        await query(`INSERT INTO booking_configuration_revisions
          (id,change_id,revision_number,event_type,recorded_at,activates_at,changes)
          VALUES ($1,$2,1,'BASELINE',$3,$3,$4)`,[base.id,base.change,base.recorded,base.changes]);
        await batch(sql.slice(i));
      }else await batch(sql);
    }
    await query(`CREATE OR REPLACE FUNCTION public.booking_version_required() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT true';
      CREATE ROLE fitpod_shared_runtime NOINHERIT;
      CREATE ROLE fitpod_booking_v4 NOINHERIT;
      ALTER TABLE pods ADD tuya_device_id varchar(150) UNIQUE;
      ALTER TABLE payments ADD cafe_order_id uuid, ADD request_key uuid, ADD cancelled_at timestamptz;
      ALTER TABLE booking_passcodes ADD UNIQUE(booking_id);
      CREATE TABLE access_logs(id uuid PRIMARY KEY, booking_id uuid REFERENCES bookings,
        customer_id uuid REFERENCES customer_profiles, access_time timestamptz, access_result text, access_method text);
      INSERT INTO pods(name,location,capacity,status,hourly_rate,tuya_device_id)
        SELECT 'Demo Pod '||n,'Colombo',4,'AVAILABLE',1500,'mock:'||gen_random_uuid() FROM generate_series(1,6) n;
      GRANT SELECT ON users,customer_profiles,pods,wallets,payments,wallet_transactions,revoked_auth_sessions,
        booking_payment_refunds,bookings TO fitpod_shared_runtime;
      GRANT INSERT ON revoked_auth_sessions TO fitpod_shared_runtime;
      GRANT SELECT ON users,customer_profiles,pods,booking_settings,booking_configuration_revisions,booking_durations,
        booking_pricing_rules,operating_hours,cleaning_windows,booking_schedule_exceptions,customer_friend_requests,
        booking_price_breakdowns TO fitpod_booking_v4;
      GRANT UPDATE(id) ON booking_settings TO fitpod_booking_v4;
      GRANT INSERT ON booking_price_breakdowns TO fitpod_booking_v4;
      GRANT EXECUTE ON FUNCTION public.issue_booking TO fitpod_booking_v4;
      GRANT SELECT,INSERT,UPDATE ON group_booking_workflows,group_booking_participant_terms,
        group_booking_round_authorizations,group_booking_events,group_booking_eligibility_limits,
        group_booking_round_two_requests TO fitpod_booking_v4;`);
    const grants=read('tests/fixtures/accessBaseline.sql');
    await query(grants.slice(grants.indexOf('GRANT SELECT ON bookings,pods,payments,wallets')));
    await query(read('tests/fixtures/paymentRetirement.sql').replace('p.cafe_cancelled_at','p.cancelled_at')
      .replace('p.topup_request_key','p.request_key').replace('OR p.topup_cancelled_at IS NOT NULL','')
      .replace('__COHORT__','SELECT NULL::text WHERE false'));
    for(const account of ['owner','paid','unpaid','unrelated']){
      await query(`WITH u AS (INSERT INTO users(name,email,password_hash,user_type,account_status)
        VALUES($1,$2,$3,'CUSTOMER','ACTIVE') RETURNING id),
        c AS (INSERT INTO customer_profiles(user_id,phone) SELECT id,'0770000000' FROM u RETURNING id)
        INSERT INTO wallets(customer_id,balance) SELECT id,50000 FROM c`,
        ['Demo '+account,account+'@access.test',await bcrypt.hash(config[account],12)]);
    }
    const folder='database/proposals/access/';
    const scripts=fs.readdirSync(path.resolve(__dirname,'../..',folder)).filter(f=>/^20270101_0[1-7]_.*\.sql$/.test(f)).sort();
    if(scripts.length!==7)throw Error();
    for(const file of scripts)await batch(read(folder+file));
    for(const [name,secret] of Object.entries({fitpod_booking_v4:config.booking,fitpod_shared_runtime:config.shared,fitpod_access_worker:config.worker})){
      if(!/^[a-f0-9]{64}$/.test(secret))throw Error();
      await query("ALTER ROLE "+name+" LOGIN PASSWORD '"+secret+"'");
    }
    await query('COMMIT');
    fs.writeFileSync('ready','097',{flag:'wx'});
  }catch(err){await query('ROLLBACK');throw err;}
  finally{client.release();}
};
