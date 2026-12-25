// Launched twice by the enforcement fixture. Credentials only arrive via stdin.
// A fresh Node module cache and PostgreSQL connection on each invocation.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const path = require('node:path');
async function run() {
  const { marker, port, password, data, date, id } = JSON.parse(fs.readFileSync(0,'utf8'));
  assert.match(marker,/^m02_[0-9a-f]{16}$/);
  const client = new Client({host:'127.0.0.1',user:marker,port,database:'postgres',password,ssl:false,connectionTimeoutMillis:5000});
  await client.connect();
  try {
    const {rows:[identity]} = await client.query(`SELECT current_setting('cluster_name') marker,
      current_setting('data_directory') dir,host(inet_server_addr()) host,inet_server_port() port,current_database() db,current_user actor`);
    assert.deepEqual({...identity,dir:path.resolve(identity.dir)},
      {marker,dir:path.resolve(data),host:'127.0.0.1',port,db:'postgres',actor:marker});
    await client.query('SET SESSION AUTHORIZATION fitpod_booking_v4');
    const service=require('../../src/modules/booking/services/bookingService');
    const repo=require('../../src/modules/booking/repositories/bookingRepository');
    const pool={connect:async()=>({query:client.query.bind(client),release(){}})};
    const {options}=await service.getCustomerOptions({date,repository:{
      getDatedDurations:day=>repo.getDatedDurations(day,pool,true)
    }});
    const {rows:[booking]}=await client.query('SELECT id,hold_expires_at,occupied_until FROM bookings WHERE id=$1',[id]);
    process.stdout.write(JSON.stringify({selectionKey:options.selectionKey,...booking}));
  } finally {await client.end();}
}
run().catch(error=>{console.error(error.message);process.exitCode=1;});
