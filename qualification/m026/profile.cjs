// Run in a separate Node process. Instrument in memory only, retaining the
// existing benchmark's cluster identity, checksum, assertions and cleanup.
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const {performance} = require('node:perf_hooks');
const root = path.resolve(__dirname,'../../backend');
const run=process.argv[2];
if(!['repeat1','repeat2','sparse','dense'].includes(run) || process.env.M02_LOCAL_PG!=='1' ||
    process.env.DATABASE_URL!=='postgres://127.0.0.1:1/test') throw Error('Local profile only');
const detailed=['sparse','dense'].includes(run);
const read=file=>fs.readFileSync(file,'utf8').replaceAll('\r\n','\n');
function change(source,from,to){
  if(!source.includes(from)) throw Error('Unrecognized source '+from);
  return source.replace(from,()=>to);
}
let counters;
function add(label,ms){
  if(!counters) return;
  const value=counters[label]??={calls:0,ms:0};
  value.calls++;
  value.ms+=ms;
}
global.profile07={
  reset(){counters={};},
  finish(){
    const result=counters;
    counters=null;
    for(const v of Object.values(result)) v.ms=+v.ms.toFixed(3);
    return result;
  },
  timed(label,fn){
    return function(...args){
      const t=performance.now();
      try {return fn.apply(this,args);} finally {add(label,performance.now()-t);}
    };
  },
  async query(client,args){
    const sql=args[0];
    const label=sql.includes('ORDER BY revision_number')?'historySQL':sql.includes('pg_attribute')?'catalogSQL':'otherSQL';
    const start=performance.now();
    try{return await client.query(...args);} finally {add(label,performance.now()-start);}
  },
  serialize(data){this.timed('serialize',JSON.stringify)(data);}
};
if(detailed){
  const original=Module._extensions['.js'];
  Module._extensions['.js']=function(module,file){
    const service=file===path.join(root,'src/modules/booking/services/bookingService.js');
    const resolver=file===path.join(root,'src/modules/booking/services/bookingConfigurationResolver.js');
    if(!service&&!resolver) return original(module,file);
    let source=read(file);
    if(service){
      for(const name of ['getZonedParts','intervalsOverlap','calculateBookingPricing','localDateTimeToUtc','calculateAvailableSlots']){
        source=change(source,'const '+name+' =','const original_'+name+' =');
        source=change(source,'module.exports =','const '+name+' = global.profile07.timed("'+name+'",original_'+name+');\nmodule.exports =');
      }
      source=change(source,'const bookingEndMinute =','global.profile07.candidates++; const bookingEndMinute =');
    } else {
      source=change(source,'module.exports = { timeline,','module.exports = { timeline:global.profile07.timed("reconstruct", timeline),');
      source=change(source,'    resolve(workoutDate) {','    resolve:global.profile07.timed("resolve",function(workoutDate) {');
      source=change(source,'return result;\n    },','return result;\n    }),');
    }
    module._compile(source,file);
  };
}
const file=path.join(root,'tests/bookingConsumer.benchmark.js');
let source=change(read(file),"path.join(__dirname,'../docs/booking-rules-phase-06-benchmark.json')",JSON.stringify(path.join(__dirname,run+'.json')));
if(detailed){
  source=change(source,"' -c cluster_name=' + marker","' -c log_duration=on -c cluster_name=' + marker");
  source=change(source,"const report={node:",`const logFile=path.join(root,'log');
      const report={node:`);
  source=change(source,'queries++;return client.query(...args);','queries++;return global.profile07.query(client,args);');
  source=change(source,'queries=0;\n          const start','queries=0;global.profile07.reset();global.profile07.candidates=0;const offset=fs.statSync(logFile).size;\n          const heap=process.memoryUsage().heapUsed;const start');
  source=change(source,'report.results.push({mode',`const logged=[...fs.readFileSync(logFile).subarray(offset).toString().matchAll(/duration: +([0-9.]+) ms/g)];
          report.results.push({serverLogEntries:logged.length,serverMs:logged.reduce((sum,m)=>sum+Number(m[1]),0),profile:global.profile07.finish(),heapBefore:heap,heapAfter:process.memoryUsage().heapUsed,candidates:global.profile07.candidates,mode`);
  source=change(source,'assert.ok(response.slots.length);','assert.ok(response.slots.length);global.profile07.serialize(response);');
  if(run==='dense') source=change(source,'const report={node:',`await a.query("INSERT INTO bookings(customer_id,pod_id,booking_type,start_time,end_time,total_amount,hold_expires_at) SELECT customer_id,pod_id,booking_type,start_time + delta,end_time + delta,total_amount,hold_expires_at FROM bookings CROSS JOIN unnest(ARRAY[interval '-2 hours',interval '7 hours',interval '10 hours']) delta");
      const report={node:`);
}
const testModule=new Module(file,module);
testModule.filename=file;
testModule.paths=Module._nodeModulePaths(path.dirname(file));
testModule._compile(source,file);
