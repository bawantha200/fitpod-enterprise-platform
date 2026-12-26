const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes,randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { once } = require('node:events');
const { validate } = require('../src/modules/booking/validators/adminBookingRulesValidators');
const { summarize } = require('../src/modules/booking/services/adminBookingRulesService');
const { request, token, signingKey, admin, command } = require('./fixtures/adminRulesHttp');

test('real app registration rejects missing, expired, revoked, customer and operational identities', async t => {
  process.env.DATABASE_URL = 'postgres://127.0.0.1:1/test';
  process.env.STAFF_JWT_SIGNING_KEY = signingKey.toString('base64url');
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  const app = require('../src/app');
  app.locals.adminPersistentSessions = undefined;
  let revoked = false;
  app.locals.staffAuthorization = {
    signingKey,revocationRepository:{isRevoked:async()=>revoked},
    identityRepository:{findEligibleStaff:async id=>({id,user_type:'STAFF',role:id===admin?'ADMIN':'CAFE_STAFF'})}
  };
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const call = request(server);
  await call('/',401,undefined,null);
  await call('/',401,undefined,token(admin,-10));
  await call('/',401,undefined,jwt.sign({userId:admin},process.env.JWT_SECRET));
  await call('/',403,undefined,token(randomUUID()));
  revoked = true;
  await call('/',401);
  revoked = false;
  const draft = command();
  await call('/publish',400,{...draft,role:'ADMIN'});
  await call('/publish',400,{...draft,actor:{userId:admin}});
  await call('/publish',413,{...draft,padding:'x'.repeat(33000)});
  assert.equal((await call('/publish',503,draft)).code,'PUBLICATION_DISABLED');
  assert.equal((await call('/scheduled/'+draft.change,503,{
    id:randomUUID(),expectedVersion:'1',previous:draft.id,effectiveDate:'2090-01-01',
    changes:draft.changes
  })).code,'PUBLICATION_DISABLED');
  assert.equal((await call('/scheduled/'+draft.change+'/cancel',503,{
    id:randomUUID(),expectedVersion:'1',previous:draft.id
  })).code,'PUBLICATION_DISABLED');
  for(let i=0;i<12;i++) await call('/preview',400,{});
  await call('/preview',429,{});
});

const input = (body,query={})=>validate('preview',{body,params:{},method:'POST',query});
const draft = {...command(),type:'PUBLISH'};
for(const [label,patch] of Object.entries({
  'unknown field':{timezone:'UTC'},'invalid UUID':{change:'invalid'},
  'numeric version':{expectedVersion:1},'leading zeros':{expectedVersion:'01'},
  'excessive revision':{expectedVersion:'9223372036854775808'},
  'invalid date':{effectiveDate:'2027-02-29'},'policy string':{changes:{soloHoldMinutes:'5'}},
  'excessive hold':{changes:{soloHoldMinutes:16}},'unknown option':{changes:{pricing:1}},
  'unsupported window':{changes:{paidCancellationWindowMinutes:16}},
  'unsupported interval':{effectiveDate:'2090-01-01',changes:{availabilityIntervalMinutes:12}},
  'immediate schedule':{changes:{hours:{1:[]}}},
  'oversized changeset':{effectiveDate:'2090-01-01',changes:{cleaning:Object.fromEntries(
    Array.from({length:65},()=>[randomUUID(),{active:true}]))}},
  'cancel with payload':{type:'CANCEL',previous:randomUUID()},
  'replacement without predecessor':{type:'REPLACE',effectiveDate:'2090-01-01'}
})) test('rejects '+label,()=>assert.throws(()=>input({...draft,...patch}),/VALIDATION_FAILED/));

test('high-risk options cannot be submitted for qualification by clients',()=>{
  for(const changes of [{changeoverDurationMinutes:0},{availabilityIntervalMinutes:5},{soloHoldMinutes:3}])
    assert.throws(()=>input({...draft,effectiveDate:'2090-01-01',changes}),/OPTION_NOT_QUALIFIED/);
});

test('scoped commands accept full-day closures and keep operational changes out of common Apply Now', () => {
  const podId = randomUUID();
  const changes = { exceptions:{ '2091-04-14':{ period:null, reason:'Closed' } } };
  assert.equal(input({...draft,podId,changes}).podId,podId);
  assert.throws(() => input({...draft,changes}), /VALIDATION_FAILED/);
  assert.throws(() => input({...draft,podId,changes:{availabilityIntervalMinutes:30}}), /VALIDATION_FAILED/);
  assert.throws(() => input({...draft,podId,changes:{hours:{1:null}}}), /VALIDATION_FAILED/);
  assert.throws(() => input({...draft,podId,changes:{exceptions:{'2091-04-14':{reason:'Missing period'}}}}), /VALIDATION_FAILED/);
});

test('preview summaries remove record identifiers and cap results',()=>{
  const result = summarize({issues:Array.from({length:60},(_,i)=>({id:'private',date:String(i),code:'UNRESOLVED_COMMITMENT'}))});
  assert.equal(result.conflictCount,60);
  assert.equal(result.conflicts.length,50);
  assert.equal(result.unresolvedCommitments,true);
  assert.equal(JSON.stringify(result).includes('private'),false);
});
