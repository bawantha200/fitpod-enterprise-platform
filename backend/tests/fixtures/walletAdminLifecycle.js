'use strict';
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { once } = require('node:events');
const express = require('express');
const jwt = require('jsonwebtoken');
const { createAdminWalletRouter } = require('../../src/modules/payments/routes/adminWalletRoutes');

module.exports = async (t,{as,actor,wallet,userId,query,proposal,getWallet,controller}) => {
  await query(proposal('06_isolated_admin'));
  const app = express();
  const signingKey = randomBytes(48), authVersion = randomUUID();
  const permissions = ['admin.portal.access','admin.portal.full_access','admin.wallets.read'];
  const role = 'SUPER_ADMIN';
  app.locals.staffAuthorization = {
    signingKey, revocationRepository:{ isRevoked:async () => false },
    identityRepository:{
      findEligibleStaff:async () => ({id:actor,user_type:'STAFF',role}),
      findAdminAccess:async () => ({permissions,authVersion}),
    },
  };
  const reader = {query:as('fitpod_shared_runtime')};
  app.use(express.json());
  app.use('/ordinary',createAdminWalletRouter(reader));
  app.use('/api/admin/wallets',createAdminWalletRouter(reader,{operator:{query:as('wallet_lab_operator')}}));
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const path = '/api/admin/wallets/'+wallet;
  const send = async (url,body,authenticated=true) => {
    const headers = {'Content-Type':'application/json'};
    if (authenticated) headers.Authorization = 'Bearer '+jwt.sign({
      userId:actor,userType:'STAFF',role,authVersion,purpose:'staff-access',jti:randomUUID(),
    },signingKey,{issuer:'fitpod',audience:'fitpod-admin',expiresIn:60});
    return fetch('http://127.0.0.1:'+server.address().port+url,{
      method:body?'PATCH':'GET',headers,body:JSON.stringify(body),
    });
  };
  const read = async (url=path) => {
    const response = await send(url);
    assert.equal(response.status,200);
    return (await response.json()).data;
  };
  const change = body => send(path+'/status',body);
  const customer = () => controller.getWallet({user:{id:userId}},{json:r=>r.data},err=>{throw err;});
  try {
    await t.test('isolated Admin authorization, disabled route and audit privacy',async()=>{
      assert.equal((await send('/ordinary/'+wallet+'/status',{})).status,404);
      assert.equal((await send(path+'/status',{},false)).status,401);
      assert.equal((await change({})).status,403);
      const detail=await read();
      assert.equal(detail.writable,false);
      assert.equal(detail.events,undefined);
      assert.ok((await read('/api/admin/wallets?status=INACTIVE')).items.some(w=>w.id===wallet));
    });
    permissions.push('admin.wallets.update','admin.audit_logs.read');
    const before=await read();
    assert.equal(before.writable,true);
    const request={status:'ACTIVE',reason:'CUSTOMER_REQUEST',expectedCount:before.version,correlation:randomUUID()};
    await t.test('strict transition payload and target',async()=>{
      assert.equal((await send('/api/admin/wallets/no/status',request)).status,400);
      for(const bad of [{reason:undefined},{reason:' '},{status:'OPEN'},{balance:100},{actor},{expectedCount:-1}]){
        assert.equal((await change({...request,...bad})).status,400);
      }
    });
    await t.test('audit collision rolls back API activation',async()=>{
      const correlation=randomUUID();
      await query("INSERT INTO audit_logs(id,action) VALUES($1,'LOGIN')",[correlation]);
      assert.equal((await change({...request,correlation})).status,503);
      assert.equal((await getWallet()).status,'INACTIVE');
    });
    await t.test('concurrent activation, customer visibility, replay and deactivation',async()=>{
      const results=await Promise.all([change(request),change({...request,correlation:randomUUID()})]);
      assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
      const after=await read();
      assert.equal(after.version,before.version+1);
      assert.equal(after.events[0].actor,actor);
      assert.equal(after.events[0].previous,'INACTIVE');
      assert.equal((await customer()).status,'ACTIVE');
      const repeat={...request,expectedCount:after.version,correlation:randomUUID()};
      assert.equal((await (await change(repeat)).json()).data.changed,false);
      const freeze={...repeat,status:'INACTIVE',correlation:randomUUID()};
      assert.equal((await (await change(freeze)).json()).data.changed,true);
      assert.equal((await (await change(freeze)).json()).data.changed,false);
      assert.equal((await read()).version,before.version+2);
      const data=await customer();
      assert.equal(data.status,'INACTIVE');
      assert.equal(data.reason,undefined);
      assert.equal(Number(data.balance),98.25);
    });
    if (process.env.FITPOD_WALLET_BROWSER_TEST === '1') {
      await t.test('HTTPS Chrome with isolated Admin and customer logins',async()=>{
        app.locals.usbChange=async status=>{
          const expectedCount=(await read()).version;
          const response=await change({status,expectedCount,reason:'REVIEW',correlation:randomUUID()});
          assert.equal(response.status,200);
          assert.equal((await response.json()).data.changed,true);
        };
        await require('./walletBrowser')({app,query,userId,wallet,actor,permissions});
      });
    }
  } finally { server.close(); }
};
