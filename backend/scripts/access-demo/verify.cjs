'use strict';
const https=require('node:https');
const assert=require('node:assert/strict');
module.exports=async function verify(config,tls,action){
  if(action==='Browser')return require('./browser.cjs')(config.owner,config.acceptance);
  async function api(route,body,token,expected=[200,201]){
    const result=await new Promise((resolve,reject)=>{
      const req=https.request({hostname:'127.0.0.1',port:5297,path:'/api/'+route,method:body?'POST':'GET',
        servername:'localhost',ca:tls('ca'),headers:{host:'localhost:5297','Content-Type':'application/json',
          ...(token?{Authorization:'Bearer '+token}:{})}},res=>{
        let text='';
        res.on('data',chunk=>text+=chunk);
        res.on('end',()=>resolve({status:res.statusCode,value:JSON.parse(text)}));
      });
      req.on('error',reject);
      req.end(body?JSON.stringify(body):undefined);
    });
    console.log(route.split('?')[0].replace(/[a-f0-9-]{36}/g,':id'),result.status);
    if(!expected.includes(result.status))throw Error();
    return result.value.data;
  }
  const tokens={};
  for(const role of ['owner','paid','unpaid','unrelated']){
    tokens[role]=(await api('auth/login',{email:role+'@access.test',password:config[role]})).token;
    assert.ok(tokens[role]);
    await api('auth/me',null,tokens[role]);
  }
  const owner=tokens.owner;
  await api('auth/profile',null,owner);
  if(['Inspect','Exercise','CancelGroup'].includes(action)){
    const id=require('node:fs').readFileSync('group-id','utf8');
    const route='bookings/'+id+'/access';
    const status=await api(route+'/status',null,owner);
    assert.ok(status.provider==='MOCK' && !('passcode' in status));
    const pass=await api(route,null,owner);
    const paid=await api(route,null,tokens.paid);
    const unpaid=await api(route,null,tokens.unpaid,[200,403]);
    await api(route,null,tokens.unrelated,[403]);
    assert.ok(!unpaid?.passcode);
    assert.ok(pass.state==='ACTIVE' && /^\d{6}$/.test(pass.passcode) && pass.passcode===paid.passcode);
    console.log('Shared active pass verified. Unpaid and unrelated denied.');
    if(action==='CancelGroup'){
      const balances=async()=>Promise.all([owner,tokens.paid].map(async t=>Number((await api('wallet',null,t)).balance)));
      const before=await balances();
      for(let i=0;i<2;i++)await api('bookings/'+id+'/cancel-paid',{},owner);
      for(const t of [owner,tokens.paid]){
        const result=await api(route,null,t);
        assert.ok(result.state==='CANCELLED'&&!result.passcode);
      }
      const after=await balances();
      assert.ok(after.every((amount,i)=>amount-before[i]===750));
      const storage=require('./storage.cjs')('mock.bin',config.store);
      for(let n=0;n<20;n++){
        const snapshot=storage.load();
        const row=snapshot.records.get('mock:'+id);
        if(row?.removeAt && row.removeAt<=Date.now()){
          // Use a private snapshot so this check cannot race the live mock writer.
          assert.ok(Date.now()<row.end);
          let saved;
          const provider=require('../../src/modules/booking/access/smartLockProvider').createProvider({
            isolated:true,provider:'mock',clock:Date.now,storage:{load:()=>snapshot,save:value=>{saved=value;}},
            capabilities:{numeric:true,digits:6,scheduled:true,revocable:true,confirmation:true}
          });
          const event=provider.keypad({booking:'mock:'+id,device:row.device,code:pass.passcode,
            eventId:'mock:'+require('node:crypto').randomUUID()});
          if(event.granted || saved?.events.get(event.eventId)!==event)throw Error();
          console.log('Cancelled, both shares refunded once, simulated removal confirmed and previously valid code denied');
          return;
        }
        await new Promise(resolve=>setTimeout(resolve,500));
      }
      throw Error();
    }
    return {bookingId:id,code:pass.passcode};
  }
  const pods=await api('pods',null,owner);
  const wallet=await api('wallet',null,owner);
  await api('bookings/my',null,owner);
  const date=new Date(Date.now()+86400000).toISOString().slice(0,10);
  const podId=pods[0].id;
  const durations=await api('bookings/durations?includeOptions=1&date='+date+'&podId='+podId,null,owner);
  const durationId=durations[0].id;
  const slots=await api('bookings/availability?'+new URLSearchParams({date,podId,durationId}),null,owner);
  const {booking}=await api('bookings',{bookingType:'SOLO',podId,durationId,startTime:slots.slots[0].startTime,selectionKey:slots.selectionKey},owner);
  const path='bookings/'+booking.id;
  await api(path+'/pay-wallet',{},owner);
  await api(path,null,owner);
  assert.equal((await api(path+'/access',null,owner)).state,'NOT_YET');
  await api(path+'/access',null,tokens.unrelated,[403]);
  await new Promise(resolve=>setTimeout(resolve,5000));
  await api(path+'/cancel-paid',{},owner);
  await api(path+'/cancel-paid',{},owner);
  assert.equal((await api(path+'/access',null,owner)).state,'CANCELLED');
  const after=await api('wallet',null,owner);
  assert.ok(wallet.balance!=null&&Number(after.balance)===Number(wallet.balance));
  console.log('Synthetic checkout and cancellation verified');
};
