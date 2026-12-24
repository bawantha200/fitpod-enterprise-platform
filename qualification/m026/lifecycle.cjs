// Run from repository root. The existing enforcement test supplies its own
// identity-verified cluster, grants, assertions, timeout and cleanup unchanged.
const Module=require('node:module');
const fs=require('node:fs');
const path=require('node:path');
const {fork}=require('node:child_process');
const {once}=require('node:events');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const file=path.resolve(__dirname,'../../backend/tests/bookingEnforcement.postgres.test.js');
const back=Module.createRequire(file);
const jwt=back('jsonwebtoken');
assert.equal(process.env.DATABASE_URL,'postgres://127.0.0.1:1/test');
assert.equal(process.env.M02_LOCAL_PG,'1');
const restart=process.argv[2]==='restart';

global.checkHttp07=async function({a,marker,data,password,port,podId,input,t}){
  const secret=crypto.randomUUID();
  const token=(userId,userType='CUSTOMER')=>jwt.sign({userId,userType},secret,{expiresIn:'10m'});
  const organizer=token(input.userId);
  const participant=token('10000000-0000-4000-8000-000000000002');
  let child,origin,connection;
  const stop=async()=>{
    if(!child || child.exitCode!==null || child.signalCode!==null) return;
    const ended=once(child,'exit');
    child.kill();
    await ended;
  };
  async function launch(dropCommit=false){
    await stop();
    child=fork(path.join(__dirname,'api.cjs'),[],{windowsHide:true,env:{
      NODE_ENV:'test',DATABASE_URL:process.env.DATABASE_URL,JWT_SECRET:secret,
      ACCESS_PASSCODE_ENCRYPTION_KEY:process.env.ACCESS_PASSCODE_ENCRYPTION_KEY,
      FITPOD_LOCAL_PAUSE_JOBS:'true',SystemRoot:process.env.SystemRoot,PATH:process.env.PATH
    }});
    const started=new Promise((resolve,reject)=>{
      child.once('message',resolve);
      child.once('exit',()=>reject(Error('API exited before startup')));
      child.once('error',reject);
    });
    child.send({marker,data,password,port,dropCommit,listen:connection?.port});
    connection=await started;
    origin='http://127.0.0.1:'+connection.port+'/api';
    t.diagnostic('API PID '+connection.pid+' DB PID '+connection.dbPid);
  }
  async function request(url,body,status=200,bearer=organizer){
    const response=await fetch(origin+url,{method:body?'POST':'GET',
      headers:{'Content-Type':'application/json',...(bearer?{Authorization:'Bearer '+bearer}:{})},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000)});
    const json=await response.json();
    assert.equal(response.status,status,url+' HTTP '+response.status+' '+(json.message||''));
    return json;
  }
  try {
    await a.query('GRANT SELECT ON revoked_auth_sessions,booking_passcodes TO fitpod_booking_v4');
    await a.query(`GRANT UPDATE(removed_reason) ON group_booking_participant_terms TO fitpod_booking_v4;
      GRANT UPDATE(round_number) ON group_booking_workflows TO fitpod_booking_v4;
      GRANT DELETE ON group_booking_round_authorizations TO fitpod_booking_v4;
      GRANT INSERT ON group_booking_round_two_requests TO fitpod_booking_v4;
      INSERT INTO customer_friend_requests(sender_customer_id,receiver_customer_id,status)
      VALUES ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','ACCEPTED')`);
    await launch();
    await request('/bookings/my',null,401,null);
    await request('/bookings/my',null,401,token(input.userId,'STAFF'));
    const date='2090-01-19';
    const {data:[duration],options}=await request('/bookings/durations?includeOptions=1&date='+date);
    const {data:schedule}=await request('/bookings/availability?'+new URLSearchParams({podId,date,durationId:duration.id}));
    assert.equal(schedule.selectionKey,options.selectionKey);
    const pick=hour=>schedule.slots.find(s=>s.startTime===new Date(date+'T'+hour+':00:00+05:30').toISOString()).startTime;
    const selection={podId,durationId:duration.id,selectionKey:options.selectionKey,startTime:pick('08')};
    const solo={...selection,bookingType:'SOLO'};
    await request('/bookings',{...solo,selectionKey:'stale'},409);
    const {data:{booking}}=await request('/bookings',solo,201);
    assert.equal(booking.configuration_revision,undefined);
    const evidence=async id=>(await a.query('SELECT configuration_revision,hold_expires_at,occupied_until FROM bookings WHERE id=$1',[id])).rows[0];
    const issued=await evidence(booking.id);
    assert.equal(issued.configuration_revision,'4');
    const url='/bookings/'+booking.id;
    const group={...selection,startTime:pick('12'),amountCents:75000,requestKey:crypto.randomUUID(),
      inviteeCustomerProfileIds:input.inviteeCustomerProfileIds};
    const {data:{booking:shared}}=await request('/group-bookings',group,201);
    const groupIssued=await evidence(shared.id);
    if(restart) await require('./recovery.cjs')({origin,token:organizer,userId:input.userId,booking,launch,t});
    assert.deepEqual(await evidence(shared.id),groupIssued);
    assert.equal((await request('/group-bookings',group)).data.booking.id,shared.id);
    assert.equal((await request(url)).data.hold_expires_at,issued.hold_expires_at.toISOString());
    await request('/bookings',solo,409);
    async function lostCommit(route,body){
      await launch(true);
      const ended=once(child,'exit');
      await assert.rejects(request(route,body),{name:'TypeError'});
      assert.equal((await ended)[0],18);
      await launch();
    }
    if(restart){
      await lostCommit(url+'/pay-wallet',{});
      await request(url+'/pay-wallet',{},409);
    }else await request(url+'/pay-wallet',{});
    const confirmed=(await request(url)).data;
    assert.equal(confirmed.status,'CONFIRMED');
    assert.ok(confirmed.access_passcode);
    assert.ok(confirmed.paid_cancellation.deadline);
    const response='/group-bookings/'+shared.id+'/invitations/respond';
    await request(response,{round:1,response:'ACCEPTED',amountCents:75000},200,participant);
    if(restart) await launch();
    const count=async(sql,id)=>(await a.query(sql,[id])).rowCount;
    for(const id of [booking.id,shared.id]){
      assert.equal(await count('SELECT FROM booking_passcodes WHERE booking_id=$1',id),1);
      assert.equal((await request('/bookings/'+id)).data.status,'CONFIRMED');
    }
    assert.equal(await count("SELECT FROM payments WHERE booking_id=$1 AND status='SUCCESS' AND amount=750",shared.id),2);
    assert.equal(await count("SELECT FROM payments WHERE booking_id=$1 AND status='SUCCESS'",booking.id),1);
    const more={...group,startTime:pick('16'),requestKey:crypto.randomUUID(),amountCents:50000,
      inviteeCustomerProfileIds:[...input.inviteeCustomerProfileIds,'20000000-0000-4000-8000-000000000003']};
    const revised=(await request('/group-bookings',more,201)).data.booking;
    const answer='/group-bookings/'+revised.id+'/invitations/respond';
    await request(answer,{round:1,response:'ACCEPTED',amountCents:50000},200,participant);
    await request(answer,{round:1,response:'DECLINED'},200,token('10000000-0000-4000-8000-000000000003'));
    assert.equal((await evidence(revised.id)).hold_expires_at.toISOString(),revised.hold_expires_at);
    await request(answer,{round:2,response:'ACCEPTED',amountCents:75000});
    await request(answer,{round:2,response:'ACCEPTED',amountCents:75000},200,participant);
    assert.equal((await request('/bookings/'+revised.id)).data.status,'CONFIRMED');
    assert.equal(await count('SELECT FROM booking_passcodes WHERE booking_id=$1',revised.id),1);
    assert.equal(await count("SELECT FROM payments WHERE booking_id=$1 AND amount=750 AND status='SUCCESS'",revised.id),2);
    const cancelled=(await request('/group-bookings',{...group,startTime:pick('20'),requestKey:crypto.randomUUID()},201)).data.booking;
    await request('/group-bookings/'+cancelled.id+'/cancel',{});
    assert.equal((await request('/bookings/'+cancelled.id)).data.status,'CANCELLED');
    await request(url+'/cancel-paid',{});
    await request(url+'/cancel-paid',{});
    assert.equal(await count('SELECT FROM booking_payment_refunds WHERE booking_id=$1',booking.id),1);
    if(restart){
      const late={...solo,startTime:pick('10')};
      await lostCommit('/bookings',late);
      const rows=(await request('/bookings/my')).data.bookings.filter(row=>row.start_time===late.startTime);
      assert.equal(rows.length,1);
      await request('/bookings',late,409);
      const pending=rows[0];
      await a.query(`INSERT INTO payments(customer_id,booking_id,payment_type,amount,payment_gateway,merchant_order_id,status)
        SELECT customer_id,id,'BOOKING',total_amount,'PAYHERE','BK-http-pending','PENDING' FROM bookings WHERE id=$1`,[pending.id]);
      await launch();
      const current=(await request('/bookings/my')).data.bookings.find(row=>row.id===pending.id);
      assert.equal(current.payhere_order_id,'BK-http-pending');
      assert.equal(current.hold_expires_at,pending.hold_expires_at);
      await a.query('REVOKE SELECT ON booking_configuration_revisions FROM fitpod_booking_v4');
      try {
        await request('/bookings/durations?includeOptions=1',null,500);
        assert.equal((await request('/bookings/'+pending.id)).data.hold_expires_at,pending.hold_expires_at);
      } finally {await a.query('GRANT SELECT ON booking_configuration_revisions TO fitpod_booking_v4');}
      await request('/bookings/durations?includeOptions=1');
      const ended=once(child,'exit');
      await a.query('SELECT pg_terminate_backend($1)',[connection.dbPid]);
      assert.equal((await ended)[0],17);
      await launch();
      assert.equal((await request(url)).data.status,'CANCELLED');
      assert.equal((await request('/bookings/'+shared.id)).data.status,'CONFIRMED');
    }
    t.diagnostic('HTTP issued, recovered, settled, replayed and refunded');
  } finally {await stop();}
};
const marker='      const raceClient=await connect(\'postgres\');';
const original=fs.readFileSync(file,'utf8');
assert.equal(original.split(marker).length,2);
const copy=new Module(file,module);
copy.filename=file;
copy.paths=Module._nodeModulePaths(path.dirname(file));
copy._compile(original.replace(marker,'      await global.checkHttp07({a,marker,data,password,port,podId,input,t});\n'+marker),file);
