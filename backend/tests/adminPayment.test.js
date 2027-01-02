'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID, randomBytes } = require('node:crypto');
const jwt = require('jsonwebtoken');
const express = require('express');
const { createAdminPaymentRouter } = require('../src/modules/payments/routes/adminPaymentRoutes');
const { fullPermissions, technicalPermissions } = require('../src/modules/staff/services/adminPolicy');

test('payment reads enforce the catalogue and reject expired, revoked and refund-only sessions', async t => {
  assert(fullPermissions.has('admin.payments.read'));
  assert(!technicalPermissions.has('admin.payments.read'));
  const key = randomBytes(48), userId = randomUUID(), authVersion = randomUUID();
  const role='SUPER_ADMIN';
  let revoked=false, permissions=[...fullPermissions], calls=0;
  const app=express();
  app.locals.staffAuthorization = {
    signingKey:key, revocationRepository:{ isRevoked:async()=>revoked },
    identityRepository:{
      findEligibleStaff:async()=>({id:userId,user_type:'STAFF',role}),
      findAdminAccess:async()=>({permissions,authVersion}),
    },
  };
  app.use('/api/admin/payments',createAdminPaymentRouter({query:async sql=>{
    calls++;
    assert.match(sql,/^SELECT /);
    return {rows:sql.includes('has_table_privilege')?[{available:false}]:[]};
  }}));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const request=async(path='',expiresIn=60,method='GET')=>{
    const token=jwt.sign({ userId,userType:'STAFF',role,authVersion,purpose:'staff-access',jti:randomUUID() },
      key,{issuer:'fitpod',audience:'fitpod-admin',expiresIn});
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/admin/payments'+path,
      {method,headers:{Authorization:'Bearer '+token}});
    await response.text();
    return response.status;
  };
  for(const path of ['', '/'+randomUUID()]){
    assert.equal(await request(path,-120),401);
    revoked=true;
    assert.equal(await request(path),401);
    revoked=false;
    permissions=[...fullPermissions].filter(code=>code!=='admin.payments.read');
    assert.equal(await request(path),403);
    permissions=[...fullPermissions];
    for(const method of ['POST','PATCH','PUT','DELETE'])assert.equal(await request(path,60,method),404);
  }
  for(const path of ['?module=ADMIN','?from=2027-01-10&to=2027-01-01','?limit=0','?limit=1.5','?search=%00','?unknown=true'])
    assert.equal(await request(path),400);
  assert.equal(calls,0);
  assert.equal(await request(),200);
  assert.equal(calls,2);
});
