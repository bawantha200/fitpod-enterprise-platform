import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';

export async function mountRulesFixture(app,require,cleanup) {
  const {startFixtureDatabase}=require('./tests/fixtures/staffSessionPostgres');
  const {base}=require('./tests/fixtures/bookingTimeline');
  const {createAdminBookingRulesRouter}=require('./src/modules/booking/routes/adminBookingRulesRoutes');
  const requireAdminAuth=require('./src/modules/staff/middleware/requireAdminAuth.js');
  const sql=async path=>(await readFile(new URL('../../../backend/'+path,import.meta.url),'utf8')).replaceAll('\r\n','\n');
  const pool=await startFixtureDatabase({after:fn=>cleanup.push(fn)}, {async initialize(db){
    await db.query(await sql('tests/fixtures/bookingBaseline.v1.schema.sql'));
    await db.query(await sql('tests/fixtures/bookingBaseline.v1.seed.sql'));
  }});
  const calls=[];
  let offline=false;
  app.use('/api/admin/booking-rules',(req,res,next)=>{
    calls.push([req.method,req.path]);
    if(offline) return req.socket.destroy();
    next();
  },createAdminBookingRulesRouter({requireAdminAuth,pool}));
  const out=new URL('../../artifacts/booking-rules/',import.meta.url);
  await mkdir(out,{recursive:true});
  const install=async()=>{
    for (const name of ['20261206_group_wallet_workflows','20261207_two_round_group_bookings',
      '20261208_automatic_group_round_two','20261209_group_booking_shared_deadline']) {
      await pool.query(await sql('migrations/'+name+'.sql'));
    }
    for(const manifest of ['booking_rules','booking_enforcement']) {
      for(const [file,hash] of Object.entries(require('./database/checks/'+manifest+'_sha256.json'))){
        const source=await sql('migrations/'+file);
        assert.equal(createHash('sha256').update(source).digest('hex'),hash);
        await pool.query(source);
      }
    }
    const config=structuredClone(base.changes);
    config.cleaning[randomUUID()]={active:true,weekday:1,period:['12:00','13:00']};
    config.durations[randomUUID()]={active:false,minutes:90,order:2};
    config.exceptions['2091-04-14']={period:null,reason:'Holiday closure'};
    config.exceptions['2025-02-01']={period:['08:00','16:00'],reason:'Special opening hours'};
    await pool.query("INSERT INTO pods(name,status) VALUES ('Fixture','AVAILABLE')");
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      await client.query('ALTER TABLE booking_configuration_revisions DISABLE TRIGGER booking_publication_disabled');
      await client.query(`INSERT INTO booking_configuration_revisions(change_id,revision_number,event_type,recorded_at,activates_at,changes)
        VALUES(gen_random_uuid(),1,'BASELINE','2025-01-01 UTC','2025-01-01 UTC',$1)`,[config]);
      for(let i=2;i<=10;i++){
        await client.query(`INSERT INTO booking_configuration_revisions(change_id,revision_number,event_type,recorded_at,activates_at,changes,created_by,actor_display_name)
          VALUES(gen_random_uuid(),$1,'PUBLISH',$2,$3,$4,'10000000-0000-4000-8000-000000000001','Fixture Operator')`,
          [i,'2025-01-'+String(i).padStart(2,'0')+' UTC',i<9?'2025-01-0'+i+' UTC':'2091-05-0'+(i-8)+' 00:00+0530',
            i<9?{soloHoldMinutes:i%2?6:5}:i===9?{availabilityIntervalMinutes:30}:{changeoverDurationMinutes:20}]);
      }
      await client.query('UPDATE booking_settings SET configuration_version=10');
      await client.query('ALTER TABLE booking_configuration_revisions ENABLE TRIGGER booking_publication_disabled');
      await client.query(`INSERT INTO bookings(customer_id,pod_id,booking_type,start_time,end_time,total_amount,status,payment_status)
        SELECT '20000000-0000-4000-8000-000000000001',id,'SOLO','2091-01-01 08:00+0530',
          '2091-01-01 09:00+0530',100,'PENDING','PENDING' FROM pods;
        UPDATE bookings SET hold_expires_at=now()+interval '1 hour',occupied_until=end_time+interval '15 minutes',
          paid_cancellation_window_minutes_snapshot=60`);
      await client.query('COMMIT');
    }finally{client.release();}
  };
  return async tools => {
    await tools.evaluate('document.querySelector(\'a[href="/admin/booking-rules"]\').click()');
    await tools.waitForText('Gym booking settings are unavailable');
    await install();
    await tools.clickText('Refresh');
    await checkRulesWorkspace(tools, { out, calls, stale: async () => {
      await pool.query(`ALTER TABLE booking_configuration_revisions DISABLE TRIGGER booking_publication_disabled;
        INSERT INTO booking_configuration_revisions(change_id,revision_number,event_type,recorded_at,activates_at,changes,created_by,actor_display_name)
        VALUES(gen_random_uuid(),11,'PUBLISH',now(),now(),'{"soloHoldMinutes":8}','10000000-0000-4000-8000-000000000001','Fixture Operator');
        UPDATE booking_settings SET configuration_version=11;
        ALTER TABLE booking_configuration_revisions ENABLE TRIGGER booking_publication_disabled`);
    } });
    offline = true;
    await tools.clickText('Refresh');
    await tools.waitForText('Check your connection');
    offline = false;
    assert.equal((await pool.query('SELECT count(*) FROM booking_configuration_revisions')).rows[0].count,'11');
  };
}

export function createRulesUiFixture(require) {
  const { base } = require('./tests/fixtures/bookingTimeline');
  const policy = require('./src/modules/booking/config/bookingRulesPolicy');
  const configuration = structuredClone(base.changes);
  configuration.hours[0] = [];
  configuration.hours[1] = [['05:00', '12:00'], ['13:00', '22:00']];
  configuration.cleaning[randomUUID()] = { active: true, weekday: 1, period: ['12:00', '13:00'] };
  configuration.cleaning[randomUUID()] = { active: true, weekday: 5, period: ['14:00', '14:30'] };
  configuration.durations[randomUUID()] = { active: true, minutes: 90, order: 2 };
  configuration.durations[randomUUID()] = { active: false, minutes: 120, order: 3 };
  configuration.exceptions['2091-04-14'] = { period: null, reason: 'Holiday closure' };
  configuration.exceptions['2025-02-01'] = { period: ['08:00', '16:00'], reason: 'Special opening hours' };

  const event = (revision, date, changes, status = 'SCHEDULED') => ({
    id: randomUUID(), change: randomUUID(), eventRevision: String(revision), type: 'PUBLISH',
    recordedAt: '2026-12-20T09:30:00Z', activatesAt: date, admin: 'Fixture Operator', changes, status,
  });
  const scheduled = [
    event(8, '2091-05-01T00:00:00+05:30', { availabilityIntervalMinutes: 30 }),
    event(9, '2091-06-01T00:00:00+05:30', { changeoverDurationMinutes: 20 }),
  ];
  const history = [...scheduled].reverse().concat([
    event(7, '2026-12-21T00:00:00+05:30', { soloHoldMinutes: 5 }, 'APPLIED'),
    event(6, '2026-12-21T00:00:00+05:30', { maxAdvanceBookingDays: null }, 'APPLIED'),
  ]);
  const calls = [];
  let revision = 9;
  const options = Object.fromEntries(Object.entries(policy.permitted).map(([name, values]) =>
    [name, { supported: values, qualified: values.filter(value => policy.inspectOption(name, value).qualified) }]));
  const out = new URL('../../artifacts/booking-settings-redesign/', import.meta.url);

  return {
    out, calls, stale: () => { revision++; },
    response(url, method, body, authorized) {
      const root = '/api/admin/booking-rules';
      if (url.pathname !== root && !url.pathname.startsWith(root + '/')) return null;
      if (!authorized) return [401, null];
      const path = url.pathname.slice(root.length);
      calls.push([method, path]);
      const meta = { revision: String(revision), serverNow: '2026-12-24T12:00:00Z', localDate: '2026-12-24',
        timezone: 'Asia/Colombo', publicationEnabled: false };
      if (method === 'POST' && path === '/preview') {
        const draft = JSON.parse(body);
        if (draft.expectedVersion !== meta.revision) return [409, null];
        const conflict = draft.effectiveDate === '2091-01-01';
        return [200, { ...meta, advisory: true, activation: draft.effectiveDate ?? 'IMMEDIATE',
          conflictCount: conflict ? 1 : 0, conflicts: conflict ? [{ date: '2091-01-01', code: 'OUTSIDE_OPERATING_HOURS', count: 1 }] : [],
          unresolvedCommitments: false, earliestSafeDate: conflict ? '2091-01-02' : null }];
      }
      if (method !== 'GET') return [403, null];
      if (['', '/effective', '/durations', '/exceptions'].includes(path)) {
        const date = url.searchParams.get('date') ?? meta.localDate;
        const effective = structuredClone(configuration);
        if (date >= '2091-05-01') effective.availabilityIntervalMinutes = 30;
        if (date >= '2091-06-01') effective.changeoverDurationMinutes = 20;
        return [200, { ...meta, date, configuration: effective, options }];
      }
      if (path === '/scheduled' || path === '/history') {
        const items = path === '/scheduled' ? scheduled : history;
        const page = Number(url.searchParams.get('page') ?? 1);
        const limit = Number(url.searchParams.get('limit') ?? 8);
        return [200, { ...meta, page, limit, total: items.length, items: items.slice((page - 1) * limit, page * limit) }];
      }
      const [, list, id] = path.split('/');
      const item = list === 'scheduled' ? scheduled.find(row => row.change === id) : history.find(row => row.id === id);
      return item ? [200, { ...meta, ...item }] : [404, null];
    },
  };
}

export async function checkRulesWorkspace({ evaluate, clickText, waitForText, assertWidths, waitFor, send }, fixture) {
  const { out, calls, stale } = fixture;
  await mkdir(out, { recursive: true });
  async function screenshot(name, width = 1440) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 960, deviceScaleFactor: 1, mobile: false });
    await evaluate('window.scrollTo({top:0,behavior:"instant"})');
    await delay(120);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(new URL(name + '.png', out), Buffer.from(data, 'base64'));
  }
  const change = (selector, value) => evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  })()`);
  const click = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
  await waitForText('Solo booking hold');
  await assertWidths();
  assert.equal(await evaluate('getComputedStyle(document.documentElement,"::-webkit-scrollbar").width'), '5px');
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".settings-action-bar")).position'), 'sticky');
  assert.ok(await evaluate('document.querySelector(".settings-action-bar").getBoundingClientRect().bottom <= innerHeight'));
  assert.equal(await evaluate('document.querySelector(".settings-action-bar button:last-child").disabled'), true);
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('#admin-desktop-sidebar .admin-workspace-nav a')].map(link=>link.textContent.trim())`),
    ['Gym Dashboard', 'Booking Management', 'Pod Management', 'Access Management', 'Booking Pricing', 'Booking Settings', 'Gym Reports']);
  await screenshot('01-general');
  await screenshot('general-mobile', 390);
  await change('[aria-label="Solo booking hold"]', '7');
  await clickText('Configuration History');
  await waitForText('Revision log');
  await waitForText('Unsaved changes');
  await screenshot('07-history');
  await clickText('View details');
  await waitForText('Change details');
  await click('[aria-label="Close"]');
  await clickText('General Rules');
  assert.equal(await evaluate('document.querySelector(\'[aria-label="Solo booking hold"]\').value'), '7');
  await click('a[href="/admin/pricing"]');
  await waitForText('Discard unsaved changes?');
  await clickText('Keep editing');

  await clickText('Booking Durations');
  await waitForText('Session lengths');
  assert.equal(await evaluate('document.querySelector(\'[aria-label="Booking interval"] option[value="5"]\').disabled'), true);
  await screenshot('02-durations');
  const durationState = () => evaluate('document.querySelector(\'[aria-label="90 minute duration"]\').getAttribute("aria-pressed")');
  const initialDurationState = await durationState();
  await click('[aria-label="90 minute duration"]');
  assert.notEqual(await durationState(), initialDurationState);
  await click('[aria-label="90 minute duration"]');
  await change('[aria-label="Booking interval"]', '30');
  await clickText('Operating Hours');
  await waitForText('Weekly schedule preview');
  await assertWidths();
  await screenshot('03-operating-hours');
  await click('[aria-label="Monday open"]');
  assert.match(await evaluate('document.querySelector(".week-strip").getAttribute("aria-label")'), /Closed/);
  await click('[aria-label="Monday open"]');
  await waitForText('End after opening');

  await clickText('Cleaning Management');
  await waitForText('Occupancy preview');
  assert.equal(await evaluate('document.querySelector(\'[aria-label="Post-booking cleaning buffer"] option[value="0"]\').disabled'), true);
  await screenshot('04-cleaning');
  await change('[aria-label="Post-booking cleaning buffer"]', '20');
  await waitForText('80 min total occupancy');
  await clickText('Add window');
  await waitForText('Remove draft');
  await clickText('Remove draft');
  await clickText('Schedule Exceptions');
  await waitForText('Upcoming exceptions');
  await screenshot('05-exceptions');
  await evaluate(`(() => {
    const add = [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Add exception');
    add.focus();
    add.click();
  })()`);
  await waitFor(() => evaluate('Boolean(document.querySelector("dialog[open]"))'), 'Exception dialog did not open');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await waitFor(() => evaluate('!document.querySelector("dialog[open]") && document.activeElement.textContent.trim() === "Add exception"'),
    'Escape did not close the exception dialog and restore focus');
  await clickText('Add exception');
  await change('dialog input[type=date]', '2091-04-15');
  await change('dialog input[maxlength="250"]', 'Fixture maintenance');
  await clickText('Save to draft');
  await waitForText('Fixture maintenance');
  await clickText('Discard Changes');
  await clickText('Discard draft');
  await waitForText('All changes saved');

  await clickText('Scheduled Changes');
  await waitForText('Upcoming revisions');
  await screenshot('06-scheduled');
  await clickText('View details');
  await waitForText('Preview cancellation');
  await clickText('Preview cancellation');
  await waitForText('Advisory preview only.');
  assert.equal(await evaluate('[...document.querySelectorAll("dialog button")].find(b=>b.textContent.trim()==="Cancel change").disabled'), true);
  await clickText('Replace scheduled change');
  await waitForText('General Rules');
  await waitForText('Unsaved changes');
  await change('[aria-label="Solo booking hold"]', '10');
  await clickText('Review Changes');
  await waitForText('Review replacement');
  await clickText('Preview impact');
  await waitForText('Advisory preview only.');
  await click('[aria-label="Close"]');
  await clickText('Discard Changes');
  await clickText('Discard draft');
  await waitForText('Upcoming revisions');

  await clickText('Operating Hours');
  await waitForText('Weekly schedule preview');
  await click('[aria-label="Monday open"]');
  await clickText('Review Changes');
  await waitForText('Choose a future workout date');
  await change('dialog input[type=date]', '2091-01-01');
  await clickText('Preview impact');
  await waitForText('Earliest safe date');
  await waitForText('2091-01-02');
  await screenshot('08-review');
  await click('[aria-label="Close"]');
  await clickText('Discard Changes');
  await clickText('Discard draft');
  await waitForText('All changes saved');

  await change('[aria-label="Solo booking hold"]', '7');
  await stale();
  await clickText('Review Changes');
  await clickText('Preview impact');
  await waitForText('configuration changed');
  await click('[aria-label="Close"]');
  assert.ok(calls.every(([method, path]) => method === 'GET' || (method === 'POST' && [ '/preview', '/api/admin/booking-rules/preview' ].includes(path))));
  console.log('Booking Settings workspace browser checks passed.');
}
