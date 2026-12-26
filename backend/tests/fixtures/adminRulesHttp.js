const { randomUUID,randomBytes } = require('node:crypto');
const jwt = require('jsonwebtoken');
const assert = require('node:assert/strict');
const signingKey = randomBytes(32);
const admin = randomUUID();
const token = (userId=admin,expiresIn=300) => jwt.sign({
  userId,userType:'STAFF',role:'ADMIN',purpose:'staff-access'
},signingKey,{algorithm:'HS256',issuer:'fitpod',audience:'fitpod-admin',jwtid:randomUUID(),expiresIn});

function request(server) {
  const url = 'http://127.0.0.1:'+server.address().port+'/api/admin/booking-rules';
  return async (route,status,body,bearer=token()) => {
    const response = await fetch(url+route,{
      method:body ? (/^\/scheduled\/[^/]+$/.test(route)?'PATCH':'POST') : 'GET',
      headers:{...(bearer && {Authorization:'Bearer '+bearer}),'Content-Type':'application/json'},
      body:JSON.stringify(body)
    });
    const result = await response.json();
    assert.equal(response.status,status,route+' '+result.message+' '+result.data?.code);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal(result.success,status===200);
    assert.doesNotMatch(JSON.stringify(result),/SELECT |passcode|payment_id|customer_id|staff_profiles|stack|postgres:\/\//i);
    return result.data;
  };
}

const command = () => ({id:randomUUID(),change:randomUUID(),expectedVersion:'1',changes:{soloHoldMinutes:7}});
module.exports = { signingKey,admin,token,request,command };
