'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { applyPerPodMigration } = require('../scripts/apply-per-pod-booking-configuration.cjs');
const { createPodBookingConfigurationService } = require('../src/modules/booking/services/podBookingConfigurationService');
const configurationRepository = require('../src/modules/booking/repositories/podBookingConfigurationRepository');

const migration = fs.readFileSync(path.join(__dirname, '../database/migrations/20261226_per_pod_booking_configuration.sql'), 'utf8');
const skip = !pgBin && 'Set FITPOD_STAFF_SESSION_PG_BIN to run disposable PostgreSQL tests';

async function schema(db) {
  await db.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');
  await db.query(`
    CREATE ROLE fitpod_shared_runtime NOLOGIN;
    CREATE ROLE fitpod_booking_v4 NOLOGIN;
    CREATE ROLE fitpod_booking_publisher NOLOGIN;
    CREATE TABLE public.pods (id uuid PRIMARY KEY, name text NOT NULL, deleted_at timestamptz);
    CREATE TABLE public.booking_settings (
      id integer PRIMARY KEY, timezone text NOT NULL, availability_interval_minutes integer NOT NULL,
      hold_duration_minutes integer NOT NULL, group_booking_expiry_minutes integer,
      paid_cancellation_window_minutes integer, max_advance_booking_days integer,
      changeover_duration_minutes integer, configuration_version bigint NOT NULL DEFAULT 1
    );
    CREATE TABLE public.booking_durations (id text PRIMARY KEY, duration_minutes integer NOT NULL, is_active boolean NOT NULL, sort_order integer NOT NULL);
    CREATE TABLE public.operating_hours (weekday integer, open_time time, close_time time, is_active boolean);
    CREATE TABLE public.cleaning_windows (id text PRIMARY KEY, weekday integer, start_time time, end_time time, is_active boolean);
    CREATE TABLE public.booking_schedule_exceptions (exception_date date PRIMARY KEY, is_closed boolean, open_time time, close_time time, reason text);
    CREATE TABLE public.booking_pricing_rules (
      id uuid PRIMARY KEY, rule_name text NOT NULL, start_time time, end_time time,
      price_per_hour numeric(10,2) NOT NULL, is_default boolean NOT NULL,
      is_active boolean NOT NULL, applicable_days integer[], created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL
    );
    CREATE UNIQUE INDEX unique_active_default_pricing_rule
      ON public.booking_pricing_rules USING btree (is_default)
      WHERE ((is_default = true) AND (is_active = true));
    CREATE TABLE public.bookings (id uuid PRIMARY KEY, pricing_rule_id uuid REFERENCES public.booking_pricing_rules(id));
    CREATE TABLE public.payments (id uuid PRIMARY KEY, booking_id uuid REFERENCES public.bookings(id));
    CREATE TABLE public.booking_price_breakdowns (id uuid PRIMARY KEY, pricing_rule_id uuid REFERENCES public.booking_pricing_rules(id));
    INSERT INTO public.booking_settings VALUES (1,'Asia/Colombo',15,5,10,60,30,15,1);
    INSERT INTO public.booking_durations VALUES ('sixty',60,true,0),('ninety',90,true,1);
    INSERT INTO public.operating_hours SELECT n,'04:00','23:00',true FROM generate_series(0,6) n;
    INSERT INTO public.pods VALUES
      ('11111111-1111-4111-8111-111111111111','A',NULL),
      ('22222222-2222-4222-8222-222222222222','B',NULL);
    INSERT INTO public.booking_pricing_rules VALUES
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','default','00:00','23:59',100,true,true,ARRAY[0,1,2,3,4,5,6],now(),now()),
      ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','peak','06:00','10:00',125,false,true,ARRAY[1,2,3,4,5],now(),now()),
      ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','inactive','10:00','12:00',90,false,false,ARRAY[0],now(),now());
    INSERT INTO public.bookings VALUES ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    INSERT INTO public.payments VALUES ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','dddddddd-dddd-4ddd-8ddd-dddddddddddd');
    INSERT INTO public.booking_price_breakdowns VALUES ('ffffffff-ffff-4fff-8fff-ffffffffffff','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  `);
}

async function counts(db) {
  const { rows: [row] } = await db.query(`SELECT
    (SELECT count(*)::int FROM public.booking_pricing_rules WHERE pod_id IS NULL AND is_active AND is_default) AS global_defaults,
    (SELECT count(*)::int FROM public.booking_pricing_rules WHERE pod_id IS NOT NULL AND is_active AND is_default) AS pod_defaults,
    (SELECT count(*)::int FROM public.pod_booking_configurations) AS configurations,
    (SELECT count(*)::int FROM public.booking_pricing_rules) AS pricing,
    (SELECT count(*)::int FROM public.bookings) AS bookings,
    (SELECT count(*)::int FROM public.payments) AS payments`);
  return row;
}

test('per-pod migration replaces legacy uniqueness, preserves references, is repeatable and initializes from global defaults',
  { skip, timeout: 120000 }, async t => {
    const db = await startFixtureDatabase(t, { initialize: schema });
    const { rows: [before] } = await db.query(`SELECT count(*)::int AS pricing,
      (SELECT count(*)::int FROM public.bookings) AS bookings,
      (SELECT count(*)::int FROM public.payments) AS payments
      FROM public.booking_pricing_rules`);
    await applyPerPodMigration(db);
    const first = await counts(db);
    assert.equal(first.global_defaults, 1);
    assert.equal(first.pod_defaults, 2);
    assert.equal(first.configurations, 2);
    assert.deepEqual({ pricing: first.pricing, bookings: first.bookings, payments: first.payments },
      { pricing: 9, bookings: before.bookings, payments: before.payments });
    const { rows: [preserved] } = await db.query(`SELECT
      (SELECT count(*)::int FROM public.booking_pricing_rules
        WHERE id IN ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cccccccc-cccc-4ccc-8ccc-cccccccccccc')) AS original_rules,
      (SELECT count(*)::int FROM public.booking_price_breakdowns b
        JOIN public.booking_pricing_rules r ON r.id=b.pricing_rule_id) AS preserved_breakdowns`);
    assert.equal(preserved.original_rules, 3);
    assert.equal(preserved.preserved_breakdowns, 1);
    await assert.rejects(db.query(`INSERT INTO public.booking_pricing_rules
      VALUES (gen_random_uuid(),'duplicate','00:00','01:00',1,true,true,ARRAY[0],now(),now(),
        '11111111-1111-4111-8111-111111111111')`), error => error.code === '23505');
    await db.query(`UPDATE public.pod_booking_configurations SET configuration = jsonb_set(configuration,'{maxAdvanceBookingDays}','7')
      WHERE pod_id = '11111111-1111-4111-8111-111111111111'`);
    await db.query(`INSERT INTO public.pods VALUES ('33333333-3333-4333-8333-333333333333','C',NULL)`);
    const { rows: [newPod] } = await db.query(`SELECT configuration FROM public.pod_booking_configurations
      WHERE pod_id = '33333333-3333-4333-8333-333333333333'`);
    assert.equal(newPod.configuration.maxAdvanceBookingDays, 30);
    const repeatBaseline = await counts(db);
    await applyPerPodMigration(db);
    assert.deepEqual(await counts(db), repeatBaseline);
  });

test('pre-commit verification failure rolls back DDL and data changes', { skip, timeout: 120000 }, async t => {
  const db = await startFixtureDatabase(t, { initialize: schema });
  await assert.rejects(applyPerPodMigration(db, migration + '\nDELETE FROM public.pod_booking_configurations;'), { code: 'POST_MIGRATION_VERIFICATION_FAILED' });
  const { rows: [state] } = await db.query(`SELECT to_regclass('public.pod_booking_configurations') AS configuration_table,
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='booking_pricing_rules' AND column_name='pod_id') AS pod_id_exists,
    (SELECT count(*) FROM public.booking_pricing_rules) AS pricing`);
  assert.equal(state.configuration_table, null);
  assert.equal(state.pod_id_exists, false);
  assert.equal(Number(state.pricing), 3);
});

test('per-pod update persists, reloads, increments only the selected pod and rejects stale writes',
  { skip, timeout: 120000 }, async t => {
    const db = await startFixtureDatabase(t, { initialize: schema });
    await applyPerPodMigration(db);
    const podA = '11111111-1111-4111-8111-111111111111';
    const podB = '22222222-2222-4222-8222-222222222222';
    const service = createPodBookingConfigurationService({
      executor: db,
      configurationRepository,
      repository: { async getPodMutationEvidence() { return { has_active_bookings: false }; } },
    });
    const beforeA = await configurationRepository.getPodConfiguration(db, podA);
    const beforeB = await configurationRepository.getPodConfiguration(db, podB);
    const changed = structuredClone(beforeA.configuration);
    changed.hours['1'] = [['05:00', '23:30']];
    const saved = await service.update(podA, { expected_version: beforeA.configuration_version, configuration: changed });
    assert.equal(saved.configuration_version, '2');
    assert.deepEqual(saved.configuration.hours['1'], [['05:00', '23:30']]);
    assert.deepEqual((await configurationRepository.getPodConfiguration(db, podA)).configuration.hours['1'], [['05:00', '23:30']]);
    assert.equal((await configurationRepository.getPodConfiguration(db, podB)).configuration_version, beforeB.configuration_version);
    await assert.rejects(service.update(podA, { expected_version: beforeA.configuration_version, configuration: changed }), error =>
      error.code === 'STALE_POD_CONFIGURATION' && error.statusCode === 409);
    const afterConflict = await configurationRepository.getPodConfiguration(db, podA);
    assert.equal(afterConflict.configuration_version, '2');
    assert.deepEqual(afterConflict.configuration.hours['1'], [['05:00', '23:30']]);
  });
