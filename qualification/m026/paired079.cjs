// Pure CPU replay of bookingConsumer.benchmark.js. No cluster, migrations or writes.
const fs=require('node:fs'), path=require('node:path'), Module=require('node:module');
const {performance,monitorEventLoopDelay}=require('node:perf_hooks');
const {createHash}=require('node:crypto'), assert=require('node:assert/strict');
const {setImmediate:yieldLoop,setTimeout:wait}=require('node:timers/promises');
assert.equal(process.env.DATABASE_URL,'postgres://127.0.0.1:1/test');
const variant=process.argv[2];
assert(['original','candidate'].includes(variant));
const file=path.resolve(__dirname,'../../backend/src/modules/booking/services/bookingService.js');
let source=fs.readFileSync(variant==='original'?process.env.M026_REFERENCE:file,'utf8').replaceAll('\r','');
const hash=createHash('sha256').update(source).digest('hex');
if(variant==='original') assert.equal(hash,'89965fabd84c68742d33aab8d2d9354c9a78ebae2ac2bf5c89d39a79be248f9c');
let conversions, pricing;
global.countZone=()=>conversions++;
global.quoteTime=ms=>pricing+=ms;
source=source.replace('const parts = formatter.formatToParts(date);','global.countZone(); const parts = formatter.formatToParts(date);')
  .replace('const calculateBookingPricing =','const quote =')
  .replace('module.exports = {',`const calculateBookingPricing = args => {
    const start=performance.now();
    try{return quote(args);}finally{global.quoteTime(performance.now()-start);}
  };
  module.exports = {`);
const copy=new Module(file,module);
copy.filename=file;
copy.paths=Module._nodeModulePaths(path.dirname(file));
copy._compile(source,file);
const service=copy.exports;
const podId='11111111-1111-4111-8111-111111111111';
const durations=Array.from({length:11},(_,i)=>({id:'aaaaaaaa-aaaa-4aaa-8aaa-'+String(i).padStart(12,'0'),
  duration_minutes:30+i*15,display_label:(30+i*15)+' minutes'}));
const clock='2089-12-15T00:00:00Z';
function repository(mode,step,buffer){
  const snapshot=date=>{
    const versioned=mode==='versioned';
    const time=s=>date+'T'+s+':00+05:30';
    return {
      settings:{timezone:'Asia/Colombo',availability_interval_minutes:step,changeover_duration_minutes:buffer,
        hold_duration_minutes:5,server_now:clock},
      ...(versioned && {decision:{at:clock,version:'3'},rules:{maxAdvanceBookingDays:null}}),
      pod:{id:podId,status:'AVAILABLE'},durations,
      operatingHours:[{open_time:'06:00',close_time:'12:00'},{open_time:'13:00',close_time:'23:00'}],
      scheduleException:date==='2090-02-02'?{is_closed:false,open_time:'07:00',close_time:'17:00'}:null,
      cleaningWindows:[{start_time:'14:00',end_time:'14:30'}],
      bookings:date.startsWith('2093')?[]:[{status:'PENDING',hold_expires_at:time('12:00'),
        start_time:time('08:00'),end_time:time('09:00'),occupied_until:versioned?time(date.endsWith('02')?'09:10':'09:20'):null}],
      pricingRules:[{id:'default',rule_name:'Synthetic default rate',price_per_hour:'1500.00',is_default:true,applicable_days:[0,1,2,3,4,5,6]}],
    };
  };
  return {
    getCustomerProfileId:async()=>podId,
    getAvailabilitySnapshot:async({date})=>snapshot(date),
    async createBookingHold({validateAndPrice,startTime}){
      const quote=await validateAndPrice({...snapshot(startTime.slice(0,10)),databaseNow:clock});
      return {...quote,total_amount:quote.totalAmount};
    }
  };
}
async function measure(mode,month,step,buffer){
  const create=!month, n=create?24:44, warm=create?4:12;
  const repo=repository(mode,step,buffer);
  const latency=[], results=[];
  async function run(count,record){
    for(let offset=0;offset<count;offset+=4){
      await yieldLoop();
      await Promise.all(Array.from({length:4},async(_,j)=>{
        const i=offset+j, durationId=durations[i%11].id;
        const date=create?new Date(Date.UTC(2093,record?1:0,i+1)).toISOString().slice(0,10)
          :'2090-'+month+(Math.floor(i/11)%2?'-02':'-01');
        const start=performance.now();
        const response=create?await service.createBooking({userId:podId,podId,bookingType:'SOLO',durationId,
          startTime:date+'T15:00:00+05:30'},{repository:repo}):
          await service.getBookingAvailability({date,podId,durationId},{repository:repo});
        if(record){latency.push(performance.now()-start);results[i]=response;}
        assert(create?response.pricing.totalAmount>0:response.slots.length && response.availabilityIntervalMinutes===step);
      }));
    }
  }
  await run(warm,false);
  const delay=monitorEventLoopDelay({resolution:10});
  delay.enable();await wait(15);
  conversions=pricing=0;
  const before=process.memoryUsage(),start=performance.now();
  await run(n,true);
  const elapsed=performance.now()-start,after=process.memoryUsage();
  await wait(15);delay.disable();
  latency.sort((a,b)=>a-b);
  const p=q=>+latency[Math.ceil(n*q)-1].toFixed(2);
  assert(pricing>0 && conversions>0);
  return {mode,operation:create?'quoteCreate':'availability',step,n,warm,concurrency:4,median:p(.5),p95:p(.95),p99:p(.99),
    errors:0,rps:+(1000*n/elapsed).toFixed(2),loopP99ms:+(delay.percentile(99)/1e6).toFixed(2),
    rssBefore:before.rss,rssAfter:after.rss,heapDelta:after.heapUsed-before.heapUsed,conversions,pricingMs:+pricing.toFixed(2),
    digest:createHash('sha256').update(JSON.stringify(results)).digest('hex')};
}
(async()=>{
  const results=[];
  for(const mode of ['legacy','versioned']) for(const args of [['01',10,10],['02',15,15],['03',30,20],[null,30,20]])
    results.push(await measure(mode,...args));
  console.log(JSON.stringify({variant,hash,node:process.version,results}));
})().catch(e=>{console.error(e);process.exitCode=1;});
