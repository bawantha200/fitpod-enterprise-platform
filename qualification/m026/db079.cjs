// Adapt only the synthetic fixture and collection points of the saved profiler.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const [density,variant,round]=process.argv.slice(2);
assert(['sparse','dense'].includes(density)&&['original','candidate'].includes(variant)&&['1','2'].includes(round));
assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.DATABASE_URL,'postgres://127.0.0.1:1/test');
const output='pg079-'+density+'-'+round+'-'+variant+'.json';
assert(!fs.existsSync(path.join(__dirname,output)));
const service=variant==='original'?path.join(process.env.TEMP,'m026-89965fab-original.cjs'):
  path.resolve(__dirname,'../../backend/src/modules/booking/services/bookingService.js');
const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
const hash=digest(fs.readFileSync(service,'utf8').replaceAll('\r',''));
if(variant==='original') assert.equal(hash,'89965fabd84c68742d33aab8d2d9354c9a78ebae2ac2bf5c89d39a79be248f9c');
else assert.equal(hash,require('./079-1-candidate.json').hash);
const file=path.join(__dirname,'profile.cjs');
let profile=fs.readFileSync(file,'utf8');
function patch(a,b){assert.equal(profile.split(a).length,2);profile=profile.replace(a,()=>b);}
patch('let source=read(file);','let source=read(service?'+JSON.stringify(service)+':file);');
patch("run+'.json'",JSON.stringify(output));
global.collect079=async function(a,entry,responses){
  assert.equal(responses.length,entry.n);
  assert(entry.serverLogEntries>0);
  entry.serviceHash=hash;
  // Only generated booking UUID and wall-clock fields vary across fresh clusters.
  entry.responseHash=digest(JSON.stringify(responses.map(response=>{
    if(response.booking){
      const booking={...response.booking};
      for(const k of ['id','created_at','updated_at','hold_expires_at','server_now','configuration_decided_at']) delete booking[k];
      return {...response,booking};
    }
    const {serverNow,...stable}=response;
    return stable;
  })));
  if(entry.operation==='create'){
    const {rows}=await a.query(`SELECT b.start_time,b.end_time,b.total_amount,b.status,b.payment_status,
      p.pricing_rule_id,p.rule_name_snapshot,p.segment_start_time,p.segment_end_time,p.duration_minutes,
      p.price_per_hour,p.segment_amount FROM bookings b JOIN booking_price_breakdowns p ON b.id=p.booking_id
      WHERE b.start_time >= '2093-01-01' ORDER BY b.start_time,p.segment_start_time`);
    assert.equal(rows.length,entry.n+entry.warm);
    for(const row of rows) assert.equal(row.total_amount,row.segment_amount);
    for(const r of responses) {
      const row=rows.find(x=>+x.start_time===+new Date(r.booking.start_time));
      assert.equal(Number(row.total_amount),r.pricing.totalAmount);
      assert.equal(row.total_amount,r.booking.total_amount);
    }
    entry.persistedRows=rows.length;
    entry.persistedHash=digest(JSON.stringify(rows));
  }
};
global.prepare079=s=>{
  function edit(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
  edit('INSERT INTO pods(name,status) VALUES (',"INSERT INTO pods(id,name,status) VALUES ('11111111-1111-4111-8111-111111111111',");
  edit('const durations=(await',`await a.query("UPDATE booking_durations SET id=md5(duration_minutes::text)::uuid");
      const durations=(await`);
  edit('const latency=[],errors=[];', 'const latency=[],errors=[],responses=[];');
  edit('await work(i+j,repository,record);','const result=await work(i+j,repository,record); if(record)responses[i+j]=result;');
  edit('global.profile07.serialize(response);','global.profile07.serialize(response);return response;');
  edit('assert.equal(errors.length,0,errors[0]);','assert.equal(errors.length,0,errors[0]);await global.collect079(a,report.results.at(-1),responses);');
  return s;
};
patch('testModule._compile(source,file);','testModule._compile(global.prepare079(source),file);');
const m=new Module(file,module);
m.filename=file;
m.paths=Module._nodeModulePaths(__dirname);
m._compile(profile,file);
