const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { Client } = require('pg');
const policy = require('../src/modules/booking/config/bookingRulesPolicy');
const manifest = require('../database/checks/booking_rules_sha256.json');

function read(file) {
  return fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replaceAll('\r\n', '\n');
}
const migrations = Object.entries(manifest).map(([file, hash]) => {
  const sql = read('migrations/' + file);
  assert.equal(crypto.createHash('sha256').update(sql).digest('hex'), hash, file);
  return sql;
});

test('two reviewed migrations in order, no transition', () => {
  assert.equal(migrations.length, 2);
  for (const sql of migrations) assert.doesNotMatch(sql, /^\s*(INSERT INTO|UPDATE|DELETE FROM|TRUNCATE) /im);
});

test('strict business limits, independent qualification and publication barriers', () => {
  const { inspectOption, permitted } = policy;
  assert.equal(policy.publicationEnabled, false);
  assert.deepEqual(permitted.availabilityIntervalMinutes, [5,10,15,30]);
  assert.equal(permitted.durationMinutes.length, 11);
  assert.equal(permitted.maxAdvanceBookingDays.length, 367);
  for (const [key, values] of Object.entries(permitted)) {
    assert.ok(Object.isFrozen(values));
    for (const value of values) assert.equal(inspectOption(key, value).supported, true);
    for (const value of [-1, 1.5, 366, '15', true, undefined]) assert.equal(inspectOption(key, value).supported, false);
  }
  for (const [key, value] of [['availabilityIntervalMinutes',5],['soloHoldMinutes',3],['changeoverDurationMinutes',0]]) {
    assert.equal(inspectOption(key,value).qualified, false);
  }
  assert.equal(inspectOption('changeoverDurationMinutes',0).requiresAcknowledgment,true);
  assert.equal(inspectOption('timezone','Asia/Colombo').supported,false);
});

test('disposable loopback cluster: migration compatibility, constraints and rollback', {
  skip: process.env.M02_LOCAL_PG !== '1', timeout: 90000
}, async t => {
  const bin = process.env.M02_PG_BIN || 'C:/Program Files/PostgreSQL/18/bin';
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fitpod-m02-'));
  const data = path.join(root, 'data');
  const password = crypto.randomUUID();
  const marker = 'm02_' + crypto.randomBytes(8).toString('hex');
  const port = crypto.randomInt(49152, 64000);
  const pw = path.join(root, 'pw');
  const run = (name, args) => execFileSync(path.join(bin, name), args, {
    windowsHide: true, stdio: 'ignore', timeout: 30000
  });
  let started = false;
  try {
    fs.writeFileSync(pw, password + '\n', { mode: 0o600 });
    run('initdb', ['-D',data,'-U',marker,'-A','scram-sha-256','--pwfile',pw,'--no-locale','-E','UTF8']);
    fs.unlinkSync(pw);
    run('pg_ctl',['-D',data,'-l',path.join(root,'log'),'-o',
      '-h 127.0.0.1 -p ' + port + ' -c cluster_name=' + marker,'-w','start']);
    started = true;
    const connect = async database => {
      const c = new Client({database,host:'127.0.0.1',port,user:marker,password,ssl:false,connectionTimeoutMillis:4000});
      await c.connect();
      const {rows:[id]} = await c.query(`SELECT current_database() db, current_user AS actor,
        current_setting('cluster_name') marker, current_setting('data_directory') dir,
        host(inet_server_addr()) host, inet_server_port() port, current_setting('server_version') version`);
      assert.equal(id.marker, marker);
      assert.equal(id.actor, marker);
      assert.equal(id.db, database);
      assert.equal(id.host, '127.0.0.1');
      assert.equal(id.port, port);
      assert.equal(path.resolve(id.dir), path.resolve(data));
      t.diagnostic([id.version,id.marker,id.host,id.port,id.db].join(' '));
      return c;
    };
    const admin = await connect('postgres');
    try {
      for (const db of ['fresh','upgrade']) await admin.query('CREATE DATABASE ' + db);
    } finally { await admin.end(); }
    for (const db of ['fresh','upgrade']) {
      const c = await connect(db);
      const query = sql => c.query(sql);
      const row = async sql => (await query(sql)).rows[0];
      const rejects = async (sql, code) => {
        await assert.rejects(query(sql), {code});
        await query('ROLLBACK');
      };
      try {
        await query(read('tests/fixtures/bookingBaseline.v1.schema.sql'));
        await query(read('tests/fixtures/bookingBaseline.v1.seed.sql'));
        await query(`CREATE TABLE group_booking_workflows(booking_id uuid PRIMARY KEY, single_deadline boolean,
          invitation_expires_at timestamptz, confirmation_expires_at timestamptz);
          UPDATE booking_settings SET group_booking_expiry_minutes=10;
          UPDATE operating_hours SET open_time='04:00',close_time='23:30';
          INSERT INTO cleaning_windows(weekday,start_time,end_time)
          SELECT i,a::time,b::time FROM generate_series(0,6) i CROSS JOIN
            (VALUES ('12:30','13:00'),('23:30','24:00')) v(a,b);
          INSERT INTO booking_durations(duration_minutes,display_label)
          SELECT i,i::text FROM generate_series(90,180,30) i;
          INSERT INTO pods(name,status) VALUES ('fixture','AVAILABLE')`);
        const legacyInsert = `INSERT INTO bookings(customer_id,pod_id,booking_type,start_time,end_time,total_amount,hold_expires_at)
          SELECT customer_profiles.id,pods.id,'SOLO',now()+interval '1 day',now()+interval '25 hours',2000,now()+interval '5 minutes'
          FROM customer_profiles CROSS JOIN pods LIMIT 1`;
        if (db === 'upgrade') await query(legacyInsert);
        const before = await row('SELECT to_jsonb(b) AS original FROM bookings b');
        for (const sql of migrations) {
          await rejects(sql.replace('COMMIT;', 'SELECT 1/0; COMMIT;'), '22012');
          await query(sql);
          await rejects(sql, sql === migrations[0] ? '42701' : '42P07');
        }
        if (before) assert.deepEqual(await row(`SELECT to_jsonb(b)-'occupied_until'-'paid_cancellation_window_minutes_snapshot' AS original FROM bookings b`),before);
        await query(legacyInsert);
        assert.equal((await row('SELECT bool_and(occupied_until IS NULL AND paid_cancellation_window_minutes_snapshot IS NULL) ok FROM bookings')).ok,true);
        const settings = await row('SELECT * FROM booking_settings');
        assert.equal(settings.configuration_version,'1');
        assert.equal(settings.max_advance_booking_days,null);
        assert.equal(settings.paid_cancellation_window_minutes,60);
        await query('BEGIN READ ONLY');
        const report = await row(read('database/checks/booking_rules_preflight.sql'));
        await query('ROLLBACK');
        assert.deepEqual(report.active_minutes,[60,90,120,150,180]);
        assert.equal(report.stored_group_minutes,10);
        assert.equal(report.expected_weekdays,'7');
        assert.equal(report.expected_cleaning,'14');
        for (const field of ['availability_interval_minutes=7','changeover_duration_minutes=2',
          'hold_duration_minutes=2','group_booking_expiry_minutes=31','paid_cancellation_window_minutes=16',
          'max_advance_booking_days=366','configuration_version=0']) {
          await rejects('UPDATE booking_settings SET '+field,'23514');
        }
        await rejects("INSERT INTO booking_durations(duration_minutes,display_label) VALUES(35,'bad')",'23514');
        await rejects("UPDATE bookings SET occupied_until=start_time",'23514');
        await query("UPDATE bookings SET occupied_until=end_time, paid_cancellation_window_minutes_snapshot=60");
        await rejects("UPDATE bookings SET occupied_until=null",'23514');
        await rejects("UPDATE bookings SET paid_cancellation_window_minutes_snapshot=30",'23514');
        await query("UPDATE bookings SET status='EXPIRED'");
        const table = 'booking_configuration_revisions';
        const baseline = `INSERT INTO ${table}(change_id,revision_number,event_type,activates_at,changes)
          VALUES(gen_random_uuid(),1,'BASELINE','2099-01-01 00:00+05:30','{"fixture":true}')`;
        await rejects(baseline,'42501');
        // Test only in this private cluster. Roll back fixture and DDL together.
        await query('BEGIN; ALTER TABLE '+table+' DISABLE TRIGGER booking_publication_disabled');
        await query(baseline);
        assert.equal((await row('SELECT effective_date::text d FROM '+table)).d,'2099-01-01');
        for (const op of ['UPDATE '+table+' SET reason=null','DELETE FROM '+table,'TRUNCATE '+table]) {
          await query('SAVEPOINT guard');
          await assert.rejects(query(op), {code:'42501'});
          await query('ROLLBACK TO guard');
        }
        await query('ROLLBACK');
        await rejects(baseline,'42501');
      } finally { await c.end(); }
    }
  } finally {
    if (started || fs.existsSync(path.join(data,'postmaster.pid'))) run('pg_ctl',['-D',data,'-m','fast','-w','stop']);
    if (!fs.existsSync(path.join(data,'postmaster.pid'))) fs.rmSync(root,{recursive:true,force:true});
  }
});
