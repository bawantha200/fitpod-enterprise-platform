const fs=require('node:fs');
const path=require('node:path');
const baseline=require('../../backend/docs/booking-rules-phase-06-benchmark.json');
const rounds=[baseline,...['repeat1','repeat2','sparse','dense'].map(name=>require('./'+name+'.json'))];
const labels=['06','R1','R2','Sparse','Dense'];
const f=n=>Number(n.toFixed(2));
const table=(head,rows)=>['| '+head.join(' | ')+' |','|'+head.map(()=>'---').join('|')+'|',...rows.map(r=>'| '+r.join(' | ')+' |')].join('\n');
const per=(r,k)=>f((r.profile[k]?.ms||0)/r.n);
const summary=rounds.flatMap(({results},i)=>results.map(r=>[labels[i],r.mode,r.operation,r.step,r.n,r.median,r.p95,r.p99,f(r.n*1000/r.ms),r.queries/r.n,r.errors,r.loopP99ms,f(r.rssAfter/1e6)]));
const variability=baseline.results.map((r,i)=>{
  const values=rounds.slice(0,3).map(run=>run.results[i].p95);
  const mean=values.reduce((a,b)=>a+b)/values.length;
  return [r.mode,r.operation,r.step,Math.min(...values),Math.max(...values),f(mean),f(100*Math.sqrt(values.reduce((a,b)=>a+(b-mean)**2,0)/2)/mean)];
});
const details=rounds.slice(3).flatMap(({results},i)=>results.map(r=>[labels[i+3],r.mode,r.operation,r.step,
 f(r.candidates/r.n),f(r.profile.getZonedParts.calls/r.n),f(r.serverMs/r.n),...['historySQL','reconstruct','resolve','calculateAvailableSlots','localDateTimeToUtc','intervalsOverlap','calculateBookingPricing','getZonedParts','serialize'].map(k=>per(r,k)),f((r.heapAfter-r.heapBefore)/1e6)]));
fs.writeFileSync(path.join(__dirname,'measurements.md'),[
 '# Phase 07.2 measurements',
 'Use Node 22.16 and local PostgreSQL 18 on Windows. From repository root in a fresh PowerShell process run the following commands. The scripts reuse the checked-in Phase 06 benchmark with its original assertions, synthetic data, identity verification and cleanup. No external connection is needed.',
 "```powershell\n$env:NODE_ENV='test'\n$env:DATABASE_URL='postgres://127.0.0.1:1/test'\n$env:M02_LOCAL_PG='1'\nforeach ($round in 'repeat1','repeat2','sparse','dense') { node qualification/m026/profile.cjs $round }\nnode qualification/m026/summarize.cjs\n```",
 '06 is the incoming run. R1 and R2 use fresh processes and unchanged timing boundaries. Each used four connections, 12 warmups before each 44 availability requests, then four warmups before 24 same-pod creations. Legacy runs first. The 11 lengths span 30–180 minutes. Weekly split hours, a short day, cleaning, 10/15/20-minute new buffers, alternating issued occupancy and two future revisions match Phase 06.',
 'Milliseconds except requests per second, counts and decimal MB. N excludes warmup. Each SQL count includes transaction commands. Loop is event-loop p99. Memory is process RSS at case end.',
 table(['Run','Mode','Call','Grid','N','Median','p95','p99','req/s','SQL/req','Errors','Loop','RSS MB'],summary),
 '## Between-run variability',
 'Three uninstrumented rounds. CV is sample standard deviation of p95 divided by the mean. p99 in each case is the maximum observation.',
 table(['Mode','Call','Grid','Min p95','Max p95','Mean p95','CV %'],variability),
 '## Diagnostic rounds',
 'Sparse uses 1,095 holds. Dense uses 4,380 over the same dates. Both collect nested in-process timings and PostgreSQL log durations. The diagnostic hooks add overhead. Values below are per request except net heap change in MB per batch, which includes garbage collection. DB sums logged server work including parse and bind. History measures client elapsed time and can include waiting for the JS event loop. Slot generation includes conversion, overlap and pricing. Zone conversion includes calls inside pricing. Do not sum nested columns. JSON times cover availability only. Raw JSON includes all counters and process memory.',
 table(['Run','Mode','Call','Grid','Candidates','Zone calls','DB','History','Rebuild','Resolve','Slots','Candidate times','Overlap','Pricing','Zone','JSON','Heap delta'],details)
].join('\n\n')+'\n');
