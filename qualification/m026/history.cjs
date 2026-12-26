const Module=require('node:module');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
assert.equal(process.env.DATABASE_URL,'postgres://127.0.0.1:1/test');
assert.equal(process.env.M02_LOCAL_PG,'1');
const file=path.resolve(__dirname,'../../backend/tests/bookingEnforcement.postgres.test.js');
let source=fs.readFileSync(file,'utf8');
global.saveWeek07=week=>fs.writeFileSync(path.join(__dirname,'calendar.json'),JSON.stringify(week));
function add(marker,code){
  assert.equal(source.split(marker).length,2);
  source=source.replace(marker,marker+'\n'+code);
}
add('assert.ok(oldSlots.slots.length);',`
const priorHold=await service.createBooking({userId:input.userId,podId,bookingType:'SOLO',
 startTime:effectiveDate+'T13:00:00+05:30',durationId:duration.id});
assert.equal(priorHold.booking.occupied_until-priorHold.booking.end_time,1200000);`);
add('assert.equal(Date.parse(buffer.endTime)-Date.parse(buffer.startTime),600000);',`
const previous=changedDay.changeoverBuffers.find(row=>row.bookingId===priorHold.booking.id);
assert.equal(Date.parse(previous.startTime),+priorHold.booking.end_time);
assert.equal(Date.parse(previous.endTime),+priorHold.booking.occupied_until);
global.saveWeek07(week);`);
const copy=new Module(file,module);
copy.filename=file;
copy.paths=Module._nodeModulePaths(path.dirname(file));
copy._compile(source,file);
